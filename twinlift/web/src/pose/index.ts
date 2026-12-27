/**
 * Public interface of the in-browser pose module. Pages import ONLY from here.
 * The video never leaves the device for analysis: MediaPipe runs locally (WebAssembly/GPU).
 *
 *   analyzeVideo:     video file -> landmarks per frame -> FormMetrics (pose/metrics.ts)
 *   analyzeBodyPhoto: photo -> body proportions (Anthropometry) for the digital twin
 *   drawPose:         skeleton overlay for playback
 * The findings/root-cause engine lives in shared/form so the server can re-run it.
 */
import type { Anthropometry } from "../../../shared/types";
import { anthropometryFromLandmarks, computeFormMetrics } from "./metrics";
import { detectImage, extractFrames } from "./runtime";
import { smoothFrames } from "./smoothing";
import type { AnalyzeOptions, VideoAnalysis } from "./types";

export type { Landmark, PoseFrame, AnalyzeOptions, VideoAnalysis } from "./types";
export { drawPose } from "./draw";
export { MAX_VIDEO_SEC } from "./runtime";

export async function analyzeVideo(file: Blob, opts: AnalyzeOptions): Promise<VideoAnalysis> {
  const { frames: raw, fps, aspect } = await extractFrames(file, (p) => opts.onProgress?.(p * 0.97), opts.signal);
  const frames = smoothFrames(raw);
  const metrics = computeFormMetrics(frames, { lift: opts.lift, view: opts.view, fps, aspect });
  opts.onProgress?.(1);
  return { metrics, frames };
}

export async function analyzeBodyPhoto(file: Blob): Promise<Omit<Anthropometry, "measuredAt">> {
  const { landmarks, aspect } = await detectImage(file);
  return anthropometryFromLandmarks(landmarks, aspect);
}
