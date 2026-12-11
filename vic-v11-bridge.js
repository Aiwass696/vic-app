/* VIC v11 App Bridge: Offline CSS Safeguard, Full IndexedDB + localStorage iCloud Sync & iPhone Duo Camera Compression */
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
    .gap-1\\.5 { gap: 0.375rem; }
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
      max-width: 170px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    @media (max-width: 640px) {
      #vic-icloud-status { display: none; }
    }
  `;
  document.head.appendChild(offlineStyle);

  // C. IndexedDB + localStorage Serialization Helpers (includes photos, edits & custom slots)
  function reqToPromise(req) {
    return new Promise((resolve, reject) => {
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  function txDone(tx) {
    return new Promise((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  }

  function blobToDataUrl(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob);
    });
  }

  async function encodeValue(val) {
    if (val instanceof Blob) {
      return { __vicType: "Blob", mime: val.type || "application/octet-stream", dataUrl: await blobToDataUrl(val) };
    }
    if (val instanceof ArrayBuffer) {
      return { __vicType: "ArrayBuffer", bytes: Array.from(new Uint8Array(val)) };
    }
    if (ArrayBuffer.isView(val)) {
      return { __vicType: "Uint8Array", bytes: Array.from(new Uint8Array(val.buffer, val.byteOffset, val.byteLength)) };
    }
    if (Array.isArray(val)) {
      return Promise.all(val.map(encodeValue));
    }
    if (val && typeof val === "object" && Object.getPrototypeOf(val) === Object.prototype) {
      const out = {};
      for (const k of Object.keys(val)) {
        out[k] = await encodeValue(val[k]);
      }
      return out;
    }
    return val;
  }

  async function decodeValue(val) {
    if (!val || typeof val !== "object") return val;
    if (val.__vicType === "Blob" && typeof val.dataUrl === "string") {
      const res = await fetch(val.dataUrl);
      return await res.blob();
    }
    if (val.__vicType === "ArrayBuffer" && Array.isArray(val.bytes)) {
      return new Uint8Array(val.bytes).buffer;
    }
    if (val.__vicType === "Uint8Array" && Array.isArray(val.bytes)) {
      return new Uint8Array(val.bytes);
    }
    if (Array.isArray(val)) {
      return Promise.all(val.map(decodeValue));
    }
    const out = {};
    for (const k of Object.keys(val)) {
      out[k] = await decodeValue(val[k]);
    }
    return out;
  }

  async function getDatabaseNames() {
    const names = new Set();
    if (typeof indexedDB !== "undefined" && typeof indexedDB.databases === "function") {
      try {
        const list = await indexedDB.databases();
        (list || []).forEach((d) => { if (d && d.name) names.add(d.name); });
      } catch (_) {}
    }
    ["VIC_DB", "vic_db", "vic_v11", "VIC_v11", "VehicleInventoryDB", "vic_inventory", "keyval-store"].forEach((n) => names.add(n));
    return Array.from(names);
  }

  async function exportAllIndexedDB() {
    if (typeof indexedDB === "undefined") return {};
    const dbNames = await getDatabaseNames();
    const exported = {};
    for (const name of dbNames) {
      try {
        const db = await new Promise((resolve) => {
          let created = false;
          const req = indexedDB.open(name);
          req.onupgradeneeded = () => {
            created = true;
            req.transaction.abort();
          };
          req.onsuccess = () => {
            if (created) {
              req.result.close();
              indexedDB.deleteDatabase(name);
              resolve(null);
            } else {
              resolve(req.result);
            }
          };
          req.onerror = () => resolve(null);
        });
        if (!db) continue;
        const storeNames = Array.from(db.objectStoreNames);
        if (!storeNames.length) {
          db.close();
          continue;
        }
        const stores = {};
        const tx = db.transaction(storeNames, "readonly");
        for (const sName of storeNames) {
          const store = tx.objectStore(sName);
          const keys = await reqToPromise(store.getAllKeys());
          const vals = await reqToPromise(store.getAll());
          const records = [];
          for (let i = 0; i < keys.length; i++) {
            records.push({
              key: await encodeValue(keys[i]),
              value: await encodeValue(vals[i])
            });
          }
          stores[sName] = {
            autoIncrement: store.autoIncrement,
            keyPath: store.keyPath,
            records
          };
        }
        await txDone(tx);
        exported[name] = { version: db.version, stores };
        db.close();
      } catch (_) {}
    }
    return exported;
  }

  async function restoreAllIndexedDB(idbDump) {
    if (!idbDump || typeof idbDump !== "object" || typeof indexedDB === "undefined") return 0;
    let totalRecords = 0;
    for (const dbName of Object.keys(idbDump)) {
      const dbSpec = idbDump[dbName];
      if (!dbSpec || !dbSpec.stores) continue;
      const storeNames = Object.keys(dbSpec.stores);
      if (!storeNames.length) continue;

      const db = await new Promise((resolve, reject) => {
        const req = indexedDB.open(dbName, dbSpec.version || 1);
        req.onupgradeneeded = (ev) => {
          const upgradeDb = ev.target.result;
          for (const sName of storeNames) {
            if (!upgradeDb.objectStoreNames.contains(sName)) {
              const opts = {};
              if (dbSpec.stores[sName].keyPath !== null && dbSpec.stores[sName].keyPath !== undefined) {
                opts.keyPath = dbSpec.stores[sName].keyPath;
              }
              if (dbSpec.stores[sName].autoIncrement) {
                opts.autoIncrement = true;
              }
              upgradeDb.createObjectStore(sName, opts);
            }
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });

      const validStores = storeNames.filter((s) => db.objectStoreNames.contains(s));
      if (!validStores.length) {
        db.close();
        continue;
      }

      const tx = db.transaction(validStores, "readwrite");
      for (const sName of validStores) {
        const store = tx.objectStore(sName);
        await reqToPromise(store.clear());
        const recs = dbSpec.stores[sName].records || [];
        for (const rec of recs) {
          const decodedVal = await decodeValue(rec.value);
          if (store.keyPath !== null && store.keyPath !== undefined) {
            await reqToPromise(store.put(decodedVal));
          } else {
            const decodedKey = await decodeValue(rec.key);
            await reqToPromise(store.put(decodedVal, decodedKey));
          }
          totalRecords++;
        }
      }
      await txDone(tx);
      db.close();
    }
    return totalRecords;
  }

  // D. Master JSON Export / Import for iCloud Drive Sync (Mac M6 <-> iPhone Duo)
  async function collectAllLocalState() {
    setStatus("Packing data...");
    const dump = {
      app: "VIC_v11",
      schemaVersion: 2,
      exportedAt: new Date().toISOString(),
      device: navigator.platform || "Apple",
      localStorage: {},
      indexedDB: await exportAllIndexedDB()
    };
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      dump.localStorage[k] = localStorage.getItem(k);
    }
    return dump;
  }

  async function saveMasterToiCloud() {
    try {
      const stateObj = await collectAllLocalState();
      const payload = JSON.stringify(stateObj);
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
          if (e && e.name === "AbortError") {
            setStatus("Ready");
            return;
          }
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
      setStatus("Exported (" + Math.max(1, Math.round(payload.length / 1024)) + " KB)");
    } catch (err) {
      setStatus("Save Error");
      alert("Could not export VIC backup: " + err.message);
    }
  }

  function loadMasterFromiCloud(file) {
    if (!file) return;
    setStatus("Loading...");
    const reader = new FileReader();
    reader.onload = async function () {
      try {
        const parsed = JSON.parse(String(reader.result || "{}"));
        const map = parsed.localStorage || (parsed.indexedDB ? {} : parsed);
        let lsCount = 0;
        Object.keys(map).forEach((k) => {
          if (typeof map[k] === "string") {
            localStorage.setItem(k, map[k]);
            lsCount++;
          }
        });
        const idbCount = await restoreAllIndexedDB(parsed.indexedDB);
        setStatus("Synced (" + idbCount + " DB / " + lsCount + " keys)");
        setTimeout(() => location.reload(), 550);
      } catch (err) {
        setStatus("Load Error");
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
      <button type="button" id="vic-sync-save" title="Save vic_master_data.json (including IndexedDB photos) to iCloud Drive">Save</button>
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

  // E. Enable rear-camera capture on iPhone Duo for missing part photos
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
