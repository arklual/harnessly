package design

import "net/http"

// A deck's recordings (WP6 fills them): the camera and voice in chunks, the events of the show, the transcript and
// the montage. Files under DeckRecDir/<recId>.

// DeckRec is GET ?artifact=&rec= (view): the DeckRecording; and POST {artifact, camera, mime} (edit): {rec} with the
// new recording's id.
func (a *API) DeckRec(r *http.Request) Answer { return deckNotYet(r) }

// DeckRecChunk is POST ?artifact=&rec=&seq= with webm bytes (edit): 204, the same seq again changes nothing, a seq out
// of order answers 409 {next}.
func (a *API) DeckRecChunk(w http.ResponseWriter, r *http.Request) { deckNotYetBody(w, r) }

// DeckRecEvents is POST {artifact, rec, lines: [DeckEvent]} (edit): 204.
func (a *API) DeckRecEvents(r *http.Request) Answer { return deckNotYet(r) }

// DeckRecFinish is POST {artifact, rec, durationMs} (edit): the DeckRecording; the transcript is built behind it.
func (a *API) DeckRecFinish(r *http.Request) Answer { return deckNotYet(r) }

// DeckRecEdit is PUT {artifact, rec, edit: DeckEdit} (edit): the DeckRecording.
func (a *API) DeckRecEdit(r *http.Request) Answer { return deckNotYet(r) }

// DeckRecMedia is GET ?artifact=&rec= with Range (view): av.webm through http.ServeContent.
func (a *API) DeckRecMedia(w http.ResponseWriter, r *http.Request) { deckNotYetBody(w, r) }
