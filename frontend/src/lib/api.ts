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

// --- Phase 2: Reverse Share ("Request a File") ---

export interface FileRequestMeta {
  token: string;
  label: string;
  recipientPublicKey: string | null;
  maxSubmissions: number | null;
  submissionCount: number;
  expiresAt: string;
  status: string;
}

export interface CreateFileRequestResponse extends Omit<FileRequestMeta, "submissionCount"> {
  adminToken: string;
  requestPath: string;
}

export interface RequestSubmission {
  token: string;
  original_filename: string;
  encrypted_meta: string | null;
  encryption_mode: string;
  is_bundle: boolean;
  size_bytes: number;
  sha256_hash: string | null;
  status: string;
  download_count: number;
  created_at: string;
  expires_at: string;
}

export async function createFileRequest(payload: {
  label: string;
  recipientPublicKey?: string;
  maxSubmissions: number;
  ttlMinutes: number;
}): Promise<CreateFileRequestResponse> {
  const res = await fetch("/api/v1/requests", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Failed to create file request");
  return data;
}

export async function fetchFileRequest(token: string): Promise<FileRequestMeta> {
  const res = await fetch(`/api/v1/requests/${encodeURIComponent(token)}`);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "File request unavailable");
  return data;
}

export async function submitToFileRequest(
  token: string,
  form: FormData
): Promise<{ submitted: boolean; dropToken: string; sizeBytes: number; expiresAt: string }> {
  const res = await fetch(`/api/v1/requests/${encodeURIComponent(token)}/upload`, {
    method: "POST",
    body: form,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Submission failed");
  return data;
}

export async function fetchRequestSubmissions(
  token: string,
  adminToken: string
): Promise<{ submissions: RequestSubmission[]; status: string; submissionCount: number }> {
  const res = await fetch(`/api/v1/requests/${encodeURIComponent(token)}/submissions`, {
    headers: { "X-Request-Admin-Token": adminToken },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Failed to load submissions");
  return data;
}

export async function closeFileRequest(token: string, adminToken: string): Promise<void> {
  const res = await fetch(`/api/v1/requests/${encodeURIComponent(token)}`, {
    method: "DELETE",
    headers: { "X-Request-Admin-Token": adminToken },
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || "Failed to close request");
  }
}

// --- Phase 2: Developer Console (ADMIN_TOKEN protected) ---

export interface ApiKeyRow {
  id: string;
  name: string;
  key_prefix: string;
  scopes: string[];
  last_used_at: string | null;
  revoked_at: string | null;
  created_at: string;
}

export interface WebhookRow {
  id: string;
  url: string;
  events: string[];
  is_active: boolean;
  created_at: string;
  _count?: { deliveries: number };
}

export interface WebhookDeliveryRow {
  id: number;
  event: string;
  status: string;
  status_code: number | null;
  attempt: number;
  error_message: string | null;
  created_at: string;
  delivered_at: string | null;
}

export interface AdminOverview {
  counts: {
    activeApiKeys: number;
    activeWebhooks: number;
    activeRequests: number;
    dropsByStatus: Record<string, number>;
    jobsByStatus: Record<string, number>;
  };
  recentJobs: Array<{
    id: number;
    job_type: string;
    status: string;
    error_message: string | null;
    started_at: string | null;
    completed_at: string | null;
    drop: { token: string; status: string; size_bytes: number };
  }>;
}

function adminHeaders(token: string): Record<string, string> {
  return {
    Authorization: `Bearer ${token}`,
    "Content-Type": "application/json",
  };
}

export async function adminFetchOverview(adminToken: string): Promise<AdminOverview> {
  const res = await fetch("/api/v1/admin/overview", { headers: adminHeaders(adminToken) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Unauthorized");
  return data;
}

export async function adminListApiKeys(adminToken: string): Promise<ApiKeyRow[]> {
  const res = await fetch("/api/v1/api-keys", { headers: adminHeaders(adminToken) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Failed to load API keys");
  return data.apiKeys;
}

export async function adminCreateApiKey(
  adminToken: string,
  payload: { name: string; scopes: string[] }
): Promise<ApiKeyRow & { apiKey: string }> {
  const res = await fetch("/api/v1/api-keys", {
    method: "POST",
    headers: adminHeaders(adminToken),
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Failed to create API key");
  return data;
}

export async function adminRevokeApiKey(adminToken: string, id: string): Promise<void> {
  const res = await fetch(`/api/v1/api-keys/${encodeURIComponent(id)}`, {
    method: "DELETE",
    headers: adminHeaders(adminToken),
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.error || "Failed to revoke API key");
  }
}

export async function adminListWebhooks(adminToken: string): Promise<WebhookRow[]> {
  const res = await fetch("/api/v1/webhooks", { headers: adminHeaders(adminToken) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Failed to load webhooks");
  return data.webhooks;
}

export async function adminCreateWebhook(
  adminToken: string,
  payload: { url: string; events: string[] }
): Promise<{ id: string; url: string; events: string[]; secret: string }> {
  const res = await fetch("/api/v1/webhooks", {
    method: "POST",
    headers: adminHeaders(adminToken),
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Failed to create webhook");
  return data;
}

export async function adminDeleteWebhook(adminToken: string, id: string): Promise<void> {
  const res = await fetch(`/api/v1/webhooks/${encodeURIComponent(id)}`, {
    method: "DELETE",
    headers: adminHeaders(adminToken),
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.error || "Failed to delete webhook");
  }
}

export async function adminTestWebhook(
  adminToken: string,
  id: string
): Promise<{ ok: boolean; error?: string }> {
  const res = await fetch(`/api/v1/webhooks/${encodeURIComponent(id)}/test`, {
    method: "POST",
    headers: adminHeaders(adminToken),
  });
  return res.json().catch(() => ({ ok: false, error: "Request failed" }));
}

export async function adminListWebhookDeliveries(
  adminToken: string,
  id: string
): Promise<WebhookDeliveryRow[]> {
  const res = await fetch(`/api/v1/webhooks/${encodeURIComponent(id)}/deliveries`, {
    headers: adminHeaders(adminToken),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Failed to load deliveries");
  return data.deliveries;
}

// --- Phase 3: Direct WebRTC P2P config ---

export interface P2PConfigResponse {
  signalingPath: string;
  iceServers: RTCIceServer[];
  turnEnabled: boolean;
}

export async function fetchP2PConfig(): Promise<P2PConfigResponse> {
  const res = await fetch("/api/v1/p2p/config");
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Failed to load P2P config");
  return data;
}
