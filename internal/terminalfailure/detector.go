// Package terminalfailure normalizes provider failures that a coding-agent CLI cannot recover from by retrying.
package terminalfailure

import (
	"regexp"
	"strings"
)

type Kind string

const QuotaExhausted Kind = "quota_exhausted"

type Failure struct {
	Kind        Kind
	Detail      string
	Terminal    bool
	NeedsTarget bool
}

type Structured struct {
	Status     int
	Code       string
	Transient  *bool
	RetryAfter string
	Detail     string
}

var terminalCodes = map[string]bool{
	"exceeded_current_quota_error": true,
	"insufficient_quota":           true,
	"quota_exhausted":              true,
}

func Classify(in Structured) (Failure, bool) {
	code := strings.ToLower(strings.TrimSpace(in.Code))
	if in.RetryAfter != "" || in.Transient != nil && *in.Transient {
		return Failure{}, false
	}
	terminal := terminalCodes[code] || in.Status == 429 && code == "rate_limit" && in.Transient != nil && !*in.Transient
	if !terminal {
		return Failure{}, false
	}
	return Failure{Kind: QuotaExhausted, Detail: in.Detail, Terminal: true, NeedsTarget: true}, true
}

const tailLimit = 16 << 10

var (
	ansiRE             = regexp.MustCompile(`\x1b\[[0-?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b[@-Z\\-_]`)
	spacesRE           = regexp.MustCompile(`\s+`)
	printedStatusRE    = regexp.MustCompile(`(?i)["']?apiErrorStatus["']?\s*[:=]\s*429\b`)
	printedRateLimitRE = regexp.MustCompile(`(?i)["']?(?:error|code)["']?\s*[:=]\s*["']?rate_limit\b`)
	printedFinalRE     = regexp.MustCompile(`(?i)["']?apiErrorIsTransient["']?\s*[:=]\s*false\b`)
	printedRetryRE     = regexp.MustCompile(`(?i)retry[-_ ]?after\s*[:=]`)
	printedTransientRE = regexp.MustCompile(`(?i)["']?apiErrorIsTransient["']?\s*[:=]\s*true\b`)
	terminalTextRE     = regexp.MustCompile(`(?i)\b(?:exceeded_current_quota_error|insufficient_quota|quota_exhausted)\b|\bquota\s+(?:is\s+)?exhausted\b|\bcredit balance is too low\b`)
)

type Detector struct {
	tail    string
	emitted bool
}

func NewDetector() *Detector { return &Detector{} }

func (d *Detector) Write(chunk []byte) (Failure, bool) {
	if d.emitted || len(chunk) == 0 {
		return Failure{}, false
	}
	d.tail += string(chunk)
	if len(d.tail) > tailLimit {
		d.tail = d.tail[len(d.tail)-tailLimit:]
	}
	plain := ansiRE.ReplaceAllString(d.tail, "")
	// A CLI can print several retries in one turn. Classify the latest failure-shaped terminal record, rather than
	// letting an earlier transient response poison every later response still present in the rolling tail.
	records := strings.FieldsFunc(plain, func(r rune) bool { return r == '\n' || r == '\r' })
	found := ""
	for i := len(records) - 1; i >= 0; i-- {
		record := records[i]
		candidate := terminalTextRE.MatchString(record) || printedStatusRE.MatchString(record) ||
			printedRateLimitRE.MatchString(record) || printedFinalRE.MatchString(record) ||
			printedRetryRE.MatchString(record) || printedTransientRE.MatchString(record)
		if !candidate {
			continue
		}
		if printedRetryRE.MatchString(record) || printedTransientRE.MatchString(record) {
			return Failure{}, false
		}
		if terminalTextRE.MatchString(record) ||
			printedStatusRE.MatchString(record) && printedRateLimitRE.MatchString(record) && printedFinalRE.MatchString(record) {
			found = record
		}
		break
	}
	if found == "" {
		return Failure{}, false
	}
	d.emitted = true
	detail := strings.TrimSpace(spacesRE.ReplaceAllString(found, " "))
	if chars := []rune(detail); len(chars) > 512 {
		detail = string(chars[len(chars)-512:])
	}
	return Failure{Kind: QuotaExhausted, Detail: detail, Terminal: true, NeedsTarget: true}, true
}
