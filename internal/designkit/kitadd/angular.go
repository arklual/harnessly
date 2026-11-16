package kitadd

import (
	_ "embed"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strconv"
	"strings"

	"github.com/evanw/esbuild/pkg/api"

	"github.com/ly-solutions/harnessly/internal/designkit"
)

// Angular kits. A ready-made Angular library (@angular/material, primeng, @taiga-ui/*) becomes a kit the same way a
// React one does: the board is React, so the package's components are mounted by one Angular application started in
// the bundle (zoneless, createComponent on a host element) and each gets a React component of the same name in
// window.<Namespace>. Inputs are props, outputs are onXxx props, React children are projected through <ng-content>.

//go:embed angular_analyze.mjs
var angularAnalyzeScript []byte

//go:embed angular_theme_primeng.mjs
var primengThemeScript []byte

//go:embed angular_theme_taiga.mjs
var taigaThemeScript []byte

//go:embed angular_runtime.js
var angularRuntime string

// ngComponent is what the Angular types say about one component or host-like directive.
type ngComponent struct {
	Name        string     `json:"name"`
	Kind        string     `json:"kind"` // component | directive
	Entry       string     `json:"entry"`
	Selector    string     `json:"selector"`
	Standalone  bool       `json:"standalone"`
	Description string     `json:"description"`
	Inputs      []ngInput  `json:"inputs"`
	Outputs     []ngOutput `json:"outputs"`
	Slots       []string   `json:"slots"`
	_           struct{}   `json:"-"`
}

type ngInput struct {
	Name        string   `json:"name"`
	Prop        string   `json:"prop"`
	Type        string   `json:"type"`
	Values      []string `json:"values"`
	Required    bool     `json:"required"`
	Description string   `json:"description"`
}

type ngOutput struct {
	Name        string `json:"name"`
	Prop        string `json:"prop"`
	Description string `json:"description"`
}

type ngAnalysis struct {
	Entries    []string      `json:"entries"`
	Components []ngComponent `json:"components"`
}

// ngPreset is what a library needs besides its components: a theme stylesheet, providers, the class of the root.
type ngPreset struct {
	CSS       []string // stylesheets of the package (or of its dependencies) that carry the theme tokens
	Install   []string // packages the theme needs
	Imports   string   // JS imports for Providers
	Providers string   // JS statements that push to `providers`
	RootClass string
	PartOf    map[string]string // parts the name does not tell: component → the one it is drawn inside
	ThemeJS   []byte            // a node script (arg: build folder) that prints the stylesheet the library would build in a browser
}

var ngPresets = map[string]ngPreset{
	"primeng": {
		Install:   []string{"@primeuix/themes"},
		Imports:   "import { providePrimeNG } from 'primeng/config';\nimport Aura from '@primeuix/themes/aura';\n",
		Providers: "providers.push(providePrimeNG({ theme: { preset: Aura.default || Aura } }));",
		ThemeJS:   primengThemeScript,
	},
	"@taiga-ui/core": {
		Install: []string{"less", "@taiga-ui/styles", "@taiga-ui/design-tokens"},
		ThemeJS: taigaThemeScript,
	},
	"@taiga-ui/kit": {
		Install: []string{"less", "@taiga-ui/styles", "@taiga-ui/design-tokens"},
		ThemeJS: taigaThemeScript,
	},
	"@angular/material": {
		CSS:       []string{"@angular/material/prebuilt-themes/azure-blue.css"},
		RootClass: "mat-app-background mat-typography",
		PartOf: map[string]string{
			"Cell": "Table", "HeaderCell": "Table", "FooterCell": "Table", "Row": "Table", "HeaderRow": "Table", "FooterRow": "Table",
			"NoDataRow": "Table", "TextColumn": "Table", "NestedTreeNode": "Tree", "Tab": "TabGroup", "Step": "Stepper",
			"MonthView": "Calendar", "YearView": "Calendar", "MultiYearView": "Calendar", "StartDate": "DateRangeInput",
			"EndDate": "DateRangeInput", "GridTile": "GridList", "GridTileText": "GridList", "GridTileHeaderCssMatStyler": "GridList",
			"GridTileFooterCssMatStyler": "GridList", "StepContent": "Stepper", "StepHeader": "Stepper", "TabBody": "TabGroup",
			"TabHeader": "TabGroup", "TabLink": "TabNav", "TabNavPanel": "TabNav",
		},
	},
}

