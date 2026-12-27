// Render the PWA / touch icons from icon.svg (the single source of truth).
// Runs at deploy time (see netlify.toml) so no binary icons live in git.
//   npm run build:icons
import { Resvg } from "@resvg/resvg-js";
import { readFile, writeFile } from "node:fs/promises";

const svg = await readFile("icon.svg", "utf8");
const targets = [
  ["icon-512.png", 512],
  ["icon-192.png", 192],
  ["apple-touch-icon.png", 180],
  ["favicon-32.png", 32],
];
for (const [name, size] of targets) {
  const png = new Resvg(svg, { fitTo: { mode: "width", value: size } }).render().asPng();
  await writeFile(name, png);
  console.log(`built ${name} (${size}x${size}, ${png.length} bytes)`);
}
