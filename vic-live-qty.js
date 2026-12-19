/* VIC Live Quantity Engine — Unified real-time quantities across 3D Locations, Photo Catalog, Decal Book & Inventory Control Center */
(function () {
  const LS_KEY = 'vic_pro_truck_qty_v1';
  const baselineBySap = new Map();
  const baselineByOld = new Map();
  let overrides = {};
  let ready = false;

  function loadOverrides() {
    try {
      overrides = JSON.parse(localStorage.getItem(LS_KEY) || '{}') || {};
    } catch (_) {
      overrides = {};
    }
  }

  function saveOverrides() {
    try {
      localStorage.setItem(LS_KEY, JSON.stringify(overrides));
    } catch (_) {}
  }

  function extractSap(line) {
    if (!line) return '';
    const m = String(line).match(/(?:Material|Mat):\s*(\d{6,12})/i) || String(line).match(/\b(150\d{6})\b/);
    return m ? m[1] : '';
  }

  function stripHardcodedQty(line) {
    return String(line || '')
      .replace(/\s*[·•]\s*Qty:\s*\d+/gi, '')
      .replace(/\s*\(Qty:\s*\d+\)/gi, '')
      .trim();
  }

  function isNonInventoryLine(key, line) {
    const s = String(line || '');
    return (
      !key ||
      String(key).startsWith('BULK_') ||
      /\.pdf\b|\.html\b|^Open\s+[—-]|^Reserve and bulk/i.test(s)
    );
  }

  function lookupBaseline(key, sap) {
    if (sap && baselineBySap.has(sap)) return baselineBySap.get(sap);
    const k = String(key || '').trim();
    if (k && baselineByOld.has(k.toUpperCase())) return baselineByOld.get(k.toUpperCase());
    if (k && baselineBySap.has(k)) return baselineBySap.get(k);
    return null;
  }

  function getQty(key, line) {
    if (isNonInventoryLine(key, line)) return null;
    const sap = extractSap(line);
    const k = String(key || '').trim();
    if (sap && overrides[sap] !== undefined) return overrides[sap];
    if (k && overrides[k] !== undefined) return overrides[k];
    if (k && overrides[k.toUpperCase()] !== undefined) return overrides[k.toUpperCase()];
    const base = lookupBaseline(k, sap);
    if (base) return base.qty; // may be null for cutoff item #16781
    return ready ? 0 : null;
  }

  function needsVerify(key, line) {
    if (isNonInventoryLine(key, line)) return false;
    const sap = extractSap(line);
    const k = String(key || '').trim();
    if ((sap && overrides[sap] !== undefined) || (k && overrides[k] !== undefined)) return false;
    const base = lookupBaseline(k, sap);
    return !!(base && base.needsVerify && base.qty === null);
  }

  function getSapFor(key, line) {
    const sap = extractSap(line);
    if (sap) return sap;
    const base = lookupBaseline(key, '');
    return base ? base.sap : '';
  }

  function escAttr(s) {
    return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function badgeHTML(key, line, compact = false) {
    if (isNonInventoryLine(key, line)) return '';
    const q = getQty(key, line);
    const ver = needsVerify(key, line);
    const sap = getSapFor(key, line);
    const k = String(key || '').trim();
    const tone = ver
      ? 'background:rgba(245,158,11,.22);border-color:rgba(245,158,11,.55);color:#fcd34d;'
      : q === 0
      ? 'background:rgba(239,68,68,.2);border-color:rgba(239,68,68,.55);color:#fca5a5;'
      : 'background:rgba(2,132,199,.22);border-color:rgba(56,189,248,.5);color:#7dd3fc;';
    const label = ver ? 'Verify Qty' : (q === null ? 'Qty —' : (q === 0 ? 'Qty: 0' : `Qty: ${q}`));
    const pad = compact ? 'padding:1px 6px;font-size:10px;' : 'padding:2px 8px;font-size:11px;';
    const btnStyle = compact
      ? 'width:20px;height:20px;font-size:12px;line-height:1;'
      : 'width:24px;height:24px;font-size:13px;line-height:1;';

    return `<span class="vic-qty-ctrl" style="display:inline-flex;align-items:center;gap:3px;border:1px solid;border-radius:999px;${tone}padding:1px 2px;vertical-align:middle;">` +
      `<button type="button" data-qty-act="bump" data-qty-delta="-1" data-qty-key="${escAttr(k)}" data-qty-sap="${escAttr(sap)}" data-qty-desc="${escAttr(stripHardcodedQty(line))}" title="Decrease qty" style="${btnStyle}border:none;border-radius:999px;background:rgba(15,23,42,.55);color:#fff;font-weight:800;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;">−</button>` +
      `<button type="button" data-qty-act="edit" data-qty-key="${escAttr(k)}" data-qty-sap="${escAttr(sap)}" data-qty-desc="${escAttr(stripHardcodedQty(line))}" title="Tap to set exact quantity" style="${pad}border:none;background:transparent;color:inherit;font-weight:800;cursor:pointer;white-space:nowrap;">${label}</button>` +
      `<button type="button" data-qty-act="bump" data-qty-delta="1" data-qty-key="${escAttr(k)}" data-qty-sap="${escAttr(sap)}" data-qty-desc="${escAttr(stripHardcodedQty(line))}" title="Increase qty" style="${btnStyle}border:none;border-radius:999px;background:rgba(15,23,42,.55);color:#fff;font-weight:800;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;">+</button>` +
      `</span>`;
  }

  function locSummary(locData) {
    if (!locData || !Array.isArray(locData.groups)) return { parts: 0, units: 0, zeroCount: 0 };
    let parts = 0, units = 0, zeroCount = 0;
    const pk = (typeof window.truckAPI !== 'undefined' && window.truckAPI && window.truckAPI.partKey)
      ? window.truckAPI.partKey
      : (line) => {
          const m = String(line).match(/(?:Matl no:|#)\s*([A-Za-z0-9-]+)/);
          return m ? m[1] : '';
        };
    for (const g of locData.groups) {
      for (const line of (g[1] || [])) {
        const k = pk(line);
        if (isNonInventoryLine(k, line)) continue;
        parts++;
        const q = getQty(k, line);
        if (q === 0) zeroCount++;
        else if (typeof q === 'number') units += q;
      }
    }
    return { parts, units, zeroCount };
  }

  function writeTruckIDB(key, sap, qty) {
    if (typeof indexedDB === 'undefined') return;
    const req = indexedDB.open('vehicle-inventory-control', 2);
    req.onsuccess = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('parts')) { db.close(); return; }
      const tx = db.transaction('parts', 'readwrite');
      const st = tx.objectStore('parts');
      const allReq = st.getAll();
      allReq.onsuccess = () => {
        for (const p of (allReq.result || [])) {
          const match =
            (sap && String(p.materialNumber || '') === sap) ||
            (key && String(p.number || '').toUpperCase() === String(key).toUpperCase());
          if (match) {
            p.onHand = qty;
            p.actual = qty;
            st.put(p);
          }
        }
      };
      tx.oncomplete = () => db.close();
      tx.onerror = () => db.close();
    };
  }

  function refreshAllViews() {
    try {
      if (typeof window.__vicRefreshTruckQtyViews === 'function') {
        window.__vicRefreshTruckQtyViews();
      }
    } catch (_) {}
  }

  function setQty(key, sap, newQty, desc) {
    const q = Math.max(0, Math.round(Number(newQty)));
    if (!Number.isFinite(q)) return;
    if (key) overrides[key] = q;
    if (sap) overrides[sap] = q;
    saveOverrides();
    writeTruckIDB(key, sap, q);
    refreshAllViews();
    if (window.parent && window.parent !== window) {
      try {
        window.parent.postMessage({
          __vicPro: true,
          space: 'truck',
          type: 'TRUCK_QTY_CHANGED',
          payload: { key, sap, old: key, qty: q, desc: desc || '' }
        }, '*');
      } catch (_) {}
    }
  }

  function bumpQty(key, sap, delta, desc) {
    const cur = getQty(key, desc || (sap ? `Material: ${sap}` : ''));
    const next = Math.max(0, (typeof cur === 'number' ? cur : 0) + Number(delta || 0));
    setQty(key, sap, next, desc);
  }

  // Delegated click handler for all inline Qty pills across Inspector, Photo Catalog & Decal Book
  document.addEventListener('click', (e) => {
    const btn = e.target && e.target.closest ? e.target.closest('button[data-qty-act]') : null;
    if (!btn) return;
    e.preventDefault();
    e.stopPropagation();
    const act = btn.getAttribute('data-qty-act');
    const key = btn.getAttribute('data-qty-key') || '';
    const sap = btn.getAttribute('data-qty-sap') || '';
    const desc = btn.getAttribute('data-qty-desc') || '';
    if (act === 'bump') {
      const d = Number(btn.getAttribute('data-qty-delta') || 0);
      bumpQty(key, sap, d, desc);
    } else if (act === 'edit') {
      const cur = getQty(key, desc || (sap ? `Material: ${sap}` : ''));
      const ans = prompt(`Set current Truck quantity for #${key || sap}:\n${desc}`, cur !== null ? String(cur) : '');
      if (ans === null || ans.trim() === '') return;
      const n = Number(ans.trim());
      if (!Number.isFinite(n) || n < 0) return alert('Please enter a valid number (0 or higher).');
      setQty(key, sap, n, desc);
    }
  }, true);

  async function init() {
    loadOverrides();
    try {
      const res = await fetch('./assets/dec19-accurate-counts.json');
      if (res.ok) {
        const data = await res.json();
        for (const item of (data.items || [])) {
          if (item.sap) baselineBySap.set(String(item.sap), item);
          if (item.old) baselineByOld.set(String(item.old).toUpperCase(), item);
        }
        ready = true;
        refreshAllViews();
      }
    } catch (_) {}
  }

  function reloadFromStorage() {
    loadOverrides();
    refreshAllViews();
  }

  window.VICLiveQty = {
    init,
    get: getQty,
    set: setQty,
    bump: bumpQty,
    needsVerify,
    stripHardcodedQty,
    badgeHTML,
    locSummary,
    reloadFromStorage
  };

  init();
})();
