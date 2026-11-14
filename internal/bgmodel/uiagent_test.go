package bgmodel

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"

	"github.com/ly-solutions/harnessly/internal/extproviders"
)

var uiPlaces = []UIPlace{{ID: "settings/plugins", Title: "Настройки → Плагины"}, {ID: "settings/general", Title: "Настройки → Основные"}}

var uiSettings = []UISetting{
	{Key: "runtime.idleStop", Title: "Останавливать чат", Section: "Чаты", Kind: "enum",
		Options: []UIOption{{Value: "off", Label: "никогда"}, {Value: "2h", Label: "через 2 часа"}}, Value: "2h", ValueLabel: "через 2 часа"},
	{Key: "runtime.limitContinue", Title: "Продолжать после лимита", Kind: "bool", Value: "on", ValueLabel: "Вкл"},
}

func TestUIActionOfTakesOnlyWhatTheRequestAllows(t *testing.T) {
	cases := []struct {
		line   string
		head   bool
		kind   string
		target string
	}{
		{"GO settings/plugins", true, UIActGo, "settings/plugins"},
		{"  GO «settings/general» ", true, UIActGo, "settings/general"},
		{"GO settings/unknown", true, "", ""},
		{"SET runtime.idleStop = off", true, UIActSet, "runtime.idleStop"},
		{"SET runtime.idleStop = никогда", true, UIActSet, "runtime.idleStop"},
		{"SET runtime.idleStop = 2h", true, "", ""},
		{"SET runtime.idleStop = 9h", true, "", ""},
		{"SET runtime.limitContinue = off", true, UIActSet, "runtime.limitContinue"},
		{"SET nope = on", true, "", ""},
		{"-", true, "", ""},
		{"Открыл раздел плагинов.", false, "", ""},
	}
	for _, c := range cases {
		a, head := uiActionOf(c.line, uiPlaces, uiSettings)
		if head != c.head {
			t.Errorf("%q: head=%v", c.line, head)
		}
		switch {
		case c.kind == "" && a != nil:
			t.Errorf("%q: no action wanted, got %+v", c.line, a)
		case c.kind == UIActGo && (a == nil || a.Kind != UIActGo || a.Place != c.target):
			t.Errorf("%q: %+v", c.line, a)
		case c.kind == UIActSet && (a == nil || a.Kind != UIActSet || a.Key != c.target):
			t.Errorf("%q: %+v", c.line, a)
		}
	}
	if a, _ := uiActionOf("SET runtime.idleStop = никогда", uiPlaces, uiSettings); a.Value != "off" && a.Value != "никогда" {
		t.Errorf("the value: %+v", a)
	}
}

func uiServer(t *testing.T, pieces []string, asked *string) *httptest.Server {
	t.Helper()
	return httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		raw, _ := io.ReadAll(r.Body)
		var b struct{ Model string }
		_ = json.Unmarshal(raw, &b)
		if asked != nil {
			*asked = b.Model
		}
		w.Header().Set("Content-Type", "text/event-stream")
		for _, p := range pieces {
			d, _ := json.Marshal(map[string]any{"choices": []any{map[string]any{"delta": map[string]string{"content": p}}}})
			_, _ = w.Write([]byte("data: " + string(d) + "\n\n"))
		}
		_, _ = w.Write([]byte("data: [DONE]\n\n"))
	}))
}

func TestUIAgentStreamActsBeforeItSpeaks(t *testing.T) {
	var asked string
	srv := uiServer(t, []string{"GO sett", "ings/plugins\nОткрыл", " «Плагины»."}, &asked)
	defer srv.Close()
	reg := listedProviders{
		fakeProviders: fakeProviders{"a": {ID: "a", BaseURL: srv.URL, API: extproviders.APIOpenAI}},
		views:         []extproviders.View{{ID: "a", HasKey: true, Models: []extproviders.Model{{ID: "big-pro"}, {ID: "claude-haiku-4"}}}},
	}
	r := &Runner{Store: &Store{Path: filepath.Join(t.TempDir(), "bg.json")}, Providers: reg, Client: &Client{}}
	var order []string
	text, act, used, err := r.UIAgentStream(context.Background(), "открой настройку плагинов", "settings/general", uiPlaces, uiSettings,
		func(a UIAction) { order = append(order, "action:"+a.Place) },
		func(s string) { order = append(order, "delta:"+s) })
	if !used || err != nil || act == nil || act.Place != "settings/plugins" || text != "Открыл «Плагины»." {
		t.Fatalf("%q %+v used=%v err=%v", text, act, used, err)
	}
	if asked != "claude-haiku-4" {
		t.Errorf("a quick model by default, got %q", asked)
	}
	if len(order) < 2 || order[0] != "action:settings/plugins" || !strings.HasPrefix(order[1], "delta:Открыл") {
		t.Errorf("the order: %q", order)
	}
}

func TestUIAgentStreamKeepsWordsWithoutAHead(t *testing.T) {
	srv := uiServer(t, []string{"Плагины — в Настройках."}, nil)
	defer srv.Close()
	r := &Runner{Store: &Store{Path: filepath.Join(t.TempDir(), "bg.json")},
		Providers: fakeProviders{"a": {ID: "a", BaseURL: srv.URL, API: extproviders.APIOpenAI}}, Client: &Client{}}
	if _, err := r.Pick(FeatureUIAgent, &Choice{Provider: "a", Model: "m"}); err != nil {
		t.Fatal(err)
	}
	var said strings.Builder
	text, act, _, err := r.UIAgentStream(context.Background(), "где плагины?", "", uiPlaces, nil, func(UIAction) { t.Error("no action") },
		func(s string) { said.WriteString(s) })
	if err != nil || act != nil || text != "Плагины — в Настройках." || said.String() != text {
		t.Fatalf("%q %q %+v %v", text, said.String(), act, err)
	}
}

func TestQuickCallAsksForNoThinking(t *testing.T) {
	var body map[string]any
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		raw, _ := io.ReadAll(r.Body)
		body = nil
		_ = json.Unmarshal(raw, &body)
		_, _ = w.Write([]byte(`{"content":[{"type":"text","text":"ok"}]}`))
	}))
	defer srv.Close()
	c := &Client{}
	for _, quick := range []bool{true, false} {
		if _, err := c.Complete(context.Background(), Request{BaseURL: srv.URL, API: extproviders.APIAnthropic, Model: "m", Prompt: "p", Quick: quick}); err != nil {
			t.Fatal(err)
		}
		th, has := body["thinking"].(map[string]any)
		if has != quick || (quick && th["type"] != "disabled") {
			t.Errorf("quick=%v: thinking=%v", quick, body["thinking"])
		}
	}
}

func TestPlacesOfMapReadsTheWindowsMap(t *testing.T) {
	got := PlacesOfMap("Где что в harnessly:\n- Настройки → Плагины: /settings/plugins\n- Sinopia Design: /designly\n- без адреса\n- Чужое: https://example.com\n")
	if len(got) != 2 || got[0].ID != "/settings/plugins" || got[0].Title != "Настройки → Плагины" || got[1].ID != "/designly" {
		t.Fatalf("%+v", got)
	}
}
