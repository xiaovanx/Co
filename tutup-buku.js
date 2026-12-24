// ============================================================================
// MODUL TUTUP BUKU HARIAN, EXCEL MULTI-SHEET & AUTO-RESET 00:00 WIB (v9.2)
// Kompatibel penuh dengan Spck Editor WebView, HTML-to-APK, & Browser HP
// ============================================================================
const STORAGE_LAST_CLOSED_DATE = 'wms_last_tutup_buku_ymd_v9';
const STORAGE_MISSED_BACKUP_ALERT = 'wms_missed_tutup_buku_alert_v9';

let tbSnapshotData = null;
let tbHasDownloadedExcel = false;
let midnightWatcherTimer = null;
let lastGeneratedExcelCache = null; // Menyimpan { blob, base64, fileName } untuk tombol cadangan

// ============================================================================
// 1. INISIALISASI PENJAGA JAM 12 MALAM & POPUP LUPA TUTUP BUKU
// ============================================================================
function initTutupBukuGuardian() {
  checkUnclosedBookOnStartup();

  if (midnightWatcherTimer) clearInterval(midnightWatcherTimer);
  midnightWatcherTimer = setInterval(() => {
    runMidnightAutoCleanCheck();
  }, 30000);
}

async function checkUnclosedBookOnStartup() {
  try {
    const missedFlagRaw = localStorage.getItem(STORAGE_MISSED_BACKUP_ALERT);
    if (missedFlagRaw) {
      const info = JSON.parse(missedFlagRaw);
      showMissedTutupBukuBigPopup(
        info.dateLabel || 'Kemarin',
        info.summaryText || 'Data transaksi kemarin otomatis dibersihkan pada pukul 00:00 WIB karena belum tutup buku.'
      );
      return;
    }

    const res = await callGasApi({ action: 'get_tutup_buku_candidates' });
    if (res && res.status === 'ok' && res.has_unclosed_past_data) {
      const totalOrd = res.dashboard?.orders_list?.length || 0;
      const totalScn = res.dashboard?.scans_list?.length || 0;
      if (totalOrd > 0 || totalScn > 0) {
        showMissedTutupBukuBigPopup(
          res.oldest_unclosed_ymd,
          `Ditemukan ${totalOrd} inputan order & ${totalScn} hasil scan dari tanggal ${res.oldest_unclosed_ymd} yang belum dilakukan Tutup Buku.`
        );
      }
    }
  } catch (e) {
    console.warn('[Tutup Buku Check]', e);
  }
}

async function runMidnightAutoCleanCheck() {
  const nowParts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  }).formatToParts(new Date());

  const p = {};
  nowParts.forEach(item => { p[item.type] = item.value; });
  const todayYMD = `${p.year}-${p.month}-${p.day}`;
  const isJustAfterMidnight = (p.hour === '00' && parseInt(p.minute, 10) <= 5);

  const lastClosed = localStorage.getItem(STORAGE_LAST_CLOSED_DATE);
  if (isJustAfterMidnight && lastClosed !== todayYMD) {
    try {
      const cand = await callGasApi({ action: 'get_tutup_buku_candidates' });
      if (cand && cand.status === 'ok') {
        const ordCount = cand.dashboard?.orders_list?.length || 0;
        const scnCount = cand.dashboard?.scans_list?.length || 0;

        if (ordCount > 0 || scnCount > 0) {
          const existingTitipan = (cand.pending_scans || [])
            .filter(s => s.is_titipan)
            .map(s => s.resi);
          const existingCarryOrders = (cand.pending_orders || [])
            .filter(o => String(o.kloter || '').startsWith('CARRY_OVER_'))
            .map(o => o.resi);

          await callGasApi({
            action: 'execute_daily_reset',
            keep_titipan_resis: existingTitipan,
            keep_pdf_besok_resis: existingCarryOrders
          });

          localStorage.setItem(STORAGE_LAST_CLOSED_DATE, todayYMD);
          const alertPayload = {
            dateLabel: cand.oldest_unclosed_ymd || 'Hari Sebelumnya',
            summaryText: `Sistem otomatis membersihkan ${ordCount} inputan & ${scnCount} scan pada pukul 00:00 WIB. (${existingTitipan.length} Titipan & ${existingCarryOrders.length} Carry-Over tetap aman).`
          };
          localStorage.setItem(STORAGE_MISSED_BACKUP_ALERT, JSON.stringify(alertPayload));
          showMissedTutupBukuBigPopup(alertPayload.dateLabel, alertPayload.summaryText);

          if (typeof loadDashboardData === 'function') loadDashboardData();
        }
      }
    } catch (err) {
      console.error('[Auto Midnight Reset Error]', err);
    }
  }
}

