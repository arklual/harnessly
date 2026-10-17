package agent

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"strings"
	"time"
)

var b64 = base64.RawURLEncoding

// Claims of the tokens the agent signs. Empty fields are left out.
type Claims struct {
	Sub string `json:"sub,omitempty"`
	Aud string `json:"aud,omitempty"`
	Iat int64  `json:"iat"`
	Exp int64  `json:"exp"`
}

// SignHS256 signs claims valid from now for ttl.
func SignHS256(secret []byte, sub, aud string, ttl time.Duration) string {
	now := time.Now().Unix()
	payload, _ := json.Marshal(Claims{Sub: sub, Aud: aud, Iat: now, Exp: now + int64(ttl/time.Second)})
	signing := b64.EncodeToString([]byte(`{"alg":"HS256"}`)) + "." + b64.EncodeToString(payload)
	mac := hmac.New(sha256.New, secret)
	mac.Write([]byte(signing))
	return signing + "." + b64.EncodeToString(mac.Sum(nil))
}

var errToken = errors.New("invalid token")

// VerifyHS256 accepts a compact HS256 token signed with secret, naming audience, not expired and already valid.
func VerifyHS256(secret []byte, token, audience string, now time.Time) error {
	parts := strings.Split(token, ".")
	if len(parts) != 3 {
		return errToken
	}
	rawHeader, err := b64.DecodeString(parts[0])
	if err != nil {
		return errToken
	}
	var header map[string]any
	if json.Unmarshal(rawHeader, &header) != nil || header["alg"] != "HS256" {
		return errToken
	}
	if _, ok := header["crit"]; ok {
		return errToken
	}
	if b, ok := header["b64"]; ok && b != true {
		return errToken
	}
	sig, err := b64.DecodeString(parts[2])
	if err != nil {
		return errToken
	}
	mac := hmac.New(sha256.New, secret)
	mac.Write([]byte(parts[0] + "." + parts[1]))
	if !hmac.Equal(sig, mac.Sum(nil)) {
		return errToken
	}
	rawPayload, err := b64.DecodeString(parts[1])
	if err != nil {
		return errToken
	}
	var payload map[string]any
	if json.Unmarshal(rawPayload, &payload) != nil {
		return errToken
	}
	nowSec := float64(now.Unix())
	for _, k := range []string{"iat", "exp", "nbf"} {
		if v, ok := payload[k]; ok {
			if _, isNum := v.(float64); !isNum {
				return errToken
			}
		}
	}
	if exp, ok := payload["exp"].(float64); ok && exp <= nowSec {
		return errors.New("token expired")
	}
	if nbf, ok := payload["nbf"].(float64); ok && nbf > nowSec {
		return errors.New("token not yet valid")
	}
	switch aud := payload["aud"].(type) {
	case string:
		if aud == audience {
			return nil
		}
	case []any:
		for _, a := range aud {
			if a == audience {
				return nil
			}
		}
	}
	return errors.New("wrong audience")
}
