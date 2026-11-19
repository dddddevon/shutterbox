import { NavLink, Outlet, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { api } from "../api/client";
import { useAuth } from "../auth";
import { Avatar } from "./ui";

function LabBadge() {
  const q = useQuery({ queryKey: ["health"], queryFn: () => api<{ lab: string }>("/health"), staleTime: 30_000 });
  if (!q.data) return null;
  const vuln = q.data.lab === "vuln";
  return (
    <span
      title={vuln ? "Security lab: the planted IDOR flaws are switched on" : "Security lab: all access checks are on"}
      className={`rounded-full px-2.5 py-1 text-[11px] font-bold tracking-wide ${vuln ? "bg-orange-100 text-orange-800" : "bg-emerald-100 text-emerald-800"}`}
    >
      LAB · {vuln ? "VULNERABLE" : "SECURE"}
    </span>
  );
}

const link = ({ isActive }: { isActive: boolean }) =>
  `flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium ${isActive ? "bg-neutral-100 text-ink" : "text-neutral-600 hover:bg-neutral-100"}`;

export default function Layout() {
  const { me, logout } = useAuth();
  const nav = useNavigate();
  const items = [
    { to: "/", label: "Home", icon: "⌂" },
    { to: "/explore", label: "Explore", icon: "◎" },
    { to: "/new", label: "New post", icon: "+" },
    { to: "/messages", label: "Messages", icon: "✉" },
    { to: "/settings", label: "Settings", icon: "⚙" },
  ];
  return (
    <div className="mx-auto flex min-h-screen max-w-6xl">
      <aside className="sticky top-0 hidden h-screen w-60 shrink-0 flex-col gap-1 border-r border-neutral-200 px-4 py-6 md:flex">
        <NavLink to="/" className="mb-6 px-3 font-display text-2xl font-bold tracking-tight">Shutterbox</NavLink>
        {items.map((i) => (
          <NavLink key={i.to} to={i.to} end={i.to === "/"} className={link}>
            <span className="w-5 text-center" aria-hidden>{i.icon}</span>
            {i.label}
          </NavLink>
        ))}
        {me && (
          <NavLink to={`/u/${me.username}`} className={link}>
            <Avatar user={me} size={20} /> Profile
          </NavLink>
        )}
        {/* Hidden for non-admins. Hiding a link is not access control: see IDOR-6. */}
        {me?.role === "admin" && (
          <NavLink to="/admin" className={link}>
            <span className="w-5 text-center" aria-hidden>★</span>Admin panel
          </NavLink>
        )}
        <div className="mt-auto grid gap-3 px-3">
          <LabBadge />
          {me && (
            <button
              className="text-left text-sm text-neutral-500 hover:text-ink"
              onClick={async () => {
                await logout();
                nav("/login");
              }}
            >
              Log out {me.username}
            </button>
          )}
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-10 flex items-center justify-between border-b border-neutral-200 bg-white/90 px-4 py-3 backdrop-blur md:hidden">
          <span className="font-display text-xl font-bold">Shutterbox</span>
          <LabBadge />
        </header>
        <main className="flex-1 px-4 py-6 pb-24 md:px-8 md:pb-6">
          <Outlet />
        </main>
        <nav className="fixed inset-x-0 bottom-0 z-10 flex justify-around border-t border-neutral-200 bg-white py-2 md:hidden">
          {items.map((i) => (
            <NavLink key={i.to} to={i.to} end={i.to === "/"} className={({ isActive }) => `px-3 py-1 text-lg ${isActive ? "text-ink" : "text-neutral-400"}`} aria-label={i.label}>
              {i.icon}
            </NavLink>
          ))}
          {me?.role === "admin" && <NavLink to="/admin" className="px-3 py-1 text-lg text-neutral-400" aria-label="Admin">★</NavLink>}
        </nav>
      </div>
    </div>
  );
}
