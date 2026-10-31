package design

import (
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strconv"
	"strings"

	"github.com/ly-solutions/harnessly/internal/imagegen"
	"github.com/ly-solutions/harnessly/internal/jsvalue"
	"github.com/ly-solutions/harnessly/internal/locale"
)

// DesignImage is /design/image: POST {artifact, prompt, count (1-4), shape} starts a picture job for the design and
// answers {name, job}: name is the job's files' name (assets/<name>-<n>.png in the project, the data-gen-job of an
// element drawn from it), job the imagegen snapshot the page polls (`<platform>/images?id=`). GET ?artifact=&job=<name>
// lists the pictures of that name the project holds ({images: [{n, src}]}), which is how "other variants" are known
// after the job is forgotten.

// genAssetsDir is where a design's drawn pictures go.
const genAssetsDir = "assets"

// genMaxVariants is the most variants one request draws.
const genMaxVariants = 4

var genFileRe = regexp.MustCompile(`^(gen-[a-z0-9]{4,32})-([0-9]{1,2})\.(png|jpg|jpeg|webp)$`)

func newGenName() (string, error) {
	b := make([]byte, 5)
	if _, err := rand.Read(b); err != nil {
		return "", err
	}
	return "gen-" + hex.EncodeToString(b), nil
}

// genAssetsFolder is the project's assets folder, checked to lie inside the project once its links are followed.
func (l *Library) genAssetsFolder(id string) (string, error) {
	project := l.ProjectDir(id)
	folder := filepath.Join(project, genAssetsDir)
	realProject, err := filepath.EvalSymlinks(project)
	if err != nil {
		return "", err
	}
	// The deepest part that exists, resolved: a link in place of assets/ must not lead out.
	probe, rest := folder, ""
	for {
		if real, err := filepath.EvalSymlinks(probe); err == nil {
			probe = filepath.Join(real, rest)
			break
		}
		parent := filepath.Dir(probe)
		if parent == probe {
			return "", errors.New("no project folder")
		}
		rest = filepath.Join(filepath.Base(probe), rest)
		probe = parent
	}
	if probe != realProject && !strings.HasPrefix(probe, realProject+string(filepath.Separator)) {
		return "", errors.New("assets folder leaves the project")
	}
	return folder, nil
}

func (a *API) DesignImage(r *http.Request) Answer {
	body, refused := a.Guard(r, http.MethodGet, http.MethodPost)
	if refused != nil {
		return *refused
	}
	h := noStore()
	if r.Method == http.MethodGet {
		return a.designImageVariants(r)
	}
	artifact := body.String("artifact")
	if !IsLibraryID(artifact) {
		return JSON(r, http.StatusBadRequest, errorBody(locale.Pick("Unknown design", "Неизвестный макет")), h)
	}
	if no := a.gate(r, artifact, RoleEdit); no != nil {
		return *no
	}
	if a.Images == nil {
		return JSON(r, http.StatusServiceUnavailable, errorBody(locale.Pick("Pictures are not available here", "Картинки здесь недоступны")), h)
	}
	count := 1
	if n, ok := body.Number("count"); ok {
		count = int(n)
	}
	if count < 1 || count > genMaxVariants {
		return JSON(r, http.StatusBadRequest, errorBody(locale.Pick("1 to 4 variants", "От 1 до 4 вариантов")), h)
	}
	shape := imagegen.Shape(body.String("shape"))
	name, err := newGenName()
	if err != nil {
		return JSON(r, http.StatusInternalServerError, errorBody(locale.Pick("Could not start the picture", "Не удалось начать картинку")), h)
	}
	folder, err := a.L.genAssetsFolder(artifact)
	if err != nil {
		a.warn("design image: assets folder", err)
		return JSON(r, http.StatusConflict, errorBody(locale.Pick("The design's folder for pictures is not usable", "Папка картинок макета недоступна")), h)
	}
	snap, err := a.Images.Start(imagegen.Request{
		Prompt: body.String("prompt"), Count: count, Shape: shape,
		Owner: "design:" + artifact, CopyTo: folder, Name: name,
		// Checked right before each copy: the folder, its links followed, must still lie inside the project.
		SaveOK: func(real string) bool {
			root, err := filepath.EvalSymlinks(a.L.ProjectDir(artifact))
			if err != nil {
				return false
			}
			rel, err := filepath.Rel(root, real)
			return err == nil && rel != ".." && !strings.HasPrefix(rel, ".."+string(filepath.Separator))
		},
	})
	if err != nil {
		status := http.StatusInternalServerError
		switch {
		case errors.Is(err, imagegen.ErrBadRequest):
			status = http.StatusBadRequest
		case errors.Is(err, imagegen.ErrBusy):
			status = http.StatusTooManyRequests
		}
		return JSON(r, status, errorBody(err.Error()), h)
	}
	raw, err := json.Marshal(snap)
	if err != nil {
		return JSON(r, http.StatusInternalServerError, errorBody(locale.Pick("Could not start the picture", "Не удалось начать картинку")), h)
	}
	job, err := jsvalue.Parse(raw)
	if err != nil {
		return JSON(r, http.StatusInternalServerError, errorBody(locale.Pick("Could not start the picture", "Не удалось начать картинку")), h)
	}
	return JSON(r, http.StatusOK, jsvalue.NewObject("name", name, "job", job), h)
}

