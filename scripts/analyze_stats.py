#!/usr/bin/env python3
"""Clarity call-quality stats analyzer.

Reads the JSON file produced by Clarity Video Chat's "Download stats (JSON)"
button and prints a plain-language quality report: average/peak bitrate,
resolution, frame rate, jitter, packet loss, round-trip time and the app's
0-100 quality score, with a short verdict on what is limiting quality.

Usage:
    python3 analyze_stats.py path/to/clarity-stats.json

No third-party packages required (Python 3.9+ standard library only).
The parser is deliberately tolerant of key naming: it accepts the app's
export format and common aliases (bitrate / bitrate_kbps / bitrateMbps,
rtt / roundTripTime, loss / packetLoss, ...).
"""

import json
import statistics
import sys

ALIASES = {
    "bitrate_mbps": ("bitrateMbps", "bitrate_mbps", "bitrate", "bitrate_kbps", "bitrateKbps"),
    "fps": ("fps", "frameRate", "framesPerSecond"),
    "jitter_ms": ("jitterMs", "jitter_ms", "jitter"),
    "loss_pct": ("lossPct", "loss_pct", "packetLoss", "loss", "packetLossPct"),
    "rtt_ms": ("rttMs", "rtt_ms", "rtt", "roundTripTime", "roundTripTimeMs"),
    "score": ("score", "qualityScore"),
    "width": ("width", "frameWidth"),
    "height": ("height", "frameHeight"),
    "codec": ("codec",),
}


def pick(sample, field):
    for key in ALIASES[field]:
        if key in sample and sample[key] is not None:
            value = sample[key]
            if field == "bitrate_mbps" and key.endswith("kbps"):
                return float(value) / 1000.0
            if field in ("jitter_ms", "rtt_ms") and isinstance(value, (int, float)) and value < 5:
                return float(value) * 1000.0  # seconds -> ms
            return value
    return None


def numbers(samples, field):
    out = []
    for s in samples:
        v = pick(s, field)
        if isinstance(v, (int, float)):
            out.append(float(v))
    return out


def fmt(values, unit="", digits=2):
    if not values:
        return "no data"
    return (
        f"avg {statistics.mean(values):.{digits}f}{unit}, "
        f"min {min(values):.{digits}f}{unit}, max {max(values):.{digits}f}{unit}"
    )


def main(argv):
    if len(argv) != 2:
        print(__doc__)
        return 2
    with open(argv[1], "r", encoding="utf-8") as fh:
        data = json.load(fh)

    if isinstance(data, dict):
        samples = data.get("samples") or data.get("stats") or []
        snapshot = data.get("snapshot") or data.get("current") or {}
    elif isinstance(data, list):
        samples, snapshot = data, {}
    else:
        print("Unrecognized stats file format.")
        return 1
    if snapshot:
        samples = samples + [snapshot]
    if not samples:
        print("No samples found in this stats file.")
        return 1

    print(f"Clarity stats report - {len(samples)} sample(s)\n")

    widths = numbers(samples, "width")
    heights = numbers(samples, "height")
    if widths and heights:
        print(f"Resolution:  {int(max(widths))}x{int(max(heights))} (largest seen)")
    codecs = [pick(s, "codec") for s in samples if pick(s, "codec")]
    if codecs:
        print(f"Codec:       {max(set(codecs), key=codecs.count)}")
    print(f"Bitrate:     {fmt(numbers(samples, 'bitrate_mbps'), ' Mbps')}")
    print(f"Frame rate:  {fmt(numbers(samples, 'fps'), ' fps', 1)}")
    print(f"Jitter:      {fmt(numbers(samples, 'jitter_ms'), ' ms', 1)}")
    print(f"Packet loss: {fmt(numbers(samples, 'loss_pct'), '%', 2)}")
    print(f"Round trip:  {fmt(numbers(samples, 'rtt_ms'), ' ms', 0)}")
    scores = numbers(samples, "score")
    print(f"Score:       {fmt(scores, '/100', 0)}")

    verdicts = []
    loss = numbers(samples, "loss_pct")
    if loss and statistics.mean(loss) > 2:
        verdicts.append("Packet loss is high - Wi-Fi or upload bandwidth is the likely limit.")
    rtt = numbers(samples, "rtt_ms")
    if rtt and statistics.mean(rtt) > 250:
        verdicts.append("Round-trip time is high - distance or a congested network is adding delay.")
    jitter = numbers(samples, "jitter_ms")
    if jitter and statistics.mean(jitter) > 30:
        verdicts.append("Jitter is high - an unstable connection; moving closer to the router helps.")
    if scores and statistics.mean(scores) >= 85:
        verdicts.append("Overall this call was excellent (score 85+).")
    elif scores and statistics.mean(scores) < 60:
        verdicts.append("Overall score is low - check the Limitation field in the app; bandwidth is the usual cause.")
    if not verdicts:
        verdicts.append("Nothing alarming in these numbers.")
    print("\nVerdict:")
    for v in verdicts:
        print(f"  - {v}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))
