export interface PublicDropMeta {
  token: string;
  originalFilename: string;
  encryptedMeta: string | null;
  encryptionMode: "url-fragment" | "password" | "age";
  isBundle: boolean;
  kdfSalt: string | null;
  kdfMemoryKiB: number | null;
  kdfIterations: number | null;
  chunkNoncePrefix: string | null;
  chunkSize: number | null;
  sizeBytes: number;
  sha256Hash: string | null;
  detectedMime: string | null;
  isClientEncrypted: boolean;
  maxDownloads: number | null;
  downloadCount: number;
  requiresPasscode: boolean;
  requiresAuthKey: boolean;
  expiresAt: string;
  status: string;
  createdAt: string;
}

export interface CreateDropResponse {
  token: string;
  deleteToken: string;
  sharePath: string;
  expiresAt: string;
  maxDownloads: number | null;
  sizeBytes: number;
  encryptionMode: "url-fragment" | "password" | "age";
  isBundle: boolean;
}

export interface DropJobInfo {
  id: number;
  job_type: string;
  status: string;
  error_message: string | null;
  started_at: string | null;
  completed_at: string | null;
}

export async function fetchHealth(): Promise<{ status: string; postgres: string; redis: string }> {
  const res = await fetch("/api/v1/health");
  return res.json();
}

export async function uploadEncryptedDrop(form: FormData): Promise<CreateDropResponse> {
  const res = await fetch("/api/v1/drops", { method: "POST", body: form });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Upload failed");
  return data as CreateDropResponse;
}

export async function fetchDropMeta(token: string): Promise<PublicDropMeta> {
  const res = await fetch(`/api/v1/drops/${encodeURIComponent(token)}`);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Drop is unavailable");
  return data as PublicDropMeta;
}

export async function fetchDropJobs(
  token: string
): Promise<{ token: string; dropStatus: string; jobs: DropJobInfo[] }> {
  const res = await fetch(`/api/v1/drops/${encodeURIComponent(token)}/jobs`);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Failed to load job status");
  return data;
}

export async function downloadDropCiphertext(
  token: string,
  options: { passcode?: string; authKey?: string }
): Promise<{ bytes: Uint8Array; sha256Hash: string | null; burned: boolean }> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (options.authKey) headers["X-Auth-Key"] = options.authKey;

  const res = await fetch(`/api/v1/drops/${encodeURIComponent(token)}/download`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      passcode: options.passcode || undefined,
      authKey: options.authKey || undefined,
    }),
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || "Download failed");
  }

  const buf = await res.arrayBuffer();
  return {
    bytes: new Uint8Array(buf),
    sha256Hash: res.headers.get("X-SHA256-Hash"),
    burned: res.headers.get("X-Drop-Burned") === "true",
  };
}

export async function deleteDrop(token: string, deleteToken: string): Promise<void> {
  const res = await fetch(`/api/v1/drops/${encodeURIComponent(token)}`, {
    method: "DELETE",
    headers: { "X-Delete-Token": deleteToken },
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || "Failed to delete drop");
  }
}