// isAngularPackage: the package declares @angular/core as a peer (or a dependency).
func isAngularPackage(dir, pkg string) bool {
	raw, err := os.ReadFile(filepath.Join(dir, "node_modules", filepath.FromSlash(pkg), "package.json"))
	if err != nil {
		return false
	}
	var pj struct {
		Peer map[string]string `json:"peerDependencies"`
		Deps map[string]string `json:"dependencies"`
	}
	if json.Unmarshal(raw, &pj) != nil {
		return false
	}
	_, a := pj.Peer["@angular/core"]
	_, b := pj.Deps["@angular/core"]
	return a || b
}

var majorRe = regexp.MustCompile(`(?:^|[\^~<>=|\s])v?(\d+)\.`)

// angularPeers lists what to install next to an Angular package: its peers at the lowest major their range allows.
func angularPeers(dir, pkg string) []string {
	raw, _ := os.ReadFile(filepath.Join(dir, "node_modules", filepath.FromSlash(pkg), "package.json"))
	var pj struct {
		Peer map[string]string `json:"peerDependencies"`
	}
	_ = json.Unmarshal(raw, &pj)
	set := map[string]bool{}
	coreMajor := ""
	for name, rng := range pj.Peer {
		if name == "react" || name == "react-dom" || name == "typescript" {
			continue
		}
		best := 0 // the lowest major the range names: a newer one may not exist yet
		for _, m := range majorRe.FindAllStringSubmatch(rng, -1) {
			if n, _ := strconv.Atoi(m[1]); n > 0 && n < 1000 && (best == 0 || n < best) {
				best = n
			}
		}
		if strings.Contains(rng, ">=") && !strings.ContainsAny(rng, "<^~|") {
			best = 0 // no upper bound (>=19): the package is built against the newest, take the latest
		}
		spec := name
		if best > 0 && (strings.HasPrefix(name, "@angular/") || strings.HasPrefix(name, "@taiga-ui/")) {
			spec = fmt.Sprintf("%s@%d", name, best)
		}
		if best == 0 && strings.HasPrefix(name, "@angular/") {
			spec = name + "@latest" // an installed older one is not kept
		}
		if name == "@angular/core" {
			coreMajor = strconv.Itoa(best)
		}
		set[spec] = true
	}
	if coreMajor == "" || coreMajor == "0" {
		coreMajor = "latest"
	}
	for _, n := range []string{"core", "common", "platform-browser", "compiler"} {
		if !hasPrefixSpec(set, "@angular/"+n) {
			set["@angular/"+n+"@"+coreMajor] = true
		}
	}
	if !hasPrefixSpec(set, "rxjs") {
		set["rxjs"] = true
	}
	return sortedSet(set)
}

func hasPrefixSpec(set map[string]bool, name string) bool {
	for s := range set {
		if s == name || strings.HasPrefix(s, name+"@") {
			return true
		}
	}
	return false
}

func analyzeAngular(o *Options, dir, pkg string) (*ngAnalysis, error) {
	script := filepath.Join(dir, ".kit-angular-analyze.mjs")
	if err := os.WriteFile(script, angularAnalyzeScript, 0o644); err != nil {
		return nil, err
	}
	run := o.Node
	if run == nil {
		run = func(dir string, args ...string) ([]byte, error) { return runCmd(dir, nil, "node", args...) }
	}
	out, err := run(dir, script, dir, pkg)
	if err != nil {
		return nil, err
	}
	var a ngAnalysis
	if err := json.Unmarshal(out, &a); err != nil {
		return nil, fmt.Errorf("the Angular types' reader answered something unreadable: %v", err)
	}
	return &a, nil
}

var (
	selTagRe  = regexp.MustCompile(`^[a-z][a-z0-9-]*`)
	selAttrRe = regexp.MustCompile(`\[([A-Za-z][\w-]*)(?:=["']?([^"'\]]*)["']?)?\]`)
)

