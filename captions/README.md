# Clarity local captions — whisper.cpp WebAssembly

Optional, on-device live captions for calls. Audio never leaves the device,
nothing is uploaded, and no transcript is saved anywhere.

## Pinned model (verify before trusting any mirror)

- Source: https://huggingface.co/ggerganov/whisper.cpp
- Repository revision: `5359861c739e955e79d9a303bcbc70fb988958b1`
- Model file: `ggml-tiny-q5_1.bin` (quantized, multilingual, tiny)
- Size: 32,152,673 bytes (~30.7 MiB)
- SHA-256: `818710568da3ca15689e31a743197b520007872ff9576237bda97bd1b469c3d7`
- License: the whisper.cpp code is MIT; the Whisper model weights are MIT
  (OpenAI). Re-check both before redistributing the model file.

Download and verify (self-host the file; the app never fetches it from a
third party at runtime):

```sh
curl -L -o ggml-tiny-q5_1.bin \
  https://huggingface.co/ggerganov/whisper.cpp/resolve/5359861c739e955e79d9a303bcbc70fb988958b1/ggml-tiny-q5_1.bin
sha256sum ggml-tiny-q5_1.bin   # must print 818710568da3ca15689e31a743197b520007872ff9576237bda97bd1b469c3d7
```

## Build the WASM module

Requires the Emscripten SDK (emsdk). This environment (Muse's VM) does NOT
have emcc installed, so the module has not been compiled here — CI builds it
(see .github/workflows/ci.yml, job `captions-wasm`).

```sh
git clone https://github.com/ggml-org/whisper.cpp && cd whisper.cpp
mkdir build-wasm && cd build-wasm
emcmake cmake .. -DWHISPER_WASM=ON
make -j
# Produces the JS/WASM pair the worker expects; copy them next to
# whisper-worker.js and the model, then set VITE_CAPTIONS_MODULE_URL.
```

A single-threaded build is the default target: it works without
cross-origin isolation. If the deployment serves COOP/COEP headers, the
multi-threaded build is faster — benchmark on a mid-range phone before
choosing it (see docs/CAPTIONS.md for the latency/CPU notes).

## Native test

`native/test_captions.cpp` links whisper.cpp directly and transcribes a
consented speech fixture, so CI can compare native vs WASM output on the
same audio. Build:

```sh
cmake -S captions/native -B build-native && cmake --build build-native
./build-native/test_captions fixtures/consented-speech-16k.wav ggml-tiny-q5_1.bin
```

No fixture ships in this repo: recording one requires a real person's
consent, so the test SKIPS (exit code 0 with a notice) when the fixture is
absent rather than inventing audio.
