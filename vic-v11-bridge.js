/* VIC v11 App Bridge: Offline CSS Safeguard, iCloud Drive JSON Sync & iPhone Duo Camera Compression */
(function () {
  // A. Register Service Worker when served over http(s) or localhost
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1' || location.hostname.endsWith('.local'))) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }

  // B. Inject critical offline utility CSS rules so UI never breaks on iPhone Duo without internet
  const offlineStyle = document.createElement('style');
  offlineStyle.id = 'vic-v11-offline-css';
  offlineStyle.textContent = `
    .fixed { position: fixed; }
    .absolute { position: absolute; }
    .relative { position: relative; }
    .inset-0 { top: 0; right: 0; bottom: 0; left: 0; }
    .hidden { display: none !important; }
    .flex { display: flex; }
    .flex-col { flex-direction: column; }
    .flex-wrap { flex-wrap: wrap; }
    .items-center { align-items: center; }
    .justify-between { justify-content: space-between; }
    .gap-1\.5 { gap: 0.375rem; }
    .gap-2 { gap: 0.5rem; }
    .z-20 { z-index: 20; }
    .z-30 { z-index: 30; }
    .z-40 { z-index: 40; }
    .z-50 { z-index: 50; }
    .pointer-events-none { pointer-events: none; }
    .pointer-events-auto { pointer-events: auto; }
    .rounded-xl { border-radius: 0.75rem; }
    .rounded-2xl { border-radius: 1rem; }
    .text-white { color: #ffffff; }
    .text-xs { font-size: 0.75rem; line-height: 1rem; }
    .font-semibold { font-weight: 600; }
    .font-bold { font-weight: 700; }
    /* iPhone Duo & Mobile Portrait Ergonomics */
    @media (max-width: 640px) {
      #inspector-panel {
        left: 0.5rem !important;
        right: 0.5rem !important;
        width: auto !important;
        max-height: 56vh !important;
        border-radius: 1.25rem !important;
      }
      header .pointer-events-auto {
        padding: 0.35rem !important;
      }
      button, input, select {
        min-height: 36px;
      }
    }
    /* iCloud Sync Floating Pill */
    #vic-icloud-bar {
      position: fixed;
      bottom: max(0.65rem, env(safe-area-inset-bottom));
      left: 0.75rem;
      z-index: 25;
      display: flex;
      align-items: center;
      gap: 6px;
      background: rgba(15, 23, 42, 0.92);
      backdrop-filter: blur(10px);
      border: 1px solid rgba(56, 189, 248, 0.45);
      border-radius: 9999px;
      padding: 5px 10px;
      box-shadow: 0 10px 30px rgba(0,0,0,0.5);
      font-size: 11px;
      color: #e2e8f0;
    }
    #vic-icloud-bar button {
      background: #0284c7;
      color: #fff;
      border: none;
      border-radius: 9999px;
      padding: 4px 10px;
      font-size: 11px;
      font-weight: 700;
      cursor: pointer;
      min-height: 26px;
    }
    #vic-icloud-bar button.sec {
      background: #1e293b;
      border: 1px solid #475569;
    }
    #vic-icloud-status {
      color: #7dd3fc;
      font-weight: 600;
      padding: 0 4px;
      max-width: 150px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    @media (max-width: 640px) {
      #vic-icloud-status { display: none; }
    }
  `;
  document.head.appendChild(offlineStyle);

  // C. Master JSON Export / Import for iCloud Drive Sync (Mac M6 <-> iPhone Duo)
  function collectAllLocalState() {
    const dump = {
      app: "VIC_v11",
      exportedAt: new Date().toISOString(),
      device: navigator.platform || "Apple",
      localStorage: {}
    };
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      dump.localStorage[k] = localStorage.getItem(k);
    }
    return dump;
  }

  async function saveMasterToiCloud() {
    const payload = JSON.stringify(collectAllLocalState(), null, 2);
    const filename = "vic_master_data.json";
    if (window.showSaveFilePicker) {
      try {
        const handle = await window.showSaveFilePicker({
          suggestedName: filename,
          types: [{ description: "VIC Master JSON", accept: { "application/json": [".json"] } }]
        });
        const writable = await handle.createWritable();
        await writable.write(payload);
        await writable.close();
        setStatus("Saved to iCloud");
        return;
      } catch (e) {
        if (e && e.name === "AbortError") return;
      }
    }
    const blob = new Blob([payload], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    setStatus("Exported JSON");
  }

  function loadMasterFromiCloud(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = function () {
      try {
        const parsed = JSON.parse(String(reader.result || "{}"));
        const map = parsed.localStorage || parsed;
        let count = 0;
        Object.keys(map).forEach((k) => {
          if (typeof map[k] === "string") {
            localStorage.setItem(k, map[k]);
            count++;
          }
        });
        setStatus("Synced (" + count + " keys)");
        setTimeout(() => location.reload(), 450);
      } catch (err) {
        alert("Could not read vic_master_data.json: " + err.message);
      }
    };
    reader.readAsText(file);
  }

  function setStatus(msg) {
    const el = document.getElementById("vic-icloud-status");
    if (el) el.textContent = msg;
  }

  function mountSyncBar() {
    if (document.getElementById("vic-icloud-bar")) return;
    const bar = document.createElement("div");
    bar.id = "vic-icloud-bar";
    bar.innerHTML = `
      <span style="font-weight:800;color:#fbbf24;">iCloud Sync</span>
      <button type="button" id="vic-sync-save" title="Save vic_master_data.json to iCloud Drive">Save</button>
      <button type="button" id="vic-sync-load" class="sec" title="Load vic_master_data.json from iCloud Drive">Load</button>
      <input type="file" id="vic-sync-file" accept=".json,application/json" style="display:none"/>
      <span id="vic-icloud-status">Ready</span>
    `;
    document.body.appendChild(bar);
    document.getElementById("vic-sync-save").addEventListener("click", saveMasterToiCloud);
    const fileInput = document.getElementById("vic-sync-file");
    document.getElementById("vic-sync-load").addEventListener("click", () => fileInput.click());
    fileInput.addEventListener("change", (e) => {
      if (e.target.files && e.target.files[0]) loadMasterFromiCloud(e.target.files[0]);
    });
  }

  // D. Enable rear-camera capture on iPhone Duo for missing part photos
  function enhanceCameraInput() {
    const photoInput = document.getElementById("photo-input");
    if (photoInput && /iPhone|iPad|iPod/i.test(navigator.userAgent)) {
      photoInput.setAttribute("capture", "environment");
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => { mountSyncBar(); enhanceCameraInput(); });
  } else {
    mountSyncBar();
    enhanceCameraInput();
  }
})();
