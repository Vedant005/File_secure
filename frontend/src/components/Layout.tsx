import { useEffect, useState } from "react";
import { NavLink, Outlet, useLocation } from "react-router-dom";
import {
  Eraser,
  ExternalLink,
  FileSignature,
  FileText,
  History,
  Inbox,
  LayoutGrid,
  Lock,
  Menu,
  Moon,
  Radio,
  Share2,
  ShieldCheck,
  Sun,
  Terminal,
  X,
} from "lucide-react";
import { fetchHealth } from "../lib/api";
import { cn } from "../lib/utils";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";

interface NavGroup {
  label: string;
  items: Array<{
    to: string;
    label: string;
    icon: typeof Lock;
    end?: boolean;
  }>;
}

const NAV_GROUPS: NavGroup[] = [
  {
    label: "Workspace",
    items: [
      { to: "/", label: "Overview", icon: LayoutGrid, end: true },
      { to: "/encrypt", label: "Encrypt / Decrypt", icon: Lock },
      { to: "/share", label: "Share Drop", icon: Share2 },
      { to: "/request", label: "Request File", icon: Inbox },
      { to: "/p2p", label: "Direct P2P", icon: Radio },
    ],
  },
  {
    label: "Security Tools",
    items: [
      { to: "/tools", label: "Metadata Scrubber", icon: Eraser },
      { to: "/notes", label: "Secret Notes", icon: FileText },
      { to: "/verify", label: "Verify SHA-256", icon: ShieldCheck },
      { to: "/advanced", label: "Sign & Split", icon: FileSignature },
    ],
  },
  {
    label: "Manage",
    items: [
      { to: "/my-drops", label: "My Drops", icon: History },
      { to: "/developer", label: "Developer Console", icon: Terminal },
    ],
  },
];

const PAGE_TITLES: Record<string, string> = {
  "/": "Overview",
  "/encrypt": "Encrypt / Decrypt",
  "/share": "Zero-Knowledge Share Drop",
  "/request": "Request a File",
  "/p2p": "Direct P2P Transfer",
  "/tools": "Metadata Scrubber",
  "/notes": "Secret Notes",
  "/verify": "Verify SHA-256",
  "/advanced": "Sign & Split",
  "/my-drops": "My Drops",
  "/developer": "Developer Console",
};

export function Layout() {
  const [dark, setDark] = useState(() =>
    document.documentElement.classList.contains("dark")
  );
  const [mobileOpen, setMobileOpen] = useState(false);
  const [apiOnline, setApiOnline] = useState<"checking" | "ok" | "degraded">("checking");
  const location = useLocation();

  useEffect(() => {
    setMobileOpen(false);
  }, [location.pathname]);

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

  const currentTitle =
    PAGE_TITLES[location.pathname] ??
    (location.pathname.startsWith("/s/")
      ? "Decrypt Shared Drop"
      : location.pathname.startsWith("/r/")
        ? "Encrypted File Dropbox"
        : "File_secure");

  const sidebarContent = (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-2.5 px-3 py-4">
        <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-border bg-primary text-primary-fg shadow-sm">
          <Lock className="h-4 w-4" />
        </div>
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold tracking-tight text-fg">
            File_secure
          </p>
          <p className="truncate text-[10px] text-muted">Zero-Knowledge Suite</p>
        </div>
      </div>

      <div className="flex-1 space-y-5 overflow-y-auto px-2 py-2">
        {NAV_GROUPS.map((group) => (
          <div key={group.label} className="space-y-1">
            <p className="px-2.5 pb-1 text-[10px] font-semibold uppercase tracking-wider text-muted/80">
              {group.label}
            </p>
            {group.items.map((item) => {
              const Icon = item.icon;
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.end}
                  className={({ isActive }) =>
                    cn(
                      "flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] font-medium transition-colors",
                      isActive
                        ? "bg-surface-2 text-fg shadow-sm ring-1 ring-border"
                        : "text-muted hover:bg-surface-2/60 hover:text-fg"
                    )
                  }
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </NavLink>
              );
            })}
          </div>
        ))}
      </div>

      <div className="border-t border-border p-3">
        <div className="rounded-xl border border-border bg-bg p-3">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-medium text-fg">Privacy Mode</span>
            <Badge variant="success">Active</Badge>
          </div>
          <p className="mt-1.5 text-[11px] leading-relaxed text-muted">
            Keys after <span className="font-mono text-fg">#</span> never leave your browser.
          </p>
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen">
      {/* Desktop Sidebar Rail */}
      <aside className="sticky top-0 hidden h-screen w-60 shrink-0 border-r border-border bg-surface/80 backdrop-blur-md lg:block">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen ? (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-black/60 backdrop-blur-xs"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="relative z-10 flex h-full w-64 flex-col border-r border-border bg-surface shadow-xl">
            <button
              type="button"
              aria-label="Close navigation"
              onClick={() => setMobileOpen(false)}
              className="absolute right-3 top-3.5 rounded-md p-1 text-muted hover:bg-surface-2 hover:text-fg"
            >
              <X className="h-4 w-4" />
            </button>
            {sidebarContent}
          </aside>
        </div>
      ) : null}

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-3 border-b border-border bg-bg/80 px-4 backdrop-blur-md sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <Button
              variant="outline"
              size="icon"
              aria-label="Open navigation"
              className="lg:hidden"
              onClick={() => setMobileOpen(true)}
            >
              <Menu className="h-4 w-4" />
            </Button>
            <div className="flex min-w-0 items-center gap-2 text-sm">
              <span className="hidden text-muted sm:inline">File_secure</span>
              <span className="hidden text-muted/50 sm:inline">/</span>
              <span className="truncate font-semibold tracking-tight text-fg">
                {currentTitle}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <Badge
              variant={
                apiOnline === "ok"
                  ? "success"
                  : apiOnline === "checking"
                    ? "outline"
                    : "warning"
              }
              title={
                apiOnline === "ok"
                  ? "API, Postgres & Redis healthy"
                  : apiOnline === "checking"
                    ? "Checking API health..."
                    : "Local tools work offline; Share API unavailable"
              }
            >
              <span
                className={cn(
                  "h-1.5 w-1.5 rounded-full",
                  apiOnline === "ok"
                    ? "bg-emerald-500"
                    : apiOnline === "checking"
                      ? "bg-muted"
                      : "bg-amber-500"
                )}
              />
              {apiOnline === "ok"
                ? "API Ready"
                : apiOnline === "checking"
                  ? "Checking"
                  : "Offline Mode"}
            </Badge>

            <a
              href="/docs"
              target="_blank"
              rel="noreferrer"
              className="hidden sm:inline-flex"
            >
              <Button variant="outline" size="sm">
                API Docs
                <ExternalLink className="h-3.5 w-3.5" />
              </Button>
            </a>

            <Button
              variant="outline"
              size="icon"
              aria-label="Toggle theme"
              onClick={toggleTheme}
            >
              {dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </Button>
          </div>
        </header>

        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6 sm:py-8">
          <Outlet />
        </main>

        <footer className="border-t border-border/70 px-4 py-4 text-center text-[11px] text-muted sm:px-6">
          Client-side cryptography powered by <span className="font-mono text-fg">age</span> (ML-KEM-768 + X25519),{" "}
          <span className="font-mono text-fg">AES-256-GCM</span>, and{" "}
          <span className="font-mono text-fg">Argon2id</span>. Zero sign-up required.
        </footer>
      </div>
    </div>
  );
}
