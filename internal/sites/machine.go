package sites

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"strconv"
	"strings"
	"time"
)

// A publishing session is what a machine of a space gets from the hub for its signed request: a token that lets the
// machine's runtime make and deploy sites of that space for a while (the «Опубликовать» of a Sinopia project, a
// folder deployed from the machine). It is signed with the sites key and keeps nothing in the database.

const (
	machinePrefix = "hsm_"
	// MachineSessionTTL is how long a publishing session lasts.
	MachineSessionTTL = 30 * time.Minute
)

var machineEnc = base64.RawURLEncoding

func (s *Service) machineMAC(payload string) []byte {
	m := hmac.New(sha256.New, s.cfg.Key)
	_, _ = m.Write([]byte("harnessly-sites-machine/v1\x00"))
	_, _ = m.Write([]byte(payload))
	return m.Sum(nil)
}

// MachineSession makes the token of a machine named name for the space; it works until the returned time.
func (s *Service) MachineSession(space, name string) (string, time.Time) {
	exp := s.now().Add(MachineSessionTTL)
	payload := machineEnc.EncodeToString([]byte(space)) + "." + machineEnc.EncodeToString([]byte(name)) + "." + strconv.FormatInt(exp.Unix(), 10)
	return machinePrefix + payload + "." + machineEnc.EncodeToString(s.machineMAC(payload)), exp
}

// machineOf reads a publishing session: the space and the machine's name.
func (s *Service) machineOf(token string) (space, name string, ok bool) {
	rest, found := strings.CutPrefix(token, machinePrefix)
	if !found {
		return "", "", false
	}
	parts := strings.Split(rest, ".")
	if len(parts) != 4 {
		return "", "", false
	}
	payload := strings.Join(parts[:3], ".")
	mac, err := machineEnc.DecodeString(parts[3])
	if err != nil || !hmac.Equal(mac, s.machineMAC(payload)) {
		return "", "", false
	}
	exp, err := strconv.ParseInt(parts[2], 10, 64)
	if err != nil || !s.now().Before(time.Unix(exp, 0)) {
		return "", "", false
	}
	sp, err1 := machineEnc.DecodeString(parts[0])
	nm, err2 := machineEnc.DecodeString(parts[1])
	if err1 != nil || err2 != nil {
		return "", "", false
	}
	return string(sp), string(nm), true
}
