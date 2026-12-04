package hubproto

import "encoding/json"

// Notifications for a native app (the iOS shell, HRN-1903) go through Apple's push service with the developer
// account's key, which only the hub holds. The runtime of a machine hands such a notification to its agent, the agent
// sends it to the machine's own hub as the event push.apns, and the hub answers with the op push.apns.result: Apple's
// HTTP status, 410 for a device token that is gone (the runtime then forgets that device). A hub without the key
// answers 501. Nothing is kept on the way.

const (
	// EventPushAPNs carries {"event":"push.apns", …APNsPush}; the hub answers each with OpPushAPNsResult.
	EventPushAPNs = "push.apns"
	// OpPushAPNsResult is the hub's answer: an APNsPushResult.
	OpPushAPNsResult = "push.apns.result"
)

// APNsPush is one notification for one device of the machine's person.
type APNsPush struct {
	RequestID string `json:"requestId"`
	// Env is "production" (TestFlight, the App Store) or "sandbox" (a build from Xcode).
	Env   string `json:"env"`
	Token string `json:"token"`
	// Payload is the JSON Apple delivers to the app, at most 4 KB.
	Payload    json.RawMessage `json:"payload"`
	CollapseID string          `json:"collapseId,omitempty"`
	Urgent     bool            `json:"urgent,omitempty"`
}

// APNsPushResult is the hub's answer: Status is Apple's HTTP status (0 when Apple was not reached).
type APNsPushResult struct {
	RequestID string `json:"requestId"`
	Status    int    `json:"status"`
	Error     string `json:"error,omitempty"`
}
