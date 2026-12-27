/**
 * Which exercises tire (and train) which main lift, as a fraction of a set of the lift itself.
 * Example: a set of RDLs counts as 0.6 of a deadlift set for deadlift fatigue and 0.3 for squat.
 * These are coaching estimates, not measured constants; the twin's fitted fatigue gain absorbs
 * some of the error for each person.
 */
import type { CardioKind, Exercise, MainLift } from "../../../shared/types.js";

type Row = Record<MainLift, number>;

export const TRANSFER: Record<Exercise, Row> = {
  squat:            { squat: 1.0, bench: 0.05, deadlift: 0.45 },
  bench:            { squat: 0.0, bench: 1.0, deadlift: 0.0 },
  deadlift:         { squat: 0.4, bench: 0.05, deadlift: 1.0 },
  ohp:              { squat: 0.0, bench: 0.45, deadlift: 0.0 },
  row:              { squat: 0.05, bench: 0.1, deadlift: 0.25 },
  pullup:           { squat: 0.0, bench: 0.1, deadlift: 0.15 },
  rdl:              { squat: 0.3, bench: 0.0, deadlift: 0.6 },
  front_squat:      { squat: 0.75, bench: 0.0, deadlift: 0.3 },
  pause_squat:      { squat: 0.9, bench: 0.0, deadlift: 0.35 },
  close_grip_bench: { squat: 0.0, bench: 0.8, deadlift: 0.0 },
  incline_bench:    { squat: 0.0, bench: 0.6, deadlift: 0.0 },
  dip:              { squat: 0.0, bench: 0.4, deadlift: 0.0 },
  lunge:            { squat: 0.4, bench: 0.0, deadlift: 0.2 },
  leg_press:        { squat: 0.45, bench: 0.0, deadlift: 0.15 },
  hip_thrust:       { squat: 0.15, bench: 0.0, deadlift: 0.3 },
  good_morning:     { squat: 0.35, bench: 0.0, deadlift: 0.5 },
  back_extension:   { squat: 0.1, bench: 0.0, deadlift: 0.25 },
  plank:            { squat: 0.03, bench: 0.0, deadlift: 0.03 },
  ab_wheel:         { squat: 0.05, bench: 0.0, deadlift: 0.05 },
  lat_pulldown:     { squat: 0.0, bench: 0.05, deadlift: 0.1 },
  tricep_ext:       { squat: 0.0, bench: 0.2, deadlift: 0.0 },
  curl:             { squat: 0.0, bench: 0.03, deadlift: 0.03 },
  other:            { squat: 0.1, bench: 0.1, deadlift: 0.1 },
};

/** Fatigue per 30 minutes of cardio at moderate effort, per main lift (stress units). */
export const CARDIO_STRESS: Record<CardioKind, Row> = {
  run:     { squat: 0.6, bench: 0.05, deadlift: 0.45 },
  walk:    { squat: 0.1, bench: 0.0, deadlift: 0.08 },
  bike:    { squat: 0.45, bench: 0.0, deadlift: 0.25 },
  row_erg: { squat: 0.35, bench: 0.1, deadlift: 0.4 },
  swim:    { squat: 0.15, bench: 0.25, deadlift: 0.15 },
  sport:   { squat: 0.5, bench: 0.2, deadlift: 0.4 },
  other:   { squat: 0.3, bench: 0.1, deadlift: 0.25 },
};
