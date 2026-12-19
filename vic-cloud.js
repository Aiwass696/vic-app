/* VIC Pro Cloud Sync & Offline Queue Engine (Supabase + Private Storage + Realtime) */
(function () {
  const SUPABASE_URL = 'https://wubxcwnadxaybacuscgv.supabase.co';
  const SUPABASE_KEY = 'sb_publishable_oiW7SK-1t7Jmt2ZFITZXqw__PSlfRK3';

  const LS = {
    RESTOCK: 'vic_pro_restock_v1',
    ACTIVITY: 'vic_pro_activity_v1',
    FORMS: 'vic_pro_forms_v1',
    QUEUE: 'vic_pro_offline_queue_v1',
    SHOP_QTY: 'vic_pro_shop133_qty_v1',
    TRUCK_QTY: 'vic_pro_truck_qty_v1',
    SLOC_META: 'vic_pro_sloc_meta_v1',
    LAST_SYNC: 'vic_pro_last_sync_v1',
    DEVICE: 'vic_pro_device_label_v1',
    CUSTOM_PHOTOS: 'vic_pro_custom_photos_meta_v1'
  };

  function getDeviceLabel() {
    let d = localStorage.getItem(LS.DEVICE);
    if (!d) {
      const ua = navigator.userAgent || '';
      if (/iPhone/i.test(ua)) d = 'iPhone';
      else if (/iPad/i.test(ua)) d = 'iPad';
      else if (/Mac/i.test(ua)) d = 'Mac';
      else d = 'Browser';
      d += ' · ' + Math.random().toString(36).slice(2, 6).toUpperCase();
      localStorage.setItem(LS.DEVICE, d);
    }
    return d;
  }

  function loadJSON(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (_) {
      return fallback;
    }
  }

  function saveJSON(key, val) {
    try {
      localStorage.setItem(key, JSON.stringify(val));
    } catch (_) {}
  }

  function uid() {
    return (crypto && crypto.randomUUID)
      ? crypto.randomUUID()
      : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
          const r = (Math.random() * 16) | 0;
          return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
        });
  }

  // Convert data URL to Blob for private Storage upload
  function dataUrlToBlob(dataUrl) {
    const parts = dataUrl.split(',');
    const mime = (parts[0].match(/:(.*?);/) || [])[1] || 'image/jpeg';
    const bin = atob(parts[1]);
    const arr = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
    return new Blob([arr], { type: mime });
  }

  function blobToDataUrl(blob) {
    return new Promise((resolve, reject) => {
      const fr = new FileReader();
      fr.onload = () => resolve(fr.result);
      fr.onerror = () => reject(fr.error);
      fr.readAsDataURL(blob);
    });
  }

  const listeners = new Set();
  function emit(event, detail) {
    listeners.forEach((fn) => {
      try { fn(event, detail); } catch (_) {}
    });
  }

  const state = {
    client: null,
    user: null,
    syncing: false,
    online: navigator.onLine,
    lastSync: localStorage.getItem(LS.LAST_SYNC) || null,
    statusText: 'Local Mode',
    statusTone: 'slate', // green | blue | amber | slate | red
    realtimeChannel: null,
    restock: loadJSON(LS.RESTOCK, []),
    activity: loadJSON(LS.ACTIVITY, []),
    forms: loadJSON(LS.FORMS, []),
    shopQtyOverrides: loadJSON(LS.SHOP_QTY, {}),
    truckQtyOverrides: loadJSON(LS.TRUCK_QTY, {}),
    slocMeta: loadJSON(LS.SLOC_META, { date: '2026-12-19', source: 'December_19_Accurate.xlsx' }),
    queue: loadJSON(LS.QUEUE, [])
  };

  function setStatus(text, tone) {
    state.statusText = text;
    state.statusTone = tone;
    emit('status', { text, tone, online: state.online, queueCount: state.queue.length, user: state.user, lastSync: state.lastSync });
  }

  function initClient() {
    if (state.client) return state.client;
    if (!window.supabase || typeof window.supabase.createClient !== 'function') {
      setStatus('Offline SDK missing', 'amber');
      return null;
    }
    state.client = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true
      }
    });
    state.client.auth.onAuthStateChange(async (_event, session) => {
      state.user = session ? session.user : null;
      emit('auth', state.user);
      if (state.user) {
        setStatus('Connected · Syncing…', 'blue');
        subscribeRealtime();
        await syncAll();
      } else {
        unsubscribeRealtime();
        setStatus(state.online ? 'Sign in to sync' : 'Offline · Local', 'slate');
      }
    });
    return state.client;
  }

  async function boot() {
    const sb = initClient();
    window.addEventListener('online', () => {
      state.online = true;
      if (state.user) flushQueue().then(() => syncAll());
      else setStatus('Sign in to sync', 'slate');
    });
    window.addEventListener('offline', () => {
      state.online = false;
      setStatus(`Offline${state.queue.length ? ` · ${state.queue.length} queued` : ''}`, 'amber');
    });

    if (!sb) return;
    try {
      const { data } = await sb.auth.getSession();
      state.user = data && data.session ? data.session.user : null;
      emit('auth', state.user);
      if (state.user) {
        if (state.online) {
          subscribeRealtime();
          await syncAll();
        } else {
          setStatus(`Offline${state.queue.length ? ` · ${state.queue.length} queued` : ''}`, 'amber');
        }
      } else {
        setStatus(state.online ? 'Sign in to sync' : 'Offline · Local', 'slate');
      }
    } catch (_) {
      setStatus('Offline · Local', 'amber');
    }
  }

  async function signIn(email, password) {
    const sb = initClient();
    if (!sb) throw new Error('Supabase client unavailable');
    const { data, error } = await sb.auth.signInWithPassword({ email: email.trim(), password });
    if (error) throw error;
    state.user = data.user;
    emit('auth', state.user);
    return data.user;
  }

  async function signUp(email, password) {
    const sb = initClient();
    if (!sb) throw new Error('Supabase client unavailable');
    const { data, error } = await sb.auth.signUp({ email: email.trim(), password });
    if (error) throw error;
    return data;
  }

  async function signOut() {
    const sb = initClient();
    if (sb) await sb.auth.signOut();
    unsubscribeRealtime();
    state.user = null;
    emit('auth', null);
    setStatus('Sign in to sync', 'slate');
  }

  // ---------------- Offline Write Queue ----------------
  function enqueue(op) {
    const item = { id: uid(), ts: Date.now(), ...op };
    state.queue.push(item);
    saveJSON(LS.QUEUE, state.queue);
    if (state.online && state.user) {
      flushQueue();
    } else if (!state.online) {
      setStatus(`Offline · ${state.queue.length} queued`, 'amber');
    }
  }

  async function flushQueue() {
    if (!state.user || !state.online || !state.client || !state.queue.length) return;
    setStatus(`Syncing (${state.queue.length})…`, 'blue');
    const remaining = [];
    for (const op of state.queue) {
      try {
        await executeOp(op);
      } catch (err) {
        console.warn('[VIC Cloud] Queue op deferred:', op.kind, err);
        remaining.push(op);
      }
    }
    state.queue = remaining;
    saveJSON(LS.QUEUE, state.queue);
    if (!remaining.length) {
      markSynced();
    } else {
      setStatus(`Sync partial · ${remaining.length} queued`, 'amber');
    }
  }

  async function executeOp(op) {
    const sb = state.client;
    const uidVal = state.user.id;
    if (op.kind === 'restock_upsert') {
      const row = { ...op.row, user_id: uidVal };
      const { error } = await sb.from('vic_restock_queue').upsert(row, { onConflict: 'id' });
      if (error) throw error;
    } else if (op.kind === 'activity_insert') {
      const row = { ...op.row, user_id: uidVal };
      const { error } = await sb.from('vic_activity_log').upsert(row, { onConflict: 'id' });
      if (error) throw error;
    } else if (op.kind === 'form_upsert') {
      const row = { ...op.row, user_id: uidVal };
      const { error } = await sb.from('vic_forms').upsert(row, { onConflict: 'id' });
      if (error) throw error;
    } else if (op.kind === 'snapshot_upsert') {
      const { error } = await sb.from('vic_state_snapshots').upsert(
        {
          user_id: uidVal,
          space: op.space,
          device_label: getDeviceLabel(),
          schema_version: 2,
          payload: op.payload
        },
        { onConflict: 'user_id,space' }
      );
      if (error) throw error;
    } else if (op.kind === 'photo_upload') {
      const safeKey = String(op.photoKey).replace(/[^A-Za-z0-9._:-]+/g, '_');
      const path = `${uidVal}/${op.space}/${safeKey}.jpg`;
      const blob = dataUrlToBlob(op.dataUrl);
      const { error: upErr } = await sb.storage.from('vic-photos').upload(path, blob, {
        upsert: true,
        contentType: blob.type || 'image/jpeg'
      });
      if (upErr) throw upErr;
      const { error: metaErr } = await sb.from('vic_photos').upsert(
        { user_id: uidVal, space: op.space, photo_key: op.photoKey, storage_path: path },
        { onConflict: 'user_id,space,photo_key' }
      );
      if (metaErr) throw metaErr;
    }
  }

  function markSynced() {
    state.lastSync = new Date().toISOString();
    localStorage.setItem(LS.LAST_SYNC, state.lastSync);
    setStatus('Cloud Synced', 'green');
  }

  // ---------------- Domain Actions (Local-First + Cloud) ----------------
  function addRestockItem(item) {
    const existing = state.restock.find(
      (r) => r.part_number === item.part_number && (r.status === 'needed' || r.status === 'picked')
    );
    const now = new Date().toISOString();
    if (existing) {
      existing.qty_needed = (Number(existing.qty_needed) || 1) + (Number(item.qty_needed) || 1);
      if (item.priority === 'urgent') existing.priority = 'urgent';
      if (item.notes) existing.notes = item.notes;
      existing.updated_at = now;
      saveJSON(LS.RESTOCK, state.restock);
      enqueue({ kind: 'restock_upsert', row: existing });
      emit('restock', state.restock);
      return existing;
    }
    const row = {
      id: uid(),
      part_number: String(item.part_number || ''),
      description: String(item.description || ''),
      from_space: item.from_space || 'shop133',
      from_location: item.from_location || '',
      to_space: item.to_space || 'truck',
      to_location: item.to_location || '',
      qty_needed: Math.max(1, Number(item.qty_needed) || 1),
      qty_picked: 0,
      status: 'needed',
      priority: item.priority === 'urgent' ? 'urgent' : 'normal',
      notes: item.notes || '',
      created_at: now,
      updated_at: now
    };
    state.restock.unshift(row);
    saveJSON(LS.RESTOCK, state.restock);
    enqueue({ kind: 'restock_upsert', row });
    logActivity({
      action: 'restock',
      space: 'truck',
      part_number: row.part_number,
      description: `Queued restock (×${row.qty_needed}): ${row.description}`,
      qty_delta: 0,
      from_location: row.from_location,
      to_location: row.to_location
    });
    emit('restock', state.restock);
    return row;
  }

  function updateRestockItem(id, patch) {
    const row = state.restock.find((r) => r.id === id);
    if (!row) return null;
    Object.assign(row, patch, { updated_at: new Date().toISOString() });
    saveJSON(LS.RESTOCK, state.restock);
    enqueue({ kind: 'restock_upsert', row });
    emit('restock', state.restock);
    return row;
  }

  function completeTransfer(id) {
    const row = state.restock.find((r) => r.id === id);
    if (!row) return null;
    const qty = Math.max(1, Number(row.qty_needed) || 1);
    row.qty_picked = qty;
    row.status = 'transferred';
    row.updated_at = new Date().toISOString();
    saveJSON(LS.RESTOCK, state.restock);
    enqueue({ kind: 'restock_upsert', row });

    // Adjust local Shop 133 override delta
    if (row.from_space === 'shop133' && row.part_number) {
      const curDelta = Number(state.shopQtyOverrides[row.part_number] || 0);
      state.shopQtyOverrides[row.part_number] = curDelta - qty;
      saveJSON(LS.SHOP_QTY, state.shopQtyOverrides);
      pushGlobalSnapshot();
    }

    logActivity({
      action: 'transfer',
      space: 'shop133',
      part_number: row.part_number,
      description: `Transferred ×${qty} Shop 133 → Truck (${row.to_location || 'Truck'}): ${row.description}`,
      qty_delta: -qty,
      from_location: row.from_location || 'Shop 133',
      to_location: row.to_location || 'Truck'
    });
    emit('restock', state.restock);
    emit('shopQty', state.shopQtyOverrides);
    return row;
  }

  function logActivity(entry) {
    const row = {
      id: uid(),
      action: entry.action || 'edit',
      space: entry.space || 'truck',
      part_number: String(entry.part_number || ''),
      description: String(entry.description || ''),
      qty_delta: Number(entry.qty_delta || 0),
      from_location: String(entry.from_location || ''),
      to_location: String(entry.to_location || ''),
      account_name: String(entry.account_name || ''),
      device_label: getDeviceLabel(),
      details: entry.details || {},
      created_at: new Date().toISOString()
    };
    state.activity.unshift(row);
    if (state.activity.length > 500) state.activity.length = 500;
    saveJSON(LS.ACTIVITY, state.activity);
    enqueue({ kind: 'activity_insert', row });
    emit('activity', state.activity);
    return row;
  }

  function saveFormRecord(form) {
    const now = new Date().toISOString();
    const row = {
      id: form.id || uid(),
      form_type: form.form_type,
      account_name: String(form.account_name || ''),
      form_date: form.form_date || now.slice(0, 10),
      equipment_work: String(form.equipment_work || ''),
      status: form.status || 'open',
      payload: form.payload || {},
      created_at: form.created_at || now,
      updated_at: now
    };
    const idx = state.forms.findIndex((f) => f.id === row.id);
    if (idx >= 0) state.forms[idx] = row;
    else state.forms.unshift(row);
    saveJSON(LS.FORMS, state.forms);
    enqueue({ kind: 'form_upsert', row });
    logActivity({
      action: row.form_type === 'cycle_count' ? 'count' : row.form_type,
      space: 'truck',
      part_number: (row.payload && row.payload.part_number) || '',
      description: `${row.form_type.replace('_', ' ').toUpperCase()} — ${row.account_name || row.equipment_work || 'Saved'}`,
      account_name: row.account_name,
      details: row.payload
    });
    emit('forms', state.forms);
    return row;
  }

  function pushGlobalSnapshot() {
    enqueue({
      kind: 'snapshot_upsert',
      space: 'global',
      payload: {
        shopQtyOverrides: state.shopQtyOverrides,
        truckQtyOverrides: state.truckQtyOverrides,
        slocMeta: state.slocMeta,
        updatedAt: new Date().toISOString()
      }
    });
  }

  function applySlocCounts(space, updates, metaInfo) {
    // updates: Array<{ key, sap, old, qty, desc, location }>
    const now = new Date().toISOString();
    if (space === 'truck') {
      for (const u of updates) {
        if (u.qty === null || u.qty === undefined) continue;
        if (u.sap) state.truckQtyOverrides[u.sap] = u.qty;
        if (u.old) state.truckQtyOverrides[u.old] = u.qty;
        if (u.key) state.truckQtyOverrides[u.key] = u.qty;
      }
      saveJSON(LS.TRUCK_QTY, state.truckQtyOverrides);
      state.slocMeta = {
        date: (metaInfo && metaInfo.date) || now.slice(0, 10),
        source: (metaInfo && metaInfo.source) || 'SLOC Import',
        updatedCount: updates.length
      };
      saveJSON(LS.SLOC_META, state.slocMeta);
      emit('truckQty', { overrides: state.truckQtyOverrides, slocMeta: state.slocMeta });
    } else {
      for (const u of updates) {
        if (u.qty === null || u.qty === undefined || u.baseQty === undefined) continue;
        state.shopQtyOverrides[u.key] = u.qty - u.baseQty;
      }
      saveJSON(LS.SHOP_QTY, state.shopQtyOverrides);
      emit('shopQty', state.shopQtyOverrides);
    }
    pushGlobalSnapshot();
    logActivity({
      action: 'count',
      space,
      description: `SLOC Count Import (${updates.length} parts updated from ${(metaInfo && metaInfo.source) || 'file'})`,
      details: { count: updates.length, source: metaInfo && metaInfo.source }
    });
  }

  function pushSpaceSnapshot(space, payload) {
    enqueue({ kind: 'snapshot_upsert', space, payload });
  }

  function uploadCustomPhoto(space, photoKey, dataUrl) {
    if (!dataUrl || !String(dataUrl).startsWith('data:image/')) return;
    enqueue({ kind: 'photo_upload', space, photoKey, dataUrl });
    logActivity({
      action: 'photo',
      space,
      part_number: photoKey,
      description: `Captured & synced photo for ${photoKey} (${space})`
    });
  }

  // ---------------- Full Bidirectional Sync ----------------
  async function syncAll() {
    if (!state.user || !state.online || !state.client || state.syncing) return;
    state.syncing = true;
    setStatus('Syncing…', 'blue');
    try {
      await flushQueue();
      const sb = state.client;

      const [rRes, aRes, fRes, sRes, pRes] = await Promise.all([
        sb.from('vic_restock_queue').select('*').order('created_at', { ascending: false }).limit(200),
        sb.from('vic_activity_log').select('*').order('created_at', { ascending: false }).limit(250),
        sb.from('vic_forms').select('*').order('created_at', { ascending: false }).limit(150),
        sb.from('vic_state_snapshots').select('*'),
        sb.from('vic_photos').select('*')
      ]);

      if (!rRes.error && rRes.data) {
        state.restock = mergeById(state.restock, rRes.data);
        saveJSON(LS.RESTOCK, state.restock);
        emit('restock', state.restock);
      }
      if (!aRes.error && aRes.data) {
        state.activity = mergeById(state.activity, aRes.data).slice(0, 500);
        saveJSON(LS.ACTIVITY, state.activity);
        emit('activity', state.activity);
      }
      if (!fRes.error && fRes.data) {
        state.forms = mergeById(state.forms, fRes.data);
        saveJSON(LS.FORMS, state.forms);
        emit('forms', state.forms);
      }
      if (!sRes.error && sRes.data) {
        for (const snap of sRes.data) {
          if (snap.space === 'global' && snap.payload) {
            if (snap.payload.shopQtyOverrides) {
              state.shopQtyOverrides = { ...snap.payload.shopQtyOverrides, ...state.shopQtyOverrides };
              saveJSON(LS.SHOP_QTY, state.shopQtyOverrides);
              emit('shopQty', state.shopQtyOverrides);
            }
            if (snap.payload.truckQtyOverrides) {
              state.truckQtyOverrides = { ...snap.payload.truckQtyOverrides, ...state.truckQtyOverrides };
              saveJSON(LS.TRUCK_QTY, state.truckQtyOverrides);
              if (snap.payload.slocMeta) {
                state.slocMeta = snap.payload.slocMeta;
                saveJSON(LS.SLOC_META, state.slocMeta);
              }
              emit('truckQty', { overrides: state.truckQtyOverrides, slocMeta: state.slocMeta });
            }
          } else if (snap.space === 'truck' && snap.payload) {
            emit('remoteSnapshot', snap);
          }
        }
      }
      if (!pRes.error && pRes.data && pRes.data.length) {
        await pullMissingCloudPhotos(pRes.data);
      }

      markSynced();
    } catch (err) {
      console.warn('[VIC Cloud] Sync error:', err);
      setStatus('Sync paused · Retry', 'amber');
    } finally {
      state.syncing = false;
    }
  }

  function mergeById(localArr, remoteArr) {
    const map = new Map();
    for (const item of localArr || []) map.set(item.id, item);
    for (const item of remoteArr || []) {
      const prev = map.get(item.id);
      if (!prev || String(item.updated_at || item.created_at || '') >= String(prev.updated_at || prev.created_at || '')) {
        map.set(item.id, item);
      }
    }
    return Array.from(map.values()).sort((a, b) =>
      String(b.created_at || b.updated_at || '').localeCompare(String(a.created_at || a.updated_at || ''))
    );
  }

  async function pullMissingCloudPhotos(metaRows) {
    const cachedMeta = loadJSON(LS.CUSTOM_PHOTOS, {});
    for (const row of metaRows) {
      const k = `${row.space}:${row.photo_key}`;
      if (cachedMeta[k] && cachedMeta[k] >= row.updated_at) continue;
      try {
        const { data, error } = await state.client.storage.from('vic-photos').download(row.storage_path);
        if (error || !data) continue;
        const dataUrl = await blobToDataUrl(data);
        cachedMeta[k] = row.updated_at;
        saveJSON(LS.CUSTOM_PHOTOS, cachedMeta);
        emit('remotePhoto', { space: row.space, photoKey: row.photo_key, dataUrl });
      } catch (_) {}
    }
  }

  function subscribeRealtime() {
    if (!state.client || !state.user || state.realtimeChannel) return;
    state.realtimeChannel = state.client
      .channel('vic-live-sync')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'vic_restock_queue' }, () => syncAll())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'vic_activity_log' }, () => syncAll())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'vic_photos' }, () => syncAll())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'vic_state_snapshots' }, () => syncAll())
      .subscribe();
  }

  function unsubscribeRealtime() {
    if (state.realtimeChannel && state.client) {
      try { state.client.removeChannel(state.realtimeChannel); } catch (_) {}
    }
    state.realtimeChannel = null;
  }

  window.VICCloud = {
    boot,
    signIn,
    signUp,
    signOut,
    syncAll,
    flushQueue,
    addRestockItem,
    updateRestockItem,
    completeTransfer,
    logActivity,
    saveFormRecord,
    applySlocCounts,
    pushSpaceSnapshot,
    uploadCustomPhoto,
    getDeviceLabel,
    getState: () => state,
    on: (fn) => { listeners.add(fn); return () => listeners.delete(fn); }
  };
})();
