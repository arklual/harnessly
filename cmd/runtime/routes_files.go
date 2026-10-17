package main

import (
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"

	"harnessly/internal/files"
	"harnessly/internal/gate"
	"harnessly/internal/machine"
	"harnessly/internal/tmux"
)

// Read-only file routes (slice fsread): the editor's folder listing and file, both sides of a changed file, the
// viewer, the «@»-context picker, a cited memory note and uploaded attachments. Only GET is answered here; the routes'
// other methods (saves, checks) stay with the old runtime.

func init() {
	routeGroups = append(routeGroups, fileRoutes)
	bodyRouteGroups = append(bodyRouteGroups, fileBodyRoutes)
}

// sharedProjects is the shared project mount the viewer and the picker also open.
const sharedProjects = "/work"

var editorSession = regexp.MustCompile(`^[A-Za-z0-9_-]{1,200}$`)

func getRoute(route string) func(*http.Request) bool {
	return func(r *http.Request) bool { return r.Method == http.MethodGet && files.RouteIs(r, route) }
}

// sessionDir is the folder a tab's shell is in: its process's working folder, else tmux's idea of it.
func sessionDir(t *tmux.Tmux, session string) string {
	if pid := t.PanePID(session); pid > 0 {
		if c, err := os.Readlink("/proc/" + strconv.Itoa(pid) + "/cwd"); err == nil && c != "" {
			return c
		}
	}
	return t.PanePath(session)
}

// splitList is a comma-separated list without empty items.
func splitList(v string) []string {
	var out []string
	for _, s := range strings.Split(v, ",") {
		if s = strings.TrimSpace(s); s != "" {
			out = append(out, s)
		}
	}
	return out
}

// memoryParents: Claude Code's projects, then the folders of synced session copies (RUNTIME_SESSION_MEMORY_DIRS).
func memoryParents(home string) []string {
	return append([]string{filepath.Join(machine.ClaudeDir(home), "projects")}, splitList(os.Getenv("RUNTIME_SESSION_MEMORY_DIRS"))...)
}

