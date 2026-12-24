// ==========================================
// MODUL PARSER INPUTAN ANA (PASTE TEKS / TABEL EXCEL & UPLOAD FILE .XLSX/.XLS/.CSV)
// Membaca 5 kolom inti: RESI, PRODUK, JML, EKSPEDISI, DASHBOARD (konversi TT1/KR1/MP1 -> Kloter 1)
// + Filter wajib kolom GUDANG = DPK (jika kolom GUDANG ada di file/tabel)
// + Menggabungkan otomatis Nomor Resi duplikat (acak/berjauhan):
//   - SKU beda  -> ditambahkan ke resi utama beserta qty
//   - SKU sama  -> qty otomatis dijumlahkan
// + Forward-fill otomatis pada Grid Spreadsheet jika kolom Resi dikosongkan
// ==========================================

function extractKloterFromDashboard(rawDash, fallbackKloter) {
  const clean = String(rawDash || '').trim().toUpperCase();
  if (!clean || clean === '-' || clean === '--') return fallbackKloter || 'Kloter 1';

  // Contoh: TT1, KR1, MP1 -> Kloter 1 | TT2, MP2 -> Kloter 2 | KLOTER 3 -> Kloter 3
  const matchNum = clean.match(/(\d+)/);
  if (matchNum) {
    return `Kloter ${parseInt(matchNum[1], 10)}`;
  }
  return clean;
}

// Helper: jika SKU sudah ada di resi utama -> jumlahkan qty; jika belum -> tambahkan item baru
function pushOrSumRawItem(targetItems, rawSku, qty) {
  const cleanSku = String(rawSku || '').trim().toUpperCase();
  const cleanQty = Math.max(1, parseInt(qty, 10) || 1);
  if (!cleanSku) return;

  const existing = targetItems.find(it => it.rawSku === cleanSku);
  if (existing) {
    existing.qty += cleanQty;
  } else {
    targetItems.push({ rawSku: cleanSku, qty: cleanQty });
  }
}

