package design

import (
	"net/http"
	"os"
	"path/filepath"

	"github.com/ly-solutions/harnessly/internal/jscompat"
	"github.com/ly-solutions/harnessly/internal/jsvalue"
	"github.com/ly-solutions/harnessly/internal/locale"
)

// The routes of a video's frames, check and render. Two packages fill this file, each only inside its own section.

// ==== WP2a: frames and check ====

// VideoFrame is GET ?artifact&page&at&format[&draft] (view, body route): the scene's frame at `at` ms as image/jpeg.
func (a *API) VideoFrame(w http.ResponseWriter, r *http.Request) { videoNotYetBody(w, r) }

// CLIVideoFrame is GET ?project&page&at[&format&strip=a:b:step&draft] (view): {frames: [{t, path}]}, absolute paths of
// the cached JPEGs for the agent to open.
func (a *API) CLIVideoFrame(r *http.Request) Answer { return videoNotYet(r) }

// CLIVideoCheck is POST {project, page?, format?} (view): {issues: [VideoCheckIssue]}.
func (a *API) CLIVideoCheck(r *http.Request) Answer { return videoNotYet(r) }

// ==== end WP2a ====

// ==== WP2b: render and file ====

// videoRenderFail words an error of a render as an answer.
func (a *API) videoRenderFail(r *http.Request, err error) Answer {
	return a.deckFail(r, err, "start the render")
}

// videoRenderRequest reads {format, page, draft} of a body; page is the scene's id as given.
func videoRenderRequest(body *jsvalue.Object) (VideoRenderRequest, string) {
	req := VideoRenderRequest{Format: VideoFormat(jscompat.String(Field(body, "format"))), Draft: Field(body, "draft") == true}
	page := ""
	if v, ok := Field(body, "page").(string); ok {
		page = v
	}
	return req, page
}

// VideoRender is POST {artifact, format, page?, draft} (edit): the VideoRenderJob; and GET ?artifact&id (view): the job.
func (a *API) VideoRender(r *http.Request) Answer {
	body, id, no := a.deckGuarded(r, RoleView, http.MethodGet, http.MethodPost)
	if no != nil {
		return *no
	}
	h := noStore()
	if r.Method == http.MethodGet {
		j, ok := a.L.VideoRenderJobOf(id, QueryString(r, "id"))
		if !ok {
			return JSON(r, http.StatusNotFound, errorBody(locale.Pick("No such render: it may be older than a day", "Такого рендера нет: возможно, он старше суток")), h)
		}
		return JSON(r, http.StatusOK, j, h)
	}
	if gated := a.gate(r, id, RoleEdit); gated != nil {
		return *gated
	}
	req, page := videoRenderRequest(body)
	if page != "" {
		req.Page = &page
	}
	j, err := a.L.StartVideoRender(id, req)
	if err != nil {
		return a.videoRenderFail(r, err)
	}
	return JSON(r, http.StatusAccepted, j, h)
}

// VideoFile is GET ?artifact&format (view, body route): the published MP4 of the format, as an attachment. With
// &job=<id> it is the finished job's file instead (a draft, or one scene).
func (a *API) VideoFile(w http.ResponseWriter, r *http.Request) {
	if !a.imageGuard(w, r) {
		return
	}
	id := QueryString(r, "artifact")
	if !IsLibraryID(id) {
		w.WriteHeader(http.StatusBadRequest)
		return
	}
	if a.denyImage(w, id) {
		return
	}
	notFound := func() {
		w.Header().Set("Cache-Control", "no-store")
		w.WriteHeader(http.StatusNotFound)
	}
	f := VideoFormat(QueryString(r, "format"))
	if !f.Valid() {
		w.WriteHeader(http.StatusBadRequest)
		return
	}
	path := filepath.Join(a.L.publishedDir(id), VideoPublishedName(f))
	if job := QueryString(r, "job"); job != "" {
		p, ok := a.L.videoJobFile(id, job)
		if !ok {
			notFound()
			return
		}
		path = p
	}
	file, err := os.Open(path)
	if err != nil {
		notFound()
		return
	}
	defer file.Close()
	st, err := file.Stat()
	if err != nil || !st.Mode().IsRegular() {
		notFound()
		return
	}
	title := ""
	if art := a.L.ReadArtifact(id); art != nil {
		title = art.Title
	}
	if f == VideoPortrait {
		title += " 9x16"
	}
	name := deckFileName(title, "mp4")
	h := w.Header()
	h.Set("Content-Type", "video/mp4")
	h.Set("Cache-Control", "private, no-store")
	h.Set("X-Content-Type-Options", "nosniff")
	h.Set("Content-Disposition", `attachment; filename="`+asciiFileName(name)+`"; filename*=UTF-8''`+rfc5987(name))
	http.ServeContent(w, r, name, st.ModTime(), file)
}

// videoJobAnswer is a job with the project it belongs to.
type videoJobAnswer struct {
	Project string `json:"project"`
	VideoRenderJob
}

// CLIVideoRender is POST {project, format, page?, draft} (edit) and GET ?project&id (view): as VideoRender, the job
// with the project's id beside it. page is a scene's id, file or title.
func (a *API) CLIVideoRender(r *http.Request) Answer {
	raw, no := a.CLIGuard(r)
	if no != nil {
		return *no
	}
	h := noStore()
	if r.Method == http.MethodGet {
		project := QueryString(r, "project")
		if gated := a.gate(r, project, RoleView); gated != nil {
			return *gated
		}
		j, ok := a.L.VideoRenderJobOf(project, QueryString(r, "id"))
		if !ok {
			return JSON(r, http.StatusNotFound, errorBody(locale.Pick("No such render: it may be older than a day", "Такого рендера нет: возможно, он старше суток")), h)
		}
		return JSON(r, http.StatusOK, videoJobAnswer{project, j}, h)
	}
	if r.Method != http.MethodPost {
		h.Set("Allow", "GET, POST")
		return Empty(http.StatusMethodNotAllowed, h)
	}
	body := Fields(raw)
	project, _ := strField(body, "project")
	if gated := a.gate(r, project, RoleEdit); gated != nil {
		return *gated
	}
	req, page := videoRenderRequest(body)
	if page != "" {
		p, err := a.L.deckPage(project, page)
		if err != nil {
			return a.videoRenderFail(r, err)
		}
		req.Page = &p.ID
	}
	j, err := a.L.StartVideoRender(project, req)
	if err != nil {
		return a.videoRenderFail(r, err)
	}
	return JSON(r, http.StatusAccepted, videoJobAnswer{project, j}, h)
}

// ==== end WP2b ====
