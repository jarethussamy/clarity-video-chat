// Build the same-origin Matrix vendor bundle:
//   vendor/matrix.js                        (pinned matrix-js-sdk, ESM)
//   vendor/matrix_sdk_crypto_wasm_bg.wasm   (Rust crypto, beside it)
//
// The single-file app lazy-loads ./vendor/matrix.js on sign-in only.
// The crypto glue resolves its WASM relative to the module URL, so the
// .wasm MUST sit beside matrix.js — that is why both live in vendor/.
// Rebuild with: npm run build:vendor   (requires the pinned devDeps)
// Versions are pinned in package.json; do not float them.

import { build } from "esbuild";
import { cp, mkdir, readFile } from "node:fs/promises";

const sdkPkg = JSON.parse(await readFile("node_modules/matrix-js-sdk/package.json", "utf8"));
const wasmPkg = JSON.parse(await readFile("node_modules/@matrix-org/matrix-sdk-crypto-wasm/package.json", "utf8"));

await mkdir("vendor", { recursive: true });
await build({
  entryPoints: ["node_modules/matrix-js-sdk/lib/index.js"],
  bundle: true,
  format: "esm",
  platform: "browser",
  target: ["safari16", "chrome108", "firefox110"],
  outfile: "vendor/matrix.js",
  legalComments: "none",
  minify: true,
  logLevel: "warning",
  // The wasm-bindgen glue fetches the .wasm by URL at runtime; keep the
  // asset out of the JS bundle so it can be served with the right MIME.
  external: ["*.wasm"],
  banner: {
    js: `/* matrix-js-sdk ${sdkPkg.version} + @matrix-org/matrix-sdk-crypto-wasm ${wasmPkg.version} — built by scripts/build-vendor.mjs. Do not edit by hand. */`,
  },
});
await cp(
  "node_modules/@matrix-org/matrix-sdk-crypto-wasm/pkg/matrix_sdk_crypto_wasm_bg.wasm",
  "vendor/matrix_sdk_crypto_wasm_bg.wasm",
);
console.log(`vendor built: matrix-js-sdk ${sdkPkg.version}, crypto-wasm ${wasmPkg.version}`);
