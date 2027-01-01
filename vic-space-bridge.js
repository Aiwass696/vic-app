/* VIC Pro Cross-Space Bridge: Connects Truck (VIC) & Shop 133 iframes to the Unified Shell */
(function () {
  const isIframe = window.parent && window.parent !== window;
  const SPACE = /shop133/i.test(location.pathname) ? 'shop133' : 'truck';

  function post(type, payload) {
    if (!isIframe) return;
    try {
      window.parent.postMessage({ __vicPro: true, space: SPACE, type, payload }, '*');
    } catch (_) {}
  }

  // Hide legacy floating iCloud bar when hosted inside VIC Pro shell (manual export/import lives in Sync Drawer)
  if (isIframe) {
    const st = document.createElement('style');
    st.id = 'vic-pro-iframe-styles';
    st.textContent = `
      #vic-icloud-bar { display: none !important; }
      body.vic-outdoor {
        filter: contrast(1.16) brightness(1.06);
      }
      body.vic-outdoor #inspector-panel,
      body.vic-outdoor #top,
      body.vic-outdoor #leg {
        border-width: 2px !important;
      }
    `;
    document.head.appendChild(st);
  }

  // Patch photo saving hooks to automatically notify cloud sync
  function hookPhotoSync() {
    if (SPACE === 'shop133' && typeof window.savePhoto === 'function' && !window.__vicHookedShopPhoto) {
      window.__vicHookedShopPhoto = true;
      const orig = window.savePhoto;
      window.savePhoto = async function (no, data) {
        const res = await orig.apply(this, arguments);
        if (typeof data === 'string' && data.startsWith('data:image/')) {
          post('PHOTO_SAVED', { space: 'shop133', photoKey: String(no), dataUrl: data });
        }
        return res;
      };
    }
    if (SPACE === 'truck' && typeof window.dbPut === 'function' && !window.__vicHookedTruckPhoto) {
      window.__vicHookedTruckPhoto = true;
      const orig = window.dbPut;
      window.dbPut = function (k, v) {
        const res = orig.apply(this, arguments);
        if (k && !String(k).startsWith('__') && typeof v === 'string' && v.startsWith('data:image/')) {
          post('PHOTO_SAVED', { space: 'truck', photoKey: String(k), dataUrl: v });
        }
        return res;
      };
    }
  }

  // Apply outdoor sunlight high-contrast mode
  function setOutdoorMode(enabled) {
    document.body.classList.toggle('vic-outdoor', !!enabled);
  }

  // Focus a location or part inside the active 3D scene
  function focusTarget(payload) {
    if (!payload) return;
    if (SPACE === 'truck') {
      const loc = payload.location;
      const q = payload.partNo || payload.query || '';
      if (loc === 'BOOK') {
        const btn = document.getElementById('book-btn') || document.querySelector('[onclick*="book"]');
        if (btn) btn.click();
        return;
      }
      if (loc && window.truckAPI && typeof window.truckAPI.selectLocation === 'function') {
        try { window.truckAPI.selectLocation(loc); } catch (_) {}
      } else if (q) {
        const inp = document.getElementById('search-input');
        if (inp) {
          inp.value = q;
          inp.dispatchEvent(new Event('input', { bubbles: true }));
        }
      }
    } else if (SPACE === 'shop133') {
      if (payload.cat) {
        const legEl = document.getElementById('leg');
        if (legEl) {
          const targetCat = String(payload.cat).trim().toLowerCase();
          const hitDiv = Array.from(legEl.children).find((el) => el._c && String(el._c).trim().toLowerCase() === targetCat);
          if (hitDiv) {
            hitDiv.click();
            return;
          }
        }
      }
      const no = String(payload.partNo || payload.query || '').trim();
      if (no && typeof window.parts !== 'undefined' && Array.isArray(window.parts)) {
        const hit = window.parts.find((p) => p.no === no || p.old === no || p.ccp === no)
          || window.parts.find((p) => (p.desc || '').toLowerCase().includes(no.toLowerCase()));
        if (hit && typeof window.go === 'function') {
          window.go(hit);
          return;
        }
      }
      const inp = document.getElementById('q') || document.querySelector('input[type="search"], input[type="text"]');
      if (inp && no) {
        inp.value = no;
        inp.dispatchEvent(new Event('input', { bubbles: true }));
      }
    }
  }

  // Open camera barcode scanner in active space
  function openScanner() {
    if (SPACE === 'shop133') {
      const btn = document.getElementById('bScan') || Array.from(document.querySelectorAll('button')).find((b) => /scan/i.test(b.textContent));
      if (btn) btn.click();
    } else {
      if (window.truckAPI && typeof window.truckAPI.openBarcodeScanner === 'function') {
        window.truckAPI.openBarcodeScanner();
        return;
      }
      const btn = document.getElementById('truck-scan-btn') || Array.from(document.querySelectorAll('button')).find((b) => /scan part/i.test(b.textContent));
      if (btn) btn.click();
    }
  }

  // Open a bulkhead form modal in Truck space
  function openForm(formId) {
    if (SPACE === 'truck' && typeof window.openBulkheadFormModal === 'function') {
      window.openBulkheadFormModal(formId);
    }
  }

  // Inject a synced cloud photo straight into IndexedDB & UI
  async function applyRemotePhoto(payload) {
    if (!payload || !payload.photoKey || !payload.dataUrl) return;
    if (SPACE === 'shop133' && typeof window.savePhoto === 'function') {
      try {
        if (typeof photoCache !== 'undefined') photoCache.set(payload.photoKey, payload.dataUrl);
        if (typeof idbDo === 'function') await idbDo('readwrite', (s) => s.put(payload.dataUrl, payload.photoKey));
        if (typeof refreshPhotos === 'function') refreshPhotos();
      } catch (_) {}
    } else if (SPACE === 'truck') {
      try {
        if (typeof photoCache !== 'undefined') photoCache.set(payload.photoKey, payload.dataUrl);
        const req = indexedDB.open('truck-photos', 1);
        req.onsuccess = () => {
          try {
            const tx = req.result.transaction('photos', 'readwrite');
            tx.objectStore('photos').put(payload.dataUrl, payload.photoKey);
          } catch (_) {}
        };
        if (typeof refreshPhotoUI === 'function') refreshPhotoUI();
      } catch (_) {}
    }
  }

  // Apply Shop 133 quantity deltas from transfers
  function applyShopQtyOverrides(overrides) {
    if (SPACE !== 'shop133' || !overrides || typeof window.parts === 'undefined') return;
    window.parts.forEach((p) => {
      if (p._baseQty === undefined) p._baseQty = p.qty;
      const delta = Number(overrides[p.no] || 0);
      const nextQ = Math.max(0, p._baseQty + delta); if (p.qty !== nextQ) { p.qty = nextQ; if (typeof window.redrawBinLabel === 'function') window.redrawBinLabel(p); }
    });
    if (typeof window.updateShopStat === 'function') { try { window.updateShopStat(); } catch (_) {} }
    if (typeof window.refreshPhotos === 'function') {
      try { window.refreshPhotos(); } catch (_) {}
    }
  }

  // Export structured Truck IndexedDB state (without multi-MB seeded photos) for cloud sync
  async function exportTruckDB() {
    if (SPACE !== 'truck' || typeof indexedDB === 'undefined') return null;
    return new Promise((resolve) => {
      const req = indexedDB.open('vehicle-inventory-control', 2);
      req.onerror = () => resolve(null);
      req.onsuccess = async () => {
        const db = req.result;
        const names = ['parts', 'equipment', 'drawers', 'meta'].filter((n) => db.objectStoreNames.contains(n));
        if (!names.length) { db.close(); return resolve(null); }
        const out = {};
        const tx = db.transaction(names, 'readonly');
        await Promise.all(names.map((n) => new Promise((res) => {
          const r = tx.objectStore(n).getAll();
          r.onsuccess = () => { out[n] = r.result || []; res(); };
          r.onerror = () => { out[n] = []; res(); };
        })));
        db.close();
        resolve(out);
      };
    });
  }

  async function importTruckDB(data) {
    if (SPACE !== 'truck' || !data || typeof indexedDB === 'undefined') return;
    return new Promise((resolve) => {
      const req = indexedDB.open('vehicle-inventory-control', 2);
      req.onerror = () => resolve(false);
      req.onsuccess = () => {
        const db = req.result;
        const names = ['parts', 'equipment', 'drawers', 'meta'].filter((n) => db.objectStoreNames.contains(n) && Array.isArray(data[n]));
        if (!names.length) { db.close(); return resolve(false); }
        const tx = db.transaction(names, 'readwrite');
        names.forEach((n) => {
          const st = tx.objectStore(n);
          data[n].forEach((row) => st.put(row));
        });
        tx.oncomplete = () => { db.close(); resolve(true); };
        tx.onerror = () => { db.close(); resolve(false); };
      };
    });
  }

  // Apply accurate SLOC counts (Dec 19 baseline or fresh Boss Excel / Notes PDF import) to Truck IndexedDB
  async function applyTruckSlocCounts(payload) {
    if (SPACE !== 'truck' || !payload || typeof indexedDB === 'undefined') return;
    const { items, overrides, source, verifiedDate, force } = payload;
    return new Promise((resolve) => {
      const req = indexedDB.open('vehicle-inventory-control', 2);
      req.onerror = () => resolve(false);
      req.onsuccess = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('parts') || !db.objectStoreNames.contains('meta')) {
          db.close();
          return resolve(false);
        }
        const txCheck = db.transaction(['meta', 'parts'], 'readonly');
        const mReq = txCheck.objectStore('meta').get('slocBaselineApplied');
        const pReq = txCheck.objectStore('parts').getAll();
        txCheck.oncomplete = () => {
          const appliedTag = mReq.result ? mReq.result.value : null;
          if (!force && appliedTag === verifiedDate) {
            db.close();
            return resolve(true);
          }
          const existing = pReq.result || [];
          const byNum = new Map();
          const byMat = new Map();
          for (const p of existing) {
            if (p.number) byNum.set(String(p.number).trim().toUpperCase(), p);
            if (p.materialNumber) byMat.set(String(p.materialNumber).trim(), p);
          }
          const txW = db.transaction(['parts', 'meta'], 'readwrite');
          const pStore = txW.objectStore('parts');
          const seenIds = new Set();

          if (Array.isArray(items)) {
            for (const row of items) {
              const sap = String(row.sap || '').trim();
              const old = String(row.old || '').trim();
              const key = old || sap;
              const qty = overrides && (overrides[sap] !== undefined ? overrides[sap] : overrides[old]);
              const finalQty = qty !== undefined ? qty : row.qty;
              let rec = (sap && byMat.get(sap)) || (old && byNum.get(old.toUpperCase())) || (sap && byNum.get(sap.toUpperCase()));
              if (rec) {
                rec.onHand = finalQty;
                rec.actual = finalQty;
                if (row.defaultLocation && (!rec.location || rec.location === 'UNASSIGNED')) rec.location = row.defaultLocation;
                if (sap && !rec.materialNumber) rec.materialNumber = sap;
                rec.source = source || 'SLOC 0160 Accurate';
                pStore.put(rec);
                seenIds.add(rec.id);
              } else if (key) {
                const newRec = {
                  id: 'part-' + key,
                  number: key,
                  materialNumber: sap,
                  description: row.desc || key,
                  onHand: finalQty,
                  actual: finalQty,
                  unitValue: null,
                  location: row.defaultLocation || 'UNASSIGNED',
                  compartment: '',
                  category: row.cat || 'Truck part',
                  notes: row.needsVerify ? 'Verify qty (cutoff on scan)' : '',
                  source: source || 'SLOC 0160 Accurate',
                  history: []
                };
                pStore.put(newRec);
                seenIds.add(newRec.id);
              }
            }
          } else if (overrides && typeof overrides === 'object') {
            for (const p of existing) {
              const val = (p.materialNumber && overrides[p.materialNumber] !== undefined)
                ? overrides[p.materialNumber]
                : (p.number && overrides[p.number] !== undefined ? overrides[p.number] : undefined);
              if (val !== undefined) {
                p.onHand = val;
                p.actual = val;
                p.source = source || 'SLOC Import';
                pStore.put(p);
              }
            }
          }
          txW.objectStore('meta').put({ key: 'slocBaselineApplied', value: verifiedDate || new Date().toISOString().slice(0, 10) });
          txW.oncomplete = () => {
            db.close();
            if (window.VICLiveQty && typeof window.VICLiveQty.reloadFromStorage === 'function') {
              window.VICLiveQty.reloadFromStorage();
            }
            resolve(true);
          };
          txW.onerror = () => { db.close(); resolve(false); };
        };
      };
    });
  }

  // Listen to parent shell commands
  window.addEventListener('message', async (ev) => {
    const msg = ev.data;
    if (!msg || !msg.__vicPro) return;
    switch (msg.type) {
      case 'APPLY_TRUCK_SLOC':
        await applyTruckSlocCounts(msg.payload);
        if (window.VICLiveQty && typeof window.VICLiveQty.reloadFromStorage === 'function') {
          window.VICLiveQty.reloadFromStorage();
        }
        break;
      case 'FOCUS_TARGET':
        focusTarget(msg.payload);
        break;
      case 'SET_OUTDOOR':
        setOutdoorMode(msg.payload);
        break;
      case 'SET_BURN_LENS':
        if (SPACE === 'truck' && window.truckAPI && typeof window.truckAPI.setBurnLens === 'function') {
          window.truckAPI.setBurnLens(!!msg.payload);
        }
        break;
      case 'OPEN_SCANNER':
        openScanner();
        break;
      case 'OPEN_FORM':
        openForm(msg.payload);
        break;
      case 'APPLY_REMOTE_PHOTO':
        await applyRemotePhoto(msg.payload);
        break;
      case 'APPLY_SHOP_QTY':
        applyShopQtyOverrides(msg.payload);
        break;
      case 'CAPTURE_TRUCK_DB': {
        const dump = await exportTruckDB();
        post('TRUCK_DB_CAPTURED', dump);
        break;
      }
      case 'APPLY_TRUCK_DB': {
        await importTruckDB(msg.payload);
        break;
      }
      case 'TRIGGER_LEGACY_EXPORT': {
        const btn = document.getElementById('vic-btn-export');
        if (btn) btn.click();
        break;
      }
      case 'TRIGGER_LEGACY_IMPORT': {
        const btn = document.getElementById('vic-btn-import');
        if (btn) btn.click();
        break;
      }
    }
  });

  function ready() {
    hookPhotoSync();
    setTimeout(hookPhotoSync, 1200);
    post('SPACE_READY', { space: SPACE });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', ready);
  } else {
    ready();
  }
})();
