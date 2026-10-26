package handoff

import (
	"bytes"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"regexp"
	"time"

	"github.com/ly-solutions/harnessly/internal/wire"
)

const (
	artifactDraftTTL = 24 * time.Hour
	artifactBuffer   = 64 * 1024
)

var (
	ErrNoCompleteHistory = errors.New("handoff: transcript has no complete record")
	ErrArtifactNotFound  = errors.New("handoff: artifact not found")
	artifactIDPattern    = regexp.MustCompile(`^[a-f0-9]{32}$`)
)

// ArtifactStore keeps handoff material in private server-owned paths. Draft history is bound to both conversations;
// claimed material is bound to the conversation whose CLI may read it.
type ArtifactStore struct {
	root string
	now  func() time.Time
}

// NewArtifactStore opens the private handoff store below dataDir and removes expired, unclaimed drafts.
func NewArtifactStore(dataDir string) (*ArtifactStore, error) {
	s := &ArtifactStore{root: filepath.Join(dataDir, "v2", "handoffs"), now: time.Now}
	for _, dir := range []string{s.root, s.draftsDir(), s.claimedDir()} {
		if err := privateDir(dir); err != nil {
			return nil, err
		}
	}
	if err := s.cleanupDrafts(); err != nil {
		return nil, err
	}
	return s, nil
}

func privateDir(path string) error {
	if err := os.MkdirAll(path, 0o700); err != nil {
		return err
	}
	return os.Chmod(path, 0o700)
}

func (s *ArtifactStore) draftsDir() string  { return filepath.Join(s.root, "drafts") }
func (s *ArtifactStore) claimedDir() string { return filepath.Join(s.root, "claimed") }

func artifactOwner(id string) string {
	sum := sha256.Sum256([]byte(id))
	return hex.EncodeToString(sum[:16])
}

func (s *ArtifactStore) draftDir(sourceID, targetID string) string {
	return filepath.Join(s.draftsDir(), artifactOwner(sourceID), targetID)
}

// Target returns the server-reserved destination of a draft without exposing a path to the page.
func (s *ArtifactStore) Target(sourceID, artifactID string) (string, error) {
	if !wire.ValidConvID(sourceID) || !validArtifactPart(artifactID) {
		return "", ErrArtifactNotFound
	}
	matches, err := filepath.Glob(filepath.Join(s.draftsDir(), artifactOwner(sourceID), "tab-*", artifactID+".jsonl"))
	if err != nil || len(matches) != 1 {
		return "", ErrArtifactNotFound
	}
	targetID := filepath.Base(filepath.Dir(matches[0]))
	if !wire.ValidConvID(targetID) {
		return "", ErrArtifactNotFound
	}
	return targetID, nil
}

func (s *ArtifactStore) draftPath(sourceID, artifactID, targetID string) string {
	return filepath.Join(s.draftDir(sourceID, targetID), artifactID+".jsonl")
}

func (s *ArtifactStore) claimedPath(targetID, artifactID string) string {
	return filepath.Join(s.claimedDir(), artifactOwner(targetID), artifactID+".jsonl")
}

func validArtifactPart(id string) bool { return artifactIDPattern.MatchString(id) }

func nextArtifactID() (string, error) {
	var raw [16]byte
	if _, err := io.ReadFull(rand.Reader, raw[:]); err != nil {
		return "", err
	}
	return hex.EncodeToString(raw[:]), nil
}

