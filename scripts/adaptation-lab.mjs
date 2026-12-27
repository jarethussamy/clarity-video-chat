// npm run lab:adaptation — synthetic quality-lab checks for the adaptation policy.
//
// Feeds synthetic getStats()-shaped samples through the shared adaptation
// policy (scripts/adaptation.mjs) and through the Python stats analyzer's
// documented input format, and prints a compact report. These are LOCAL,
// SYNTHETIC tests: they prove the policy logic, not any real call. Real
// measurements (join time, decoded fps, freezes) require physical devices
// and are recorded separately — see docs/TESTING.md.

import { AdaptationController, LADDER } from "./adaptation.mjs";

function scenario(name, samples, targetFps = 30) {
  const c = new AdaptationController(0);
  const moves = [];
  samples.forEach((s, i) => {
    const r = c.feed(s, targetFps);
    if (r.action !== "none") moves.push(`t=${(i + 1) * 2}s ${r.action} -> ${LADDER[r.rung].name}`);
  });
  console.log(`${name}: final=${LADDER[c.rung].name} moves=[${moves.join("; ") || "none"}]`);
  return c;
}

const good = { qualityLimitationReason: "none", packetLossRatio: 0.01, framesPerSecond: 30 };
const lossy = { qualityLimitationReason: "bandwidth", packetLossRatio: 0.15, framesPerSecond: 18 };

console.log("Clarity quality lab (synthetic samples — not a real call)");
scenario("stable 4K for 60s", Array(30).fill(good));
scenario("congestion at t=10s, recovers at t=30s", [
  ...Array(5).fill(good), ...Array(10).fill(lossy), ...Array(25).fill(good),
]);
scenario("sustained congestion for 60s", Array(30).fill(lossy));
scenario("flapping (alternating)", Array.from({ length: 30 }, (_, i) => (i % 2 ? lossy : good)));

console.log("lab: policy scenarios completed");