func fileRoutes(d deps) []gate.JSONRoute {
	answer := files.Answer
	editor := func(r *http.Request, list bool) (int, any, http.Header) {
		noStore := func() http.Header { return http.Header{"Cache-Control": {"no-store"}} }
		fail := func(status int, text string) (int, any, http.Header) {
			return answer(r, status, files.Error(text), noStore())
		}
		if !d.SessionOK(r) {
			return fail(401, "Войдите в рабочее пространство.")
		}
		q := files.RequestQuery(r)
		session, ok := q.String("session")
		if !ok || !editorSession.MatchString(session) {
			return fail(400, "Не выбрана активная сессия.")
		}
		if !d.Tmux.HasSession(session) {
			return fail(404, "Сессия больше не существует.")
		}
		root := sessionDir(d.Tmux, session)
		if root == "" {
			return fail(404, "Не удалось определить папку проекта.")
		}
		var (
			v   files.Object
			err *files.EditorError
		)
		if list {
			relative := ""
			if values := q["path"]; len(values) > 1 {
				return fail(400, "Некорректный путь.")
			} else if len(values) == 1 {
				relative = values[0]
			}
			v, err = files.ListProject(root, relative)
		} else {
			relative, ok := q.String("path")
			if !ok || relative == "" {
				return fail(400, "Не выбран файл.")
			}
			v, err = files.ReadProjectFile(root, relative)
		}
		if err != nil {
			return fail(err.Status, err.Text)
		}
		return answer(r, 200, v, noStore())
	}
	return []gate.JSONRoute{
		{
			Slice: "fsread",
			Match: getRoute("/api/editor/files"),
			Compute: func(r *http.Request) (int, any, http.Header) {
				if status, v, h, refused := d.APIRefusal(r); refused {
					return status, v, h
				}
				return editor(r, true)
			},
		},
		{
			Slice: "fsread",
			Match: getRoute("/api/editor/file"),
			Compute: func(r *http.Request) (int, any, http.Header) {
				if status, v, h, refused := d.APIRefusal(r); refused {
					return status, v, h
				}
				return editor(r, false)
			},
		},
		{
			Slice: "fsread",
			Match: getRoute("/api/layout/file-content"),
			Compute: func(r *http.Request) (int, any, http.Header) {
				if status, v, h, refused := d.APIRefusal(r); refused {
					return status, v, h
				}
				q := files.RequestQuery(r)
				session, ok := q.String("session")
				if !ok || session == "" {
					return answer(r, 400, files.Error("session parameter required"), nil)
				}
				oldPath, hasOld := files.RepoPath(q["oldPath"])
				newPath, hasNew := files.RepoPath(q["newPath"])
				oldRef, okOld := files.Ref(q["oldRef"], "HEAD")
				newRef, okNew := files.Ref(q["newRef"], "WORKTREE")
				if !okOld || !okNew {
					return answer(r, 400, files.Error("Invalid ref"), nil)
				}
				if !hasOld && !hasNew {
					return answer(r, 400, files.Error("oldPath or newPath required"), nil)
				}
				if !d.Tmux.HasSession(session) {
					return answer(r, 404, files.Error("Session not found"), nil)
				}
				cwd := sessionDir(d.Tmux, session)
				if cwd == "" {
					return answer(r, 500, files.Error("Failed to get CWD"), nil)
				}
				oldSide := make(chan files.Side, 1)
				go func() { oldSide <- files.LoadSide(cwd, oldRef, oldPath, hasOld) }()
				newSide := files.LoadSide(cwd, newRef, newPath, hasNew)
				return answer(r, 200, files.FileContent(<-oldSide, newSide), nil)
			},
		},
		{
			Slice: "fsread",
			Match: getRoute(platformAPI + "/context-files"),
			Compute: func(r *http.Request) (int, any, http.Header) {
				if status, v, h, refused := d.APIRefusal(r); refused {
					return status, v, h
				}
				if !d.SessionOK(r) {
					return answer(r, 403, files.Error("Forbidden"), nil)
				}
				noStore := http.Header{"Cache-Control": {"no-store"}}
				q := files.RequestQuery(r)
				cwd, _ := q.String("cwd")
				query, _ := q.String("q")
				if cwd == "" || !strings.HasPrefix(cwd, "/") || strings.Contains(cwd, "\x00") {
					return answer(r, 400, files.Error("Нужен абсолютный путь"), noStore)
				}
				root, err := files.Realpath(cwd)
				if err != nil {
					return answer(r, 404, files.Error("Папка не найдена"), noStore)
				}
				if !files.AllowedContextRoot(root, []string{d.WorkspaceRoot, sharedProjects}) {
					return answer(r, 403, files.Error("Папка вне рабочего пространства"), noStore)
				}
				if st, err := os.Stat(root); err != nil || !st.IsDir() {
					return answer(r, 400, files.Error("Это не папка"), noStore)
				}
				return answer(r, 200, files.Object{{K: "files", V: files.SearchContext(root, files.QueryUnits(query))}}, noStore)
			},
		},
		{
			Slice: "fsread",
			Match: getRoute(platformAPI + "/memory-note"),
			Compute: func(r *http.Request) (int, any, http.Header) {
				if status, v, h, refused := d.APIRefusal(r); refused {
					return status, v, h
				}
				if !d.SessionOK(r) {
					return http.StatusForbidden, nil, nil
				}
				noStore := http.Header{"Cache-Control": {"no-store"}}
				name, _ := files.RequestQuery(r).String("name")
				note, ok := files.ReadMemoryNote(name, memoryParents(d.Home))
				if !ok {
					return answer(r, 404, files.Error("Такой памяти на этой машине нет"), noStore)
				}
				return answer(r, 200, note, noStore)
			},
		},
	}
}

// uploadsRoute: /api/uploads/<segments…>, all but the cleanup route.
func uploadsRoute(r *http.Request) ([]string, string, bool) {
	if r.Method != http.MethodGet {
		return nil, "", false
	}
	parts, apiPath, ok := files.APIParts(r)
	if !ok || len(parts) < 3 || parts[0] != "api" || parts[1] != "uploads" || len(parts) == 3 && parts[2] == "cleanup" {
		return nil, "", false
	}
	return parts[2:], apiPath, true
}

func fileBodyRoutes(d deps) []gate.BodyRoute {
	access := files.NewAccess([]string{d.WorkspaceRoot, sharedProjects, files.NodeTempDir(), "/tmp"}, splitList(os.Getenv("RUNTIME_SECRET_CONFIG_DIRS")))
	uploads := os.Getenv("RUNTIME_UPLOADS_DIR")
	if uploads == "" {
		uploads = filepath.Join(d.DataDir, "uploads")
	}
	refused := func(w http.ResponseWriter, r *http.Request) bool {
		if _, _, _, no := d.APIRefusal(r); no {
			files.WriteUnauthorized(w)
			return true
		}
		return false
	}
	return []gate.BodyRoute{
		{
			Slice: "fsread",
			Match: getRoute(platformAPI + "/file-preview"),
			Serve: func(w http.ResponseWriter, r *http.Request) {
				if refused(w, r) {
					return
				}
				if !d.SessionOK(r) {
					w.WriteHeader(http.StatusForbidden)
					return
				}
				access.ServePreview(w, r, files.RequestQuery(r))
			},
		},
		{
			Slice: "fsread",
			Match: func(r *http.Request) bool { _, _, ok := uploadsRoute(r); return ok },
			Serve: func(w http.ResponseWriter, r *http.Request) {
				segments, apiPath, _ := uploadsRoute(r)
				if !files.OpenWithoutSession(apiPath) && refused(w, r) {
					return
				}
				files.ServeUpload(w, r, uploads, segments)
			},
		},
	}
}
