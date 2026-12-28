// Clarity deployment config — copy to config.js and fill in.
//
// This is the ONLY place the Matrix homeserver is configured. It is a
// deployment setting, never a user-entered value: the app ignores (and
// deletes) any legacy per-user module/SDK URLs in browser storage.
//
// Leave homeserver empty to ship with sync unavailable: the app shows
// "Sync unavailable" with Retry, and local contacts + guest calls keep
// working. Secrets never belong in this file — it is public by design.
window.CLARITY_CONFIG = {
  homeserver: "", // e.g. "https://matrix.example.com"
  // Clarity 3.1 feature flags — each defaults to ON where a real path
  // exists in the build; set one to false to hide that feature completely.
  features: { videoVoicemail: true, moveCall: true, voiceIsolation: true, drop: true }
};
