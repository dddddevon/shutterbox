/**
 * App shell. One nav definition renders two ways via CSS:
 * a bottom tab bar on phones (thumb reach) and a sidebar on wide screens.
 */
import { NavLink, Outlet } from "react-router-dom";
import { useAuth } from "../lib/auth";
import { Icon, type IconName } from "./Icon";

const NAV: { to: string; label: string; icon: IconName; primary?: boolean }[] = [
  { to: "/", label: "Twin", icon: "twin", primary: true },
  { to: "/log", label: "Log", icon: "log", primary: true },
  { to: "/form", label: "Form check", icon: "video", primary: true },
  { to: "/feed", label: "Feed", icon: "feed", primary: true },
  { to: "/simulate", label: "What-if", icon: "sim" },
  { to: "/calibrate", label: "Calibrate", icon: "target" },
  { to: "/profile", label: "Body & profile", icon: "user" },
  { to: "/settings", label: "Settings", icon: "gear", primary: true },
];

export function Layout() {
  const { me } = useAuth();
  return (
    <div className="shell">
      <a className="skip" href="#main">Skip to content</a>
      <nav className="sidenav" aria-label="Main">
        <div className="brand"><Icon name="twin" /> TwinLift</div>
        {NAV.map((n) => (
          <NavLink key={n.to} to={n.to} end={n.to === "/"} className={({ isActive }) => (isActive ? "navlink active" : "navlink")}>
            <Icon name={n.icon} /> <span>{n.label}</span>
          </NavLink>
        ))}
        {me && <div className="sidenav-foot">@{me.profile.handle}</div>}
      </nav>
      <main id="main" className="main" tabIndex={-1}>
        <Outlet />
      </main>
      <nav className="tabbar" aria-label="Main">
        {NAV.filter((n) => n.primary).map((n) => (
          <NavLink key={n.to} to={n.to} end={n.to === "/"} className={({ isActive }) => (isActive ? "tablink active" : "tablink")}>
            <Icon name={n.icon} />
            <span>{n.label === "Form check" ? "Form" : n.label}</span>
          </NavLink>
        ))}
      </nav>
    </div>
  );
}
