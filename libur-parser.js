// =========================================================================
// LIBUR-PARSER.JS — Parser Inputan Hari Libur / Minggu (2 Format + Grid)
// + Forward-fill otomatis jika kolom No. Resi / No. Pesanan / Ekspedisi kosong
// + Penggabungan otomatis Resi duplikat & penjumlahan Qty untuk SKU yang sama
// =========================================================================

let liburGridData = [];

// Helper aman (tidak bentrok dengan fungsi global di ana-parser.js)
function liburPushOrSumItem(targetItems, rawSku, qty) {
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

function initLiburGridData(minRows = 8) {
  if (liburGridData.length === 0) {
    for (let i = 0; i < minRows; i++) {
      liburGridData.push({ no_order: '', resi: '', sku: '', qty: '1', ekspedisi: '' });
    }
  }
}

function toggleLiburSpreadsheetGrid() {
  const wrap = document.getElementById('liburSpreadsheetWrapper');
  const btn = document.getElementById('btnToggleLiburGrid');
  if (!wrap) return;

  const willShow = wrap.classList.contains('hidden');
  if (willShow) {
    initLiburGridData(8);
    renderLiburSpreadsheetGrid();
    wrap.classList.remove('hidden');
    if (btn) {
      btn.innerHTML = '&#128202; Sembunyikan Grid Spreadsheet';
      btn.className = 'bg-slate-800 hover:bg-slate-900 text-white font-bold px-3.5 py-2 rounded-xl text-xs shadow-sm transition flex items-center gap-1.5';
    }
  } else {
    wrap.classList.add('hidden');
    if (btn) {
      btn.innerHTML = '&#128202; Paste dari Spreadsheet';
      btn.className = 'bg-indigo-600 hover:bg-indigo-700 text-white font-bold px-3.5 py-2 rounded-xl text-xs shadow-sm transition flex items-center gap-1.5';
    }
  }
}

function addLiburGridRows(count = 5) {
  for (let i = 0; i < count; i++) {
    liburGridData.push({ no_order: '', resi: '', sku: '', qty: '1', ekspedisi: '' });
  }
  renderLiburSpreadsheetGrid();
}

function clearLiburGridRows() {
  liburGridData = [];
  initLiburGridData(8);
  renderLiburSpreadsheetGrid();
}

function fillEmptyNoOrderInGrid(fillMode) {
  let updated = 0;
  liburGridData.forEach(row => {
    const hasAny = row.resi.trim() || row.sku.trim() || row.ekspedisi.trim();
    if (hasAny && !row.no_order.trim()) {
      row.no_order = (fillMode === 'RESI' && row.resi.trim()) ? row.resi.trim().toUpperCase() : '-';
      updated++;
    }
  });
  renderLiburSpreadsheetGrid();
  if (updated > 0 && typeof showFloatingToast === 'function') {
    showFloatingToast({
      type: 'edit_success',
      title: 'No. Pesanan Diisi Otomatis',
      message: `${updated} baris kosong telah diisi dengan ${fillMode === 'RESI' ? 'Nomor Resi' : 'tanda "-"'}.`,
      duration: 4
    });
  }
}

function renderLiburSpreadsheetGrid() {
  const tbody = document.getElementById('liburGridBody');
  if (!tbody) return;
  const cols = ['no_order', 'resi', 'sku', 'qty', 'ekspedisi'];

  let lastValidResi = '';

  tbody.innerHTML = liburGridData.map((row, rIdx) => {
    const resiClean = String(row.resi || '').trim().toUpperCase();
    const isContinuationRow = !resiClean && Boolean(lastValidResi) && Boolean(String(row.sku || '').trim());
    if (resiClean && resiClean !== '-') {
      lastValidResi = resiClean;
    }

    const cellsHtml = cols.map((colKey, cIdx) => {
      const val = String(row[colKey] || '');
      const isQty = colKey === 'qty';
      const isMissingOrder = colKey === 'no_order' && !val.trim() && !isContinuationRow && (row.resi.trim() || row.sku.trim() || row.ekspedisi.trim());
      const cellBg = isMissingOrder ? 'bg-rose-50 ring-1 ring-inset ring-rose-400' : (isContinuationRow ? 'bg-sky-50/40' : 'bg-white focus-within:bg-sky-50/60');

      return `
        <td class="border border-slate-300 p-0 ${cellBg}">
          <input
            type="text"
            data-row="${rIdx}"
            data-col="${cIdx}"
            data-key="${colKey}"
            value="${val.replace(/"/g, '&quot;')}"
            oninput="updateLiburGridCell(${rIdx}, '${colKey}', this.value)"
            onpaste="handleLiburGridPaste(event, ${rIdx}, ${cIdx})"
            onkeydown="handleLiburGridKeydown(event, ${rIdx}, ${cIdx})"
            placeholder="${isMissingOrder ? 'Wajib / isi -' : (isContinuationRow && colKey === 'resi' ? `↑ ${lastValidResi}` : '')}"
            class="w-full px-2 py-1.5 text-xs font-mono bg-transparent outline-none uppercase ${isQty ? 'text-center w-14' : ''}"
          />
        </td>`;
    }).join('');

    return `
      <tr>
        <td class="border border-slate-300 bg-slate-100 text-slate-500 text-[10px] font-mono text-center select-none w-8">${rIdx + 1}</td>
        ${cellsHtml}
        <td class="border border-slate-300 bg-slate-50 text-center w-8">
          <button type="button" onclick="removeLiburGridRow(${rIdx})" class="text-rose-500 hover:text-rose-700 font-bold text-xs px-1.5" title="Hapus Baris">&times;</button>
        </td>
      </tr>`;
  }).join('');
}

function updateLiburGridCell(rIdx, key, val) {
  if (!liburGridData[rIdx]) return;
  liburGridData[rIdx][key] = key === 'qty' ? val.replace(/[^\d]/g, '') : val.toUpperCase();
}

function removeLiburGridRow(rIdx) {
  liburGridData.splice(rIdx, 1);
  if (liburGridData.length < 5) initLiburGridData(5);
  renderLiburSpreadsheetGrid();
}

function handleLiburGridKeydown(e, rIdx, cIdx) {
  const colsCount = 5;
  let nextR = rIdx;
  let nextC = cIdx;

  if (e.key === 'Enter' || e.key === 'ArrowDown') {
    e.preventDefault();
    nextR = rIdx + 1;
    if (nextR >= liburGridData.length) addLiburGridRows(3);
  } else if (e.key === 'ArrowUp' && rIdx > 0) {
    e.preventDefault();
    nextR = rIdx - 1;
  } else if (e.key === 'ArrowRight' && e.target.selectionStart === e.target.value.length && cIdx < colsCount - 1) {
    nextC = cIdx + 1;
  } else if (e.key === 'ArrowLeft' && e.target.selectionStart === 0 && cIdx > 0) {
    nextC = cIdx - 1;
  } else {
    return;
  }

  setTimeout(() => {
    const nextEl = document.querySelector(`#liburGridBody input[data-row="${nextR}"][data-col="${nextC}"]`);
    if (nextEl) {
      nextEl.focus();
      nextEl.select();
    }
  }, 10);
}

function handleLiburGridPaste(e, startRow, startCol) {
  const clipboardText = (e.clipboardData || window.clipboardData).getData('text');
  if (!clipboardText) return;

  // Jika paste multi-baris atau multi-kolom (tab-separated dari Excel / Google Sheets)
  if (clipboardText.includes('\t') || clipboardText.includes('\n')) {
    e.preventDefault();
    const cols = ['no_order', 'resi', 'sku', 'qty', 'ekspedisi'];
    const rawLines = clipboardText.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
    while (rawLines.length > 0 && rawLines[rawLines.length - 1].trim() === '') {
      rawLines.pop();
    }

    rawLines.forEach((line, rOffset) => {
      const targetRow = startRow + rOffset;
      while (liburGridData.length <= targetRow) {
        liburGridData.push({ no_order: '', resi: '', sku: '', qty: '1', ekspedisi: '' });
      }
      const cells = line.split('\t');
      cells.forEach((cellVal, cOffset) => {
        const targetCol = startCol + cOffset;
        if (targetCol < cols.length) {
          const key = cols[targetCol];
          const clean = cellVal.trim().toUpperCase();
          liburGridData[targetRow][key] = key === 'qty' ? (clean.replace(/[^\d]/g, '') || '1') : clean;
        }
      });
    });

    renderLiburSpreadsheetGrid();
    if (typeof showFloatingToast === 'function') {
      showFloatingToast({
        type: 'upload_success',
        title: `Berhasil Tempel ${rawLines.length} Baris`,
        message: 'Silakan lengkapi kolom yang masih kosong lalu klik Kirim ke Antrean.',
        duration: 4
      });
    }
  }
}

function submitLiburGridToQueue() {
  const kloter = document.getElementById('inputKloter').value.trim() || 'Libur / Minggu';
  const pt_cv = document.getElementById('inputPtCv').value.trim().toUpperCase() || '-';
  const activeRows = [];
  let hasMissingNoOrder = false;
  let hasIncompleteOther = false;

  // Forward-fill untuk baris lanjutan yang kolom No. Resi / Pesanan / Ekspedisi-nya kosong
  let lastValidResi = '';
  let lastValidOrder = '';
  let lastValidExp = '';

  liburGridData.forEach((r, idx) => {
    let noOrd = r.no_order.trim().toUpperCase();
    let resi = r.resi.trim().toUpperCase().replace(/\s+/g, '');
    const sku = r.sku.trim().toUpperCase();
    const qty = parseInt(r.qty, 10) || 1;
    let exp = r.ekspedisi.trim().toUpperCase();

    if (!noOrd && !resi && !sku && !exp) return; // Baris kosong murni dilewati
    if (idx === 0 && (/RESI|TRACKING/i.test(resi) || /PESANAN|ORDER/i.test(noOrd))) return;

    if (resi === '-') resi = '';

    // Jika resi ada -> simpan sebagai acuan baris berikutnya
    if (resi) {
      lastValidResi = resi;
      lastValidOrder = noOrd || lastValidOrder;
      if (exp && exp !== '-') {
        lastValidExp = exp;
      } else {
        lastValidExp = '';
      }
    } else if (lastValidResi && sku) {
      // Baris lanjutan tanpa resi: otomatis ikut ke resi valid di atasnya
      resi = lastValidResi;
      if (!noOrd) noOrd = lastValidOrder || '-';
      if (!exp || exp === '-') exp = lastValidExp;
    }

    if (!noOrd) hasMissingNoOrder = true;
    if (!resi || !sku || !exp) hasIncompleteOther = true;

    activeRows.push({ rowNum: idx + 1, no_order: noOrd, resi, sku, qty, ekspedisi: exp });
  });

  if (activeRows.length === 0) {
    showFloatingToast({ type: 'error', title: 'Grid Masih Kosong', message: 'Isi atau tempel data terlebih dahulu sebelum mengirim.', duration: 4 });
    return;
  }

  if (hasMissingNoOrder) {
    renderLiburSpreadsheetGrid();
    showFloatingToast({
      type: 'error',
      title: 'No. Pesanan Belum Terisi!',
      message: 'Kolom No. Pesanan wajib diisi (bisa pakai tombol "Isi Pakai No. Resi" atau "Isi Tanda -" di atas tabel).',
      duration: 6
    });
    return;
  }

  if (hasIncompleteOther) {
    showFloatingToast({
      type: 'error',
      title: 'Kolom Wajib Belum Lengkap',
      message: 'Pastikan setiap baris aktif memiliki No. Resi, SKU, Qty, dan Ekspedisi.',
      duration: 5
    });
    return;
  }

  // Gabungkan resi yang sama (auto-merge) + jumlahkan qty untuk SKU sama
  const groupedByResi = {};
  activeRows.forEach(item => {
    const expGroup = mapEkspedisiGroup(item.ekspedisi);
    if (!groupedByResi[item.resi]) {
      groupedByResi[item.resi] = {
        resi: item.resi,
        no_order: item.no_order,
        ekspedisi_raw: item.ekspedisi,
        ekspedisi_group: expGroup,
        kloter,
        pt_cv,
        sumber: 'INPUT LIBUR (SPREADSHEET)',
        raw_items: []
      };
    } else {
      if (
        item.no_order !== '-' &&
        groupedByResi[item.resi].no_order === '-'
      ) {
        groupedByResi[item.resi].no_order = item.no_order;
      } else if (
        item.no_order !== '-' &&
        groupedByResi[item.resi].no_order !== '-' &&
        !groupedByResi[item.resi].no_order.includes(item.no_order)
      ) {
        groupedByResi[item.resi].no_order += `, ${item.no_order}`;
      }
      if (expGroup !== 'LAINNYA' && groupedByResi[item.resi].ekspedisi_group === 'LAINNYA') {
        groupedByResi[item.resi].ekspedisi_group = expGroup;
        groupedByResi[item.resi].ekspedisi_raw = item.ekspedisi;
      }
    }

    liburPushOrSumItem(groupedByResi[item.resi].raw_items, item.sku, item.qty);
  });

  const mergedOrders = Object.values(groupedByResi);
  appendOrdersToQueue(mergedOrders);

  document.getElementById('liburStatusText').innerText =
    `Berhasil memproses ${activeRows.length} baris menjadi ${mergedOrders.length} resi siap simpan.`;

  showFloatingToast({
    type: 'upload_success',
    title: 'Masuk ke Antrean Preview!',
    message: `${mergedOrders.length} resi dari grid spreadsheet siap disimpan ke Master Orders.`,
    duration: 5
  });
}

// =========================================================================
// UPLOAD FILE EXCEL LIBUR / MINGGU (2 FORMAT: SHOPEE & TIKTOK/TOKOPEDIA)
// =========================================================================
function parseExcelLibur(event) {
  const files = Array.from(event.target.files || []);
  if (!files.length) return;

  const kloter = document.getElementById('inputKloter').value.trim() || 'Libur / Minggu';
  const pt_cv = document.getElementById('inputPtCv').value.trim().toUpperCase() || '-';
  const statusEl = document.getElementById('liburStatusText');
  if (statusEl) statusEl.innerText = `Membaca ${files.length} file Excel Libur...`;

  let processedFiles = 0;
  let totalRowsRead = 0;
  const combinedResiMap = {};

  files.forEach(file => {
    const reader = new FileReader();
    reader.onload = function (evt) {
      try {
        const wb = XLSX.read(new Uint8Array(evt.target.result), { type: 'array' });
        wb.SheetNames.forEach(sheetName => {
          const rows = XLSX.utils.sheet_to_json(wb.Sheets[sheetName], { header: 1, defval: '' });
          if (rows.length < 2) return;

          // Deteksi baris header untuk Format 1 (Shopee) vs Format 2 (TikTok/Tokopedia)
          let headerIdx = -1;
          let colOrder = -1, colResi = -1, colSku = -1, colQty = -1, colExp = -1;

          for (let r = 0; r < Math.min(10, rows.length); r++) {
            const upperRow = rows[r].map(c => String(c || '').trim().toUpperCase());

            // Format 1: Nomor Pesanan | Nama Jasa Kirim | Nomor Resi | SKU | Jumlah
            const idxNoPesanan = upperRow.findIndex(h => h === 'NOMOR PESANAN' || h.includes('NO. PESANAN'));
            const idxNoResi = upperRow.findIndex(h => h === 'NOMOR RESI' || h.includes('NO. RESI'));
            if (idxNoPesanan !== -1 && idxNoResi !== -1) {
              headerIdx = r;
              colOrder = idxNoPesanan;
              colResi = idxNoResi;
              colExp = upperRow.findIndex(h => h.includes('JASA KIRIM') || h.includes('EKSPEDISI') || h.includes('KURIR'));
              colSku = upperRow.findIndex(h => h === 'SKU' || h.includes('SKU INDUK') || h.includes('KODE VARIASI'));
              colQty = upperRow.findIndex(h => h === 'JUMLAH' || h === 'QTY' || h.includes('KUANTITAS'));
              break;
            }

            // Format 2: Order ID | Seller SKU | Quantity | Tracking ID | Shipping Provider Name
            const idxOrderId = upperRow.findIndex(h => h === 'ORDER ID');
            const idxTrackingId = upperRow.findIndex(h => h === 'TRACKING ID');
            if (idxOrderId !== -1 && idxTrackingId !== -1) {
              headerIdx = r;
              colOrder = idxOrderId;
              colResi = idxTrackingId;
              colSku = upperRow.findIndex(h => h === 'SELLER SKU' || h === 'SKU');
              colQty = upperRow.findIndex(h => h === 'QUANTITY' || h === 'QTY');
              colExp = upperRow.findIndex(h => h.includes('SHIPPING PROVIDER') || h.includes('PROVIDER NAME'));
              break;
            }
          }

          if (headerIdx === -1) return;

          // Forward-fill per sheet untuk sel Resi / No. Pesanan / Ekspedisi yang di-merge atau kosong
          let lastValidResi = '';
          let lastValidOrder = '-';
          let lastValidExp = '';

          for (let i = headerIdx + 1; i < rows.length; i++) {
            const row = rows[i];
            let resi = String(row[colResi] || '').trim().toUpperCase().replace(/\s+/g, '');
            let noOrder = colOrder !== -1 ? String(row[colOrder] || '').trim().toUpperCase() : '';
            const rawSku = colSku !== -1 ? String(row[colSku] || '').trim().toUpperCase() : '';
            const qty = colQty !== -1 ? (parseInt(String(row[colQty] || '1').replace(/[^\d]/g, ''), 10) || 1) : 1;
            let rawExp = colExp !== -1 ? String(row[colExp] || '').trim().toUpperCase() : '';

            if (resi === '-' || resi === 'NAN') resi = '';
            if (noOrder === '-') noOrder = '';
            if (rawExp === '-') rawExp = '';

            if (resi) {
              lastValidResi = resi;
              lastValidOrder = noOrder || resi;
              if (rawExp) lastValidExp = rawExp;
            } else if (lastValidResi && rawSku) {
              resi = lastValidResi;
              if (!noOrder) noOrder = lastValidOrder;
              if (!rawExp) rawExp = lastValidExp;
            }

            if (!resi || !rawSku) continue;

            const finalOrder = noOrder || resi;
            const finalExp = rawExp || lastValidExp || 'LAINNYA';
            const expGroup = mapEkspedisiGroup(finalExp);
            totalRowsRead++;

            // Gabungkan jika 2 resi sama tapi beda No. Pesanan
            if (!combinedResiMap[resi]) {
              combinedResiMap[resi] = {
                resi,
                no_order: finalOrder,
                ekspedisi_raw: finalExp,
                ekspedisi_group: expGroup,
                kloter,
                pt_cv,
                sumber: 'EXCEL LIBUR',
                raw_items: []
              };
            } else {
              if (finalOrder !== '-' && combinedResiMap[resi].no_order === '-') {
                combinedResiMap[resi].no_order = finalOrder;
              } else if (
                finalOrder !== '-' &&
                combinedResiMap[resi].no_order !== '-' &&
                !combinedResiMap[resi].no_order.includes(finalOrder)
              ) {
                combinedResiMap[resi].no_order += `, ${finalOrder}`;
              }
              if (expGroup !== 'LAINNYA' && combinedResiMap[resi].ekspedisi_group === 'LAINNYA') {
                combinedResiMap[resi].ekspedisi_group = expGroup;
                combinedResiMap[resi].ekspedisi_raw = finalExp;
              }
            }

            liburPushOrSumItem(combinedResiMap[resi].raw_items, rawSku, qty);
          }
        });
      } catch (err) {
        console.error('Error parseExcelLibur:', err);
      } finally {
        processedFiles++;
        if (processedFiles === files.length) {
          const mergedList = Object.values(combinedResiMap);
          event.target.value = '';
          if (mergedList.length > 0) {
            appendOrdersToQueue(mergedList);
            if (statusEl) {
              statusEl.innerText = `Selesai: ${totalRowsRead} baris digabung menjadi ${mergedList.length} resi unik siap simpan.`;
            }
            showFloatingToast({
              type: 'upload_success',
              title: `Excel Libur Terbaca (${mergedList.length} Resi)`,
              message: `${totalRowsRead} baris data berhasil digabung per resi ke antrean preview.`,
              duration: 5
            });
          } else {
            if (statusEl) statusEl.innerText = 'Format kolom tidak dikenali atau file kosong.';
            showFloatingToast({
              type: 'error',
              title: 'Format Excel Tidak Cocok',
              message: 'Pastikan header sesuai Format 1 (Nomor Pesanan, Nomor Resi, SKU, Jumlah, Nama Jasa Kirim) atau Format 2 (Order ID, Tracking ID, Seller SKU, Quantity, Shipping Provider Name).',
              duration: 6
            });
          }
        }
      }
    };
    reader.readAsArrayBuffer(file);
  });
}