func (a *API) designImageVariants(r *http.Request) Answer {
	h := noStore()
	artifact := r.URL.Query().Get("artifact")
	name := r.URL.Query().Get("job")
	if !IsLibraryID(artifact) || !genJobRe.MatchString(name) {
		return JSON(r, http.StatusBadRequest, errorBody(locale.Pick("Unknown picture", "Неизвестная картинка")), h)
	}
	if no := a.gate(r, artifact, RoleView); no != nil {
		return *no
	}
	folder, err := a.L.genAssetsFolder(artifact)
	if err != nil {
		return JSON(r, http.StatusConflict, errorBody(locale.Pick("The design's folder for pictures is not usable", "Папка картинок макета недоступна")), h)
	}
	type pic struct {
		n   int
		src string
	}
	var pics []pic
	entries, _ := os.ReadDir(folder)
	for _, e := range entries {
		m := genFileRe.FindStringSubmatch(e.Name())
		if m == nil || m[1] != name || !e.Type().IsRegular() {
			continue
		}
		n, _ := strconv.Atoi(m[2])
		pics = append(pics, pic{n, genAssetsDir + "/" + e.Name()})
	}
	sort.Slice(pics, func(i, j int) bool { return pics[i].n < pics[j].n })
	images := make([]any, 0, len(pics))
	for _, p := range pics {
		images = append(images, jsvalue.NewObject("n", float64(p.n), "src", p.src))
	}
	return JSON(r, http.StatusOK, jsvalue.NewObject("images", images), h)
}

// DesignImageFile is GET ?artifact=&file= — a picture a job drew into the project (assets/<job>-<n>.png), for the
// thumbnails of the choice. Only the job's own file names are served, from the project's assets folder.
func (a *API) DesignImageFile(w http.ResponseWriter, r *http.Request) {
	if !a.imageGuard(w, r) {
		return
	}
	artifact, file := QueryString(r, "artifact"), QueryString(r, "file")
	if !IsLibraryID(artifact) || !genFileRe.MatchString(file) {
		w.WriteHeader(http.StatusBadRequest)
		return
	}
	if a.denyImage(w, artifact) {
		return
	}
	path := a.L.ResolveProjectFile(artifact, []string{genAssetsDir, file})
	data, err := os.ReadFile(path)
	if path == "" || err != nil {
		w.Header().Set("Cache-Control", "no-store")
		w.WriteHeader(http.StatusNotFound)
		return
	}
	h := w.Header()
	h.Set("Content-Type", ContentType(extname(file)))
	h.Set("Cache-Control", "private, max-age=3600")
	h.Set("X-Content-Type-Options", "nosniff")
	h.Set("Content-Length", strconv.Itoa(len(data)))
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(data)
}
