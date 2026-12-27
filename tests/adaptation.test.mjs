import { test } from "node:test";
import assert from "node:assert/strict";
import {
  AdaptationController,
  isBadSample,
  LADDER,
} from "../scripts/adaptation.mjs";

const good = { qualityLimitationReason: "none", packetLossRatio: 0.01, framesPerSecond: 30 };
const badLoss = { qualityLimitationReason: "none", packetLossRatio: 0.2, framesPerSecond: 30 };
const badCpu = { qualityLimitationReason: "cpu", packetLossRatio: 0, framesPerSecond: 30 };
const badFps = { qualityLimitationReason: "none", packetLossRatio: 0, framesPerSecond: 10 };

test("missing sample is not bad (Unavailable is not congestion)", () => {
  assert.equal(isBadSample(null, 30), false);
  assert.equal(isBadSample(undefined, 30), false);
  assert.equal(isBadSample({}, 30), false);
});

test("loss, cpu limitation and fps collapse are bad", () => {
  assert.equal(isBadSample(badLoss, 30), true);
  assert.equal(isBadSample(badCpu, 30), true);
  assert.equal(isBadSample(badFps, 30), true);
  assert.equal(isBadSample(good, 30), false);
});

test("3 consecutive bad samples step down exactly one rung", () => {
  const c = new AdaptationController(0);
  assert.equal(c.feed(badLoss).action, "none");
  assert.equal(c.feed(badLoss).action, "none");
  const r = c.feed(badLoss);
  assert.equal(r.action, "down");
  assert.equal(r.rung, 1);
});

test("a good sample resets the bad streak", () => {
  const c = new AdaptationController(0);
  c.feed(badCpu); c.feed(badCpu); c.feed(good);
  assert.equal(c.feed(badCpu).action, "none");
  assert.equal(c.rung, 0);
});

test("20 stable seconds (10 good samples) step up one rung, never above the ceiling", () => {
  const c = new AdaptationController(0);
  c.feed(badLoss); c.feed(badLoss); c.feed(badLoss); // down to rung 1
  assert.equal(c.rung, 1);
  let last;
  for (let i = 0; i < 10; i++) last = c.feed(good);
  assert.equal(last.action, "up");
  assert.equal(c.rung, 0);
  for (let i = 0; i < 30; i++) last = c.feed(good);
  assert.equal(c.rung, 0, "never steps above the user's preset ceiling");
});

test("ladder is monotonic: bitrates and resolutions descend", () => {
  for (let i = 1; i < LADDER.length; i++) {
    assert.ok(LADDER[i].maxBitrate < LADDER[i - 1].maxBitrate);
    assert.ok(LADDER[i].width < LADDER[i - 1].width);
  }
});
