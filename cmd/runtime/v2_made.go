package main

import (
	"context"
	"errors"
	"path/filepath"
	"slices"
	"sort"
	"strings"

	"github.com/ly-solutions/harnessly/internal/convo"
	"github.com/ly-solutions/harnessly/internal/sources"
	"github.com/ly-solutions/harnessly/internal/wire"
)

// madeBudget is the growth of a transcript the answer reads before it answers; a longer one is read behind.
const madeBudget = 4 << 20

// v2Made answers GET /api/v2/conversations/{id}/made: the documents and boards the conversation made, opened or
// changed (read off its transcript by the sources index), and the designs it is tied to that the person may see.
type v2Made struct {
	record func(conv string) (wire.Conversation, bool)
	// read is sources.Route.ReadBudget.
	read func(path, cwd string, budget int64) (res sources.Result, found, failed, complete bool)
	// designs is the design library; nil when this runtime has none.
	designs func() madeDesigns
}

// madeDesigns is the design library as the made block reads it.
type madeDesigns interface {
	// Visible are the designs the person may see, by id.
	Visible() map[string]madeDesign
	// Tied are the designs the conversation is tied to: its folder is inside one, one is attached to it, or its
	// transcripts wrote into one.
	Tied(rec wire.Conversation) []string
}

type madeDesign struct {
	Title     string
	Cover     *string
	Kind      wire.DesignKind
	UpdatedAt wire.Ms
}

func (m v2Made) Made(_ context.Context, conv string) (wire.ChatMade, error) {
	rec, ok := m.record(conv)
	if !ok {
		return wire.ChatMade{}, convo.ErrNotFound
	}
	out := wire.ChatMade{Items: []wire.MadeItem{}, Complete: true}
	touched := map[string]sources.MadeLink{}
	if rec.TranscriptPath != "" {
		res, found, failed, complete := m.read(rec.TranscriptPath, "", madeBudget)
		if failed {
			return wire.ChatMade{}, errMadeRead
		}
		if found {
			out.Complete = complete
		}
		for _, l := range res.Made {
			if l.Kind == wire.MadeDesign {
				touched[l.Ref] = l
				continue
			}
			out.Items = append(out.Items, wire.MadeItem{Kind: l.Kind, Ref: l.Ref, Title: l.Title, Op: l.Op, At: l.At})
		}
	}
	if m.designs != nil {
		if lib := m.designs(); lib != nil {
			out.Items = append(out.Items, designItems(lib, rec, touched)...)
		}
	}
	sort.SliceStable(out.Items, func(i, j int) bool { return out.Items[i].At > out.Items[j].At })
	if len(out.Items) > wire.MadeMax {
		out.Items = out.Items[:wire.MadeMax]
	}
	return out, nil
}

var errMadeRead = errors.New("made: the transcript could not be read")

// designItems are the visible designs the conversation touched or is tied to; a design nothing in the transcript
// dates is dated by its last change.
func designItems(lib madeDesigns, rec wire.Conversation, touched map[string]sources.MadeLink) []wire.MadeItem {
	visible := lib.Visible()
	ids := lib.Tied(rec)
	for id := range touched {
		if !slices.Contains(ids, id) {
			ids = append(ids, id)
		}
	}
	var items []wire.MadeItem
	for _, id := range ids {
		d, ok := visible[id]
		if !ok {
			continue
		}
		kind := d.Kind
		item := wire.MadeItem{Kind: wire.MadeDesign, Ref: id, Title: d.Title, Op: wire.OutputChanged, At: d.UpdatedAt, Cover: d.Cover, DesignKind: &kind}
		if t, did := touched[id]; did {
			item.At, item.Op = t.At, t.Op
		}
		items = append(items, item)
	}
	return items
}

// madeLibrary is the design library of a v2Designly.
type madeLibrary struct {
	d *v2Designly
}

func (m madeLibrary) Visible() map[string]madeDesign {
	lib := m.d.api.L
	st := m.d.state()
	out := map[string]madeDesign{}
	for _, a := range lib.VisibleTo(lib.ListArtifacts()) {
		var cover *string
		if a.Cover != nil && *a.Cover != "" {
			cover = a.Cover
		}
		out[a.ID] = madeDesign{Title: a.Title, Cover: cover, Kind: kindOf(st, lib, a.ID), UpdatedAt: wire.Ms(a.UpdatedAt)}
	}
	return out
}

func (m madeLibrary) Tied(rec wire.Conversation) []string {
	lib := m.d.api.L
	st := m.d.state()
	var ids []string
	for _, a := range lib.ListArtifacts() {
		dir := lib.ArtifactDir(a.ID)
		if rec.Cwd == dir || strings.HasPrefix(rec.Cwd, dir+string(filepath.Separator)) || attachedTo(st, rec.ID, a.ID) {
			ids = append(ids, a.ID)
		}
	}
	if m.d.links != nil && rec.TranscriptPath != "" {
		for _, id := range m.d.links.Designs([]string{rec.TranscriptPath})[rec.TranscriptPath] {
			if !slices.Contains(ids, id) {
				ids = append(ids, id)
			}
		}
	}
	return ids
}