// ============================================================================
// 2. MODAL BESAR PERINGATAN LUPA TUTUP BUKU (BACKUP VS BERSIHKAN LANGSUNG)
// ============================================================================
function showMissedTutupBukuBigPopup(dateLabel, detailMsg) {
  const modal = document.getElementById('missedTutupBukuModal');
  if (!modal) return;
  document.getElementById('missedTbDateLabel').innerText = dateLabel;
  document.getElementById('missedTbDescText').innerText = detailMsg;
  modal.classList.remove('hidden');
}

function dismissMissedTutupBukuPopup() {
  localStorage.removeItem(STORAGE_MISSED_BACKUP_ALERT);
  document.getElementById('missedTutupBukuModal')?.classList.add('hidden');
}

async function handleMissedBackupFirst() {
  dismissMissedTutupBukuPopup();
  await openTutupBukuModal();
}

async function handleMissedCleanNow() {
  const btn = document.getElementById('btnMissedCleanDirect');
  if (btn) {
    btn.disabled = true;
    btn.innerText = 'Membersihkan Data...';
  }
  try {
    const cand = await callGasApi({ action: 'get_tutup_buku_candidates' });
    const existingTitipan = (cand?.pending_scans || []).filter(s => s.is_titipan).map(s => s.resi);
    const existingCarryOrders = (cand?.pending_orders || []).filter(o => String(o.kloter || '').startsWith('CARRY_OVER_')).map(o => o.resi);

    const res = await callGasApi({
      action: 'execute_daily_reset',
      keep_titipan_resis: existingTitipan,
      keep_pdf_besok_resis: existingCarryOrders
    });

    localStorage.setItem(STORAGE_LAST_CLOSED_DATE, getTodayJakartaYMD());
    dismissMissedTutupBukuPopup();
    alert(res.message || 'Data kemarin berhasil dibersihkan. Selamat bekerja hari ini!');
    if (typeof loadDashboardData === 'function') loadDashboardData();
  } catch (e) {
    alert('Gagal membersihkan data: ' + e.message);
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.innerText = 'Langsung Bersihkan & Mulai Fresh';
    }
  }
}

// ============================================================================
// 3. MODAL UTAMA TUTUP BUKU & PILIH ITEM BESOK (TITIPAN VS PDF BESOK)
// ============================================================================
async function openTutupBukuModal() {
  const modal = document.getElementById('tutupBukuModal');
  if (!modal) return;

  tbHasDownloadedExcel = false;
  lastGeneratedExcelCache = null;
  document.getElementById('tbFallbackExportPanel')?.remove();
  updateResetButtonLockState();

  document.getElementById('tbTitipanListBox').innerHTML = '<p class="text-xs text-slate-400 italic py-3 text-center">Memuat kandidat titipan...</p>';
  document.getElementById('tbPdfBesokListBox').innerHTML = '<p class="text-xs text-slate-400 italic py-3 text-center">Memuat kandidat PDF besok...</p>';
  modal.classList.remove('hidden');

  try {
    const res = await callGasApi({ action: 'get_tutup_buku_candidates' });
    if (!res || res.status !== 'ok') {
      alert(res?.message || 'Gagal memuat data tutup buku.');
      return;
    }
    tbSnapshotData = res;
    renderTutupBukuLists();
  } catch (err) {
    alert('Error memuat data tutup buku: ' + err.message);
  }
}

function closeTutupBukuModal() {
  document.getElementById('tutupBukuModal')?.classList.add('hidden');
}

