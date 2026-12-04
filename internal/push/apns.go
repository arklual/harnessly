package push

import (
	"context"
	"encoding/json"

	"github.com/ly-solutions/harnessly/internal/apns"
)

// Native apps (the iOS shell, HRN-1903) get their notifications from Apple's push service: their subscription's
// endpoint is apns.Endpoint, and Send hands it to Config.APNs. The developer account's key is only the hub's, so a
// runtime's APNs is a relay to its hub over the machine's link.

// APNs sends one request and answers Apple's HTTP status (410 for a token that is gone, 0 when Apple was not reached).
type APNs interface {
	SendAPNs(ctx context.Context, req apns.Request) (int, error)
}

// apnsAlert and apnsPayload are the "aps" dictionary Apple reads and the fields the app reads on a tap.
type apnsAlert struct {
	Title    string `json:"title,omitempty"`
	Subtitle string `json:"subtitle,omitempty"`
	Body     string `json:"body,omitempty"`
}

type apnsAps struct {
	Alert             apnsAlert `json:"alert"`
	Sound             string    `json:"sound,omitempty"`
	ThreadID          string    `json:"thread-id,omitempty"`
	Category          string    `json:"category,omitempty"`
	InterruptionLevel string    `json:"interruption-level,omitempty"`
	MutableContent    int       `json:"mutable-content,omitempty"`
}

type apnsPayload struct {
	Aps         apnsAps `json:"aps"`
	Kind        string  `json:"kind"`
	TabID       string  `json:"tabId"`
	WorkspaceID string  `json:"workspaceId,omitempty"`
	URL         string  `json:"url,omitempty"`
	Machine     string  `json:"machine,omitempty"`
	Tag         string  `json:"tag,omitempty"`
}

// APNsPayload is the notification of msg as the iOS app gets it: the alert, one thread per conversation, and where a
// tap leads (the chat by its tab, or the URL of a pushed board). The buttons' single-use token is not sent: the app
// opens the chat, where the person answers.
func APNsPayload(msg Message) []byte {
	p := apnsPayload{
		Aps: apnsAps{
			Alert:    apnsAlert{Title: msg.Title, Body: msg.Body},
			Sound:    "default",
			ThreadID: msg.TabID,
		},
		Kind: msg.Kind, TabID: msg.TabID, WorkspaceID: msg.WorkspaceID, URL: msg.URL, Machine: msg.Machine, Tag: msg.Tag,
	}
	if msg.ConversationTitle != "" && msg.ConversationTitle != msg.Title {
		p.Aps.Alert.Subtitle = msg.ConversationTitle
	}
	if urgentKind(msg.Kind) {
		p.Aps.InterruptionLevel = "time-sensitive"
	}
	b, _ := json.Marshal(p)
	return b
}

func urgentKind(kind string) bool { return kind == "question" || kind == "approval" }

// apnsRequestOf is msg for the device of sub (an APNs subscription).
func apnsRequestOf(sub Subscription, msg Message) (apns.Request, bool) {
	env, token, ok := apns.ParseEndpoint(sub.Endpoint)
	if !ok {
		return apns.Request{}, false
	}
	return apns.Request{Env: env, Token: token, Payload: APNsPayload(msg), CollapseID: Topic(msg.Tag), Urgent: urgentKind(msg.Kind)}, true
}
