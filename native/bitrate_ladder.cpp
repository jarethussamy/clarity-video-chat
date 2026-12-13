// Clarity bitrate ladder — C++17, no dependencies.
//
// Computes the recommended WebRTC send bitrate for a given capture size,
// frame rate and codec, using an illustrative bits-per-pixel model.
// The web app instead uses preset ceilings and browser congestion control. Useful when tuning presets or when
// checking what a device/network must sustain for a target quality.
//
// Build:  g++ -std=c++17 -O2 -o bitrate_ladder bitrate_ladder.cpp
// Usage:  ./bitrate_ladder                 -> full ladder at 30 fps, AV1
//         ./bitrate_ladder 1920 1080 30 vp9 -> one rung, in Mbps
//
// Model: bitrate = width * height * fps * bpp(codec), clamped to
// [0.3, 40] Mbps for this example. bpp values reflect each
// codec's relative efficiency at the same perceived quality:
// H.264 is the baseline; VP9 needs ~30% less, AV1 ~45% less, VP8 ~10% more.

#include <algorithm>
#include <cmath>
#include <cstdio>
#include <cstring>
#include <string>

static double bitsPerPixel(const std::string& codec) {
    if (codec == "av1")  return 0.0825; // ~45% below H.264
    if (codec == "vp9")  return 0.105;  // ~30% below H.264
    if (codec == "vp8")  return 0.165;  // ~10% above H.264
    return 0.15;                        // h264 baseline
}

static double recommendedMbps(int w, int h, int fps, const std::string& codec) {
    double bps = static_cast<double>(w) * h * fps * bitsPerPixel(codec);
    double mbps = bps / 1'000'000.0;
    return std::clamp(mbps, 0.3, 40.0);
}

int main(int argc, char** argv) {
    if (argc == 5) {
        int w = std::stoi(argv[1]);
        int h = std::stoi(argv[2]);
        int fps = std::stoi(argv[3]);
        std::string codec = argv[4];
        std::printf("%dx%d @ %d fps, %s -> %.2f Mbps\n",
                    w, h, fps, codec.c_str(), recommendedMbps(w, h, fps, codec));
        return 0;
    }
    if (argc != 1) {
        std::fprintf(stderr, "usage: %s [width height fps codec]\n", argv[0]);
        return 2;
    }
    const int rungs[][2] = {{640, 360}, {854, 480}, {1280, 720},
                            {1920, 1080}, {2560, 1440}, {3840, 2160}};
    const char* codecs[] = {"h264", "vp8", "vp9", "av1"};
    std::printf("Recommended send bitrate (Mbps) at 30 fps\n");
    std::printf("%-12s", "size");
    for (const char* c : codecs) std::printf(" %8s", c);
    std::printf("\n");
    for (const auto& r : rungs) {
        char label[32];
        std::snprintf(label, sizeof(label), "%dx%d", r[0], r[1]);
        std::printf("%-12s", label);
        for (const char* c : codecs)
            std::printf(" %8.2f", recommendedMbps(r[0], r[1], 30, c));
        std::printf("\n");
    }
    return 0;
}
