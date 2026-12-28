// Browser-startup guard for the single-file app.
//
// Why this exists: the Clarity 3.1 build shipped a regex containing raw
// control bytes (NUL + 0x1F) instead of \u0000-\u001f escapes. Node
// parsed it happily (the raw bytes form a valid range), but browsers
// replace NUL in page source with U+FFFD before parsing, which made
// the character class invalid, killed the whole main script, and left
// the app stuck on "Loading Clarity…" forever. Every Node-side check
// passed while the app could not start.
//
// This test reproduces the browser's view: it substitutes U+FFFD for
// NUL exactly as the HTML parser does, extracts every inline script,
// and PARSES (never runs) each one. It also rejects raw control bytes
// anywhere in the file outside tab / LF / CR.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");

test("index.html contains no raw control bytes outside tab/LF/CR", () => {
  const bad = [];
  for (let i = 0; i < html.length; i++) {
    const c = html.charCodeAt(i);
    if (c < 0x20 && c !== 0x09 && c !== 0x0a && c !== 0x0d) {
      bad.push({ offset: i, byte: "0x" + c.toString(16) });
      if (bad.length >= 5) break;
    }
  }
  assert.deepEqual(bad, []);
});

test("every inline script parses under browser semantics (NUL -> U+FFFD)", () => {
  const browserView = html.replace(/\x00/g, "�");
  const blocks = [...browserView.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(
    (m) => m[1]
  );
  assert.ok(blocks.length >= 1, "expected at least one inline script block");
  for (const [i, code] of blocks.entries()) {
    assert.doesNotThrow(
      () => new vm.Script(code, { filename: `inline-script-${i}.js` }),
      `inline script ${i} must parse the way a browser parses it`
    );
  }
});

test("the app entry script is the large one and the page carries its boot markers", () => {
  const blocks = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(
    (m) => m[1]
  );
  const main = blocks.reduce((a, b) => (a.length >= b.length ? a : b), "");
  assert.ok(main.length > 100_000, "main app script should be >100 KB");
  // The loader text lives in the page markup; the first-run copy lives
  // in the app itself. Both must survive edits — a stuck loader with no
  // app behind it is exactly the failure this file guards against.
  assert.match(html, /Loading Clarity/);
  assert.match(html, /Start a conversation/);
});