function renderTutupBukuLists() {
  if (!tbSnapshotData) return;

  const dash = tbSnapshotData.dashboard || {};
  const pScans = tbSnapshotData.pending_scans || [];
  const pOrders = tbSnapshotData.pending_orders || [];

  document.getElementById('tbSummaryOrderCount').innerText = dash.orders_list?.length || 0;
  document.getElementById('tbSummaryScanCount').innerText = dash.scans_list?.length || 0;
  document.getElementById('tbSummaryKlopCount').innerText = dash.progress?.terpenuhi || 0;

  const titipanBox = document.getElementById('tbTitipanListBox');
  if (!pScans.length) {
    titipanBox.innerHTML = '<div class="text-[11px] text-slate-400 italic py-3 text-center">Tidak ada resi scan yang belum ada inputannya.</div>';
  } else {
    titipanBox.innerHTML = pScans.map(s => `
      <label class="flex items-start gap-2.5 p-2 rounded-xl border border-amber-200 bg-amber-50/60 hover:bg-amber-100/70 cursor-pointer transition">
        <input type="checkbox" class="tb-chk-titipan mt-0.5 w-4 h-4 accent-amber-600 rounded" value="${s.resi}" ${s.is_titipan ? 'checked' : ''} onchange="recalcTutupBukuImpact()" />
        <div class="min-w-0 flex-1 text-[11px]">
          <div class="flex flex-wrap items-center justify-between gap-1">
            <span class="font-mono font-extrabold text-slate-900">${s.resi}</span>
            <span class="bg-amber-200 text-amber-950 font-extrabold px-1.5 py-0.5 rounded text-[9px]">${s.ekspedisi} • ${s.pt_cv || '-'}</span>
          </div>
          <div class="text-slate-600 mt-0.5">SKU Keluar: <b class="font-mono text-slate-900">${s.scanned_sku}</b> • PIC: ${s.pic}</div>
        </div>
      </label>
    `).join('');
  }

  const pdfBox = document.getElementById('tbPdfBesokListBox');
  if (!pOrders.length) {
    pdfBox.innerHTML = '<div class="text-[11px] text-slate-400 italic py-3 text-center">Semua inputan order hari ini sudah terscan KLOP.</div>';
  } else {
    pdfBox.innerHTML = pOrders.map(o => {
      const isCarry = String(o.kloter || '').startsWith('CARRY_OVER_');
      return `
        <label class="flex items-start gap-2.5 p-2 rounded-xl border border-indigo-200 bg-indigo-50/50 hover:bg-indigo-100/60 cursor-pointer transition">
          <input type="checkbox" class="tb-chk-pdf-besok mt-0.5 w-4 h-4 accent-indigo-600 rounded" value="${o.resi}" ${isCarry ? 'checked' : ''} onchange="recalcTutupBukuImpact()" />
          <div class="min-w-0 flex-1 text-[11px]">
            <div class="flex flex-wrap items-center justify-between gap-1">
              <span class="font-mono font-extrabold text-slate-900">${o.resi}</span>
              <span class="bg-indigo-200 text-indigo-950 font-extrabold px-1.5 py-0.5 rounded text-[9px]">${o.ekspedisi} • ${o.pt_cv || '-'}</span>
            </div>
            <div class="text-slate-600 mt-0.5">SKU Order: <b class="font-mono text-slate-900">${o.sku}</b> • Status: <b class="text-rose-600">${o.scan_result}</b></div>
          </div>
        </label>
      `;
    }).join('');
  }

  recalcTutupBukuImpact();
}

function toggleAllCheckboxes(selector, checkedState) {
  document.querySelectorAll(selector).forEach(cb => { cb.checked = checkedState; });
  recalcTutupBukuImpact();
}

function getSelectedCarryOverSets() {
  const titipanSet = new Set();
  document.querySelectorAll('.tb-chk-titipan:checked').forEach(cb => titipanSet.add(cb.value.trim().toUpperCase()));

  const pdfBesokSet = new Set();
  document.querySelectorAll('.tb-chk-pdf-besok:checked').forEach(cb => pdfBesokSet.add(cb.value.trim().toUpperCase()));

  return { titipanSet, pdfBesokSet };
}

function recalcTutupBukuImpact() {
  const { titipanSet, pdfBesokSet } = getSelectedCarryOverSets();
  const elInfo = document.getElementById('tbLiveImpactCounter');
  if (elInfo) {
    elInfo.innerHTML = `Dipilih untuk besok: <b class="text-amber-700">${titipanSet.size} Titipan</b> (Stok berkurang hari ini) &amp; <b class="text-indigo-700">${pdfBesokSet.size} Resi PDF Besok</b> (Stok tidak keluar hari ini).`;
  }
}

function updateResetButtonLockState() {
  const btnReset = document.getElementById('btnExecuteDailyReset');
  if (!btnReset) return;
  if (tbHasDownloadedExcel) {
    btnReset.disabled = false;
    btnReset.className = 'w-full bg-rose-600 hover:bg-rose-700 text-white font-extrabold py-3 rounded-2xl text-xs shadow-lg transition cursor-pointer';
    btnReset.innerText = '2. Reset Harian Sekarang (Hapus Data Hari Ini)';
  } else {
    btnReset.disabled = false;
    btnReset.className = 'w-full bg-slate-700 hover:bg-rose-600 text-white font-bold py-3 rounded-2xl text-xs transition cursor-pointer';
    btnReset.innerText = '2. Reset Harian (Disarankan Download Excel Dulu)';
  }
}

