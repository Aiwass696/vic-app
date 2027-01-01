/* VIC Field Pro Suite — Par Levels + Auto-Restock, Service Call Job Pull, Guided 3D Cabinet Audit, Burn-Rate Analytics, Printable QR Drawer/Bin Stickers & Hands-Free Voice Assistant */
(function () {
  'use strict';

  const LS = {
    PAR: 'vic_pro_par_levels_v1',
    JOBS: 'vic_pro_jobs_v1',
    ACTIVE_JOB: 'vic_pro_active_job_v1',
    USAGE: 'vic_pro_usage_v1'
  };

  function loadJSON(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (_) {
      return fallback;
    }
  }

  function saveJSON(key, val) {
    try { localStorage.setItem(key, JSON.stringify(val)); } catch (_) {}
  }

  function esc(s) {
    return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function norm(v) {
    return String(v || '').replace(/[\s\-]/g, '').toLowerCase();
  }

  function uid() {
    return 'fp-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 7);
  }

  function isRealTruckItem(it) {
    if (!it) return false;
    if (['BULK_YELLOW_TAG', 'BULK_NAOU_FORM', 'BULK_CAPTURE_FORM'].includes(it.location)) return false;
    if (/^(Open |Reserve and bulk)/i.test(it.desc || '')) return false;
    return !!(it.no || it.sap);
  }

  // =========================================================================
  // 1. USAGE & BURN-RATE ENGINE
  // =========================================================================
  function getUsageMap() {
    const map = loadJSON(LS.USAGE, {});
    // Merge any historical pulls from VICCloud activity log on read (non-destructive)
    try {
      const acts = (window.VICCloud && window.VICCloud.getState().activity) || [];
      acts.forEach((a) => {
        if (!a || !a.part_number) return;
        const k = String(a.part_number).trim();
        if (!map[k]) {
          map[k] = { pulls: 0, totalQty: 0, lastUsedTs: 0, fromLog: true };
        }
        const ts = Date.parse(a.created_at || '') || 0;
        if (ts > (map[k].lastUsedTs || 0) && (a.action === 'job_pull' || a.action === 'restock' || a.action === 'transfer' || Number(a.qty_delta) < 0)) {
          map[k].lastUsedTs = ts;
        }
      });
    } catch (_) {}
    return map;
  }

  function recordUsage(partNo, sap, qtyDelta, meta) {
    const keys = [partNo, sap].filter(Boolean).map((x) => String(x).trim());
    if (!keys.length) return;
    const map = loadJSON(LS.USAGE, {});
    const now = Date.now();
    const absQty = Math.max(1, Math.abs(Number(qtyDelta) || 1));
    keys.forEach((k) => {
      if (!map[k]) map[k] = { pulls: 0, totalQty: 0, lastUsedTs: 0, history: [] };
      map[k].pulls += 1;
      map[k].totalQty += absQty;
      map[k].lastUsedTs = now;
      if (!Array.isArray(map[k].history)) map[k].history = [];
      map[k].history.unshift({ ts: now, qty: absQty, note: (meta && meta.note) || '' });
      if (map[k].history.length > 30) map[k].history.length = 30;
    });
    saveJSON(LS.USAGE, map);
  }

  function getPartUsage(it, usageMap) {
    const u = usageMap || getUsageMap();
    const a = it.no && u[String(it.no).trim()];
    const b = it.sap && u[String(it.sap).trim()];
    if (a && b) {
      return {
        pulls: Math.max(a.pulls || 0, b.pulls || 0),
        totalQty: Math.max(a.totalQty || 0, b.totalQty || 0),
        lastUsedTs: Math.max(a.lastUsedTs || 0, b.lastUsedTs || 0)
      };
    }
    return a || b || { pulls: 0, totalQty: 0, lastUsedTs: 0 };
  }

  // =========================================================================
  // 2. PAR LEVELS & AUTO-RESTOCK ENGINE
  // =========================================================================
  function getParMap() {
    return loadJSON(LS.PAR, {});
  }

  function getDefaultPar(it) {
    const base = Number(it.qty);
    if (!Number.isFinite(base) || base <= 0) return 2;
    if (base <= 3) return Math.max(1, base);
    if (base <= 10) return Math.max(2, Math.round(base * 0.6));
    return Math.min(25, Math.max(4, Math.round(base * 0.5)));
  }

  function getPar(it, parMap) {
    const m = parMap || getParMap();
    const k = String(it.no || it.sap || '').trim();
    const s = String(it.sap || '').trim();
    if (k && m[k] !== undefined) return Number(m[k]);
    if (s && m[s] !== undefined) return Number(m[s]);
    return getDefaultPar(it);
  }

  function setPar(partNo, sap, val) {
    const n = Math.max(0, Math.round(Number(val)));
    if (!Number.isFinite(n)) return;
    const m = getParMap();
    if (partNo) m[String(partNo).trim()] = n;
    if (sap) m[String(sap).trim()] = n;
    saveJSON(LS.PAR, m);
  }

  function findShopMatch(truckItem, catalog) {
    if (!catalog || !Array.isArray(catalog.shop133)) return null;
    const cands = new Set([norm(truckItem.no), norm(truckItem.sap), norm(truckItem.ccp)].filter((x) => x.length >= 4));
    for (const s of catalog.shop133) {
      if (cands.has(norm(s.no)) || cands.has(norm(s.old)) || cands.has(norm(s.ccp))) return s;
    }
    return null;
  }

  function setAllParsToCurrent(catalog, getTruckQty) {
    const m = getParMap();
    (catalog.truck || []).filter(isRealTruckItem).forEach((it) => {
      const q = Number(getTruckQty(it));
      if (Number.isFinite(q) && q > 0) {
        if (it.no) m[String(it.no).trim()] = q;
        if (it.sap) m[String(it.sap).trim()] = q;
      }
    });
    saveJSON(LS.PAR, m);
  }

  function autoQueueBelowPar(catalog, getTruckQty) {
    const parMap = getParMap();
    let queued = 0;
    (catalog.truck || []).filter(isRealTruckItem).forEach((it) => {
      const cur = Number(getTruckQty(it));
      const curQty = Number.isFinite(cur) ? cur : 0;
      const par = getPar(it, parMap);
      if (par > 0 && curQty < par) {
        const need = par - curQty;
        const shopMatch = findShopMatch(it, catalog);
        window.VICCloud.addRestockItem({
          part_number: shopMatch ? shopMatch.no : (it.sap || it.no),
          description: it.desc,
          from_space: 'shop133',
          from_location: shopMatch ? shopMatch.location : 'Check Shop 133',
          to_space: 'truck',
          to_location: it.location || 'Truck',
          qty_needed: need,
          priority: curQty === 0 ? 'urgent' : 'normal',
          notes: `Auto-Par: On hand ${curQty} / Par ${par}`
        });
        queued++;
      }
    });
    return queued;
  }

  // =========================================================================
  // 3. SERVICE CALL / JOB PULL MODE
  // =========================================================================
  function getActiveJob() {
    return loadJSON(LS.ACTIVE_JOB, null);
  }

  function saveActiveJob(job) {
    saveJSON(LS.ACTIVE_JOB, job);
  }

  function getCompletedJobs() {
    return loadJSON(LS.JOBS, []);
  }

  function startJob(account, workOrder, notes) {
    const job = {
      id: uid(),
      account: String(account || '').trim() || 'Service Call',
      workOrder: String(workOrder || '').trim(),
      notes: String(notes || '').trim(),
      startedAt: new Date().toISOString(),
      items: []
    };
    saveActiveJob(job);
    return job;
  }

  function pullPartForJob(it, qty, getTruckQty, applyTruckDelta) {
    let job = getActiveJob();
    if (!job) job = startJob('Quick Service Call', '', '');
    const pullQty = Math.max(1, Math.round(Number(qty) || 1));
    const cur = Number(getTruckQty(it));
    const nextQty = Math.max(0, (Number.isFinite(cur) ? cur : 0) - pullQty);

    applyTruckDelta(it, nextQty, `Job Pull (${job.account})`);
    recordUsage(it.no, it.sap, pullQty, { note: job.account });

    const ex = job.items.find((x) => x.no === it.no && x.location === it.location);
    if (ex) {
      ex.qty += pullQty;
      ex.afterQty = nextQty;
    } else {
      job.items.unshift({
        no: it.no,
        sap: it.sap || '',
        ccp: it.ccp || '',
        desc: it.desc,
        location: it.location || '',
        qty: pullQty,
        afterQty: nextQty
      });
    }
    saveActiveJob(job);
    return { job, nextQty };
  }

  function closeActiveJob(queueRestock, catalog) {
    const job = getActiveJob();
    if (!job) return null;
    job.closedAt = new Date().toISOString();
    const list = getCompletedJobs();
    list.unshift(job);
    if (list.length > 100) list.length = 100;
    saveJSON(LS.JOBS, list);
    saveActiveJob(null);

    const totalParts = job.items.reduce((a, x) => a + (Number(x.qty) || 0), 0);
    if (window.VICCloud) {
      window.VICCloud.logActivity({
        action: 'job_pull',
        space: 'truck',
        account_name: job.account,
        part_number: job.workOrder || '',
        description: `Job Closed: ${job.account}${job.workOrder ? ' (WO #' + job.workOrder + ')' : ''} — ${totalParts} parts used`,
        qty_delta: -totalParts,
        details: { items: job.items, notes: job.notes }
      });
      if (queueRestock) {
        job.items.forEach((x) => {
          const shopMatch = findShopMatch(x, catalog);
          window.VICCloud.addRestockItem({
            part_number: shopMatch ? shopMatch.no : (x.sap || x.no),
            description: x.desc,
            from_space: 'shop133',
            from_location: shopMatch ? shopMatch.location : 'Check Shop 133',
            to_space: 'truck',
            to_location: x.location || 'Truck',
            qty_needed: x.qty,
            priority: x.afterQty === 0 ? 'urgent' : 'normal',
            notes: `Used at ${job.account}${job.workOrder ? ' · WO ' + job.workOrder : ''}`
          });
        });
      }
    }
    return job;
  }

  function formatJobSummary(job) {
    const lines = [
      `VIC Service Call Parts Summary`,
      `Account: ${job.account}${job.workOrder ? ' | WO: ' + job.workOrder : ''}`,
      `Date: ${new Date(job.closedAt || job.startedAt || Date.now()).toLocaleString()}`,
      ''
    ];
    (job.items || []).forEach((x) => {
      lines.push(`- [x${x.qty}] #${x.no}${x.sap ? ' (SAP ' + x.sap + ')' : ''} — ${x.desc} [${x.location}]`);
    });
    if (job.notes) lines.push('', 'Notes: ' + job.notes);
    return lines.join('\n');
  }

  // =========================================================================
  // 4. PRINTABLE PHYSICAL DRAWER & BIN QR STICKERS (100% OFFLINE)
  // =========================================================================
  function makeQrSvg(text, cellSize) {
    if (typeof window.qrcode !== 'function') return '<div style="font-size:10px;color:#999;">QR Lib Missing</div>';
    const qr = window.qrcode(0, 'M');
    qr.addData(text);
    qr.make();
    return qr.createSvgTag({ cellSize: cellSize || 3, margin: 2, scalable: true });
  }

  function getBaseAppUrl() {
    try {
      if (location.origin && /^https?:/i.test(location.origin) && !/localhost|127\.0\.0\.1/.test(location.origin)) {
        return location.origin + location.pathname.replace(/\/[^/]*$/, '/');
      }
    } catch (_) {}
    return 'https://vic-app-gules.vercel.app/';
  }

  function buildQrLabelList(scope, catalog) {
    const base = getBaseAppUrl();
    const truckLocs = (catalog.truckLocations || []).filter((l) => !['BOOK', 'BULK_YELLOW_TAG', 'BULK_NAOU_FORM', 'BULK_CAPTURE_FORM'].includes(l.id));
    if (scope === 'shop_units') {
      const unitMap = new Map();
      (catalog.shop133 || []).forEach((p) => {
        if (!unitMap.has(p.unit)) unitMap.set(p.unit, { unit: p.unit, cat: p.cat, count: 0 });
        unitMap.get(p.unit).count++;
      });
      return Array.from(unitMap.values()).sort((a, b) => a.unit - b.unit).map((u) => ({
        code: `U${u.unit}`,
        title: u.cat,
        sub: `Shop 133 · ${u.count} bins`,
        url: `${base}?space=shop133&cat=${encodeURIComponent(u.cat)}`
      }));
    }
    const filtered = truckLocs.filter((l) => {
      if (scope === 'cabA') return /^A\d/.test(l.id);
      if (scope === 'cabB') return /^B\d/.test(l.id);
      if (scope === 'cabC') return /^C\d/.test(l.id);
      if (scope === 'closet') return /^(CL|T)\d/.test(l.id);
      return true;
    });
    return filtered.map((l) => ({
      code: l.id,
      title: l.title.replace(/^Drawer [A-Z0-9]+ · /, ''),
      sub: (l.sub || '').slice(0, 44),
      url: `${base}?space=truck&loc=${encodeURIComponent(l.id)}`
    }));
  }

  function printQrLabels(scope, format, catalog) {
    const labels = buildQrLabelList(scope, catalog);
    if (!labels.length) return;
    const isThermal = format === 'thermal';
    const cardsHtml = labels.map((lb) => `
      <div class="qr-card">
        <div class="qr-box">${makeQrSvg(lb.url, 3)}</div>
        <div class="qr-meta">
          <div class="qr-id">${esc(lb.code)}</div>
          <div class="qr-title">${esc(lb.title)}</div>
          <div class="qr-sub">${esc(lb.sub)}</div>
          <div class="qr-hint">Scan w/ iPhone Camera → VIC Pro</div>
        </div>
      </div>
    `).join('');

    const w = window.open('', '_blank');
    if (!w) { alert('Allow popups to print QR stickers.'); return; }
    w.document.write(`<!doctype html><html><head><title>VIC Pro QR Drawer Labels</title><style>
      @page { size: ${isThermal ? '2.25in 1.25in' : 'letter'}; margin: ${isThermal ? '0.06in' : '0.45in 0.25in'}; }
      * { box-sizing: border-box; font-family: -apple-system, Helvetica Neue, Arial, sans-serif; }
      body { margin: 0; background: #fff; color: #0f172a; }
      .grid { display: grid; grid-template-columns: ${isThermal ? '1fr' : 'repeat(3, 1fr)'}; gap: ${isThermal ? '0' : '8px 10px'}; }
      .qr-card {
        display: flex; align-items: center; gap: 8px; padding: ${isThermal ? '4px 6px' : '6px 8px'};
        border: 1px solid #cbd5e1; border-radius: 6px; height: ${isThermal ? '1.12in' : '0.98in'};
        page-break-inside: avoid; break-inside: avoid; overflow: hidden;
      }
      .qr-box { width: ${isThermal ? '0.88in' : '0.78in'}; height: ${isThermal ? '0.88in' : '0.78in'}; flex: none; }
      .qr-box svg { width: 100%; height: 100%; display: block; }
      .qr-meta { min-width: 0; flex: 1; }
      .qr-id { font-size: ${isThermal ? '17pt' : '15pt'}; font-weight: 900; line-height: 1.05; color: #0f172a; }
      .qr-title { font-size: 7.5pt; font-weight: 700; color: #1e293b; margin-top: 2px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .qr-sub { font-size: 6.5pt; color: #475569; margin-top: 1px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .qr-hint { font-size: 6pt; font-weight: 700; color: #0284c7; margin-top: 3px; text-transform: uppercase; letter-spacing: .03em; }
    </style></head><body><div class="grid">${cardsHtml}</div><script>window.onload=()=>setTimeout(()=>window.print(),250);<\/script></body></html>`);
    w.document.close();
  }

  // =========================================================================
  // 5. HANDS-FREE VOICE COMMAND PARSER & ASSISTANT
  // =========================================================================
  function speak(text) {
    try {
      if (!('speechSynthesis' in window)) return;
      window.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(String(text));
      u.rate = 1.06;
      u.pitch = 1.0;
      window.speechSynthesis.speak(u);
    } catch (_) {}
  }

  function parseVoiceCommand(rawText) {
    const t = String(rawText || '').trim();
    const low = t.toLowerCase();
    // 1. Direct drawer/location open: "open B1", "go to A4", "show closet", "open CL2"
    const locMatch = low.match(/\b(?:open|show|go to|check)\s+(?:drawer\s+|shelf\s+)?([abc][1-8]|cl[1-3]|t[1-2])\b/i);
    if (locMatch) return { intent: 'open_loc', loc: locMatch[1].toUpperCase(), raw: t };
    if (/\b(open|show|go to)\s+(the\s+)?closet\b/i.test(low)) return { intent: 'open_loc', loc: 'CL1', raw: t };

    // 2. Deduct / Use part: "used 2 of 11730", "take 3 17489", "pull 1 clamp"
    const useMatch = low.match(/\b(?:used?|take|took|pull(?:ed)?|remove|minus|subtract)\s+(\d+|one|two|three|four|five|six|seven|eight|nine|ten)\s+(?:of\s+|from\s+)?(.+)/i);
    if (useMatch) {
      const words = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
      const qty = words[useMatch[1]] || parseInt(useMatch[1], 10) || 1;
      return { intent: 'deduct', qty, query: useMatch[2].trim(), raw: t };
    }

    // 3. Add / Stock part: "add 5 to 11730", "restock 3 of 17489"
    const restockMatch = low.match(/\b(?:restock|order|need|queue)\s+(?:(\d+|one|two|three|four|five|six|seven|eight|nine|ten)\s+(?:of\s+)?)?(.+)/i);
    if (restockMatch) {
      const words = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
      const qty = restockMatch[1] ? (words[restockMatch[1]] || parseInt(restockMatch[1], 10) || 1) : 1;
      return { intent: 'restock', qty, query: restockMatch[2].replace(/\b(to|for)\s+restock\b/gi, '').trim(), raw: t };
    }

    const addMatch = low.match(/\b(?:add|plus|put)\s+(\d+|one|two|three|four|five|six|seven|eight|nine|ten)\s+(?:to\s+|of\s+)?(.+)/i);
    if (addMatch) {
      const words = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
      const qty = words[addMatch[1]] || parseInt(addMatch[1], 10) || 1;
      return { intent: 'add_qty', qty, query: addMatch[2].trim(), raw: t };
    }

    // 4. Set exact qty: "set 11730 to 12"
    const setMatch = low.match(/\b(?:set|count|change)\s+(.+?)\s+(?:to|at|equals?)\s+(\d+)\b/i);
    if (setMatch) {
      return { intent: 'set_qty', qty: parseInt(setMatch[2], 10), query: setMatch[1].trim(), raw: t };
    }

    // 5. Lookup: "where is 11730", "find 18.5 clamp", or bare query
    const findQ = low.replace(/^(?:where\s+is|where'?s|find|locate|search\s+for|look\s+up|check)\s+(?:the\s+|my\s+)?/i, '').replace(/[?!.]+$/, '').trim();
    return { intent: 'find', query: findQ || t, raw: t };
  }

  function findBestItem(query, catalog) {
    const q = norm(query);
    if (!q) return null;
    const all = [...(catalog.truck || []), ...(catalog.shop133 || [])];
    // 1. Exact ID match (prefer Truck first)
    const exact = all.find((x) => norm(x.no) === q || norm(x.sap) === q || norm(x.ccp) === q || norm(x.old) === q);
    if (exact) return exact;
    // 2. Partial word match
    const words = String(query || '').toLowerCase().split(/\s+/).filter((w) => w.length >= 2);
    if (!words.length) return null;
    const scored = all.map((x) => {
      const hay = `${x.no} ${x.sap || ''} ${x.ccp || ''} ${x.old || ''} ${x.desc} ${x.location} ${x.cat || ''}`.toLowerCase();
      let score = 0;
      for (const w of words) {
        if (hay.includes(w)) score += (x.space === 'truck' ? 3 : 2);
      }
      return { x, score };
    }).filter((r) => r.score >= words.length * 2).sort((a, b) => b.score - a.score);
    return scored.length ? scored[0].x : null;
  }

  function openVoiceModal(ctx) {
    let modal = document.getElementById('vic-voice-modal');
    if (!modal) {
      modal = document.createElement('div');
      modal.id = 'vic-voice-modal';
      modal.className = 'modal-backdrop';
      modal.innerHTML = `
        <div class="modal-box" style="max-width:460px;">
          <div style="display:flex;justify-content:space-between;align-items:center;">
            <h3 style="margin:0;font-size:16px;">🎙️ Hands-Free Voice Assistant</h3>
            <button id="vv-close" class="icon-btn" type="button">✕</button>
          </div>
          <div style="font-size:12px;color:var(--muted);line-height:1.45;">
            Try saying:<br>
            • <b>"Where is 11730?"</b> or <b>"Find 3/8 shutoff valve"</b><br>
            • <b>"Open B1"</b> or <b>"Open closet"</b><br>
            • <b>"Used 2 of 17489"</b> · <b>"Add 5 to 11730"</b> · <b>"Restock 3 of 16208"</b>
          </div>
          <button id="vv-mic-btn" type="button" class="btn primary" style="padding:14px;font-size:15px;border-radius:14px;">🎙️ Tap to Speak</button>
          <div id="vv-status" style="font-size:13px;font-weight:700;color:#7dd3fc;text-align:center;min-height:20px;">Ready to listen…</div>
          <div style="display:flex;gap:6px;">
            <input id="vv-input" class="input" placeholder="Or dictate/type command here…" />
            <button id="vv-go" type="button" class="btn green">Run</button>
          </div>
        </div>`;
      document.body.appendChild(modal);
      modal.addEventListener('click', (e) => { if (e.target === modal) modal.classList.remove('open'); });
      modal.querySelector('#vv-close').onclick = () => modal.classList.remove('open');
    }

    const statusEl = modal.querySelector('#vv-status');
    const inp = modal.querySelector('#vv-input');
    const micBtn = modal.querySelector('#vv-mic-btn');
    const goBtn = modal.querySelector('#vv-go');

    const runText = (text) => {
      if (!text || !text.trim()) return;
      const cmd = parseVoiceCommand(text);
      const reply = ctx.onCommand(cmd);
      statusEl.textContent = reply;
      speak(reply);
    };

    goBtn.onclick = () => runText(inp.value);
    inp.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); runText(inp.value); } };

    let activeRec = null;
    const startListening = () => {
      const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
      if (!SR) {
        statusEl.textContent = 'Tap the text box and use iPhone keyboard 🎙️ Dictation, then tap Run.';
        inp.focus();
        return;
      }
      try {
        if (activeRec) { try { activeRec.abort(); } catch (_) {} }
        activeRec = new SR();
        activeRec.lang = 'en-US';
        activeRec.interimResults = false;
        micBtn.textContent = '🔴 Listening… Speak now';
        micBtn.style.background = '#dc2626';
        statusEl.textContent = 'Listening…';
        activeRec.onresult = (ev) => {
          const heard = ev.results && ev.results[0] && ev.results[0][0] ? ev.results[0][0].transcript : '';
          inp.value = heard;
          micBtn.textContent = '🎙️ Tap to Speak Again';
          micBtn.style.background = '';
          if (heard) runText(heard);
        };
        activeRec.onerror = () => {
          micBtn.textContent = '🎙️ Tap to Speak';
          micBtn.style.background = '';
          statusEl.textContent = 'Mic unavailable — tap input & use iPhone keyboard 🎙️ Dictation.';
        };
        activeRec.onend = () => {
          micBtn.textContent = '🎙️ Tap to Speak';
          micBtn.style.background = '';
        };
        activeRec.start();
      } catch (_) {
        statusEl.textContent = 'Tap input & use iPhone keyboard 🎙️ Dictation.';
        inp.focus();
      }
    };

    micBtn.onclick = startListening;
    inp.value = '';
    statusEl.textContent = 'Tap Speak or type a command…';
    modal.classList.add('open');
    startListening();
  }

  // =========================================================================
  // 6. UI RENDERERS FOR THE NEW TOOLS TABS IN INDEX.HTML
  // =========================================================================
  const uiState = {
    parFilter: 'below',
    jobSearch: '',
    qrScope: 'all',
    qrFormat: 'avery',
    guidedActive: false,
    guidedScope: 'cabB',
    guidedIdx: 0,
    guidedCounts: {}
  };

  function renderParTab(body, { catalog, effectiveTruckQty, toast, rerender, jumpToItem }) {
    const parMap = getParMap();
    const truckItems = (catalog.truck || []).filter(isRealTruckItem);
    let belowCount = 0, zeroCount = 0, okCount = 0;

    const rows = truckItems.map((it) => {
      const curRaw = effectiveTruckQty(it);
      const cur = (curRaw !== null && curRaw !== undefined) ? Number(curRaw) : 0;
      const par = getPar(it, parMap);
      const gap = Math.max(0, par - cur);
      if (cur === 0) zeroCount++;
      if (par > 0 && cur < par) belowCount++;
      else okCount++;
      return { it, cur, par, gap, shopMatch: findShopMatch(it, catalog) };
    });

    const filtered = rows.filter((r) => {
      if (uiState.parFilter === 'below') return r.gap > 0;
      if (uiState.parFilter === 'cabA') return /^A\d/.test(r.it.location);
      if (uiState.parFilter === 'cabB') return /^B\d/.test(r.it.location);
      if (uiState.parFilter === 'cabC') return /^C\d/.test(r.it.location);
      if (uiState.parFilter === 'closet') return /^(CL|T)\d/.test(r.it.location);
      return true;
    }).sort((a, b) => (b.gap - a.gap) || a.cur - b.cur);

    body.innerHTML = `
      <div class="stat-grid">
        <div class="stat-box"><div class="stat-val" style="color:var(--amber);">${belowCount}</div><div class="stat-lbl">Below Par Target</div></div>
        <div class="stat-box"><div class="stat-val" style="color:var(--red);">${zeroCount}</div><div class="stat-lbl">Out of Stock (0)</div></div>
        <div class="stat-box"><div class="stat-val" style="color:var(--green);">${okCount}</div><div class="stat-lbl">At / Above Par</div></div>
        <div class="stat-box"><div class="stat-val">${truckItems.length}</div><div class="stat-lbl">Tracked Truck SKUs</div></div>
      </div>

      <div class="card">
        <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:8px;">
          <div>
            <div style="font-weight:800;font-size:14.5px;">🎯 Truck Par Levels &amp; Auto-Restock</div>
            <div class="panel-sub">Set your ideal target stock per drawer part. One tap queues every shortage straight into Shop 133's glowing 3D Pick-List!</div>
          </div>
          <div style="display:flex;flex-wrap:wrap;gap:6px;">
            <button class="btn green" id="fp-auto-restock" ${belowCount ? '' : 'disabled'}>🚀 Queue ${belowCount} Below-Par → Shop 133</button>
            <button class="btn sm" id="fp-par-match-cur">📌 Set All Par = Current Qty</button>
          </div>
        </div>
        <div class="chip-row" style="margin-top:4px;">
          ${[
            ['below', `Below Par (${belowCount})`],
            ['all', 'All Truck'],
            ['cabA', 'Cab A'],
            ['cabB', 'Cab B'],
            ['cabC', 'Cab C'],
            ['closet', 'Closet & Trays']
          ].map(([k, lbl]) => `<button class="chip ${uiState.parFilter === k ? 'active' : ''}" data-par-filter="${k}">${lbl}</button>`).join('')}
        </div>
      </div>

      ${!filtered.length ? '<div class="empty">✅ Every Truck part in this filter is at or above Par!</div>' : filtered.slice(0, 120).map((r) => `
        <div class="item-row">
          <div class="item-info">
            <div class="item-title">${esc(r.it.desc)}</div>
            <div class="item-meta">
              <span class="badge truck">${esc(r.it.location)}</span>
              <span>#${esc(r.it.no)}</span>
              <span>On Hand: <b style="color:${r.cur === 0 ? '#f87171' : r.gap > 0 ? '#fbbf24' : '#34d399'}">${r.cur}</b></span>
              <span>Par: <b>${r.par}</b></span>
              ${r.gap > 0 ? `<span class="badge urgent">Need +${r.gap}</span>` : `<span class="badge shop">OK</span>`}
              ${r.shopMatch ? `<span class="badge link">Shop 133: ${esc(r.shopMatch.location)}</span>` : ''}
            </div>
          </div>
          <div class="item-actions" style="align-items:center;">
            <button class="btn sm" data-par-bump="-1" data-no="${esc(r.it.no)}" data-sap="${esc(r.it.sap || '')}">Par −</button>
            <button class="btn sm" data-par-bump="1" data-no="${esc(r.it.no)}" data-sap="${esc(r.it.sap || '')}">Par +</button>
            ${r.gap > 0 ? `<button class="btn sm primary" data-par-queue="${esc(r.it.no)}" data-gap="${r.gap}">+ Queue ${r.gap}</button>` : ''}
            <button class="btn sm" data-par-locate="${esc(r.it.location)}" data-no="${esc(r.it.no)}">📍 3D</button>
          </div>
        </div>
      `).join('')}
    `;

    body.querySelectorAll('[data-par-filter]').forEach((b) => {
      b.onclick = () => { uiState.parFilter = b.dataset.parFilter; rerender(); };
    });
    const autoBtn = body.querySelector('#fp-auto-restock');
    if (autoBtn) {
      autoBtn.onclick = () => {
        const n = autoQueueBelowPar(catalog, effectiveTruckQty);
        toast(`🚀 Queued ${n} below-par parts into Shop 133 3D Pick-List!`);
        rerender();
      };
    }
    const snapBtn = body.querySelector('#fp-par-match-cur');
    if (snapBtn) {
      snapBtn.onclick = () => {
        if (!confirm('Set every stocked Truck part\'s Par target to match its current on-hand count?')) return;
        setAllParsToCurrent(catalog, effectiveTruckQty);
        toast('All Par targets synced to current Truck stock!');
        rerender();
      };
    }
    body.querySelectorAll('[data-par-bump]').forEach((b) => {
      b.onclick = () => {
        const no = b.dataset.no, sap = b.dataset.sap, delta = Number(b.dataset.parBump);
        const it = truckItems.find((x) => x.no === no);
        if (!it) return;
        setPar(no, sap, Math.max(0, getPar(it) + delta));
        rerender();
      };
    });
    body.querySelectorAll('[data-par-queue]').forEach((b) => {
      b.onclick = () => {
        const no = b.dataset.parQueue, gap = Number(b.dataset.gap) || 1;
        const it = truckItems.find((x) => x.no === no);
        if (!it) return;
        const sm = findShopMatch(it, catalog);
        window.VICCloud.addRestockItem({
          part_number: sm ? sm.no : (it.sap || it.no),
          description: it.desc,
          from_space: 'shop133',
          from_location: sm ? sm.location : 'Check Shop 133',
          to_space: 'truck',
          to_location: it.location || 'Truck',
          qty_needed: gap,
          priority: effectiveTruckQty(it) === 0 ? 'urgent' : 'normal',
          notes: `Par restock (+${gap})`
        });
        toast(`Added #${it.no} (×${gap}) to Shop 133 Pick-List`);
      };
    });
    body.querySelectorAll('[data-par-locate]').forEach((b) => {
      b.onclick = () => jumpToItem('truck', b.dataset.no, b.dataset.parLocate);
    });
  }

  function renderJobTab(body, { catalog, effectiveTruckQty, applyTruckQty, toast, rerender }) {
    const active = getActiveJob();
    const recent = getCompletedJobs();
    const truckItems = (catalog.truck || []).filter(isRealTruckItem);
    const q = uiState.jobSearch.trim().toLowerCase();
    const matches = q
      ? truckItems.filter((it) => `${it.no} ${it.sap || ''} ${it.ccp || ''} ${it.desc} ${it.location}`.toLowerCase().includes(q)).slice(0, 20)
      : truckItems.slice(0, 12);

    body.innerHTML = `
      ${!active ? `
        <div class="card">
          <div style="font-weight:800;font-size:15px;">🔧 Start Service Call / Job Pull</div>
          <div class="panel-sub">Log parts as you pull them off the truck for a customer call. Deducts live from Truck counts and queues replacements for Shop 133 in 1 tap!</div>
          <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:8px;">
            <input id="fp-job-acct" class="input" placeholder="Account / Customer Name (e.g. Wendy's #412)" />
            <input id="fp-job-wo" class="input" placeholder="Work Order / JDE # (optional)" />
          </div>
          <input id="fp-job-notes" class="input" placeholder="Notes (e.g. Replaced BIB pump + 2 stepless clamps)" />
          <div><button id="fp-start-job" class="btn green" type="button">▶ Start Service Call</button></div>
        </div>
      ` : `
        <div class="card" style="border-color:rgba(16,185,129,.55);">
          <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:8px;">
            <div>
              <span class="badge shop">ACTIVE SERVICE CALL</span>
              <div style="font-weight:800;font-size:16px;margin-top:4px;">${esc(active.account)} ${active.workOrder ? '· WO #' + esc(active.workOrder) : ''}</div>
              <div class="panel-sub">Started ${new Date(active.startedAt).toLocaleTimeString()} · ${active.items.reduce((a, x) => a + x.qty, 0)} parts pulled</div>
            </div>
            <div style="display:flex;flex-wrap:wrap;gap:6px;">
              <button id="fp-job-copy" class="btn sm" type="button">📋 Copy Summary</button>
              <button id="fp-job-close-restock" class="btn sm green" type="button">✅ Close &amp; Queue Restock</button>
              <button id="fp-job-close" class="btn sm" type="button">Close Only</button>
            </div>
          </div>

          ${active.items.length ? `
            <div style="border-top:1px solid var(--border-subtle);padding-top:8px;display:flex;flex-direction:column;gap:6px;">
              ${active.items.map((x) => `
                <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;background:var(--surface-2);padding:7px 10px;border-radius:10px;font-size:12.5px;">
                  <div><b>×${x.qty}</b> · #${esc(x.no)} — ${esc(x.desc)} <span class="badge truck">${esc(x.location)}</span></div>
                  <span style="color:var(--muted);font-size:11px;">Truck left: <b>${x.afterQty}</b></span>
                </div>
              `).join('')}
            </div>
          ` : '<div class="panel-sub">Search or scan a Truck part below to pull it onto this service call.</div>'}
        </div>

        <div class="card">
          <div style="font-weight:800;font-size:13.5px;">Pull Parts Off Truck (−1 each tap)</div>
          <input id="fp-job-search" class="input" placeholder="Search Truck part #, drawer (e.g. B1), or description…" value="${esc(uiState.jobSearch)}" />
          <div style="display:flex;flex-direction:column;gap:6px;">
            ${matches.map((it) => {
              const cur = effectiveTruckQty(it);
              return `
                <div class="item-row">
                  <div class="item-info">
                    <div class="item-title">${esc(it.desc)}</div>
                    <div class="item-meta">
                      <span class="badge truck">${esc(it.location)}</span>
                      <span>#${esc(it.no)}</span>
                      <span>On Hand: <b>${cur !== null && cur !== undefined ? cur : '—'}</b></span>
                    </div>
                  </div>
                  <div class="item-actions">
                    <button class="btn sm primary" data-job-pull="${esc(it.no)}" data-qty="1">−1 Pull</button>
                    <button class="btn sm" data-job-pull="${esc(it.no)}" data-qty="2">−2</button>
                    <button class="btn sm" data-job-pull="${esc(it.no)}" data-qty="5">−5</button>
                  </div>
                </div>`;
            }).join('')}
          </div>
        </div>
      `}

      ${recent.length ? `
        <div class="card">
          <div style="font-weight:800;font-size:13.5px;">Recent Service Calls (${recent.length})</div>
          ${recent.slice(0, 8).map((j, idx) => `
            <div class="item-row">
              <div class="item-info">
                <div class="item-title">${esc(j.account)} ${j.workOrder ? '· WO #' + esc(j.workOrder) : ''}</div>
                <div class="item-meta">
                  <span>${new Date(j.closedAt || j.startedAt).toLocaleString()}</span>
                  <span>${(j.items || []).reduce((a, x) => a + x.qty, 0)} parts used</span>
                </div>
              </div>
              <div class="item-actions">
                <button class="btn sm" data-copy-old-job="${idx}">📋 Copy</button>
              </div>
            </div>
          `).join('')}
        </div>
      ` : ''}
    `;

    const startBtn = body.querySelector('#fp-start-job');
    if (startBtn) {
      startBtn.onclick = () => {
        const acct = body.querySelector('#fp-job-acct').value;
        const wo = body.querySelector('#fp-job-wo').value;
        const notes = body.querySelector('#fp-job-notes').value;
        startJob(acct, wo, notes);
        toast('Service call started!');
        rerender();
      };
    }
    const searchIn = body.querySelector('#fp-job-search');
    if (searchIn) {
      searchIn.oninput = (e) => {
        uiState.jobSearch = e.target.value;
        rerender();
        const next = body.querySelector('#fp-job-search');
        if (next) { next.focus(); next.setSelectionRange(next.value.length, next.value.length); }
      };
    }
    body.querySelectorAll('[data-job-pull]').forEach((b) => {
      b.onclick = () => {
        const no = b.dataset.jobPull, qty = Number(b.dataset.qty) || 1;
        const it = truckItems.find((x) => x.no === no);
        if (!it) return;
        const res = pullPartForJob(it, qty, effectiveTruckQty, applyTruckQty);
        toast(`Pulled ×${qty} #${it.no} → ${res.nextQty} left on Truck`);
        rerender();
      };
    });
    const cpBtn = body.querySelector('#fp-job-copy');
    if (cpBtn && active) {
      cpBtn.onclick = () => {
        navigator.clipboard.writeText(formatJobSummary(active)).then(() => toast('Job summary copied!'));
      };
    }
    const crBtn = body.querySelector('#fp-job-close-restock');
    if (crBtn) {
      crBtn.onclick = () => {
        const j = closeActiveJob(true, catalog);
        toast(`Job closed & ${(j && j.items.length) || 0} parts queued for Shop 133 restock!`);
        rerender();
      };
    }
    const cBtn = body.querySelector('#fp-job-close');
    if (cBtn) {
      cBtn.onclick = () => {
        closeActiveJob(false, catalog);
        toast('Job closed & saved to Audit Log');
        rerender();
      };
    }
    body.querySelectorAll('[data-copy-old-job]').forEach((b) => {
      b.onclick = () => {
        const j = recent[Number(b.dataset.copyOldJob)];
        if (j) navigator.clipboard.writeText(formatJobSummary(j)).then(() => toast('Copied job summary!'));
      };
    });
  }

  function renderBurnTab(body, { catalog, effectiveTruckQty, jumpToItem, activateBurnLens }) {
    const uMap = getUsageMap();
    const truckItems = (catalog.truck || []).filter(isRealTruckItem);
    const now = Date.now();
    const scored = truckItems.map((it) => {
      const u = getPartUsage(it, uMap);
      const daysIdle = u.lastUsedTs ? Math.floor((now - u.lastUsedTs) / 86400000) : 999;
      return { it, cur: effectiveTruckQty(it), pulls: u.pulls || 0, totalQty: u.totalQty || 0, daysIdle };
    });
    const hot = scored.filter((x) => x.pulls > 0).sort((a, b) => b.totalQty - a.totalQty);
    const quiet = scored.filter((x) => x.pulls === 0 && (Number(x.cur) || 0) > 0);

    // Drawer rollup
    const drawerTotals = new Map();
    scored.forEach((x) => {
      const loc = x.it.location || 'Other';
      if (!drawerTotals.has(loc)) drawerTotals.set(loc, { loc, pulls: 0, qty: 0, items: 0 });
      const d = drawerTotals.get(loc);
      d.pulls += x.pulls; d.qty += x.totalQty; d.items += 1;
    });

    body.innerHTML = `
      <div class="stat-grid">
        <div class="stat-box"><div class="stat-val" style="color:#fb923c;">${hot.length}</div><div class="stat-lbl">Active Fast-Movers</div></div>
        <div class="stat-box"><div class="stat-val" style="color:#38bdf8;">${quiet.length}</div><div class="stat-lbl">Untouched Stock</div></div>
        <div class="stat-box"><div class="stat-val">${hot.reduce((a, x) => a + x.totalQty, 0)}</div><div class="stat-lbl">Units Pulled Tracked</div></div>
      </div>

      <div class="card">
        <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:8px;">
          <div>
            <div style="font-weight:800;font-size:14.5px;">🔥 Burn-Rate &amp; Dead Stock Analytics</div>
            <div class="panel-sub">Tracks every Job Pull &amp; Truck deduction so you know which drawers carry your hottest parts vs dead weight.</div>
          </div>
          <button id="fp-open-burn-3d" class="btn amber" type="button">🧊 View 3D Burn Lens on Truck</button>
        </div>
      </div>

      <div class="card">
        <div style="font-weight:800;font-size:13.5px;">Top Fast-Movers</div>
        ${!hot.length ? '<div class="panel-sub">No pulls logged yet — use <b>🔧 Job Pull</b> or <b>🎙️ Voice</b> ("Used 2 of 11730") and fast-movers will rank here automatically!</div>' : hot.slice(0, 20).map((x) => `
          <div class="item-row">
            <div class="item-info">
              <div class="item-title">${esc(x.it.desc)}</div>
              <div class="item-meta">
                <span class="badge truck">${esc(x.it.location)}</span>
                <span>#${esc(x.it.no)}</span>
                <span class="badge warn">🔥 ${x.totalQty} pulled (${x.pulls}×)</span>
                <span>On Hand: <b>${x.cur ?? '—'}</b></span>
              </div>
            </div>
            <button class="btn sm" data-burn-loc="${esc(x.it.location)}" data-no="${esc(x.it.no)}">📍 3D</button>
          </div>
        `).join('')}
      </div>

      <div class="card">
        <div style="font-weight:800;font-size:13.5px;">Quiet / Untouched Stock (${quiet.length} parts)</div>
        <div class="panel-sub">Stocked items with zero recent pulls — candidates for lower drawers or slimming down.</div>
        ${quiet.slice(0, 20).map((x) => `
          <div class="item-row">
            <div class="item-info">
              <div class="item-title">${esc(x.it.desc)}</div>
              <div class="item-meta">
                <span class="badge truck">${esc(x.it.location)}</span>
                <span>#${esc(x.it.no)}</span>
                <span>Qty: <b>${x.cur}</b></span>
              </div>
            </div>
            <button class="btn sm" data-burn-loc="${esc(x.it.location)}" data-no="${esc(x.it.no)}">📍 3D</button>
          </div>
        `).join('')}
      </div>
    `;

    const b3d = body.querySelector('#fp-open-burn-3d');
    if (b3d) b3d.onclick = () => activateBurnLens();
    body.querySelectorAll('[data-burn-loc]').forEach((b) => {
      b.onclick = () => jumpToItem('truck', b.dataset.no, b.dataset.burnLoc);
    });
  }

  function renderQrTab(body, { catalog }) {
    const labels = buildQrLabelList(uiState.qrScope, catalog);
    body.innerHTML = `
      <div class="card">
        <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:8px;">
          <div>
            <div style="font-weight:800;font-size:14.5px;">🏷️ Printable Physical Drawer &amp; Bin QR Stickers</div>
            <div class="panel-sub">Stick these right onto your physical truck drawers or Shop 133 units. Point your <b>iPhone Camera</b> (or VIC Pro Scanner) at any sticker to jump straight to that exact drawer!</div>
          </div>
          <button id="fp-qr-print" class="btn primary" type="button">🖨️ Print / Save PDF (${labels.length} labels)</button>
        </div>
        <div class="chip-row" style="margin-top:4px;">
          ${[
            ['all', 'All Truck Drawers & Closet'],
            ['cabA', 'Cabinet A'],
            ['cabB', 'Cabinet B'],
            ['cabC', 'Cabinet C'],
            ['closet', 'Closet & Trays'],
            ['shop_units', 'Shop 133 Units (U1–U20)']
          ].map(([k, lbl]) => `<button class="chip ${uiState.qrScope === k ? 'active' : ''}" data-qr-scope="${k}">${lbl}</button>`).join('')}
        </div>
        <div class="chip-row">
          <button class="chip ${uiState.qrFormat === 'avery' ? 'active' : ''}" data-qr-fmt="avery">Avery 5160 / Letter Sheet (3-col)</button>
          <button class="chip ${uiState.qrFormat === 'thermal' ? 'active' : ''}" data-qr-fmt="thermal">Thermal Roll (2.25×1.25")</button>
        </div>
      </div>

      <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:10px;">
        ${labels.map((lb) => `
          <div class="card" style="flex-direction:row;align-items:center;gap:10px;padding:10px;background:#fff;color:#0f172a;">
            <div style="width:68px;height:68px;flex:none;">${makeQrSvg(lb.url, 3)}</div>
            <div style="min-width:0;flex:1;">
              <div style="font-size:16px;font-weight:900;line-height:1.1;">${esc(lb.code)}</div>
              <div style="font-size:11px;font-weight:700;color:#334155;margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(lb.title)}</div>
              <div style="font-size:10px;color:#64748b;margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(lb.sub)}</div>
            </div>
          </div>
        `).join('')}
      </div>
    `;

    body.querySelectorAll('[data-qr-scope]').forEach((b) => {
      b.onclick = () => { uiState.qrScope = b.dataset.qrScope; renderQrTab(body, { catalog }); };
    });
    body.querySelectorAll('[data-qr-fmt]').forEach((b) => {
      b.onclick = () => { uiState.qrFormat = b.dataset.qrFormat; renderQrTab(body, { catalog }); };
    });
    body.querySelector('#fp-qr-print').onclick = () => printQrLabels(uiState.qrScope, uiState.qrFormat, catalog);
  }

  function renderGuidedAuditCard(container, { catalog, effectiveTruckQty, applyTruckQty, toast, rerender, jumpToItem }) {
    const truckItems = (catalog.truck || []).filter(isRealTruckItem);
    const scopeItems = truckItems.filter((it) => {
      if (uiState.guidedScope === 'cabA') return /^A\d/.test(it.location);
      if (uiState.guidedScope === 'cabB') return /^B\d/.test(it.location);
      if (uiState.guidedScope === 'cabC') return /^C\d/.test(it.location);
      if (uiState.guidedScope === 'closet') return /^(CL|T)\d/.test(it.location);
      return true;
    }).sort((a, b) => String(a.location).localeCompare(String(b.location)));

    if (!uiState.guidedActive) {
      container.innerHTML = `
        <div class="card" style="border-color:rgba(56,189,248,.45);">
          <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:8px;">
            <div>
              <div style="font-weight:800;font-size:14.5px;">⚡ Guided Cabinet Audit (One-by-One)</div>
              <div class="panel-sub">Walk through each drawer with giant ✓ Match / −1 / +1 buttons and automatic variance tracking.</div>
            </div>
            <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;">
              <select id="fp-ga-scope" class="select" style="width:auto;padding:6px 10px;font-size:12px;">
                <option value="cabA" ${uiState.guidedScope === 'cabA' ? 'selected' : ''}>Audit Cabinet A</option>
                <option value="cabB" ${uiState.guidedScope === 'cabB' ? 'selected' : ''}>Audit Cabinet B</option>
                <option value="cabC" ${uiState.guidedScope === 'cabC' ? 'selected' : ''}>Audit Cabinet C</option>
                <option value="closet" ${uiState.guidedScope === 'closet' ? 'selected' : ''}>Audit Closet &amp; Trays</option>
                <option value="all" ${uiState.guidedScope === 'all' ? 'selected' : ''}>Audit Full Truck</option>
              </select>
              <button id="fp-ga-start" class="btn primary sm" type="button">▶ Start Guided Audit</button>
            </div>
          </div>
        </div>`;
      container.querySelector('#fp-ga-scope').onchange = (e) => { uiState.guidedScope = e.target.value; };
      container.querySelector('#fp-ga-start').onclick = () => {
        uiState.guidedActive = true;
        uiState.guidedIdx = 0;
        uiState.guidedCounts = {};
        rerender();
      };
      return;
    }

    const total = scopeItems.length;
    const idx = Math.max(0, Math.min(total - 1, uiState.guidedIdx));
    const it = scopeItems[idx];
    const doneCount = Object.keys(uiState.guidedCounts).length;
    const curExpected = it ? (Number(effectiveTruckQty(it)) || 0) : 0;
    const curEntered = it && uiState.guidedCounts[it.no] !== undefined ? uiState.guidedCounts[it.no] : curExpected;

    container.innerHTML = `
      <div class="card" style="border-color:rgba(16,185,129,.65);background:linear-gradient(180deg,rgba(15,23,42,.95),rgba(17,28,45,.95));">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
          <div>
            <span class="badge shop">GUIDED AUDIT · ${idx + 1} OF ${total}</span>
            <span class="panel-sub" style="margin-left:6px;">${doneCount} verified</span>
          </div>
          <div style="display:flex;gap:6px;">
            <button id="fp-ga-apply" class="btn sm green" type="button" ${doneCount ? '' : 'disabled'}>💾 Apply ${doneCount} Verified</button>
            <button id="fp-ga-exit" class="btn sm" type="button">✕ Exit</button>
          </div>
        </div>

        ${it ? `
          <div style="display:flex;gap:12px;align-items:center;flex-wrap:wrap;margin-top:4px;">
            ${it.photo ? `<img src="${esc(it.photo)}" class="thumb" style="width:76px;height:76px;" onerror="this.style.display='none'" />` : '<div class="thumb-empty" style="width:76px;height:76px;">📦</div>'}
            <div style="flex:1;min-width:180px;">
              <div style="font-size:15px;font-weight:800;">${esc(it.desc)}</div>
              <div class="item-meta" style="margin-top:4px;">
                <span class="badge truck" style="font-size:12px;">${esc(it.location)}</span>
                <span>#${esc(it.no)}</span>
                ${it.sap ? `<span>SAP ${esc(it.sap)}</span>` : ''}
                <span>System Qty: <b>${curExpected}</b></span>
              </div>
            </div>
          </div>

          <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-top:6px;">
            <button id="fp-ga-match" class="btn green" type="button" style="flex:1;min-width:140px;font-size:14px;">✓ Match (${curExpected})</button>
            <button id="fp-ga-minus" class="btn" type="button" style="font-size:16px;padding:8px 16px;">−</button>
            <input id="fp-ga-val" class="input" type="number" min="0" value="${curEntered}" style="width:78px;text-align:center;font-weight:800;font-size:16px;" />
            <button id="fp-ga-plus" class="btn" type="button" style="font-size:16px;padding:8px 16px;">+</button>
            <button id="fp-ga-save-next" class="btn primary" type="button">Save &amp; Next →</button>
          </div>
          <div style="display:flex;justify-content:space-between;margin-top:4px;">
            <button id="fp-ga-prev" class="btn sm" type="button" ${idx === 0 ? 'disabled' : ''}>◀ Prev</button>
            <button id="fp-ga-3d" class="btn sm" type="button">📍 Show ${esc(it.location)} in 3D</button>
            <button id="fp-ga-next" class="btn sm" type="button" ${idx >= total - 1 ? 'disabled' : ''}>Skip ▶</button>
          </div>
        ` : '<div class="empty">No parts in this scope.</div>'}
      </div>`;

    container.querySelector('#fp-ga-exit').onclick = () => { uiState.guidedActive = false; rerender(); };
    if (it) {
      const valIn = container.querySelector('#fp-ga-val');
      container.querySelector('#fp-ga-minus').onclick = () => { valIn.value = Math.max(0, (Number(valIn.value) || 0) - 1); };
      container.querySelector('#fp-ga-plus').onclick = () => { valIn.value = (Number(valIn.value) || 0) + 1; };
      container.querySelector('#fp-ga-match').onclick = () => {
        uiState.guidedCounts[it.no] = curExpected;
        if (idx < total - 1) uiState.guidedIdx = idx + 1;
        else toast('Reached end of audit — tap Apply Verified!');
        rerender();
      };
      container.querySelector('#fp-ga-save-next').onclick = () => {
        uiState.guidedCounts[it.no] = Math.max(0, Math.round(Number(valIn.value) || 0));
        if (idx < total - 1) uiState.guidedIdx = idx + 1;
        else toast('Reached end of audit — tap Apply Verified!');
        rerender();
      };
      container.querySelector('#fp-ga-prev').onclick = () => { uiState.guidedIdx = Math.max(0, idx - 1); rerender(); };
      container.querySelector('#fp-ga-next').onclick = () => { uiState.guidedIdx = Math.min(total - 1, idx + 1); rerender(); };
      container.querySelector('#fp-ga-3d').onclick = () => jumpToItem('truck', it.no, it.location);
    }
    container.querySelector('#fp-ga-apply').onclick = () => {
      let changed = 0;
      Object.entries(uiState.guidedCounts).forEach(([no, counted]) => {
        const item = truckItems.find((x) => x.no === no);
        if (!item) return;
        const prev = Number(effectiveTruckQty(item)) || 0;
        if (counted !== prev) {
          applyTruckQty(item, counted, 'Guided Cabinet Audit');
          changed++;
        }
      });
      if (window.VICCloud) {
        window.VICCloud.logActivity({
          action: 'count',
          space: 'truck',
          description: `Guided Audit (${uiState.guidedScope}): ${doneCount} verified, ${changed} updated`
        });
      }
      uiState.guidedActive = false;
      toast(`✅ Audit saved! ${doneCount} verified (${changed} counts updated).`);
      rerender();
    };
  }

  window.VICFieldPro = {
    getUsageMap,
    recordUsage,
    getPartUsage,
    getParMap,
    getPar,
    setPar,
    autoQueueBelowPar,
    getActiveJob,
    startJob,
    pullPartForJob,
    closeActiveJob,
    parseVoiceCommand,
    findBestItem,
    speak,
    openVoiceModal,
    renderParTab,
    renderJobTab,
    renderBurnTab,
    renderQrTab,
    renderGuidedAuditCard
  };
})();
