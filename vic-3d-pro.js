/* VIC Pro 3D Engine — Procedural PBR Textures, Offline iOS Barcode Scanner (ZXing + BarcodeDetector), GLB/LiDAR Loader & Restock/HeatMap Helpers */
(function () {
  'use strict';

  const RESTOCK_LS_KEY = 'vic_pro_restock_v1';

  function normCode(v) {
    return String(v || '').replace(/[\s\-]/g, '').toLowerCase();
  }

  function playScanBeep() {
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      const ctx = new AC();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(1180, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(1760, ctx.currentTime + 0.08);
      gain.gain.setValueAtTime(0.14, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.14);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.15);
      setTimeout(() => { try { ctx.close(); } catch (_) {} }, 250);
    } catch (_) {}
    try { if (navigator.vibrate) navigator.vibrate(45); } catch (_) {}
  }

  // =========================================================================
  // 1. PROCEDURAL PBR TEXTURES & STUDIO ENVIRONMENT MAPS (100% OFFLINE)
  // =========================================================================
  function createDiamondPlateTextures(repeatX, repeatY) {
    const size = 256;
    const colorCanvas = document.createElement('canvas');
    const bumpCanvas = document.createElement('canvas');
    colorCanvas.width = bumpCanvas.width = size;
    colorCanvas.height = bumpCanvas.height = size;
    const cg = colorCanvas.getContext('2d');
    const bg = bumpCanvas.getContext('2d');

    // Brushed metallic base
    cg.fillStyle = '#3c4552';
    cg.fillRect(0, 0, size, size);
    bg.fillStyle = '#404040';
    bg.fillRect(0, 0, size, size);

    // Subtle metallic grain
    for (let y = 0; y < size; y += 2) {
      const v = 56 + ((y * 17) % 14);
      cg.fillStyle = `rgba(${v},${v + 8},${v + 16},0.22)`;
      cg.fillRect(0, y, size, 1);
    }

    const drawTread = (ctx, x, y, rot, fill, stroke) => {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(rot);
      ctx.beginPath();
      ctx.moveTo(-14, 0);
      ctx.quadraticCurveTo(0, -6.5, 14, 0);
      ctx.quadraticCurveTo(0, 6.5, -14, 0);
      ctx.closePath();
      ctx.fillStyle = fill;
      ctx.fill();
      if (stroke) {
        ctx.strokeStyle = stroke;
        ctx.lineWidth = 1.2;
        ctx.stroke();
      }
      ctx.restore();
    };

    const step = 64;
    for (let gx = 0; gx < size; gx += step) {
      for (let gy = 0; gy < size; gy += step) {
        const alt = ((gx / step) + (gy / step)) % 2 === 0;
        const rot = alt ? Math.PI / 4 : -Math.PI / 4;
        const cx = gx + step / 2;
        const cy = gy + step / 2;
        drawTread(cg, cx, cy, rot, '#7b8796', '#a8b5c4');
        drawTread(bg, cx, cy, rot, '#f0f0f0', '#909090');
      }
    }

    const colorTex = new THREE.CanvasTexture(colorCanvas);
    const bumpTex = new THREE.CanvasTexture(bumpCanvas);
    [colorTex, bumpTex].forEach((t) => {
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.repeat.set(repeatX || 6, repeatY || 12);
      t.anisotropy = 8;
    });
    return { map: colorTex, bumpMap: bumpTex };
  }

  function createShopEpoxyFloorTextures(repeatX, repeatY) {
    const size = 512;
    const colorCanvas = document.createElement('canvas');
    const bumpCanvas = document.createElement('canvas');
    colorCanvas.width = bumpCanvas.width = size;
    colorCanvas.height = bumpCanvas.height = size;
    const cg = colorCanvas.getContext('2d');
    const bg = bumpCanvas.getContext('2d');

    cg.fillStyle = '#2b3440';
    cg.fillRect(0, 0, size, size);
    bg.fillStyle = '#808080';
    bg.fillRect(0, 0, size, size);

    // Concrete/epoxy speckled aggregate
    let seed = 1337;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };
    for (let i = 0; i < 4200; i++) {
      const x = rand() * size;
      const y = rand() * size;
      const r = 0.8 + rand() * 2.2;
      const light = rand() > 0.5;
      cg.fillStyle = light ? 'rgba(180,196,214,0.08)' : 'rgba(10,15,22,0.12)';
      cg.fillRect(x, y, r, r);
      bg.fillStyle = light ? 'rgba(200,200,200,0.12)' : 'rgba(60,60,60,0.14)';
      bg.fillRect(x, y, r, r);
    }

    // Subtle concrete control joints
    cg.strokeStyle = 'rgba(15,23,34,0.55)';
    cg.lineWidth = 3;
    cg.strokeRect(1.5, 1.5, size - 3, size - 3);
    bg.strokeStyle = '#303030';
    bg.lineWidth = 4;
    bg.strokeRect(2, 2, size - 4, size - 4);

    // Subtle sheen highlight bands
    const grad = cg.createLinearGradient(0, 0, size, size);
    grad.addColorStop(0, 'rgba(255,255,255,0.03)');
    grad.addColorStop(0.5, 'rgba(255,255,255,0.0)');
    grad.addColorStop(1, 'rgba(148,163,184,0.04)');
    cg.fillStyle = grad;
    cg.fillRect(0, 0, size, size);

    const colorTex = new THREE.CanvasTexture(colorCanvas);
    const bumpTex = new THREE.CanvasTexture(bumpCanvas);
    [colorTex, bumpTex].forEach((t) => {
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.repeat.set(repeatX || 10, repeatY || 6);
      t.anisotropy = 8;
    });
    return { map: colorTex, bumpMap: bumpTex };
  }

  function createBrushedMetalTexture() {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 256;
    const g = c.getContext('2d');
    g.fillStyle = '#9aa5b1';
    g.fillRect(0, 0, 256, 256);
    for (let y = 0; y < 256; y++) {
      const a = 0.04 + ((y * 29) % 10) * 0.008;
      g.fillStyle = (y % 2 === 0) ? `rgba(255,255,255,${a})` : `rgba(15,23,42,${a})`;
      g.fillRect(0, y, 256, 1);
    }
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 4;
    return t;
  }

  function createStudioEnvMap(renderer, opts) {
    try {
      const pmrem = new THREE.PMREMGenerator(renderer);
      pmrem.compileEquirectangularShader();
      const envScene = new THREE.Scene();
      envScene.background = new THREE.Color((opts && opts.bg) || 0x101826);
      const addPanel = (w, h, color, x, y, z, rx, ry) => {
        const m = new THREE.Mesh(
          new THREE.PlaneGeometry(w, h),
          new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide })
        );
        m.position.set(x, y, z);
        m.rotation.set(rx, ry, 0);
        envScene.add(m);
      };
      addPanel(10, 3.2, 0xffffff, 0, 6.0, -2.5, Math.PI / 2, 0);
      addPanel(10, 3.2, 0xf1f5f9, 0, 6.0, 2.5, Math.PI / 2, 0);
      addPanel(7, 4.0, 0xfff5e4, 7.5, 2.8, 0, 0, -Math.PI / 2);
      addPanel(7, 4.0, 0xcbe4ff, -7.5, 2.8, 0, 0, Math.PI / 2);
      addPanel(8, 3.5, 0xe2e8f0, 0, 3.0, 7.5, 0, Math.PI);
      addPanel(12, 12, 0x1e293b, 0, -3.5, 0, -Math.PI / 2, 0);
      const tex = pmrem.fromScene(envScene, 0.04).texture;
      pmrem.dispose();
      return tex;
    } catch (e) {
      console.warn('[VIC3DPro] EnvMap fallback:', e);
      return null;
    }
  }

  // =========================================================================
  // 2. UNIVERSAL OFFLINE BARCODE SCANNER (Native BarcodeDetector + ZXing iOS)
  // =========================================================================
  async function canUseNativeDetector() {
    if (!('BarcodeDetector' in window)) return false;
    try {
      if (typeof window.BarcodeDetector.getSupportedFormats === 'function') {
        const fmts = await window.BarcodeDetector.getSupportedFormats();
        return Array.isArray(fmts) && fmts.length > 0;
      }
      return true;
    } catch (_) {
      return false;
    }
  }

  async function startLiveScanner({ videoEl, statusEl, onDetected, onError, continuous }) {
    let active = true;
    let stream = null;
    let rafId = null;
    let zxingReader = null;
    let lastCode = '';
    let lastCodeAt = 0;

    const setMsg = (txt) => {
      if (statusEl) statusEl.textContent = txt;
    };

    const stop = () => {
      active = false;
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
      if (zxingReader) {
        try { zxingReader.reset(); } catch (_) {}
        zxingReader = null;
      }
      if (stream) {
        try { stream.getTracks().forEach((t) => t.stop()); } catch (_) {}
        stream = null;
      }
      if (videoEl) {
        try { videoEl.pause(); } catch (_) {}
        try { videoEl.srcObject = null; } catch (_) {}
      }
    };

    const emitCode = (raw) => {
      const val = String(raw || '').trim();
      if (!val || !active) return;
      const now = Date.now();
      if (val === lastCode && now - lastCodeAt < 1800) return;
      lastCode = val;
      lastCodeAt = now;
      playScanBeep();
      if (typeof onDetected === 'function') {
        const keepRunning = onDetected(val, stop);
        if (!continuous && keepRunning !== true) stop();
      }
    };

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      const msg = 'Camera requires HTTPS or Safari camera permission. You can still type or use a Bluetooth scanner.';
      setMsg(msg);
      if (onError) onError(new Error(msg));
      return { stop };
    }

    const useNative = await canUseNativeDetector();
    const hasZXing = !!(window.ZXing && window.ZXing.BrowserMultiFormatReader);

    if (!useNative && !hasZXing) {
      const msg = 'Offline barcode decoder did not load. Type the part number in search.';
      setMsg(msg);
      if (onError) onError(new Error(msg));
      return { stop };
    }

    setMsg('Opening rear camera…');

    // Path A: Native BarcodeDetector (Chrome/Edge/Android/new Safari)
    if (useNative) {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
          audio: false
        });
        if (!active) { stop(); return { stop }; }
        videoEl.setAttribute('playsinline', '');
        videoEl.setAttribute('muted', '');
        videoEl.muted = true;
        videoEl.srcObject = stream;
        await videoEl.play();
        const detector = new window.BarcodeDetector({
          formats: ['code_128', 'code_39', 'ean_13', 'ean_8', 'upc_a', 'upc_e', 'qr_code', 'data_matrix', 'itf']
        });
        setMsg('Point camera at barcode or QR code… (Native HD)');
        const tick = async () => {
          if (!active) return;
          try {
            if (videoEl.readyState >= 2) {
              const codes = await detector.detect(videoEl);
              if (codes && codes.length > 0 && codes[0].rawValue) {
                emitCode(codes[0].rawValue);
              }
            }
          } catch (_) {}
          if (active) rafId = requestAnimationFrame(tick);
        };
        rafId = requestAnimationFrame(tick);
        return { stop };
      } catch (err) {
        if (!hasZXing) {
          setMsg('Camera blocked or unavailable: ' + err.message);
          if (onError) onError(err);
          stop();
          return { stop };
        }
        // Fall through to ZXing if native detector failed
        stop();
        active = true;
      }
    }

    // Path B: Offline ZXing JS Decoder (Works on iPhone Duo / iPad Safari!)
    try {
      const hints = new Map();
      if (window.ZXing.DecodeHintType && window.ZXing.BarcodeFormat) {
        hints.set(window.ZXing.DecodeHintType.TRY_HARDER, true);
        hints.set(window.ZXing.DecodeHintType.POSSIBLE_FORMATS, [
          window.ZXing.BarcodeFormat.CODE_128,
          window.ZXing.BarcodeFormat.CODE_39,
          window.ZXing.BarcodeFormat.EAN_13,
          window.ZXing.BarcodeFormat.EAN_8,
          window.ZXing.BarcodeFormat.UPC_A,
          window.ZXing.BarcodeFormat.UPC_E,
          window.ZXing.BarcodeFormat.QR_CODE,
          window.ZXing.BarcodeFormat.DATA_MATRIX,
          window.ZXing.BarcodeFormat.ITF
        ]);
      }
      zxingReader = new window.ZXing.BrowserMultiFormatReader(hints, 220);
      videoEl.setAttribute('playsinline', '');
      videoEl.setAttribute('muted', '');
      videoEl.muted = true;

      const constraints = {
        audio: false,
        video: {
          facingMode: { ideal: 'environment' },
          width: { ideal: 1280 },
          height: { ideal: 720 }
        }
      };

      setMsg('Point camera at barcode… (iPhone / Safari Offline Scanner)');
      await zxingReader.decodeFromConstraints(constraints, videoEl, (result) => {
        if (!active) return;
        if (result && typeof result.getText === 'function') {
          emitCode(result.getText());
        } else if (result && result.text) {
          emitCode(result.text);
        }
      });
      if (!active) stop();
      return { stop };
    } catch (err) {
      setMsg('Camera blocked or unavailable: ' + (err && err.message ? err.message : String(err)));
      if (onError) onError(err);
      stop();
      return { stop };
    }
  }

  // Reusable Full-Screen Camera Scanner Modal (for Truck 3D top toolbar)
  function openScannerModal({ title, hint, onCode }) {
    let modal = document.getElementById('vic-pro-scan-modal');
    if (!modal) {
      modal = document.createElement('div');
      modal.id = 'vic-pro-scan-modal';
      modal.style.cssText = 'position:fixed;inset:0;z-index:95;background:rgba(2,6,23,0.88);backdrop-filter:blur(8px);display:flex;align-items:center;justify-content:center;padding:16px;font-family:-apple-system,BlinkMacSystemFont,sans-serif;';
      modal.innerHTML = `
        <div style="width:min(94vw,480px);background:#0f172a;border:1px solid #334155;border-radius:18px;padding:16px;color:#f8fafc;box-shadow:0 24px 60px rgba(0,0,0,0.65);">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:10px;">
            <div>
              <div id="vps-title" style="font-size:15px;font-weight:800;">📷 Scan Part Barcode</div>
              <div id="vps-hint" style="font-size:11px;color:#94a3b8;margin-top:2px;">Works offline on iPhone, iPad &amp; Mac</div>
            </div>
            <button id="vps-close" type="button" style="border:1px solid #475569;background:#1e293b;color:#f8fafc;border-radius:10px;padding:6px 12px;font-size:12px;font-weight:700;cursor:pointer;">Close ✕</button>
          </div>
          <div style="position:relative;border-radius:12px;overflow:hidden;background:#020617;border:2px solid #0284c7;">
            <video id="vps-video" playsinline muted style="display:block;width:100%;max-height:54vh;object-fit:cover;"></video>
            <div style="position:absolute;left:10%;right:10%;top:50%;height:2px;background:rgba(239,68,68,0.85);box-shadow:0 0 12px #ef4444;pointer-events:none;"></div>
          </div>
          <div id="vps-status" style="margin-top:10px;font-size:12px;font-weight:600;color:#7dd3fc;text-align:center;min-height:18px;">Starting camera…</div>
          <div style="display:flex;gap:8px;margin-top:10px;">
            <input id="vps-manual" type="text" placeholder="Or type / paste part # and press Go…" style="flex:1;background:#020617;border:1px solid #334155;border-radius:10px;padding:8px 10px;color:#f8fafc;font-size:13px;" />
            <button id="vps-go" type="button" style="border:none;background:#0284c7;color:#fff;border-radius:10px;padding:8px 14px;font-size:12px;font-weight:700;cursor:pointer;">Go</button>
          </div>
        </div>`;
      document.body.appendChild(modal);
    }

    const titleEl = modal.querySelector('#vps-title');
    const hintEl = modal.querySelector('#vps-hint');
    const videoEl = modal.querySelector('#vps-video');
    const statusEl = modal.querySelector('#vps-status');
    const closeBtn = modal.querySelector('#vps-close');
    const manualIn = modal.querySelector('#vps-manual');
    const goBtn = modal.querySelector('#vps-go');

    titleEl.textContent = title || '📷 Scan Part Barcode';
    hintEl.textContent = hint || 'Point camera at Part #, 1500 Matl #, or 3500 CCP barcode';
    manualIn.value = '';
    modal.style.display = 'flex';

    let controller = null;
    const close = () => {
      if (controller) { controller.stop(); controller = null; }
      modal.style.display = 'none';
    };

    const handleCode = (code) => {
      const res = onCode ? onCode(code, statusEl) : true;
      if (res !== false) {
        close();
        return false;
      }
      return true; // keep scanning if not found
    };

    closeBtn.onclick = close;
    modal.onclick = (e) => { if (e.target === modal) close(); };
    goBtn.onclick = () => { if (manualIn.value.trim()) handleCode(manualIn.value.trim()); };
    manualIn.onkeydown = (e) => {
      if (e.key === 'Enter' && manualIn.value.trim()) { e.preventDefault(); handleCode(manualIn.value.trim()); }
      if (e.key === 'Escape') close();
    };

    startLiveScanner({
      videoEl,
      statusEl,
      continuous: true,
      onDetected: (code) => handleCode(code)
    }).then((ctrl) => {
      controller = ctrl;
    });

    return { close };
  }

  // =========================================================================
  // 3. CUSTOM 3D MODEL / iPHONE LiDAR (.GLB / .GLTF) DROP-IN MANAGER
  // =========================================================================
  function createGLBManager({ scene, defaultY, defaultTargetSize, label }) {
    const group = new THREE.Group();
    group.name = 'VIC_Custom_GLB_Group';
    scene.add(group);

    let currentRoot = null;
    let currentName = '';
    const state = { scale: 1, x: 0, y: defaultY || 0, z: 0, rotY: 0, opacity: 1, visible: true };
    let panel = null;
    let fileInput = null;

    function disposeCurrent() {
      if (!currentRoot) return;
      group.remove(currentRoot);
      currentRoot.traverse((obj) => {
        if (obj.geometry) obj.geometry.dispose();
        if (obj.material) {
          const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
          mats.forEach((m) => {
            if (m.map) m.map.dispose();
            m.dispose();
          });
        }
      });
      currentRoot = null;
      currentName = '';
    }

    function applyTransform() {
      if (!currentRoot) return;
      currentRoot.visible = state.visible;
      currentRoot.scale.setScalar(state.scale);
      currentRoot.position.set(state.x, state.y, state.z);
      currentRoot.rotation.y = (state.rotY * Math.PI) / 180;
      currentRoot.traverse((obj) => {
        if (!obj.isMesh || !obj.material) return;
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        mats.forEach((m) => {
          m.transparent = state.opacity < 0.99;
          m.opacity = state.opacity;
          m.needsUpdate = true;
        });
      });
    }

    function loadFile(file) {
      if (!file) return;
      if (!window.THREE || !window.THREE.GLTFLoader) {
        alert('3D GLB Loader is still initializing. Please try again in a second.');
        return;
      }
      const statusEl = panel && panel.querySelector('#vgm-status');
      if (statusEl) statusEl.textContent = 'Loading ' + file.name + '…';

      const url = URL.createObjectURL(file);
      const loader = new THREE.GLTFLoader();
      loader.load(
        url,
        (gltf) => {
          URL.revokeObjectURL(url);
          disposeCurrent();
          const root = gltf.scene || (gltf.scenes && gltf.scenes[0]);
          if (!root) {
            if (statusEl) statusEl.textContent = 'No 3D meshes found in file.';
            return;
          }

          // Center model horizontally and set base on floor (y = 0)
          const box = new THREE.Box3().setFromObject(root);
          const size = new THREE.Vector3();
          const center = new THREE.Vector3();
          box.getSize(size);
          box.getCenter(center);

          const maxDim = Math.max(size.x, size.y, size.z) || 1;
          const target = defaultTargetSize || 3.2;
          const autoScale = (maxDim > 30 || maxDim < 0.25) ? (target / maxDim) : 1;

          root.traverse((obj) => {
            if (obj.isMesh) {
              obj.castShadow = true;
              obj.receiveShadow = true;
            }
          });

          // Wrap in normalized container so bottom center is at local (0,0,0)
          const wrapper = new THREE.Group();
          root.position.set(-center.x, -box.min.y, -center.z);
          wrapper.add(root);

          currentRoot = wrapper;
          currentName = file.name;
          state.scale = Number(autoScale.toFixed(2));
          state.x = 0;
          state.y = defaultY || 0;
          state.z = 0;
          state.rotY = 0;
          state.opacity = 1;
          state.visible = true;
          group.add(currentRoot);
          applyTransform();
          syncUI();
          if (statusEl) statusEl.textContent = `Loaded "${file.name}" (${size.x.toFixed(2)}×${size.y.toFixed(2)}×${size.z.toFixed(2)})`;
        },
        undefined,
        (err) => {
          URL.revokeObjectURL(url);
          console.error('[VIC3DPro] GLB load error:', err);
          if (statusEl) statusEl.textContent = 'Could not load 3D file. Make sure it is a .glb or self-contained .gltf.';
        }
      );
    }

    function syncUI() {
      if (!panel) return;
      const ctrl = panel.querySelector('#vgm-controls');
      const nameEl = panel.querySelector('#vgm-name');
      if (ctrl) ctrl.style.display = currentRoot ? 'block' : 'none';
      if (nameEl) nameEl.textContent = currentRoot ? currentName : 'No 3D scan / model loaded';
      const setVal = (id, v) => { const el = panel.querySelector('#' + id); if (el) el.value = v; };
      setVal('vgm-scale', state.scale);
      setVal('vgm-rot', state.rotY);
      setVal('vgm-x', state.x);
      setVal('vgm-y', state.y);
      setVal('vgm-z', state.z);
      setVal('vgm-op', state.opacity);
      const visBtn = panel.querySelector('#vgm-vis');
      if (visBtn) visBtn.textContent = state.visible ? 'Hide Model' : 'Show Model';
    }

    function ensureUI() {
      if (panel) return;
      fileInput = document.createElement('input');
      fileInput.type = 'file';
      fileInput.accept = '.glb,.gltf,model/gltf-binary,model/gltf+json';
      fileInput.style.display = 'none';
      fileInput.onchange = () => {
        if (fileInput.files && fileInput.files[0]) loadFile(fileInput.files[0]);
        fileInput.value = '';
      };
      document.body.appendChild(fileInput);

      panel = document.createElement('div');
      panel.id = 'vic-glb-panel';
      panel.style.cssText = 'position:fixed;right:12px;top:64px;z-index:80;width:min(92vw,320px);background:rgba(15,23,42,0.96);backdrop-filter:blur(10px);border:1px solid #334155;border-radius:16px;padding:14px;color:#f8fafc;box-shadow:0 18px 48px rgba(0,0,0,0.55);display:none;font-family:-apple-system,BlinkMacSystemFont,sans-serif;font-size:12px;';
      panel.innerHTML = `
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px;">
          <b style="font-size:13px;">📦 3D Scan / GLB Model (${label || 'Scene'})</b>
          <button id="vgm-close" type="button" style="border:1px solid #475569;background:#1e293b;color:#fff;border-radius:8px;padding:3px 9px;cursor:pointer;font-weight:700;">✕</button>
        </div>
        <div style="color:#94a3b8;font-size:11px;line-height:1.4;margin-bottom:10px;">
          Drop in an iPhone LiDAR scan (Scaniverse / Polycam <code>.glb</code>) or Blender <code>.glb</code> model to overlay directly in 3D.
        </div>
        <button id="vgm-pick" type="button" style="width:100%;padding:9px 12px;border:1px solid #0ea5e9;background:#0284c7;color:#fff;border-radius:10px;font-weight:700;cursor:pointer;margin-bottom:8px;">＋ Choose .GLB / .GLTF File</button>
        <div id="vgm-name" style="font-weight:700;color:#fde68a;font-size:11px;margin-bottom:4px;word-break:break-all;">No 3D scan / model loaded</div>
        <div id="vgm-status" style="color:#7dd3fc;font-size:11px;margin-bottom:8px;"></div>
        <div id="vgm-controls" style="display:none;border-top:1px solid #334155;padding-top:8px;">
          <label style="display:flex;justify-content:space-between;margin-bottom:4px;">Scale <input id="vgm-scale" type="range" min="0.1" max="5" step="0.05" value="1" style="width:170px;"></label>
          <label style="display:flex;justify-content:space-between;margin-bottom:4px;">Rotate Y <input id="vgm-rot" type="range" min="-180" max="180" step="1" value="0" style="width:170px;"></label>
          <label style="display:flex;justify-content:space-between;margin-bottom:4px;">Left / Right (X) <input id="vgm-x" type="range" min="-10" max="10" step="0.05" value="0" style="width:170px;"></label>
          <label style="display:flex;justify-content:space-between;margin-bottom:4px;">Up / Down (Y) <input id="vgm-y" type="range" min="-2" max="4" step="0.02" value="0" style="width:170px;"></label>
          <label style="display:flex;justify-content:space-between;margin-bottom:4px;">Front / Back (Z) <input id="vgm-z" type="range" min="-10" max="15" step="0.05" value="0" style="width:170px;"></label>
          <label style="display:flex;justify-content:space-between;margin-bottom:8px;">Opacity <input id="vgm-op" type="range" min="0.15" max="1" step="0.05" value="1" style="width:170px;"></label>
          <div style="display:flex;gap:6px;">
            <button id="vgm-vis" type="button" style="flex:1;padding:6px;border:1px solid #475569;background:#1e293b;color:#fff;border-radius:8px;cursor:pointer;font-weight:700;">Hide Model</button>
            <button id="vgm-clear" type="button" style="flex:1;padding:6px;border:1px solid #dc2626;background:#7f1d1d;color:#fff;border-radius:8px;cursor:pointer;font-weight:700;">Remove</button>
          </div>
        </div>`;
      document.body.appendChild(panel);

      panel.querySelector('#vgm-close').onclick = () => { panel.style.display = 'none'; };
      panel.querySelector('#vgm-pick').onclick = () => fileInput.click();
      panel.querySelector('#vgm-vis').onclick = () => {
        state.visible = !state.visible;
        applyTransform();
        syncUI();
      };
      panel.querySelector('#vgm-clear').onclick = () => {
        disposeCurrent();
        syncUI();
        const st = panel.querySelector('#vgm-status');
        if (st) st.textContent = 'Model removed.';
      };

      const bind = (id, key) => {
        panel.querySelector('#' + id).oninput = (e) => {
          state[key] = parseFloat(e.target.value);
          applyTransform();
        };
      };
      bind('vgm-scale', 'scale');
      bind('vgm-rot', 'rotY');
      bind('vgm-x', 'x');
      bind('vgm-y', 'y');
      bind('vgm-z', 'z');
      bind('vgm-op', 'opacity');
    }

    function toggleUI() {
      ensureUI();
      const show = panel.style.display === 'none';
      panel.style.display = show ? 'block' : 'none';
      if (show) syncUI();
    }

    return { toggleUI, loadFile, disposeCurrent };
  }

  // =========================================================================
  // 4. RESTOCK QUEUE + HEAT MAP HELPERS (Synced with VICCloud)
  // =========================================================================
  function getRestockList() {
    try {
      if (window.parent && window.parent !== window && window.parent.VICCloud && window.parent.VICCloud.state) {
        return window.parent.VICCloud.state.restock || [];
      }
    } catch (_) {}
    try {
      return JSON.parse(localStorage.getItem(RESTOCK_LS_KEY) || '[]') || [];
    } catch (_) {
      return [];
    }
  }

  function getNeededRestockItems() {
    return getRestockList().filter((r) => r && (r.status === 'needed' || r.status === 'picked'));
  }

  function getNeededPartSet() {
    const s = new Set();
    getNeededRestockItems().forEach((r) => {
      if (r.part_number) s.add(normCode(r.part_number));
    });
    return s;
  }

  function markRestockPicked(id, picked) {
    try {
      if (window.parent && window.parent !== window && window.parent.VICCloud) {
        window.parent.VICCloud.updateRestockItem(id, { status: picked ? 'picked' : 'needed' });
        return true;
      }
    } catch (_) {}
    try {
      const list = JSON.parse(localStorage.getItem(RESTOCK_LS_KEY) || '[]') || [];
      const row = list.find((r) => r.id === id);
      if (row) {
        row.status = picked ? 'picked' : 'needed';
        row.updated_at = new Date().toISOString();
        localStorage.setItem(RESTOCK_LS_KEY, JSON.stringify(list));
      }
      return true;
    } catch (_) {
      return false;
    }
  }

  function completeRestockTransfer(id) {
    try {
      if (window.parent && window.parent !== window && window.parent.VICCloud) {
        window.parent.VICCloud.completeTransfer(id);
        return true;
      }
    } catch (_) {}
    try {
      const list = JSON.parse(localStorage.getItem(RESTOCK_LS_KEY) || '[]') || [];
      const row = list.find((r) => r.id === id);
      if (row) {
        row.status = 'transferred';
        row.qty_picked = row.qty_needed || 1;
        row.updated_at = new Date().toISOString();
        localStorage.setItem(RESTOCK_LS_KEY, JSON.stringify(list));
      }
      return true;
    } catch (_) {
      return false;
    }
  }

  function heatColor(qty, isNeeded) {
    if (isNeeded || qty === 0) {
      return { hex: 0xef4444, css: '#ef4444', status: 'empty', label: isNeeded ? 'Restock Needed' : 'Out of Stock (0)' };
    }
    if (qty === null || qty === undefined) {
      return { hex: 0x475569, css: '#475569', status: 'open', label: 'Open / Untracked' };
    }
    if (qty <= 2) {
      return { hex: 0xf59e0b, css: '#f59e0b', status: 'low', label: 'Low Stock (1–2)' };
    }
    return { hex: 0x10b981, css: '#10b981', status: 'ok', label: 'Stocked (3+)' };
  }

  window.VIC3DPro = {
    normCode,
    playScanBeep,
    textures: {
      diamondPlate: createDiamondPlateTextures,
      shopEpoxyFloor: createShopEpoxyFloorTextures,
      brushedMetal: createBrushedMetalTexture,
      studioEnvMap: createStudioEnvMap
    },
    scanner: {
      start: startLiveScanner,
      openModal: openScannerModal
    },
    glb: {
      createManager: createGLBManager
    },
    restock: {
      getList: getRestockList,
      getNeeded: getNeededRestockItems,
      getNeededSet: getNeededPartSet,
      markPicked: markRestockPicked,
      completeTransfer: completeRestockTransfer
    },
    heatColor
  };
})();