// ============================================================================
// HELPER PEMUAT SHEETJS & MULTI-Jalur DOWNLOAD ANDROID WEBVIEW / SPCK / APK
// ============================================================================
function ensureSheetJsLoaded() {
  return new Promise((resolve, reject) => {
    if (typeof window !== 'undefined' && typeof window.XLSX !== 'undefined') {
      return resolve(window.XLSX);
    }
    const existing = document.querySelector('script[data-sheetjs-loader="1"]');
    if (existing) {
      existing.addEventListener('load', () => resolve(window.XLSX));
      existing.addEventListener('error', () => reject(new Error('Gagal memuat library Excel.')));
      return;
    }
    const sc = document.createElement('script');
    sc.src = 'https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js';
    sc.setAttribute('data-sheetjs-loader', '1');
    sc.onload = () => {
      if (typeof window.XLSX !== 'undefined') resolve(window.XLSX);
      else reject(new Error('Library XLSX tidak terinisialisasi.'));
    };
    sc.onerror = () => reject(new Error('Gagal mengunduh library Excel dari CDN. Periksa internet.'));
    document.head.appendChild(sc);
  });
}

async function deliverExcelToAndroidOrBrowser(blob, base64Str, fileName) {
  const mime = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  const dataUri = `data:${mime};base64,${base64Str}`;

  // Jalur 1: Android Web Share API (Munculkan menu Simpan / Kirim ke WA / Buka di WPS Office)
  try {
    const fileObj = new File([blob], fileName, { type: mime });
    if (navigator.canShare && navigator.canShare({ files: [fileObj] })) {
      await navigator.share({
        files: [fileObj],
        title: fileName,
        text: 'Backup Laporan Tutup Buku Harian Dispatch'
      });
      return 'SHARED';
    }
  } catch (shareErr) {
    // Jika user membatalkan dialog share atau WebView tidak support, lanjut ke Jalur 2
    console.log('[WebShare fallback]', shareErr?.name || shareErr);
  }

  // Jalur 2: Data URI Download (Didukung Android WebView DownloadListener, tidak seperti blob:)
  try {
    const a = document.createElement('a');
    a.style.display = 'none';
    a.href = dataUri;
    a.setAttribute('download', fileName);
    document.body.appendChild(a);
    a.click();
    setTimeout(() => document.body.removeChild(a), 1500);
  } catch (e) {
    console.warn('[DataURI click fallback]', e);
  }

  // Jalur 3: Tampilkan Panel Cadangan di Modal (untuk WebView Spck Editor yang memblokir auto-download)
  renderWebViewFallbackExportBox(fileName, dataUri);
  return 'DATA_URI_AND_PANEL';
}

function renderWebViewFallbackExportBox(fileName, dataUri) {
  document.getElementById('tbFallbackExportPanel')?.remove();

  const counterEl = document.getElementById('tbLiveImpactCounter');
  if (!counterEl) return;

  const panel = document.createElement('div');
  panel.id = 'tbFallbackExportPanel';
  panel.className = 'bg-emerald-50 border-2 border-emerald-400 rounded-2xl p-3 text-center space-y-2';
  panel.innerHTML = `
    <div class="text-xs font-extrabold text-emerald-950">&#9989; File Siap: <span class="font-mono">${fileName}</span></div>
    <p class="text-[10px] text-emerald-800 leading-snug">Jika di preview Spck Editor file belum otomatis masuk ke folder Download HP, gunakan salah satu opsi simpan di bawah ini:</p>
    <div class="flex flex-wrap justify-center gap-2 pt-0.5">
      <button type="button" onclick="shareCachedExcelFile()" class="bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold px-3 py-1.5 rounded-xl text-[11px] shadow-xs">
        &#128228; Simpan / Kirim ke WPS / WA
      </button>
      <a href="${dataUri}" download="${fileName}" target="_blank" class="bg-white border border-emerald-400 text-emerald-900 font-extrabold px-3 py-1.5 rounded-xl text-[11px] inline-block">
        &#128229; Buka Link File (.xlsx)
      </a>
    </div>
  `;
  counterEl.insertAdjacentElement('afterend', panel);
}