function processAnaMatrixRows(rows, fallbackKloter, ptCv) {
  const orderMap = {};
  let totalItemTerbaca = 0;
  let skippedNonDpk = 0;

  if (!rows || rows.length === 0) {
    return { orders: [], totalItemTerbaca: 0, skippedNonDpk: 0 };
  }

  const isEmptyOrDash = (txt) => !txt || /^[-–—\s]+$/.test(txt);

  // Cari baris header (cek hingga 15 baris pertama)
  let headerRowIdx = -1;
  let idxResi = -1;
  let idxProduk = -1;
  let idxJml = -1;
  let idxEkspedisi = -1;
  let idxDashboard = -1;
  let idxOrder = -1;
  let idxGudang = -1;

  for (let r = 0; r < Math.min(rows.length, 15); r++) {
    const cells = (rows[r] || []).map(c =>
      String(c !== undefined && c !== null ? c : '')
        .replace(/[\r\n]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
    );

    const fResi = cells.findIndex(c => /^(resi|nomor\s*resi|no\.?\s*resi|tracking\s*id|awb)$/i.test(c));
    const fProduk = cells.findIndex(c => /^(produk|nama\s*produk|seller\s*sku|sku|kode\s*sku)$/i.test(c));
    const fJml = cells.findIndex(c => /^(jml|jumlah|qty|quantity)$/i.test(c));
    const fExp = cells.findIndex(c => /^(ekspedisi|kurir|jasa\s*kirim|shipping\s*provider(\s*name)?)$/i.test(c));
    const fDash = cells.findIndex(c => /^(dashboard|kloter)$/i.test(c));
    const fOrder = cells.findIndex(c => /^(no\.?\s*pesanan|nomor\s*pesanan|order\s*id)$/i.test(c));
    const fGudang = cells.findIndex(c => /^(gudang|nama\s*gudang|lokasi\s*gudang|warehouse|wh)$/i.test(c));

    if (fResi !== -1 && fProduk !== -1) {
      headerRowIdx = r;
      idxResi = fResi;
      idxProduk = fProduk;
      idxJml = fJml;
      idxEkspedisi = fExp;
      idxDashboard = fDash;
      idxOrder = fOrder;
      idxGudang = fGudang;
      break;
    }
  }

  // Fallback jika user paste baris data tanpa ikut menyalin baris header (urutan 28 kolom standar Ana)
  let startRow = headerRowIdx + 1;
  if (headerRowIdx === -1) {
    const sampleCols = (rows[0] || []).length;
    if (sampleCols >= 25) {
      // Posisi kolom standar format Ana:
      // 11: PRODUK, 12: DASHBOARD, 13: JML, 19: EKSPEDISI, 24: RESI, 25: NO PESANAN
      startRow = 0;
      idxProduk = 11;
      idxDashboard = 12;
      idxJml = 13;
      idxEkspedisi = 19;
      idxResi = 24;
      idxOrder = 25;
      idxGudang = -1;
    } else if (sampleCols >= 7) {
      // Format tabel 7 kolom ringkas
      startRow = 0;
      idxOrder = 0;
      idxProduk = 1;
      idxJml = 2;
      idxResi = 5;
      idxEkspedisi = 6;
      idxGudang = -1;
    } else {
      return { orders: [], totalItemTerbaca: 0, skippedNonDpk: 0 };
    }
  }

  let lastValidResi = '';
  let lastValidOrder = '-';
  let lastValidExp = 'LAINNYA';
  let lastValidKloter = fallbackKloter;
  let lastValidGudang = '';

  for (let r = startRow; r < rows.length; r++) {
    const row = rows[r] || [];
    if (row.length === 0) continue;

    const getCol = (idx) =>
      idx !== -1 && row[idx] !== undefined && row[idx] !== null
        ? String(row[idx]).replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim()
        : '';

    let resi = getCol(idxResi).replace(/\s+/g, '').toUpperCase();
    let rawSku = getCol(idxProduk).toUpperCase();
    const qtyRaw = idxJml !== -1 ? getCol(idxJml).replace(/[^\d]/g, '') : '1';
    const qty = parseInt(qtyRaw, 10) || 1;
    let expRaw = idxEkspedisi !== -1 ? getCol(idxEkspedisi) : '';
    const dashRaw = idxDashboard !== -1 ? getCol(idxDashboard) : '';
    let noOrder = idxOrder !== -1 ? getCol(idxOrder).replace(/\s+/g, '').toUpperCase() : '';
    let gudangVal = idxGudang !== -1 ? getCol(idxGudang).toUpperCase() : '';

    if (isEmptyOrDash(resi)) resi = '';
    if (isEmptyOrDash(rawSku)) rawSku = '';
    if (isEmptyOrDash(expRaw)) expRaw = '';
    if (isEmptyOrDash(noOrder)) noOrder = '';
    if (isEmptyOrDash(gudangVal)) gudangVal = '';

    const rowKloter = extractKloterFromDashboard(dashRaw, lastValidKloter || fallbackKloter);

    // Forward-fill jika ada sel Resi yang di-merge ke bawah
    if (resi) {
      lastValidResi = resi;
      lastValidOrder = noOrder || '-';
      if (expRaw) lastValidExp = expRaw;
      if (dashRaw) lastValidKloter = rowKloter;
      lastValidGudang = gudangVal;
    } else if (lastValidResi && rawSku) {
      resi = lastValidResi;
      if (!noOrder) noOrder = lastValidOrder;
      if (!expRaw) expRaw = lastValidExp;
      if (!gudangVal) gudangVal = lastValidGudang;
    }

    if (!resi || !rawSku) continue;

    // FILTER WAJIB GUDANG = DPK (hanya aktif jika kolom GUDANG ditemukan)
    if (idxGudang !== -1) {
      if (gudangVal !== 'DPK') {
        skippedNonDpk++;
        continue;
      }
    }

    totalItemTerbaca++;

    const finalExp = expRaw || lastValidExp || 'LAINNYA';
    const finalOrder = noOrder || '-';

    // Gabungkan otomatis apabila RESI sama muncul lagi (baik berurutan maupun di baris atas/bawah acak)
    if (!orderMap[resi]) {
      orderMap[resi] = {
        sumber: 'Ana',
        no_order: finalOrder,
        resi: resi,
        ekspedisi_raw: finalExp,
        ekspedisi_group: typeof mapEkspedisiGroup === 'function' ? mapEkspedisiGroup(finalExp) : finalExp.toUpperCase(),
        raw_items: [],
        kloter: rowKloter,
        pt_cv: ptCv
      };
    } else {
      // Jika No. Pesanan berbeda pada Resi yang sama, catat keduanya tanpa duplikat
      if (finalOrder !== '-' && orderMap[resi].no_order !== '-' && !orderMap[resi].no_order.includes(finalOrder)) {
        orderMap[resi].no_order = `${orderMap[resi].no_order}, ${finalOrder}`;
      } else if (orderMap[resi].no_order === '-' && finalOrder !== '-') {
        orderMap[resi].no_order = finalOrder;
      }
      // Jika ekspedisi sebelumnya masih LAINNYA, pakai ekspedisi valid dari baris duplikat
      if (orderMap[resi].ekspedisi_group === 'LAINNYA' && finalExp && finalExp !== 'LAINNYA') {
        orderMap[resi].ekspedisi_raw = finalExp;
        orderMap[resi].ekspedisi_group = typeof mapEkspedisiGroup === 'function' ? mapEkspedisiGroup(finalExp) : finalExp.toUpperCase();
      }
    }

    // SKU beda -> tambah item baru; SKU sama -> jumlahkan qty
    pushOrSumRawItem(orderMap[resi].raw_items, rawSku, qty);
  }

  return {
    orders: Object.values(orderMap),
    totalItemTerbaca,
    skippedNonDpk
  };
}

// 1A. PARSE DARI PASTE TEKS (MENDUKUNG TABEL EXCEL/SHEETS BERTAB MAUPUN FORMAT VERTIKAL 7 BARIS)
function parseDataAna() {
  const rawEl = document.getElementById('rawTextAna');
  const raw = rawEl ? rawEl.value.trim() : '';
  if (!raw) {
    alert("Tempel data dari Ana atau upload file Excel terlebih dahulu!");
    return;
  }

  const kloterEl = document.getElementById('inputKloter');
  const ptCvEl = document.getElementById('inputPtCv');
  const fallbackKloter = kloterEl ? kloterEl.value.trim() : 'Kloter 1';
  const ptCv = ptCvEl ? ptCvEl.value.trim().toUpperCase() : '';
  const statusEl = document.getElementById('anaStatusText');

  const rawLines = raw.split(/\r?\n/).filter(l => l.trim() !== '');
  const hasTabRows = rawLines.some(l => l.includes('\t'));

  let newlyParsed = [];
  let totalBarisItem = 0;
  let skippedNonDpk = 0;

  if (hasTabRows) {
    // Parse paste tabel horizontal (dari Excel / Google Sheets)
    const matrix = rawLines.map(line => line.split('\t'));
    const result = processAnaMatrixRows(matrix, fallbackKloter, ptCv);
    newlyParsed = result.orders;
    totalBarisItem = result.totalItemTerbaca;
    skippedNonDpk = result.skippedNonDpk;
  } else {
    // Parse format lama: copy-paste vertikal 7 baris per item
    const lines = rawLines.map(l => l.trim()).filter(Boolean);
    const dataLines = lines.filter(l =>
      !/^(Order ID|Seller SKU|Quantity|SKU Unit|SKU Subtotal|Tracking ID|Shipping Provider)/i.test(l)
    );

    const orderMap = {};
    for (let i = 0; i + 6 < dataLines.length; i += 7) {
      const orderId = dataLines[i].toUpperCase();
      const rawSku = dataLines[i + 1].toUpperCase();
      const qty = parseInt(String(dataLines[i + 2]).replace(/[^\d]/g, ''), 10) || 1;
      const resi = dataLines[i + 5].replace(/\s+/g, '').toUpperCase();
      const expRaw = dataLines[i + 6];

      if (!resi || !rawSku) continue;
      totalBarisItem++;

      if (!orderMap[resi]) {
        orderMap[resi] = {
          sumber: 'Ana',
          no_order: orderId || '-',
          resi: resi,
          ekspedisi_raw: expRaw,
          ekspedisi_group: typeof mapEkspedisiGroup === 'function' ? mapEkspedisiGroup(expRaw) : expRaw,
          raw_items: [],
          kloter: fallbackKloter,
          pt_cv: ptCv
        };
      } else if (orderId && orderMap[resi].no_order !== '-' && !orderMap[resi].no_order.includes(orderId)) {
        orderMap[resi].no_order = `${orderMap[resi].no_order}, ${orderId}`;
      }
      pushOrSumRawItem(orderMap[resi].raw_items, rawSku, qty);
    }
    newlyParsed = Object.values(orderMap);
  }

  if (newlyParsed.length === 0) {
    alert(
      skippedNonDpk > 0
        ? `Tidak ada baris DPK yang terbaca (${skippedNonDpk} baris non-DPK dilewati).`
        : "Tidak ada data valid terbaca. Pastikan kolom RESI dan PRODUK ikut tersalin."
    );
    return;
  }

  if (typeof appendOrdersToQueue === 'function') {
    appendOrdersToQueue(newlyParsed);
  }

  if (rawEl) rawEl.value = '';
  if (statusEl) {
    const skipInfo = skippedNonDpk > 0 ? ` | ${skippedNonDpk} baris non-DPK dilewati` : '';
    statusEl.innerText = `Selesai! ${totalBarisItem} baris DPK digabung menjadi +${newlyParsed.length} resi Ana${skipInfo} (Total antrean: ${parsedOrdersBuffer.length} resi).`;
  }
}

// 1B. PARSE DARI UPLOAD FILE EXCEL (.XLSX / .XLS / .CSV) PADA TAB INPUTAN ANA
async function parseExcelAna(e) {
  const files = Array.from(e.target.files || []);
  if (!files.length) return;

  const kloterEl = document.getElementById('inputKloter');
  const ptCvEl = document.getElementById('inputPtCv');
  const fallbackKloter = kloterEl ? kloterEl.value.trim() : 'Kloter 1';
  const ptCv = ptCvEl ? ptCvEl.value.trim().toUpperCase() : '';
  const statusEl = document.getElementById('anaStatusText');

  const combinedOrderMap = {};
  let totalBarisItem = 0;
  let totalSkippedNonDpk = 0;

  try {
    for (let fIdx = 0; fIdx < files.length; fIdx++) {
      const file = files[fIdx];
      if (statusEl) {
        statusEl.innerText = `Memproses Excel Ana (${fIdx + 1}/${files.length}): ${file.name}...`;
      }

      const arrayBuffer = await file.arrayBuffer();
      const data = new Uint8Array(arrayBuffer);
      const workbook = XLSX.read(data, { type: 'array', raw: false });

      // Ambil sheet visible pertama
      let targetSheetName = workbook.SheetNames[0];
      if (workbook.Workbook && Array.isArray(workbook.Workbook.Sheets)) {
        const visibleSheet = workbook.Workbook.Sheets.find(s => !s.Hidden);
        if (visibleSheet) targetSheetName = visibleSheet.name;
      }

      const sheet = workbook.Sheets[targetSheetName];
      const aoaRows = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '', raw: false });

      const result = processAnaMatrixRows(aoaRows, fallbackKloter, ptCv);
      totalBarisItem += result.totalItemTerbaca;
      totalSkippedNonDpk += result.skippedNonDpk;

      result.orders.forEach(ord => {
        if (!combinedOrderMap[ord.resi]) {
          combinedOrderMap[ord.resi] = ord;
        } else {
          ord.raw_items.forEach(it => {
            pushOrSumRawItem(combinedOrderMap[ord.resi].raw_items, it.rawSku, it.qty);
          });
          if (ord.no_order !== '-' && combinedOrderMap[ord.resi].no_order !== '-' && !combinedOrderMap[ord.resi].no_order.includes(ord.no_order)) {
            combinedOrderMap[ord.resi].no_order = `${combinedOrderMap[ord.resi].no_order}, ${ord.no_order}`;
          }
        }
      });
    }

    const newlyParsed = Object.values(combinedOrderMap);
    if (newlyParsed.length === 0) {
      alert(
        totalSkippedNonDpk > 0
          ? `Tidak ada data gudang DPK yang ditemukan (${totalSkippedNonDpk} baris non-DPK dilewati).`
          : "Kolom RESI dan PRODUK tidak ditemukan di file Excel Ana."
      );
      e.target.value = '';
      return;
    }

    if (typeof appendOrdersToQueue === 'function') {
      appendOrdersToQueue(newlyParsed);
    }

    e.target.value = '';
    if (statusEl) {
      const skipInfo = totalSkippedNonDpk > 0 ? ` | ${totalSkippedNonDpk} baris non-DPK dilewati` : '';
      statusEl.innerText = `Selesai! ${totalBarisItem} baris DPK digabung menjadi +${newlyParsed.length} resi Ana${skipInfo} (Total antrean: ${parsedOrdersBuffer.length} resi).`;
    }
  } catch (err) {
    console.error(err);
    alert("Gagal membaca file Excel Ana: " + err.message);
    e.target.value = '';
  }
}