// Snapshot copies the transcript size observed at open time, preserving every newline-terminated JSONL record and
// discarding only an actively-written trailing record. It never loads the transcript into memory as a whole.
func (s *ArtifactStore) Snapshot(sourceID, transcriptPath, targetID string) (wire.HandoffArtifact, error) {
	if !wire.ValidConvID(sourceID) || !wire.ValidConvID(targetID) {
		return wire.HandoffArtifact{}, errors.New("handoff: invalid conversation id")
	}
	if err := s.cleanupDrafts(); err != nil {
		return wire.HandoffArtifact{}, err
	}
	source, err := os.Open(transcriptPath)
	if err != nil {
		return wire.HandoffArtifact{}, err
	}
	defer source.Close()
	info, err := source.Stat()
	if err != nil {
		return wire.HandoffArtifact{}, err
	}
	id, err := nextArtifactID()
	if err != nil {
		return wire.HandoffArtifact{}, err
	}
	dir := s.draftDir(sourceID, targetID)
	if err := privateDir(dir); err != nil {
		return wire.HandoffArtifact{}, err
	}
	tmp := filepath.Join(dir, "."+id+".tmp")
	file, err := os.OpenFile(tmp, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0o600)
	if err != nil {
		return wire.HandoffArtifact{}, err
	}
	keep := int64(0)
	written := int64(0)
	buf := make([]byte, artifactBuffer)
	limited := io.LimitReader(source, info.Size())
	for {
		n, readErr := limited.Read(buf)
		if n > 0 {
			if _, err = file.Write(buf[:n]); err != nil {
				break
			}
			if at := bytes.LastIndexByte(buf[:n], '\n'); at >= 0 {
				keep = written + int64(at) + 1
			}
			written += int64(n)
		}
		if errors.Is(readErr, io.EOF) {
			break
		}
		if readErr != nil {
			err = readErr
			break
		}
	}
	if err == nil && written != info.Size() {
		err = io.ErrUnexpectedEOF
	}
	if err == nil && keep == 0 {
		err = ErrNoCompleteHistory
	}
	if err == nil {
		err = file.Truncate(keep)
	}
	if closeErr := file.Close(); err == nil {
		err = closeErr
	}
	if err != nil {
		_ = os.Remove(tmp)
		return wire.HandoffArtifact{}, err
	}
	target := s.draftPath(sourceID, id, targetID)
	if err := os.Rename(tmp, target); err != nil {
		_ = os.Remove(tmp)
		return wire.HandoffArtifact{}, err
	}
	return wire.HandoffArtifact{ID: id, Bytes: keep}, nil
}

// Claim atomically moves a draft to the target conversation. A draft can be claimed only once and only by the source
// and target pair it was created for.
func (s *ArtifactStore) Claim(sourceID, artifactID, targetID string) (string, int64, error) {
	if !wire.ValidConvID(sourceID) || !wire.ValidConvID(targetID) || !validArtifactPart(artifactID) {
		return "", 0, ErrArtifactNotFound
	}
	from := s.draftPath(sourceID, artifactID, targetID)
	info, err := os.Stat(from)
	if errors.Is(err, os.ErrNotExist) {
		return "", 0, ErrArtifactNotFound
	}
	if err != nil {
		return "", 0, err
	}
	dir := filepath.Join(s.claimedDir(), artifactOwner(targetID))
	if err := privateDir(dir); err != nil {
		return "", 0, err
	}
	to := s.claimedPath(targetID, artifactID)
	if err := os.Rename(from, to); errors.Is(err, os.ErrNotExist) {
		return "", 0, ErrArtifactNotFound
	} else if err != nil {
		return "", 0, err
	}
	return to, info.Size(), nil
}

// PutText stores approved editable handoff text directly for a target conversation and returns its private path.
func (s *ArtifactStore) PutText(targetID, text string) (string, int64, error) {
	if !wire.ValidConvID(targetID) || text == "" {
		return "", 0, errors.New("handoff: invalid artifact text")
	}
	id, err := nextArtifactID()
	if err != nil {
		return "", 0, err
	}
	dir := filepath.Join(s.claimedDir(), artifactOwner(targetID))
	if err := privateDir(dir); err != nil {
		return "", 0, err
	}
	tmp := filepath.Join(dir, "."+id+".tmp")
	if err := os.WriteFile(tmp, []byte(text), 0o600); err != nil {
		return "", 0, err
	}
	target := s.claimedPath(targetID, id)
	if err := os.Rename(tmp, target); err != nil {
		_ = os.Remove(tmp)
		return "", 0, err
	}
	return target, int64(len(text)), nil
}

func (s *ArtifactStore) cleanupDrafts() error {
	cutoff := s.now().Add(-artifactDraftTTL)
	return filepath.Walk(s.draftsDir(), func(path string, info os.FileInfo, err error) error {
		if err != nil {
			return err
		}
		if info.IsDir() || !info.ModTime().Before(cutoff) {
			return nil
		}
		if err := os.Remove(path); err != nil && !errors.Is(err, os.ErrNotExist) {
			return fmt.Errorf("remove stale handoff draft: %w", err)
		}
		return nil
	})
}
