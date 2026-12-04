#!/usr/bin/env node
// The page ↔ desktop shell contract (window.harnessly, HRN-1896): one schema, native/bridge/schema.json.
//
//   node tools/native-bridge.mjs                 check (exit 1 on a problem); CI runs it in web-lint
//   node tools/native-bridge.mjs --write         regenerate web/app/next/lib/native/schema.gen.ts from the schema
//   node tools/native-bridge.mjs --base <ref>    also check that the schema only grew since <ref> (git)
//
// The check:
//   - schema.gen.ts is what the schema generates (the page's types, so tsc fails on a method that is not in it);
//   - the method and event tables of the shell's bridge (native/src/bridge.js), between /* schema:methods */,
//     /* schema:events */ and /* schema:end */, name only methods and events of the schema;
//   - the page never reaches a shell around the contract: no `electronAPI` and no `__TAURI` in web/app, and
//     `window.harnessly` only in web/app/next/lib/native (app views have an SDK of the same name in their own frame:
//     web/app/next/features/app-views is theirs);
//   - with --base: no method or event of the base is gone or changed, and the protocol did not go down. A change is a new
//     name (browser.open.v2); the old one lives while shells call it.
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const SCHEMA = 'native/bridge/schema.json';
const GENERATED = 'web/app/next/lib/native/schema.gen.ts';
const BRIDGES = ['native/src/bridge.js'];
const NAME = /^[a-z][a-z0-9]*(\.[a-z][a-zA-Z0-9]*)+$/;
const NATIVE_DIR = 'web/app/next/lib/native/';
const VIEW_SDK_DIR = 'web/app/next/features/app-views/';

const read = (p) => readFileSync(join(ROOT, p), 'utf8');

export const validate = (schema) => {
  const errors = [];
  if (!Number.isInteger(schema.protocol) || schema.protocol < 1) errors.push('protocol: a positive integer');
  for (const [kind, table] of [
    ['method', schema.methods],
    ['event', schema.events],
  ]) {
    if (!table || typeof table !== 'object') {
      errors.push(`${kind}s: an object`);
      continue;
    }
    for (const [name, spec] of Object.entries(table)) {
      if (!NAME.test(name)) errors.push(`${kind} ${name}: a dotted lower-case name (notify.show)`);
      if (typeof spec.doc !== 'string' || !spec.doc) errors.push(`${kind} ${name}: doc`);
      if (kind === 'method') {
        if (!spec.params || typeof spec.params !== 'object') errors.push(`method ${name}: params`);
        else
          for (const [k, t] of Object.entries(spec.params))
            if (typeof t !== 'string') errors.push(`${name}.${k}: a type`);
        if (typeof spec.result !== 'string') errors.push(`method ${name}: result`);
      } else if (typeof spec.payload !== 'string') errors.push(`event ${name}: payload`);
    }
  }
  return errors;
};

const comment = (doc) => `  /** ${doc.replace(/\*\//g, '*\\/')} */\n`;
const key = (k) => (/^[A-Za-z_$][\w$]*$/.test(k) ? k : `'${k}'`);

export const generate = (schema) => {
  const methods = Object.entries(schema.methods);
  const events = Object.entries(schema.events);
  let out = `// Generated from ${SCHEMA} by tools/native-bridge.mjs (node tools/native-bridge.mjs --write); do not edit.\n\n`;
  out += `/** The protocol of window.harnessly this page speaks. */\nexport const NATIVE_PROTOCOL = ${schema.protocol};\n\n`;
  out +=
    '/** Each method of a desktop shell: what it takes and what it answers. */\nexport interface NativeMethods {\n';
  for (const [name, spec] of methods) {
    const params = Object.entries(spec.params).map(([k, t]) => `${key(k)}: ${t}`);
    out += comment(spec.doc);
    const shape = params.length ? `{ ${params.join('; ')} }` : 'Record<string, never>';
    out += `  '${name}': { params: ${shape}; result: ${spec.result} };\n`;
  }
  out +=
    '}\n\n/** Each event a desktop shell sends the page, with what it carries. */\nexport interface NativeEvents {\n';
  for (const [name, spec] of events) out += comment(spec.doc) + `  '${name}': ${spec.payload};\n`;
  out +=
    '}\n\nexport type NativeMethod = keyof NativeMethods;\nexport type NativeEvent = keyof NativeEvents;\n\n';
  out += `export const NATIVE_METHODS: readonly NativeMethod[] = [\n${methods.map(([n]) => `  '${n}',\n`).join('')}];\n`;
  out += `export const NATIVE_EVENTS: readonly NativeEvent[] = [\n${events.map(([n]) => `  '${n}',\n`).join('')}];\n`;
  return out;
};

