// What the in-browser app (/app) loads at run time, made before `next dev` / `next build`:
//  - public/fltut.zip: the renderer (../fltut), for Pyodide. Only what a browser render uses: the
//    Python, its fonts, pictures, meme sounds and voice lines; not the Mac-only parts (the Tk window,
//    Blender, speech) or the 3D stage's footage.
//  - public/vendor/mediabunny.mjs: the MP4 muxer's own build, loaded as is (Turbopack's transform
//    breaks one of its labelled loops).
import { copyFileSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { zipSync } from "fflate";

const site = fileURLToPath(new URL("..", import.meta.url));
const root = join(site, "..");
const src = join(root, "fltut");
const SKIP = new Set(["__pycache__", "speech", "footage", "gui.py", "blender_stage.py"]);

const files = {};
(function walk(dir) {
  for (const name of readdirSync(dir).sort()) {
    if (SKIP.has(name) || name.startsWith(".")) continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p);
    else if (dir !== src || name.endsWith(".py")) files[relative(root, p).split("\\").join("/")] = readFileSync(p);
  }
})(src);

const zip = zipSync(files, { level: 6, mtime: new Date(2026, 0, 1) });
writeFileSync(join(site, "public", "fltut.zip"), zip);
console.log(`fltut.zip: ${Object.keys(files).length} files, ${(zip.length / 1e6).toFixed(1)} MB`);

mkdirSync(join(site, "public", "vendor"), { recursive: true });
copyFileSync(join(site, "node_modules", "mediabunny", "dist", "bundles", "mediabunny.min.mjs"), join(site, "public", "vendor", "mediabunny.mjs"));
