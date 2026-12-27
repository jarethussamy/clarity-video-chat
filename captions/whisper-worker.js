/**
 * Clarity captions worker.
 *
 * Runs inside a Web Worker. Loads the self-built whisper.cpp WASM module
 * (see README.md in this folder) plus the pinned model file, then accepts
 * bounded chunks of remote-call audio (Float32, any sample rate) over
 * postMessage, resamples to mono 16 kHz, runs inference, and posts back
 * interim caption text. Nothing is persisted; closing the worker discards
 * everything.
 *
 * Protocol:
 *   in : {type:"init", moduleUrl, modelUrl}
 *        {type:"audio", samples:Float32Array, sampleRate:number}
 *        {type:"stop"}
 *   out: {type:"ready"} | {type:"caption", text, final:boolean}
 *        {type:"error", message} | {type:"stopped"}
 *
 * If the module or model fails to load, the worker reports "error" and the
 * call UI disables captions — a call must never depend on this worker.
 */

const RING_SECONDS = 8;               // bounded buffer: max 8s of audio
const TARGET_RATE = 16000;
let whisper = null;
let ring = new Float32Array(TARGET_RATE * RING_SECONDS);
let ringLen = 0;
let busy = false;

function resampleTo16k(samples, sampleRate) {
  if (sampleRate === TARGET_RATE) return samples;
  const ratio = sampleRate / TARGET_RATE;
  const out = new Float32Array(Math.floor(samples.length / ratio));
  for (let i = 0; i < out.length; i++) {
    // Simple area-average downsample (adequate for speech captioning).
    const start = Math.floor(i * ratio);
    const end = Math.min(samples.length, Math.floor((i + 1) * ratio));
    let sum = 0;
    for (let j = start; j < end; j++) sum += samples[j];
    out[i] = sum / Math.max(1, end - start);
  }
  return out;
}

self.onmessage = async (e) => {
  const msg = e.data || {};
  try {
    if (msg.type === "init") {
      if (!msg.moduleUrl || !msg.modelUrl) throw new Error("module/model URL missing");
      // The whisper.cpp WASM build exposes a factory function on import.
      importScripts(msg.moduleUrl);
      const factory = self.WhisperFactory || self.Module;
      if (!factory) throw new Error("whisper module did not expose a factory");
      whisper = await factory({ locateFile: (p) => new URL(p, msg.moduleUrl).href });
      const modelBytes = await (await fetch(msg.modelUrl)).arrayBuffer();
      const ok = whisper.FS
        ? (whisper.FS.writeFile("model.bin", new Uint8Array(modelBytes)), true)
        : false;
      if (!ok) throw new Error("could not stage model in module FS");
      self.postMessage({ type: "ready" });
    } else if (msg.type === "audio") {
      if (!whisper || busy) return; // drop rather than queue unboundedly
      const mono = resampleTo16k(msg.samples, msg.sampleRate || TARGET_RATE);
      const take = Math.min(mono.length, ring.length - ringLen);
      ring.set(mono.subarray(0, take), ringLen);
      ringLen += take;
      if (ringLen >= TARGET_RATE * 2) { // run on >=2s windows
        busy = true;
        const window = ring.slice(0, ringLen);
        ringLen = 0;
        // whisper_full is exposed by the module build as `transcribe`.
        const text = typeof whisper.transcribe === "function"
          ? whisper.transcribe("model.bin", window)
          : "";
        busy = false;
        if (text) self.postMessage({ type: "caption", text: String(text).trim(), final: false });
      }
    } else if (msg.type === "stop") {
      ringLen = 0;
      self.postMessage({ type: "stopped" });
    }
  } catch (err) {
    busy = false;
    self.postMessage({ type: "error", message: String(err && err.message || err) });
  }
};
