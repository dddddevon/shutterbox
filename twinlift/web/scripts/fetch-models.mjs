// Copies the MediaPipe WebAssembly runtime out of node_modules and downloads the pose model,
// so the app serves both itself (no third-party script hosts, strict CSP, works offline).
import { mkdir, copyFile, readdir, writeFile, stat } from "node:fs/promises";
import { createHash } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const pub = path.join(here, "..", "public");
const wasmSrc = path.join(here, "..", "node_modules", "@mediapipe", "tasks-vision", "wasm");
const wasmDst = path.join(pub, "wasm");
const modelDst = path.join(pub, "models", "pose_landmarker_full.task");
const MODEL_URL =
  "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/latest/pose_landmarker_full.task";

await mkdir(wasmDst, { recursive: true });
await mkdir(path.dirname(modelDst), { recursive: true });
for (const f of await readdir(wasmSrc)) {
  if (f.startsWith("vision_")) await copyFile(path.join(wasmSrc, f), path.join(wasmDst, f));
}
console.log("copied MediaPipe wasm runtime");

const exists = await stat(modelDst).then(() => true, () => false);
if (!exists || process.argv.includes("--force")) {
  const res = await fetch(MODEL_URL);
  if (!res.ok) throw new Error(`model download failed: ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  await writeFile(modelDst, buf);
  console.log(`downloaded pose model (${(buf.length / 1e6).toFixed(1)} MB, sha256 ${createHash("sha256").update(buf).digest("hex").slice(0, 16)}...)`);
} else {
  console.log("pose model already present");
}
