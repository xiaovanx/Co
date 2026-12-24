// =========================================================================
// KAMUS-MANAGER.JS — Inisialisasi, Navigasi Tab, Antrean Preview Parse,
// Kamus SKU Utama/Alias, & Konfigurasi PT/CV (Versi Supabase Instant Sync)
// =========================================================================

const LOCAL_PTCV_STORAGE_KEY = 'wms_custom_ptcv_v9';

const FALLBACK_PTCV_LIST = [
  { kode: 'NWA', nama: 'PT NIAGA WASILAH ALKHAIR', kategori: 'XYZ & BBLS', produk: ['XYZT', 'XYZO', 'XYZ', 'XYZF', 'XYZN', 'BBLS'] },
  { kode: 'SNI', nama: 'PT SAHABAT NIAGA INTERNASIONAL', kategori: 'JLP', produk: ['JLP', 'JLPP', 'JLPS', 'JLPG', 'JLPPJ'] },
  { kode: 'SLK', nama: 'CV SUKSES LINTANG KATULISTIWA', kategori: 'JLP', produk: ['JLP', 'JLPP', 'JLPS', 'JLPG', 'JLPPJ'] },
  { kode: 'NCI', nama: 'CV NASHIR CARE INNOVATION', kategori: 'NASHIR CARE', produk: ['NSS', 'NSO', 'NSK', 'NSF'] },
  { kode: 'RAD', nama: 'CV RIZKI AMANAH DIGITAL', kategori: 'HEILUNG', produk: ['HL10', 'HL50', 'HL100', 'HLOG', 'HLLV', 'HLJM', 'HLKP'] },
  { kode: 'SSS', nama: 'CV SUKSES SINAR SURYA', kategori: 'HEILUNG', produk: ['HL10', 'HL50', 'HL100', 'HLOG', 'HLLV', 'HLJM', 'HLKP'] },
  { kode: 'SBS', nama: 'CV SEMUA BISA SUKSES', kategori: 'XYZ', produk: ['XYZT', 'XYZO', 'XYZ', 'XYZF', 'XYZN'] },
  { kode: 'GHI', nama: 'PT GREENARA HERBAL INDONESIA', kategori: 'GKB', produk: ['GKB', 'GKC', 'GKK', 'GKL', 'GKM', 'GKP'] },
  { kode: 'NUA', nama: 'NUA OFFICIAL', kategori: 'NUAEO', produk: ['NUAEO'] }
];

let skuUtamaList = [];
let skuAliasList = [];
let expMap = {};
let ptCvList = [...FALLBACK_PTCV_LIST];
let parsedOrdersBuffer = [];
let lastExtractedPdfRaw = "";

