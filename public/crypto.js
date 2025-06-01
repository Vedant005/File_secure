(() => {
  const FSEC_MAGIC = new Uint8Array([0x46, 0x53, 0x45, 0x43]); // "FSEC"
  const FSEC_VERSION = 1;
  const PBKDF2_ITERATIONS = 600000;
  const SALT_LEN = 16;
  const IV_LEN = 12;
  const HEADER_LEN = 34;

  const FLAGS = {
    PASSWORD_ONLY: 0x01,
    KEYFILE_ONLY: 0x02,
    PASSWORD_AND_KEYFILE: 0x03,
  };

  async function sha256Bytes(bytes) {
    const digest = await window.crypto.subtle.digest("SHA-256", bytes);
    return new Uint8Array(digest);
  }

  async function sha256Hex(bytes) {
    const hash = await sha256Bytes(bytes);
    return Array.from(hash)
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  }

  async function deriveAesKey(salt, password, keyfileBytes) {
    const enc = new TextEncoder();
    let ikm;
    if (password && keyfileBytes && keyfileBytes.byteLength > 0) {
      const pwBytes = enc.encode(password);
      const combined = new Uint8Array(pwBytes.length + keyfileBytes.byteLength);
      combined.set(pwBytes, 0);
      combined.set(new Uint8Array(keyfileBytes), pwBytes.length);
      ikm = await sha256Bytes(combined);
    } else if (keyfileBytes && keyfileBytes.byteLength > 0) {
      ikm = await sha256Bytes(keyfileBytes);
    } else if (password) {
      ikm = enc.encode(password);
    } else {
      throw new Error("Password or keyfile is required");
    }

    const baseKey = await window.crypto.subtle.importKey(
      "raw",
      ikm,
      { name: "PBKDF2" },
      false,
      ["deriveKey"]
    );

    return window.crypto.subtle.deriveKey(
      {
        name: "PBKDF2",
        salt,
        iterations: PBKDF2_ITERATIONS,
        hash: "SHA-256",
      },
      baseKey,
      { name: "AES-GCM", length: 256 },
      false,
      ["encrypt", "decrypt"]
    );
  }

  async function encryptBytes(plainBuffer, { password, keyfileBytes }) {
    const hasPw = Boolean(password);
    const hasKf = Boolean(keyfileBytes && keyfileBytes.byteLength > 0);
    if (!hasPw && !hasKf) throw new Error("Provide a password, a keyfile, or both.");

    const flags =
      hasPw && hasKf
        ? FLAGS.PASSWORD_AND_KEYFILE
        : hasKf
        ? FLAGS.KEYFILE_ONLY
        : FLAGS.PASSWORD_ONLY;

    const salt = window.crypto.getRandomValues(new Uint8Array(SALT_LEN));
    const iv = window.crypto.getRandomValues(new Uint8Array(IV_LEN));
    const key = await deriveAesKey(salt, password, keyfileBytes);

    const encrypted = await window.crypto.subtle.encrypt(
      { name: "AES-GCM", iv },
      key,
      plainBuffer
    );

    const out = new Uint8Array(HEADER_LEN + encrypted.byteLength);
    out.set(FSEC_MAGIC, 0);
    out[4] = FSEC_VERSION;
    out[5] = flags;
    out.set(salt, 6);
    out.set(iv, 6 + SALT_LEN);
    out.set(new Uint8Array(encrypted), HEADER_LEN);
    return out;
  }

  async function decryptBytes(fsecBuffer, { password, keyfileBytes }) {
    const data = new Uint8Array(fsecBuffer);
    if (data.byteLength < HEADER_LEN + 16) {
      throw new Error("Invalid .fsec file: file is too small.");
    }
    for (let i = 0; i < 4; i++) {
      if (data[i] !== FSEC_MAGIC[i]) {
        throw new Error("Invalid .fsec file: missing FSEC header.");
      }
    }
    if (data[4] !== FSEC_VERSION) {
      throw new Error(`Unsupported .fsec version: ${data[4]}`);
    }

    const salt = data.slice(6, 6 + SALT_LEN);
    const iv = data.slice(6 + SALT_LEN, HEADER_LEN);
    const ciphertext = data.slice(HEADER_LEN);

    const key = await deriveAesKey(salt, password, keyfileBytes);
    const decrypted = await window.crypto.subtle.decrypt(
      { name: "AES-GCM", iv },
      key,
      ciphertext
    );
    return new Uint8Array(decrypted);
  }

  function generatePassphrase(length = 22) {
    const charset = "abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789!@#$%^&*-_+=";
    const rand = window.crypto.getRandomValues(new Uint32Array(length));
    let out = "";
    for (let i = 0; i < length; i++) {
      out += charset[rand[i] % charset.length];
    }
    return out;
  }

  function estimateStrength(pw) {
    if (!pw) return { score: 0, label: "Empty", color: "#475569" };
    let pool = 0;
    if (/[a-z]/.test(pw)) pool += 26;
    if (/[A-Z]/.test(pw)) pool += 26;
    if (/[0-9]/.test(pw)) pool += 10;
    if (/[^a-zA-Z0-9]/.test(pw)) pool += 32;
    const entropy = Math.round(pw.length * Math.log2(Math.max(pool, 1)));
    if (entropy < 40) return { score: 25, label: `Weak (${entropy} bits)`, color: "#ef4444" };
    if (entropy < 65) return { score: 55, label: `Fair (${entropy} bits)`, color: "#f59e0b" };
    if (entropy < 90) return { score: 80, label: `Strong (${entropy} bits)`, color: "#10b981" };
    return { score: 100, label: `Very Strong (${entropy} bits)`, color: "#3b82f6" };
  }

  async function stripImageExif(file) {
    const supported = ["image/jpeg", "image/png", "image/webp"];
    if (!supported.includes(file.type)) {
      return await file.arrayBuffer();
    }
    const bitmap = await createImageBitmap(file);
    const canvas = document.createElement("canvas");
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const ctx = canvas.getContext("2d");
    ctx.drawImage(bitmap, 0, 0);
    bitmap.close();
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, file.type, 0.95));
    return await blob.arrayBuffer();
  }

  function bytesToBase64(bytes) {
    let bin = "";
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
    }
    return btoa(bin);
  }

  function base64ToBytes(b64) {
    const bin = atob(b64.trim());
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  function generateUrlKey() {
    const raw = window.crypto.getRandomValues(new Uint8Array(32));
    return bytesToBase64(raw).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }

  window.FsecCrypto = {
    encryptBytes,
    decryptBytes,
    sha256Hex,
    generatePassphrase,
    estimateStrength,
    stripImageExif,
    bytesToBase64,
    base64ToBytes,
    generateUrlKey,
  };
})();