// =========================================================================
// GRID SPREADSHEET PASTE — INPUTAN ANA
// =========================================================================

let anaGridInitialized = false;

function toggleAnaSpreadsheetGrid() {
  const wrap = document.getElementById('anaSpreadsheetWrapper');
  const btn = document.getElementById('btnToggleAnaGrid');
  if (!wrap || !btn) return;
  const isHidden = wrap.classList.toggle('hidden');
  if (!isHidden && !anaGridInitialized) {
    addAnaGridRows(8);
    anaGridInitialized = true;
  }
  btn.innerHTML = isHidden ?
    '<span>&#128202; Paste dari Spreadsheet</span>' :
    '<span>&#10005; Tutup Grid Spreadsheet</span>';
}

function addAnaGridRows(count = 5) {
  const tbody = document.getElementById('anaGridBody');
  if (!tbody) return;
  const startIdx = tbody.children.length;
  for (let i = 0; i < count; i++) {
    const tr = document.createElement('tr');
    tr.className = 'hover:bg-sky-50/40';
    tr.innerHTML = `
      <td class="border border-slate-200 text-center text-[10px] text-slate-400 font-mono row-num">${startIdx + i + 1}</td>
      <td class="border border-slate-200 p-0"><input type="text" data-col="0" placeholder="No. Pesanan / -" class="ana-cell w-full px-2 py-1.5 text-xs font-mono uppercase focus:bg-sky-50 focus:outline-none" /></td>
      <td class="border border-slate-200 p-0"><input type="text" data-col="1" placeholder="No. Resi" class="ana-cell w-full px-2 py-1.5 text-xs font-mono font-bold uppercase focus:bg-sky-50 focus:outline-none" /></td>
      <td class="border border-slate-200 p-0"><input type="text" data-col="2" placeholder="SKU" class="ana-cell w-full px-2 py-1.5 text-xs font-mono uppercase focus:bg-sky-50 focus:outline-none" /></td>
      <td class="border border-slate-200 p-0"><input type="number" min="1" data-col="3" placeholder="1" class="ana-cell w-full px-1 py-1.5 text-xs text-center font-mono focus:bg-sky-50 focus:outline-none" /></td>
      <td class="border border-slate-200 p-0"><input type="text" data-col="4" placeholder="Ekspedisi" class="ana-cell w-full px-2 py-1.5 text-xs uppercase focus:bg-sky-50 focus:outline-none" /></td>
      <td class="border border-slate-200 text-center"><button type="button" onclick="removeAnaGridRow(this)" class="text-rose-500 hover:text-rose-700 font-bold text-xs px-1">&times;</button></td>
    `;
    tbody.appendChild(tr);
  }
  bindAnaGridPasteEvents();
  renumberAnaGridRows();
}

