/**
 * Units. The API always speaks kilograms; only the screen shows pounds.
 * Keeping one wire unit avoids the classic bug of mixing kg and lb values in the model.
 */
import type { Units } from "../../../shared/types";

export const KG_PER_LB = 0.45359237;

export const toDisplay = (kg: number, u: Units) => (u === "lb" ? kg / KG_PER_LB : kg);
export const fromDisplay = (v: number, u: Units) => (u === "lb" ? v * KG_PER_LB : v);

/** Round to what you can actually load on a bar: 2.5 kg or 5 lb steps. */
export function plateRound(kg: number, u: Units): number {
  const step = u === "lb" ? 5 : 2.5;
  return Math.round(toDisplay(kg, u) / step) * step;
}

/** "182.5 kg" / "402 lb". */
export function fmtW(kg: number | null | undefined, u: Units, opts: { plate?: boolean; digits?: number } = {}): string {
  if (kg == null || !Number.isFinite(kg)) return "–";
  const v = opts.plate ? plateRound(kg, u) : toDisplay(kg, u);
  const digits = opts.digits ?? (opts.plate ? (u === "kg" && v % 1 ? 1 : 0) : 1);
  return `${v.toFixed(digits)} ${u}`;
}

/** Number only, for inputs. */
export const inputValue = (kg: number | null | undefined, u: Units) =>
  kg == null ? "" : String(Math.round(toDisplay(kg, u) * 10) / 10);
