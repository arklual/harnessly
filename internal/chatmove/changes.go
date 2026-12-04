package chatmove

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
)

// MaxChanges bounds the combined Git patches and pack carried in a move.
const MaxChanges = 4 << 20

// WorktreeChanges preserves staged changes separately from the worktree and
// carries a bounded Git bundle when the target may need an unpublished commit.
type WorktreeChanges struct {
	Index    []byte `json:"index,omitempty"`
	Worktree []byte `json:"worktree,omitempty"`
	Bundle   []byte `json:"bundle,omitempty"`
}

var errChanges = errors.New("working tree changes cannot be transferred")

func (c WorktreeChanges) size() int { return len(c.Index) + len(c.Worktree) + len(c.Bundle) }

type changeWriter struct {
	limitWriter
	exceeded bool
}

func (w *changeWriter) Write(data []byte) (int, error) {
	n, err := w.limitWriter.Write(data)
	w.exceeded = w.exceeded || err != nil
	return n, err
}

func gitRaw(ctx context.Context, dir string, stdin io.Reader, stdout io.Writer, args ...string) error {
	ctx, cancel := context.WithTimeout(ctx, gitTimeout)
	defer cancel()
	cmd := exec.CommandContext(ctx, "git", append([]string{"-C", dir}, args...)...)
	cmd.Env = append(os.Environ(), "GIT_TERMINAL_PROMPT=0", "GIT_OPTIONAL_LOCKS=0", "LC_ALL=C")
	cmd.Stdin = stdin
	cmd.Stdout = stdout
	return cmd.Run()
}

func changesBase(ctx context.Context, r *Repo) string {
	upstream, err := git(ctx, r.Root, "rev-parse", "--verify", "@{upstream}^{commit}")
	if err == nil && validCommit(upstream) {
		base, _ := git(ctx, r.Root, "merge-base", r.Commit, upstream)
		return base
	}
	refs, _ := git(ctx, r.Root, "for-each-ref", "--merged="+r.Commit, "--sort=-committerdate", "--count=1",
		"--format=%(objectname)", "refs/remotes/origin/")
	if validCommit(refs) {
		return refs
	}
	parent, _ := git(ctx, r.Root, "rev-parse", "--verify", r.Commit+"^")
	if validCommit(parent) {
		return parent
	}
	return ""
}

func collectChanges(ctx context.Context, r *Repo, includeBundle bool) (WorktreeChanges, string, error) {
	var changes WorktreeChanges
	var out bytes.Buffer
	run := func(limit int, args ...string) error {
		out.Reset()
		return gitRaw(ctx, r.Root, nil, &limitWriter{w: &out, left: int64(limit)}, args...)
	}
	if err := run(MaxChanges, "ls-files", "-u", "-z"); err != nil || out.Len() > 0 {
		return changes, "", errChanges
	}
	diff := []string{"diff", "--binary", "--full-index", "--no-ext-diff", "--no-textconv", "--no-renames"}
	staged := append(append([]string{}, diff...), "--cached", r.Commit, "--", ".", ":(exclude).worktrees")
	if err := run(MaxChanges, staged...); err != nil {
		return changes, "", err
	}
	changes.Index = bytes.Clone(out.Bytes())
	if err := run(MaxChanges-len(changes.Index), append(diff, "--", ".", ":(exclude).worktrees")...); err != nil {
		return changes, "", err
	}
	var work bytes.Buffer
	work.Write(out.Bytes())
	if err := run(MaxChanges, "ls-files", "--others", "--exclude-standard", "-z", "--", ".", ":(exclude).worktrees"); err != nil {
		return changes, "", err
	}
	names := bytes.SplitSeq(bytes.Clone(out.Bytes()), []byte{0})
	for raw := range names {
		name := string(raw)
		if name == "" {
			continue
		}
		meta, err := os.Lstat(filepath.Join(r.Root, name))
		if err != nil || (!meta.Mode().IsRegular() && meta.Mode()&os.ModeSymlink == 0) {
			return changes, "", errChanges
		}
		before := work.Len()
		limited := &changeWriter{limitWriter: limitWriter{w: &work, left: int64(MaxChanges - len(changes.Index) - before)}}
		err = gitRaw(ctx, r.Root, nil, limited,
			"diff", "--no-index", "--binary", "--full-index", "--no-ext-diff", "--no-textconv", "--", os.DevNull, name)
		var exit *exec.ExitError
		if limited.exceeded || err == nil || !errors.As(err, &exit) || exit.ExitCode() != 1 || work.Len() == before {
			return changes, "", errChanges
		}
	}
	changes.Worktree = work.Bytes()
	if bytes.Contains(changes.Index, []byte("Subproject commit ")) || bytes.Contains(changes.Worktree, []byte("Subproject commit ")) {
		return changes, "", errChanges
	}
	base := ""
	if includeBundle {
		if base = changesBase(ctx, r); base != "" && base != r.Commit {
			if err := run(MaxChanges-changes.size(), "bundle", "create", "-", "HEAD", "^"+base); err != nil {
				return changes, "", err
			}
			changes.Bundle = bytes.Clone(out.Bytes())
		} else {
			base = ""
		}
	}
	return changes, base, nil
}

func changesDigest(commit string, c WorktreeChanges) string {
	// Exclude the Git bundle. Its pack representation may vary for the same commit.
	data, _ := json.Marshal([]any{commit, c.Index, c.Worktree})
	sum := sha256.Sum256(data)
	return hex.EncodeToString(sum[:])
}

func unpackCommit(ctx context.Context, repo *Repo, p Project, raw []byte) error {
	if hasCommit(ctx, repo.Root, p.Commit) {
		return nil
	}
	if p.BundleBase == "" || !hasCommit(ctx, repo.Root, p.BundleBase) || len(raw) == 0 {
		return errChanges
	}
	file, err := os.CreateTemp("", "harnessly-move-*.bundle")
	if err != nil {
		return err
	}
	defer os.Remove(file.Name())
	_, err = file.Write(raw)
	err = errors.Join(err, file.Close())
	if err != nil {
		return err
	}
	heads, err := git(ctx, repo.Root, "bundle", "list-heads", file.Name())
	if err != nil || strings.TrimSpace(heads) != p.Commit+" HEAD" {
		return errChanges
	}
	// Unpacking adds objects without pulling into a branch, updating refs or running checkout hooks.
	if _, err := git(ctx, repo.Root, "bundle", "unbundle", file.Name()); err != nil || !hasCommit(ctx, repo.Root, p.Commit) {
		return errChanges
	}
	return nil
}

func applyChanges(ctx context.Context, dir string, c WorktreeChanges) error {
	if len(c.Index) != 0 {
		if err := gitRaw(ctx, dir, bytes.NewReader(c.Index), io.Discard, "apply", "--binary", "--index", "-"); err != nil {
			return err
		}
	}
	if len(c.Worktree) != 0 {
		return gitRaw(ctx, dir, bytes.NewReader(c.Worktree), io.Discard, "apply", "--binary", "-")
	}
	return nil
}