async function shareCachedExcelFile() {
  if (!lastGeneratedExcelCache) return;
  const { blob, fileName } = lastGeneratedExcelCache;
  const mime = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  const fileObj = new File([blob], fileName, { type: mime });

  if (navigator.share) {
    try {
      await navigator.share({ files: [fileObj], title: fileName });
      return;
    } catch (e) {
      if (e?.name === 'AbortError') return;
    }
  }
  alert('Preview Spck Editor membatasi akses penyimpanan file. Buka halaman ini di Google Chrome HP atau setelah di-build ke APK untuk download & share langsung ke WPS Office / WhatsApp.');
}

// ============================================================================
// 4. GENERATOR EXCEL MULTI-SHEET (.XLSX) OTOMATIS DOWNLOAD
// ============================================================================
async function downloadTutupBukuExcel(btnEl) {
  const btn = btnEl || document.querySelector('button[onclick*="downloadTutupBukuExcel"]');
  const originalHtml = btn ? btn.innerHTML : '';

  if (btn) {
    btn.disabled = true;
    btn.innerHTML = '<span>&#9203;</span><span>Menyiapkan &amp; Mengunduh Excel...</span>';
  }

  try {
    const XLSXLib = await ensureSheetJsLoaded();

    if (!tbSnapshotData || !tbSnapshotData.dashboard) {
      const freshRes = await callGasApi({ action: 'get_tutup_buku_candidates' });
      if (!freshRes || freshRes.status !== 'ok') {
        throw new Error(freshRes?.message || 'Gagal mengambil data tutup buku dari server.');
      }
      tbSnapshotData = freshRes;
      renderTutupBukuLists();
    }

    const dash = tbSnapshotData.dashboard;
    const orders = dash.orders_list || [];
    const scans = dash.scans_list || [];
    const { titipanSet, pdfBesokSet } = getSelectedCarryOverSets();
    const todayYMD = dash.today_ymd || getTodayJakartaYMD();

    const productPtMap = {};
    const ptSummaryMap = {};
    const expSummaryMap = {};

    const addProductMovement = (ptRaw, skuStr, isOutToday, resiCount = 1) => {
      const pt = (ptRaw && ptRaw !== '-') ? ptRaw : 'TANPA PT / UMUM';
      const breakdown = parseSkuItemsBreakdown(skuStr);

      if (!ptSummaryMap[pt]) {
        ptSummaryMap[pt] = { pt, resiKeluar: 0, pcsKeluar: 0, resiTertahanPdfBesok: 0, pcsTertahanPdfBesok: 0 };
      }

      if (isOutToday) ptSummaryMap[pt].resiKeluar += resiCount;
      else ptSummaryMap[pt].resiTertahanPdfBesok += resiCount;

      Object.entries(breakdown).forEach(([kodeSku, qty]) => {
        const key = `${pt}|||${kodeSku}`;
        if (!productPtMap[key]) {
          productPtMap[key] = {
            pt,
            sku: kodeSku,
            pcsKeluarHariIni: 0,
            pcsTitipanKeluar: 0,
            pcsTertahanBesok: 0
          };
        }
        if (isOutToday) {
          productPtMap[key].pcsKeluarHariIni += qty;
          ptSummaryMap[pt].pcsKeluar += qty;
        } else {
          productPtMap[key].pcsTertahanBesok += qty;
          ptSummaryMap[pt].pcsTertahanPdfBesok += qty;
        }
      });
    };

    let totalResiKeluarFisik = 0;
    let totalResiTitipanKeluar = 0;
    let totalResiPdfBesok = 0;

    orders.forEach(o => {
      const exp = o.ekspedisi || 'LAINNYA';
      if (!expSummaryMap[exp]) expSummaryMap[exp] = { ekspedisi: exp, order: 0, klop: 0, titipan: 0, tertahan: 0 };
      expSummaryMap[exp].order++;

      if (o.scan_result === 'KLOP') {
        expSummaryMap[exp].klop++;
        totalResiKeluarFisik++;
        addProductMovement(o.pt_cv, o.sku, true, 1);
      } else {
        expSummaryMap[exp].tertahan++;
        if (pdfBesokSet.has(o.resi)) totalResiPdfBesok++;
        addProductMovement(o.pt_cv, o.sku, false, 1);
      }
    });

    scans.forEach(s => {
      if (s.status === 'BLM_INPUT' && titipanSet.has(s.resi)) {
        const exp = s.ekspedisi || 'LAINNYA';
        if (!expSummaryMap[exp]) expSummaryMap[exp] = { ekspedisi: exp, order: 0, klop: 0, titipan: 0, tertahan: 0 };
        expSummaryMap[exp].titipan++;
        totalResiKeluarFisik++;
        totalResiTitipanKeluar++;

        const pt = (s.pt_cv && s.pt_cv !== '-') ? s.pt_cv : 'TANPA PT / UMUM';
        const breakdown = parseSkuItemsBreakdown(s.scanned_sku);
        addProductMovement(pt, s.scanned_sku, true, 1);

        Object.entries(breakdown).forEach(([kodeSku, qty]) => {
          const key = `${pt}|||${kodeSku}`;
          if (productPtMap[key]) productPtMap[key].pcsTitipanKeluar += qty;
        });
      }
    });

    const sortedProductPtRows = Object.values(productPtMap).sort((a, b) =>
      a.pt.localeCompare(b.pt) || a.sku.localeCompare(b.sku)
    );
    const sortedPtSummary = Object.values(ptSummaryMap).sort((a, b) => a.pt.localeCompare(b.pt));
    const sortedExpSummary = Object.values(expSummaryMap).sort((a, b) => b.order - a.order);

    // SHEET 1: RINGKASAN HARI INI
    const sheet1AoA = [
      ['LAPORAN TUTUP BUKU HARIAN DISPATCH - GUDANG DEPOK'],
      ['Tanggal Tutup Buku', todayYMD, '', 'Waktu Export', new Date().toLocaleString('id-ID')],
      [],
      ['1. RINGKASAN ANGKA UTAMA (KPI)'],
      ['Keterangan', 'Jumlah', 'Catatan Operasional'],
      ['Total Inputan Order (ANA, Instan, Kilat)', orders.length, 'Seluruh resi masuk dari file/PDF hari ini'],
      ['Total Aktivitas Scan Gudang', scans.length, 'Seluruh resi yang discan operator'],
      ['Order Terscan KLOP / Benar', dash.progress?.terpenuhi || 0, 'Stok otomatis berkurang hari ini'],
      ['Titipan Keluar Hari Ini (PDF Menyusul Besok)', totalResiTitipanKeluar, 'Barang SUDAH keluar fisik hari ini & stok berkurang'],
      ['TOTAL PAKET KELUAR FISIK HARI INI', totalResiKeluarFisik, 'Gabungan Order KLOP + Titipan Keluar'],
      ['Resi PDF Disimpan untuk Besok (Carry-Over)', totalResiPdfBesok, 'Barang BELUM keluar hari ini (stok tidak berkurang)'],
      [],
      ['2. RINGKASAN STOK KELUAR & TERTAHAN PER PT / CV'],
      ['PT / CV', 'Resi Keluar Hari Ini', 'Total Pcs Keluar Hari Ini', 'Resi Tertahan (PDF Besok)', 'Total Pcs Tertahan Besok'],
      ...sortedPtSummary.map(p => [p.pt, p.resiKeluar, p.pcsKeluar, p.resiTertahanPdfBesok, p.pcsTertahanPdfBesok]),
      [],
      ['3. RINGKASAN PER EKSPEDISI'],
      ['Ekspedisi', 'Total Order', 'Scan KLOP', 'Titipan Keluar', 'Belum Scan / Tertahan'],
      ...sortedExpSummary.map(e => [e.ekspedisi, e.order, e.klop, e.titipan, e.tertahan]),
      [],
      ['4. REKAP PRODUK KELUAR HARI INI (DISORTIR BERDASARKAN PT / CV)'],
      ['PT / CV', 'Kode SKU', 'Total Pcs Keluar Hari Ini', 'Termasuk Titipan (Pcs)', 'Pcs Tertahan PDF Besok'],
      ...sortedProductPtRows.map(r => [r.pt, r.sku, r.pcsKeluarHariIni, r.pcsTitipanKeluar, r.pcsTertahanBesok])
    ];

    // SHEET 2: PRODUK KELUAR & SORTIR PT
    const sheet2AoA = [
      ['PT / CV', 'Kode SKU', 'Total Pcs Keluar Hari Ini', 'Pcs Reguler (KLOP)', 'Pcs Titipan (Keluar Duluan)', 'Pcs Tertahan (PDF Besok)'],
      ...sortedProductPtRows.map(r => [
        r.pt,
        r.sku,
        r.pcsKeluarHariIni,
        Math.max(0, r.pcsKeluarHariIni - r.pcsTitipanKeluar),
        r.pcsTitipanKeluar,
        r.pcsTertahanBesok
      ])
    ];

    // SHEET 3: DATA INPUTAN ORDER
    const sheet3AoA = [
      ['Waktu Input', 'Sumber', 'No Order', 'Nomor Resi', 'Ekspedisi', 'PT / CV', 'SKU Order', 'Total Pcs', 'Kloter', 'Status Akhir', 'Keputusan Tutup Buku'],
      ...orders.map(o => {
        let keputusan = 'Selesai / Dihapus saat Reset';
        if (pdfBesokSet.has(o.resi)) keputusan = 'DIPERTAHANKAN UNTUK BESOK (PDF Besok - Barang Belum Keluar)';
        else if (o.scan_result !== 'KLOP') keputusan = 'Belum Terscan (Tidak Dicentang Besok)';
        return [
          o.tanggal_input,
          o.sumber,
          o.no_order,
          o.resi,
          o.ekspedisi,
          o.pt_cv,
          o.sku,
          o.pcs,
          o.kloter,
          o.scan_result,
          keputusan
        ];
      })
    ];

    // SHEET 4: HASIL SCAN GUDANG
    const sheet4AoA = [
      ['Waktu Scan', 'PIC Scanner', 'Ekspedisi Scan', 'PT / CV', 'Nomor Resi', 'SKU Hasil Scan', 'SKU Order', 'Status Validasi', 'Catatan / Keterangan', 'Keputusan Tutup Buku'],
      ...scans.map(s => {
        let keputusan = 'Selesai / Dihapus saat Reset';
        if (titipanSet.has(s.resi)) keputusan = 'TITIPAN BESOK (Barang Sudah Keluar Hari Ini, Menunggu PDF)';
        return [
          s.waktu,
          s.pic,
          s.ekspedisi,
          s.pt_cv,
          s.resi,
          s.scanned_sku,
          s.expected_sku,
          s.status,
          s.ket || '-',
          keputusan
        ];
      })
    ];

    // SHEET 5: CATATAN & PENDING BESOK
    const catatanRows = [
      ['Kategori Catatan', 'Nomor Resi', 'Ekspedisi', 'PT / CV', 'SKU', 'PIC / Sumber', 'Dampak Stok Hari Ini', 'Detail Catatan']
    ];

    scans.forEach(s => {
      if (titipanSet.has(s.resi)) {
        catatanRows.push([
          'TITIPAN (BARANG KELUAR DULUAN)',
          s.resi,
          s.ekspedisi,
          s.pt_cv,
          s.scanned_sku,
          s.pic,
          'STOK BERKURANG HARI INI',
          'Barang sudah dibawa kurir hari ini, inputan PDF resi menyusul besok.'
        ]);
      } else if (s.status === 'SALAH') {
        catatanRows.push([
          'SALAH SCAN SKU',
          s.resi,
          s.ekspedisi,
          s.pt_cv,
          `Scan: ${s.scanned_sku} | Order: ${s.expected_sku}`,
          s.pic,
          'PERLU CEK FISIK',
          s.ket || 'Ketidakcocokan SKU antara fisik paket dan data order.'
        ]);
      } else if (s.ket && s.ket.includes('BEDA EKSPEDISI')) {
        catatanRows.push([
          'BEDA EKSPEDISI',
          s.resi,
          s.ekspedisi,
          s.pt_cv,
          s.scanned_sku,
          s.pic,
          'STOK BERKURANG (KLOP SKU)',
          s.ket
        ]);
      }
    });

    orders.forEach(o => {
      if (pdfBesokSet.has(o.resi)) {
        catatanRows.push([
          'PDF RESI BESOK (CARRY-OVER)',
          o.resi,
          o.ekspedisi,
          o.pt_cv,
          o.sku,
          o.sumber,
          'STOK TIDAK KELUAR HARI INI',
          'Inputan resi sudah masuk hari ini, fisik paket dijadwalkan keluar besok.'
        ]);
      }
    });

    const wb = XLSXLib.utils.book_new();
    const ws1 = XLSXLib.utils.aoa_to_sheet(sheet1AoA);
    const ws2 = XLSXLib.utils.aoa_to_sheet(sheet2AoA);
    const ws3 = XLSXLib.utils.aoa_to_sheet(sheet3AoA);
    const ws4 = XLSXLib.utils.aoa_to_sheet(sheet4AoA);
    const ws5 = XLSXLib.utils.aoa_to_sheet(catatanRows);

    ws1['!cols'] = [{ wch: 36 }, { wch: 24 }, { wch: 22 }, { wch: 22 }, { wch: 22 }];
    ws2['!cols'] = [{ wch: 24 }, { wch: 18 }, { wch: 22 }, { wch: 18 }, { wch: 24 }, { wch: 22 }];
    ws3['!cols'] = [{ wch: 14 }, { wch: 10 }, { wch: 20 }, { wch: 22 }, { wch: 16 }, { wch: 14 }, { wch: 18 }, { wch: 10 }, { wch: 18 }, { wch: 14 }, { wch: 38 }];
    ws4['!cols'] = [{ wch: 14 }, { wch: 18 }, { wch: 16 }, { wch: 14 }, { wch: 22 }, { wch: 18 }, { wch: 18 }, { wch: 15 }, { wch: 30 }, { wch: 38 }];
    ws5['!cols'] = [{ wch: 28 }, { wch: 22 }, { wch: 16 }, { wch: 14 }, { wch: 22 }, { wch: 16 }, { wch: 26 }, { wch: 45 }];

    XLSXLib.utils.book_append_sheet(wb, ws1, '1_RINGKASAN_HARI_INI');
    XLSXLib.utils.book_append_sheet(wb, ws2, '2_PRODUK_KELUAR_PT');
    XLSXLib.utils.book_append_sheet(wb, ws3, '3_DATA_INPUTAN_ORDER');
    XLSXLib.utils.book_append_sheet(wb, ws4, '4_HASIL_SCAN_GUDANG');
    XLSXLib.utils.book_append_sheet(wb, ws5, '5_CATATAN_PENDING_BESOK');

    const fileName = `Tutup_Buku_Dispatch_${todayYMD}.xlsx`;

    // Buat binary array + base64 sekaligus untuk kompatibilitas lintas WebView & Browser
    const wboutArray = XLSXLib.write(wb, { bookType: 'xlsx', type: 'array' });
    const wboutBase64 = XLSXLib.write(wb, { bookType: 'xlsx', type: 'base64' });
    const blob = new Blob([wboutArray], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    });

    lastGeneratedExcelCache = { blob, base64: wboutBase64, fileName };

    await deliverExcelToAndroidOrBrowser(blob, wboutBase64, fileName);

    tbHasDownloadedExcel = true;
    updateResetButtonLockState();

    if (btn) {
      btn.innerHTML = '<span>&#9989;</span><span>Excel Siap! (Klik untuk Unduh Ulang)</span>';
    }
  } catch (err) {
    console.error('[Download Tutup Buku Excel Error]', err);
    alert('Gagal mengunduh Excel: ' + (err.message || err));
    if (btn) btn.innerHTML = originalHtml;
  } finally {
    if (btn) btn.disabled = false;
  }
}

