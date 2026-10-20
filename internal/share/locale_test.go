package share

import (
	"os"
	"strings"
	"testing"
)

func TestMain(m *testing.M) {
	// The goldens are the previous runtime's answers, which were in Russian.
	os.Setenv("RUNTIME_LOCALE", "ru")
	os.Exit(m.Run())
}

func TestPlaceholderFollowsTheLocale(t *testing.T) {
	t.Setenv("RUNTIME_LOCALE", "en")
	if got := placeholder("known-secret"); got != "[hidden: known-secret]" {
		t.Errorf("en: %q", got)
	}
	if got := truncatedMark(); !strings.Contains(got, "[truncated: entry longer than 20,000 characters]") {
		t.Errorf("en mark: %q", got)
	}
	t.Setenv("RUNTIME_LOCALE", "ru")
	if got := placeholder("known-secret"); got != "[скрыто: known-secret]" {
		t.Errorf("ru: %q", got)
	}
}

// A value that is already a placeholder of either language stays as it is, whatever language the runtime speaks now.
func TestEitherPlaceholderPassesRedactionUnchanged(t *testing.T) {
	for _, lang := range []string{"en", "ru"} {
		t.Setenv("RUNTIME_LOCALE", lang)
		r := NewRedactor(RedactorConfig{})
		for _, text := range []string{
			"Authorization: Bearer [скрыто: bearer]",
			"Authorization: Bearer [hidden: bearer]",
			"password=[скрыто: kv-secret]",
			"password=[hidden: kv-secret]",
		} {
			if got := r.Redact(text); got != text {
				t.Errorf("%s: %q became %q", lang, text, got)
			}
		}
	}
}

func TestRedactionWritesTheRuntimesLanguage(t *testing.T) {
	const secret = "password=hunter2hunter2"
	t.Setenv("RUNTIME_LOCALE", "en")
	if got := NewRedactor(RedactorConfig{}).Redact(secret); got != "password=[hidden: kv-secret]" {
		t.Errorf("en: %q", got)
	}
	t.Setenv("RUNTIME_LOCALE", "ru")
	if got := NewRedactor(RedactorConfig{}).Redact(secret); got != "password=[скрыто: kv-secret]" {
		t.Errorf("ru: %q", got)
	}
}
