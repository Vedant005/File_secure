import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import ReceiveDropPage from "../ReceiveDropPage";
import {
  deriveDropSubkeys,
  encryptDropMetadata,
  generateMasterKey,
} from "../../lib/crypto/dropCrypto";
import { bytesToBase64Url } from "../../lib/format";

vi.mock("../../lib/api", () => ({
  fetchDropMeta: vi.fn(),
  downloadDropCiphertext: vi.fn(),
}));

import { fetchDropMeta } from "../../lib/api";

describe("ReceiveDropPage XSS safety", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders malicious filename and note strictly as escaped text", async () => {
    const masterKey = generateMasterKey();
    const { metaKey } = await deriveDropSubkeys(masterKey);
    const maliciousName = '<img src=x onerror="window.__xss=1">evil.txt';
    const maliciousNote = '<script>window.__xss=2</script>Hello';
    const encryptedMeta = await encryptDropMetadata(metaKey, {
      name: maliciousName,
      mime: "text/plain",
      size: 123,
      isBundle: false,
      note: maliciousNote,
    });

    vi.mocked(fetchDropMeta).mockResolvedValue({
      token: "tok123",
      originalFilename: "encrypted.bin",
      encryptedMeta,
      encryptionMode: "url-fragment",
      isBundle: false,
      kdfSalt: null,
      kdfMemoryKiB: null,
      kdfIterations: null,
      chunkNoncePrefix: "AAAAAAAAAAAA",
      chunkSize: 1024 * 1024,
      sizeBytes: 123,
      sha256Hash: null,
      detectedMime: null,
      isClientEncrypted: true,
      maxDownloads: 1,
      downloadCount: 0,
      requiresPasscode: false,
      requiresAuthKey: false,
      expiresAt: new Date(Date.now() + 3600_000).toISOString(),
      status: "active",
      createdAt: new Date().toISOString(),
    });

    window.location.hash = `#${bytesToBase64Url(masterKey)}`;

    const { container } = render(
      <MemoryRouter initialEntries={["/s/tok123"]}>
        <Routes>
          <Route path="/s/:token" element={<ReceiveDropPage />} />
        </Routes>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText(maliciousName)).toBeInTheDocument();
    });
    expect(screen.getByText(maliciousNote)).toBeInTheDocument();
    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelector("script")).toBeNull();
    expect((window as unknown as { __xss?: number }).__xss).toBeUndefined();
  });
});
