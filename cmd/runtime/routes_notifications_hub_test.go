package main

import (
	"io"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestHubNewsIsReadOnlyFromTheHubsAccessItemsAndTheBodyStays(t *testing.T) {
	body := `{"key":"k1","from":"hub","doc":{"key":"k1","kind":"access","title":"Новый комментарий к макету","text":"Анна: почему так?","link":"https://hub/m/x/designly/p?comment=c"}}`
	r := httptest.NewRequest("POST", "/items", strings.NewReader(body))
	n := hubNewsOf(r)
	if n == nil || n.Key != "k1" || n.Title == "" || !strings.Contains(n.Link, "comment=c") {
		t.Fatalf("%+v", n)
	}
	if rest, _ := io.ReadAll(r.Body); string(rest) != body {
		t.Fatal("the body was eaten")
	}
	for _, other := range []string{
		strings.Replace(body, `"from":"hub"`, `"from":"device-a"`, 1),
		strings.Replace(body, `"kind":"access"`, `"kind":"done"`, 1),
	} {
		if hubNewsOf(httptest.NewRequest("POST", "/items", strings.NewReader(other))) != nil {
			t.Fatalf("taken: %s", other)
		}
	}
	if hubNewsOf(httptest.NewRequest("POST", "/read", strings.NewReader(body))) != nil {
		t.Fatal("a read is no news")
	}
}
