(() => {
  const C = window.FsecCrypto;

  // Tabs
  document.querySelectorAll(".tab-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".tab-btn").forEach((b) => b.classList.remove("active"));
      document.querySelectorAll(".tab-panel").forEach((p) => p.classList.remove("active"));
      btn.classList.add("active");
      document.getElementById(`tab-${btn.dataset.tab}`).classList.add("active");
    });
  });

  function formatBytes(bytes) {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }

  function triggerDownload(bytes, filename) {
    const blob = new Blob([bytes], { type: "application/octet-stream" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function setStatus(el, html, type = "") {
    el.className = `status-box ${type}`;
    el.innerHTML = html;
    el.classList.remove("hidden");
  }

  // --- TAB 1: LOCAL FILE ENCRYPTION / DECRYPTION ---
  const fileMode = document.getElementById("fileMode");
  const filePassword = document.getElementById("filePassword");
  const pwMeterFill = document.getElementById("pwMeterFill");
  const pwStrengthLabel = document.getElementById("pwStrengthLabel");
  const genPassBtn = document.getElementById("genPassBtn");
  const keyfileInput = document.getElementById("keyfileInput");
  const genKeyfileBtn = document.getElementById("genKeyfileBtn");
  const stripExifCheck = document.getElementById("stripExifCheck");
  const fileDropzone = document.getElementById("fileDropzone");
  const fileInput = document.getElementById("fileInput");
  const selectedFilesList = document.getElementById("selectedFilesList");
  const runFileCryptoBtn = document.getElementById("runFileCryptoBtn");
  const fileStatus = document.getElementById("fileStatus");

  let selectedFiles = [];

  function updateStrength() {
    const res = C.estimateStrength(filePassword.value);
    pwMeterFill.style.width = `${res.score}%`;
    pwMeterFill.style.background = res.color;
    pwStrengthLabel.textContent = `Strength: ${res.label}`;
  }

  filePassword.addEventListener("input", updateStrength);

  genPassBtn.addEventListener("click", () => {
    const pw = C.generatePassphrase(22);
    filePassword.type = "text";
    filePassword.value = pw;
    updateStrength();
    navigator.clipboard?.writeText(pw).catch(() => {});
  });

  genKeyfileBtn.addEventListener("click", () => {
    const keyBytes = window.crypto.getRandomValues(new Uint8Array(32));
    triggerDownload(keyBytes, `file_secure_${Date.now()}.key`);
    setStatus(fileStatus, "Generated and downloaded a 256-bit <code>.key</code> file. Keep it safe!", "success");
  });

  fileMode.addEventListener("change", () => {
    runFileCryptoBtn.textContent =
      fileMode.value === "encrypt" ? "Encrypt Locally" : "Decrypt Locally";
  });

  function renderSelectedFiles() {
    selectedFilesList.innerHTML = "";
    selectedFiles.forEach((f) => {
      const li = document.createElement("li");
      li.innerHTML = `<span>${f.name}</span><span class="mono">${formatBytes(f.size)}</span>`;
      selectedFilesList.appendChild(li);
    });
    runFileCryptoBtn.disabled = selectedFiles.length === 0;
  }

  function wireDropzone(zone, input, onFiles) {
    zone.addEventListener("click", () => input.click());
    zone.addEventListener("dragover", (e) => {
      e.preventDefault();
      zone.classList.add("dragover");
    });
    zone.addEventListener("dragleave", () => zone.classList.remove("dragover"));
    zone.addEventListener("drop", (e) => {
      e.preventDefault();
      zone.classList.remove("dragover");
      if (e.dataTransfer.files.length) onFiles(Array.from(e.dataTransfer.files));
    });
    input.addEventListener("change", () => {
      if (input.files.length) onFiles(Array.from(input.files));
    });
  }

  wireDropzone(fileDropzone, fileInput, (files) => {
    selectedFiles = files;
    renderSelectedFiles();
  });

  runFileCryptoBtn.addEventListener("click", async () => {
    const password = filePassword.value;
    const kf = keyfileInput.files[0];
    const keyfileBytes = kf ? await kf.arrayBuffer() : null;

    if (!password && !keyfileBytes) {
      setStatus(fileStatus, "Please enter a password or select a keyfile.", "error");
      return;
    }

    runFileCryptoBtn.disabled = true;
    try {
      const mode = fileMode.value;
      const results = [];
      for (const f of selectedFiles) {
        if (mode === "encrypt") {
          const buf = stripExifCheck.checked
            ? await C.stripImageExif(f)
            : await f.arrayBuffer();
          const encrypted = await C.encryptBytes(buf, { password, keyfileBytes });
          triggerDownload(encrypted, `${f.name}.fsec`);
          results.push(`${f.name}.fsec (${formatBytes(encrypted.byteLength)})`);
        } else {
          const buf = await f.arrayBuffer();
          const decrypted = await C.decryptBytes(buf, { password, keyfileBytes });
          const outName = f.name.replace(/\.fsec$/i, "") || `decrypted_${f.name}`;
          triggerDownload(decrypted, outName);
          results.push(`${outName} (${formatBytes(decrypted.byteLength)})`);
        }
      }
      setStatus(
        fileStatus,
        `Done locally (0 bytes uploaded):<br/>• ${results.join("<br/>• ")}`,
        "success"
      );
    } catch (err) {
      setStatus(fileStatus, err.message || "Operation failed. Check password/keyfile.", "error");
    } finally {
      runFileCryptoBtn.disabled = false;
    }
  });

  // --- TAB 2: ZERO-KNOWLEDGE EPHEMERAL SHARE DROP ---
  const shareDropzone = document.getElementById("shareDropzone");
  const shareFileInput = document.getElementById("shareFileInput");
  const createShareBtn = document.getElementById("createShareBtn");
  const shareStatus = document.getElementById("shareStatus");
  let shareFile = null;

  wireDropzone(shareDropzone, shareFileInput, (files) => {
    shareFile = files[0];
    shareDropzone.querySelector("strong").textContent = `Selected: ${shareFile.name} (${formatBytes(shareFile.size)})`;
    createShareBtn.disabled = false;
  });

  createShareBtn.addEventListener("click", async () => {
    if (!shareFile) return;
    createShareBtn.disabled = true;
    setStatus(shareStatus, "Encrypting in browser and uploading ciphertext...");

    try {
      const urlKey = C.generateUrlKey();
      const rawBuf = await shareFile.arrayBuffer();
      const encrypted = await C.encryptBytes(rawBuf, { password: urlKey });

      const form = new FormData();
      form.append("file", new Blob([encrypted], { type: "application/octet-stream" }), `${shareFile.name}.fsec`);
      form.append("originalFilename", shareFile.name);
      form.append("ttlMinutes", document.getElementById("shareTtl").value);
      const maxDl = document.getElementById("shareMaxDownloads").value;
      if (maxDl) form.append("maxDownloads", maxDl);
      const passcode = document.getElementById("sharePasscode").value;
      if (passcode) form.append("passcode", passcode);
      form.append("isClientEncrypted", "true");

      const res = await fetch("/api/v1/drops", { method: "POST", body: form });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Upload failed");

      const fullUrl = `${window.location.origin}${data.sharePath}#${urlKey}`;
      setStatus(
        shareStatus,
        `<strong>Zero-Knowledge Share Link Ready:</strong><br/>
        <div class="input-group" style="margin-top:8px;">
          <input type="text" readonly class="mono" value="${fullUrl}" id="shareUrlOut" />
          <button type="button" class="btn btn-secondary" onclick="navigator.clipboard.writeText('${fullUrl}')">Copy</button>
          <button type="button" class="btn btn-danger" id="revokeShareBtn">Delete</button>
        </div>
        <small style="color:var(--muted); display:block; margin-top:8px;">Expires: ${new Date(data.expiresAt).toLocaleString()}</small>`,
        "success"
      );

      document.getElementById("revokeShareBtn").addEventListener("click", async () => {
        const delRes = await fetch(`/api/v1/drops/${data.token}`, {
          method: "DELETE",
          headers: { "X-Delete-Token": data.deleteToken },
        });
        if (delRes.ok) {
          setStatus(shareStatus, "Drop permanently deleted from server.", "success");
        }
      });
    } catch (err) {
      setStatus(shareStatus, err.message, "error");
    } finally {
      createShareBtn.disabled = false;
    }
  });

  // --- TAB 3: SECRET TEXT / NOTES ---
  const notePassword = document.getElementById("notePassword");
  const noteInput = document.getElementById("noteInput");
  const noteStatus = document.getElementById("noteStatus");

  document.getElementById("encryptNoteBtn").addEventListener("click", async () => {
    try {
      const pw = notePassword.value;
      if (!pw) throw new Error("Enter a password first.");
      const bytes = new TextEncoder().encode(noteInput.value);
      const enc = await C.encryptBytes(bytes, { password: pw });
      noteInput.value = `FSEC1:${C.bytesToBase64(enc)}`;
      setStatus(noteStatus, "Text encrypted locally. Copy and share safely.", "success");
    } catch (err) {
      setStatus(noteStatus, err.message, "error");
    }
  });

  document.getElementById("decryptNoteBtn").addEventListener("click", async () => {
    try {
      const pw = notePassword.value;
      if (!pw) throw new Error("Enter a password first.");
      const raw = noteInput.value.trim();
      if (!raw.startsWith("FSEC1:")) throw new Error("Expected FSEC1:... armored text.");
      const bytes = C.base64ToBytes(raw.slice(6));
      const dec = await C.decryptBytes(bytes, { password: pw });
      noteInput.value = new TextDecoder().decode(dec);
      setStatus(noteStatus, "Text decrypted locally.", "success");
    } catch (err) {
      setStatus(noteStatus, err.message || "Decryption failed.", "error");
    }
  });

  // --- TAB 4: SHA-256 INTEGRITY VERIFIER ---
  const verifyDropzone = document.getElementById("verifyDropzone");
  const verifyFileInput = document.getElementById("verifyFileInput");
  const expectedHashInput = document.getElementById("expectedHashInput");
  const verifyStatus = document.getElementById("verifyStatus");
  let lastComputedHash = "";

  function renderHashComparison() {
    if (!lastComputedHash) return;
    const expected = expectedHashInput.value.trim().toLowerCase();
    let matchHtml = "";
    if (expected) {
      const matched = expected === lastComputedHash;
      matchHtml = matched
        ? `<br/><strong style="color:var(--success);">MATCHES expected checksum!</strong>`
        : `<br/><strong style="color:var(--danger);">MISMATCH against expected checksum!</strong>`;
    }
    setStatus(
      verifyStatus,
      `SHA-256: <span class="mono">${lastComputedHash}</span>${matchHtml}`,
      expected && expected !== lastComputedHash ? "error" : "success"
    );
  }

  wireDropzone(verifyDropzone, verifyFileInput, async (files) => {
    const f = files[0];
    const buf = await f.arrayBuffer();
    lastComputedHash = await C.sha256Hex(buf);
    renderHashComparison();
  });

  expectedHashInput.addEventListener("input", renderHashComparison);
})();
