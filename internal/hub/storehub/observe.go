package storehub

import (
	"strings"
)

// Observe makes fn hear of every write the store takes, with the space and the kind of the collection it is in and the
// path inside it (HRN-1420: the search index keeps itself up to date from it). fn must not block. Call it before the
// store serves.
func (s *Store) Observe(fn func(spaceID, kind, path string, deleted bool)) {
	if fn == nil {
		s.srv.ObserveRooms(nil)
		return
	}
	s.srv.ObserveRooms(func(room, path string, deleted bool) {
		if space, kind, ok := s.splitRoom(room); ok {
			fn(space, kind, path, deleted)
		}
	})
}

// splitRoom is RoomName backwards.
func (s *Store) splitRoom(room string) (spaceID, kind string, ok bool) {
	for _, k := range []string{"design", "apps"} {
		switch {
		case room == k && s.legacy != "":
			return s.legacy, k, true
		case strings.HasPrefix(room, k+"-"):
			return strings.TrimPrefix(room, k+"-"), k, true
		}
	}
	return "", "", false
}

// ProjectOf is the project folder a path of the design collection is in.
func ProjectOf(path string) (string, bool) { return projectOf(path) }
