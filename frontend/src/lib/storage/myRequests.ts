const STORAGE_KEY = "fs:my-requests:v1";
const MAX_ITEMS = 50;

export interface SavedRequest {
  token: string;
  adminToken: string;
  requestUrl: string;
  label: string;
  recipientPublicKey: string | null;
  identityPrivateKey: string | null;
  maxSubmissions: number | null;
  expiresAt: string;
  createdAt: string;
}

export function loadSavedRequests(): SavedRequest[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as SavedRequest[]) : [];
  } catch {
    return [];
  }
}

export function saveRequest(item: SavedRequest): SavedRequest[] {
  const next = [item, ...loadSavedRequests().filter((r) => r.token !== item.token)].slice(
    0,
    MAX_ITEMS
  );
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore quota errors
  }
  return next;
}

export function removeSavedRequest(token: string): SavedRequest[] {
  const next = loadSavedRequests().filter((r) => r.token !== token);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore quota errors
  }
  return next;
}
