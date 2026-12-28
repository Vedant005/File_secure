const STORAGE_KEY = "fs:my-drops:v1";
const MAX_ITEMS = 100;

export interface SavedDrop {
  token: string;
  deleteToken: string;
  shareUrl: string;
  label: string;
  encryptionMode: "url-fragment" | "password" | "age";
  isBundle: boolean;
  sizeBytes: number;
  expiresAt: string;
  maxDownloads: number | null;
  createdAt: string;
}

export function loadSavedDrops(): SavedDrop[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed as SavedDrop[];
  } catch {
    return [];
  }
}

export function saveDrop(drop: SavedDrop): SavedDrop[] {
  const existing = loadSavedDrops().filter((d) => d.token !== drop.token);
  const next = [drop, ...existing].slice(0, MAX_ITEMS);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore quota errors
  }
  return next;
}

export function removeSavedDrop(token: string): SavedDrop[] {
  const next = loadSavedDrops().filter((d) => d.token !== token);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore quota errors
  }
  return next;
}
