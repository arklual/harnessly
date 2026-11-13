package agents

import "strings"

// ClaudeSubscriptionToken says whether a value is the token of a Claude subscription's sign-in (what the CLI's own
// login and `claude setup-token` give) and not a key of the API. A machine has one sign-in by a subscription, the
// CLI's own: such a token is never taken as the key or a variable of a provider, which would be a second one.
func ClaudeSubscriptionToken(v string) bool {
	return strings.HasPrefix(strings.TrimSpace(v), "sk-ant-oat")
}
