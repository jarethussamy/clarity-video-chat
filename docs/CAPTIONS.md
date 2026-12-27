# Live captions — design notes and measured expectations

Captions are optional, on-device, and off by default.

- Engine: whisper.cpp compiled to WebAssembly (Emscripten), running in a
  Web Worker (`captions/whisper-worker.js`). Model: pinned quantized
  multilingual tiny — see `captions/README.md` for the exact file, size
  (32,152,673 bytes) and SHA-256, verified against Hugging Face's tree API
  on 2026-12-26.
- Audio path: the REMOTE stream is tapped locally (the person you are
  talking to is who you need captions for), decoded in your browser,
  downsampled to mono 16 kHz, held in a bounded 8-second ring buffer, and
  transcribed in ≥2-second windows. Audio never leaves the device; no
  transcript is written to storage, logs or analytics; captions clear at
  hang-up.
- The UI labels them "Live captions • on this device" with a "may contain
  mistakes" note. Tiny models mis-hear names, numbers and accents — that
  warning is part of the feature, not fine print.
- Joining a call never waits for the model: download happens only after
  the user turns captions on, shows its size first, asks permission,
  caches on demand (Cache Storage, app-shell excluded), and offers
  removal in Settings.
- If call stats show CPU-driven quality limitation while captions run,
  captions pause and say why ("Captions paused to keep the call clear")
  rather than competing with the call.
- Threading: the single-threaded WASM build is the default because it
  works without cross-origin isolation. The multi-threaded build needs
  COOP/COEP headers; Netlify can serve them, but they also affect other
  embeds — benchmark before enabling.

## Benchmarks — NOT yet measured

No physical-device numbers exist yet. Before captions are promoted from
"experimental", record on a mid-range Android phone and an iPhone:
caption latency (speech → text on screen), CPU % during a 10-minute call,
and whether the adaptive-quality policy steps down more often with
captions on. The native harness in `captions/native/` exists so CI can at
least prove the model + code path produce identical transcripts on a
consented fixture for the native and WASM builds.

## Build status in this environment

`emcc` is not installed in Muse's build VM, so the WASM module has NOT
been compiled here. The app therefore ships with captions **disabled and
explained** ("module not installed on this deployment"). CI job
`captions-wasm` in `.github/workflows/ci.yml` performs the Emscripten
build where the SDK is available.
