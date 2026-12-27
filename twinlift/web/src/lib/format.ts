import type { Exercise, MainLift } from "../../../shared/types";

/** Today's date in the user's local calendar (not UTC), as YYYY-MM-DD. */
export function todayISO(d = new Date()): string {
  const off = d.getTimezoneOffset() * 60000;
  return new Date(d.getTime() - off).toISOString().slice(0, 10);
}
export function addDays(iso: string, n: number): string {
  const d = new Date(iso + "T12:00:00");
  d.setDate(d.getDate() + n);
  return todayISO(d);
}
export function fmtDate(iso: string, opts: Intl.DateTimeFormatOptions = { month: "short", day: "numeric" }) {
  return new Date(iso.length === 10 ? iso + "T12:00:00" : iso).toLocaleDateString(undefined, opts);
}
export function timeAgo(iso: string): string {
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  if (s < 86400 * 7) return `${Math.floor(s / 86400)}d`;
  return fmtDate(iso);
}

export const LIFT_LABEL: Record<MainLift, string> = { squat: "Squat", bench: "Bench press", deadlift: "Deadlift" };

export const EXERCISE_LABEL: Record<Exercise, string> = {
  squat: "Squat", bench: "Bench press", deadlift: "Deadlift", ohp: "Overhead press", row: "Barbell row",
  pullup: "Pull-up", rdl: "Romanian deadlift", front_squat: "Front squat", pause_squat: "Pause squat",
  close_grip_bench: "Close-grip bench", incline_bench: "Incline bench", dip: "Dip", lunge: "Lunge",
  leg_press: "Leg press", hip_thrust: "Hip thrust", good_morning: "Good morning", back_extension: "Back extension",
  plank: "Plank", ab_wheel: "Ab wheel", lat_pulldown: "Lat pulldown", tricep_ext: "Triceps extension",
  curl: "Curl", other: "Other",
};

export const pretty = (s: string) => s.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase());
