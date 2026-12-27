/** Tiny stroke icons (inline SVG, no icon font or third-party host). Decorative: aria-hidden. */
export type IconName = "twin" | "log" | "video" | "feed" | "sim" | "target" | "user" | "gear" | "heart" | "comment" | "plus" | "trash";

const PATHS: Record<IconName, string> = {
  twin: "M4 12h3l2-6 4 12 2-6h5",
  log: "M5 4h14v16H5zM8 8h8M8 12h8M8 16h5",
  video: "M3 6h12v12H3zM15 10l6-3v10l-6-3",
  feed: "M4 5h16v4H4zM4 11h16v8H4z",
  sim: "M4 19V5M4 19h16M7 15l4-5 3 3 5-7",
  target: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z",
  user: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21c1-4 4-6 8-6s7 2 8 6",
  gear: "M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M5 19l2-2M17 7l2-2",
  heart: "M12 20s-7-4.5-7-10a4 4 0 0 1 7-2.5A4 4 0 0 1 19 10c0 5.5-7 10-7 10z",
  comment: "M4 5h16v11H9l-5 4z",
  plus: "M12 5v14M5 12h14",
  trash: "M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13",
};

export function Icon({ name, filled = false }: { name: IconName; filled?: boolean }) {
  return (
    <svg className="icon" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill={filled ? "currentColor" : "none"} stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d={PATHS[name]} />
    </svg>
  );
}
