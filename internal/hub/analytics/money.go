package analytics

import (
	"context"
	"math"
	"time"

	"github.com/ly-solutions/harnessly/internal/hub/store"
)

// Currency is the rate the shown amounts of an answer use.
type Currency struct {
	Code     string  `json:"code"`
	PerUSD   float64 `json:"perUsd"`
	RateDate string  `json:"rateDate"`
	Source   string  `json:"source"`
}

// Money is an amount in USD and in the shown currency.
type Money struct {
	USD   float64 `json:"usd"`
	Shown float64 `json:"shown"`
}

// noRate is the currency while the hub knows no exchange rate: amounts are shown in dollars (analytics.md, «Money and
// periods», source 'none').
func noRate(s span) Currency {
	return Currency{Code: "USD", PerUSD: 1, RateDate: monthStart(s.from, s.loc).Format(day), Source: "none"}
}

func round(v float64, places int) float64 {
	p := math.Pow(10, float64(places))
	return math.Round(v*p) / p
}

func (c Currency) money(micros int64) Money {
	usd := float64(micros) / 1e6
	return Money{USD: round(usd, 4), Shown: round(usd*c.PerUSD, 2)}
}

// payer computes paid: on a key or a prepaid balance it is the list price; on a subscription, the account's monthly fee
// split in proportion to everyone's list on it in that calendar month; nothing on an account the hub does not know.
type payer struct {
	st       store.Store
	loc      *time.Location
	accounts map[string]store.Account
	totals   map[string]map[int64]int64 // account → month start (ms) → everyone's list in the month
}

func newPayer(ctx context.Context, st store.Store, loc *time.Location, accountIDs []string) (*payer, error) {
	ids := make([]string, 0, len(accountIDs))
	seen := map[string]bool{}
	for _, id := range accountIDs {
		if id != "" && !seen[id] {
			seen[id] = true
			ids = append(ids, id)
		}
	}
	accounts, err := st.AccountsByIDs(ctx, ids)
	if err != nil {
		return nil, err
	}
	return &payer{st: st, loc: loc, accounts: accounts, totals: map[string]map[int64]int64{}}, nil
}

func (p *payer) account(id string) (store.Account, bool) {
	a, ok := p.accounts[id]
	return a, ok
}

// paid is what list micro-dollars spent at `at` (epoch ms) on the account cost.
func (p *payer) paid(ctx context.Context, accountID string, at, list int64) (int64, error) {
	a, ok := p.accounts[accountID]
	if !ok {
		return 0, nil
	}
	switch a.Kind {
	case "api_key", "prepaid":
		return list, nil
	case "subscription":
	default:
		return 0, nil
	}
	if a.MonthlyFeeMicros <= 0 || list <= 0 {
		return 0, nil
	}
	m := monthStart(time.UnixMilli(at), p.loc)
	key := m.UnixMilli()
	byMonth := p.totals[accountID]
	if byMonth == nil {
		byMonth = map[int64]int64{}
		p.totals[accountID] = byMonth
	}
	total, ok := byMonth[key]
	if !ok {
		sums, err := p.st.AccountListTotals(ctx, []string{accountID}, key, m.AddDate(0, 1, 0).UnixMilli())
		if err != nil {
			return 0, err
		}
		total = sums[accountID]
		byMonth[key] = total
	}
	if total <= 0 {
		return 0, nil
	}
	return int64(math.Round(float64(a.MonthlyFeeMicros) * float64(list) / float64(total))), nil
}

func fundingOf(f string) string {
	if f == store.FundingOrg {
		return store.FundingOrg
	}
	return store.FundingPersonal
}

// accountLabel is the account's name, or its provider and plan while nobody has named it.
func accountLabel(a store.Account, ok bool) string {
	switch {
	case !ok:
		return "Неизвестный аккаунт"
	case a.Label != "":
		return a.Label
	case a.Plan != "":
		return a.Provider + " " + a.Plan
	case a.Kind == "api_key":
		return a.Provider + " ключ"
	case a.Kind == "subscription":
		return a.Provider + " подписка"
	}
	return a.Provider
}
