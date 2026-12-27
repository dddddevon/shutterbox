/**
 * MediaPipe runtime: loads the pose model (self-hosted under /wasm and /models, no third-party
 * hosts) and turns a video file into landmark frames. Everything runs on the device.
 */
import { FilesetResolver, PoseLandmarker } from "@mediapipe/tasks-vision";
import type { Landmark, PoseFrame } from "./types";

const WASM_BASE = "/wasm";
const MODEL_URL = "/models/pose_landmarker_full.task";
/** Longest stretch of video analysed (seconds). A set rarely takes longer. */
export const MAX_VIDEO_SEC = 120;

type Mode = "VIDEO" | "IMAGE";
const cache = new Map<Mode, Promise<PoseLandmarker>>();

async function create(mode: Mode): Promise<PoseLandmarker> {
  const fileset = await FilesetResolver.forVisionTasks(WASM_BASE);
  const opts = (delegate: "GPU" | "CPU") => ({
    baseOptions: { modelAssetPath: MODEL_URL, delegate },
    runningMode: mode,
    numPoses: 1,
    minPoseDetectionConfidence: 0.5,
    minPosePresenceConfidence: 0.5,
    minTrackingConfidence: 0.5,
  });
  try {
    return await PoseLandmarker.createFromOptions(fileset, opts("GPU"));
  } catch {
    // No WebGL2 / GPU blocked (older phones, some privacy modes): the CPU path still works, slower.
    return await PoseLandmarker.createFromOptions(fileset, opts("CPU"));
  }
}

export function getLandmarker(mode: Mode): Promise<PoseLandmarker> {
  let p = cache.get(mode);
  if (!p) {
    p = create(mode);
    p.catch(() => cache.delete(mode)); // allow a retry after a failed load
    cache.set(mode, p);
  }
  return p;
}

function abortError(): DOMException {
  return new DOMException("Analysis cancelled", "AbortError");
}

function once(el: HTMLMediaElement, ev: string, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const onErr = () => { cleanup(); reject(new Error("This video can't be decoded by your browser. Try MP4 (H.264).")); };
    const onAbort = () => { cleanup(); reject(abortError()); };
    const onOk = () => { cleanup(); resolve(); };
    const cleanup = () => {
      el.removeEventListener(ev, onOk);
      el.removeEventListener("error", onErr);
      signal?.removeEventListener("abort", onAbort);
    };
    el.addEventListener(ev, onOk, { once: true });
    el.addEventListener("error", onErr, { once: true });
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

type RVFCVideo = HTMLVideoElement & { requestVideoFrameCallback?: (cb: () => void) => number };

/** Seek to `t` and wait until that frame is actually decoded and ready to read. */
async function seekTo(video: RVFCVideo, t: number, signal?: AbortSignal): Promise<void> {
  const seeked = once(video, "seeked", signal);
  // requestVideoFrameCallback fires when the new frame is presented, which is more reliable than
  // "seeked" alone on Chromium. A timeout guards browsers that skip the callback for hidden videos.
  const framed = video.requestVideoFrameCallback
    ? new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, 400);
        video.requestVideoFrameCallback!(() => { clearTimeout(timer); resolve(); });
      })
    : Promise.resolve();
  video.currentTime = t;
  await seeked;
  await framed;
}

function samplingFps(duration: number): number {
  if (duration <= 30) return 30;
  if (duration <= 60) return 20;
  return 15;
}

const copy = (lms: { x: number; y: number; z: number; visibility?: number }[]): Landmark[] =>
  lms.map((l) => ({ x: l.x, y: l.y, z: l.z, visibility: l.visibility ?? 0 }));

export interface ExtractResult { frames: PoseFrame[]; fps: number; aspect: number; truncated: boolean }

/** Decode the video frame by frame and run pose detection on each sampled frame. */
export async function extractFrames(file: Blob, onProgress?: (p: number) => void, signal?: AbortSignal): Promise<ExtractResult> {
  if (signal?.aborted) throw abortError();
  const landmarker = await getLandmarker("VIDEO");
  const url = URL.createObjectURL(file);
  const video = document.createElement("video") as RVFCVideo;
  video.muted = true;
  video.playsInline = true;
  video.preload = "auto";
  video.setAttribute("playsinline", "");
  // Must be in the DOM for some mobile browsers to decode frames; invisible and out of the layout.
  Object.assign(video.style, { position: "fixed", left: "-10000px", top: "0", width: "2px", height: "2px", opacity: "0", pointerEvents: "none" });
  document.body.appendChild(video);
  try {
    const meta = once(video, "loadeddata", signal);
    video.src = url;
    await meta;
    const duration = Number.isFinite(video.duration) ? video.duration : 0;
    if (!duration || !video.videoWidth) throw new Error("Couldn't read the video length or size.");
    const span = Math.min(duration, MAX_VIDEO_SEC);
    const fps = samplingFps(span);
    const step = 1 / fps;
    const total = Math.max(1, Math.floor(span / step));
    const frames: PoseFrame[] = [];
    let lastTs = -1;
    for (let k = 0; k < total; k++) {
      if (signal?.aborted) throw abortError();
      const t = Math.min(k * step, duration - 0.001);
      await seekTo(video, t, signal);
      // detectForVideo needs strictly increasing timestamps in milliseconds.
      const ts = Math.max(lastTs + 1, Math.round(t * 1000));
      lastTs = ts;
      const res = landmarker.detectForVideo(video, ts);
      const first = res.landmarks[0];
      frames.push({ t, landmarks: first ? copy(first) : null });
      (res as { close?: () => void }).close?.();
      onProgress?.((k + 1) / total);
    }
    return { frames, fps, aspect: video.videoWidth / video.videoHeight, truncated: duration > MAX_VIDEO_SEC };
  } finally {
    video.removeAttribute("src");
    video.load();
    video.remove();
    URL.revokeObjectURL(url);
  }
}

/** Run pose detection on a single photo. Honours the photo's EXIF orientation. */
export async function detectImage(file: Blob): Promise<{ landmarks: Landmark[] | null; aspect: number }> {
  const landmarker = await getLandmarker("IMAGE");
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  try {
    const res = landmarker.detect(bitmap);
    const first = res.landmarks[0];
    const out = { landmarks: first ? copy(first) : null, aspect: bitmap.width / bitmap.height };
    (res as { close?: () => void }).close?.();
    return out;
  } finally {
    bitmap.close();
  }
}