function escapeHtmlAttr(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function mergePtCvLists(baseList, overrideList) {
  const map = new Map();
  (baseList || []).forEach(item => {
    if (item && item.kode) {
      map.set(item.kode.toUpperCase(), { ...item, kode: item.kode.toUpperCase() });
    }
  });
  (overrideList || []).forEach(item => {
    if (item && item.kode) {
      map.set(item.kode.toUpperCase(), { ...item, kode: item.kode.toUpperCase() });
    }
  });
  return Array.from(map.values());
}

function getPtCvDisplayName(kode) {
  const k = String(kode || '').trim().toUpperCase();
  if (!k || k === '-') return 'Kosong';
  const found = ptCvList.find(p => p.kode === k);
  return found ? `(${found.kode}) ${found.nama}` : k;
}

function getSuggestedPtCvListBySku(skuStr) {
  const brk = extractSkuBreakdownClient(skuStr);
  const prods = Object.keys(brk);
  if (!prods.length) return [];

  return ptCvList.filter(p => {
    const daftarProduk = (p.produk || []).map(x => String(x || '').trim().toUpperCase()).filter(Boolean);
    return prods.some(pr =>
      daftarProduk.some(dp => dp === pr || dp.startsWith(pr) || pr.startsWith(dp))
    );
  });
}

function suggestPtCvBySku(skuStr) {
  const matches = getSuggestedPtCvListBySku(skuStr).map(p => p.kode);
  return matches.length ? matches.join('/') : '';
}

function buildPrioritizedPtCvOptionsHtml(skuStr, emptyLabel = '-- Kosong --') {
  const suggested = getSuggestedPtCvListBySku(skuStr);
  const suggestedCodes = new Set(suggested.map(s => s.kode));
  const others = ptCvList.filter(p => !suggestedCodes.has(p.kode));

  let html = `<option value="">${emptyLabel}</option>`;
  if (suggested.length > 0) {
    html += `<optgroup label="Saran Terkait SKU (${suggested.map(s => s.kode).join(', ')})">` +
      suggested.map(p => `<option value="${p.kode}">(${p.kode}) ${p.nama}</option>`).join('') +
      `</optgroup>`;
    if (others.length > 0) {
      html += `<optgroup label="PT / CV Lainnya">` +
        others.map(p => `<option value="${p.kode}">(${p.kode}) ${p.nama}</option>`).join('') +
        `</optgroup>`;
    }
  } else {
    html += ptCvList.map(p => `<option value="${p.kode}">(${p.kode}) ${p.nama}</option>`).join('');
  }
  return html;
}

function populatePtCvDropdowns() {
  const optionsHtml = '<option value="">-- Kosong (Isi Nanti di Dashboard) --</option>' +
    ptCvList.map(p => `<option value="${p.kode}">(${p.kode}) ${p.nama}</option>`).join('');

  const inpSel = document.getElementById('inputPtCv');
  if (inpSel) {
    const prev = inpSel.value;
    inpSel.innerHTML = optionsHtml;
    inpSel.value = prev;
  }

  const editSel = document.getElementById('editPtCvInput');
  if (editSel) {
    const prevEdit = editSel.value;
    editSel.innerHTML = '<option value="">-- Kosong --</option>' +
      ptCvList.map(p => `<option value="${p.kode}">(${p.kode}) ${p.nama}</option>`).join('');
    editSel.value = prevEdit;
  }

  const editScanSel = document.getElementById('editScanPtCvInput');
  if (editScanSel) {
    const prevScanEdit = editScanSel.value;
    editScanSel.innerHTML = '<option value="">-- Kosong --</option>' +
      ptCvList.map(p => `<option value="${p.kode}">(${p.kode}) ${p.nama}</option>`).join('');
    editScanSel.value = prevScanEdit;
  }
}

window.onload = async () => {
  const dateInp = document.getElementById('laporanDateInput');
  if (dateInp) dateInp.value = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Jakarta' });
  populatePtCvDropdowns();
  await loadDictionaries();
  await loadDashboard();
  if (typeof startDashboardAutoSync === 'function') startDashboardAutoSync();
};

function switchMainTab(tab) {
  ['Dashboard', 'Crosscheck', 'Parser', 'Laporan', 'Kamus'].forEach(t => {
    const secEl = document.getElementById('sec' + t);
    const navEl = document.getElementById('nav' + t);
    if (secEl) secEl.classList.add('hidden');
    if (navEl) navEl.className = "py-2.5 px-2 text-xs font-bold rounded-xl text-slate-600 flex items-center justify-center gap-1";
  });
  const cap = tab.charAt(0).toUpperCase() + tab.slice(1);
  const activeSec = document.getElementById('sec' + cap);
  const activeNav = document.getElementById('nav' + cap);
  if (activeSec) activeSec.classList.remove('hidden');
  if (activeNav) activeNav.className = "py-2.5 px-2 text-xs font-bold rounded-xl bg-blue-600 text-white flex items-center justify-center gap-1";

  if (tab === 'crosscheck') renderCrosscheckPivot();
  if ((tab === 'dashboard' || tab === 'laporan') && typeof loadDashboard === 'function') loadDashboard();
}

function switchParserMode(mode) {
  ['Ana', 'Kilat', 'Instan', 'Libur'].forEach(m => {
    const panelEl = document.getElementById('panel' + m);
    const btnEl = document.getElementById('btnMode' + m);
    if (panelEl) panelEl.classList.add('hidden');
    if (btnEl) btnEl.className = "px-3 py-1.5 rounded-lg text-xs font-bold bg-slate-100 text-slate-600 whitespace-nowrap";
  });
  const cap = mode.charAt(0).toUpperCase() + mode.slice(1);
  const activePanel = document.getElementById('panel' + cap);
  const activeBtn = document.getElementById('btnMode' + cap);
  if (activePanel) activePanel.classList.remove('hidden');
  if (activeBtn) activeBtn.className = "px-3 py-1.5 rounded-lg text-xs font-bold bg-sky-600 text-white whitespace-nowrap";
}

function toggleRawPdfDebug() {
  const box = document.getElementById('rawPdfDebugBox');
  if (box) box.classList.toggle('hidden');
}

function appendOrdersToQueue(newOrdersList) {
  if (!Array.isArray(newOrdersList) || newOrdersList.length === 0) return;

  // Helper: normalisasi key resi (huruf besar, tanpa spasi)
  const cleanResiKey = (r) => String(r || '').trim().toUpperCase().replace(/\s+/g, '');

  // Helper: gabung raw_items — SKU sama dijumlahkan Qty-nya, SKU beda ditambahkan
  const mergeRawItems = (targetItems, incomingItems) => {
    const itemMap = new Map();
    const pushItem = (it) => {
      if (!it) return;
      const sku = String(it.rawSku || '').trim().toUpperCase();
      const qty = Math.max(1, parseInt(it.qty, 10) || 1);
      if (!sku) return;
      itemMap.set(sku, (itemMap.get(sku) || 0) + qty);
    };
    (targetItems || []).forEach(pushItem);
    (incomingItems || []).forEach(pushItem);
    return Array.from(itemMap.entries()).map(([rawSku, qty]) => ({ rawSku, qty }));
  };

  // Helper: gabung no_order tanpa duplikat & ganti '-' jika ada nilai valid
  const mergeNoOrder = (oldVal, newVal) => {
    const cleanOld = String(oldVal || '').trim().toUpperCase();
    const cleanNew = String(newVal || '').trim().toUpperCase();
    if (!cleanNew || cleanNew === '-') return cleanOld || '-';
    if (!cleanOld || cleanOld === '-') return cleanNew;

    const parts = new Set(cleanOld.split(',').map(s => s.trim()).filter(Boolean));
    cleanNew.split(',').map(s => s.trim()).filter(Boolean).forEach(p => parts.add(p));
    return Array.from(parts).join(', ');
  };

  const orderMap = {};
  parsedOrdersBuffer.forEach(existing => {
    const key = cleanResiKey(existing.resi);
    if (!key || key === '-') return;
    existing.resi = key;
    existing.raw_items = mergeRawItems([], existing.raw_items);
    orderMap[key] = existing;
  });

  let mergedCount = 0;

  newOrdersList.forEach(incoming => {
    const resiKey = cleanResiKey(incoming.resi);
    if (!resiKey || resiKey === '-') return;

    if (!orderMap[resiKey]) {
      orderMap[resiKey] = {
        ...incoming,
        resi: resiKey,
        no_order: incoming.no_order || '-',
        raw_items: mergeRawItems([], incoming.raw_items)
      };
    } else {
      mergedCount++;
      const target = orderMap[resiKey];

      // 1. Gabung SKU & Qty (SKU sama otomatis dijumlah, SKU beda digabung)
      target.raw_items = mergeRawItems(target.raw_items, incoming.raw_items);

      // 2. Gabung No. Pesanan (jika yang lama '-', otomatis diganti yang valid)
      target.no_order = mergeNoOrder(target.no_order, incoming.no_order);

      // 3. Lengkapi Ekspedisi jika sebelumnya kosong / LAINNYA
      const oldExp = String(target.ekspedisi_group || '').trim().toUpperCase();
      const newExp = String(incoming.ekspedisi_group || '').trim().toUpperCase();
      if ((!oldExp || oldExp === 'LAINNYA' || oldExp === '-') && newExp && newExp !== 'LAINNYA' && newExp !== '-') {
        target.ekspedisi_group = incoming.ekspedisi_group;
        target.ekspedisi_raw = incoming.ekspedisi_raw || incoming.ekspedisi_group;
      }

      // 4. Lengkapi PT/CV & Kloter jika yang bertahan masih kosong
      if ((!target.pt_cv || target.pt_cv === '-') && incoming.pt_cv && incoming.pt_cv !== '-') {
        target.pt_cv = incoming.pt_cv;
      }
      if ((!target.kloter || target.kloter === '-') && incoming.kloter && incoming.kloter !== '-') {
        target.kloter = incoming.kloter;
      }

      // 5. Catat sumber gabungan (mis: Ana + Kilat) untuk memudahkan pengecekan
      if (incoming.sumber && target.sumber && !target.sumber.includes(incoming.sumber)) {
        target.sumber = `${target.sumber} + ${incoming.sumber}`;
      }
    }
  });

  parsedOrdersBuffer = Object.values(orderMap);
  recalculateParsedBuffer();

  if (mergedCount > 0 && typeof showFloatingToast === 'function') {
    showFloatingToast({
      type: 'partial',
      title: `${mergedCount} Resi Duplikat Digabung`,
      message: 'SKU dan Qty otomatis disatukan ke resi yang sama di antrean preview.',
      duration: 4
    });
  }
}

function clearParsedQueue() {
  if (!confirm("Kosongkan seluruh antrean hasil parse saat ini?")) return;
  parsedOrdersBuffer = [];
  lastExtractedPdfRaw = "";
  const prevSec = document.getElementById('previewParseSection');
  if (prevSec) prevSec.classList.add('hidden');
  const rawAna = document.getElementById('rawTextAna');
  if (rawAna) rawAna.value = '';
  ['fileExcelAna', 'fileExcelKilat', 'filePdfInstan', 'fileExcelLibur'].forEach(id => {
    if (document.getElementById(id)) document.getElementById(id).value = '';
  });
  ['anaStatusText', 'excelStatusText', 'pdfStatusText', 'liburStatusText'].forEach(id => {
    if (document.getElementById(id)) document.getElementById(id).innerText = '';
  });
  showFloatingToast({ type: 'delete_success', title: 'Antrean Dikosongkan', message: 'Semua draft antrean parse berhasil dibersihkan.', duration: 3 });
}

function applyLocalAliasUpdate(mentah, hasil) {
  const mClean = String(mentah || '').trim().toUpperCase();
  const hClean = String(hasil || '').trim().toUpperCase();
  if (!mClean || !hClean) return;
  const idx = skuAliasList.findIndex(a => String(a.mentah || '').trim().toUpperCase() === mClean);
  if (idx >= 0) {
    skuAliasList[idx].hasil = hClean;
  } else {
    skuAliasList.unshift({ mentah: mClean, hasil: hClean });
  }
  const badge = document.getElementById('badgeTotalKamus');
  if (badge) badge.innerText = skuAliasList.length;
  renderKamusTables();
  if (parsedOrdersBuffer.length > 0) recalculateParsedBuffer();
}

function applyLocalUtamaUpdate(kode, nama, fast) {
  const kClean = String(kode || '').trim().toUpperCase();
  if (!kClean) return;
  const idx = skuUtamaList.findIndex(u => String(u.kode || '').trim().toUpperCase() === kClean);
  if (idx >= 0) {
    skuUtamaList[idx].nama = nama || kClean;
    skuUtamaList[idx].fast = Boolean(fast);
  } else {
    skuUtamaList.push({
      kode: kClean,
      nama: nama || kClean,
      fast: Boolean(fast),
      urutan: skuUtamaList.length + 1
    });
  }
  renderKamusTables();
  if (parsedOrdersBuffer.length > 0) recalculateParsedBuffer();
}

async function loadDictionaries() {
  let localSavedPtCv = [];
  try {
    const rawLocal = localStorage.getItem(LOCAL_PTCV_STORAGE_KEY);
    if (rawLocal) localSavedPtCv = JSON.parse(rawLocal);
  } catch (e) {}

  try {
    const res = await callGasApi({ action: 'get_init_data' });
    if (res && res.status === 'ok') {
      skuUtamaList = res.sku_utama || [];
      skuAliasList = res.sku_alias || [];
      expMap = res.exp_map || {};
      const serverPtCv = (Array.isArray(res.ptcv_list) && res.ptcv_list.length > 0) ? res.ptcv_list : FALLBACK_PTCV_LIST;
      ptCvList = mergePtCvLists(serverPtCv, localSavedPtCv);

      populatePtCvDropdowns();
      const badge = document.getElementById('badgeTotalKamus');
      if (badge) badge.innerText = skuAliasList.length;
      renderKamusTables();
      if (parsedOrdersBuffer.length > 0) recalculateParsedBuffer();
      if (typeof dashOrdersCache !== 'undefined' && (dashOrdersCache.length > 0 || dashScansCache.length > 0)) {
        if (typeof renderCrosscheckPivot === 'function') renderCrosscheckPivot();
        if (typeof renderLaporanSection === 'function') renderLaporanSection();
      }
    }
  } catch (err) {
    ptCvList = mergePtCvLists(FALLBACK_PTCV_LIST, localSavedPtCv);
    populatePtCvDropdowns();
    renderKamusTables();
    showFloatingToast({ type: 'error', title: 'Gagal Memuat Kamus', message: err.message, duration: 5 });
  }
}

function mapEkspedisiGroup(rawExp) {
  const clean = String(rawExp || '').trim().toUpperCase();
  if (!clean) return 'LAINNYA';
  if (expMap[clean]) return expMap[clean];

  // 1. Cek INSTAN & SAMEDAY paling atas agar tidak tertangkap ANTERAJA / SHOPEE
  if (
    clean.includes('GRAB') ||
    clean.includes('GOSEND') ||
    clean.includes('GOJEK') ||
    clean.includes('SAMEDAY') ||
    clean.includes('INSTAN') ||
    clean.includes('INSTANT')
  ) {
    return 'INSTAN & SAMEDAY';
  }

  // 2. Cek SHOPEE KILAT sebelum SHOPEE / SPX
  if (clean.includes('SHOPEE KILAT') || clean === 'KILAT') return 'SHOPEE KILAT';

  // 3. Cek J&T TIKTOK sebelum J&T biasa
  if ((clean.includes('J&T') || clean.includes('JNT')) && (clean.includes('TIKTOK') || clean.includes('TOKOPEDIA'))) {
    return 'J&T TIKTOK';
  }

  // 4. Cek kurir spesifik lain sebelum SHOPEE / SPX
  if (clean.includes('ANTERAJA')) return 'ANTERAJA';
  if (clean.includes('J&T') || clean.includes('JNT')) return 'J&T';
  if (clean.includes('GTL') || clean.includes('GOTO')) return 'GTL';
  if (clean.includes('NINJA')) return 'NINJA';
  if (clean.includes('SICEPAT')) return 'SICEPAT';
  if (clean.includes('IDX') || clean.includes('ID EXPRESS') || clean.includes('IDEXPRESS') || clean.includes('SHOPEEIDX')) return 'IDX';

  // 5. Terakhir baru SPX / SHOPEE
  if (clean.includes('SPX') || clean.includes('SHOPEE') || clean.includes('SHOPEEXPRESS') || clean.includes('SHOPEXPRESS')) {
    return 'SPX';
  }

  return clean;
}

function recalculateParsedBuffer() {
  const orderIndex = {};
  skuUtamaList.forEach((u, idx) => { orderIndex[String(u.kode).trim().toUpperCase()] = u.urutan || (idx + 1); });

  parsedOrdersBuffer.forEach(o => {
    const combinedItems = {};
    let allKnown = o.raw_items && o.raw_items.length > 0;
    (o.raw_items || []).forEach(ri => {
      const parsed = normalizeSkuEngine(ri.rawSku, ri.qty, skuUtamaList, skuAliasList);
      if (!parsed.isKnown) allKnown = false;
      Object.keys(parsed.items).forEach(k => { combinedItems[k] = (combinedItems[k] || 0) + parsed.items[k]; });
    });
    const sortedKeys = Object.keys(combinedItems).sort((a, b) => (orderIndex[a] || 999) - (orderIndex[b] || 999));
    o.sku_normalized = sortedKeys.map(k => `${k}${combinedItems[k]}`).join('');
    o.items = combinedItems;
    o.total_pcs = Object.values(combinedItems).reduce((a, b) => a + b, 0) || 1;
    o.is_known = allKnown;
  });
  renderParsedPreview();
}

function getUniqueUnknownSkus() {
  const unknownSet = new Set();
  parsedOrdersBuffer.forEach(o => {
    (o.raw_items || []).forEach(ri => {
      const rawClean = String(ri.rawSku || '').trim().toUpperCase();
      if (rawClean && !normalizeSkuEngine(rawClean, ri.qty, skuUtamaList, skuAliasList).isKnown) unknownSet.add(rawClean);
    });
  });
  return Array.from(unknownSet);
}

function renderParsedPreview() {
  const prevSec = document.getElementById('previewParseSection');
  if (prevSec) prevSec.classList.remove('hidden');
  const countEl = document.getElementById('parsedCount');
  if (countEl) countEl.innerText = parsedOrdersBuffer.length;

  const uniqueUnknowns = getUniqueUnknownSkus();
  const warnBox = document.getElementById('unknownWarningBox');
  if (warnBox) {
    if (uniqueUnknowns.length > 0) {
      warnBox.classList.remove('hidden');
      const u1 = document.getElementById('unknownUniqueCount');
      const u2 = document.getElementById('btnUnknownCount');
      if (u1) u1.innerText = uniqueUnknowns.length;
      if (u2) u2.innerText = uniqueUnknowns.length;
    } else {
      warnBox.classList.add('hidden');
    }
  }

  // Cek resi yang sudah ada di Master Orders hari ini (dashOrdersCache)
  const existingResiSet = new Set(
    (typeof dashOrdersCache !== 'undefined' && Array.isArray(dashOrdersCache) ? dashOrdersCache : [])
      .map(d => String(d.no_resi || d.resi || '').trim().toUpperCase())
      .filter(Boolean)
  );

  const tbody = document.getElementById('previewParseBody');
  if (!tbody) return;
  if (!parsedOrdersBuffer.length) {
    tbody.innerHTML = '<tr><td colspan="5" class="p-3 text-center text-rose-500">Tidak ada resi terbaca.</td></tr>';
    return;
  }

  tbody.innerHTML = parsedOrdersBuffer.map((o, idx) => {
    const cleanResi = String(o.resi || '').trim().toUpperCase();
    const isAlreadyInDb = existingResiSet.has(cleanResi);

    const rawListHtml = (o.raw_items || []).map(ri => {
      const ok = normalizeSkuEngine(ri.rawSku, ri.qty, skuUtamaList, skuAliasList).isKnown;
      const safeRaw = escapeHtmlAttr(ri.rawSku);
      return ok
        ? `<div class="font-mono text-slate-700">${safeRaw} (x${ri.qty})</div>`
        : `<div class="flex items-center gap-1 my-0.5"><span class="font-mono font-bold text-amber-800 bg-amber-100 px-1.5 py-0.5 rounded">${safeRaw} (x${ri.qty})</span><button type="button" data-raw="${safeRaw}" onclick="openQuickDefineModal(this.getAttribute('data-raw'))" class="bg-amber-500 text-white text-[10px] font-bold px-2 py-0.5 rounded">+ Define</button></div>`;
    }).join('');

    const dbBadgeHtml = isAlreadyInDb
      ? `<span class="inline-block bg-amber-200 text-amber-950 font-extrabold text-[9px] px-1.5 py-0.5 rounded mt-0.5">Sudah Ada di DB</span>`
      : '';

    const rowBg = !o.is_known
      ? 'bg-amber-50/60'
      : (isAlreadyInDb ? 'bg-yellow-50/70' : '');

    return `
      <tr class="${rowBg}">
        <td class="p-2">
          <input type="text" value="${escapeHtmlAttr(o.resi)}" onchange="parsedOrdersBuffer[${idx}].resi = this.value.trim().toUpperCase()" class="border rounded px-1.5 py-1 font-mono font-bold text-[11px] w-32 uppercase" />
          <div class="text-[9px] text-slate-400 font-mono mt-0.5">${escapeHtmlAttr(o.no_order)}</div>
          ${dbBadgeHtml}
        </td>
        <td class="p-2"><span class="bg-purple-100 text-purple-800 px-1.5 py-0.5 rounded font-bold text-[10px]">${escapeHtmlAttr(o.ekspedisi_group)}</span></td>
        <td class="p-2">${rawListHtml}</td>
        <td class="p-2">${o.is_known && o.sku_normalized ? `<span class="bg-emerald-100 text-emerald-800 font-bold px-2 py-1 rounded text-xs">${escapeHtmlAttr(o.sku_normalized)}</span>` : `<span class="text-[10px] text-amber-700 italic">Menunggu Kamus...</span>`}</td>
        <td class="p-2 text-[10px]">${escapeHtmlAttr(o.kloter)} / ${escapeHtmlAttr(o.pt_cv || 'Kosong')}</td>
      </tr>`;
  }).join('');
}

function openQuickDefineModal(rawSku) {
  document.getElementById('modalRawSku').value = rawSku || '';
  document.getElementById('modalMappedSku').value = '';
  document.getElementById('quickDefineModal').classList.remove('hidden');
  setTimeout(() => document.getElementById('modalMappedSku')?.focus(), 50);
}
function closeQuickDefineModal() { document.getElementById('quickDefineModal').classList.add('hidden'); }

async function saveQuickDefineSku() {
  const mentah = document.getElementById('modalRawSku').value.trim().toUpperCase();
  const hasil = document.getElementById('modalMappedSku').value.trim().toUpperCase();
  if (!mentah || !hasil) {
    showFloatingToast({ type: 'error', title: 'Form Kosong', message: 'Isi SKU Mentah dan Maksudnya terlebih dahulu.', duration: 4 });
    return;
  }

  // Update UI & Antrean Parser secara instan (0ms) sebelum menunggu respons server
  closeQuickDefineModal();
  applyLocalAliasUpdate(mentah, hasil);

  const res = await callGasApi({ action: 'manage_sku', dict_type: 'ALIAS', operation: 'ADD', mentah, hasil });
  if (res && res.status === 'ok') {
    showFloatingToast({ type: 'upload_success', title: 'Kamus Ditambahkan', message: `${mentah} -> ${hasil}`, duration: 4 });
    await loadDictionaries();
  } else {
    showFloatingToast({ type: 'error', title: 'Gagal Simpan Kamus', message: (res && res.message) || 'Gagal menyimpan ke database.', duration: 5 });
  }
}

function openBatchDefineModal() {
  const unknowns = getUniqueUnknownSkus();
  document.getElementById('batchDefineListContainer').innerHTML = unknowns.map((rawSku) => {
    const safeRaw = escapeHtmlAttr(rawSku);
    return `
      <div class="bg-slate-50 border rounded-xl p-2.5 flex items-center gap-2">
        <div class="w-1/2 font-mono font-bold text-xs text-amber-800 bg-amber-100 px-2 py-1.5 rounded-lg truncate">${safeRaw}</div>
        <span>&rarr;</span>
        <input type="text" data-mentah="${safeRaw}" placeholder="Maksudnya..." class="batch-mapped-input w-1/2 border-2 border-blue-300 rounded-lg px-2.5 py-1.5 text-xs font-bold uppercase" />
      </div>`;
  }).join('');
  document.getElementById('batchDefineModal').classList.remove('hidden');
}
function closeBatchDefineModal() { document.getElementById('batchDefineModal').classList.add('hidden'); }

async function saveBatchDefineSkus() {
  const items = [];
  document.querySelectorAll('.batch-mapped-input').forEach(inp => {
    const mentah = inp.getAttribute('data-mentah').trim().toUpperCase();
    const hasil = inp.value.trim().toUpperCase();
    if (mentah && hasil) items.push({ mentah, hasil });
  });
  if (!items.length) return;

  closeBatchDefineModal();
  items.forEach(it => applyLocalAliasUpdate(it.mentah, it.hasil));

  const res = await callGasApi({ action: 'bulk_upload_alias', items });
  if (res && res.status === 'ok') {
    showFloatingToast({ type: 'upload_success', title: 'Batch Kamus Disimpan', message: res.message, duration: 5 });
    await loadDictionaries();
  } else {
    showFloatingToast({ type: 'error', title: 'Gagal Simpan Batch Kamus', message: (res && res.message) || 'Terjadi kesalahan.', duration: 5 });
  }
}

async function saveParsedToSheets() {
  // Pastikan semua resi hasil gabungan selalu dihitung ulang sebelum disimpan
  if (parsedOrdersBuffer.length > 0) {
    recalculateParsedBuffer();
  }

  const totalQueue = parsedOrdersBuffer.length;
  const validOrders = parsedOrdersBuffer.filter(o => o.sku_normalized);
  const skippedCount = totalQueue - validOrders.length;

  if (!validOrders.length) {
    showFloatingToast({
      type: 'error',
      title: 'Gagal Upload Order',
      message: `Tidak ada baris valid (${totalQueue} resi belum terdefinisi di Kamus SKU).`,
      duration: 6
    });
    return;
  }

  // Konfirmasi jika ada resi yang sudah pernah masuk Master Orders
  const existingResiSet = new Set(
    (typeof dashOrdersCache !== 'undefined' && Array.isArray(dashOrdersCache) ? dashOrdersCache : [])
      .map(d => String(d.no_resi || d.resi || '').trim().toUpperCase())
      .filter(Boolean)
  );
  const dupInDbCount = validOrders.filter(o => existingResiSet.has(String(o.resi || '').trim().toUpperCase())).length;
  if (dupInDbCount > 0) {
    const ok = confirm(`Ada ${dupInDbCount} resi di antrean yang sudah ada di Master Orders.\n\nLanjutkan simpan (timpa/update data resi tersebut)?`);
    if (!ok) return;
  }

  const btn = document.getElementById('btnSaveParsedOrders');
  btn.disabled = true; btn.innerText = "Menyimpan...";
  try {
    const res = await callGasApi({ action: 'save_orders', orders: validOrders });
    if (res && res.status === 'ok') {
      if (skippedCount > 0) {
        parsedOrdersBuffer = parsedOrdersBuffer.filter(o => !o.sku_normalized);
        recalculateParsedBuffer();
        showFloatingToast({
          type: 'partial',
          title: `Upload Sebagian (${validOrders.length}/${totalQueue} Resi)`,
          message: `${res.message} Masih ada ${skippedCount} resi di antrean yang menunggu kamus SKU.`,
          duration: 7
        });
      } else {
        parsedOrdersBuffer = [];
        document.getElementById('previewParseSection').classList.add('hidden');
        document.getElementById('rawTextAna').value = '';
        if (typeof clearLiburGridRows === 'function') clearLiburGridRows();
        switchMainTab('dashboard');
        showFloatingToast({
          type: 'upload_success',
          title: `Berhasil Upload (${validOrders.length} Resi)`,
          message: res.message,
          duration: 5
        });
      }
      await loadDashboard();
    } else {
      showFloatingToast({
        type: 'error',
        title: 'Gagal Upload ke Server',
        message: (res && res.message) || 'Terjadi kesalahan saat menyimpan order.',
        duration: 6
      });
    }
  } catch (e) {
    showFloatingToast({
      type: 'error',
      title: 'Error Upload Order',
      message: e.message,
      duration: 6
    });
  } finally {
    btn.disabled = false; btn.innerText = "Simpan ke Master Orders";
  }
}

function fillEditPtCv(kode) {
  const item = ptCvList.find(p => p.kode === kode);
  if (!item) return;
  document.getElementById('ptcvKodeInput').value = item.kode;
  document.getElementById('ptcvNamaInput').value = item.nama;
  document.getElementById('ptcvProdukInput').value = (item.produk || []).join(', ');
}

async function savePtCvMapping() {
  const kode = document.getElementById('ptcvKodeInput').value.trim().toUpperCase();
  const nama = document.getElementById('ptcvNamaInput').value.trim().toUpperCase();
  const produkRaw = document.getElementById('ptcvProdukInput').value.trim().toUpperCase();
  if (!kode) {
    showFloatingToast({ type: 'error', title: 'Kode PT/CV Kosong', message: 'Masukkan kode PT/CV (mis: NWA atau SLK).', duration: 4 });
    return;
  }

  const existing = ptCvList.find(p => p.kode === kode);
  const finalNama = nama || (existing ? existing.nama : kode);
  const produk = produkRaw ? produkRaw.split(/[,;\n]+/).map(s => s.trim()).filter(Boolean) : [];

  const updatedItem = {
    kode,
    nama: finalNama,
    kategori: existing ? existing.kategori : produk.join(', '),
    produk
  };

  ptCvList = mergePtCvLists(ptCvList, [updatedItem]);
  try {
    localStorage.setItem(LOCAL_PTCV_STORAGE_KEY, JSON.stringify(ptCvList));
  } catch (e) {}

  try {
    const res = await callGasApi({
      action: 'manage_ptcv',
      dict_type: 'PTCV',
      operation: 'ADD',
      kode,
      nama: finalNama,
      produk: produk.join(', ')
    });

    if (res && res.status === 'ok') {
      showFloatingToast({ type: 'upload_success', title: 'PT/CV & Produk Disimpan', message: res.message || `${kode} (${produk.join(', ')}) berhasil diperbarui.`, duration: 4 });
    } else {
      showFloatingToast({ type: 'upload_success', title: 'PT/CV Diperbarui', message: `${kode} (${produk.join(', ')}) berhasil disimpan.`, duration: 4 });
    }
  } catch (err) {
    showFloatingToast({ type: 'upload_success', title: 'PT/CV Diperbarui', message: `${kode} (${produk.join(', ')}) berhasil disimpan.`, duration: 4 });
  }

  document.getElementById('ptcvKodeInput').value = '';
  document.getElementById('ptcvNamaInput').value = '';
  document.getElementById('ptcvProdukInput').value = '';
  populatePtCvDropdowns();
  renderKamusTables();
  if (typeof dashOrdersCache !== 'undefined' && dashOrdersCache.length > 0) {
    if (typeof renderFourRekapTables === 'function') renderFourRekapTables();
    if (typeof renderLaporanSection === 'function') renderLaporanSection();
  }
}

function renderKamusTables() {
  const ptBody = document.getElementById('tablePtCvBody');
  if (ptBody) {
    ptBody.innerHTML = ptCvList.map(p => `
      <tr class="hover:bg-slate-50">
        <td class="p-2.5 font-mono font-black text-indigo-800">(${p.kode})</td>
        <td class="p-2.5 font-bold text-slate-800">${p.nama}</td>
        <td class="p-2.5">
          <div class="flex flex-wrap gap-1">
            ${(p.produk || []).map(pr => `<span class="bg-indigo-100 text-indigo-900 font-mono font-bold text-[10px] px-2 py-0.5 rounded">${pr}</span>`).join('')}
          </div>
        </td>
        <td class="p-2.5 text-right">
          <button type="button" onclick="fillEditPtCv('${p.kode}')" class="bg-indigo-50 hover:bg-indigo-100 text-indigo-700 font-bold px-2.5 py-1 rounded text-[11px]">Edit Produk</button>
        </td>
      </tr>`).join('');
  }

  const searchInp = document.getElementById('searchAliasInput');
  const search = (searchInp ? searchInp.value : '').trim().toUpperCase();
  const filteredAlias = skuAliasList.filter(a => a.mentah.includes(search) || a.hasil.includes(search));
  const aliasBody = document.getElementById('tableAliasBody');
  if (aliasBody) {
    aliasBody.innerHTML = !filteredAlias.length
      ? '<tr><td colspan="3" class="p-3 text-center text-slate-400">Belum ada data kamus.</td></tr>'
      : filteredAlias.map(a => `<tr><td class="p-2 font-mono font-bold">${escapeHtmlAttr(a.mentah)}</td><td class="p-2 font-bold text-emerald-700">${escapeHtmlAttr(a.hasil)}</td><td class="p-2 text-right space-x-2"><button type="button" onclick="fillEditAlias('${escapeHtmlAttr(a.mentah)}', '${escapeHtmlAttr(a.hasil)}')" class="text-blue-600 font-bold">Edit</button><button type="button" onclick="deleteSkuAlias('${escapeHtmlAttr(a.mentah)}')" class="text-rose-600 font-bold">Hapus</button></td></tr>`).join('');
  }

  const utamaBody = document.getElementById('tableUtamaBody');
  if (utamaBody) {
    utamaBody.innerHTML = skuUtamaList.map(u => `<tr><td class="p-2 font-bold">${escapeHtmlAttr(u.kode)}</td><td class="p-2">${u.fast ? 'Ya' : 'Tidak'}</td><td class="p-2 text-right"><button type="button" onclick="deleteSkuUtama('${escapeHtmlAttr(u.kode)}')" class="text-rose-600 font-bold">Hapus</button></td></tr>`).join('');
  }
}

function fillEditAlias(mentah, hasil) {
  document.getElementById('aliasMentah').value = mentah;
  document.getElementById('aliasHasil').value = hasil;
}

async function addSkuAlias() {
  const mentah = document.getElementById('aliasMentah').value.trim().toUpperCase();
  const hasil = document.getElementById('aliasHasil').value.trim().toUpperCase();
  if (!mentah || !hasil) return;

  applyLocalAliasUpdate(mentah, hasil);
  document.getElementById('aliasMentah').value = '';
  document.getElementById('aliasHasil').value = '';

  const res = await callGasApi({ action: 'manage_sku', dict_type: 'ALIAS', operation: 'ADD', mentah, hasil });
  if (res && res.status === 'ok') {
    showFloatingToast({ type: 'upload_success', title: 'Kamus Disimpan', message: res.message, duration: 4 });
    await loadDictionaries();
  } else {
    showFloatingToast({ type: 'error', title: 'Gagal Simpan Kamus', message: (res && res.message) || 'Terjadi kesalahan.', duration: 5 });
  }
}

async function deleteSkuAlias(mentah) {
  if (!confirm(`Hapus ${mentah}?`)) return;
  const res = await callGasApi({ action: 'manage_sku', dict_type: 'ALIAS', operation: 'DELETE', mentah });
  if (res && res.status === 'ok') {
    showFloatingToast({ type: 'delete_success', title: 'Kamus Dihapus', message: res.message, duration: 4 });
    await loadDictionaries();
  } else {
    showFloatingToast({ type: 'error', title: 'Gagal Hapus Kamus', message: (res && res.message) || 'Terjadi kesalahan.', duration: 5 });
  }
}

function handleBulkUploadAlias(e) {
  const file = e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = async function(evt) {
    const wb = XLSX.read(new Uint8Array(evt.target.result), { type: 'array' });
    const rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, defval: "" });
    const items = [];
    let skipped = 0;
    rows.forEach((r, idx) => {
      const c1 = String(r[0] || '').trim().toUpperCase();
      const c2 = String(r[1] || '').trim().toUpperCase();
      if (idx === 0 && /SKU|MENTAH/i.test(c1)) return;
      if (c1 && c2) items.push({ mentah: c1, hasil: c2 });
      else if (c1 || c2) skipped++;
    });
    if (!items.length) {
      showFloatingToast({ type: 'error', title: 'Gagal Bulk Upload', message: 'File Excel tidak berisi pasangan kolom valid.', duration: 5 });
      return;
    }
    const res = await callGasApi({ action: 'bulk_upload_alias', items });
    e.target.value = '';
    if (res && res.status === 'ok') {
      showFloatingToast({
        type: skipped > 0 ? 'partial' : 'upload_success',
        title: skipped > 0 ? 'Bulk Kamus Sebagian' : 'Bulk Kamus Berhasil',
        message: skipped > 0 ? `${res.message} (${skipped} baris kosong/tidak lengkap dilewati)` : res.message,
        duration: 5
      });
      await loadDictionaries();
    } else {
      showFloatingToast({ type: 'error', title: 'Gagal Bulk Kamus', message: (res && res.message) || 'Terjadi kesalahan.', duration: 5 });
    }
  };
  reader.readAsArrayBuffer(file);
}

