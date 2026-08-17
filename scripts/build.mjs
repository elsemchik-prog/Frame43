import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { stripTypeScriptTypes } from "node:module";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const output = resolve(root, "dist");

await rm(output, { recursive: true, force: true });
await mkdir(resolve(output, "src"), { recursive: true });
await mkdir(resolve(output, "popup"), { recursive: true });

async function bundle(files, destination) {
  const sources = await Promise.all(files.map((file) => readFile(resolve(root, file), "utf8")));
  const joined = sources
    .join("\n")
    .replace(/^import .*;\r?\n/gm, "")
    .replace(/^export /gm, "");
  const javascript = stripTypeScriptTypes(joined, { mode: "transform" });
  await writeFile(resolve(output, destination), `(() => {\n${javascript}\n})();\n`);
}

await bundle(
  [
    "src/core/aspect-ratio.ts",
    "src/core/runtime-state.ts",
    "src/infrastructure/settings.ts",
    "src/cache/timeline-cache.ts",
    "src/composition/visual-saliency.ts",
    "src/ai/local-vision.ts",
    "src/composition/composition-engine.ts",
    "src/motion/virtual-camera.ts",
    "src/performance/adaptive-scheduler.ts",
    "src/platform/youtube-player.ts",
    "src/content.ts",
  ],
  "src/content.js",
);
await bundle(
  ["src/core/aspect-ratio.ts", "src/infrastructure/settings.ts", "popup/popup.ts"],
  "popup/popup.js",
);
await bundle(["src/diagnostics/error-reporting.ts", "src/background.ts"], "src/background.js");

const manifest = JSON.parse(await readFile(resolve(root, "manifest.json"), "utf8"));
await writeFile(resolve(output, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);
await cp(resolve(root, "popup/popup.html"), resolve(output, "popup/popup.html"));
await cp(resolve(root, "popup/popup.css"), resolve(output, "popup/popup.css"));
await cp(resolve(root, "README.md"), resolve(output, "README.md"));
await cp(resolve(root, "THIRD_PARTY_NOTICES.md"), resolve(output, "THIRD_PARTY_NOTICES.md"));
await cp(resolve(root, "PRIVACY.md"), resolve(output, "PRIVACY.md"));
await cp(resolve(root, "RELEASE_CHECKLIST.md"), resolve(output, "RELEASE_CHECKLIST.md"));
await cp(resolve(root, "assets"), resolve(output, "assets"), { recursive: true });
await mkdir(resolve(output, "vendor/mediapipe"), { recursive: true });
await cp(
  resolve(root, "node_modules/@mediapipe/tasks-vision/vision_bundle.js"),
  resolve(output, "vendor/mediapipe/vision_bundle.js"),
);
await cp(
  resolve(root, "node_modules/@mediapipe/tasks-vision/wasm"),
  resolve(output, "vendor/mediapipe/wasm"),
  { recursive: true },
);