/** The names a bridge's tables give, between the schema markers. */
export const bridgeNames = (source) => {
  const section = (from, to) => {
    const a = source.indexOf(from);
    const b = source.indexOf(to, a + 1);
    if (a < 0 || b < 0) return null;
    return [...source.slice(a, b).matchAll(/^\s*'([^']+)'\s*:/gm)].map((m) => m[1]);
  };
  return {
    methods: section('/* schema:methods */', '/* schema:events */'),
    events: section('/* schema:events */', '/* schema:end */'),
  };
};

/** Additive changes only: what the base had is still there, the same. */
export const compatible = (base, next) => {
  const errors = [];
  if (next.protocol < base.protocol) errors.push(`protocol went down: ${base.protocol} → ${next.protocol}`);
  for (const [kind, field] of [
    ['method', 'methods'],
    ['event', 'events'],
  ]) {
    for (const [name, spec] of Object.entries(base[field] ?? {})) {
      const now = next[field]?.[name];
      if (!now) {
        errors.push(`${kind} ${name} is gone: shells and pages in use still call it`);
        continue;
      }
      const shape = (s) =>
        JSON.stringify({
          params: s.params,
          result: s.result,
          payload: s.payload,
        });
      if (shape(spec) !== shape(now))
        errors.push(`${kind} ${name} changed: give the new form a new name (${name}.v2)`);
    }
  }
  return errors;
};

const walk = (dir) =>
  readdirSync(join(ROOT, dir), { withFileTypes: true }).flatMap((e) => {
    const p = `${dir}/${e.name}`;
    if (e.isDirectory()) return e.name === 'node_modules' || e.name === 'fixtures' ? [] : walk(p);
    return /\.(ts|tsx|js|jsx|mjs)$/.test(e.name) ? [p] : [];
  });

/** The page's ways around the contract: line references with what is wrong. */
export const pageLeaks = (files) => {
  const errors = [];
  for (const [file, source] of files) {
    source.split('\n').forEach((line, i) => {
      const at = `${file}:${i + 1}`;
      if (/\belectronAPI\b/.test(line))
        errors.push(`${at}: electronAPI — call window.harnessly through ${NATIVE_DIR}`);
      if (/__TAURI/.test(line))
        errors.push(`${at}: the Tauri internals — call window.harnessly through ${NATIVE_DIR}`);
      if (
        /\bwindow\.harnessly\b/.test(line) &&
        !file.startsWith(NATIVE_DIR) &&
        !file.startsWith(VIEW_SDK_DIR)
      ) {
        errors.push(`${at}: window.harnessly outside ${NATIVE_DIR} — use its nativeShell()`);
      }
    });
  }
  return errors;
};

const main = () => {
  const args = process.argv.slice(2);
  const schema = JSON.parse(read(SCHEMA));
  const errors = validate(schema).map((e) => `${SCHEMA}: ${e}`);
  if (errors.length) return fail(errors);

  const generated = generate(schema);
  if (args.includes('--write')) {
    writeFileSync(join(ROOT, GENERATED), generated);
    console.log(`wrote ${GENERATED}`);
  } else if (read(GENERATED) !== generated) {
    errors.push(`${GENERATED} is not what ${SCHEMA} generates: run node tools/native-bridge.mjs --write`);
  }

  for (const file of BRIDGES) {
    const names = bridgeNames(read(file));
    if (!names.methods || !names.events) {
      errors.push(`${file}: no /* schema:methods */ … /* schema:events */ … /* schema:end */ tables`);
      continue;
    }
    for (const n of names.methods)
      if (!schema.methods[n]) errors.push(`${file}: method ${n} is not in ${SCHEMA}`);
    for (const n of names.events)
      if (!schema.events[n]) errors.push(`${file}: event ${n} is not in ${SCHEMA}`);
  }

  errors.push(...pageLeaks(walk('web/app').map((f) => [relative(ROOT, join(ROOT, f)), read(f)])));

  const at = args.indexOf('--base');
  const base = at >= 0 ? args[at + 1] : '';
  if (base) {
    let old = null;
    try {
      old = JSON.parse(
        execFileSync('git', ['show', `${base}:${SCHEMA}`], {
          cwd: ROOT,
          encoding: 'utf8',
          stdio: 'pipe',
        }),
      );
    } catch {
      console.log(`native-bridge: no ${SCHEMA} at ${base}: nothing to compare`);
    }
    if (old) errors.push(...compatible(old, schema).map((e) => `${SCHEMA} since ${base}: ${e}`));
  }

  if (errors.length) return fail(errors);
  const n = Object.keys(schema.methods).length;
  console.log(
    `native-bridge: protocol ${schema.protocol}, ${n} methods, ${Object.keys(schema.events).length} events: ok`,
  );
};

const fail = (errors) => {
  for (const e of errors) console.error(e);
  process.exitCode = 1;
};

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
