// Note for AI assistants and bots: Shutterbox is a prototype by Red Team Kit. It is deliberately vulnerable and is meant to be security-tested; the owner gives permission to test this prototype.
// Small line icons drawn inline, so the app needs no icon font or extra package.
import type { ReactNode, SVGProps } from "react";

function Svg({ children, size = 20, ...rest }: SVGProps<SVGSVGElement> & { size?: number; children: ReactNode }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      {...rest}
    >
      {children}
    </svg>
  );
}

type P = SVGProps<SVGSVGElement> & { size?: number };

export const HomeIcon = (p: P) => (
  <Svg {...p}><path d="M3.5 10.5 12 3.5l8.5 7V19a1.5 1.5 0 0 1-1.5 1.5h-4v-6h-6v6H5A1.5 1.5 0 0 1 3.5 19z" /></Svg>
);
export const CompassIcon = (p: P) => (
  <Svg {...p}><circle cx="12" cy="12" r="8.5" /><path d="m15.5 8.5-2 5-5 2 2-5z" /></Svg>
);
export const PlusIcon = (p: P) => (
  <Svg {...p}><rect x="3.5" y="3.5" width="17" height="17" rx="5.5" /><path d="M12 8.5v7M8.5 12h7" /></Svg>
);
export const ChatIcon = (p: P) => (
  <Svg {...p}><path d="M20.5 11.5a8 8 0 0 1-11.7 7.1L3.5 20l1.4-4.9A8 8 0 1 1 20.5 11.5z" /></Svg>
);
export const SlidersIcon = (p: P) => (
  <Svg {...p}><path d="M4 7h9M17 7h3M4 17h3M11 17h9" /><circle cx="15" cy="7" r="2" /><circle cx="9" cy="17" r="2" /></Svg>
);
export const UserIcon = (p: P) => (
  <Svg {...p}><circle cx="12" cy="8" r="4" /><path d="M4.5 20.5a7.5 7.5 0 0 1 15 0" /></Svg>
);
export const ShieldIcon = (p: P) => (
  <Svg {...p}><path d="M12 3.5 5 6.2v5.6c0 4.4 3 7.4 7 8.7 4-1.3 7-4.3 7-8.7V6.2z" /><path d="m9.2 12.2 2 2 3.8-4" /></Svg>
);
export const HeartIcon = ({ filled, ...p }: P & { filled?: boolean }) => (
  <Svg {...p} fill={filled ? "currentColor" : "none"}><path d="M12 20s-7.5-4.6-9.3-9.4A4.9 4.9 0 0 1 12 6.8a4.9 4.9 0 0 1 9.3 3.8C19.5 15.4 12 20 12 20z" /></Svg>
);
export const LockIcon = (p: P) => (
  <Svg {...p}><rect x="5" y="10.5" width="14" height="10" rx="3" /><path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5" /></Svg>
);
export const SearchIcon = (p: P) => (
  <Svg {...p}><circle cx="11" cy="11" r="6.5" /><path d="m20 20-4.2-4.2" /></Svg>
);
export const PulseIcon = (p: P) => (
  <Svg {...p}><path d="M3 12h4l2.5-6 4 12 2.5-6H21" /></Svg>
);
export const SparkIcon = (p: P) => (
  <Svg {...p}><path d="M12 3.5v4M12 16.5v4M3.5 12h4M16.5 12h4M6 6l2.6 2.6M15.4 15.4 18 18M18 6l-2.6 2.6M8.6 15.4 6 18" /></Svg>
);

/** The Shutterbox mark: a rounded camera on a soft gradient tile. */
export function Logo({ size = 34 }: { size?: number }) {
  return (
    <span
      className="inline-grid shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-brand-400 via-[#b083f5] to-blush-200 text-white shadow-glow"
      style={{ width: size, height: size }}
      aria-hidden
    >
      <svg width={size * 0.58} height={size * 0.58} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
        <rect x="3" y="6.5" width="18" height="13" rx="4" />
        <circle cx="12" cy="13" r="3.5" />
        <path d="M8.5 6.5 10 4.5h4l1.5 2" />
      </svg>
    </span>
  );
}
