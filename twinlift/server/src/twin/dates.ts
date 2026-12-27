/** Calendar-date helpers. A "day number" is days since 1970-01-01 for an ISO date, UTC-based. */
import type { ISODate } from "../../../shared/types.js";

const MS_PER_DAY = 86_400_000;

export function dayNum(iso: ISODate): number {
  return Math.floor(Date.parse(iso + "T00:00:00Z") / MS_PER_DAY);
}

export function isoOf(day: number): ISODate {
  return new Date(day * MS_PER_DAY).toISOString().slice(0, 10);
}

export function addDays(iso: ISODate, n: number): ISODate {
  return isoOf(dayNum(iso) + n);
}

export function todayUtc(): ISODate {
  return new Date().toISOString().slice(0, 10);
}

/** Whole years between a birth year and a date. */
export function ageOn(birthYear: number | null, iso: ISODate): number {
  if (!birthYear) return 30;
  return Number(iso.slice(0, 4)) - birthYear;
}
