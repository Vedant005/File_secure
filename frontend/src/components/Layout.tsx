import { useEffect, useState } from "react";
import { NavLink, Outlet } from "react-router-dom";
import {
  Eraser,
  FileSignature,
  FileText,
  History,
  Inbox,
  Lock,
  Moon,
  Radio,
  Share2,
  ShieldCheck,
  Sun,
  Terminal,
  ExternalLink,
} from "lucide-react";
import { fetchHealth } from "../lib/api";

const NAV_ITEMS = [
  { to: "/", label: "Encrypt", icon: Lock, end: true },
  { to: "/share", label: "Share Drop", icon: Share2 },
  { to: "/request", label: "Request File", icon: Inbox },
  { to: "/p2p", label: "P2P", icon: Radio },
  { to: "/tools", label: "Metadata", icon: Eraser },
  { to: "/notes", label: "Notes", icon: FileText },
  { to: "/verify", label: "Verify Hash", icon: ShieldCheck },
  { to: "/advanced", label: "Sign & Split", icon: FileSignature },
  { to: "/my-drops", label: "My Drops", icon: History },
  { to: "/developer", label: "Developer", icon: Terminal },
];

export function Layout() {
  const [dark, setDark] = useState(() =>
    document.documentElement.classList.contains("dark")
  );
  const [apiOnline, setApiOnline] = useState<"checking" | "ok" | "degraded">("checking");

  useEffect(() => {
    let active = true;
    fetchHealth()
      .then((res) => {
        if (!active) return;
        setApiOnline(res.status === "ok" ? "ok" : "degraded");
      })
      .catch(() => {
        if (active) setApiOnline("degraded");
      });
    return () => {
      active = false;
    };
  }, []);

  const toggleTheme = () => {
    const next = !dark;
    setDark(next);
    document.documentElement.classList.toggle("dark", next);
    document.documentElement.classList.toggle("light", !next);
    try {
      localStorage.setItem("fs:theme:v1", next ? "dark" : "light");
    } catch {
      // Ignore storage errors
    }
  };

  return (
    <div className="mx-auto flex min-h-screen max-w-5xl flex-col px-4 py-6 sm:px-6">
      <header className="mb-6 flex flex-wrap items-center justify-between gap-4 border-b border-border pb-5">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-accent/15 text-accent">
              <Lock className="h-5 w-5" />
            </div>
            <h1 className="text-xl font-bold tracking-tight text-fg">File_secure</h1>
            <span className="badge-emerald">Zero-Signup · Zero-Knowledge</span>
          </div>
          <p className="mt-1.5 text-xs text-muted">
            Standard <span className="font-mono text-fg">.age</span> (Post-Quantum hybrid) &amp; HKDF chunked{" "}
            <span className="font-mono text-fg">AES-256-GCM</span> share drops.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <span
            title={
              apiOnline === "ok"
                ? "API, Postgres & Redis healthy"
                : apiOnline === "checking"
                  ? "Checking API health..."
                  : "Local encryption works offline; Share API degraded"
            }
            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium ${
              apiOnline === "ok"
                ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-500"
                : apiOnline === "checking"
                  ? "border-border bg-surface-2 text-muted"
                  : "border-amber-500/30 bg-amber-500/10 text-amber-500"
            }`}
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                apiOnline === "ok"
                  ? "bg-emerald-500"
                  : apiOnline === "checking"
                    ? "bg-muted"
                    : "bg-amber-500"
              }`}
            />
            {apiOnline === "ok" ? "API Ready" : apiOnline === "checking" ? "Checking" : "Offline / Degraded"}
          </span>

          <a
            href="/docs"
            target="_blank"
            rel="noreferrer"
            className="btn-secondary px-3 py-1.5 text-xs"
          >
            API Docs
            <ExternalLink className="h-3.5 w-3.5" />
          </a>

          <button
            type="button"
            aria-label="Toggle theme"
            onClick={toggleTheme}
            className="btn-secondary px-2.5 py-1.5"
          >
            {dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>
        </div>
      </header>

      <nav className="mb-6 flex flex-wrap gap-2">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) =>
                `inline-flex items-center gap-2 rounded-xl border px-3.5 py-2 text-sm font-medium transition ${
                  isActive
                    ? "border-accent bg-accent text-white shadow-sm"
                    : "border-border bg-surface text-muted hover:border-accent/50 hover:text-fg"
                }`
              }
            >
              <Icon className="h-4 w-4" />
              {item.label}
            </NavLink>
          );
        })}
      </nav>

      <main className="flex-1">
        <Outlet />
      </main>

      <footer className="mt-10 border-t border-border pt-4 text-center text-xs text-muted">
        Encryption runs inside your browser. Keys in URL <span className="font-mono text-fg">#fragments</span> never leave your device.
      </footer>
    </div>
  );
}
