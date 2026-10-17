package gate

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestSameAnswer(t *testing.T) {
	if ok, _ := sameAnswer(200, []byte(`{"a":1,"b":[1,2]}`), 200, []byte(`{"b":[1,2.0],"a":1}`)); !ok {
		t.Fatal("key order and number form do not matter")
	}
	if ok, why := sameAnswer(200, []byte(`{"a":1}`), 404, []byte(`{"a":1}`)); ok || why != "status 200 vs 404" {
		t.Fatal(why)
	}
	if ok, _ := sameAnswer(200, []byte(`{"t":1,"x":true}`), 200, []byte(`{"t":2,"x":true}`), "t"); !ok {
		t.Fatal("a volatile field is compared by presence")
	}
	if ok, _ := sameAnswer(200, []byte(`{"t":1}`), 200, []byte(`{"u":1}`), "t"); ok {
		t.Fatal("a volatile field must be in both")
	}
	if ok, _ := sameAnswer(500, []byte("Internal Server Error"), 500, encode(Raw{ContentType: "text/plain", Body: []byte("Internal Server Error")})); !ok {
		t.Fatal("raw bodies compare as bytes")
	}
}

func TestWriteRaw(t *testing.T) {
	w := httptest.NewRecorder()
	writeJSON(w, 500, Raw{ContentType: "text/plain", Body: []byte("Internal Server Error")}, nil)
	if w.Code != 500 || w.Header().Get("Content-Type") != "text/plain" || w.Body.String() != "Internal Server Error" {
		t.Fatalf("%d %q %q", w.Code, w.Header().Get("Content-Type"), w.Body.String())
	}
	w = httptest.NewRecorder()
	writeJSON(w, 200, map[string]any{"valid": true}, nil)
	if w.Header().Get("Content-Type") != "application/json; charset=utf-8" || w.Body.String() != `{"valid":true}` {
		t.Fatalf("%q", w.Body.String())
	}
}

func TestQueryReachesTheOldRuntimeAsWritten(t *testing.T) {
	var got string
	old := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { got = r.URL.RawQuery }))
	defer old.Close()
	f, err := New(Config{Upstream: strings.TrimPrefix(old.URL, "http://"), DataDir: t.TempDir()})
	if err != nil {
		t.Fatal(err)
	}
	front := httptest.NewServer(f)
	defer front.Close()
	res, err := http.Get(front.URL + "/api/x?directory=/a;b&y=%zz")
	if err != nil {
		t.Fatal(err)
	}
	res.Body.Close()
	if got != "directory=/a;b&y=%zz" {
		t.Fatalf("query %q", got)
	}
}
