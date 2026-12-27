// npm run check — static verification of the single-file app build (there is
// is a single index.html plus Netlify Functions). This check fails the
// build if the shipped page loses a load-bearing feature marker or a
// function file stops parsing. It does NOT prove features work in a
// browser; it proves the artifact was not truncated or corrupted.

import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";

const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");

const markers = [
  "clarity-contacts-v1",   // contacts storage compatibility
  "New video call",        // Calls tab entry point
  "preact",                // UI library still loaded
  "meet.jit.si",           // group-call fallback still present
];
const missing = markers.filter((m) => !html.includes(m));
if (missing.length) {
  console.error("build-check FAILED, index.html is missing:", missing.join(", "));
  process.exit(1);
}

for (const f of ["netlify/functions/signaling.js", "netlify/functions/turn.js"]) {
  execFileSync(process.execPath, ["--check", new URL(`../${f}`, import.meta.url).pathname]);
}
console.log(`build-check OK: index.html ${html.length} bytes, markers present, functions parse.`);
