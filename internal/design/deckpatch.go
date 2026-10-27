package design

import "net/http"

// A hand edit written into a board's source (WP2 fills it).

// DeckPatch is POST DeckPatchRequest (edit): 200 {rev}; 409 {code: DeckPatchChanged}; 422 {code: DeckPatchDynamic}.
func (a *API) DeckPatch(r *http.Request) Answer { return deckNotYet(r) }
