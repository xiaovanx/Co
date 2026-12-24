// ==========================================
// MODUL PARSER EXCEL INPUTAN KILAT (SHEET1, 5 LAYOUT HEADER, DEFAULT SHOPEE KILAT)
// Tahan terhadap horizontal & vertical merged cells, filter semua tanda strip,
// forward-fill otomatis pada Excel & Grid, & gabung resi sama + jumlahkan Qty SKU sama
// ==========================================

// Helper aman (tidak bentrok dengan fungsi global di ana-parser.js / libur-parser.js)
function kilatPushOrSumItem(targetItems, rawSku, qty) {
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

async function parseExcelKilat(e) {
  const files = Array.from(e.target.files || []);
  if (!files.length) return;
  
  const kloterEl = document.getElementById('inputKloter');
  const ptCvEl = document.getElementById('inputPtCv');
  const kloter = kloterEl ? kloterEl.value.trim() : 'Kloter 1';
  const ptCv = ptCvEl ? ptCvEl.value.trim().toUpperCase() : '';
  const statusEl = document.getElementById('excelStatusText');
  
  const orderMap = {};
  let totalBarisTerbaca = 0;
  
  try {
    for (let fIdx = 0; fIdx < files.length; fIdx++) {
      const file = files[fIdx];
      if (statusEl) {
        statusEl.innerText = `Memproses Sheet1 Excel (${fIdx + 1}/${files.length}): ${file.name}...`;
      }
      
      const arrayBuffer = await file.arrayBuffer();
      const data = new Uint8Array(arrayBuffer);
      const workbook = XLSX.read(data, { type: 'array', raw: false });
      
      // Ambil Sheet1 (atau sheet visible pertama jika ada hidden sheet di awal)
      let targetSheetName = workbook.SheetNames.find(n => /^sheet\s*1$/i.test(n.trim()));
      if (!targetSheetName && workbook.Workbook && Array.isArray(workbook.Workbook.Sheets)) {
        const visibleSheet = workbook.Workbook.Sheets.find(s => !s.Hidden);
        if (visibleSheet) targetSheetName = visibleSheet.name;
      }
      if (!targetSheetName) targetSheetName = workbook.SheetNames[0];
      
      const sheet = workbook.Sheets[targetSheetName];
      if (!sheet || !sheet['!ref']) continue;
      
      const range = XLSX.utils.decode_range(sheet['!ref']);
      
      const getCellText = (r, c) => {
        if (c < 0 || c > range.e.c) return '';
        const addr = XLSX.utils.encode_cell({ r, c });
        const cell = sheet[addr];
        if (!cell) return '';
        const val = cell.w !== undefined && cell.w !== null ? cell.w : cell.v;
        return String(val !== undefined && val !== null ? val : '')
          .replace(/[\r\n]+/g, ' ')
          .replace(/\s+/g, ' ')
          .trim();
      };
      
      const isEmptyOrDash = (txt) => !txt || /^[-–—\s]+$/.test(txt);
      
      // Cari baris header (cek hingga 15 baris pertama)
      let headerRowIdx = -1;
      let idxResi = -1;
      let idxSku = -1;
      let idxQty = -1;
      let idxOrder = -1;
      let isLayoutHijau = false;
      
      for (let r = range.s.r; r <= Math.min(range.e.r, range.s.r + 15); r++) {
        let foundResi = -1;
        let foundSku = -1;
        let foundQty = -1;
        let foundOrder = -1;
        let hasSubtotalHeader = false;
        
        for (let c = range.s.c; c <= range.e.c; c++) {
          const headerTxt = getCellText(r, c);
          if (!headerTxt) continue;
          
          if (/subtotal\s*produk|voucher\s*toko/i.test(headerTxt)) {
            hasSubtotalHeader = true;
          }
          if (foundResi === -1 && /^(nomor\s*resi|no\.?\s*resi|tracking\s*id|awb)$/i.test(headerTxt)) {
            foundResi = c;
          } else if (foundSku === -1 && /^(sku|seller\s*sku|kode\s*sku)$/i.test(headerTxt)) {
            foundSku = c;
          } else if (foundQty === -1 && /^(jumlah|qty|quantity)$/i.test(headerTxt)) {
            foundQty = c;
          } else if (foundOrder === -1 && /^(nomor\s*pesanan|no\.?\s*pesanan|order\s*id)$/i.test(headerTxt)) {
            foundOrder = c;
          }
        }
        
        if (foundResi !== -1 && foundSku !== -1) {
          headerRowIdx = r;
          idxResi = foundResi;
          idxSku = foundSku;
          idxQty = foundQty;
          idxOrder = foundOrder;
          isLayoutHijau = hasSubtotalHeader && idxSku > idxResi;
          break;
        }
      }
      
      if (headerRowIdx === -1) {
        alert(`Header kolom "Nomor Resi" dan "SKU" tidak ditemukan di "${targetSheetName}" (${file.name}).`);
        continue;
      }
      
      let lastValidResi = '';
      let lastValidOrder = '-';
      
      for (let r = headerRowIdx + 1; r <= range.e.r; r++) {
        let resi = getCellText(r, idxResi).replace(/\s+/g, '').toUpperCase();
        let noOrder = idxOrder !== -1 ? getCellText(r, idxOrder).replace(/\s+/g, '').toUpperCase() : '';
        
        if (isEmptyOrDash(resi)) resi = '';
        if (isEmptyOrDash(noOrder)) noOrder = '';
        
        let rawSku = '';
        let qty = 1;
        
        if (isLayoutHijau) {
          // KHUSUS LAYOUT HIJAU:
          // Urutan setelah Nomor Resi adalah: [Subtotal Produk] -> [Voucher Toko] -> [SKU] -> [Jumlah]
          // Scan semua sel non-kosong di sebelah kanan idxResi agar tidak terpengaruh lebar merged cell!
          const rightCells = [];
          for (let c = idxResi + 1; c <= range.e.c; c++) {
            const val = getCellText(r, c);
            if (val !== '') {
              rightCells.push({ col: c, val: val });
            }
          }
          
          const skuCellIdx = rightCells.findIndex(item =>
            !isEmptyOrDash(item.val) && !/^rp\.?\s*\d/i.test(item.val)
          );
          
          if (skuCellIdx !== -1) {
            rawSku = rightCells[skuCellIdx].val.toUpperCase();
            const nextCell = rightCells[skuCellIdx + 1];
            if (nextCell) {
              const parsedNum = parseInt(nextCell.val.replace(/[^\d]/g, ''), 10);
              if (!isNaN(parsedNum) && parsedNum > 0) {
                qty = parsedNum;
              }
            }
          }
        } else {
          // LAYOUT BIRU & STANDAR LAINNYA:
          rawSku = getCellText(r, idxSku).toUpperCase();
          if (isEmptyOrDash(rawSku)) rawSku = '';
          const qtyRaw = idxQty !== -1 ? getCellText(r, idxQty).replace(/[^\d]/g, '') : '1';
          qty = parseInt(qtyRaw, 10) || 1;
        }
        
        // Forward-fill Nomor Resi jika di-merge vertikal ke bawah
        if (resi) {
          lastValidResi = resi;
          lastValidOrder = noOrder || '-';
        } else if (lastValidResi && rawSku) {
          resi = lastValidResi;
          if (!noOrder) noOrder = lastValidOrder;
        }
        
        if (!resi || !rawSku) continue;
        totalBarisTerbaca++;
        
        const finalOrder = noOrder || '-';

        // Gabungkan otomatis semua SKU & Qty yang memiliki Nomor Resi sama
        if (!orderMap[resi]) {
          orderMap[resi] = {
            sumber: 'Kilat',
            no_order: finalOrder,
            resi: resi,
            ekspedisi_raw: 'SHOPEE KILAT',
            ekspedisi_group: 'SHOPEE KILAT',
            raw_items: [],
            kloter: kloter,
            pt_cv: ptCv
          };
        } else if (finalOrder !== '-') {
          if (orderMap[resi].no_order === '-') {
            orderMap[resi].no_order = finalOrder;
          } else if (!orderMap[resi].no_order.includes(finalOrder)) {
            orderMap[resi].no_order = `${orderMap[resi].no_order}, ${finalOrder}`;
          }
        }
        
        kilatPushOrSumItem(orderMap[resi].raw_items, rawSku, qty);
      }
    }
    
    const newlyParsed = Object.values(orderMap);
    
    if (typeof appendOrdersToQueue === 'function') {
      appendOrdersToQueue(newlyParsed);
    } else {
      if (!Array.isArray(window.parsedOrdersBuffer)) window.parsedOrdersBuffer = [];
      const mergeMap = {};
      window.parsedOrdersBuffer.forEach(item => { mergeMap[item.resi] = item; });
      newlyParsed.forEach(inc => {
        if (!mergeMap[inc.resi]) {
          mergeMap[inc.resi] = inc;
        } else {
          mergeMap[inc.resi].raw_items = mergeMap[inc.resi].raw_items || [];
          (inc.raw_items || []).forEach(it => {
            kilatPushOrSumItem(mergeMap[inc.resi].raw_items, it.rawSku, it.qty);
          });
        }
      });
      window.parsedOrdersBuffer = Object.values(mergeMap);
      if (typeof recalculateParsedBuffer === 'function') recalculateParsedBuffer();
    }
    
    e.target.value = '';
    if (statusEl) {
      statusEl.innerText = `Selesai! ${totalBarisTerbaca} baris item digabung menjadi +${newlyParsed.length} resi SHOPEE KILAT (Total antrean: ${parsedOrdersBuffer.length} resi).`;
    }
  } catch (err) {
    console.error(err);
    alert("Gagal membaca file Excel: " + err.message);
    e.target.value = '';
  }
}

// =========================================================================
// GRID SPREADSHEET PASTE — INPUTAN SHOPEE KILAT
// Kriteria sama persis dengan Excel Kilat:
// 1. Ekspedisi wajib 'SHOPEE KILAT'
// 2. Baris lanjutan tanpa resi (tapi ada SKU) otomatis forward-fill ke resi di atasnya
// 3. Resi sama otomatis digabung SKU-nya & dijumlahkan Qty-nya
// =========================================================================

let kilatGridInitialized = false;

function toggleKilatSpreadsheetGrid() {
  const wrap = document.getElementById('kilatSpreadsheetWrapper');
  const btn = document.getElementById('btnToggleKilatGrid');
  if (!wrap || !btn) return;
  const isHidden = wrap.classList.toggle('hidden');
  if (!isHidden && !kilatGridInitialized) {
    addKilatGridRows(8);
    kilatGridInitialized = true;
  }
  btn.innerHTML = isHidden ?
    '<span>&#128202; Paste dari Spreadsheet</span>' :
    '<span>&#10005; Tutup Grid Spreadsheet</span>';
}

function addKilatGridRows(count = 5) {
  const tbody = document.getElementById('kilatGridBody');
  if (!tbody) return;
  const startIdx = tbody.children.length;
  for (let i = 0; i < count; i++) {
    const tr = document.createElement('tr');
    tr.className = 'hover:bg-amber-50/50';
    tr.innerHTML = `
      <td class="border border-slate-200 text-center text-[10px] text-slate-400 font-mono row-num">${startIdx + i + 1}</td>
      <td class="border border-slate-200 p-0"><input type="text" data-col="0" placeholder="No. Pesanan / -" class="kilat-cell w-full px-2 py-1.5 text-xs font-mono uppercase focus:bg-amber-50 focus:outline-none" /></td>
      <td class="border border-slate-200 p-0"><input type="text" data-col="1" placeholder="No. Resi (Wajib)" class="kilat-cell w-full px-2 py-1.5 text-xs font-mono font-bold uppercase focus:bg-amber-50 focus:outline-none" /></td>
      <td class="border border-slate-200 p-0"><input type="text" data-col="2" placeholder="SKU" class="kilat-cell w-full px-2 py-1.5 text-xs font-mono uppercase focus:bg-amber-50 focus:outline-none" /></td>
      <td class="border border-slate-200 p-0"><input type="number" min="1" data-col="3" placeholder="1" class="kilat-cell w-full px-1 py-1.5 text-xs text-center font-mono focus:bg-amber-50 focus:outline-none" /></td>
      <td class="border border-slate-200 bg-amber-50/70 text-center text-[10px] font-extrabold text-amber-900 px-1.5">SHOPEE KILAT</td>
      <td class="border border-slate-200 text-center"><button type="button" onclick="removeKilatGridRow(this)" class="text-rose-500 hover:text-rose-700 font-bold text-xs px-1">&times;</button></td>
    `;
    tbody.appendChild(tr);
  }
  bindKilatGridPasteEvents();
  renumberKilatGridRows();
}

function removeKilatGridRow(btn) {
  const tr = btn.closest('tr');
  if (tr) tr.remove();
  renumberKilatGridRows();
}

function renumberKilatGridRows() {
  const rows = document.querySelectorAll('#kilatGridBody tr');
  rows.forEach((tr, i) => {
    const numCell = tr.querySelector('.row-num');
    if (numCell) numCell.innerText = i + 1;
  });
}

function clearKilatGridRows() {
  const tbody = document.getElementById('kilatGridBody');
  if (!tbody) return;
  tbody.innerHTML = '';
  addKilatGridRows(8);
}

function fillEmptyNoOrderInKilatGrid(mode) {
  const rows = document.querySelectorAll('#kilatGridBody tr');
  rows.forEach(tr => {
    const orderInp = tr.querySelector('input[data-col="0"]');
    const resiInp = tr.querySelector('input[data-col="1"]');
    const resiVal = (resiInp?.value || '').trim().toUpperCase();
    if (resiVal && !(orderInp?.value || '').trim()) {
      orderInp.value = mode === 'RESI' ? resiVal : '-';
    }
  });
}

function bindKilatGridPasteEvents() {
  const tbody = document.getElementById('kilatGridBody');
  if (!tbody || tbody.dataset.pasteBound === '1') return;
  tbody.dataset.pasteBound = '1';
  
  tbody.addEventListener('paste', function(e) {
    const target = e.target;
    if (!target || !target.classList.contains('kilat-cell')) return;
    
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
      addKilatGridRows(neededRows - allTrs.length + 2);
    }
    
    const updatedTrs = Array.from(tbody.querySelectorAll('tr'));
    lines.forEach((line, rOffset) => {
      const cells = line.split('\t');
      const tr = updatedTrs[startRowIdx + rOffset];
      if (!tr) return;
      cells.forEach((val, cOffset) => {
        const colIdx = startColIdx + cOffset;
        if (colIdx > 3) return;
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

function submitKilatGridToQueue() {
  const kloter = document.getElementById('inputKloter')?.value.trim() || '-';
  const pt_cv = document.getElementById('inputPtCv')?.value.trim() || '';
  const rows = Array.from(document.querySelectorAll('#kilatGridBody tr'));
  
  const groupedByResi = {};
  let validRowCount = 0;
  let skippedNoResi = 0;

  // Forward-fill untuk baris lanjutan yang kolom No. Resi / No. Pesanan-nya kosong
  let lastValidResi = '';
  let lastValidOrder = '-';
  
  rows.forEach((tr, idx) => {
    const noOrderRaw = (tr.querySelector('input[data-col="0"]')?.value || '').trim().toUpperCase();
    let resi = (tr.querySelector('input[data-col="1"]')?.value || '').trim().toUpperCase().replace(/\s+/g, '');
    const skuRaw = (tr.querySelector('input[data-col="2"]')?.value || '').trim().toUpperCase();
    const qtyVal = parseInt(tr.querySelector('input[data-col="3"]')?.value || '1', 10) || 1;
    
    if (!noOrderRaw && !resi && !skuRaw) return;
    if (idx === 0 && (/RESI|TRACKING/i.test(resi) || /PESANAN|ORDER/i.test(noOrderRaw))) return;
    
    if (resi === '-') resi = '';

    // Jika resi ada -> simpan sebagai acuan baris berikutnya
    if (resi) {
      lastValidResi = resi;
      lastValidOrder = (noOrderRaw && noOrderRaw !== '-') ? noOrderRaw : '-';
    } else if (lastValidResi && skuRaw) {
      // Baris lanjutan tanpa resi: otomatis ikut ke resi valid di atasnya
      resi = lastValidResi;
    }

    // Jika masih tidak ada resi atau SKU -> lewati
    if (!resi || !skuRaw) {
      skippedNoResi++;
      return;
    }
    
    const noOrder = (noOrderRaw && noOrderRaw !== '-') ? noOrderRaw : (lastValidOrder || '-');
    
    if (!groupedByResi[resi]) {
      groupedByResi[resi] = {
        resi,
        no_order: noOrder,
        ekspedisi_raw: 'SHOPEE KILAT',
        ekspedisi_group: 'SHOPEE KILAT',
        raw_items: [],
        kloter,
        pt_cv,
        sumber: 'KILAT_GRID'
      };
    } else if (noOrder !== '-' && !groupedByResi[resi].no_order.includes(noOrder)) {
      groupedByResi[resi].no_order = groupedByResi[resi].no_order === '-' ?
        noOrder :
        `${groupedByResi[resi].no_order}, ${noOrder}`;
    }
    
    kilatPushOrSumItem(groupedByResi[resi].raw_items, skuRaw, qtyVal);
    validRowCount++;
  });
  
  const ordersList = Object.values(groupedByResi);
  if (!ordersList.length) {
    showFloatingToast({
      type: 'error',
      title: 'Grid Kilat Kosong / Resi Belum Diisi',
      message: 'Pastikan kolom No. Resi dan SKU sudah terisi (baris tanpa resi otomatis dilewati).',
      duration: 5
    });
    return;
  }
  
  appendOrdersToQueue(ordersList);
  
  const statusEl = document.getElementById('excelStatusText');
  if (statusEl) {
    statusEl.innerText = `Grid Shopee Kilat: ${validRowCount} baris digabung menjadi ${ordersList.length} resi unik di antrean.` +
      (skippedNoResi > 0 ? ` (${skippedNoResi} baris tanpa resi/SKU dilewati)` : '');
  }
  
  showFloatingToast({
    type: skippedNoResi > 0 ? 'partial' : 'upload_success',
    title: `Grid Kilat Masuk Antrean (${ordersList.length} Resi)`,
    message: skippedNoResi > 0 ?
      `${validRowCount} baris valid digabung, ${skippedNoResi} baris tanpa resi dilewati.` :
      `Seluruh ${validRowCount} baris Shopee Kilat berhasil digabung ke antrean.`,
    duration: 5
  });
}