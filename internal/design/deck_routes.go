package design

import "net/http"

// The deck's model routes (WP1 fills them): the deck's state, its settings, notes, dictation tidied into notes,
// comments and the style read from a company template. Each answers 501 until its part is built.

// Deck is GET ?artifact= (view): the DeckState.
func (a *API) Deck(r *http.Request) Answer { return deckNotYet(r) }

// DeckSettings is PUT {artifact, settings: part of DeckSettings} (edit): {settings}; rewrites DeckThemeCSS.
func (a *API) DeckSettings(r *http.Request) Answer { return deckNotYet(r) }

// DeckNotes is PUT {artifact, page, text} (edit): {slide: DeckSlide}; removes the page's .raw.md.
func (a *API) DeckNotes(r *http.Request) Answer { return deckNotYet(r) }

// DeckTidy is POST {artifact, page: string|null, raw, lang} (edit): {slides: [DeckTidied]}. One call of a.OneShot;
// page null is the whole deck, which the model splits by slide. Writes the .md and the .raw.md of each slide.
func (a *API) DeckTidy(r *http.Request) Answer { return deckNotYet(r) }

// DeckComments is POST {artifact, page, x, y, label, text} (comment): the DeckComment; and PATCH {artifact, id,
// resolved} (comment): the DeckComment, or {id, resolved} for a guest comment's id g-<n>.
func (a *API) DeckComments(r *http.Request) Answer { return deckNotYet(r) }

// DeckPptxStyle is POST with a .pptx body of at most 50 MB (edit of any project; used before the deck exists): the
// DeckPptxStyle read from ppt/theme/theme1.xml and the count of slideLayouts.
func (a *API) DeckPptxStyle(w http.ResponseWriter, r *http.Request) { deckNotYetBody(w, r) }