// ============================================================================
// 5. EKSEKUSI RESET HARIAN (HAPUS INPUTAN & SCAN, PERTAHANKAN CARRY-OVER & KAMUS)
// ============================================================================
async function executeDailyResetFromModal() {
  const { titipanSet, pdfBesokSet } = getSelectedCarryOverSets();

  const warnText = tbHasDownloadedExcel
    ? `File Excel Tutup Buku sudah dibuat.\n\nLanjutkan Reset Harian?\n- Seluruh inputan (ANA, Instan, Kilat) & hasil scan hari ini akan DIHAPUS.\n- ${titipanSet.size} Resi Titipan & ${pdfBesokSet.size} Resi PDF Besok tetap DISIMPAN untuk besok.\n- Kamus SKU, Alias, PT/CV, dan Akun User TIDAK TERSENTUH.`
    : `PERHATIAN: Anda belum membuat/mengunduh file Excel Tutup Buku!\n\nApakah Anda yakin tetap ingin menghapus seluruh data scan & inputan hari ini sekarang?`;

  if (!confirm(warnText)) return;

  const btn = document.getElementById('btnExecuteDailyReset');
  if (btn) {
    btn.disabled = true;
    btn.innerText = 'Membersihkan Data Harian...';
  }

  try {
    const res = await callGasApi({
      action: 'execute_daily_reset',
      keep_titipan_resis: Array.from(titipanSet),
      keep_pdf_besok_resis: Array.from(pdfBesokSet)
    });

    if (!res || res.status !== 'ok') {
      alert(res?.message || 'Gagal melakukan reset harian.');
      return;
    }

    localStorage.setItem(STORAGE_LAST_CLOSED_DATE, getTodayJakartaYMD());
    localStorage.removeItem(STORAGE_MISSED_BACKUP_ALERT);

    closeTutupBukuModal();
    alert(res.message);

    if (typeof loadDashboardData === 'function') {
      await loadDashboardData();
    }
  } catch (err) {
    alert('Error saat reset harian: ' + err.message);
  } finally {
    updateResetButtonLockState();
  }
}