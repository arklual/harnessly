package design

import "net/http"

// A deck's exports (WP7 fills them): jobs run one at a time per machine by the exporter registered for their format
// (RegisterDeckExporter), files under DeckExportsDir.

// DeckExport is POST {artifact, format, rec?} (view): the new DeckExportJob; and GET ?artifact=&job= (view): the job.
func (a *API) DeckExport(r *http.Request) Answer { return deckNotYet(r) }

// DeckExportFile is GET ?artifact=&job= (view): the finished file as an attachment named after the deck's title.
func (a *API) DeckExportFile(w http.ResponseWriter, r *http.Request) { deckNotYetBody(w, r) }
