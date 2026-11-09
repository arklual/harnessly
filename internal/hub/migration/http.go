package migration

import (
	"errors"
	"net/http"

	"github.com/ly-solutions/harnessly/internal/hub/auth"
	"github.com/ly-solutions/harnessly/internal/hub/httpx"
	"github.com/ly-solutions/harnessly/internal/hubproto"
)

// SessionMachine is the machine whose store session the request carries, and its person (storehub.Store.SessionMachine).
type SessionMachine func(r *http.Request) (machineID, ownerID string, err error)

// MayOpen checks the person may open the machine (machines.Service.Authorize and Visible).
type MayOpen func(r *http.Request, p *auth.Principal, machineID string) error

// Service is the journal's HTTP side.
type Service struct {
	j       *Journal
	auth    *auth.Service
	machine SessionMachine
	mayOpen MayOpen
}

// NewService serves the journal: to the machines with their store sessions, to the people who may open a machine.
func NewService(j *Journal, a *auth.Service, machine SessionMachine, mayOpen MayOpen) *Service {
	return &Service{j: j, auth: a, machine: machine, mayOpen: mayOpen}
}

// Journal is the journal the service serves.
func (s *Service) Journal() *Journal { return s.j }

// Mount adds the routes:
//
//	POST <hubproto.MigrationPath>/report              the machine's MigrationReport → MigrationAnswer
//	GET  <hubproto.MigrationPath>/status              the machine's own MigrationStatus
//	GET  /api/machines/{machineId}/migration          MigrationStatus, for a person who may open the machine
//	POST /api/machines/{machineId}/migration/retry    {objects?: [{kind, object}]}: try the failed ones again (none: all)
//	POST /api/machines/{machineId}/migration/skip     {objects?: …}: let them stay on the machine only
func (s *Service) Mount(mux *http.ServeMux) {
	mux.Handle("POST "+hubproto.MigrationPath+"/report", httpx.Handler(s.report))
	mux.Handle("GET "+hubproto.MigrationPath+"/status", httpx.Handler(s.own))
	mux.Handle("GET /api/machines/{machineId}/migration", s.auth.Require(s.status))
	mux.Handle("POST /api/machines/{machineId}/migration/retry", s.auth.Require(s.ask(AskRetry)))
	mux.Handle("POST /api/machines/{machineId}/migration/skip", s.auth.Require(s.ask(AskSkip)))
}

var errNoMove = httpx.New(http.StatusNotFound, "no_migration", "Машина ещё не переносила данные")

func badReport(err error) error {
	if errors.Is(err, ErrBadReport) {
		return httpx.New(http.StatusBadRequest, "invalid_request", err.Error())
	}
	if errors.Is(err, ErrNoMove) {
		return errNoMove
	}
	return err
}

func (s *Service) report(w http.ResponseWriter, r *http.Request) error {
	id, owner, err := s.machine(r)
	if err != nil {
		return err
	}
	var rep hubproto.MigrationReport
	if err := httpx.Decode(r, &rep); err != nil {
		return err
	}
	ans, err := s.j.Report(r.Context(), id, owner, rep)
	if err != nil {
		return badReport(err)
	}
	w.Header().Set("Cache-Control", "no-store")
	httpx.WriteJSON(w, http.StatusOK, ans)
	return nil
}

func (s *Service) own(w http.ResponseWriter, r *http.Request) error {
	id, _, err := s.machine(r)
	if err != nil {
		return err
	}
	st, err := s.j.Status(r.Context(), id, r.URL.Query().Get("migration"))
	if err != nil {
		return badReport(err)
	}
	w.Header().Set("Cache-Control", "no-store")
	httpx.WriteJSON(w, http.StatusOK, st)
	return nil
}

func (s *Service) status(w http.ResponseWriter, r *http.Request, p *auth.Principal) error {
	id := r.PathValue("machineId")
	if err := s.mayOpen(r, p, id); err != nil {
		return err
	}
	st, err := s.j.Status(r.Context(), id, "")
	if err != nil {
		return badReport(err)
	}
	w.Header().Set("Cache-Control", "no-store")
	httpx.WriteJSON(w, http.StatusOK, st)
	return nil
}

type askRequest struct {
	Objects []hubproto.MigrationKey `json:"objects"`
}

func (s *Service) ask(what string) func(http.ResponseWriter, *http.Request, *auth.Principal) error {
	return func(w http.ResponseWriter, r *http.Request, p *auth.Principal) error {
		id := r.PathValue("machineId")
		if err := s.mayOpen(r, p, id); err != nil {
			return err
		}
		var req askRequest
		if err := httpx.Decode(r, &req); err != nil {
			return err
		}
		n, err := s.j.Ask(r.Context(), id, what, req.Objects)
		if err != nil {
			return badReport(err)
		}
		st, err := s.j.Status(r.Context(), id, "")
		if err != nil {
			return badReport(err)
		}
		httpx.WriteJSON(w, http.StatusOK, map[string]any{"marked": n, "status": st})
		return nil
	}
}