function downloadTemplateKamus() {
  const ws = XLSX.utils.aoa_to_sheet([["SKU Mentah", "Maksudnya"], ["XYZ-002", "XYZO"]]);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Template_Kamus_SKU");
  XLSX.writeFile(wb, "Template_Bulk_Kamus_SKU.xlsx");
}

async function addSkuUtama() {
  const kode = document.getElementById('utamaKode').value.trim().toUpperCase();
  const fast = document.getElementById('utamaFast').checked;
  if (!kode) return;

  applyLocalUtamaUpdate(kode, kode, fast);
  document.getElementById('utamaKode').value = '';

  const res = await callGasApi({ action: 'manage_sku', dict_type: 'UTAMA', operation: 'ADD', kode, nama: kode, fast });
  if (res && res.status === 'ok') {
    showFloatingToast({ type: 'upload_success', title: 'SKU Utama Ditambahkan', message: res.message, duration: 4 });
    await loadDictionaries();
  } else {
    showFloatingToast({ type: 'error', title: 'Gagal Tambah SKU', message: (res && res.message) || 'Terjadi kesalahan.', duration: 5 });
  }
}

async function deleteSkuUtama(kode) {
  if (!confirm(`Hapus ${kode}?`)) return;
  const res = await callGasApi({ action: 'manage_sku', dict_type: 'UTAMA', operation: 'DELETE', kode });
  if (res && res.status === 'ok') {
    showFloatingToast({ type: 'delete_success', title: 'SKU Utama Dihapus', message: res.message, duration: 4 });
    await loadDictionaries();
  } else {
    showFloatingToast({ type: 'error', title: 'Gagal Hapus SKU', message: (res && res.message) || 'Terjadi kesalahan.', duration: 5 });
  }
}