// hostOf is the element to mount into, from the first alternative of a selector: button[matButton] → button with the
// attribute matButton; mat-checkbox → mat-checkbox; [tuiBadge] → div.
func hostOf(selector string) (tag string, attrs [][2]string) {
	first := strings.TrimSpace(strings.Split(selector, ",")[0])
	if i := strings.Index(first, ":not("); i >= 0 {
		first = first[:i]
	}
	tag = selTagRe.FindString(first)
	if tag == "" {
		tag = "div"
	}
	for _, m := range selAttrRe.FindAllStringSubmatch(first, -1) {
		attrs = append(attrs, [2]string{m[1], m[2]})
	}
	return tag, attrs
}

type ngRuntimeComp struct {
	ID        string      `json:"id"`
	Cls       string      `json:"cls"`
	Mod       int         `json:"mod"`
	Directive bool        `json:"directive,omitempty"`
	Tag       string      `json:"tag"`
	Attrs     [][2]string `json:"attrs,omitempty"`
	Inputs    []ngInput   `json:"inputs"`
	Outputs   []ngOutput  `json:"outputs"`
	Slots     []string    `json:"slots,omitempty"`
}

var identRe = regexp.MustCompile(`^[A-Z][A-Za-z0-9]*$`)

// ngID is the id of a component in the kit: the class name without the library's prefix (MatButton → Button in Mat).
func ngID(class, ns string, taken map[string]bool) string {
	id := class
	if ns != "" && strings.HasPrefix(class, ns) && len(class) > len(ns) && class[len(ns)] >= 'A' && class[len(ns)] <= 'Z' {
		id = class[len(ns):]
	}
	if !identRe.MatchString(id) || taken[id] || id == "Root" {
		id = class
	}
	return id
}

func buildAngular(o *Options, rep *Report, dir string, version string) (*built, error) {
	src := o.Source
	pkg := src.Package
	preset := ngPresets[pkg]
	if o.From == "" {
		if err := npmInstall(o, dir, append(angularPeers(dir, pkg), preset.Install...)); err != nil {
			return nil, err
		}
	}
	a, err := analyzeAngular(o, dir, pkg)
	if err != nil {
		return nil, fmt.Errorf("%s: the Angular components could not be read: %v", pkg, firstLine(err.Error()))
	}
	mods := map[string]int{}
	var modNames []string
	var data []ngRuntimeComp
	var comps []genComp
	taken := map[string]bool{}
	sort.Slice(a.Components, func(i, j int) bool { return a.Components[i].Name < a.Components[j].Name })
	skipped := 0
	for _, c := range a.Components {
		if !c.Standalone {
			skipped++
			continue
		}
		if c.Kind == "directive" && !selTagRe.MatchString(strings.TrimSpace(strings.Split(c.Selector, ",")[0])) {
			continue // a behaviour directive (no element of its own): nothing to draw
		}
		if strings.HasPrefix(c.Name, "ɵ") || strings.HasPrefix(c.Name, "_") {
			continue
		}
		spec := pkg
		if c.Entry != "" {
			spec = pkg + "/" + c.Entry
		}
		mi, ok := mods[spec]
		if !ok {
			mi = len(modNames)
			mods[spec] = mi
			modNames = append(modNames, spec)
		}
		id := ngID(c.Name, o.Namespace, taken)
		taken[id] = true
		tag, attrs := hostOf(c.Selector)
		rc := ngRuntimeComp{ID: id, Cls: c.Name, Mod: mi, Directive: c.Kind == "directive", Tag: tag, Attrs: attrs,
			Inputs: c.Inputs, Outputs: c.Outputs, Slots: c.Slots}
		data = append(data, rc)
		g := genComp{ID: id, Description: c.Description, File: c.Entry, Code: spec}
		for _, in := range c.Inputs {
			g.Props = append(g.Props, TypeProp{Name: in.Name, Type: in.Type, Values: in.Values, Required: in.Required, Description: in.Description})
		}
		for _, out := range c.Outputs {
			g.Props = append(g.Props, TypeProp{Name: "on" + capFirst(out.Name), Type: "function", Description: out.Description})
		}
		if len(c.Slots) > 0 || c.Kind == "directive" {
			g.Props = append(g.Props, TypeProp{Name: "children", Type: "node", Description: "projected into <ng-content>"})
		}
		comps = append(comps, g)
	}
	if skipped > 0 {
		rep.NotCarried = append(rep.NotCarried, fmt.Sprintf("components declared in an NgModule (%d): only standalone components are mounted", skipped))
	}
	if len(comps) == 0 {
		return nil, fmt.Errorf("%s: no standalone Angular component found", pkg)
	}
	css := o.CSS
	if len(css) == 0 {
		css = preset.CSS
	}
	if len(css) == 0 {
		css = packageCSS(dir, pkg)
	}
	if len(preset.ThemeJS) > 0 && len(o.CSS) == 0 {
		if themed, err := ngThemeCSS(o, dir, preset.ThemeJS); err != nil {
			rep.NotCarried = append(rep.NotCarried, "tokens: the theme could not be built ("+firstLine(err.Error())+")")
		} else {
			f := filepath.Join(dir, ".kit-theme.css")
			if err := os.WriteFile(f, []byte(themed), 0o644); err != nil {
				return nil, err
			}
			css = append(append([]string{}, css...), f)
		}
	}
	ngMarkParts(comps, preset.PartOf)
	entry := angularEntry(o.Namespace, modNames, data, preset)
	js, styles, err := bundleAngular(o, dir, entry, css)
	if err != nil {
		return nil, err
	}
	if len(css) == 0 && len(styles) == 0 {
		rep.NotCarried = append(rep.NotCarried, "styles: the package publishes no stylesheet; name one with --css <package>/<file>.css")
	}
	b := &built{pkg: pkg, version: version, kitPackage: pkg, js: js, css: styles, tokensCSS: string(styles), comps: comps,
		codeImport: func(string) string { return pkg }, root: "Root"}
	b.comps = append(b.comps, genComp{ID: "Root", Part: designkit.PartProvider, Description: "Wraps the content of a board in the library's page background and type"})
	return b, nil
}

