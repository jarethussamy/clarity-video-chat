// Clarity adaptive-quality policy — shared, dependency-free.
//
// The browser app implements this same policy against live getStats()
// samples; this module exists so the policy is unit-testable and tunable
// against measurements (npm test / npm run lab:adaptation) instead of living as
// folklore inside the UI.
//
// Policy (from the product spec):
//   - Sample every 2 seconds.
//   - A sample is BAD when the browser reports qualityLimitationReason
//     "bandwidth" or "cpu", OR packet loss > 8%, OR outbound fps falls
//     below 60% of the target fps.
//   - 3 consecutive BAD samples  -> step DOWN one ladder rung.
//   - 20 consecutive seconds of non-bad samples (10 samples) -> step UP
//     one rung, never above the user's chosen preset rung.
//   - Audio is never stepped down (this policy only returns video rungs).
//   - Manual presets are never auto-changed by this policy; it only runs
//     under "Auto".

export const LADDER = [
  // rung 0 = highest. scale = sender scaleResolutionDownBy for that rung.
  { name: "4K 2160p", width: 3840, height: 2160, fps: 30, maxBitrate: 16_000_000, scale: 1 },
  { name: "QHD 1440p", width: 2560, height: 1440, fps: 30, maxBitrate: 9_000_000, scale: 1.5 },
  { name: "Full HD 1080p", width: 1920, height: 1080, fps: 30, maxBitrate: 5_000_000, scale: 2 },
  { name: "HD 720p", width: 1280, height: 720, fps: 30, maxBitrate: 2_500_000, scale: 3 },
  { name: "SD 480p", width: 854, height: 480, fps: 30, maxBitrate: 1_000_000, scale: 4.5 },
  { name: "Low 360p", width: 640, height: 360, fps: 30, maxBitrate: 600_000, scale: 6 },
];

export const SAMPLE_MS = 2000;
export const BAD_STREAK_TO_STEP_DOWN = 3;
export const GOOD_SAMPLES_TO_STEP_UP = 10; // 10 x 2s = 20 stable seconds
export const LOSS_BAD_THRESHOLD = 0.08;
export const FPS_BAD_RATIO = 0.6;

export function isBadSample(sample, targetFps) {
  if (!sample) return false; // missing data is "Unavailable", not bad
  if (sample.qualityLimitationReason === "bandwidth" ||
      sample.qualityLimitationReason === "cpu") return true;
  if (typeof sample.packetLossRatio === "number" &&
      sample.packetLossRatio > LOSS_BAD_THRESHOLD) return true;
  if (typeof sample.framesPerSecond === "number" && targetFps > 0 &&
      sample.framesPerSecond < targetFps * FPS_BAD_RATIO) return true;
  return false;
}

export class AdaptationController {
  /** @param {number} ceilingRung index into LADDER of the user's preset */
  constructor(ceilingRung = 0) {
    this.ceiling = ceilingRung;
    this.rung = ceilingRung;
    this.badStreak = 0;
    this.goodStreak = 0;
  }

  /**
   * Feed one 2-second sample. Returns {action, rung} where action is
   * "down" | "up" | "none".
   */
  feed(sample, targetFps = 30) {
    if (isBadSample(sample, targetFps)) {
      this.badStreak += 1;
      this.goodStreak = 0;
      if (this.badStreak >= BAD_STREAK_TO_STEP_DOWN &&
          this.rung < LADDER.length - 1) {
        this.rung += 1;
        this.badStreak = 0;
        return { action: "down", rung: this.rung };
      }
      return { action: "none", rung: this.rung };
    }
    this.goodStreak += 1;
    this.badStreak = 0;
    if (this.goodStreak >= GOOD_SAMPLES_TO_STEP_UP && this.rung > this.ceiling) {
      this.rung -= 1;
      this.goodStreak = 0;
      return { action: "up", rung: this.rung };
    }
    return { action: "none", rung: this.rung };
  }
}
