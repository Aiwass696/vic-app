/* VIC Pro 100% Local SLOC Importer: Boss Excel (.xlsx/.csv), Apple Notes Scan PDF (.pdf), & Pasted Text */
(function () {
  function normCode(v) {
    const s = String(v ?? '').trim();
    if (!s || /^n\/?a$/i.test(s) || /^nan$/i.test(s) || s === '—' || s === '-') return '';
    return s.replace(/\.0+$/, '');
  }

  function parseQty(v) {
    if (v === null || v === undefined) return null;
    const s = String(v).replace(/,/g, '').trim();
    if (!s || /^n\/?a$/i.test(s)) return null;
    const m = s.match(/^-?\d+(?:\.\d+)?$/);
    if (!m) return null;
    const n = Math.round(Number(s));
    return Number.isFinite(n) && n >= 0 ? n : null;
  }

  // ---------------- 1. EXCEL / CSV PARSER (SheetJS) ----------------
  async function parseSpreadsheet(file) {
    if (!window.XLSX) throw new Error('Offline Excel library not loaded.');
    const buf = await file.arrayBuffer();
    const wb = window.XLSX.read(buf, { type: 'array' });
    // Prefer "Inventory" sheet or first sheet with data
    const sheetName = wb.SheetNames.find((n) => /inv|sloc|stock|part/i.test(n)) || wb.SheetNames[0];
    const sheet = wb.Sheets[sheetName];
    const matrix = window.XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '' });

    // Auto-detect header row in first 15 rows
    let headerIdx = -1;
    let colMap = {};
    for (let r = 0; r < Math.min(15, matrix.length); r++) {
      const row = (matrix[r] || []).map((c) => String(c || '').trim().toLowerCase());
      const findCol = (pats) => row.findIndex((cell) => pats.some((p) => p.test(cell)));
      const sapIdx = findCol([/^part\s*no\.?$/, /^material$/, /^cona\s*material/, /^sap/]);
      const oldIdx = findCol([/^old\s*material/, /^matl\s*no/, /^legacy/]);
      const ccpIdx = findCol([/ccp/, /^new\s*ccp/]);
      const descIdx = findCol([/description/, /^desc$/]);
      const qtyIdx = findCol([/total\s*quant/, /unrestr.*qty/, /^qty$/, /^quantity$/, /on\s*hand/, /counted/]);
      if ((sapIdx >= 0 || oldIdx >= 0) && qtyIdx >= 0) {
        headerIdx = r;
        colMap = { sapIdx, oldIdx, ccpIdx, descIdx, qtyIdx };
        break;
      }
    }

    if (headerIdx < 0) {
      throw new Error('Could not find Part/Material and Quantity columns in this spreadsheet.');
    }

    const parsed = [];
    for (let r = headerIdx + 1; r < matrix.length; r++) {
      const row = matrix[r] || [];
      const sap = colMap.sapIdx >= 0 ? normCode(row[colMap.sapIdx]) : '';
      const old = colMap.oldIdx >= 0 ? normCode(row[colMap.oldIdx]) : '';
      const ccp = colMap.ccpIdx >= 0 ? normCode(row[colMap.ccpIdx]) : '';
      const desc = colMap.descIdx >= 0 ? String(row[colMap.descIdx] || '').trim() : '';
      const qty = parseQty(row[colMap.qtyIdx]);
      if (!sap && !old && !ccp) continue;
      if (/^total|^note:/i.test(sap) || /^total|^note:/i.test(desc)) continue;
      parsed.push({ sap, old, ccp, desc, qty, sourceLine: `Row ${r + 1}` });
    }
    return { kind: 'spreadsheet', sheetName, rows: parsed, isFullExport: parsed.length >= 40 };
  }

  // ---------------- 2. APPLE NOTES SCAN PDF PARSER (PDF.js) ----------------
  async function parsePDF(file, catalog) {
    if (!window.pdfjsLib) throw new Error('Offline PDF library not loaded.');
    window.pdfjsLib.GlobalWorkerOptions.workerSrc = './vendor/pdf.worker.min.js';
    const buf = await file.arrayBuffer();
    const pdf = await window.pdfjsLib.getDocument({ data: new Uint8Array(buf) }).promise;
    const allLines = [];

    for (let p = 1; p <= pdf.numPages; p++) {
      const page = await pdf.getPage(p);
      const tc = await page.getTextContent();
      // Group text items into visual lines by Y coordinate (within ~6px tolerance)
      const buckets = [];
      for (const item of tc.items || []) {
        const str = String(item.str || '').trim();
        if (!str) continue;
        const x = item.transform ? item.transform[4] : 0;
        const y = item.transform ? item.transform[5] : 0;
        let line = buckets.find((b) => Math.abs(b.y - y) < 6);
        if (!line) {
          line = { y, items: [] };
          buckets.push(line);
        }
        line.items.push({ x, str });
      }
      buckets.sort((a, b) => b.y - a.y); // top-to-bottom
      for (const b of buckets) {
        b.items.sort((a, c) => a.x - c.x);
        const text = b.items.map((it) => it.str).join(' ').replace(/\s+/g, ' ').trim();
        if (text) allLines.push({ page: p, text });
      }
    }

    const rows = extractFromTextLines(allLines, catalog);
    return {
      kind: 'pdf',
      pages: pdf.numPages,
      rawLineCount: allLines.length,
      rows,
      isFullExport: rows.length >= 60
    };
  }

  // ---------------- 3. TEXT / OCR LINE EXTRACTOR ----------------
  function extractFromTextLines(lines, catalog) {
    const knownCodes = new Set();
    for (const it of [...(catalog.truck || []), ...(catalog.shop133 || [])]) {
      if (it.sap) knownCodes.add(String(it.sap));
      if (it.no && String(it.no).length >= 4) knownCodes.add(String(it.no));
      if (it.old && String(it.old).length >= 4) knownCodes.add(String(it.old));
      if (it.ccp && String(it.ccp).length >= 6) knownCodes.add(String(it.ccp));
    }

    const found = new Map();
    for (let i = 0; i < lines.length; i++) {
      const lineText = typeof lines[i] === 'string' ? lines[i] : lines[i].text;
      const nextText = i + 1 < lines.length ? (typeof lines[i + 1] === 'string' ? lines[i + 1] : lines[i + 1].text) : '';
      const sapM = lineText.match(/\b(150\d{6})\b/);
      const ccpM = lineText.match(/\b(35\d{5})\b/);
      let oldMatch = '';
      if (!sapM && !ccpM) {
        const toks = lineText.match(/\b[A-Z0-9]{4,9}\b/gi) || [];
        for (const t of toks) {
          if (knownCodes.has(t.toUpperCase()) || knownCodes.has(t)) {
            oldMatch = t;
            break;
          }
        }
      }
      if (!sapM && !ccpM && !oldMatch) continue;

      const sap = sapM ? sapM[1] : '';
      const ccp = ccpM ? ccpM[1] : '';
      const key = sap || ccp || oldMatch;

      // Look for quantity at the end of this line (or standalone number on next line)
      let stripped = lineText
        .replace(sap, '')
        .replace(ccp, '')
        .replace(/\b0160\b|\bC133\b/gi, '')
        .replace(/\$[\d,.]+/g, '')
        .trim();

      let qty = null;
      // Prefer trailing integer on the same line (e.g. "... 15" or "... 15 EA")
      const endQty = stripped.match(/(?:^|\s)(\d{1,5})(?:\s*(?:EA|PK|FT|RL|SH|BG|BX|PC))?$/i);
      if (endQty) {
        qty = Number(endQty[1]);
      } else if (/^\d{1,5}$/.test(nextText.trim())) {
        qty = Number(nextText.trim());
      }

      if (qty !== null && Number.isFinite(qty)) {
        found.set(key, {
          sap,
          ccp,
          old: oldMatch,
          desc: stripped.replace(/\d+$/, '').trim().slice(0, 80),
          qty,
          sourceLine: lineText.slice(0, 90)
        });
      }
    }
    return Array.from(found.values());
  }

  function parsePastedText(text, catalog) {
    const lines = String(text || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const rows = extractFromTextLines(lines, catalog);
    return { kind: 'text', rawLineCount: lines.length, rows, isFullExport: false };
  }

  // ---------------- 4. RECONCILE AGAINST CATALOG ----------------
  function reconcile(parsedRows, catalog, currentQtyFn, targetSpace = 'truck') {
    const pool = targetSpace === 'shop133' ? (catalog.shop133 || []) : (catalog.truck || []);
    const bySap = new Map();
    const byOld = new Map();
    const byCcp = new Map();

    for (const it of pool) {
      if (it.sap) bySap.set(String(it.sap), it);
      if (it.no) byOld.set(String(it.no).toUpperCase(), it);
      if (it.old) byOld.set(String(it.old).toUpperCase(), it);
      if (it.ccp) byCcp.set(String(it.ccp), it);
    }

    const matched = [];
    const unmatched = [];
    const seenKeys = new Set();

    for (const row of parsedRows) {
      const hit =
        (row.sap && bySap.get(row.sap)) ||
        (row.sap && byOld.get(row.sap.toUpperCase())) ||
        (row.old && byOld.get(row.old.toUpperCase())) ||
        (row.ccp && byCcp.get(row.ccp));

      if (hit) {
        const itemKey = hit.sap || hit.no;
        if (seenKeys.has(itemKey)) continue;
        seenKeys.add(itemKey);
        const oldQty = currentQtyFn(hit);
        matched.push({
          item: hit,
          itemKey,
          sap: row.sap || hit.sap || '',
          old: row.old || hit.no || '',
          ccp: row.ccp || hit.ccp || '',
          desc: hit.desc || row.desc,
          location: hit.location || '',
          oldQty,
          newQty: row.qty,
          delta: (row.qty !== null && oldQty !== null && oldQty !== undefined) ? (row.qty - oldQty) : null,
          changed: row.qty !== null && row.qty !== oldQty,
          selected: row.qty !== null
        });
      } else {
        unmatched.push(row);
      }
    }

    // Identify items in catalog missing from a full export (candidates to set Qty = 0)
    const missingFromImport = [];
    for (const it of pool) {
      if (['BULK_YELLOW_TAG', 'BULK_NAOU_FORM', 'BULK_CAPTURE_FORM'].includes(it.location)) continue;
      if (['T1-113', 'CL3-128'].includes(it.no) || /Open — previous items/i.test(it.desc || '')) continue;
      const k = it.sap || it.no;
      if (!seenKeys.has(k)) {
        const cur = currentQtyFn(it);
        if (cur !== 0 && cur !== null) {
          missingFromImport.push({ item: it, itemKey: k, oldQty: cur, newQty: 0 });
        }
      }
    }

    return { matched, unmatched, missingFromImport };
  }

  window.VICImporter = {
    parseSpreadsheet,
    parsePDF,
    parsePastedText,
    reconcile
  };
})();
