import { BODY_CONNECTIONS } from "./landmarks";
import type { PoseFrame } from "./types";

/** Draw a skeleton for one frame onto a canvas sized like the video (width x height pixels). */
export function drawPose(ctx: CanvasRenderingContext2D, frame: PoseFrame, width: number, height: number): void {
  ctx.clearRect(0, 0, width, height);
  const lms = frame.landmarks;
  if (!lms) return;
  const scale = Math.max(1, Math.min(width, height) / 360);
  ctx.lineCap = "round";
  ctx.lineWidth = 3 * scale;
  for (const [a, b] of BODY_CONNECTIONS) {
    const p = lms[a], q = lms[b];
    if (!p || !q) continue;
    const vis = Math.min(p.visibility, q.visibility);
    if (vis < 0.3) continue;
    ctx.strokeStyle = vis >= 0.6 ? "rgba(56, 189, 248, 0.95)" : "rgba(148, 163, 184, 0.6)";
    ctx.beginPath();
    ctx.moveTo(p.x * width, p.y * height);
    ctx.lineTo(q.x * width, q.y * height);
    ctx.stroke();
  }
  const joints = new Set(BODY_CONNECTIONS.flat());
  for (const i of joints) {
    const p = lms[i];
    if (!p || p.visibility < 0.3) continue;
    ctx.fillStyle = p.visibility >= 0.6 ? "#f8fafc" : "rgba(148, 163, 184, 0.7)";
    ctx.beginPath();
    ctx.arc(p.x * width, p.y * height, 3.5 * scale, 0, Math.PI * 2);
    ctx.fill();
  }
}
