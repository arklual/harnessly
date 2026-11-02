package analytics

import (
	"math"

	"github.com/ly-solutions/harnessly/internal/hub/store"
	"github.com/ly-solutions/harnessly/internal/hub/usage"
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

func fundingOf(f string) string {
	if f == store.FundingOrg {
		return store.FundingOrg
	}
	return store.FundingPersonal
}

func accountLabel(a store.Account, ok bool) string { return usage.AccountLabel(a, ok) }
