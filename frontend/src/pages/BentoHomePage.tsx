import { Link } from "react-router-dom";
import {
  ArrowUpRight,
  Eraser,
  FileSignature,
  FileText,
  History,
  Inbox,
  Lock,
  Radio,
  Share2,
  Shield,
  ShieldCheck,
  Terminal,
} from "lucide-react";
import { loadSavedDrops } from "../lib/storage/myDrops";
import { loadSavedRequests } from "../lib/storage/myRequests";
import { Badge } from "../components/ui/badge";
import { Button } from "../components/ui/button";

export default function BentoHomePage() {
  const dropCount = loadSavedDrops().length;
  const requestCount = loadSavedRequests().length;

  return (
    <div className="space-y-4">
      {/* Main Bento Grid */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-6 lg:grid-cols-12">
        {/* HERO TILE (8 cols x 2 rows) */}
        <div className="bento-tile flex flex-col justify-between p-6 sm:p-8 md:col-span-6 lg:col-span-8 lg:row-span-2">
          <div className="pointer-events-none absolute -right-16 -top-16 h-64 w-64 rounded-full bg-emerald-500/10 blur-3xl" />
          <div className="pointer-events-none absolute -bottom-20 -left-10 h-56 w-56 rounded-full bg-sky-500/10 blur-3xl" />

          <div className="relative space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="success">
                <Shield className="h-3 w-3" />
                Zero-Signup · Zero-Knowledge
              </Badge>
              <Badge variant="outline" className="font-mono">
                ML-KEM-768 + X25519
              </Badge>
            </div>

            <h1 className="max-w-xl text-3xl font-bold tracking-tight text-fg sm:text-4xl">
              Encrypt, scrub, sign, and share files — privately.
            </h1>

            <p className="max-w-lg text-sm leading-relaxed text-muted">
              Lock files locally with standard <span className="font-mono text-fg">.age</span>, share burn-after-reading links whose decryption key never hits the server, or stream directly browser-to-browser via WebRTC.
            </p>

            <div className="flex flex-wrap gap-2.5 pt-2">
              <Link to="/encrypt">
                <Button size="lg">
                  <Lock className="h-4 w-4" />
                  Encrypt Files Locally
                </Button>
              </Link>
              <Link to="/share">
                <Button variant="secondary" size="lg">
                  <Share2 className="h-4 w-4" />
                  Create Share Drop
                </Button>
              </Link>
            </div>
          </div>

          <div className="relative mt-8 grid grid-cols-3 gap-3 border-t border-border/80 pt-5">
            <div>
              <p className="font-mono text-lg font-semibold text-fg">0 B</p>
              <p className="text-[11px] text-muted">Uploaded in local mode</p>
            </div>
            <div>
              <p className="font-mono text-lg font-semibold text-fg">256-bit</p>
              <p className="text-[11px] text-muted">Chunked AES-GCM</p>
            </div>
            <div>
              <p className="font-mono text-lg font-semibold text-fg">CLI</p>
              <p className="text-[11px] text-muted">Standard .age compat</p>
            </div>
          </div>
        </div>

        {/* SHARE DROP TILE (4 cols) */}
        <Link
          to="/share"
          className="bento-tile group flex flex-col justify-between md:col-span-3 lg:col-span-4"
        >
          <div className="flex items-start justify-between">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-border bg-surface-2 text-emerald-500">
              <Share2 className="h-5 w-5" />
            </div>
            <ArrowUpRight className="h-4 w-4 text-muted transition group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-fg" />
          </div>
          <div className="mt-4 space-y-2">
            <h2 className="text-sm font-semibold text-fg">Ephemeral Share Drop</h2>
            <p className="text-xs text-muted">
              Hidden filenames, 1 MB encrypted chunks, burn-after-reading &amp; QR links.
            </p>
            <div className="rounded-lg border border-border bg-bg px-2.5 py-1.5 font-mono text-[11px] text-muted">
              /s/x9K2m<span className="text-emerald-500">#secret-stays-local</span>
            </div>
          </div>
        </Link>

        {/* P2P TRANSFER TILE (4 cols) */}
        <Link
          to="/p2p"
          className="bento-tile group flex flex-col justify-between md:col-span-3 lg:col-span-4"
        >
          <div className="flex items-start justify-between">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-border bg-surface-2 text-sky-500">
              <Radio className="h-5 w-5" />
            </div>
            <Badge variant="info">WebRTC DTLS</Badge>
          </div>
          <div className="mt-4 space-y-2">
            <h2 className="text-sm font-semibold text-fg">Direct P2P Transfer</h2>
            <p className="text-xs text-muted">
              Stream unlimited files straight device-to-device with zero cloud storage.
            </p>
            <div className="flex items-center justify-between rounded-lg border border-border bg-bg px-2.5 py-1.5 font-mono text-[11px]">
              <span className="tracking-widest text-fg">K7M 9PQ</span>
              <span className="text-muted">6-char code</span>
            </div>
          </div>
        </Link>

        {/* REQUEST FILE / REVERSE SHARE (5 cols) */}
        <Link
          to="/request"
          className="bento-tile group flex flex-col justify-between md:col-span-4 lg:col-span-5"
        >
          <div className="flex items-start justify-between">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-border bg-surface-2 text-violet-500">
              <Inbox className="h-5 w-5" />
            </div>
            <Badge variant="outline">
              {requestCount} active
            </Badge>
          </div>
          <div className="mt-4 space-y-1.5">
            <h2 className="text-sm font-semibold text-fg">Request a File (Dropbox)</h2>
            <p className="text-xs text-muted">
              Share a link so anyone can send you files encrypted directly to your Post-Quantum{" "}
              <span className="font-mono text-fg">age1pq1...</span> public key.
            </p>
          </div>
        </Link>

        {/* METADATA SCRUBBER (4 cols) */}
        <Link
          to="/tools"
          className="bento-tile group flex flex-col justify-between md:col-span-2 lg:col-span-4"
        >
          <div className="flex items-start justify-between">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-border bg-surface-2 text-amber-500">
              <Eraser className="h-5 w-5" />
            </div>
            <ArrowUpRight className="h-4 w-4 text-muted transition group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-fg" />
          </div>
          <div className="mt-4 space-y-2">
            <h2 className="text-sm font-semibold text-fg">Metadata Scrubber</h2>
            <p className="text-xs text-muted">
              Strip GPS, EXIF, author &amp; company metadata from images, PDF, and Office docs.
            </p>
            <div className="flex items-center gap-2 font-mono text-[10px]">
              <span className="rounded border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 text-amber-500">
                EXIF • Author
              </span>
              <span className="text-muted">→</span>
              <span className="rounded border border-emerald-500/30 bg-emerald-500/10 px-1.5 py-0.5 text-emerald-500">
                0 fields
              </span>
            </div>
          </div>
        </Link>

        {/* MY DROPS STATS TILE (3 cols) */}
        <Link
          to="/my-drops"
          className="bento-tile group flex flex-col justify-between md:col-span-6 lg:col-span-3"
        >
          <div className="flex items-start justify-between">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-border bg-surface-2 text-fg">
              <History className="h-5 w-5" />
            </div>
            <ArrowUpRight className="h-4 w-4 text-muted transition group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-fg" />
          </div>
          <div className="mt-4">
            <p className="font-mono text-2xl font-bold text-fg">{dropCount}</p>
            <h2 className="text-sm font-semibold text-fg">My Drops</h2>
            <p className="text-xs text-muted">Local history, job status &amp; revoke</p>
          </div>
        </Link>

        {/* BOTTOM 4-COLUMN COMPACT BENTO ROW */}
        <Link
          to="/notes"
          className="bento-tile group flex flex-col justify-between md:col-span-3 lg:col-span-3"
        >
          <FileText className="h-5 w-5 text-muted transition group-hover:text-fg" />
          <div className="mt-4 space-y-1">
            <h2 className="text-sm font-semibold text-fg">Secret Notes</h2>
            <p className="text-xs text-muted">Armored .age text or one-time burn links.</p>
          </div>
        </Link>

        <Link
          to="/verify"
          className="bento-tile group flex flex-col justify-between md:col-span-3 lg:col-span-3"
        >
          <ShieldCheck className="h-5 w-5 text-muted transition group-hover:text-emerald-500" />
          <div className="mt-4 space-y-1">
            <h2 className="text-sm font-semibold text-fg">Verify SHA-256</h2>
            <p className="text-xs text-muted">Instant offline checksum comparison.</p>
          </div>
        </Link>

        <Link
          to="/advanced"
          className="bento-tile group flex flex-col justify-between md:col-span-3 lg:col-span-3"
        >
          <FileSignature className="h-5 w-5 text-muted transition group-hover:text-violet-500" />
          <div className="mt-4 space-y-1">
            <h2 className="text-sm font-semibold text-fg">Sign &amp; Split</h2>
            <p className="text-xs text-muted">Ed25519 + ML-DSA-65 &amp; Shamir K-of-N.</p>
          </div>
        </Link>

        <Link
          to="/developer"
          className="bento-tile group flex flex-col justify-between md:col-span-3 lg:col-span-3"
        >
          <Terminal className="h-5 w-5 text-muted transition group-hover:text-sky-500" />
          <div className="mt-4 space-y-1">
            <h2 className="text-sm font-semibold text-fg">Developer Console</h2>
            <p className="text-xs text-muted">API keys, HMAC webhooks &amp; worker jobs.</p>
          </div>
        </Link>
      </div>
    </div>
  );
}
