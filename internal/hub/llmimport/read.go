// Package llmimport moves what the old gateway's database (`llm`) holds into the hub (HRN-1166,
// docs/hub/llm-import.md): the rollout switches of the people the move is for, the access log of the shared documents,
// and a check of every other table the hub already holds. The source is read in one read-only transaction; the hub is
// written only by rows it lacks, so a second run changes nothing.
package llmimport

import (
	"context"
	"database/sql"
	"fmt"
	"strings"

	_ "github.com/jackc/pgx/v5/stdlib" // the llm database is Postgres
)

// Switch is a row of llm's rollout_switches.
type Switch struct {
	Feature, Person, Machine, Note, UpdatedBy string
	Enabled                                   bool
	UpdatedAt                                 int64 // Unix milliseconds
}

// LogRow is a row of llm's resource_access_log.
type LogRow struct {
	ID                                  int64
	Kind, Resource, Actor, Action, Subj string
	Details                             string
	At                                  int64
}

// Voice is a row of llm's ai_voice_takes: a dictation recording of a person.
type Voice struct {
	Owner, ID, Machine, Mime, State string
	Text                            *string
	Audio                           []byte // empty: the audio is gone (llm empties it after 30 days)
	At, Ms, Changed                 int64
}

// Pulse is a row of llm's eff_pulse: a person's weekly answers (week is its Monday, YYYY-MM-DD).
type Pulse struct {
	Owner, Week              string
	Speed, Quality, Friction int
	Answered                 int64
}

// Data is everything the move takes from llm.
type Data struct {
	Switches []Switch
	// Voice is ai_voice_takes: the dictation recordings, kept in the hub's voice_takes (docs/hub/voice-takes.md).
	Voice []Voice
	// Pulse is eff_pulse: the weekly answers of the efficiency screen.
	Pulse []Pulse
	// Log is resource_access_log of the documents (kind «artifact» there, «doc» in the hub).
	Log []LogRow
	// For the checks: the keys the hub must hold too.
	People       []string // lower-case emails of people
	LinkHashes   []string // token_hash of the share links of documents
	DocSlugs     []string // doc_bindings.slug
	Conversation []string // ids of the conversations not deleted
	Resources    map[string]int
}

// Source is llm's Postgres, opened for reading.
type Source struct{ db *sql.DB }

// Open connects to llm by its address (postgres://…).
func Open(ctx context.Context, url string) (*Source, error) {
	db, err := sql.Open("pgx", url)
	if err != nil {
		return nil, err
	}
	db.SetMaxOpenConns(2)
	if err := db.PingContext(ctx); err != nil {
		db.Close()
		return nil, fmt.Errorf("the llm database: %w", err)
	}
	return &Source{db: db}, nil
}

func (s *Source) Close() error { return s.db.Close() }

func msOf(col string) string { return "(extract(epoch from " + col + ") * 1000)::bigint" }

// Read takes the data in one read-only transaction.
func (s *Source) Read(ctx context.Context) (Data, error) {
	tx, err := s.db.BeginTx(ctx, &sql.TxOptions{ReadOnly: true, Isolation: sql.LevelRepeatableRead})
	if err != nil {
		return Data{}, err
	}
	defer func() { _ = tx.Rollback() }()
	d := Data{Resources: map[string]int{}}
	each := func(what, query string, scan func(*sql.Rows) error) error {
		rows, err := tx.QueryContext(ctx, query)
		if err != nil {
			return fmt.Errorf("%s: %w", what, err)
		}
		defer rows.Close()
		for rows.Next() {
			if err := scan(rows); err != nil {
				return fmt.Errorf("%s: %w", what, err)
			}
		}
		return rows.Err()
	}
	if err := each("rollout_switches", `select feature, coalesce(person_email, '*'), coalesce(machine_id, '*'), enabled, coalesce(note, ''),
			coalesce(updated_by, ''), `+msOf("updated_at")+` from rollout_switches order by feature, person_email, machine_id`, func(r *sql.Rows) error {
		var w Switch
		var at sql.NullInt64
		if err := r.Scan(&w.Feature, &w.Person, &w.Machine, &w.Enabled, &w.Note, &w.UpdatedBy, &at); err != nil {
			return err
		}
		w.UpdatedAt = at.Int64
		d.Switches = append(d.Switches, w)
		return nil
	}); err != nil {
		return Data{}, err
	}
	if err := each("resource_access_log", `select id, kind, resource_id, coalesce(actor, ''), action, coalesce(subject, ''), coalesce(details::text, ''), `+msOf("at")+`
		from resource_access_log where kind = 'artifact' order by id`, func(r *sql.Rows) error {
		var l LogRow
		var at sql.NullInt64
		if err := r.Scan(&l.ID, &l.Kind, &l.Resource, &l.Actor, &l.Action, &l.Subj, &l.Details, &at); err != nil {
			return err
		}
		l.At = at.Int64
		d.Log = append(d.Log, l)
		return nil
	}); err != nil {
		return Data{}, err
	}
	if err := each("ai_voice_takes", `select lower(owner_email), id, coalesce(machine_id, ''), coalesce(mime, ''), state, text, audio,
			`+msOf("created_at")+`, coalesce(ms, 0), `+msOf("coalesce(updated_at, created_at)")+` from ai_voice_takes order by created_at, id`, func(r *sql.Rows) error {
		var v Voice
		var at, changed sql.NullInt64
		if err := r.Scan(&v.Owner, &v.ID, &v.Machine, &v.Mime, &v.State, &v.Text, &v.Audio, &at, &v.Ms, &changed); err != nil {
			return err
		}
		v.At, v.Changed = at.Int64, changed.Int64
		d.Voice = append(d.Voice, v)
		return nil
	}); err != nil {
		return Data{}, err
	}
	if err := each("eff_pulse", `select lower(person_email), to_char(week, 'YYYY-MM-DD'), speed, quality, friction, `+msOf("answered_at")+`
			from eff_pulse order by week, person_email`, func(r *sql.Rows) error {
		var p Pulse
		if err := r.Scan(&p.Owner, &p.Week, &p.Speed, &p.Quality, &p.Friction, &p.Answered); err != nil {
			return err
		}
		d.Pulse = append(d.Pulse, p)
		return nil
	}); err != nil {
		return Data{}, err
	}
	for _, c := range []struct {
		what, query string
		dst         *[]string
	}{
		{"people", `select lower(email) from people`, &d.People},
		{"share links", `select token_hash from resource_share_links where kind = 'artifact' and revoked_at is null`, &d.LinkHashes},
		{"doc_bindings", `select slug from doc_bindings`, &d.DocSlugs},
		{"conversations", `select id from ai_conversations where deleted_at is null`, &d.Conversation},
	} {
		dst := c.dst
		if err := each(c.what, c.query, func(r *sql.Rows) error {
			var v string
			if err := r.Scan(&v); err != nil {
				return err
			}
			*dst = append(*dst, v)
			return nil
		}); err != nil {
			return Data{}, err
		}
	}
	if err := each("resources", `select kind, count(*) from resources group by kind`, func(r *sql.Rows) error {
		var k string
		var n int
		if err := r.Scan(&k, &n); err != nil {
			return err
		}
		d.Resources[strings.TrimSpace(k)] = n
		return nil
	}); err != nil {
		return Data{}, err
	}
	return d, nil
}
