package machines

import (
	"math"

	"harnessly/internal/jscompat"
	"regexp"
	"sort"
	"strings"
	"sync"
)

// API-equivalent prices, USD per million tokens.

type claudePrice struct{ input, output, cacheWrite5m, cacheWrite1h, cacheRead float64 }

var claudePrices = map[string]claudePrice{
	"fable-5-1":  {10, 50, 12.5, 20, 0.25},
	"fable-5":    {10, 50, 12.5, 20, 1},
	"opus-5-5":   {4, 20, 5, 8, 0.2},
	"opus-5":     {5, 25, 6.25, 10, 0.5},
	"sonnet-5":   {2, 10, 2.5, 4, 0.2},
	"opus-4-8":   {5, 25, 6.25, 10, 0.5},
	"opus-4-7":   {5, 25, 6.25, 10, 0.5},
	"opus-4-6":   {5, 25, 6.25, 10, 0.5},
	"opus-4-5":   {5, 25, 6.25, 10, 0.5},
	"opus-4-1":   {15, 75, 18.75, 30, 1.5},
	"opus-4":     {15, 75, 18.75, 30, 1.5},
	"sonnet-4-6": {3, 15, 3.75, 6, 0.3},
	"sonnet-4-5": {3, 15, 3.75, 6, 0.3},
	"sonnet-4":   {3, 15, 3.75, 6, 0.3},
	"sonnet-3-7": {3, 15, 3.75, 6, 0.3},
	"sonnet-3-5": {3, 15, 3.75, 6, 0.3},
	"haiku-4-5":  {1, 5, 1.25, 2, 0.1},
	"haiku-3-5":  {0.8, 4, 1, 1.6, 0.08},
	"haiku-3":    {0.25, 1.25, 0.3, 0.5, 0.03},
	"opus-3":     {15, 75, 18.75, 30, 1.5},
}

var (
	bracketSuffix = regexp.MustCompile(`\[.*?\]$`)
	// Version parts are one or two digits, so a snapshot date stays out of the key.
	claudeModelKey = regexp.MustCompile(`claude-(\w+-\d{1,2}(?:-\d{1,2})*)(?:-\d{8}|-v\d)?(?::\d)?$`)
)

var (
	keysMu sync.Mutex
	keys   = map[string]string{}
)

// claudeKey is the price key of a model id, remembered: a transcript names a handful of models a thousand times.
func claudeKey(model string) string {
	keysMu.Lock()
	k, ok := keys[model]
	keysMu.Unlock()
	if ok {
		return k
	}
	if m := claudeModelKey.FindStringSubmatch(bracketSuffix.ReplaceAllString(model, "")); m != nil {
		k = m[1]
	}
	keysMu.Lock()
	if len(keys) < 1024 {
		keys[model] = k
	}
	keysMu.Unlock()
	return k
}

func claudeCost(p claudePrice, input, output, cache5m, cache1h, cacheRead float64) float64 {
	const mtok = 1_000_000
	return (input/mtok)*p.input + (cache5m/mtok)*p.cacheWrite5m + (cache1h/mtok)*p.cacheWrite1h + (cacheRead/mtok)*p.cacheRead + (output/mtok)*p.output
}

// claudeCostByModel prices a call by its full model id; an unknown id is priced by the family its name mentions.
func claudeCostByModel(model string, input, output, cache5m, cache1h, cacheRead float64) float64 {
	if p, ok := claudePrices[claudeKey(model)]; ok {
		return claudeCost(p, input, output, cache5m, cache1h, cacheRead)
	}
	lower := strings.ToLower(model)
	p := claudePrices["sonnet-4-6"]
	if strings.Contains(lower, "opus") {
		p = claudePrices["opus-4-6"]
	} else if strings.Contains(lower, "haiku") {
		p = claudePrices["haiku-4-5"]
	}
	return claudeCost(p, input, output, cache5m, cache1h, cacheRead)
}

type openAIPrice struct {
	input, output float64
	cachedInput   *float64
}

func f(v float64) *float64 { return &v }

var openAIPrices = map[string]openAIPrice{
	"gpt-5.5":             {5, 30, f(0.5)},
	"gpt-5.4":             {2.5, 15, f(0.25)},
	"gpt-5.4-mini":        {0.75, 4.5, f(0.075)},
	"gpt-5.4-nano":        {0.2, 1.25, f(0.02)},
	"gpt-5.2-codex":       {1.75, 14, f(0.175)},
	"gpt-5.2-chat-latest": {1.75, 14, f(0.175)},
	"gpt-5.2":             {1.75, 14, f(0.175)},
	"gpt-5.1-codex-max":   {1.25, 10, f(0.125)},
	"gpt-5.1-codex":       {1.25, 10, f(0.125)},
	"gpt-5.1-chat-latest": {1.25, 10, f(0.125)},
	"gpt-5.1":             {1.25, 10, f(0.125)},
	"gpt-5-codex":         {1.25, 10, f(0.125)},
	"gpt-5-chat-latest":   {1.25, 10, f(0.125)},
	"gpt-5-mini":          {0.25, 2, f(0.025)},
	"gpt-5-nano":          {0.05, 0.4, f(0.005)},
	"gpt-5":               {1.25, 10, f(0.125)},
	"gpt-4.1-mini":        {0.4, 1.6, f(0.1)},
	"gpt-4.1-nano":        {0.1, 0.4, f(0.025)},
	"gpt-4.1":             {2, 8, f(0.5)},
	"gpt-4o-mini":         {0.15, 0.6, f(0.075)},
	"gpt-4o":              {2.5, 10, f(1.25)},
}

// openAIKeys are the price keys longest first, as a prefix match tries them.
var openAIKeys = func() []string {
	keys := make([]string, 0, len(openAIPrices))
	for k := range openAIPrices {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	sort.SliceStable(keys, func(i, j int) bool { return len(keys[i]) > len(keys[j]) })
	return keys
}()

var (
	openAIPrefix   = regexp.MustCompile(`^(openai/|models/)`)
	openAIDateDash = regexp.MustCompile(`-\d{4}-\d{2}-\d{2}$`)
	openAIDateFlat = regexp.MustCompile(`-\d{8}$`)
)

func openAIPriceOf(model string) (openAIPrice, bool) {
	n := jscompat.Trim(strings.ToLower(model))
	n = openAIPrefix.ReplaceAllString(n, "")
	n = openAIDateDash.ReplaceAllString(n, "")
	n = openAIDateFlat.ReplaceAllString(n, "")
	if p, ok := openAIPrices[n]; ok {
		return p, true
	}
	for _, k := range openAIKeys {
		if n == k || strings.HasPrefix(n, k+"-") {
			return openAIPrices[k], true
		}
	}
	return openAIPrice{}, false
}

// openAICost prices a call whose input includes the cached part; false for a model without a price.
func openAICost(model string, input, cachedInput, output float64) (float64, bool) {
	if model == "" {
		return 0, false
	}
	p, ok := openAIPriceOf(model)
	if !ok {
		return 0, false
	}
	cached := math.Max(0, cachedInput)
	nonCached := math.Max(0, input-cached)
	cachedPrice := p.input
	if p.cachedInput != nil {
		cachedPrice = *p.cachedInput
	}
	const mtok = 1_000_000
	return (nonCached/mtok)*p.input + (cached/mtok)*cachedPrice + (math.Max(0, output)/mtok)*p.output, true
}
