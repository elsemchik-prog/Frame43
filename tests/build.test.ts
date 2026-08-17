import test from "node:test";
import assert from "node:assert/strict";
import { access, readFile, stat } from "node:fs/promises";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");

test("manifest contains the required MV3 entry points", async () => {
  const manifest = JSON.parse(await readFile(resolve(root, "dist/manifest.json"), "utf8"));
  assert.equal(manifest.manifest_version, 3);
  assert.equal(manifest.background.service_worker, "src/background.js");
  assert.ok(manifest.content_scripts[0].js.includes("src/content.js"));
  assert.ok(manifest.content_security_policy.extension_pages.includes("wasm-unsafe-eval"));
});

test("production bundle contains every runtime asset", async () => {
  const paths = [
    "dist/src/content.js",
    "dist/src/background.js",
    "dist/popup/popup.html",
    "dist/PRIVACY.md",
    "dist/RELEASE_CHECKLIST.md",
    "dist/vendor/mediapipe/vision_bundle.js",
    "dist/vendor/mediapipe/wasm/vision_wasm_internal.wasm",
    "dist/assets/models/blaze_face_short_range.tflite",
    "dist/assets/models/efficientdet_lite0.tflite",
    "dist/assets/models/face_landmarker.task",
    "dist/assets/models/pose_landmarker_lite.task",
  ];
  await Promise.all(paths.map((path) => access(resolve(root, path))));
});

test("model files are non-empty", async () => {
  const models = [
    "blaze_face_short_range.tflite",
    "efficientdet_lite0.tflite",
    "face_landmarker.task",
    "pose_landmarker_lite.task",
  ];
  for (const model of models) {
    const file = await stat(resolve(root, "dist/assets/models", model));
    assert.ok(file.size > 100_000, `${model} is unexpectedly small`);
  }
});

test("browser bundle has no Windows-only runtime dependency", async () => {
  const files = ["dist/src/content.js", "dist/src/background.js", "dist/popup/popup.js"];
  const source = (await Promise.all(files.map((file) => readFile(resolve(root, file), "utf8")))).join("\n");
  assert.doesNotMatch(source, /process\.platform|navigator\.platform|nativeMessaging|cmd\.exe|powershell\.exe/i);
});

test("release documentation includes macOS", async () => {
  const readme = await readFile(resolve(root, "dist/README.md"), "utf8");
  assert.match(readme, /macOS/);
});
