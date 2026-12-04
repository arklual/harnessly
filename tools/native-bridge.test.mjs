import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { runInNewContext } from "node:vm";

const read = (file) =>
  readFileSync(new URL("../native/" + file, import.meta.url), "utf8");
const source = read("src/bridge.js");

function loadBridge({ frame = false } = {}) {
  const calls = [];
  const window = {
    addEventListener() {},
    __HARNESSLY_PANE_BROWSER__: true,
    __HARNESSLY_BROWSER_HELPER__: true,
    __HARNESSLY_SHELL__: { os: "macos" },
    __TAURI_INTERNALS__: {
      invoke(command, params) {
        calls.push({ command, params });
        return Promise.resolve();
      },
    },
  };
  window.top = frame ? {} : window;
  runInNewContext(source, { window, navigator: { userAgent: "Mac" } });
  return { bridge: window.harnessly, calls };
}

test("the native pane only sends its tab, address and bounds when opening", async () => {
  const { bridge, calls } = loadBridge();
  const bounds = { x: 1, y: 2, width: 3, height: 4 };
  const url = "https://example.com/";
  await bridge.call("browser.pane.open.v2", {
    tab: "test",
    url,
    bounds,
    script: "ignored",
  });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].command, "pane_browser_open");
  assert.deepEqual({ ...calls[0].params }, { tab: "test", url, bounds });
  for (const name of ["bounds", "go", "history", "close"]) {
    assert.equal(bridge.has("browser.pane." + name), true);
  }
  assert.equal(bridge.has("browser.pane"), true);
});

test("shell pages cannot call retired commands or subscribe to helper CDP", async () => {
  const { bridge, calls } = loadBridge();
  const info = await bridge.ready();
  for (const name of [
    "app.connect",
    "browser.pane.open",
    "browser.pane.act",
    "browser.helper.send",
    "browser.helper.enable",
    "browser.helper.status",
  ]) {
    assert.equal(info.methods.includes(name), false);
    await assert.rejects(bridge.call(name, {}), /not in this shell/);
  }
  assert.equal(info.events.includes("browser.helper"), false);
  assert.deepEqual(calls, []);

  // A page can call Tauri directly, so the capability and Rust handler must be gone too.
  for (const file of ["build.rs", "src/lib.rs"]) {
    assert.doesNotMatch(
      read(file),
      /(?:browser[-_]helper|pane[-_]browser[-_]act)[-_\w]*/,
    );
  }
  assert.doesNotMatch(read("src/lib.rs"), /"allow-connect"/);
  assert.doesNotMatch(
    read("src/pane_browser.rs"),
    /initialization_script|__hlNativeAct/,
  );
});

test("the native bridge only installs in the top frame", () => {
  const { bridge, calls } = loadBridge({ frame: true });
  assert.equal(bridge, undefined);
  assert.deepEqual(calls, []);
});
