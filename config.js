/* Clarity deployment config.
   The homeserver is set at deployment time only — never typed in by a user
   inside the app. Leave it empty to run with sync unavailable (local contacts
   and guest calls keep working). Example:
   window.CLARITY_CONFIG = { homeserver: "https://matrix.example.org" };

   Clarity 3.1 feature flags (each defaults to ON where a real path exists
   in the build; set one to false to hide that feature completely):
     features: { videoVoicemail: true, moveCall: true, voiceIsolation: true, drop: true }
*/
window.CLARITY_CONFIG = {
  homeserver: "",
  features: { videoVoicemail: true, moveCall: true, voiceIsolation: true, drop: true }
};
