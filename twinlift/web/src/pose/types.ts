import type { CameraView, MainLift, FormMetrics } from "../../../shared/types";

/** One MediaPipe landmark in normalised image coordinates (x, y in 0..1, y pointing down). */
export interface Landmark { x: number; y: number; z: number; visibility: number }
/** Landmarks for one video frame at time `t` seconds (null when no person was found). */
export interface PoseFrame { t: number; landmarks: Landmark[] | null }

export interface AnalyzeOptions {
  lift: MainLift;
  /** If omitted the module guesses the camera angle. */
  view?: CameraView;
  /** 0..1 progress callback. */
  onProgress?: (p: number) => void;
  signal?: AbortSignal;
}

export interface VideoAnalysis {
  metrics: FormMetrics;
  /** Per-frame landmarks, for drawing the skeleton over the video. */
  frames: PoseFrame[];
}
