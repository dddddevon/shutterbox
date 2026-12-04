import { NavLink, Outlet } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { api } from "../api/client";
import { useAuth } from "../auth";
import { Avatar } from "./ui";
import ViewingAs from "./ViewingAs";
import { ChatIcon, CompassIcon, HomeIcon, Logo, PlusIcon, ShieldIcon, SlidersIcon } from "./icons";

function LabBadge({ compact = false }: { compact?: boolean }) {
  const q = useQuery({ queryKey: ["health"], queryFn: () => api<{ lab: string }>("/health"), staleTime: 30_000 });
  if (!q.data) return null;
  const vuln = q.data.lab === "vuln";
  return (
    <span
      title={vuln ? "Security lab: the planted IDOR flaws are switched on" : "Security lab: all access checks are on"}
      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-3 py-1 text-[11px] font-bold ${vuln ? "bg-blush-100 text-[#b14a3a]" : "bg-mint-100 text-mint-700"}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${vuln ? "bg-blush-500" : "bg-mint-600"}`} aria-hidden />
      {compact ? (vuln ? "vuln" : "secure") : `Lab · ${vuln ? "vulnerable" : "secure"}`}
    </span>
  );
}

const link = ({ isActive }: { isActive: boolean }) =>
  `group flex items-center gap-3 rounded-2xl px-3.5 py-2.5 text-[15px] font-semibold transition ${
    isActive ? "bg-brand-50 text-brand-700 shadow-[inset_0_0_0_1px_theme(colors.brand.100)]" : "text-neutral-500 hover:bg-brand-50/60 hover:text-ink"
  }`;

type Item = { to: string; label: string; icon: ReactNode };

export default function Layout() {
  const { me } = useAuth();
  const items: Item[] = [
    { to: "/", label: "Home", icon: <HomeIcon /> },
    { to: "/explore", label: "Explore", icon: <CompassIcon /> },
    { to: "/new", label: "New post", icon: <PlusIcon /> },
    { to: "/messages", label: "Messages", icon: <ChatIcon /> },
    { to: "/settings", label: "Settings", icon: <SlidersIcon /> },
  ];
  return (
    <div className="mx-auto flex min-h-screen max-w-7xl gap-6 md:px-5">
      <aside className="sticky top-5 my-5 hidden h-[calc(100vh-2.5rem)] w-64 shrink-0 flex-col gap-1 rounded-4xl bg-white/80 p-4 shadow-soft ring-1 ring-white backdrop-blur md:flex">
        <NavLink to="/" className="mb-5 flex items-center gap-2.5 px-2 pt-1">
          <Logo />
          <span className="font-display text-xl font-extrabold tracking-tight">Shutterbox</span>
        </NavLink>
        {items.map((i) => (
          <NavLink key={i.to} to={i.to} end={i.to === "/"} className={link}>
            {i.icon}
            {i.label}
          </NavLink>
        ))}
        {me && (
          <NavLink to={`/u/${me.username}`} className={link}>
            <Avatar user={me} size={22} /> Profile
          </NavLink>
        )}
        {/* Hidden for non-admins. Hiding a link is not access control: see IDOR-6. */}
        {me?.role === "admin" && (
          <NavLink to="/admin" className={link}>
            <ShieldIcon />
            Admin panel
          </NavLink>
        )}
        <div className="mt-auto grid gap-3 rounded-3xl bg-gradient-to-br from-brand-50 to-blush-50 p-4">
          <LabBadge />
          <ViewingAs />
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-10 flex items-center justify-between gap-2 border-b border-white/70 bg-white/75 px-4 py-3 backdrop-blur-xl md:hidden">
          <span className="flex items-center gap-2">
            <Logo size={30} />
            <span className="hidden font-display text-lg font-extrabold tracking-tight min-[360px]:inline">Shutterbox</span>
          </span>
          <div className="flex items-center gap-2">
            <ViewingAs compact />
            <LabBadge compact />
          </div>
        </header>
        <main className="flex-1 px-4 py-6 pb-28 md:px-4 md:py-9 md:pb-10">
          <Outlet />
        </main>
        <nav className="fixed inset-x-3 bottom-3 z-10 flex justify-around rounded-3xl bg-white/90 p-1.5 shadow-lift ring-1 ring-white backdrop-blur-xl md:hidden">
          {items.map((i) => (
            <NavLink
              key={i.to}
              to={i.to}
              end={i.to === "/"}
              className={({ isActive }) => `grid h-11 w-12 place-items-center rounded-2xl transition ${isActive ? "bg-brand-50 text-brand-600" : "text-neutral-400"}`}
              aria-label={i.label}
            >
              {i.icon}
            </NavLink>
          ))}
          {me?.role === "admin" && (
            <NavLink to="/admin" className={({ isActive }) => `grid h-11 w-12 place-items-center rounded-2xl ${isActive ? "bg-brand-50 text-brand-600" : "text-neutral-400"}`} aria-label="Admin">
              <ShieldIcon />
            </NavLink>
          )}
        </nav>
      </div>
    </div>
  );
}