func capFirst(s string) string {
	var b strings.Builder
	up := true
	for _, r := range s {
		if r == '-' || r == '_' || r == '.' || r == ':' {
			up = true
			continue
		}
		if up {
			b.WriteString(strings.ToUpper(string(r)))
			up = false
		} else {
			b.WriteRune(r)
		}
	}
	return b.String()
}

// angularEntry fills the runtime template with the package's modules, the component list and the library's preset.
func angularEntry(ns string, mods []string, data []ngRuntimeComp, p ngPreset) string {
	var imports, list strings.Builder
	for i, m := range mods {
		fmt.Fprintf(&imports, "import * as M%d from %q;\n", i, m)
		if i > 0 {
			list.WriteString(",")
		}
		fmt.Fprintf(&list, "M%d", i)
	}
	raw, _ := json.Marshal(data)
	nsj, _ := json.Marshal(ns)
	root := fmt.Sprintf(`ns.Root = function Root(props) { return React.createElement('div', { className: %q + ' ' + (props.className || ''), style: Object.assign({ minHeight: '100%%', colorScheme: 'light dark' }, props.style) }, props.children); };`, p.RootClass)
	s := angularRuntime
	s = strings.Replace(s, "/*IMPORTS*/", imports.String()+p.Imports, 1)
	s = strings.Replace(s, "/*MODS*/", list.String(), 1)
	s = strings.Replace(s, "/*DATA*/", string(raw), 1)
	s = strings.Replace(s, "/*NS*/", string(nsj), 1)
	s = strings.Replace(s, "/*PROVIDERS*/", p.Providers, 1)
	s = strings.Replace(s, "/*ROOT*/", root, 1)
	return s
}

// bundleAngular builds the entry and the package's stylesheets into one script and one stylesheet.
func bundleAngular(o *Options, dir, entry string, css []string) (js, styles []byte, err error) {
	return bundleAngularRound(o, dir, entry, css, 0)
}

