package designaccess

import (
	"context"

	"github.com/ly-solutions/harnessly/internal/hub/store"
)

// HRN-1799 (HRN-1790, stages 4, 6 and 7). The machine is only for the agent's edits; with it off the hub answers the
// rest of Sinopia: the kits' reads from the store, the library's statuses from the facts the machine left, a site
// published from the store, and a comment that calls the agent kept in a queue until the machine is back.

// MachineOffSwitch is the rollout switch of what the hub answers for a machine that is off (HRN-1799).
const MachineOffSwitch = "hub-design-machine-off"

// UseMachineOff turns on what the hub answers for a machine that is off, for the people on is on for. It is set once,
// before the hub serves.
func (s *Service) UseMachineOff(on func(ctx context.Context, email, machineID string) bool) {
	s.machineOffOn = on
}

// machineOff: the hub answers for the machine, for the person it runs for, and the store is there.
func (s *Service) machineOff(ctx context.Context, m store.Machine) bool {
	if s.machineOffOn == nil || !s.storeServes(m) {
		return false
	}
	u, err := s.db.S().UserByID(ctx, m.CreatedBy)
	if err != nil {
		return false
	}
	return s.machineOffOn(ctx, normEmail(u.Email), m.ID)
}

// machineUp: the machine's link is up now.
func (s *Service) machineUp(id string) bool { return s.reg != nil && s.reg.Get(id) != nil }
