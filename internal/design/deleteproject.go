package design

import (
	"net/http"
	"os"
	"path/filepath"
	"strconv"

	"github.com/ly-solutions/harnessly/internal/agent"
	"github.com/ly-solutions/harnessly/internal/locale"
)

// DeleteProject moves a project's folder to the library's .trash/, whole: nothing is erased, and the folder can be put
// back by hand. The library's server, the guest links and the listing stop knowing the project at once; the gateway is
// told, so the project's access row and its links go too.
func (l *Library) DeleteProject(id string) error {
	if !IsLibraryID(id) {
		return &ProjectDeleteError{Msg: locale.Pick("Unknown design", "Неизвестный макет"), Status: http.StatusBadRequest}
	}
	m := l.lockOf("project\x00" + id)
	m.Lock()
	defer m.Unlock()
	defer l.listing.invalidatePath(id)
	if l.ReadArtifact(id) == nil {
		return &ProjectDeleteError{Msg: locale.Pick("The design is gone", "Макета больше нет"), Status: http.StatusNotFound}
	}
	trash := filepath.Join(l.Root(), ".trash")
	if err := os.MkdirAll(trash, 0o777); err != nil {
		return err
	}
	if err := os.Rename(l.ArtifactDir(id), filepath.Join(trash, id+"-"+strconv.FormatInt(nowMs(), 10))); err != nil {
		return err
	}
	l.emit(agent.DesignDeleted, id)
	return nil
}

// ProjectDeleteError is a refusal to delete, with the status to answer.
type ProjectDeleteError struct {
	Msg    string
	Status int
}

func (e *ProjectDeleteError) Error() string { return e.Msg }

// DeleteProject is POST {project}: the project goes to the trash. Who may edit it may delete it.
func (a *API) DeleteProject(r *http.Request) Answer {
	body, no := a.Guard(r, http.MethodPost)
	if no != nil {
		return *no
	}
	project, _ := strField(body, "project")
	if !IsLibraryID(project) {
		return JSON(r, 400, errorBody(locale.Pick("Unknown design", "Неизвестный макет")), noStore())
	}
	if no := a.gate(r, project, RoleEdit); no != nil {
		return *no
	}
	if err := a.L.DeleteProject(project); err != nil {
		if de, ok := err.(*ProjectDeleteError); ok {
			return JSON(r, de.Status, errorBody(de.Msg), noStore())
		}
		a.warn("design project not deleted", err)
		return JSON(r, 500, errorBody(locale.Pick("Could not delete the project", "Не удалось удалить проект")), noStore())
	}
	return JSON(r, 200, map[string]bool{"ok": true}, noStore())
}