func bundleAngularRound(o *Options, dir, entry string, css []string, round int) (js, styles []byte, err error) {
	var full strings.Builder
	for _, c := range css {
		fmt.Fprintf(&full, "import %q;\n", c)
	}
	full.WriteString(entry)
	res := api.Build(api.BuildOptions{
		Stdin:         &api.StdinOptions{Contents: full.String(), ResolveDir: dir, Sourcefile: "kit-entry.js", Loader: api.LoaderJS},
		AbsWorkingDir: dir, Bundle: true, Write: false, Format: api.FormatIIFE, Platform: api.PlatformBrowser,
		Target: api.ES2022, Charset: api.CharsetUTF8, LegalComments: api.LegalCommentsNone,
		MinifySyntax: true, MinifyWhitespace: true, MinifyIdentifiers: true,
		Define:   map[string]string{"process.env.NODE_ENV": `"production"`, "ngDevMode": "false", "ngJitMode": "true", "ngServerMode": "false", "ngI18nClosureMode": "false", "ngHmrMode": "false"},
		LogLevel: api.LogLevelSilent, Outfile: "bundle.js", Conditions: []string{"style"},
		Loader: map[string]api.Loader{".woff": api.LoaderDataURL, ".woff2": api.LoaderDataURL, ".ttf": api.LoaderDataURL,
			".otf": api.LoaderDataURL, ".eot": api.LoaderDataURL, ".png": api.LoaderDataURL, ".jpg": api.LoaderDataURL,
			".jpeg": api.LoaderDataURL, ".gif": api.LoaderDataURL, ".webp": api.LoaderDataURL, ".svg": api.LoaderDataURL},
	})
	if len(res.Errors) > 0 {
		var missing []string
		for _, m := range res.Errors {
			if mm := unresolvedRe.FindStringSubmatch(m.Text); mm != nil && !strings.HasPrefix(mm[1], ".") && !strings.HasPrefix(mm[1], "/") {
				if p := packageOf(mm[1]); !installed(dir, p) {
					missing = append(missing, p)
				}
			}
		}
		if len(missing) > 0 && o.From == "" && round < 3 {
			if err := npmInstall(o, dir, sortedSet(setOf(missing))); err != nil {
				return nil, nil, err
			}
			return bundleAngularRound(o, dir, entry, css, round+1)
		}
		var msgs []string
		for i, m := range res.Errors {
			if i == 8 {
				break
			}
			at := ""
			if m.Location != nil {
				at = m.Location.File + ": "
			}
			msgs = append(msgs, at+m.Text)
		}
		return nil, nil, errors.New("the Angular bundle does not build:\n  " + strings.Join(msgs, "\n  "))
	}
	for _, f := range res.OutputFiles {
		switch filepath.Ext(f.Path) {
		case ".js":
			js = f.Contents
		case ".css":
			styles = f.Contents
		}
	}
	js = regexp.MustCompile(`(?i)</script`).ReplaceAll(js, []byte(`<\/script`))
	return js, styles, nil
}

func installed(dir, pkg string) bool {
	_, err := os.Stat(filepath.Join(dir, "node_modules", filepath.FromSlash(pkg), "package.json"))
	return err == nil
}

// ngThemeCSS runs a library's theme script with node: the variables a browser would get from its theme provider.
func ngThemeCSS(o *Options, dir string, script []byte) (string, error) {
	f := filepath.Join(dir, ".kit-theme.mjs")
	if err := os.WriteFile(f, script, 0o644); err != nil {
		return "", err
	}
	run := o.Node
	if run == nil {
		run = func(dir string, args ...string) ([]byte, error) { return runCmd(dir, nil, "node", args...) }
	}
	out, err := run(dir, f, dir)
	return string(out), err
}

// ngMarkParts makes a component a part of the longest other component whose name it starts with
// (ExpansionPanelHeader of ExpansionPanel), the shortest such name: such parts need their parent's context and never stand alone.
func ngMarkParts(comps []genComp, known map[string]string) {
	for i := range comps {
		if p, ok := known[comps[i].ID]; ok && comps[i].Part == "" {
			comps[i].Part = p
		}
	}
	for i := range comps {
		if comps[i].Part != "" {
			continue
		}
		best := ""
		for j := range comps {
			p := comps[j].ID
			if i == j || comps[j].Part != "" || len(comps[i].ID) <= len(p) || !strings.HasPrefix(comps[i].ID, p) {
				continue
			}
			if r := comps[i].ID[len(p)]; r < 'A' || r > 'Z' {
				continue
			}
			if best == "" || len(p) < len(best) { // the top one: a part's parent is never a part
				best = p
			}
		}
		comps[i].Part = best
	}
}
