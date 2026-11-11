package heavy

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// nodeTree is a git tree with a web/ package: its scripts and a pnpm lockfile.
func nodeTree(t *testing.T) (top, web string) {
	t.Helper()
	top = t.TempDir()
	web = filepath.Join(top, "web")
	for _, d := range []string{filepath.Join(top, ".git"), filepath.Join(web, "src")} {
		if err := os.MkdirAll(d, 0o755); err != nil {
			t.Fatal(err)
		}
	}
	pkg := `{"scripts": {
		"test": "vitest run",
		"typecheck": "tsc -p tsconfig.app.json --noEmit",
		"lint": "eslint . && prettier --check src",
		"lint:fix": "eslint --fix .",
		"check": "pnpm typecheck && pnpm run lint",
		"build": "tsc -b && vite build",
		"e2e": "playwright test",
		"piped": "vitest run | tee out.txt",
		"env": "NODE_ENV=test cross-env TZ=UTC vitest run"
	}}`
	for p, s := range map[string]string{filepath.Join(web, "package.json"): pkg, filepath.Join(web, "pnpm-lock.yaml"): "lockfileVersion: '9.0'\n"} {
		if err := os.WriteFile(p, []byte(s), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	return top, web
}

func TestNodeChecksGoRemoteAndCallsThatWriteStay(t *testing.T) {
	top, web := nodeTree(t)
	for _, c := range []struct {
		call string
		want bool
	}{
		{"npx tsc --noEmit -p .", true},
		{"npx tsc -p tsconfig.app.json --noEmit", true},
		{"npx vitest run app/hub", true},
		{"npx vitest run src/x.test.ts -t name", true},
		{"npx eslint src/a.ts", true},
		{"npm exec vitest run app/hub-api", true},
		{"pnpm exec tsc --noEmit", true},
		{"pnpm vitest run", true},
		{"pnpm test", true},
		{"npm test -- src/x.test.ts", true},
		{"pnpm typecheck", true},
		{"pnpm run lint", true},
		{"pnpm check", true},
		{"npm run env", true},
		{"npx tsc", false},
		{"npx tsc -b", false},
		{"npx tsc --noEmit=false", false},
		{"npx vitest run -u", false},
		{"npx vitest run --coverage", false},
		{"npx vitest run --browser.enabled", false},
		{"npx eslint --fix src", false},
		{"npx -p typescript tsc --noEmit", false},
		{"npx playwright test", false},
		{"npm exec playwright test -c playwright.hub.config.ts", false},
		{"pnpm run lint:fix", false},
		{"pnpm build", false},
		{"pnpm e2e", false},
		{"pnpm piped", false},
		{"pnpm -r test", false},
		{"pnpm --filter web test", false},
		{"npm --prefix web test", false},
		{"pnpm dlx vitest run", false},
		{"pnpm missing", false},
	} {
		w := strings.Fields(c.call)
		deps, got := nodeFits(w[0], w[1:], filepath.Join(web, "src"), top)
		if got != c.want {
			t.Errorf("%s: remote %v, want %v", c.call, got, c.want)
		}
		if got && deps != web {
			t.Errorf("%s: deps from %q, want %q", c.call, deps, web)
		}
	}
	if _, ok := nodeFits("npx", []string{"vitest", "run"}, top, top); ok {
		t.Error("a call above the lockfile went remote")
	}
}

func TestANodeCheckInstallsOnceThenRunsOnTheRemoteMachine(t *testing.T) {
	f, tree, remote := remoteFixture(t)
	web := filepath.Join(tree, "web")
	if err := os.MkdirAll(web, 0o755); err != nil {
		t.Fatal(err)
	}
	for p, s := range map[string]string{
		filepath.Join(web, "package.json"):   `{"scripts": {"test": "vitest run"}}`,
		filepath.Join(web, "pnpm-lock.yaml"): "lockfileVersion: '9.0'\n",
		// pnpm install puts a vitest into node_modules/.bin; npx is not used, the .bin comes first on PATH.
		filepath.Join(f.real, "pnpm"): "#!/bin/sh\necho \"pnpm $*\" >>\"$HOME/installs\"\nmkdir -p node_modules/.bin\n" +
			"printf '#!/bin/sh\\necho \"vitest dir=$PWD args=$*\"\\n' >node_modules/.bin/vitest\nchmod +x node_modules/.bin/vitest\n",
		filepath.Join(f.real, "npx"): "#!/bin/sh\nexec \"$@\"\n",
	} {
		if err := os.WriteFile(p, []byte(s), 0o755); err != nil {
			t.Fatal(err)
		}
	}
	// The remote root is under the remote home, as by default: the wrapper starts there.
	home := t.TempDir()
	f.env["HOME"] = home
	f.env[envRemoteRoot] = "cache"
	remote = filepath.Join(home, "cache")
	f.wd = web
	for i := 0; i < 2; i++ {
		if code := f.run("npx", "vitest", "run", "src"); code != 0 {
			t.Fatalf("run %d: exit %d: %s", i, code, f.stderr.String())
		}
		if want := "vitest dir=" + filepath.Join(remote, web) + " args=run src"; !strings.Contains(f.stdout.String(), want) {
			t.Fatalf("run %d: stdout %q, want %q", i, f.stdout.String(), want)
		}
	}
	b, _ := os.ReadFile(filepath.Join(home, "installs"))
	if n := strings.Count(string(b), "pnpm install --frozen-lockfile"); n != 1 {
		t.Errorf("installs %q, want one", b)
	}

	// A lockfile that does not install runs the call here, and is not tried again until it changes.
	if err := os.WriteFile(filepath.Join(web, "pnpm-lock.yaml"), []byte("lockfileVersion: '9.1'\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(f.real, "pnpm"), []byte("#!/bin/sh\necho \"pnpm $*\" >>\"$HOME/installs\"\necho ERR_PNPM_FETCH_401 >&2\nexit 1\n"), 0o755); err != nil {
		t.Fatal(err)
	}
	for i := 0; i < 2; i++ {
		f.run("npx", "vitest", "run")
		if !strings.Contains(f.stderr.String(), "node_modules did not install there") {
			t.Fatalf("failed install %d: stderr %q", i, f.stderr.String())
		}
	}
	b, _ = os.ReadFile(filepath.Join(home, "installs"))
	if n := strings.Count(string(b), "pnpm install"); n != 2 {
		t.Errorf("installs %q, want the failed lockfile tried once", b)
	}
}