function removeAnaGridRow(btn) {
  const tr = btn.closest('tr');
  if (tr) tr.remove();
  renumberAnaGridRows();
}

function renumberAnaGridRows() {
  const rows = document.querySelectorAll('#anaGridBody tr');
  rows.forEach((tr, i) => {
    const numCell = tr.querySelector('.row-num');
    if (numCell) numCell.innerText = i + 1;
  });
}

function clearAnaGridRows() {
  const tbody = document.getElementById('anaGridBody');
  if (!tbody) return;
  tbody.innerHTML = '';
  addAnaGridRows(8);
}

function fillEmptyNoOrderInAnaGrid(mode) {
  const rows = document.querySelectorAll('#anaGridBody tr');
  rows.forEach(tr => {
    const orderInp = tr.querySelector('input[data-col="0"]');
    const resiInp = tr.querySelector('input[data-col="1"]');
    const resiVal = (resiInp?.value || '').trim().toUpperCase();
    if (resiVal && !(orderInp?.value || '').trim()) {
      orderInp.value = mode === 'RESI' ? resiVal : '-';
    }
  });
}

function bindAnaGridPasteEvents() {
  const tbody = document.getElementById('anaGridBody');
  if (!tbody || tbody.dataset.pasteBound === '1') return;
  tbody.dataset.pasteBound = '1';

  tbody.addEventListener('paste', function (e) {
    const target = e.target;
    if (!target || !target.classList.contains('ana-cell')) return;

    const rawText = (e.clipboardData || window.clipboardData).getData('text');
    if (!rawText || (!rawText.includes('\t') && !rawText.includes('\n'))) return;

    e.preventDefault();
    const lines = rawText.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n').filter(l => l.trim() !== '');
    if (!lines.length) return;

    const startTr = target.closest('tr');
    const allTrs = Array.from(tbody.querySelectorAll('tr'));
    const startRowIdx = allTrs.indexOf(startTr);
    const startColIdx = parseInt(target.getAttribute('data-col'), 10) || 0;

    const neededRows = startRowIdx + lines.length;
    if (neededRows > allTrs.length) {
      addAnaGridRows(neededRows - allTrs.length + 2);
    }

    const updatedTrs = Array.from(tbody.querySelectorAll('tr'));
    lines.forEach((line, rOffset) => {
      const cells = line.split('\t');
      const tr = updatedTrs[startRowIdx + rOffset];
      if (!tr) return;
      cells.forEach((val, cOffset) => {
        const colIdx = startColIdx + cOffset;
        if (colIdx > 4) return;
        const inp = tr.querySelector(`input[data-col="${colIdx}"]`);
        if (inp) {
          let cleanVal = val.trim();
          if (colIdx === 3) {
            const num = parseInt(cleanVal.replace(/[^\d]/g, ''), 10);
            cleanVal = num > 0 ? String(num) : '1';
          } else {
            cleanVal = cleanVal.toUpperCase();
          }
          inp.value = cleanVal;
        }
      });
    });
  });
}

function parseAnaCellItems(skuText, defaultQty) {
  const cleanText = String(skuText || '').trim().toUpperCase();
  if (!cleanText) return [];
  const qtyBase = Math.max(1, parseInt(defaultQty, 10) || 1);

  // Mendukung jika dalam 1 sel SKU ditempel gabungan seperti "XYZO 2 + XYZT 1" atau "XYZO(2), XYZT(1)"
  const parts = cleanText.split(/[,;\n+]+/).map(s => s.trim()).filter(Boolean);
  if (parts.length > 1) {
    return parts.map(p => {
      const m = p.match(/^([A-Z0-9\-_]+)\s*(?:X|\*|\()?\s*(\d+)\)?$/i);
      if (m) return { rawSku: m[1].toUpperCase(), qty: parseInt(m[2], 10) || 1 };
      return { rawSku: p, qty: qtyBase };
    });
  }
  return [{ rawSku: cleanText, qty: qtyBase }];
}

function submitAnaGridToQueue() {
  const kloter = document.getElementById('inputKloter')?.value.trim() || '-';
  const pt_cv = document.getElementById('inputPtCv')?.value.trim() || '';
  const rows = Array.from(document.querySelectorAll('#anaGridBody tr'));

  const groupedByResi = {};
  let validRowCount = 0;
  let skippedNoResi = 0;

  // Forward-fill untuk baris lanjutan yang kolom No. Resi / Pesanan / Ekspedisi-nya kosong
  let lastValidResi = '';
  let lastValidOrder = '-';
  let lastValidExpRaw = '';
  let lastValidExpGroup = 'LAINNYA';

  rows.forEach((tr, idx) => {
    const noOrderRaw = (tr.querySelector('input[data-col="0"]')?.value || '').trim().toUpperCase();
    let resi = (tr.querySelector('input[data-col="1"]')?.value || '').trim().toUpperCase().replace(/\s+/g, '');
    const skuRaw = (tr.querySelector('input[data-col="2"]')?.value || '').trim().toUpperCase();
    const qtyVal = parseInt(tr.querySelector('input[data-col="3"]')?.value || '1', 10) || 1;
    let expRaw = (tr.querySelector('input[data-col="4"]')?.value || '').trim().toUpperCase();

    if (!noOrderRaw && !resi && !skuRaw && !expRaw) return;
    if (idx === 0 && (/RESI|TRACKING/i.test(resi) || /PESANAN|ORDER/i.test(noOrderRaw))) return;

    // Bersihkan tanda strip tunggal agar dianggap kosong untuk forward-fill
    if (resi === '-') resi = '';

    // Jika resi ada -> simpan sebagai acuan baris berikutnya
    if (resi) {
      lastValidResi = resi;
      lastValidOrder = noOrderRaw || '-';
      if (expRaw && expRaw !== '-') {
        lastValidExpRaw = expRaw;
        lastValidExpGroup = typeof mapEkspedisiGroup === 'function' ? mapEkspedisiGroup(expRaw) : expRaw;
      } else {
        lastValidExpRaw = '';
        lastValidExpGroup = 'LAINNYA';
      }
    } else if (lastValidResi && skuRaw) {
      // Baris lanjutan tanpa resi: otomatis ikut ke resi valid di atasnya
      resi = lastValidResi;
      if (!expRaw || expRaw === '-') {
        expRaw = lastValidExpRaw;
      }
    }

    if (!resi || !skuRaw) {
      skippedNoResi++;
      return;
    }

    const noOrder = (noOrderRaw && noOrderRaw !== '-') ? noOrderRaw : (lastValidOrder || '-');
    const expGroup = expRaw
      ? (typeof mapEkspedisiGroup === 'function' ? mapEkspedisiGroup(expRaw) : expRaw)
      : (lastValidExpGroup || 'LAINNYA');
    const items = parseAnaCellItems(skuRaw, qtyVal);

    if (!groupedByResi[resi]) {
      groupedByResi[resi] = {
        resi,
        no_order: noOrder,
        ekspedisi_raw: expRaw || expGroup,
        ekspedisi_group: expGroup,
        raw_items: [],
        kloter,
        pt_cv,
        sumber: 'ANA_GRID'
      };
    } else {
      if (noOrder !== '-' && groupedByResi[resi].no_order === '-') {
        groupedByResi[resi].no_order = noOrder;
      } else if (noOrder !== '-' && !groupedByResi[resi].no_order.includes(noOrder)) {
        groupedByResi[resi].no_order += `, ${noOrder}`;
      }
      if (expGroup !== 'LAINNYA' && groupedByResi[resi].ekspedisi_group === 'LAINNYA') {
        groupedByResi[resi].ekspedisi_group = expGroup;
        groupedByResi[resi].ekspedisi_raw = expRaw;
      }
    }

    items.forEach(it => {
      pushOrSumRawItem(groupedByResi[resi].raw_items, it.rawSku, it.qty);
    });
    validRowCount++;
  });

  const ordersList = Object.values(groupedByResi);
  if (!ordersList.length) {
    showFloatingToast({
      type: 'error',
      title: 'Grid Ana Kosong / Belum Lengkap',
      message: 'Pastikan minimal kolom No. Resi dan SKU sudah terisi.',
      duration: 5
    });
    return;
  }

  appendOrdersToQueue(ordersList);

  const statusEl = document.getElementById('anaStatusText');
  if (statusEl) {
    statusEl.innerText = `Grid Ana: ${validRowCount} baris digabung menjadi ${ordersList.length} resi unik di antrean.` +
      (skippedNoResi > 0 ? ` (${skippedNoResi} baris tanpa resi/SKU dilewati)` : '');
  }

  showFloatingToast({
    type: skippedNoResi > 0 ? 'partial' : 'upload_success',
    title: `Grid Ana Masuk Antrean (${ordersList.length} Resi)`,
    message: skippedNoResi > 0 ?
      `${validRowCount} baris diproses, ${skippedNoResi} baris tidak lengkap dilewati.` :
      `Seluruh ${validRowCount} baris berhasil digabung ke antrean preview.`,
    duration: 5
  });
}