// =========================================================================
// DASHBOARD-REKAP.JS — Progress, 4 Tabel Rekap, Edit Order/Scan, PT/CV,
// Crosscheck Pivot + Merge Tabel (Anti-Reset Realtime), Titipan, Copy WA,
// Laporan Produk & Ekspedisi + Kolom Asal Angka & Resi Klikable,
// Batch Edit Salah Ekspedisi (Filter PIC + 2 Opsi)
// [OPTIMIZED: Debounce Realtime, Lazy Render per Tab, O(N) Pivot, Limit 100 Baris]
// =========================================================================

const LOCAL_SCAN_PTCV_KEY = 'wms_scan_ptcv_overrides_v9';
const ADMIN_REALTIME_SIGNAL_KEY = 'wms_realtime_sync_signal_v9';
const CROSSCHECK_MERGE_RULES_KEY = 'wms_crosscheck_merge_rules_v9';

let dashOrdersCache = [];
let dashScansCache = [];
let titipanPastSummaryCache = { total_resi: 0, by_ekspedisi: {}, by_sku: {}, items: [] };
let dashAutoSyncTimer = null;
let realtimeReloadTimer = null;
let showAllRowsMap = {};
let isRealtimeConnected = false;
let pendingDeleteResiList = [];
let crosscheckAuditStore = {};
let crosscheckMergeRules = [];
let isCrosscheckMergePanelOpen = false;
let crosscheckDraftCheckedExps = [];
let crosscheckDraftTargetName = '';

let showLaporanProdukDetail = false;
let showLaporanEkspedisiDetail = false;

function toggleLaporanProdukDetail() {
  showLaporanProdukDetail = !showLaporanProdukDetail;
  applyLaporanDetailVisibility();
}

function toggleLaporanEkspedisiDetail() {
  showLaporanEkspedisiDetail = !showLaporanEkspedisiDetail;
  applyLaporanDetailVisibility();
}

function applyLaporanDetailVisibility() {
  document.querySelectorAll('.col-laporan-produk-detail').forEach(el => {
    el.classList.toggle('hidden', !showLaporanProdukDetail);
  });
  const pNote = document.getElementById('laporanProdukNoteBox');
  if (pNote) pNote.classList.remove('hidden');
  const pBtn = document.getElementById('btnToggleLaporanProdukDetail');
  if (pBtn) pBtn.innerText = showLaporanProdukDetail ? 'Sembunyikan Keterangan' : 'Tampilkan Keterangan';

  document.querySelectorAll('.col-laporan-ekspedisi-detail').forEach(el => {
    el.classList.toggle('hidden', !showLaporanEkspedisiDetail);
  });
  const eNote = document.getElementById('laporanEkspedisiNoteBox');
  if (eNote) {
    const hasContent = eNote.innerHTML.trim().length > 0;
    eNote.classList.toggle('hidden', !hasContent);
  }
  const eBtn = document.getElementById('btnToggleLaporanEkspedisiDetail');
  if (eBtn) eBtn.innerText = showLaporanEkspedisiDetail ? 'Sembunyikan Keterangan' : 'Tampilkan Keterangan';
}

let currentLaporanSnapshot = {
  dateStr: '',
  ptCvFilter: '',
  isGlobalMode: false,
  expFilter: '',
  produkRows: [],
  totalTargetPcs: 0,
  totalAktualPcs: 0,
  totalSelisihPcs: 0,
  titipanTodayProducts: {},
  titipanPastProducts: {},
  titipanPastResiCount: 0,
  excludedSalahCount: 0,
  excludedSalahProducts: {},
  excludedSalahResis: [],
  excludedBlmInputCount: 0,
  excludedBlmInputProducts: {},
  excludedBlmInputResis: [],
  ekspedisiRows: [],
  totalTargetResi: 0,
  totalValidResi: 0,
  outboundResisByExp: {},
  titipanTodayResis: [],
  titipanPastItems: []
};

function escAttr(val) {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function getSafeJakartaYMD() {
  if (typeof getTodayJakartaYMD === 'function') return getTodayJakartaYMD();
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(new Date());
}

function renderResiJumpBtn(resi, preferredSide = 'SCAN', badgeText = '', colorClass = 'bg-slate-100 hover:bg-blue-600 text-slate-800 hover:text-white border-slate-300') {
  const safeResi = escAttr(resi);
  const label = badgeText ? `${safeResi} (${escAttr(badgeText)})` : safeResi;
  return `<button type="button" onclick="jumpAndScrollToResi('${safeResi}', '', '${escAttr(preferredSide)}')" title="Klik untuk lompat ke resi ${safeResi} di Dashboard" class="inline-flex items-center font-mono text-[9.5px] font-bold px-1.5 py-0.5 rounded border transition cursor-pointer ${colorClass}">${label}</button>`;
}

// =========================================================================
// PENYIMPANAN & MANAJEMEN ATURAN GABUNG (MERGE) TABEL CROSSCHECK
// =========================================================================
function loadCrosscheckMergeRules() {
  try {
    const raw = localStorage.getItem(CROSSCHECK_MERGE_RULES_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        crosscheckMergeRules = parsed;
        return;
      }
    }
  } catch (e) {}
  crosscheckMergeRules = [];
}

function saveCrosscheckMergeRules() {
  try {
    if (crosscheckMergeRules.length > 0) {
      localStorage.setItem(CROSSCHECK_MERGE_RULES_KEY, JSON.stringify(crosscheckMergeRules));
    } else {
      localStorage.removeItem(CROSSCHECK_MERGE_RULES_KEY);
    }
  } catch (e) {}
}

loadCrosscheckMergeRules();

function syncCrosscheckMergeDraftState() {
  const panelBody = document.getElementById('crosscheckMergePanelBody');
  if (panelBody) {
    isCrosscheckMergePanelOpen = !panelBody.classList.contains('hidden');
    const checkedEls = panelBody.querySelectorAll('.chk-merge-exp:checked');
    if (panelBody.querySelectorAll('.chk-merge-exp').length > 0) {
      crosscheckDraftCheckedExps = Array.from(checkedEls).map(cb => String(cb.value || '').trim().toUpperCase());
    }
    const nameEl = document.getElementById('mergeTargetNameInput');
    if (nameEl) {
      crosscheckDraftTargetName = nameEl.value;
    }
  }
}

function toggleCrosscheckMergePanel() {
  const body = document.getElementById('crosscheckMergePanelBody');
  const btn = document.getElementById('btnToggleMergePanel');
  if (!body || !btn) return;
  const isHidden = body.classList.toggle('hidden');
  isCrosscheckMergePanelOpen = !isHidden;
  btn.innerText = isHidden ? '+ Gabungkan Ekspedisi' : 'Tutup Panel Gabung';
  if (!isHidden) {
    setTimeout(() => document.getElementById('mergeTargetNameInput')?.focus(), 60);
  } else {
    crosscheckDraftCheckedExps = [];
    crosscheckDraftTargetName = '';
  }
}

function applyCrosscheckMergeFromForm() {
  const checkedBoxes = Array.from(document.querySelectorAll('.chk-merge-exp:checked'));
  const sources = checkedBoxes.map(cb => String(cb.value || '').trim().toUpperCase()).filter(Boolean);
  const targetNameRaw = (document.getElementById('mergeTargetNameInput')?.value || '').trim().toUpperCase();

  if (sources.length < 2) {
    showFloatingToast({
      type: 'error',
      title: 'Pilih Minimal 2 Ekspedisi',
      message: 'Centang minimal 2 tabel ekspedisi yang ingin digabungkan.',
      duration: 4
    });
    return;
  }

  if (!targetNameRaw) {
    showFloatingToast({
      type: 'error',
      title: 'Nama Gabungan Kosong',
      message: 'Ketik nama tabel gabungan terlebih dahulu (contoh: JNT SEMUA).',
      duration: 4
    });
    document.getElementById('mergeTargetNameInput')?.focus();
    return;
  }

  const expandedSources = new Set();
  sources.forEach(src => {
    const existingRule = crosscheckMergeRules.find(r => r.targetName === src);
    if (existingRule) {
      existingRule.sources.forEach(s => expandedSources.add(s));
    } else {
      expandedSources.add(src);
    }
  });

  crosscheckMergeRules = crosscheckMergeRules
    .map(r => ({
      ...r,
      sources: r.sources.filter(s => !expandedSources.has(s))
    }))
    .filter(r => r.sources.length >= 2 && r.targetName !== targetNameRaw);

  crosscheckMergeRules.push({
    id: 'MRG-' + Date.now(),
    targetName: targetNameRaw,
    sources: Array.from(expandedSources)
  });

  saveCrosscheckMergeRules();

  crosscheckDraftCheckedExps = [];
  crosscheckDraftTargetName = '';
  isCrosscheckMergePanelOpen = false;

  const filterExpEl = document.getElementById('filterCrosscheckExp');
  if (filterExpEl && expandedSources.has(filterExpEl.value)) {
    filterExpEl.value = targetNameRaw;
  }

  renderCrosscheckPivot();
  renderLaporanSection();
  showFloatingToast({
    type: 'upload_success',
    title: `Berhasil Digabung: ${targetNameRaw}`,
    message: `${Array.from(expandedSources).join(' + ')} disatukan. Semua SKU, Qty, dan AWB otomatis terjumlah.`,
    duration: 5
  });
}

function unmergeCrosscheckRule(ruleId) {
  const targetRule = crosscheckMergeRules.find(r => r.id === ruleId);
  crosscheckMergeRules = crosscheckMergeRules.filter(r => r.id !== ruleId);
  saveCrosscheckMergeRules();

  const filterExpEl = document.getElementById('filterCrosscheckExp');
  if (filterExpEl && targetRule && filterExpEl.value === targetRule.targetName) {
    filterExpEl.value = '';
  }

  renderCrosscheckPivot();
  renderLaporanSection();
  showFloatingToast({
    type: 'edit_success',
    title: 'Tabel Dipisahkan Kembali',
    message: targetRule ? `${targetRule.targetName} dikembalikan ke ekspedisi masing-masing.` : 'Gabungan dihapus.',
    duration: 4
  });
}

function resetAllCrosscheckMerges() {
  if (!crosscheckMergeRules.length) return;
  crosscheckMergeRules = [];
  saveCrosscheckMergeRules();
  const filterExpEl = document.getElementById('filterCrosscheckExp');
  if (filterExpEl) filterExpEl.value = '';
  renderCrosscheckPivot();
  renderLaporanSection();
  showFloatingToast({
    type: 'edit_success',
    title: 'Semua Gabungan Direset',
    message: 'Seluruh tabel ekspedisi kembali terpisah.',
    duration: 4
  });
}

function toggleStickyProgressDetails() {
  const wrap = document.getElementById('stickyProgressDetailsWrap');
  const btn = document.getElementById('btnToggleStickyDetails');
  if (!wrap || !btn) return;
  const isHidden = wrap.classList.toggle('hidden');
  btn.innerText = isHidden ? 'Lihat Ekspedisi' : 'Sembunyikan Detail';
}

function toggleErrorAlertBody() {
  const list = document.getElementById('errorAlertList');
  const btn = document.getElementById('btnToggleAlertBody');
  if (!list || !btn) return;
  const isHidden = list.classList.toggle('hidden');
  btn.innerText = isHidden ? 'Buka List' : 'Tutup List';
}

async function safeCopyToClipboard(text, successTitle, successMessage) {
  const content = String(text || '').trim();
  if (!content) {
    showFloatingToast({ type: 'partial', title: 'Data Kosong', message: 'Tidak ada data untuk disalin.', duration: 4 });
    return;
  }

  let copied = false;
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(content);
      copied = true;
    }
  } catch (e) {
    copied = false;
  }

  if (!copied) {
    try {
      const ta = document.createElement('textarea');
      ta.value = content;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.top = '-9999px';
      ta.style.left = '-9999px';
      document.body.appendChild(ta);
      ta.focus();
      ta.select();
      copied = document.execCommand('copy');
      document.body.removeChild(ta);
    } catch (err2) {
      copied = false;
    }
  }

  if (copied) {
    showFloatingToast({
      type: 'upload_success',
      title: successTitle || 'Berhasil Disalin!',
      message: successMessage || 'Teks siap ditempel.',
      duration: 5
    });
  } else {
    window.prompt('Salin teks di bawah ini secara manual:', content);
  }
}

function showFloatingToast({ type = 'upload_success', title = '', message = '', duration = 5 }) {
  const container = document.getElementById('floatingToastContainer');
  if (!container) return;

  const styles = {
    upload_success: {
      wrapper: 'bg-emerald-600 text-white border-emerald-400',
      badge: 'bg-white/20 text-white',
      bar: 'bg-emerald-200',
      icon: '&#10003;',
      defaultTitle: 'Upload Berhasil'
    },
    partial: {
      wrapper: 'bg-amber-500 text-slate-950 border-amber-300',
      badge: 'bg-slate-950/15 text-slate-950',
      bar: 'bg-slate-900/60',
      icon: '&#9888;',
      defaultTitle: 'Perhatian'
    },
    error: {
      wrapper: 'bg-rose-600 text-white border-rose-400',
      badge: 'bg-white/20 text-white',
      bar: 'bg-rose-200',
      icon: '&#10005;',
      defaultTitle: 'Gagal Memproses'
    },
    delete_success: {
      wrapper: 'bg-slate-900 text-white border-rose-500 border-l-4',
      badge: 'bg-rose-500/25 text-rose-200',
      bar: 'bg-rose-500',
      icon: '&#128465;',
      defaultTitle: 'Data Berhasil Dihapus'
    },
    edit_success: {
      wrapper: 'bg-sky-600 text-white border-sky-400',
      badge: 'bg-white/20 text-white',
      bar: 'bg-sky-200',
      icon: '&#9998;',
      defaultTitle: 'Perubahan Disimpan'
    }
  };

  const cfg = styles[type] || styles.upload_success;
  const finalTitle = title || cfg.defaultTitle;
  const toastEl = document.createElement('div');
  toastEl.className = `pointer-events-auto rounded-2xl shadow-xl border overflow-hidden toast-enter ${cfg.wrapper}`;

  let remaining = Math.max(2, parseInt(duration, 10) || 5);

  toastEl.innerHTML = `
    <div class="p-3.5 flex items-start gap-3">
      <div class="w-7 h-7 rounded-xl ${cfg.badge} flex items-center justify-center font-black text-sm shrink-0 mt-0.5">
        ${cfg.icon}
      </div>
      <div class="flex-1 min-w-0">
        <div class="flex items-center justify-between gap-2">
          <span class="font-extrabold text-xs tracking-wide">${finalTitle}</span>
          <span class="toast-countdown text-[10px] font-mono font-bold px-1.5 py-0.5 rounded ${cfg.badge}">${remaining}d</span>
        </div>
        ${message ? `<p class="text-[11px] opacity-95 mt-1 leading-snug break-words">${message}</p>` : ''}
      </div>
      <button type="button" class="toast-close opacity-75 hover:opacity-100 font-bold text-base leading-none px-1">&times;</button>
    </div>
    <div class="w-full h-1 bg-black/15">
      <div class="toast-progress-bar h-full ${cfg.bar}" style="width: 100%; transition: width ${remaining}s linear;"></div>
    </div>
  `;

  container.appendChild(toastEl);

  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      const barEl = toastEl.querySelector('.toast-progress-bar');
      if (barEl) barEl.style.width = '0%';
    });
  });

  const countdownEl = toastEl.querySelector('.toast-countdown');
  const closeBtn = toastEl.querySelector('.toast-close');

  const removeToast = () => {
    clearInterval(tickTimer);
    clearTimeout(autoCloseTimer);
    if (!toastEl.parentNode) return;
    toastEl.classList.remove('toast-enter');
    toastEl.classList.add('toast-exit');
    setTimeout(() => {
      if (toastEl.parentNode) toastEl.parentNode.removeChild(toastEl);
    }, 240);
  };

  const tickTimer = setInterval(() => {
    remaining -= 1;
    if (remaining > 0 && countdownEl) {
      countdownEl.innerText = `${remaining}d`;
    }
  }, 1000);

  const autoCloseTimer = setTimeout(removeToast, remaining * 1000);
  if (closeBtn) closeBtn.onclick = removeToast;
}

function getLocalScanPtCvMap() {
  try {
    return JSON.parse(localStorage.getItem(LOCAL_SCAN_PTCV_KEY) || '{}');
  } catch (e) {
    return {};
  }
}

function setLocalScanPtCv(resi, ptCv) {
  const r = String(resi || '').trim().toUpperCase();
  if (!r) return;
  const map = getLocalScanPtCvMap();
  const cleanPt = normalizePtCvCode(ptCv);
  if (cleanPt) map[r] = cleanPt;
  else delete map[r];
  try {
    localStorage.setItem(LOCAL_SCAN_PTCV_KEY, JSON.stringify(map));
  } catch (e) {}
}

function normalizePtCvCode(val) {
  const clean = String(val || '').trim().toUpperCase();
  return (!clean || clean === '-' || clean === 'NULL' || clean === 'UNDEFINED') ? '' : clean;
}

function getEffectiveCrosscheckExp(orderObj, scanObj = null) {
  if (orderObj) {
    if (orderObj.ekspedisi_crosscheck) {
      return String(orderObj.ekspedisi_crosscheck).trim().toUpperCase();
    }
    if (typeof resolveCrosscheckExpeditionLabel === 'function') {
      return resolveCrosscheckExpeditionLabel(orderObj.ekspedisi, orderObj.ekspedisi_raw, orderObj.sumber);
    }
    const exp = String(orderObj.ekspedisi || 'LAINNYA').trim().toUpperCase();
    const raw = String(orderObj.ekspedisi_raw || '').trim().toUpperCase();
    const src = String(orderObj.sumber || '').trim().toUpperCase();
    if (exp === 'J&T' && (src.includes('TIKTOK') || raw.includes('TIKTOK') || raw.includes('TOKOPEDIA'))) {
      return 'J&T TIKTOK';
    }
    return exp;
  }
  if (scanObj) {
    return String(scanObj.ekspedisi || 'LAINNYA').trim().toUpperCase();
  }
  return 'LAINNYA';
}

function resolveOrderInputDate(o) {
  const candidates = [o.tanggal_input, o.tgl_input, o.tanggal, o.created_at, o.waktu_input, o.timestamp];
  for (const raw of candidates) {
    if (raw === undefined || raw === null) continue;
    const s = String(raw).trim();
    if (!s || s === '-' || s.toLowerCase() === 'null' || s.toLowerCase() === 'undefined') continue;

    const isoMatch = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (isoMatch) {
      return `${isoMatch[3]}/${isoMatch[2]}/${isoMatch[1]}`;
    }
    const dmyMatch = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})/);
    if (dmyMatch) {
      const dd = dmyMatch[1].padStart(2, '0');
      const mm = dmyMatch[2].padStart(2, '0');
      const yy = dmyMatch[3].length === 2 ? `20${dmyMatch[3]}` : dmyMatch[3];
      return `${dd}/${mm}/${yy}`;
    }
    return s;
  }
  return new Date().toLocaleDateString('id-ID', {
    timeZone: 'Asia/Jakarta',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric'
  });
}

function isAnyModalOpen() {
  const modalIds = [
    'editOrderModal',
    'editScanModal',
    'batchEditExpModal',
    'crosscheckDrillModal',
    'deleteOptionsModal',
    'titipanBesokModal',
    'quickDefineModal',
    'batchDefineModal',
    'waPickupReportModal'
  ];
  const modalOpen = modalIds.some(id => {
    const el = document.getElementById(id);
    return el && !el.classList.contains('hidden');
  });
  if (modalOpen) return true;

  const activeEl = document.activeElement;
  if (activeEl && activeEl.id === 'mergeTargetNameInput') {
    return true;
  }

  return false;
}

function startDashboardAutoSync() {
  if (typeof subscribeWmsRealtime === 'function') {
    subscribeWmsRealtime(
      () => {
        if (isAnyModalOpen()) return;
        clearTimeout(realtimeReloadTimer);
        realtimeReloadTimer = setTimeout(() => {
          loadDashboard(true);
        }, 1800);
      },
      (status) => {
        isRealtimeConnected = (status === 'SUBSCRIBED');
        const indicator = document.getElementById('dashSyncIndicator');
        if (indicator && isRealtimeConnected && !indicator.innerText.includes('Realtime')) {
          indicator.innerText = indicator.innerText.replace('Live', 'Live Realtime ⚡');
        }
      }
    );
  }

  if (dashAutoSyncTimer) clearInterval(dashAutoSyncTimer);
  dashAutoSyncTimer = setInterval(() => {
    if (document.hidden || isAnyModalOpen() || isRealtimeConnected) return;
    const secDash = document.getElementById('secDashboard');
    const secCross = document.getElementById('secCrosscheck');
    const secLap = document.getElementById('secLaporan');
    const onLiveTab = (secDash && !secDash.classList.contains('hidden'))
      || (secCross && !secCross.classList.contains('hidden'))
      || (secLap && !secLap.classList.contains('hidden'));
    if (onLiveTab) {
      loadDashboard(true);
    }
  }, 30000);
}

async function loadDashboard(isSilent = false) {
  const indicator = document.getElementById('dashSyncIndicator');
  if (indicator && !isSilent) indicator.innerText = 'Memuat...';

  try {
    const res = await callGasApi({ action: 'get_dashboard' });
    if (res.status !== 'ok') {
      if (!isSilent) {
        showFloatingToast({ type: 'error', title: 'Gagal Memuat Dashboard', message: res.message || 'Unknown error', duration: 6 });
      }
      return;
    }

    if (!Array.isArray(res.orders_list)) {
      if (indicator) indicator.innerText = 'Format Data Tidak Valid!';
      return;
    }

    dashOrdersCache = res.orders_list.map(o => ({
      ...o,
      resolved_tgl_input: resolveOrderInputDate(o),
      ekspedisi_crosscheck: getEffectiveCrosscheckExp(o)
    }));
    dashScansCache = Array.isArray(res.scans_list) ? res.scans_list : [];
    titipanPastSummaryCache = res.titipan_past_summary || { total_resi: 0, by_ekspedisi: {}, by_sku: {}, items: [] };

    const orderByResi = {};
    dashOrdersCache.forEach(o => { orderByResi[o.resi] = o; });
    const localScanPtMap = getLocalScanPtCvMap();

    dashScansCache.forEach(s => {
      const ord = orderByResi[s.resi];
      s.has_exp_mismatch = false;
      s.order_ekspedisi = ord ? ord.ekspedisi : '';
      s.resolved_tgl_input = ord ? ord.resolved_tgl_input : '';
      const resolvedPt = normalizePtCvCode(ord ? ord.pt_cv : '') || normalizePtCvCode(s.pt_cv) || (localScanPtMap[s.resi] || '');
      s.resolved_pt_cv = resolvedPt || '-';
      if (ord && s.status === 'BENAR') {
        const scanExp = getOrderExpForGrouping(s);
        const ordExp = getOrderExpForGrouping(ord);
        if (scanExp && scanExp !== 'LAINNYA' && ordExp) {
          if (typeof window.isEkspedisiMismatch === 'function') {
            s.has_exp_mismatch = window.isEkspedisiMismatch(ordExp, scanExp);
          } else if (scanExp !== ordExp) {
            s.has_exp_mismatch = true;
          }
        }
      }
    });

    const uninputScansCount = dashScansCache.filter(s => s.status === 'BLM_INPUT' && !s.is_titipan).length;
    const badgeTitipan = document.getElementById('badgeUninputForTitipan');
    if (badgeTitipan) badgeTitipan.innerText = uninputScansCount;

    const prog = res.progress || { total: 0, terpenuhi: 0, belum: 0, persen: 0 };
    const totalNum = Number(prog.total) || 0;
    const doneNum = Number(prog.terpenuhi) || 0;
    const pctNum = totalNum > 0 ? Math.min(100, Math.max(0, Math.round((doneNum / totalNum) * 100))) : 0;
    const visualWidth = doneNum > 0 ? Math.max(3, pctNum) : 0;

    const fill = document.getElementById('progressBarFill');
    const pctBig = document.getElementById('progressPercentBig');
    const fracText = document.getElementById('progressFractionText');

    if (fill) fill.style.width = `${visualWidth}%`;
    if (pctBig) pctBig.innerText = `${pctNum}%`;
    if (fracText) fracText.innerText = `${doneNum} / ${totalNum} Order`;

    document.getElementById('dashTotalOrder').innerText = totalNum;
    document.getElementById('dashTerpenuhi').innerText = doneNum;
    document.getElementById('dashBelum').innerText = prog.belum;

    const isTabVisible = (id) => {
      const el = document.getElementById(id);
      return el && !el.classList.contains('hidden');
    };

    renderHeaderInputDateBadges();
    renderMiniExpeditionProgress(res.kurir || {});
    populateDashboardFilterOptions();
    renderErrorAlerts(res.errors || []);

    if (isTabVisible('secDashboard')) renderFourRekapTables();
    if (isTabVisible('secLaporan')) renderLaporanSection();
    if (isTabVisible('secCrosscheck')) renderCrosscheckPivot();

    if (indicator) {
      const nowStr = new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
      const modeLabel = isRealtimeConnected ? 'Live Realtime ⚡' : 'Live';
      indicator.innerText = `${modeLabel} (${nowStr}) • ${dashOrdersCache.length} Input | ${dashScansCache.length} Scan`;
    }
  } catch (err) {
    if (indicator) indicator.innerText = 'Gagal Sync';
    if (!isSilent) {
      showFloatingToast({ type: 'error', title: 'Koneksi Terputus', message: err.message, duration: 6 });
    }
  }
}

function renderHeaderInputDateBadges() {
  const container = document.getElementById('dashInputDateBadges');
  if (!container) return;

  const dateCounts = {};
  dashOrdersCache.forEach(o => {
    const d = o.resolved_tgl_input || '-';
    dateCounts[d] = (dateCounts[d] || 0) + 1;
  });

  const entries = Object.entries(dateCounts);
  if (!entries.length) {
    const todayStr = new Date().toLocaleDateString('id-ID', {
      timeZone: 'Asia/Jakarta', day: '2-digit', month: '2-digit', year: 'numeric'
    });
    container.innerHTML = `<span class="text-[10px] bg-indigo-50 text-indigo-700 border border-indigo-200 px-2 py-0.5 rounded-full font-bold">&#128197; Tgl Input: ${todayStr}</span>`;
    return;
  }

  const activeTglFilter = document.getElementById('filterDashTanggal')?.value || '';
  container.innerHTML = entries.map(([tgl, cnt]) => {
    const isActive = activeTglFilter === tgl;
    const btnClass = isActive
      ? 'bg-indigo-600 text-white border-indigo-600'
      : 'bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border-indigo-200';
    return `<button type="button" onclick="toggleQuickDateFilter('${escAttr(tgl)}')" title="Klik untuk filter tanggal input ${escAttr(tgl)}" class="text-[10px] border px-2 py-0.5 rounded-full font-bold transition cursor-pointer ${btnClass}">
              &#128197; Input: ${escAttr(tgl)} (${cnt})
            </button>`;
  }).join('');
}

function toggleQuickDateFilter(tgl) {
  const sel = document.getElementById('filterDashTanggal');
  if (!sel) return;
  sel.value = (sel.value === tgl) ? '' : tgl;
  renderHeaderInputDateBadges();
  renderFourRekapTables();
}

// =========================================================================
// HELPER PENGGABUNGAN NAMA EKSPEDISI UNTUK TAB 4 (LAPORAN)
// Terhubung ke ekspedisi-gabungan.js (jika ada) & crosscheckMergeRules
// =========================================================================
function resolveLaporanEkspedisiGroup(rawExp) {
  const cleanExp = String(rawExp || 'LAINNYA').trim().toUpperCase() || 'LAINNYA';

  if (typeof window.resolveEkspedisiGabungan === 'function') {
    const mapped = String(window.resolveEkspedisiGabungan(cleanExp) || '').trim().toUpperCase();
    if (mapped) return mapped;
  }
  if (typeof window.getEkspedisiGabunganName === 'function') {
    const mapped = String(window.getEkspedisiGabunganName(cleanExp) || '').trim().toUpperCase();
    if (mapped) return mapped;
  }

  if (Array.isArray(crosscheckMergeRules) && crosscheckMergeRules.length > 0) {
    const matchedRule = crosscheckMergeRules.find(rule =>
      Array.isArray(rule.sources) &&
      rule.sources.some(src => String(src || '').trim().toUpperCase() === cleanExp)
    );
    if (matchedRule && matchedRule.targetName) {
      return String(matchedRule.targetName).trim().toUpperCase();
    }
  }

  if (cleanExp.includes('CARGO') || cleanExp.includes('KARGO')) {
    return 'LAIN-LAIN';
  }

  return cleanExp;
}

function getOrderExpForGrouping(obj) {
  if (!obj) return 'LAINNYA';
  const raw = String(obj.ekspedisi_raw || obj.ekspedisi_mentah || '').trim().toUpperCase();
  const norm = String(obj.ekspedisi || '').trim().toUpperCase();
  if (raw.includes('CARGO') || raw.includes('KARGO')) return raw;
  return norm || raw || 'LAINNYA';
}

// =========================================================================
// TAB 4: LAPORAN PRODUK KELUAR & LAPORAN EKSPEDISI + ASAL ANGKA & RESI KLIK
// =========================================================================
function renderLaporanSection() {
  const dateInp = document.getElementById('laporanDateInput');
  const todayYMD = getSafeJakartaYMD();
  if (dateInp && !dateInp.value) dateInp.value = todayYMD;
  const selectedDate = dateInp ? dateInp.value : todayYMD;

  const ptSel = document.getElementById('filterLaporanPtCv');
  if (ptSel) {
    const prevPt = ptSel.value;
    const ptOpts = [
      '<option value="">Semua PT/CV</option>',
      '<option value="__KOSONG__">(Kosong / Belum Diisi)</option>',
      ...ptCvList.map(p => `<option value="${escAttr(p.kode)}">(${escAttr(p.kode)}) ${escAttr(p.nama)}</option>`)
    ];
    ptSel.innerHTML = ptOpts.join('');
    if (prevPt) ptSel.value = prevPt;
  }

  const orderByResi = {};
  dashOrdersCache.forEach(o => { orderByResi[o.resi] = o; });
  const scanByResi = {};
  dashScansCache.forEach(s => { scanByResi[s.resi] = s; });

  const expSel = document.getElementById('filterLaporanEkspedisi');
  const expSet = new Set();
  dashOrdersCache.forEach(o => {
    if (o.ekspedisi || o.ekspedisi_raw || o.ekspedisi_mentah) {
      expSet.add(resolveLaporanEkspedisiGroup(getOrderExpForGrouping(o)));
    }
  });
  dashScansCache.forEach(s => {
    const ord = orderByResi[s.resi];
    if (ord || s.ekspedisi || s.ekspedisi_raw || s.ekspedisi_mentah) {
      expSet.add(resolveLaporanEkspedisiGroup(ord ? getOrderExpForGrouping(ord) : getOrderExpForGrouping(s)));
    }
  });
  if (expSel) {
    const prevExp = expSel.value;
    const sortedExps = Array.from(expSet).sort();
    expSel.innerHTML = '<option value="">Semua Ekspedisi</option>' + sortedExps.map(e => `<option value="${escAttr(e)}">${escAttr(e)}</option>`).join('');
    if (sortedExps.includes(prevExp)) expSel.value = prevExp;
  }

  const selectedPt = ptSel ? ptSel.value : '';
  const selectedExp = expSel ? expSel.value : '';

  const skuPriority = {};
  skuUtamaList.forEach((u, idx) => {
    const k = String(u.kode || '').trim().toUpperCase();
    if (k) skuPriority[k] = u.urutan || (idx + 1);
  });

  const hasAnyPtInOrders = dashOrdersCache.some(o => normalizePtCvCode(o.pt_cv) !== '');
  const hasAnyPtInScans = dashScansCache.some(s => {
    const ord = orderByResi[s.resi];
    return normalizePtCvCode(ord ? ord.pt_cv : s.resolved_pt_cv) !== '';
  });
  const isGlobalMode = !hasAnyPtInOrders && !hasAnyPtInScans && !selectedPt;

  const matchPtFilter = (ptVal) => {
    if (!selectedPt) return true;
    const cleanPt = normalizePtCvCode(ptVal);
    if (selectedPt === '__KOSONG__') return cleanPt === '';
    return cleanPt === selectedPt;
  };

  const targetMap = {};
  const aktualMap = {};
  const originMap = {};
  const allGroupKeys = new Set();
  const titipanTodayProducts = {};
  const titipanPastProducts = {};
  let titipanPastResiCount = 0;

  let excludedSalahCount = 0;
  const excludedSalahProducts = {};
  const excludedSalahResis = [];
  let excludedBlmInputCount = 0;
  const excludedBlmInputProducts = {};
  const excludedBlmInputResis = [];

  const makeGroupKey = (ptCode, skuCode) => {
    const ptBucket = isGlobalMode ? 'GLOBAL' : (ptCode || 'KOSONG');
    return `${ptBucket}||${skuCode}`;
  };

  const ensureOrigin = (gKey) => {
    if (!originMap[gKey]) {
      originMap[gKey] = {
        belumScan: [],
        salahScan: [],
        titipanToday: [],
        titipanPast: [],
        normalCount: 0
      };
    }
    return originMap[gKey];
  };

  dashOrdersCache.forEach(o => {
    const ptCode = normalizePtCvCode(o.pt_cv);
    if (!matchPtFilter(ptCode)) return;
    const brk = extractSkuBreakdownClient(o.sku);
    const sc = scanByResi[o.resi];
    Object.keys(brk).forEach(k => {
      const qty = brk[k];
      const gKey = makeGroupKey(ptCode, k);
      targetMap[gKey] = (targetMap[gKey] || 0) + qty;
      allGroupKeys.add(gKey);

      const ori = ensureOrigin(gKey);
      if (!sc) {
        ori.belumScan.push({ resi: o.resi, qty });
      } else if (sc.status === 'SALAH') {
        ori.salahScan.push({ resi: o.resi, qty });
      } else if (sc.status === 'BENAR') {
        ori.normalCount += 1;
      }
    });
  });

  dashScansCache.forEach(s => {
    const ord = orderByResi[s.resi];
    const ptCode = normalizePtCvCode(ord ? ord.pt_cv : s.resolved_pt_cv);
    if (!matchPtFilter(ptCode)) return;

    const brk = extractSkuBreakdownClient(s.scanned_sku);
    const labelSuffix = (!isGlobalMode && ptCode) ? ` (${ptCode})` : '';

    if (s.is_titipan_past) {
      titipanPastResiCount++;
      Object.keys(brk).forEach(k => {
        const gKey = makeGroupKey(ptCode, k);
        const lbl = `${k}${labelSuffix}`;
        titipanPastProducts[lbl] = (titipanPastProducts[lbl] || 0) + brk[k];
        if (allGroupKeys.has(gKey)) {
          ensureOrigin(gKey).titipanPast.push({ resi: s.resi, qty: brk[k] });
        }
      });
      return;
    }

    if (s.is_titipan_today) {
      Object.keys(brk).forEach(k => {
        const gKey = makeGroupKey(ptCode, k);
        const lbl = `${k}${labelSuffix}`;
        aktualMap[gKey] = (aktualMap[gKey] || 0) + brk[k];
        titipanTodayProducts[lbl] = (titipanTodayProducts[lbl] || 0) + brk[k];
        allGroupKeys.add(gKey);
        ensureOrigin(gKey).titipanToday.push({ resi: s.resi, qty: brk[k] });
      });
      return;
    }

    if (s.status === 'BENAR') {
      Object.keys(brk).forEach(k => {
        const gKey = makeGroupKey(ptCode, k);
        aktualMap[gKey] = (aktualMap[gKey] || 0) + brk[k];
        allGroupKeys.add(gKey);
      });
    } else if (s.status === 'SALAH') {
      excludedSalahCount++;
      excludedSalahResis.push({ resi: s.resi, sku: s.scanned_sku, pt: ptCode });
      Object.keys(brk).forEach(k => {
        const lbl = `${k}${labelSuffix}`;
        excludedSalahProducts[lbl] = (excludedSalahProducts[lbl] || 0) + brk[k];
      });
    } else if (s.status === 'BLM_INPUT') {
      excludedBlmInputCount++;
      excludedBlmInputResis.push({ resi: s.resi, sku: s.scanned_sku, pt: ptCode });
      Object.keys(brk).forEach(k => {
        const lbl = `${k}${labelSuffix}`;
        excludedBlmInputProducts[lbl] = (excludedBlmInputProducts[lbl] || 0) + brk[k];
      });
    }
  });

  const sortedKeys = Array.from(allGroupKeys).sort((a, b) => {
    const [ptA, skuA] = a.split('||');
    const [ptB, skuB] = b.split('||');
    const prioDiff = (skuPriority[skuA] || 999) - (skuPriority[skuB] || 999);
    if (prioDiff !== 0) return prioDiff;
    const skuCmp = skuA.localeCompare(skuB);
    if (skuCmp !== 0) return skuCmp;
    return ptA.localeCompare(ptB);
  });

  let totalTargetPcs = 0;
  let totalAktualPcs = 0;

  const produkRows = sortedKeys.map((gKey, idx) => {
    const [ptBucket, sku] = gKey.split('||');
    const ptLabel = ptBucket === 'GLOBAL' ? 'Global' : (ptBucket === 'KOSONG' ? 'Kosong' : ptBucket);
    const tgt = targetMap[gKey] || 0;
    const akt = aktualMap[gKey] || 0;
    const diff = akt - tgt;
    totalTargetPcs += tgt;
    totalAktualPcs += akt;
    return { no: idx + 1, gKey, sku, pt: ptLabel, target: tgt, aktual: akt, selisih: diff, origin: ensureOrigin(gKey) };
  });
  const totalSelisihPcs = totalAktualPcs - totalTargetPcs;

  const pBody = document.getElementById('laporanProdukTableBody');
  if (pBody) {
    pBody.innerHTML = !produkRows.length
      ? '<tr><td colspan="7" class="py-6 text-center text-slate-400 italic">Belum ada data produk pada filter ini.</td></tr>'
      : produkRows.map(r => {
          const selisihCls = r.selisih === 0
            ? 'text-emerald-600'
            : (r.selisih < 0 ? 'text-amber-600' : 'text-sky-600');
          const aktualCls = r.aktual > 0 ? 'text-emerald-700' : 'text-slate-400';
          const ptBadgeCls = r.pt === 'Global'
            ? 'bg-slate-100 text-slate-600'
            : (r.pt === 'Kosong' ? 'bg-amber-100 text-amber-800' : 'bg-indigo-100 text-indigo-800');

          const originParts = [];
          if (r.origin.belumScan.length > 0) {
            const btns = r.origin.belumScan.map(x => renderResiJumpBtn(x.resi, 'INPUT', `${x.qty}`, 'bg-amber-50 hover:bg-amber-500 text-amber-900 hover:text-white border-amber-300')).join(' ');
            originParts.push(`<div class="flex flex-wrap items-center gap-1"><span class="text-[9px] font-bold text-amber-800">Blm Scan:</span>${btns}</div>`);
          }
          if (r.origin.salahScan.length > 0) {
            const btns = r.origin.salahScan.map(x => renderResiJumpBtn(x.resi, 'SCAN', `${x.qty}`, 'bg-rose-50 hover:bg-rose-600 text-rose-800 hover:text-white border-rose-300')).join(' ');
            originParts.push(`<div class="flex flex-wrap items-center gap-1"><span class="text-[9px] font-bold text-rose-800">Salah SKU:</span>${btns}</div>`);
          }
          if (r.origin.titipanToday.length > 0) {
            const btns = r.origin.titipanToday.map(x => renderResiJumpBtn(x.resi, 'SCAN', `${x.qty}`, 'bg-sky-50 hover:bg-sky-600 text-sky-800 hover:text-white border-sky-300')).join(' ');
            originParts.push(`<div class="flex flex-wrap items-center gap-1"><span class="text-[9px] font-bold text-sky-800">Titipan Hr Ini:</span>${btns}</div>`);
          }
          if (r.origin.titipanPast.length > 0) {
            const btns = r.origin.titipanPast.map(x => renderResiJumpBtn(x.resi, 'SCAN', `${x.qty}`, 'bg-purple-50 hover:bg-purple-600 text-purple-800 hover:text-white border-purple-300')).join(' ');
            originParts.push(`<div class="flex flex-wrap items-center gap-1"><span class="text-[9px] font-bold text-purple-800">Titipan Kmrn (tak dihitung):</span>${btns}</div>`);
          }
          if (originParts.length === 0 && r.selisih === 0 && r.target > 0) {
            originParts.push(`<span class="text-[10px] font-bold text-emerald-600">&#10003; Klop (${r.origin.normalCount} resi)</span>`);
          }

          return `
            <tr class="hover:bg-slate-50 align-top">
              <td class="py-2.5 px-3 font-mono text-slate-500">${r.no}</td>
              <td class="py-2.5 px-3 font-mono font-extrabold text-slate-900">${escAttr(r.sku)}</td>
              <td class="py-2.5 px-3"><span class="px-2 py-0.5 rounded text-[10px] font-extrabold ${ptBadgeCls}">${escAttr(r.pt)}</span></td>
              <td class="py-2.5 px-3 text-right font-mono font-bold text-slate-700">${r.target}</td>
              <td class="py-2.5 px-3 text-right font-mono font-extrabold ${aktualCls}">${r.aktual}</td>
              <td class="py-2.5 px-3 text-right font-mono font-extrabold ${selisihCls}">${r.selisih > 0 ? '+' + r.selisih : r.selisih}</td>
              <td class="col-laporan-produk-detail ${showLaporanProdukDetail ? '' : 'hidden'} py-2 px-3 space-y-1 min-w-[160px]">${originParts.join('')}</td>
            </tr>`;
        }).join('');
  }

  document.getElementById('footTargetPcs').innerText = `${totalTargetPcs} pcs`;
  document.getElementById('footAktualPcs').innerText = `${totalAktualPcs} pcs`;
  const footSelEl = document.getElementById('footSelisihPcs');
  footSelEl.innerText = totalSelisihPcs > 0 ? `+${totalSelisihPcs}` : `${totalSelisihPcs}`;
  footSelEl.className = `py-3 px-3 text-right font-mono font-extrabold ${totalSelisihPcs === 0 ? 'text-emerald-700' : (totalSelisihPcs < 0 ? 'text-amber-600' : 'text-sky-700')}`;

  const prodNoteBox = document.getElementById('laporanProdukNoteBox');
  const prodNotesHtml = [
    `<div class="text-slate-800">&#8505;&#65039; <b>Aturan Hitung Aktual Keluar:</b> Hanya menghitung hasil scan yang <b>Klop / Sesuai Inputan</b> (+ Titipan Hari Ini). Scan berstatus <b class="text-rose-700">Salah SKU</b>, <b class="text-amber-800">Belum Input</b> (non-titipan), maupun <b>Duplikat</b> <u>tidak masuk</u> ke hitungan produk keluar.</div>`
  ];

  if (excludedSalahCount > 0) {
    const listSalah = Object.entries(excludedSalahProducts).map(([k, q]) => `${escAttr(k)}: ${q} pcs`).join(', ');
    const btnsSalah = excludedSalahResis.map(x => renderResiJumpBtn(x.resi, 'SCAN', x.sku, 'bg-rose-50 hover:bg-rose-600 text-rose-800 hover:text-white border-rose-300')).join(' ');
    prodNotesHtml.push(`<div class="text-rose-800 space-y-1"><div>&#10060; <b>Dikecualikan — Salah Scan SKU (${excludedSalahCount} resi belum diperbaiki):</b> <span class="font-mono font-bold">${listSalah}</span> <i>(Klik resi untuk perbaiki di Dashboard)</i></div><div class="flex flex-wrap gap-1">${btnsSalah}</div></div>`);
  }

  if (excludedBlmInputCount > 0) {
    const listBlm = Object.entries(excludedBlmInputProducts).map(([k, q]) => `${escAttr(k)}: ${q} pcs`).join(', ');
    const btnsBlm = excludedBlmInputResis.map(x => renderResiJumpBtn(x.resi, 'SCAN', x.sku, 'bg-amber-50 hover:bg-amber-500 text-amber-900 hover:text-white border-amber-300')).join(' ');
    prodNotesHtml.push(`<div class="text-amber-900 space-y-1"><div>&#9203; <b>Dikecualikan — Scan Belum Ada Inputan (${excludedBlmInputCount} resi):</b> <span class="font-mono font-bold">${listBlm}</span> <i>(Klik resi untuk cek di Dashboard)</i></div><div class="flex flex-wrap gap-1">${btnsBlm}</div></div>`);
  }

  if (Object.keys(titipanTodayProducts).length > 0) {
    const listToday = Object.entries(titipanTodayProducts).map(([k, q]) => `${escAttr(k)}: ${q} pcs`).join(', ');
    const todayResisOnly = dashScansCache.filter(s => s.is_titipan_today && matchPtFilter(normalizePtCvCode(orderByResi[s.resi]?.pt_cv || s.resolved_pt_cv)));
    const btnsToday = todayResisOnly.map(x => renderResiJumpBtn(x.resi, 'SCAN', x.scanned_sku, 'bg-sky-50 hover:bg-sky-600 text-sky-800 hover:text-white border-sky-300')).join(' ');
    prodNotesHtml.push(`<div class="space-y-1"><div>&#128230; <b>Termasuk Titipan Hari Ini (Sudah dihitung keluar):</b> <span class="font-mono font-bold">${listToday}</span></div><div class="flex flex-wrap gap-1">${btnsToday}</div></div>`);
  }

  if (titipanPastResiCount > 0) {
    const listPast = Object.entries(titipanPastProducts).map(([k, q]) => `${escAttr(k)}: ${q} pcs`).join(', ');
    const pastResisOnly = dashScansCache.filter(s => s.is_titipan_past && matchPtFilter(normalizePtCvCode(orderByResi[s.resi]?.pt_cv || s.resolved_pt_cv)));
    const btnsPast = pastResisOnly.map(x => renderResiJumpBtn(x.resi, 'SCAN', x.scanned_sku, 'bg-purple-50 hover:bg-purple-600 text-purple-800 hover:text-white border-purple-300')).join(' ');
    prodNotesHtml.push(`<div class="space-y-1"><div>&#9200; <b>Catatan Titipan Kemarin (Sudah keluar kemarin, tidak dihitung ulang):</b> ${titipanPastResiCount} resi kemarin dengan SKU <span class="font-mono font-bold">${listPast}</span></div><div class="flex flex-wrap gap-1">${btnsPast}</div></div>`);
  }

  if (prodNoteBox) {
    prodNoteBox.innerHTML = prodNotesHtml.join('');
  }

  const expTargetMap = {};
  const expValidMap = {};
  const expNotesMap = {};
  const expMembersMap = {};
  const outboundResisByExp = {};
  const titipanTodayResis = [];
  const titipanPastItems = [];
  const allExps = new Set();

  const ensureExpNote = (expName) => {
    if (!expNotesMap[expName]) {
      expNotesMap[expName] = { belumScan: [], salahScan: [], titipanToday: [], titipanPast: [], bedaExp: [] };
    }
    return expNotesMap[expName];
  };

  const trackExpMember = (groupName, rawName) => {
    if (!expMembersMap[groupName]) expMembersMap[groupName] = new Set();
    if (rawName) expMembersMap[groupName].add(rawName);
  };

  dashOrdersCache.forEach(o => {
    const rawExpName = getOrderExpForGrouping(o);
    const expName = resolveLaporanEkspedisiGroup(rawExpName);
    if (selectedExp && expName !== selectedExp) return;
    allExps.add(expName);
    trackExpMember(expName, rawExpName);
    expTargetMap[expName] = (expTargetMap[expName] || 0) + 1;

    const sc = scanByResi[o.resi];
    const en = ensureExpNote(expName);
    if (!sc) {
      en.belumScan.push(o.resi);
    } else if (sc.status === 'SALAH') {
      en.salahScan.push(o.resi);
    } else if (sc.has_exp_mismatch) {
      en.bedaExp.push(o.resi);
    }
  });

  dashScansCache.forEach(s => {
    const ord = orderByResi[s.resi];
    const rawExpName = ord ? getOrderExpForGrouping(ord) : getOrderExpForGrouping(s);
    const expName = resolveLaporanEkspedisiGroup(rawExpName);
    if (selectedExp && expName !== selectedExp) return;

    if (s.is_titipan_past) {
      titipanPastItems.push({ resi: s.resi, sku: s.scanned_sku, ekspedisi: expName, tanggal: s.titipan_date_dmy });
      allExps.add(expName);
      trackExpMember(expName, rawExpName);
      ensureExpNote(expName).titipanPast.push(s.resi);
      return;
    }

    if (s.is_titipan_today || s.status === 'BENAR') {
      allExps.add(expName);
      trackExpMember(expName, rawExpName);
      expValidMap[expName] = (expValidMap[expName] || 0) + 1;
      if (!outboundResisByExp[expName]) outboundResisByExp[expName] = [];
      outboundResisByExp[expName].push({
        resi: s.resi,
        sku: s.scanned_sku,
        is_titipan_today: Boolean(s.is_titipan_today)
      });
      if (s.is_titipan_today) {
        titipanTodayResis.push({ resi: s.resi, sku: s.scanned_sku, ekspedisi: expName });
        ensureExpNote(expName).titipanToday.push(s.resi);
      }
    }
  });

  const sortedExpsList = Array.from(allExps).sort((a, b) => a.localeCompare(b, 'id'));

  let totalTargetResi = 0;
  let totalValidResi = 0;

  const ekspedisiRows = sortedExpsList.map(exp => {
    const tgtR = expTargetMap[exp] || 0;
    const valR = expValidMap[exp] || 0;
    totalTargetResi += tgtR;
    totalValidResi += valR;
    const members = expMembersMap[exp] ? Array.from(expMembersMap[exp]).sort() : [];
    return { ekspedisi: exp, targetResi: tgtR, validResi: valR, notes: ensureExpNote(exp), members };
  });

  const eBody = document.getElementById('laporanEkspedisiTableBody');
  if (eBody) {
    eBody.innerHTML = !ekspedisiRows.length
      ? '<tr><td colspan="4" class="py-6 text-center text-slate-400 italic">Belum ada data ekspedisi.</td></tr>'
      : ekspedisiRows.map(r => {
          const validCls = r.validResi > 0 ? 'text-emerald-700' : 'text-slate-400';
          const n = r.notes;
          const noteParts = [];
          if (n.belumScan.length > 0) {
            noteParts.push(`<div class="flex flex-wrap items-center gap-1"><span class="text-[9px] font-bold text-amber-800">Blm Scan:</span>${n.belumScan.map(resi => renderResiJumpBtn(resi, 'INPUT', '', 'bg-amber-50 hover:bg-amber-500 text-amber-900 hover:text-white border-amber-300')).join(' ')}</div>`);
          }
          if (n.salahScan.length > 0) {
            noteParts.push(`<div class="flex flex-wrap items-center gap-1"><span class="text-[9px] font-bold text-rose-800">Salah SKU:</span>${n.salahScan.map(resi => renderResiJumpBtn(resi, 'SCAN', '', 'bg-rose-50 hover:bg-rose-600 text-rose-800 hover:text-white border-rose-300')).join(' ')}</div>`);
          }
          if (n.bedaExp.length > 0) {
            noteParts.push(`<div class="flex flex-wrap items-center gap-1"><span class="text-[9px] font-bold text-yellow-800">Beda Exp:</span>${n.bedaExp.map(resi => renderResiJumpBtn(resi, 'SCAN', '', 'bg-yellow-50 hover:bg-yellow-500 text-yellow-900 hover:text-white border-yellow-400')).join(' ')}</div>`);
          }
          if (n.titipanToday.length > 0) {
            noteParts.push(`<div class="flex flex-wrap items-center gap-1"><span class="text-[9px] font-bold text-sky-800">Titipan Hr Ini:</span>${n.titipanToday.map(resi => renderResiJumpBtn(resi, 'SCAN', '', 'bg-sky-50 hover:bg-sky-600 text-sky-800 hover:text-white border-sky-300')).join(' ')}</div>`);
          }
          if (n.titipanPast.length > 0) {
            noteParts.push(`<div class="flex flex-wrap items-center gap-1"><span class="text-[9px] font-bold text-purple-800">Titipan Kmrn:</span>${n.titipanPast.map(resi => renderResiJumpBtn(resi, 'SCAN', '', 'bg-purple-50 hover:bg-purple-600 text-purple-800 hover:text-white border-purple-300')).join(' ')}</div>`);
          }
          if (noteParts.length === 0 && r.targetResi > 0 && r.targetResi === r.validResi) {
            noteParts.push(`<span class="text-[10px] font-bold text-emerald-600">&#10003; Klop</span>`);
          }

          const mergedMembersBadge = r.members && r.members.length > 1
            ? `<div class="text-[9px] font-semibold text-indigo-700 mt-0.5">(${r.members.map(m => escAttr(m)).join(' + ')})</div>`
            : '';

          return `
            <tr class="hover:bg-slate-50 align-top">
              <td class="py-2.5 px-3 font-extrabold text-sky-700">${escAttr(r.ekspedisi)}${mergedMembersBadge}</td>
              <td class="py-2.5 px-3 text-right font-mono font-bold text-slate-700">${r.targetResi}</td>
              <td class="py-2.5 px-3 text-right font-mono font-extrabold ${validCls}">${r.validResi}</td>
              <td class="col-laporan-ekspedisi-detail ${showLaporanEkspedisiDetail ? '' : 'hidden'} py-2 px-3 space-y-1 min-w-[140px]">${noteParts.join('')}</td>
            </tr>`;
        }).join('');
  }

  document.getElementById('footTargetResi').innerText = totalTargetResi;
  document.getElementById('footValidResi').innerText = totalValidResi;

  const expNoteBox = document.getElementById('laporanEkspedisiNoteBox');
  const expNotesHtml = [];
  if (titipanTodayResis.length > 0) {
    const btnsTodayExp = titipanTodayResis.map(t => renderResiJumpBtn(t.resi, 'SCAN', t.ekspedisi, 'bg-sky-50 hover:bg-sky-600 text-sky-800 hover:text-white border-sky-300')).join(' ');
    expNotesHtml.push(`<div class="space-y-1"><div>&#128230; <b>Titipan Hari Ini (Ikut keluar hari ini):</b> ${titipanTodayResis.length} resi</div><div class="flex flex-wrap gap-1">${btnsTodayExp}</div></div>`);
  }
  if (titipanPastItems.length > 0) {
    const byExpPast = {};
    titipanPastItems.forEach(it => { byExpPast[it.ekspedisi] = (byExpPast[it.ekspedisi] || 0) + 1; });
    const expSummaryStr = Object.entries(byExpPast).map(([e, c]) => `${escAttr(e)}: ${c} resi`).join(', ');
    const btnsPastExp = titipanPastItems.map(it => renderResiJumpBtn(it.resi, 'SCAN', it.ekspedisi, 'bg-purple-50 hover:bg-purple-600 text-purple-800 hover:text-white border-purple-300')).join(' ');
    expNotesHtml.push(`<div class="space-y-1"><div>&#9200; <b>Catatan Titipan Kemarin (Sudah diserahkan kemarin, tidak masuk hitungan hari ini):</b> ${titipanPastItems.length} resi (${expSummaryStr})</div><div class="flex flex-wrap gap-1">${btnsPastExp}</div></div>`);
  }
  if (expNoteBox) {
    expNoteBox.innerHTML = expNotesHtml.join('');
  }
  applyLaporanDetailVisibility();

  currentLaporanSnapshot = {
    dateStr: selectedDate,
    ptCvFilter: selectedPt,
    isGlobalMode,
    expFilter: selectedExp,
    produkRows,
    totalTargetPcs,
    totalAktualPcs,
    totalSelisihPcs,
    titipanTodayProducts,
    titipanPastProducts,
    titipanPastResiCount,
    excludedSalahCount,
    excludedSalahProducts,
    excludedSalahResis,
    excludedBlmInputCount,
    excludedBlmInputProducts,
    excludedBlmInputResis,
    ekspedisiRows,
    totalTargetResi,
    totalValidResi,
    outboundResisByExp,
    titipanTodayResis,
    titipanPastItems
  };
}

function copyLaporanProdukExcel() {
  const snap = currentLaporanSnapshot;
  if (!snap.produkRows.length) {
    showFloatingToast({ type: 'partial', title: 'Data Kosong', message: 'Belum ada data produk untuk disalin ke Excel.', duration: 4 });
    return;
  }

  const ptLabel = snap.isGlobalMode
    ? 'Global (Semua PT/CV Kosong)'
    : (snap.ptCvFilter === '__KOSONG__' ? 'PT/CV Kosong' : (snap.ptCvFilter ? getPtCvDisplayName(snap.ptCvFilter) : 'Semua PT/CV (Dipisah per PT/CV)'));

  const lines = [
    `LAPORAN PRODUK KELUAR (${snap.dateStr})\t${ptLabel}`,
    ['No', 'SKU Murni', 'PT / CV', 'Target Inputan', 'Aktual Keluar', 'Selisih'].join('\t')
  ];

  snap.produkRows.forEach(r => {
    lines.push([r.no, r.sku, r.pt, r.target, r.aktual, r.selisih].join('\t'));
  });

  lines.push(['', 'TOTAL KESELURUHAN', '', snap.totalTargetPcs, snap.totalAktualPcs, snap.totalSelisihPcs].join('\t'));
  lines.push('');
  lines.push(`Keterangan Aturan Hitung\tAktual Keluar hanya menghitung scan yang Klop / sesuai inputan (+ Titipan Hari Ini). SKU Salah Scan, Belum Input, & Duplikat tidak masuk hitungan.`);

  if (snap.excludedSalahCount > 0) {
    const listSalah = Object.entries(snap.excludedSalahProducts).map(([k, q]) => `${k}: ${q} pcs`).join(', ');
    lines.push(`Dikecualikan (Salah Scan SKU)\t${snap.excludedSalahCount} resi (${listSalah})`);
  }

  if (snap.excludedBlmInputCount > 0) {
    const listBlm = Object.entries(snap.excludedBlmInputProducts).map(([k, q]) => `${k}: ${q} pcs`).join(', ');
    lines.push(`Dikecualikan (Scan Belum Input)\t${snap.excludedBlmInputCount} resi (${listBlm})`);
  }

  if (snap.titipanPastResiCount > 0) {
    const listPast = Object.entries(snap.titipanPastProducts).map(([k, q]) => `${k}: ${q} pcs`).join(', ');
    lines.push(`Catatan Titipan Kemarin (Sudah keluar sebelumnya)\t${snap.titipanPastResiCount} resi (${listPast})`);
  }

  safeCopyToClipboard(
    lines.join('\n'),
    'Copy Excel Berhasil!',
    'Tabel Laporan Produk Keluar beserta keterangan aturan hitung siap di-paste ke Excel.'
  );
}

function copyLaporanProdukWa() {
  const snap = currentLaporanSnapshot;
  if (!snap.produkRows.length && snap.titipanPastResiCount === 0) {
    showFloatingToast({ type: 'partial', title: 'Data Kosong', message: 'Belum ada data produk untuk disalin ke WA.', duration: 4 });
    return;
  }

  const ptLabel = snap.isGlobalMode
    ? 'Global (Semua PT/CV)'
    : (snap.ptCvFilter === '__KOSONG__' ? 'PT/CV Kosong' : (snap.ptCvFilter ? getPtCvDisplayName(snap.ptCvFilter) : 'Semua PT/CV (Dipisah per PT/CV)'));

  const lines = [
    `*LAPORAN PRODUK KELUAR (SKU FISIK MURNI)*`,
    `Tanggal: ${snap.dateStr}`,
    `Filter: ${ptLabel}`,
    `--------------------------------`
  ];

  snap.produkRows.forEach(r => {
    const diffStr = r.selisih === 0 ? '0 (Klop)' : (r.selisih > 0 ? `+${r.selisih}` : `${r.selisih}`);
    const ptTag = r.pt === 'Global' ? '' : ` [${r.pt}]`;
    lines.push(`${r.no}. *${r.sku}*${ptTag} : Aktual *${r.aktual} pcs* (Target: ${r.target} | Selisih: ${diffStr})`);
  });

  lines.push(`--------------------------------`);
  const totalDiffStr = snap.totalSelisihPcs > 0 ? `+${snap.totalSelisihPcs}` : `${snap.totalSelisihPcs}`;
  lines.push(`*TOTAL KELUAR HARI INI: ${snap.totalAktualPcs} pcs* (Target: ${snap.totalTargetPcs} pcs | Selisih: ${totalDiffStr})`);
  lines.push(`\n_Catatan: Aktual Keluar hanya menghitung scan yang Klop/sesuai (+ Titipan Hari Ini). SKU Salah Scan, Belum Input, & Duplikat tidak dihitung._`);

  if (snap.excludedSalahCount > 0) {
    const listSalah = Object.entries(snap.excludedSalahProducts).map(([k, q]) => `${k} (${q} pcs)`).join(', ');
    lines.push(`_Dikecualikan (Salah Scan SKU): ${snap.excludedSalahCount} resi — ${listSalah}_`);
  }

  if (snap.excludedBlmInputCount > 0) {
    const listBlm = Object.entries(snap.excludedBlmInputProducts).map(([k, q]) => `${k} (${q} pcs)`).join(', ');
    lines.push(`_Dikecualikan (Scan Belum Input): ${snap.excludedBlmInputCount} resi — ${listBlm}_`);
  }

  if (Object.keys(snap.titipanTodayProducts).length > 0) {
    const listToday = Object.entries(snap.titipanTodayProducts).map(([k, q]) => `${k} (${q} pcs)`).join(', ');
    lines.push(`_Catatan Titipan Hari Ini (Sudah masuk hitungan): ${listToday}_`);
  }

  if (snap.titipanPastResiCount > 0) {
    const listPast = Object.entries(snap.titipanPastProducts).map(([k, q]) => `${k} (${q} pcs)`).join(', ');
    lines.push(`_Catatan Titipan Kemarin (Tidak dihitung ulang): ${snap.titipanPastResiCount} resi kemarin dengan SKU ${listPast}_`);
  }

  safeCopyToClipboard(
    lines.join('\n'),
    'Copy WA Laporan Produk Berhasil!',
    'Laporan produk keluar beserta keterangan aturan hitung siap ditempel di WhatsApp.'
  );
}

// =========================================================================
// GENERATOR TEKS LAPORAN PICK UP WHATSAPP
// =========================================================================
function formatDateIndoLong(ymdStr) {
  const clean = String(ymdStr || getSafeJakartaYMD()).trim();
  const m = clean.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return clean;
  const dt = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0);
  return new Intl.DateTimeFormat('id-ID', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric'
  }).format(dt);
}

function classifyPickupCourierBucket(rawExp, sourceStr = '') {
  const exp = String(rawExp || '').trim().toUpperCase();
  const src = String(sourceStr || '').trim().toUpperCase();
  if (!exp) return 'LAINNYA';

  if (
    exp.includes('INSTAN') ||
    exp.includes('SAMEDAY') ||
    exp.includes('SAME DAY') ||
    exp.includes('GRAB') ||
    exp.includes('GOJEK') ||
    exp.includes('GOSEND') ||
    exp.includes('LALAMOVE')
  ) {
    return 'INSTAN / SAMEDAY';
  }

  if (exp.includes('CARGO') || exp.includes('KARGO')) {
    return 'LAIN-LAIN';
  }

  const isJnt = exp.includes('J&T') || exp.includes('JNT');
  const isTiktok =
    exp.includes('TIKTOK') ||
    exp.includes('TOKOPEDIA') ||
    src.includes('TIKTOK') ||
    src.includes('TOKOPEDIA');

  if (isJnt && isTiktok) {
    return 'TIKTOK JNT';
  }
  if (isJnt) {
    return 'J&T EXPRESS';
  }

  if (exp.includes('ANTERAJA') || exp.includes('ANTARAJA')) return 'ANTERAJA';
  if (
    exp.includes('ID EXPRESS') ||
    exp.includes('IDEXPRESS') ||
    exp.includes('IDX') ||
    exp === 'IDE' ||
    /\bIDE\b/.test(exp)
  ) {
    return 'ID EXPRESS';
  }
  if (exp.includes('SICEPAT')) return 'SICEPAT';
  if (exp.includes('NINJA')) return 'NINJA XPRESS';
  if (exp.includes('JNE')) return 'JNE';
  if (exp.includes('GOTO') || exp.includes('GTL')) return 'GOTO LOGISTICS';

  if (exp.includes('SPX') || exp.includes('SHOPEEXPRESS') || exp.includes('SHOPEE')) return 'SPX EXPRESS';

  return exp;
}

function buildWhatsAppPickupReportText(orders = [], scans = [], opts = {}) {
  const sourceOrders = (Array.isArray(orders) && orders.length > 0) ? orders : dashOrdersCache;
  const sourceScans = (Array.isArray(scans) && scans.length > 0) ? scans : dashScansCache;

  const modalPtVal = document.getElementById('waPickupPtFilter')?.value
    ?? document.getElementById('filterWaPickupPtCv')?.value
    ?? document.getElementById('filterLaporanPtCv')?.value
    ?? 'ALL';
  const modalModeVal = document.getElementById('waPickupModeFilter')?.value
    ?? document.getElementById('filterWaPickupMode')?.value
    ?? 'SCAN_KLOP';

  const rawPtFilter = String(opts.ptFilter !== undefined ? opts.ptFilter : modalPtVal).trim().toUpperCase();
  const isAllPt = !rawPtFilter || rawPtFilter === 'ALL' || rawPtFilter === 'SEMUA';
  const isOnlyEmptyPt = rawPtFilter === '__KOSONG__' || rawPtFilter === 'KOSONG' || rawPtFilter === '-';

  const mode = String(opts.mode || modalModeVal || 'SCAN_KLOP').trim().toUpperCase();
  const todayYmd = String(opts.todayYmd || document.getElementById('laporanDateInput')?.value || getSafeJakartaYMD()).trim();
  const tanggalIndo = formatDateIndoLong(todayYmd);

  const matchPt = (ptVal) => {
    if (isAllPt) return true;
    const cleanPt = normalizePtCvCode(ptVal);
    if (isOnlyEmptyPt) return cleanPt === '';
    return cleanPt === rawPtFilter;
  };

  const orderByResi = {};
  sourceOrders.forEach(o => {
    const r = String(o.resi || o.no_resi || '').trim().toUpperCase();
    if (r) orderByResi[r] = o;
  });

  const bucketCounts = {};
  let totalAwb = 0;
  let titipanTodayCount = 0;

  if (mode === 'ALL_ORDER' || mode === 'ORDER' || mode === 'TARGET') {
    sourceOrders.forEach(o => {
      if (!matchPt(o.pt_cv)) return;
      const rawExp = o.ekspedisi_crosscheck || getOrderExpForGrouping(o);
      const bucket = classifyPickupCourierBucket(rawExp, o.sumber || '');
      bucketCounts[bucket] = (bucketCounts[bucket] || 0) + 1;
      totalAwb++;
    });
  } else {
    sourceScans.forEach(s => {
      if (s.is_titipan_past) return;
      const st = String(s.status || s.scan_result || '').trim().toUpperCase();
      const isValidScan = st === 'BENAR' || st === 'KLOP' || Boolean(s.is_titipan_today);
      if (!isValidScan) return;

      const r = String(s.resi || s.no_resi || '').trim().toUpperCase();
      const ord = orderByResi[r];
      const pt = normalizePtCvCode(ord ? ord.pt_cv : (s.resolved_pt_cv || s.pt_cv));
      if (!matchPt(pt)) return;

      const rawExp = ord ? (ord.ekspedisi_crosscheck || getOrderExpForGrouping(ord)) : getOrderExpForGrouping(s);
      const src = ord ? (ord.sumber || '') : (s.sumber || '');
      const bucket = classifyPickupCourierBucket(rawExp, src);
      bucketCounts[bucket] = (bucketCounts[bucket] || 0) + 1;
      totalAwb++;
      if (s.is_titipan_today) titipanTodayCount++;
    });
  }

  const allBuckets = Object.keys(bucketCounts).sort((a, b) => a.localeCompare(b));

  const ptHeaderLabel = isAllPt
    ? 'SEMUA PT / CV'
    : (isOnlyEmptyPt ? 'PT / CV KOSONG' : getPtCvDisplayName(rawPtFilter));
  const modeHeaderLabel = (mode === 'ALL_ORDER' || mode === 'ORDER' || mode === 'TARGET')
    ? 'Target Inputan Order'
    : 'Hasil Scan Keluar (Klop + Titipan Hari Ini)';

  const lines = [
    `*LAPORAN PICK UP WAREHOUSE NASHIR DEPOK*`,
    `Hari/Tanggal : ${tanggalIndo}`,
    `Entitas      : ${ptHeaderLabel}`,
    `Basis Data   : ${modeHeaderLabel}`,
    `--------------------------------`
  ];

  if (!allBuckets.length) {
    lines.push(`_(Belum ada data paket keluar pada filter ini)_`);
  } else {
    allBuckets.forEach((b, idx) => {
      lines.push(`${idx + 1}. *${b}* : ${bucketCounts[b]} AWB`);
    });
  }

  lines.push(`--------------------------------`);
  lines.push(`*TOTAL AWB ${totalAwb}*`);

  if (titipanTodayCount > 0 && mode !== 'ALL_ORDER' && mode !== 'ORDER' && mode !== 'TARGET') {
    lines.push(`_(Sudah termasuk ${titipanTodayCount} AWB Titipan Hari Ini)_`);
  }

  return lines.join('\n');
}

function copyWaPickupReportAuto(opts = {}) {
  const text = buildWhatsAppPickupReportText(dashOrdersCache, dashScansCache, opts);
  safeCopyToClipboard(
    text,
    'Copy WA Pickup Berhasil!',
    'Format laporan pickup beserta angka & total AWB sudah otomatis tersalin.'
  );
  return text;
}

function copyLaporanEkspedisiWa() {
  const snap = currentLaporanSnapshot;
  if (!snap.ekspedisiRows.length && snap.titipanPastItems.length === 0) {
    showFloatingToast({ type: 'partial', title: 'Data Kosong', message: 'Belum ada data ekspedisi untuk disalin ke WA.', duration: 4 });
    return;
  }

  const expFilterLabel = snap.expFilter || 'Semua Ekspedisi';
  const lines = [
    `*LAPORAN EKSPEDISI & RESI KELUAR*`,
    `Tanggal: ${snap.dateStr}`,
    `Filter: ${expFilterLabel}`,
    `--------------------------------`
  ];

  snap.ekspedisiRows.forEach(r => {
    lines.push(`• *${r.ekspedisi}*: ${r.validResi} Resi Keluar (Target: ${r.targetResi})`);
  });

  lines.push(`--------------------------------`);
  lines.push(`*TOTAL RESI KELUAR HARI INI: ${snap.totalValidResi} Resi* (Target: ${snap.totalTargetResi})`);

  const expKeysWithResi = Object.keys(snap.outboundResisByExp).sort();
  if (expKeysWithResi.length > 0) {
    lines.push(`\n*DAFTAR RESI KELUARAN (${snap.dateStr}):*`);
    expKeysWithResi.forEach(exp => {
      const list = snap.outboundResisByExp[exp] || [];
      if (!list.length) return;
      lines.push(`\n*[${exp}] - ${list.length} Paket*`);
      list.forEach((item, i) => {
        const titipTag = item.is_titipan_today ? ' [Titipan Hari Ini]' : '';
        lines.push(`${i + 1}. ${item.resi} (${item.sku})${titipTag}`);
      });
    });
  }

  if (snap.titipanPastItems.length > 0) {
    const byExpPast = {};
    snap.titipanPastItems.forEach(it => { byExpPast[it.ekspedisi] = (byExpPast[it.ekspedisi] || 0) + 1; });
    const expSummaryStr = Object.entries(byExpPast).map(([e, c]) => `${e}: ${c} resi`).join(', ');
    lines.push(`\n_Catatan Titipan Kemarin (Sudah keluar sebelumnya, tidak masuk hitungan): ${snap.titipanPastItems.length} resi (${expSummaryStr})_`);
    snap.titipanPastItems.forEach((it) => {
      lines.push(`  - ${it.resi} | ${it.sku} | ${it.ekspedisi} (Tgl ${it.tanggal})`);
    });
  }

  safeCopyToClipboard(
    lines.join('\n'),
    'Copy WA Laporan Ekspedisi Berhasil!',
    'Rekap ekspedisi, daftar resi keluaran, dan catatan titipan siap ditempel di WA.'
  );
}

function printLaporanEkspedisiPdfA5() {
  const snap = currentLaporanSnapshot;
  const win = window.open('', '_blank', 'width=680,height=820');
  if (!win) {
    showFloatingToast({ type: 'error', title: 'Pop-up Diblokir', message: 'Izinkan pop-up browser untuk mencetak PDF A5.', duration: 5 });
    return;
  }

  const rowsHtml = snap.ekspedisiRows.map((r, i) => `
    <tr>
      <td style="border:1px solid #cbd5e1;padding:6px;text-align:center;">${i + 1}</td>
      <td style="border:1px solid #cbd5e1;padding:6px;font-weight:bold;">${escAttr(r.ekspedisi)}</td>
      <td style="border:1px solid #cbd5e1;padding:6px;text-align:right;">${r.targetResi}</td>
      <td style="border:1px solid #cbd5e1;padding:6px;text-align:right;font-weight:bold;">${r.validResi}</td>
    </tr>`).join('');

  const pastNoteHtml = snap.titipanPastItems.length > 0
    ? `<div style="margin-top:10px;padding:8px;border:1px solid #f59e0b;background:#fffbeb;font-size:11px;">
         <b>Catatan Titipan Kemarin (Tidak masuk hitungan hari ini):</b> ${snap.titipanPastItems.length} resi (${snap.titipanPastItems.map(i => `${escAttr(i.resi)} [${escAttr(i.sku)}]`).join(', ')})
       </div>`
    : '';

  win.document.write(`
    <!DOCTYPE html>
    <html>
    <head>
      <title>Laporan Ekspedisi A5 - ${escAttr(snap.dateStr)}</title>
      <style>
        @page { size: A5 portrait; margin: 10mm; }
        body { font-family: Arial, sans-serif; color: #0f172a; font-size: 12px; }
        h2 { margin: 0 0 4px 0; font-size: 15px; }
        p { margin: 0 0 10px 0; color: #475569; font-size: 11px; }
        table { width: 100%; border-collapse: collapse; margin-top: 8px; }
        th { background: #f1f5f9; border: 1px solid #cbd5e1; padding: 6px; text-align: left; }
      </style>
    </head>
    <body>
      <h2>SERAH TERIMA &amp; LAPORAN EKSPEDISI</h2>
      <p>Tanggal: <b>${escAttr(snap.dateStr)}</b> | Filter: <b>${escAttr(snap.expFilter || 'Semua Ekspedisi')}</b></p>
      <table>
        <thead>
          <tr>
            <th style="width:30px;text-align:center;">No</th>
            <th>Induk Ekspedisi</th>
            <th style="text-align:right;">Target Resi</th>
            <th style="text-align:right;">Ter-scan Valid</th>
          </tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
        <tfoot>
          <tr style="background:#f8fafc;font-weight:bold;">
            <td colspan="2" style="border:1px solid #cbd5e1;padding:6px;">TOTAL RESI KELUAR</td>
            <td style="border:1px solid #cbd5e1;padding:6px;text-align:right;">${snap.totalTargetResi}</td>
            <td style="border:1px solid #cbd5e1;padding:6px;text-align:right;">${snap.totalValidResi}</td>
          </tr>
        </tfoot>
      </table>
      ${pastNoteHtml}
      <div style="margin-top:24px;display:flex;justify-content:space-between;font-size:11px;">
        <div>Admin Gudang,<br/><br/><br/>(___________________)</div>
        <div>Kurir / Ekspedisi,<br/><br/><br/>(___________________)</div>
      </div>
      <script>window.onload = function() { window.print(); };<\/script>
    </body>
    </html>
  `);
  win.document.close();
}

function copyWaBelumScanOrInput() {
  const { filteredOrders, filteredScans } = getFilteredDashboardData();
  const belumScanOrders = filteredOrders.filter(o => o.scan_result === 'BELUM_SCAN');
  const belumInputScans = filteredScans.filter(s => s.status === 'BLM_INPUT');

  if (!belumScanOrders.length && !belumInputScans.length) {
    showFloatingToast({
      type: 'partial',
      title: 'Semua Sudah Klop!',
      message: 'Tidak ada resi Belum Scan maupun Belum Input pada filter saat ini.',
      duration: 4
    });
    return;
  }

  const todayStr = getSafeJakartaYMD();
  const fPt = document.getElementById('filterDashPtCv')?.value || '';
  const fExp = document.getElementById('filterDashEkspedisi')?.value || '';
  const ptLabel = fPt ? getPtCvDisplayName(fPt) : 'Semua CV/PT';
  const expLabel = fExp ? ` | Ekspedisi: ${fExp}` : '';

  const lines = [];
  if (belumScanOrders.length > 0) {
    lines.push(`*DAFTAR RESI BELUM TER-SCAN (${todayStr})*`);
    lines.push(`Filter: ${ptLabel}${expLabel} | Total: ${belumScanOrders.length} Paket`);
    belumScanOrders.forEach((o, idx) => {
      const ptTag = (o.pt_cv && o.pt_cv !== '-') ? ` (${getPtCvDisplayName(o.pt_cv)})` : ' (PT/CV Kosong)';
      lines.push(`${idx + 1}. ${o.resi} | ${o.sku} | ${o.ekspedisi} [Input: ${o.resolved_tgl_input}]${ptTag}`);
    });
  }

  if (belumInputScans.length > 0) {
    if (lines.length > 0) lines.push('');
    lines.push(`*DAFTAR RESI SCAN BELUM ADA INPUTAN (${todayStr})*`);
    lines.push(`Filter: ${ptLabel}${expLabel} | Total: ${belumInputScans.length} Paket`);
    belumInputScans.forEach((s, idx) => {
      const titipanTag = s.is_titipan ? ` [Titipan ${s.titipan_date_dmy}]` : '';
      lines.push(`${idx + 1}. ${s.resi} | ${s.scanned_sku} | ${s.ekspedisi}${titipanTag}`);
    });
  }

  safeCopyToClipboard(
    lines.join('\n'),
    'Teks WA Berhasil Disalin!',
    `${belumScanOrders.length} Belum Scan & ${belumInputScans.length} Belum Input siap ditempel di WhatsApp.`
  );
}

function openTitipanBesokModal() {
  const candidates = dashScansCache.filter(s => s.status === 'BLM_INPUT');
  const listEl = document.getElementById('titipanCandidatesList');
  if (!candidates.length) {
    showFloatingToast({
      type: 'partial',
      title: 'Tidak Ada Scan Belum Input',
      message: 'Semua hasil scan saat ini sudah memiliki data inputan order.',
      duration: 4
    });
    return;
  }

  listEl.innerHTML = candidates.map(s => {
    const alreadyMarked = s.is_titipan;
    return `
      <label class="flex items-start gap-2.5 p-3 rounded-xl border cursor-pointer ${alreadyMarked ? 'bg-amber-50 border-amber-300' : 'bg-slate-50 border-slate-200 hover:bg-amber-50/50'}">
        <input type="checkbox" class="chk-titipan-resi mt-1 w-4 h-4 accent-amber-500" value="${escAttr(s.resi)}" ${alreadyMarked ? 'checked' : ''} />
        <div class="flex-1 min-w-0">
          <div class="flex items-center justify-between gap-2">
            <span class="font-mono font-extrabold text-xs text-slate-900">${escAttr(s.resi)}</span>
            <span class="text-[10px] font-bold px-2 py-0.5 rounded ${alreadyMarked ? 'bg-amber-500 text-slate-950' : 'bg-slate-200 text-slate-700'}">
              ${alreadyMarked ? 'Sudah Titipan (' + escAttr(s.titipan_date_dmy) + ')' : escAttr(s.ekspedisi)}
            </span>
          </div>
          <div class="text-[11px] font-mono font-bold text-blue-800 mt-0.5">SKU Scan: ${escAttr(s.scanned_sku)}</div>
          <div class="text-[10px] text-slate-500">Waktu Scan: ${escAttr(s.waktu)} &bull; PIC: ${escAttr(s.pic)}</div>
        </div>
      </label>`;
  }).join('');

  document.getElementById('titipanBesokModal').classList.remove('hidden');
}

function toggleSelectAllTitipan() {
  const boxes = document.querySelectorAll('.chk-titipan-resi');
  const allChecked = Array.from(boxes).every(b => b.checked);
  boxes.forEach(b => { b.checked = !allChecked; });
}

function closeTitipanBesokModal() {
  document.getElementById('titipanBesokModal').classList.add('hidden');
}

async function submitTitipanBesok() {
  const selectedResis = Array.from(document.querySelectorAll('.chk-titipan-resi:checked')).map(cb => cb.value);
  if (!selectedResis.length) {
    showFloatingToast({ type: 'error', title: 'Belum Ada Pilihan', message: 'Centang minimal 1 resi titipan.', duration: 4 });
    return;
  }

  const btn = document.getElementById('btnSaveTitipanBesok');
  btn.disabled = true; btn.innerText = 'Menyimpan...';
  try {
    const res = await callGasApi({ action: 'mark_titipan_besok', resi_list: selectedResis });
    if (res.status === 'ok') {
      closeTitipanBesokModal();
      notifyScannerRealtimeUpdate('TITIPAN');
      showFloatingToast({
        type: 'upload_success',
        title: 'Titipan Besok Disimpan',
        message: res.message,
        duration: 5
      });
      await loadDashboard();
    } else {
      showFloatingToast({ type: 'error', title: 'Gagal Simpan Titipan', message: res.message, duration: 5 });
    }
  } catch (err) {
    showFloatingToast({ type: 'error', title: 'Error Jaringan', message: err.message, duration: 5 });
  } finally {
    btn.disabled = false; btn.innerText = 'Tandai Sebagai Titipan Besok';
  }
}

function extractSkuBreakdownClient(skuStr) {
  const clean = String(skuStr || '').trim().toUpperCase().replace(/\s+/g, '');
  const map = {};
  if (!clean || clean === '-') return map;

  const fallbackMasterSku = [
    'BBLS', 'GKB', 'GKC', 'GKK', 'GKL', 'GKM', 'GKP',
    'HL10', 'HL100', 'HL50', 'HLJM', 'HLKP', 'HLLV', 'HLOG',
    'JLP', 'JLPG', 'JLPP', 'JLPPJ', 'JLPS',
    'NSF', 'NSK', 'NSO', 'NSS', 'NUAEO', 'SGO', 'SKL',
    'XYZ', 'XYZF', 'XYZN', 'XYZO', 'XYZT', 'YGK'
  ];

  const sourceList = (typeof skuUtamaList !== 'undefined' && Array.isArray(skuUtamaList) && skuUtamaList.length > 0)
    ? skuUtamaList
    : fallbackMasterSku;

  const dict = Array.from(
    new Set(
      sourceList
        .map(item => String(typeof item === 'object' ? (item.kode || '') : item).trim().toUpperCase().replace(/\s+/g, ''))
        .filter(Boolean)
    )
  ).sort((a, b) => b.length - a.length);

  if (dict.length > 0) {
    let pos = 0;
    let matchedAll = true;

    while (pos < clean.length) {
      let matchedCode = '';
      for (let i = 0; i < dict.length; i++) {
        const code = dict[i];
        if (clean.startsWith(code, pos)) {
          matchedCode = code;
          break;
        }
      }

      if (!matchedCode) {
        matchedAll = false;
        break;
      }

      pos += matchedCode.length;

      let qtyStr = '';
      while (pos < clean.length && clean[pos] >= '0' && clean[pos] <= '9') {
        qtyStr += clean[pos];
        pos++;
      }

      const qty = qtyStr ? parseInt(qtyStr, 10) : 1;
      map[matchedCode] = (map[matchedCode] || 0) + (qty > 0 ? qty : 1);
    }

    if (matchedAll && Object.keys(map).length > 0) {
      return map;
    }
  }

  if (typeof parseSkuItemsBreakdown === 'function') {
    return parseSkuItemsBreakdown(skuStr, sourceList);
  }

  const tokens = clean.match(/([A-Z]+)(\d+)/g);
  if (tokens && tokens.join('') === clean) {
    tokens.forEach(tok => {
      const m = tok.match(/^([A-Z]+)(\d+)$/);
      if (m) {
        map[m[1]] = (map[m[1]] || 0) + (parseInt(m[2], 10) || 1);
      }
    });
  } else {
    map[clean] = 1;
  }
  return map;
}

// =========================================================================
// CROSSCHECK PIVOT (OPTIMIZED O(N) + MERGE TABEL EKSPEDISI)
// =========================================================================
function renderCrosscheckPivot() {
  const container = document.getElementById('crosscheckCardsContainer');
  const filterExpEl = document.getElementById('filterCrosscheckExp');
  const onlyDiff = document.getElementById('chkOnlyDiffCrosscheck')?.checked || false;
  const badgeEl = document.getElementById('badgeCrosscheckDiff');
  if (!container) return;

  syncCrosscheckMergeDraftState();
  const checkedDraftSet = new Set(crosscheckDraftCheckedExps);

  const skuPriority = {};
  skuUtamaList.forEach((u, idx) => {
    const k = String(u.kode || '').trim().toUpperCase();
    if (k) skuPriority[k] = u.urutan || (idx + 1);
  });

  const rawExpSet = new Set();
  const orderByResi = {};
  const skuBreakCache = {};
  const getBrkCached = (skuStr) => {
    const key = String(skuStr || '').trim().toUpperCase();
    if (!skuBreakCache[key]) skuBreakCache[key] = extractSkuBreakdownClient(key);
    return skuBreakCache[key];
  };

  dashOrdersCache.forEach(o => {
    orderByResi[o.resi] = o;
    rawExpSet.add(getEffectiveCrosscheckExp(o));
  });
  dashScansCache.forEach(s => {
    const ord = orderByResi[s.resi];
    const expName = ord ? getEffectiveCrosscheckExp(ord) : String(s.ekspedisi || 'LAINNYA').trim().toUpperCase();
    rawExpSet.add(expName || 'LAINNYA');
  });
  const sortedRawExps = Array.from(rawExpSet).sort();

  const sourceToRuleMap = {};
  crosscheckMergeRules.forEach(rule => {
    (rule.sources || []).forEach(src => {
      sourceToRuleMap[String(src || '').trim().toUpperCase()] = rule;
    });
  });

  const expGroups = {};
  const ensureExpGroup = (groupKey, rawExpFilter, mergeRule = null) => {
    const key = String(groupKey || 'LAINNYA').trim().toUpperCase() || 'LAINNYA';
    if (!expGroups[key]) {
      expGroups[key] = {
        ekspedisi: key,
        isMerged: Boolean(mergeRule),
        mergeRuleId: mergeRule ? mergeRule.id : '',
        mergedSources: mergeRule ? [...mergeRule.sources] : [key],
        filterExps: new Set(),
        inputOrders: [],
        scanLogs: [],
        scanByResi: {},
        inputSkuTotals: {},
        scanSkuTotals: {},
        allProducts: new Set(),
        prodIssuesMap: {}
      };
    }
    if (rawExpFilter) {
      expGroups[key].filterExps.add(String(rawExpFilter).trim().toUpperCase());
    }
    return expGroups[key];
  };

  dashOrdersCache.forEach(o => {
    const rawCrossExp = getEffectiveCrosscheckExp(o);
    const activeRule = sourceToRuleMap[rawCrossExp] || null;
    const targetGroupKey = activeRule ? activeRule.targetName : rawCrossExp;
    const grp = ensureExpGroup(targetGroupKey, o.ekspedisi, activeRule);

    grp.inputOrders.push(o);
    const brk = getBrkCached(o.sku);
    Object.keys(brk).forEach(prod => {
      grp.inputSkuTotals[prod] = (grp.inputSkuTotals[prod] || 0) + brk[prod];
      grp.allProducts.add(prod);
    });
  });

  dashScansCache.forEach(s => {
    const ord = orderByResi[s.resi];
    const rawCrossExp = ord
      ? getEffectiveCrosscheckExp(ord)
      : String(s.ekspedisi || 'LAINNYA').trim().toUpperCase();
    const filterExpVal = ord ? ord.ekspedisi : (s.ekspedisi || 'LAINNYA');
    const activeRule = sourceToRuleMap[rawCrossExp] || null;
    const targetGroupKey = activeRule ? activeRule.targetName : rawCrossExp;
    const grp = ensureExpGroup(targetGroupKey, filterExpVal, activeRule);

    grp.scanLogs.push(s);
    if (!grp.scanByResi[s.resi]) grp.scanByResi[s.resi] = s;
    const brk = getBrkCached(s.scanned_sku);
    Object.keys(brk).forEach(prod => {
      grp.scanSkuTotals[prod] = (grp.scanSkuTotals[prod] || 0) + brk[prod];
      grp.allProducts.add(prod);
    });
  });

  const allExpKeys = Object.keys(expGroups).sort();
  if (filterExpEl) {
    const prev = filterExpEl.value;
    filterExpEl.innerHTML = '<option value="">Semua Ekspedisi</option>' + allExpKeys.map(e => `<option value="${escAttr(e)}">${escAttr(e)}</option>`).join('');
    if (allExpKeys.includes(prev)) filterExpEl.value = prev;
  }

  const selectedExp = filterExpEl ? filterExpEl.value : '';
  crosscheckAuditStore = {};
  let totalMismatchCount = 0;

  allExpKeys.forEach(expKey => {
    const g = expGroups[expKey];
    const awbDiff = g.inputOrders.length !== g.scanLogs.length;
    let hasProdDiff = false;
    g.allProducts.forEach(p => {
      if ((g.inputSkuTotals[p] || 0) !== (g.scanSkuTotals[p] || 0)) hasProdDiff = true;
    });
    if (awbDiff || hasProdDiff) totalMismatchCount++;
  });

  if (badgeEl) {
    if (totalMismatchCount > 0) {
      badgeEl.innerText = totalMismatchCount;
      badgeEl.classList.remove('hidden');
    } else {
      badgeEl.classList.add('hidden');
    }
  }

  let mergeToolbarHtml = '';
  if (sortedRawExps.length >= 2 || crosscheckMergeRules.length > 0) {
    const activeRulesBadges = crosscheckMergeRules.map(rule => `
      <span class="inline-flex items-center gap-1.5 bg-indigo-100 text-indigo-900 border border-indigo-300 text-[11px] font-bold px-2.5 py-1 rounded-xl">
        <span>&#128279; <b>${escAttr(rule.targetName)}</b> = ${rule.sources.map(s => escAttr(s)).join(' + ')}</span>
        <button type="button" onclick="unmergeCrosscheckRule('${escAttr(rule.id)}')" title="Pisahkan kembali" class="bg-white hover:bg-rose-600 text-rose-700 hover:text-white font-extrabold px-1.5 py-0.2 rounded text-[10px] transition">Pisahkan</button>
      </span>
    `).join('');

    const expCheckboxesHtml = sortedRawExps.map(exp => {
      const isChecked = checkedDraftSet.has(exp) ? 'checked' : '';
      return `
        <label class="inline-flex items-center gap-1.5 bg-white border border-slate-300 hover:border-indigo-400 px-2.5 py-1.5 rounded-xl text-xs font-bold text-slate-800 cursor-pointer select-none">
          <input type="checkbox" onchange="syncCrosscheckMergeDraftState()" class="chk-merge-exp w-3.5 h-3.5 accent-indigo-600" value="${escAttr(exp)}" ${isChecked} />
          <span>${escAttr(exp)}</span>
        </label>
      `;
    }).join('');

    const panelBodyClass = isCrosscheckMergePanelOpen ? 'pt-2.5 border-t border-slate-100 space-y-2.5' : 'hidden pt-2.5 border-t border-slate-100 space-y-2.5';
    const toggleBtnLabel = isCrosscheckMergePanelOpen ? 'Tutup Panel Gabung' : '+ Gabungkan Ekspedisi';

    mergeToolbarHtml = `
      <div class="bg-white rounded-2xl p-3 sm:p-3.5 shadow-sm border border-indigo-200 space-y-2.5">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="flex flex-wrap items-center gap-1.5">
            <span class="text-xs font-extrabold text-slate-800">&#128279; Gabung Tabel Ekspedisi</span>
            ${activeRulesBadges || '<span class="text-[11px] text-slate-400">Satukan tabel berbeda (misal J&amp;T + J&amp;T TIKTOK) agar SKU &amp; AWB otomatis terjumlah.</span>'}
          </div>
          <div class="flex items-center gap-1.5">
            ${crosscheckMergeRules.length > 0 ? `<button type="button" onclick="resetAllCrosscheckMerges()" class="text-[11px] text-rose-600 hover:underline font-bold px-2 py-1">Reset Semua</button>` : ''}
            <button type="button" id="btnToggleMergePanel" onclick="toggleCrosscheckMergePanel()" class="bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-extrabold px-3 py-1.5 rounded-xl shadow-xs transition">
              ${toggleBtnLabel}
            </button>
          </div>
        </div>

        <div id="crosscheckMergePanelBody" class="${panelBodyClass}">
          <div>
            <div class="text-[11px] font-bold text-slate-600 mb-1.5">1. Centang 2 atau lebih ekspedisi yang ingin dijadikan satu:</div>
            <div class="flex flex-wrap gap-1.5">${expCheckboxesHtml}</div>
          </div>
          <div class="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
            <div class="flex-1">
              <input type="text" id="mergeTargetNameInput" oninput="syncCrosscheckMergeDraftState()" value="${escAttr(crosscheckDraftTargetName)}" onkeydown="if(event.key==='Enter'){ event.preventDefault(); applyCrosscheckMergeFromForm(); }" placeholder="2. Ketik nama tabel gabungan (contoh: JNT SEMUA)" class="w-full border-2 border-indigo-300 focus:border-indigo-600 rounded-xl px-3 py-2 text-xs font-extrabold uppercase focus:outline-none" />
            </div>
            <button type="button" onclick="applyCrosscheckMergeFromForm()" class="bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-xs px-4 py-2 rounded-xl shadow-sm transition shrink-0">
              &#10003; Gabungkan Sekarang
            </button>
          </div>
        </div>
      </div>
    `;
  }

  const visibleExps = allExpKeys.filter(e => !selectedExp || e === selectedExp);
  if (!visibleExps.length) {
    container.innerHTML = mergeToolbarHtml + '<div class="bg-white rounded-2xl p-8 text-center text-xs text-slate-400 italic">Belum ada data order maupun scan untuk ditampilkan.</div>';
    return;
  }

  const cardsHtml = visibleExps.map(expKey => {
    const g = expGroups[expKey];
    const inputAwbCount = g.inputOrders.length;
    const scanAwbCount = g.scanLogs.length;
    const isAwbMatch = inputAwbCount === scanAwbCount;
    const awbDiff = scanAwbCount - inputAwbCount;
    const singleFilterExp = g.filterExps.size === 1 ? Array.from(g.filterExps)[0] : '';

    const inputResiSet = new Set(g.inputOrders.map(o => o.resi));
    const missingScanOrders = g.inputOrders.filter(o => !g.scanByResi[o.resi]);
    const extraUninputScans = g.scanLogs.filter(s => !inputResiSet.has(s.resi));

    const addProdIssue = (prod, issueObj) => {
      if (!g.prodIssuesMap[prod]) g.prodIssuesMap[prod] = [];
      g.prodIssuesMap[prod].push(issueObj);
    };

    g.inputOrders.forEach(o => {
      const inBrk = getBrkCached(o.sku);
      const scRec = g.scanByResi[o.resi];
      if (!scRec) {
        Object.keys(inBrk).forEach(prod => {
          addProdIssue(prod, {
            resi: o.resi,
            side: 'INPUT',
            reason: `Inputan (${o.ekspedisi}) punya ${prod}${inBrk[prod]}, tapi resi ini BELUM DI-SCAN`,
            skuInfo: `Input: ${o.sku}`
          });
        });
      } else {
        const scBrk = getBrkCached(scRec.scanned_sku);
        const affectedProds = new Set([...Object.keys(inBrk), ...Object.keys(scBrk)]);
        affectedProds.forEach(prod => {
          if ((inBrk[prod] || 0) !== (scBrk[prod] || 0)) {
            addProdIssue(prod, {
              resi: o.resi,
              side: scRec.status === 'SALAH' ? 'SCAN' : 'INPUT',
              reason: `Selisih ${prod} (${o.ekspedisi}): Inputan (${o.sku}) vs Hasil Scan (${scRec.scanned_sku})`,
              skuInfo: `Input: ${o.sku} | Scan: ${scRec.scanned_sku}`
            });
          }
        });
      }
    });

    extraUninputScans.forEach(s => {
      const scBrk = getBrkCached(s.scanned_sku);
      Object.keys(scBrk).forEach(prod => {
        addProdIssue(prod, {
          resi: s.resi,
          side: 'SCAN',
          reason: `Hasil scan (${s.ekspedisi}) punya ${prod}${scBrk[prod]}, tapi resi belum masuk Inputan Admin`,
          skuInfo: `Scan: ${s.scanned_sku}`
        });
      });
    });

    const awbAuditKey = `${expKey}__AWB`;
    crosscheckAuditStore[awbAuditKey] = {
      ekspedisi: singleFilterExp,
      title: `Selisih Total AWB Ekspedisi ${expKey}`,
      subtitle: `Inputan: ${inputAwbCount} Resi vs Hasil Scan: ${scanAwbCount} Resi`,
      issues: [
        ...missingScanOrders.map(o => ({
          resi: o.resi,
          side: 'INPUT',
          reason: `Ada di Inputan (${o.sku} • ${o.ekspedisi}, Input: ${o.resolved_tgl_input}), tapi BELUM DI-SCAN oleh gudang`,
          skuInfo: `Input: ${o.sku}`
        })),
        ...extraUninputScans.map(s => ({
          resi: s.resi,
          side: 'SCAN',
          reason: `Sudah di-scan (${s.scanned_sku} • ${s.ekspedisi}), tapi BELUM DIINPUT oleh Admin${s.is_titipan ? ' [Titipan ' + s.titipan_date_dmy + ']' : ''}`,
          skuInfo: `Scan: ${s.scanned_sku}`
        }))
      ]
    };

    const prodList = Array.from(g.allProducts).sort((a, b) => (skuPriority[a] || 999) - (skuPriority[b] || 999) || a.localeCompare(b));
    let hasAnyProductDiff = false;

    const rowsHtml = prodList.map(prod => {
      const qtyIn = g.inputSkuTotals[prod] || 0;
      const qtySc = g.scanSkuTotals[prod] || 0;
      const isMatch = qtyIn === qtySc;
      const diffVal = qtySc - qtyIn;
      if (!isMatch) hasAnyProductDiff = true;

      const prodAuditKey = `${expKey}__PROD__${prod}`;
      crosscheckAuditStore[prodAuditKey] = {
        ekspedisi: singleFilterExp,
        title: `Selisih Produk ${prod} (${expKey})`,
        subtitle: `Total Inputan: ${qtyIn} Pcs vs Total Hasil Scan: ${qtySc} Pcs (${diffVal > 0 ? '+' + diffVal : diffVal})`,
        issues: g.prodIssuesMap[prod] || []
      };

      const rowBg = isMatch ? 'hover:bg-slate-50' : 'bg-rose-50/70';

      const leftStatusCell = isMatch
        ? `<span class="text-emerald-600 font-black text-sm">&#10003;</span>`
        : (qtyIn > qtySc
            ? `<button type="button" onclick="handleCrosscheckJump('${escAttr(prodAuditKey)}')" class="bg-amber-500 hover:bg-amber-600 text-white font-extrabold text-[10px] px-2 py-0.5 rounded-lg shadow-sm cursor-pointer">Lebih ${qtyIn - qtySc} &rarr;</button>`
            : `<span class="text-slate-300 text-[10px]">-</span>`);

      const rightStatusCell = isMatch
        ? `<span class="text-emerald-600 font-black text-sm">&#10003;</span>`
        : (qtySc > qtyIn
            ? `<button type="button" onclick="handleCrosscheckJump('${escAttr(prodAuditKey)}')" class="bg-rose-600 hover:bg-rose-700 text-white font-extrabold text-[10px] px-2 py-0.5 rounded-lg shadow-sm cursor-pointer">Lebih ${qtySc - qtyIn} &rarr;</button>`
            : `<button type="button" onclick="handleCrosscheckJump('${escAttr(prodAuditKey)}')" class="bg-rose-600 hover:bg-rose-700 text-white font-extrabold text-[10px] px-2 py-0.5 rounded-lg shadow-sm cursor-pointer">Kurang ${qtyIn - qtySc} &rarr;</button>`);

      return `
        <tr class="${rowBg} border-b border-slate-200/80">
          <td class="py-2 px-3 font-mono font-extrabold text-slate-800 border-r border-slate-200">${escAttr(prod)}</td>
          <td class="py-2 px-3 text-center font-mono font-bold text-slate-800 border-r border-slate-200">${qtyIn}</td>
          <td class="py-2 px-2 text-center border-r-2 border-slate-300">${leftStatusCell}</td>
          <td class="py-2 px-3 font-mono font-extrabold text-slate-800 border-r border-slate-200">${escAttr(prod)}</td>
          <td class="py-2 px-3 text-center font-mono font-bold ${isMatch ? 'text-slate-800' : 'text-rose-700'} border-r border-slate-200">${qtySc}</td>
          <td class="py-2 px-2 text-center">${rightStatusCell}</td>
        </tr>`;
    }).join('');

    if (onlyDiff && isAwbMatch && !hasAnyProductDiff) return '';

    const isAllClean = isAwbMatch && !hasAnyProductDiff;

    const leftAwbCell = isAwbMatch
      ? `<div class="flex items-center justify-center gap-1.5">
           <span class="font-mono font-black text-base text-slate-900">${inputAwbCount}</span>
           <span class="text-emerald-600 font-black text-base">&#10003;</span>
         </div>`
      : `<button type="button" onclick="handleCrosscheckJump('${escAttr(awbAuditKey)}')" class="inline-flex items-center gap-1 bg-amber-400 hover:bg-amber-500 text-slate-950 font-mono font-black text-sm px-2.5 py-0.5 rounded-lg shadow-sm cursor-pointer">
           <span>${inputAwbCount}</span>
           <span class="text-[10px] underline">Cek</span>
         </button>`;

    const rightAwbCell = isAwbMatch
      ? `<div class="flex items-center justify-center gap-1.5">
           <span class="font-mono font-black text-base text-slate-900">${scanAwbCount}</span>
           <span class="text-emerald-600 font-black text-base">&#10003;</span>
         </div>`
      : `<button type="button" onclick="handleCrosscheckJump('${escAttr(awbAuditKey)}')" class="inline-flex items-center gap-1 bg-rose-600 hover:bg-rose-700 text-white font-mono font-black text-sm px-2.5 py-0.5 rounded-lg shadow-sm cursor-pointer">
           <span>${scanAwbCount}</span>
           <span class="text-[10px]">(${awbDiff > 0 ? '+' + awbDiff : awbDiff})</span>
         </button>`;

    const mergedHeaderInfo = g.isMerged
      ? `<span class="bg-indigo-600 text-white text-[10px] font-bold px-2 py-0.5 rounded-lg">Gabungan: ${g.mergedSources.map(s => escAttr(s)).join(' + ')}</span>
         <button type="button" onclick="unmergeCrosscheckRule('${escAttr(g.mergeRuleId)}')" class="bg-white hover:bg-rose-100 text-rose-700 border border-rose-300 text-[10px] font-extrabold px-2 py-0.5 rounded-lg transition">Pisahkan</button>`
      : '';

    return `
      <div class="bg-white rounded-2xl shadow-sm border ${isAllClean ? 'border-emerald-300' : 'border-rose-300'} overflow-hidden">
        <div class="px-4 py-2.5 ${isAllClean ? 'bg-emerald-50 border-b border-emerald-200' : 'bg-rose-50 border-b border-rose-200'} flex flex-wrap justify-between items-center gap-2">
          <div class="flex flex-wrap items-center gap-2">
            <span class="bg-slate-900 text-white font-black text-xs px-3 py-1 rounded-lg tracking-wide">EKSPEDISI: ${escAttr(expKey)}</span>
            ${mergedHeaderInfo}
            ${isAllClean
              ? '<span class="bg-emerald-600 text-white text-[11px] font-bold px-2.5 py-0.5 rounded-full">&#10003; KLOP 100%</span>'
              : '<span class="bg-rose-600 text-white text-[11px] font-bold px-2.5 py-0.5 rounded-full">&#9888; ADA SELISIH — KLIK ANGKA UNTUK LACAK RESI</span>'}
          </div>
          <span class="text-[11px] text-slate-500 font-semibold">${prodList.length} Jenis Produk</span>
        </div>

        <div class="overflow-x-auto">
          <table class="w-full text-xs border-collapse">
            <thead>
              <tr class="bg-slate-100 text-slate-800 border-b border-slate-300">
                <th colspan="3" class="py-2 px-3 text-center font-black uppercase tracking-wider border-r-2 border-slate-300 bg-sky-50 text-sky-950">INPUTAN</th>
                <th colspan="3" class="py-2 px-3 text-center font-black uppercase tracking-wider bg-indigo-50 text-indigo-950">HASIL SCAN</th>
              </tr>
              <tr class="border-b-2 border-slate-300 text-[11px]">
                <th class="py-2 px-3 bg-emerald-400 text-slate-950 font-black text-center border-r border-slate-300 w-24">PRODUCT</th>
                <th class="py-2 px-3 bg-emerald-400 text-slate-950 font-black text-center border-r border-slate-300 w-20">JML</th>
                <th class="py-2 px-2 bg-white text-center border-r-2 border-slate-300 w-32">${leftAwbCell}</th>
                <th class="py-2 px-3 bg-emerald-400 text-slate-950 font-black text-center border-r border-slate-300 w-24">PRODUCT</th>
                <th class="py-2 px-3 bg-emerald-400 text-slate-950 font-black text-center border-r border-slate-300 w-20">JML</th>
                <th class="py-2 px-2 bg-white text-center w-32">${rightAwbCell}</th>
              </tr>
            </thead>
            <tbody>
              ${rowsHtml || '<tr><td colspan="6" class="p-4 text-center text-slate-400 italic">Tidak ada rincian produk.</td></tr>'}
            </tbody>
          </table>
        </div>
      </div>`;
  }).join('');

  container.innerHTML = mergeToolbarHtml + (cardsHtml || '<div class="bg-white rounded-2xl p-8 text-center text-xs text-emerald-700 font-bold">Semua ekspedisi sudah klop 100%! Tidak ada selisih.</div>');
}

function handleCrosscheckJump(auditKey) {
  const audit = crosscheckAuditStore[auditKey];
  if (!audit) return;

  if (!audit.issues || audit.issues.length === 0) {
    jumpAndScrollToResi('', audit.ekspedisi, 'INPUT');
    return;
  }

  if (audit.issues.length === 1) {
    const single = audit.issues[0];
    jumpAndScrollToResi(single.resi, audit.ekspedisi, single.side);
    return;
  }

  document.getElementById('drillModalTitle').innerText = audit.title;
  document.getElementById('drillModalSubtitle').innerText = audit.subtitle;
  document.getElementById('drillModalList').innerHTML = audit.issues.map(iss => `
    <div class="p-3 rounded-xl border ${iss.side === 'SCAN' ? 'bg-rose-50 border-rose-300' : 'bg-amber-50 border-amber-300'} flex justify-between items-center gap-2">
      <div class="min-w-0">
        <div class="flex items-center gap-1.5">
          <span class="font-mono font-black text-xs text-slate-900">${escAttr(iss.resi)}</span>
          <span class="text-[9px] font-bold px-1.5 py-0.5 rounded ${iss.side === 'SCAN' ? 'bg-rose-600 text-white' : 'bg-amber-500 text-slate-950'}">${iss.side === 'SCAN' ? 'Cek Hasil Scan' : 'Cek Inputan'}</span>
        </div>
        <p class="text-[11px] text-slate-700 mt-1">${escAttr(iss.reason)}</p>
      </div>
      <button type="button" onclick="closeCrosscheckDrillModal(); jumpAndScrollToResi('${escAttr(iss.resi)}', '${escAttr(audit.ekspedisi)}', '${escAttr(iss.side)}')" class="bg-slate-900 hover:bg-blue-700 text-white text-[10px] font-bold px-2.5 py-1.5 rounded-lg shrink-0">
        Lihat Resi &rarr;
      </button>
    </div>
  `).join('');
  document.getElementById('crosscheckDrillModal').classList.remove('hidden');
}

function closeCrosscheckDrillModal() {
  document.getElementById('crosscheckDrillModal').classList.add('hidden');
}

function jumpAndScrollToResi(resi, ekspedisi, preferredSide = 'SCAN') {
  switchMainTab('dashboard');

  ['filterDashSearch', 'filterDashTanggal', 'filterDashKloter', 'filterDashPtCv', 'filterDashStatus'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.value = '';
  });
  const expFilter = document.getElementById('filterDashEkspedisi');
  if (expFilter) expFilter.value = ekspedisi || '';

  renderHeaderInputDateBadges();
  renderFourRekapTables();

  if (!resi) {
    showFloatingToast({
      type: 'partial',
      title: `Filter Ekspedisi: ${ekspedisi || 'Semua'}`,
      message: 'Menampilkan seluruh order & scan terkait.',
      duration: 4
    });
    return;
  }

  setTimeout(() => {
    const targetIdPrimary = preferredSide === 'SCAN' ? `row-scan-${resi}` : `row-order-${resi}`;
    const targetIdFallback = preferredSide === 'SCAN' ? `row-order-${resi}` : `row-scan-${resi}`;
    const rowEl = document.getElementById(targetIdPrimary) || document.getElementById(targetIdFallback);

    if (rowEl) {
      rowEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
      rowEl.classList.remove('highlight-target-row');
      void rowEl.offsetWidth;
      rowEl.classList.add('highlight-target-row');

      showFloatingToast({
        type: 'edit_success',
        title: `Ditemukan: ${resi}`,
        message: `Auto-scroll ke baris resi pada tabel ${rowEl.id.startsWith('row-scan-') ? 'Hasil Scan' : 'Inputan Order'}.`,
        duration: 5
      });
    } else {
      if (expFilter) expFilter.value = '';
      const searchInp = document.getElementById('filterDashSearch');
      if (searchInp) searchInp.value = resi;
      renderFourRekapTables();
    }
  }, 120);
}

function renderMiniExpeditionProgress(kurirObj) {
  const grid = document.getElementById('miniExpeditionProgressGrid');
  if (!grid) return;

  const entries = Object.entries(kurirObj)
    .filter(([, st]) => (st.order || 0) > 0)
    .sort((a, b) => b[1].order - a[1].order);

  if (!entries.length) {
    grid.className = 'grid grid-cols-1';
    grid.innerHTML = '<div class="text-[11px] text-slate-400 italic">Belum ada data ekspedisi.</div>';
    return;
  }

  const count = entries.length;
  const isDense = count > 5;
  const isUltraDense = count > 10;

  if (isUltraDense) {
    grid.className = 'grid grid-cols-3 sm:grid-cols-5 md:grid-cols-7 lg:grid-cols-8 gap-1';
  } else if (isDense) {
    grid.className = 'grid grid-cols-3 sm:grid-cols-4 md:grid-cols-6 gap-1';
  } else {
    grid.className = 'grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-1';
  }

  const cardPad = isUltraDense ? 'px-1.5 py-0.5 rounded' : (isDense ? 'px-1.5 py-1 rounded-md' : 'px-2 py-1.5 rounded-lg');
  const textSize = isUltraDense ? 'text-[9px] leading-tight' : (isDense ? 'text-[9.5px] leading-tight' : 'text-[10px]');
  const barHeight = isDense ? 'h-[3px]' : 'h-1';

  grid.innerHTML = entries.map(([exp, stat]) => {
    const total = stat.order || 0;
    const done = stat.scan_benar || 0;
    const pct = total > 0 ? Math.round((done / total) * 100) : 0;
    const visW = done > 0 ? Math.max(4, pct) : 0;
    const isComplete = done >= total && total > 0;

    const cardBg = isComplete ? 'bg-emerald-50/70 border-emerald-200' : 'bg-slate-50 border-slate-200';
    const numColor = isComplete ? 'text-emerald-700' : 'text-blue-700';
    const barColor = isComplete ? 'bg-emerald-500' : 'bg-blue-600';

    return `
      <div class="${cardBg} border ${cardPad} min-w-0" title="${escAttr(exp)}: ${done}/${total} (${pct}%)">
        <div class="flex justify-between items-center gap-1 ${textSize} font-bold mb-0.5">
          <span class="text-slate-700 truncate">${escAttr(exp)}</span>
          <span class="${numColor} font-mono shrink-0">${done}/${total}${isUltraDense ? '' : ` (${pct}%)`}</span>
        </div>
        <div class="w-full bg-slate-200 rounded-full ${barHeight} overflow-hidden">
          <div class="${barColor} h-full rounded-full transition-all duration-500" style="width: ${visW}%"></div>
        </div>
      </div>`;
  }).join('');
}

function populateDashboardFilterOptions() {
  const tglSet = new Set(), expSet = new Set(), kloterSet = new Set(), ptSet = new Set();
  ptCvList.forEach(p => { if (p.kode) ptSet.add(p.kode); });
  dashOrdersCache.forEach(o => {
    if (o.resolved_tgl_input && o.resolved_tgl_input !== '-') tglSet.add(o.resolved_tgl_input);
    if (o.ekspedisi) expSet.add(o.ekspedisi);
    if (o.kloter && o.kloter !== '-') kloterSet.add(o.kloter);
    if (o.pt_cv && o.pt_cv !== '-') ptSet.add(o.pt_cv);
  });
  dashScansCache.forEach(s => {
    if (s.ekspedisi) expSet.add(s.ekspedisi);
    if (s.resolved_pt_cv && s.resolved_pt_cv !== '-') ptSet.add(s.resolved_pt_cv);
  });

  updateSelectPreserveValue('filterDashTanggal', 'Semua Tgl Input', Array.from(tglSet).sort());
  updateSelectPreserveValue('filterDashEkspedisi', 'Semua Ekspedisi', Array.from(expSet).sort());
  updateSelectPreserveValue('filterDashKloter', 'Semua Kloter', Array.from(kloterSet).sort());
  updateSelectPreserveValue('filterDashPtCv', 'Semua PT/CV', Array.from(ptSet).sort(), true);
}

function updateSelectPreserveValue(id, label, arr, usePtCvLabel = false) {
  const el = document.getElementById(id);
  if (!el) return;
  const prev = el.value;
  el.innerHTML = `<option value="">${label}</option>` + arr.map(v => {
    const txt = usePtCvLabel ? getPtCvDisplayName(v) : v;
    return `<option value="${escAttr(v)}">${escAttr(txt)}</option>`;
  }).join('');
  if (arr.includes(prev)) el.value = prev;
}

function resetDashboardFilters() {
  ['filterDashSearch', 'filterDashTanggal', 'filterDashEkspedisi', 'filterDashKloter', 'filterDashPtCv', 'filterDashStatus'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.value = '';
  });
  renderHeaderInputDateBadges();
  renderFourRekapTables();
}

function getFilteredDashboardData() {
  const q = (document.getElementById('filterDashSearch')?.value || '').trim().toUpperCase();
  const fTgl = (document.getElementById('filterDashTanggal')?.value || '').trim().toUpperCase();
  const fExp = (document.getElementById('filterDashEkspedisi')?.value || '').trim().toUpperCase();
  const fKloter = (document.getElementById('filterDashKloter')?.value || '').trim().toUpperCase();
  const fPt = (document.getElementById('filterDashPtCv')?.value || '').trim().toUpperCase();
  const fStatus = (document.getElementById('filterDashStatus')?.value || '').trim().toUpperCase();

  const expMismatchResis = new Set(dashScansCache.filter(s => s.has_exp_mismatch).map(s => s.resi));
  const titipanResis = new Set(dashScansCache.filter(s => s.is_titipan).map(s => s.resi));

  const filteredOrders = dashOrdersCache.filter(o => {
    if (fTgl && String(o.resolved_tgl_input || '').toUpperCase() !== fTgl) return false;
    if (fExp && String(o.ekspedisi || '').toUpperCase() !== fExp) return false;
    if (fKloter && String(o.kloter || '').toUpperCase() !== fKloter) return false;
    if (fPt && String(o.pt_cv || '').toUpperCase() !== fPt) return false;
    if (fStatus) {
      if (fStatus === 'PTCV_KOSONG' && o.pt_cv && o.pt_cv !== '-') return false;
      if (fStatus === 'TITIPAN' && !titipanResis.has(o.resi) && !o.is_titipan_past) return false;
      if (fStatus === 'BEDA_EKSPEDISI' && !expMismatchResis.has(o.resi)) return false;
      if (fStatus === 'INSTAN_SEMENTARA' && o.instan_status !== 'SEMENTARA') return false;
      if (fStatus === 'PERLU_DICEK' && !String(o.instan_status || '').startsWith('PERLU_DICEK')) return false;
      if (['KLOP', 'BELUM_SCAN', 'SALAH'].includes(fStatus) && o.scan_result !== fStatus) return false;
      if (fStatus === 'BLM_INPUT') return false;
    }
    if (q && !`${o.resi} ${o.sku} ${o.no_order} ${o.ekspedisi} ${o.kloter} ${o.pt_cv} ${o.resolved_tgl_input || ''}`.toUpperCase().includes(q)) return false;
    return true;
  });

  const filteredScans = dashScansCache.filter(s => {
    if (fTgl && String(s.resolved_tgl_input || '').toUpperCase() !== fTgl) return false;
    if (fExp && String(s.ekspedisi || '').toUpperCase() !== fExp) return false;
    if (fKloter && String(s.kloter || '').toUpperCase() !== fKloter) return false;
    if (fPt && String(s.resolved_pt_cv || '').toUpperCase() !== fPt) return false;
    if (fStatus) {
      if (fStatus === 'PTCV_KOSONG' && s.resolved_pt_cv && s.resolved_pt_cv !== '-') return false;
      if (fStatus === 'TITIPAN' && !s.is_titipan) return false;
      if (fStatus === 'BEDA_EKSPEDISI' && !s.has_exp_mismatch) return false;
      if (fStatus === 'KLOP' && s.status !== 'BENAR') return false;
      if (fStatus === 'SALAH' && s.status !== 'SALAH') return false;
      if (fStatus === 'BLM_INPUT' && s.status !== 'BLM_INPUT') return false;
      if (['BELUM_SCAN', 'INSTAN_SEMENTARA', 'PERLU_DICEK'].includes(fStatus)) return false;
    }
    if (q && !`${s.resi} ${s.scanned_sku} ${s.expected_sku} ${s.pic} ${s.ekspedisi} ${s.resolved_pt_cv || ''} ${s.waktu || ''}`.toUpperCase().includes(q)) return false;
    return true;
  });

  return { filteredOrders, filteredScans };
}

function isOrderKilat(o) {
  return String(o.ekspedisi || '').toUpperCase().includes('KILAT') || String(o.sumber || '').toUpperCase().includes('KILAT');
}

function toggleShowAllRows(tbodyId) {
  showAllRowsMap[tbodyId] = !showAllRowsMap[tbodyId];
  renderFourRekapTables();
}

function renderFourRekapTables() {
  renderHeaderInputDateBadges();
  const { filteredOrders, filteredScans } = getFilteredDashboardData();
  const nonKilatOrders = filteredOrders.filter(o => !isOrderKilat(o));
  const kilatOrders = filteredOrders.filter(o => isOrderKilat(o));
  const nonKilatScans = filteredScans.filter(s => !s.is_kilat);
  const kilatScans = filteredScans.filter(s => s.is_kilat);

  document.getElementById('cntNonKilatInput').innerText = nonKilatOrders.length;
  document.getElementById('cntNonKilatScan').innerText = nonKilatScans.length;
  document.getElementById('cntKilatInput').innerText = kilatOrders.length;
  document.getElementById('cntKilatScan').innerText = kilatScans.length;

  renderOrderTableRows('tbodyNonKilatInput', nonKilatOrders, true);
  renderScanTableRows('tbodyNonKilatScan', nonKilatScans);
  renderOrderTableRows('tbodyKilatInput', kilatOrders, false);
  renderScanTableRows('tbodyKilatScan', kilatScans);
}

async function quickAssignPtCv(resi, ptCode) {
  const cleanResi = String(resi || '').trim().toUpperCase();
  const cleanPt = normalizePtCvCode(ptCode) || '-';
  const ord = dashOrdersCache.find(o => o.resi === cleanResi);
  const scn = dashScansCache.find(s => s.resi === cleanResi);

  setLocalScanPtCv(cleanResi, cleanPt === '-' ? '' : cleanPt);

  if (ord) {
    try {
      const res = await callGasApi({
        action: 'update_order_item',
        old_resi: ord.resi,
        resi: ord.resi,
        sku: ord.sku,
        ekspedisi: ord.ekspedisi,
        kloter: ord.kloter || '-',
        pt_cv: cleanPt,
        clear_instan_flag: false
      });
      if (res.status === 'ok') {
        notifyScannerRealtimeUpdate('PTCV');
        showFloatingToast({
          type: 'edit_success',
          title: `PT/CV ${cleanPt === '-' ? 'Dikosongkan' : cleanPt} Dipasang`,
          message: `Resi ${cleanResi} diperbarui di database.`,
          duration: 3
        });
        await loadDashboard(true);
        return;
      }
    } catch (err) {}
  } else if (scn) {
    try {
      const res = await callGasApi({
        action: 'update_scan_item',
        scan_id: scn.scan_id || '',
        old_resi: scn.resi,
        resi: scn.resi,
        sku_scan: scn.scanned_sku,
        ekspedisi_scan: scn.ekspedisi || '',
        pt_cv: cleanPt
      });
      if (res.status === 'ok') {
        notifyScannerRealtimeUpdate('PTCV_SCAN');
        showFloatingToast({
          type: 'edit_success',
          title: `PT/CV Scan ${cleanPt === '-' ? 'Dikosongkan' : cleanPt}`,
          message: `Resi scan ${cleanResi} tersimpan permanen di database.`,
          duration: 3
        });
        await loadDashboard(true);
        return;
      }
    } catch (err) {}
  }

  dashScansCache.forEach(s => {
    if (s.resi === cleanResi) s.resolved_pt_cv = cleanPt;
  });
  renderFourRekapTables();
  renderLaporanSection();
  showFloatingToast({
    type: 'edit_success',
    title: `PT/CV Scan ${cleanPt === '-' ? 'Dikosongkan' : cleanPt}`,
    message: `Resi scan ${cleanResi} diperbarui.`,
    duration: 3
  });
}

function buildQuickPtChipsHtml(resi, skuStr, currentPt) {
  const cleanCur = normalizePtCvCode(currentPt);
  const suggestedList = getSuggestedPtCvListBySku(skuStr);
  const safeResi = escAttr(resi);

  if (cleanCur) {
    return `<button type="button" onclick="openEditOrderOrScanPt('${safeResi}')" class="text-[9px] bg-indigo-100 hover:bg-indigo-200 text-indigo-800 font-extrabold px-1.5 py-0.5 rounded">(${escAttr(cleanCur)})</button>`;
  }

  if (suggestedList.length > 0) {
    const chips = suggestedList.map(p =>
      `<button type="button" onclick="quickAssignPtCv('${safeResi}', '${escAttr(p.kode)}')" title="Klik untuk langsung set ${escAttr(p.kode)} (${escAttr(p.nama)})" class="text-[9px] bg-indigo-50 hover:bg-indigo-600 text-indigo-800 hover:text-white border border-indigo-200 font-extrabold px-1.5 py-0.5 rounded transition">+${escAttr(p.kode)}</button>`
    ).join('');
    return `<span class="inline-flex items-center gap-0.5">${chips}<button type="button" onclick="openEditOrderOrScanPt('${safeResi}')" title="Pilih PT/CV lain" class="text-[9px] bg-slate-200 hover:bg-slate-300 text-slate-700 font-bold px-1 py-0.5 rounded">...</button></span>`;
  }

  return `<button type="button" onclick="openEditOrderOrScanPt('${safeResi}')" class="text-[9px] bg-slate-200 hover:bg-indigo-100 text-slate-700 hover:text-indigo-800 font-bold px-1.5 py-0.5 rounded">+ PT/CV</button>`;
}

function openEditOrderOrScanPt(resi) {
  const ord = dashOrdersCache.find(o => o.resi === resi);
  if (ord) {
    openEditOrderModal(resi);
    return;
  }
  const sc = dashScansCache.find(s => s.resi === resi);
  if (sc) {
    openEditScanModal(sc.scan_id || '', resi);
  }
}

function renderOrderTableRows(tbodyId, list, showInstanBadge) {
  const tbody = document.getElementById(tbodyId);
  if (!tbody) return;
  if (!list.length) {
    tbody.innerHTML = '<tr><td colspan="5" class="p-4 text-center text-slate-400 italic">Tidak ada data inputan.</td></tr>';
    return;
  }

  const MAX_ROWS = 100;
  const isSearching = Boolean((document.getElementById('filterDashSearch')?.value || '').trim());
  const isExpanded = Boolean(showAllRowsMap[tbodyId]) || isSearching || list.length <= MAX_ROWS;
  const visibleList = isExpanded ? list : list.slice(0, MAX_ROWS);

  const rowsHtml = visibleList.map(o => {
    let badge = '<span class="inline-block bg-amber-100 text-amber-800 font-bold px-1.5 py-0.5 rounded text-[9.5px] leading-tight">Belum Scan</span>';
    if (o.scan_result === 'KLOP') badge = '<span class="inline-block bg-emerald-100 text-emerald-800 font-bold px-1.5 py-0.5 rounded text-[9.5px] leading-tight">Klop</span>';
    else if (o.scan_result === 'SALAH') badge = '<span class="inline-block bg-rose-100 text-rose-800 font-bold px-1.5 py-0.5 rounded text-[9.5px] leading-tight">Salah Scan</span>';

    if (o.is_titipan_past) {
      badge += `<div class="mt-0.5"><span class="inline-block bg-purple-100 text-purple-900 font-bold px-1.5 py-0.5 rounded text-[9px] leading-tight">Titipan ${escAttr(o.titipan_date_dmy)}</span></div>`;
    }

    let instanHtml = '';
    if (showInstanBadge && o.instan_status) {
      if (o.instan_status === 'SEMENTARA') instanHtml = '<div class="mt-0.5"><span class="inline-block bg-amber-200 text-amber-900 font-bold px-1 py-0.5 rounded text-[9px] leading-tight">Sementara</span></div>';
      else if (o.instan_status === 'SUCCESS') instanHtml = '<div class="mt-0.5"><span class="inline-block bg-emerald-100 text-emerald-800 font-bold px-1 py-0.5 rounded text-[9px] leading-tight">Instan &#10003;</span></div>';
      else if (String(o.instan_status).startsWith('PERLU_DICEK')) instanHtml = '<div class="mt-0.5"><span class="inline-block bg-rose-600 text-white font-bold px-1 py-0.5 rounded text-[9px] leading-tight">Perlu Dicek!</span></div>';
    }

    const ptBadgeHtml = buildQuickPtChipsHtml(o.resi, o.sku, o.pt_cv);
    const tglInputBadge = `<span class="bg-indigo-50 text-indigo-800 border border-indigo-200 font-mono font-bold px-1 py-0.2 rounded text-[9px]">${escAttr(o.resolved_tgl_input)}</span>`;
    const safeResi = escAttr(o.resi);

    return `
      <tr id="row-order-${safeResi}" data-resi="${safeResi}" class="hover:bg-slate-50 transition-colors">
        <td class="p-1.5 align-top break-all">
          <div class="font-mono font-bold text-slate-800 text-[10.5px] leading-snug">${safeResi}</div>
          <div class="text-[9px] text-slate-500 flex flex-wrap items-center gap-1 mt-0.5 break-normal">
            ${tglInputBadge}
            <span class="font-semibold">${escAttr(o.kloter)}</span>
            ${ptBadgeHtml}
          </div>
        </td>
        <td class="p-1.5 align-top break-words">
          <span class="font-bold text-slate-700 text-[10.5px] leading-snug block">${escAttr(o.ekspedisi)}</span>
          <div class="text-[9px] text-slate-400 truncate">${escAttr(o.sumber)}</div>
          ${instanHtml}
        </td>
        <td class="p-1.5 align-top font-mono font-bold text-blue-800 text-[10.5px] break-all leading-snug">${escAttr(o.sku)}</td>
        <td class="p-1.5 align-top">${badge}</td>
        <td class="p-1.5 align-top text-right">
          <div class="inline-flex flex-col sm:flex-row xl:flex-col 2xl:flex-row justify-end gap-1">
            <button type="button" onclick="openEditOrderModal('${safeResi}')" class="bg-blue-50 hover:bg-blue-100 text-blue-700 font-bold px-1.5 py-0.5 rounded text-[9.5px]">Edit</button>
            <button type="button" onclick="openDeleteSingleModal('${safeResi}')" class="bg-rose-50 hover:bg-rose-100 text-rose-700 font-bold px-1.5 py-0.5 rounded text-[9.5px]">Hapus</button>
          </div>
        </td>
      </tr>`;
  }).join('');

  const moreBtnHtml = (!isSearching && list.length > MAX_ROWS)
    ? `<tr><td colspan="5" class="p-2 text-center bg-slate-50">
         <button type="button" onclick="toggleShowAllRows('${escAttr(tbodyId)}')" class="text-[11px] font-extrabold text-indigo-700 hover:underline">
           ${isExpanded ? 'Ringkas kembali (100 baris)' : `Tampilkan semua ${list.length} baris (+${list.length - MAX_ROWS} lagi)`}
         </button>
       </td></tr>`
    : '';

  tbody.innerHTML = rowsHtml + moreBtnHtml;
}

function renderScanTableRows(tbodyId, list) {
  const tbody = document.getElementById(tbodyId);
  if (!tbody) return;
  if (!list.length) {
    tbody.innerHTML = '<tr><td colspan="4" class="p-4 text-center text-slate-400 italic">Belum ada data scan.</td></tr>';
    return;
  }

  const MAX_ROWS = 100;
  const isSearching = Boolean((document.getElementById('filterDashSearch')?.value || '').trim());
  const isExpanded = Boolean(showAllRowsMap[tbodyId]) || isSearching || list.length <= MAX_ROWS;
  const visibleList = isExpanded ? list : list.slice(0, MAX_ROWS);

  const rowsHtml = visibleList.map((s) => {
    let badge = '<span class="inline-block bg-emerald-100 text-emerald-800 font-bold px-1.5 py-0.5 rounded text-[9.5px] leading-tight">Klop</span>';
    let detailSkuHtml = `<div class="font-mono font-bold text-slate-800 text-[10.5px] break-all leading-snug">Scan: ${escAttr(s.scanned_sku)}</div>
                         <div class="text-[9px] text-slate-500 break-all leading-tight mt-0.5">Target: ${escAttr(s.expected_sku)} (${escAttr(s.ekspedisi)})</div>`;
    let rowBg = '';

    if (s.status === 'SALAH') {
      badge = '<span class="inline-block bg-rose-600 text-white font-bold px-1.5 py-0.5 rounded text-[9.5px] leading-tight">Salah SKU</span>';
      detailSkuHtml = `<div class="font-mono font-bold text-rose-700 text-[10.5px] break-all leading-snug">Scan: ${escAttr(s.scanned_sku)}</div>
                       <div class="font-mono font-extrabold text-emerald-700 text-[9.5px] break-all leading-tight mt-0.5">Target: ${escAttr(s.expected_sku)}</div>`;
      rowBg = 'bg-rose-50/60';
    } else if (s.status === 'BLM_INPUT') {
      badge = '<span class="inline-block bg-amber-100 text-amber-800 font-bold px-1.5 py-0.5 rounded text-[9.5px] leading-tight">Blm Input</span>';
    } else if (s.has_exp_mismatch) {
      badge = `<span class="inline-block bg-emerald-100 text-emerald-800 font-bold px-1.5 py-0.5 rounded text-[9.5px] leading-tight">Lolos</span>
               <div class="mt-0.5"><span class="inline-block bg-amber-200 text-amber-950 font-bold px-1 py-0.5 rounded text-[9px] leading-tight">Beda Exp!</span></div>`;
      detailSkuHtml = `<div class="font-mono font-bold text-slate-800 text-[10.5px] break-all leading-snug">Scan: ${escAttr(s.scanned_sku)}</div>
                       <div class="text-[9px] text-amber-800 font-bold leading-tight mt-0.5">Scan: ${escAttr(s.ekspedisi)} &ne; ${escAttr(s.order_ekspedisi)}</div>`;
      rowBg = 'bg-amber-50/50';
    }

    if (s.is_titipan) {
      badge += `<div class="mt-0.5"><span class="inline-block bg-purple-600 text-white font-bold px-1 py-0.5 rounded text-[9px] leading-tight">Titipan ${escAttr(s.titipan_date_dmy)}</span></div>`;
      if (!rowBg) rowBg = 'bg-purple-50/40';
    }

    const safeScanId = escAttr(s.scan_id || '');
    const safeResi = escAttr(s.resi || '');
    const skuRefForPt = (s.expected_sku && s.expected_sku !== '-') ? s.expected_sku : s.scanned_sku;
    const ptScanHtml = buildQuickPtChipsHtml(s.resi, skuRefForPt, s.resolved_pt_cv);

    return `
      <tr id="row-scan-${safeResi}" data-resi="${safeResi}" class="hover:bg-slate-50 transition-colors ${rowBg}">
        <td class="p-1.5 align-top break-all">
          <div class="font-mono font-bold text-slate-800 text-[10.5px] leading-snug">${safeResi}</div>
          <div class="text-[9px] text-slate-400 flex flex-wrap items-center gap-1 mt-0.5 break-normal">
            <span>${escAttr(s.waktu)} &bull; ${escAttr(s.pic)}</span>
            ${ptScanHtml}
          </div>
        </td>
        <td class="p-1.5 align-top">${detailSkuHtml}</td>
        <td class="p-1.5 align-top">${badge}</td>
        <td class="p-1.5 align-top text-right">
          <div class="inline-flex flex-col sm:flex-row xl:flex-col 2xl:flex-row justify-end gap-1">
            <button type="button" onclick="openEditScanModal('${safeScanId}', '${safeResi}')" class="bg-blue-50 hover:bg-blue-100 text-blue-700 font-bold px-1.5 py-0.5 rounded text-[9.5px]">Edit</button>
            <button type="button" onclick="openDeleteSingleModal('${safeResi}')" class="bg-rose-50 hover:bg-rose-100 text-rose-700 font-bold px-1.5 py-0.5 rounded text-[9.5px]">Hapus</button>
          </div>
        </td>
      </tr>`;
  }).join('');

  const moreBtnHtml = (!isSearching && list.length > MAX_ROWS)
    ? `<tr><td colspan="4" class="p-2 text-center bg-slate-50">
         <button type="button" onclick="toggleShowAllRows('${escAttr(tbodyId)}')" class="text-[11px] font-extrabold text-indigo-700 hover:underline">
           ${isExpanded ? 'Ringkas kembali (100 baris)' : `Tampilkan semua ${list.length} baris (+${list.length - MAX_ROWS} lagi)`}
         </button>
       </td></tr>`
    : '';

  tbody.innerHTML = rowsHtml + moreBtnHtml;
}

function renderErrorAlerts(serverErrors) {
  const box = document.getElementById('errorAlertList');
  const card = document.getElementById('errorAlertCard');
  if (!box) return;

  const expectedByResi = {};
  dashOrdersCache.forEach(o => { if (o.resi) expectedByResi[o.resi] = o.sku; });
  dashScansCache.forEach(s => { if (s.resi && s.expected_sku && s.expected_sku !== '-') expectedByResi[s.resi] = s.expected_sku; });

  const combinedAlerts = [...serverErrors];
  const existingMismatchResis = new Set(serverErrors.filter(e => e.status === 'BEDA EKSPEDISI').map(e => e.resi));

  dashScansCache.forEach(s => {
    if (s.has_exp_mismatch && !existingMismatchResis.has(s.resi)) {
      combinedAlerts.push({
        status: 'BEDA EKSPEDISI',
        resi: s.resi,
        sku: s.scanned_sku,
        pic: s.pic,
        scan_id: s.scan_id || '',
        detail: `Resi & SKU Lolos, tapi Ekspedisi Scan (${s.ekspedisi}) beda dengan Order (${s.order_ekspedisi})`
      });
    }
  });

  document.getElementById('errCount').innerText = combinedAlerts.length;

  if (!combinedAlerts.length) {
    if (card) card.className = 'bg-white rounded-xl px-2.5 py-2 sm:px-3.5 sm:py-2 shadow-sm border border-slate-200';
    box.innerHTML = '<p class="text-slate-400 italic text-[10px]">Tidak ada kesalahan atau peringatan scan saat ini.</p>';
    return;
  }

  const hasCritical = combinedAlerts.some(e => e.status === 'SALAH SCAN');
  if (card) card.className = hasCritical
    ? 'bg-white rounded-xl px-2.5 py-2 sm:px-3.5 sm:py-2 shadow-sm border-2 border-rose-400'
    : 'bg-white rounded-xl px-2.5 py-2 sm:px-3.5 sm:py-2 shadow-sm border-2 border-amber-400';

  box.innerHTML = combinedAlerts.map(e => {
    const isSalah = e.status === 'SALAH SCAN';
    const isExpWarn = e.status === 'BEDA EKSPEDISI';
    const expectedSku = expectedByResi[e.resi] || '';
    const safeScanId = escAttr(e.scan_id || '');
    const safeResi = escAttr(e.resi || '');

    let cardStyle = 'bg-amber-50 border-amber-300 text-amber-950';
    let badgeStyle = 'bg-amber-500 text-white';
    let bodyHtml = `<div class="text-[10px] mt-0.5 font-mono">SKU Scan: <b>${escAttr(e.sku)}</b> &bull; ${escAttr(e.detail)}</div>`;
    let actionBtn = `<button type="button" onclick="openEditScanModal('${safeScanId}', '${safeResi}')" class="bg-white border border-amber-300 hover:bg-amber-100 text-amber-900 px-2 py-0.5 rounded text-[10px] font-bold shrink-0">Edit Scan</button>`;

    if (isSalah) {
      cardStyle = 'bg-rose-50 border-rose-300 text-rose-950';
      badgeStyle = 'bg-rose-600 text-white';
      bodyHtml = `
        <div class="mt-0.5 flex flex-wrap items-center gap-1 font-mono text-[10px]">
          <span class="bg-rose-100 text-rose-900 px-1.5 py-0.2 rounded font-bold">Scan: ${escAttr(e.sku)}</span>
          <span class="text-slate-500 font-bold">&rarr;</span>
          <span class="bg-emerald-100 text-emerald-900 px-1.5 py-0.2 rounded font-extrabold">Seharusnya: ${escAttr(expectedSku || e.detail.replace(/.*Seharusnya:\s*/i, ''))}</span>
        </div>`;
      actionBtn = `<button type="button" onclick="openEditScanModal('${safeScanId}', '${safeResi}')" class="bg-white border border-rose-300 hover:bg-rose-100 text-rose-800 px-2 py-0.5 rounded text-[10px] font-bold shrink-0">Perbaiki</button>`;
    } else if (isExpWarn) {
      cardStyle = 'bg-yellow-50 border-yellow-400 text-yellow-950';
      badgeStyle = 'bg-yellow-500 text-slate-950';
      bodyHtml = `<div class="text-[10px] mt-0.5">${escAttr(e.detail)}</div>`;
      actionBtn = `<button type="button" onclick="openEditScanModal('${safeScanId}', '${safeResi}')" class="bg-yellow-400 hover:bg-yellow-500 text-slate-950 px-2 py-0.5 rounded text-[10px] font-extrabold shrink-0">Ganti Ekspedisi</button>`;
    }

    return `
      <div class="p-2 rounded-lg border ${cardStyle} flex justify-between items-center gap-2">
        <div class="min-w-0 flex-1 cursor-pointer" onclick="jumpAndScrollToResi('${safeResi}', '', 'SCAN')">
          <div class="flex flex-wrap items-center gap-1">
            <span class="font-extrabold text-[9px] px-1.5 py-0.2 rounded ${badgeStyle}">${escAttr(e.status)}</span>
            <span class="font-mono font-extrabold text-[11px] underline">${safeResi}</span>
            <span class="text-[9px] text-slate-500">&bull; PIC: <b>${escAttr(e.pic)}</b></span>
          </div>
          ${bodyHtml}
        </div>
        <div class="flex items-center gap-1 shrink-0">
          ${actionBtn}
          <button type="button" onclick="openDeleteSingleModal('${safeResi}')" class="bg-white border border-slate-200 hover:bg-rose-100 text-rose-700 px-2 py-0.5 rounded text-[10px] font-bold">Hapus</button>
        </div>
      </div>`;
  }).join('');
}

function refreshEditOrderPtCvSuggestions() {
  const skuVal = document.getElementById('editSkuInput')?.value || '';
  const ptSel = document.getElementById('editPtCvInput');
  const chipsBox = document.getElementById('editOrderPtQuickChips');
  if (!ptSel) return;

  const currentVal = normalizePtCvCode(ptSel.value);
  ptSel.innerHTML = buildPrioritizedPtCvOptionsHtml(skuVal, '-- Kosong --');
  ptSel.value = currentVal;

  if (chipsBox) {
    const suggested = getSuggestedPtCvListBySku(skuVal);
    chipsBox.innerHTML = suggested.map(p =>
      `<button type="button" onclick="document.getElementById('editPtCvInput').value='${escAttr(p.kode)}'" class="text-[10px] bg-indigo-100 hover:bg-indigo-600 text-indigo-900 hover:text-white font-extrabold px-1.5 py-0.5 rounded transition">${escAttr(p.kode)}</button>`
    ).join('');
  }
}

function openEditOrderModal(resi) {
  const item = dashOrdersCache.find(o => o.resi === resi);
  if (!item) return;
  document.getElementById('editOldResi').value = item.resi;
  document.getElementById('editResiInput').value = item.resi;
  document.getElementById('editSkuInput').value = item.sku;
  document.getElementById('editExpInput').value = item.ekspedisi;
  document.getElementById('editKloterInput').value = item.kloter === '-' ? '' : item.kloter;

  const ptSel = document.getElementById('editPtCvInput');
  if (ptSel) {
    ptSel.innerHTML = buildPrioritizedPtCvOptionsHtml(item.sku, '-- Kosong --');
    ptSel.value = normalizePtCvCode(item.pt_cv);
  }
  refreshEditOrderPtCvSuggestions();

  const instanWrap = document.getElementById('editClearInstanWrap');
  if (String(item.instan_status || '').startsWith('PERLU_DICEK')) {
    instanWrap.classList.remove('hidden');
    document.getElementById('editClearInstanFlag').checked = true;
  } else {
    instanWrap.classList.add('hidden');
  }
  document.getElementById('editOrderModal').classList.remove('hidden');
}

function closeEditOrderModal() { document.getElementById('editOrderModal').classList.add('hidden'); }

async function saveEditOrderModal() {
  const oldResi = document.getElementById('editOldResi').value.trim().toUpperCase();
  const resi = document.getElementById('editResiInput').value.trim().toUpperCase();
  const sku = document.getElementById('editSkuInput').value.trim().toUpperCase();
  const ekspedisi = document.getElementById('editExpInput').value.trim().toUpperCase();
  const kloter = document.getElementById('editKloterInput').value.trim() || '-';
  const pt_cv = normalizePtCvCode(document.getElementById('editPtCvInput').value) || '-';
  const clearInstanWrap = document.getElementById('editClearInstanWrap');
  const clear_instan_flag = !clearInstanWrap.classList.contains('hidden') && document.getElementById('editClearInstanFlag').checked;

  if (!resi || !sku) {
    showFloatingToast({ type: 'error', title: 'Input Tidak Lengkap', message: 'Nomor Resi dan SKU wajib diisi!', duration: 4 });
    return;
  }
  const btn = document.getElementById('btnSaveEditOrder');
  btn.disabled = true; btn.innerText = 'Menyimpan...';
  try {
    const res = await callGasApi({ action: 'update_order_item', old_resi: oldResi, resi, sku, ekspedisi, kloter, pt_cv, clear_instan_flag });
    if (res.status === 'ok') {
      setLocalScanPtCv(resi, pt_cv === '-' ? '' : pt_cv);
      closeEditOrderModal();
      notifyScannerRealtimeUpdate('EDIT_ORDER');
      showFloatingToast({ type: 'edit_success', title: 'Order Diperbarui', message: `Resi ${resi} (${sku}) berhasil diupdate.`, duration: 4 });
      await loadDashboard();
    } else {
      showFloatingToast({ type: 'error', title: 'Gagal Update Order', message: res.message, duration: 6 });
    }
  } catch (err) {
    showFloatingToast({ type: 'error', title: 'Error Jaringan', message: err.message, duration: 6 });
  } finally {
    btn.disabled = false; btn.innerText = 'Simpan';
  }
}

function refreshEditScanPtCvSuggestions() {
  const skuVal = document.getElementById('editScanSkuInput')?.value || '';
  const ptSel = document.getElementById('editScanPtCvInput');
  const chipsBox = document.getElementById('editScanPtQuickChips');
  if (!ptSel) return;

  const currentVal = normalizePtCvCode(ptSel.value);
  ptSel.innerHTML = buildPrioritizedPtCvOptionsHtml(skuVal, '-- Kosong --');
  ptSel.value = currentVal;

  if (chipsBox) {
    const suggested = getSuggestedPtCvListBySku(skuVal);
    chipsBox.innerHTML = suggested.map(p =>
      `<button type="button" onclick="document.getElementById('editScanPtCvInput').value='${escAttr(p.kode)}'" class="text-[10px] bg-indigo-100 hover:bg-indigo-600 text-indigo-900 hover:text-white font-extrabold px-1.5 py-0.5 rounded transition">${escAttr(p.kode)}</button>`
    ).join('');
  }
}

function openEditScanModal(scanId, resi) {
  const scanItem = dashScansCache.find(s => (scanId && s.scan_id === scanId) || s.resi === resi);
  if (!scanItem) return;
  const orderItem = dashOrdersCache.find(o => o.resi === scanItem.resi);

  document.getElementById('editScanId').value = scanItem.scan_id || '';
  document.getElementById('editScanOldResi').value = scanItem.resi;
  document.getElementById('editScanResiInput').value = scanItem.resi;
  document.getElementById('editScanSkuInput').value = scanItem.scanned_sku;
  document.getElementById('editScanExpInput').value = scanItem.ekspedisi || '';

  const ptSel = document.getElementById('editScanPtCvInput');
  const initialPt = normalizePtCvCode(orderItem ? orderItem.pt_cv : scanItem.resolved_pt_cv);
  if (ptSel) {
    ptSel.innerHTML = buildPrioritizedPtCvOptionsHtml(scanItem.scanned_sku, '-- Kosong --');
    ptSel.value = initialPt;
  }
  refreshEditScanPtCvSuggestions();

  const syncBtn = document.getElementById('btnSyncScanExp');
  const targetExp = orderItem ? orderItem.ekspedisi : '';
  document.getElementById('editScanTargetExpRef').value = targetExp;

  if (targetExp && targetExp !== (scanItem.ekspedisi || '').toUpperCase()) {
    document.getElementById('lblOrderExpTarget').innerText = targetExp;
    syncBtn.classList.remove('hidden');
  } else {
    syncBtn.classList.add('hidden');
  }

  document.getElementById('editScanModal').classList.remove('hidden');
}

function syncScanExpWithOrder() {
  const targetExp = document.getElementById('editScanTargetExpRef').value;
  if (targetExp) document.getElementById('editScanExpInput').value = targetExp;
}

function closeEditScanModal() { document.getElementById('editScanModal').classList.add('hidden'); }

async function saveEditScanModal() {
  const scan_id = document.getElementById('editScanId').value.trim();
  const old_resi = document.getElementById('editScanOldResi').value.trim().toUpperCase();
  const resi = document.getElementById('editScanResiInput').value.trim().toUpperCase();
  const sku_scan = document.getElementById('editScanSkuInput').value.trim().toUpperCase();
  const ekspedisi_scan = document.getElementById('editScanExpInput').value.trim().toUpperCase();
  const pt_cv = normalizePtCvCode(document.getElementById('editScanPtCvInput')?.value) || '-';

  if (!resi || !sku_scan) {
    showFloatingToast({ type: 'error', title: 'Input Tidak Lengkap', message: 'Nomor Resi dan SKU Scan wajib diisi!', duration: 4 });
    return;
  }
  const btn = document.getElementById('btnSaveEditScan');
  btn.disabled = true; btn.innerText = 'Menyimpan...';
  try {
    const res = await callGasApi({ action: 'update_scan_item', scan_id, old_resi, resi, sku_scan, ekspedisi_scan, pt_cv });
    if (res.status === 'ok') {
      setLocalScanPtCv(resi, pt_cv === '-' ? '' : pt_cv);
      const matchedOrder = dashOrdersCache.find(o => o.resi === resi);
      if (matchedOrder && normalizePtCvCode(matchedOrder.pt_cv) !== normalizePtCvCode(pt_cv)) {
        await callGasApi({
          action: 'update_order_item',
          old_resi: matchedOrder.resi,
          resi: matchedOrder.resi,
          sku: matchedOrder.sku,
          ekspedisi: matchedOrder.ekspedisi,
          kloter: matchedOrder.kloter || '-',
          pt_cv,
          clear_instan_flag: false
        });
      }
      closeEditScanModal();
      notifyScannerRealtimeUpdate('EDIT_SCAN');
      showFloatingToast({ type: 'edit_success', title: 'Hasil Scan Diperbarui', message: res.message || `Resi ${resi} divalidasi ulang.`, duration: 4 });
      await loadDashboard();
    } else {
      showFloatingToast({ type: 'error', title: 'Gagal Update Scan', message: res.message, duration: 6 });
    }
  } catch (err) {
    showFloatingToast({ type: 'error', title: 'Error Jaringan', message: err.message, duration: 6 });
  } finally {
    btn.disabled = false; btn.innerText = 'Simpan & Cek Ulang';
  }
}

function openDeleteSingleModal(resi) {
  pendingDeleteResiList = [String(resi).trim().toUpperCase()];
  document.getElementById('deleteTargetCount').innerText = '1';
  document.getElementById('deletePreviewResi').innerText = pendingDeleteResiList[0];
  document.getElementById('deleteOptionsModal').classList.remove('hidden');
}

function openDeleteFilteredBulkModal() {
  const { filteredOrders, filteredScans } = getFilteredDashboardData();
  const resiSet = new Set();
  filteredOrders.forEach(o => resiSet.add(o.resi));
  filteredScans.forEach(s => resiSet.add(s.resi));
  pendingDeleteResiList = Array.from(resiSet);
  if (!pendingDeleteResiList.length) {
    showFloatingToast({ type: 'partial', title: 'Tidak Ada Data', message: 'Tidak ada data terfilter untuk dihapus.', duration: 4 });
    return;
  }
  document.getElementById('deleteTargetCount').innerText = pendingDeleteResiList.length;
  document.getElementById('deletePreviewResi').innerText = pendingDeleteResiList.slice(0, 3).join(', ') + (pendingDeleteResiList.length > 3 ? ', ...' : '');
  document.getElementById('deleteOptionsModal').classList.remove('hidden');
}

function closeDeleteOptionsModal() { document.getElementById('deleteOptionsModal').classList.add('hidden'); }

async function executeDeleteRecords(targetType) {
  if (!pendingDeleteResiList.length) return;
  const countTarget = pendingDeleteResiList.length;
  closeDeleteOptionsModal();
  try {
    const res = await callGasApi({ action: 'delete_filtered_records', target_type: targetType, resi_list: pendingDeleteResiList });
    if (res.status === 'ok') {
      notifyScannerRealtimeUpdate('DELETE');
      showFloatingToast({
        type: 'delete_success',
        title: `Hapus Berhasil (${countTarget} Resi)`,
        message: res.message || 'Data terpilih telah dihapus dari database.',
        duration: 5
      });
    } else {
      showFloatingToast({ type: 'error', title: 'Gagal Menghapus', message: res.message, duration: 6 });
    }
    pendingDeleteResiList = [];
    await loadDashboard();
  } catch (err) {
    showFloatingToast({ type: 'error', title: 'Gagal Menghapus', message: err.message, duration: 6 });
  }
}

// =========================================================================
// BATCH EDIT SALAH EKSPEDISI (BEDA EKSPEDISI) + FILTER PIC
// =========================================================================
function openBatchEditExpModal() {
  const mismatchScans = dashScansCache.filter(s => s.has_exp_mismatch);
  if (!mismatchScans.length) {
    showFloatingToast({
      type: 'partial',
      title: 'Tidak Ada Beda Ekspedisi',
      message: 'Semua hasil scan yang klop sudah memiliki ekspedisi yang sama dengan inputan order.',
      duration: 4
    });
    return;
  }

  const picSel = document.getElementById('batchExpPicFilter');
  if (picSel) {
    const picSet = new Set();
    mismatchScans.forEach(s => {
      const p = String(s.pic || '-').trim();
      if (p) picSet.add(p);
    });
    const sortedPics = Array.from(picSet).sort((a, b) => a.localeCompare(b));
    picSel.innerHTML = '<option value="">Semua PIC</option>' +
      sortedPics.map(p => `<option value="${escAttr(p)}">${escAttr(p)}</option>`).join('');
  }

  const customInp = document.getElementById('batchExpCustomInput');
  if (customInp) customInp.value = '';

  renderBatchExpCandidates();
  document.getElementById('batchEditExpModal')?.classList.remove('hidden');
}

function closeBatchEditExpModal() {
  document.getElementById('batchEditExpModal')?.classList.add('hidden');
}

function renderBatchExpCandidates() {
  const container = document.getElementById('batchExpListContainer');
  const countBadge = document.getElementById('batchExpMatchCount');
  const picFilter = (document.getElementById('batchExpPicFilter')?.value || '').trim();
  if (!container) return;

  const list = dashScansCache.filter(s => {
    if (!s.has_exp_mismatch) return false;
    if (picFilter && String(s.pic || '-').trim() !== picFilter) return false;
    return true;
  });

  if (countBadge) countBadge.innerText = `${list.length} resi`;

  if (!list.length) {
    container.innerHTML = '<div class="text-center text-xs text-slate-400 italic py-6">Tidak ada resi beda ekspedisi untuk PIC ini.</div>';
    return;
  }

  container.innerHTML = list.map(s => {
    const safeResi = escAttr(s.resi);
    const safeScanId = escAttr(s.scan_id || '');
    return `
      <label class="flex items-start gap-2.5 p-2.5 rounded-xl border border-amber-300 bg-amber-50/50 hover:bg-amber-50 cursor-pointer">
        <input type="checkbox" class="chk-batch-exp mt-1 w-4 h-4 accent-amber-500" value="${safeResi}" data-scan-id="${safeScanId}" checked />
        <div class="flex-1 min-w-0">
          <div class="flex flex-wrap items-center justify-between gap-1.5">
            <span class="font-mono font-extrabold text-xs text-slate-900">${safeResi}</span>
            <span class="text-[10px] font-bold bg-slate-200 text-slate-700 px-1.5 py-0.5 rounded">PIC: ${escAttr(s.pic || '-')}</span>
          </div>
          <div class="mt-1 flex flex-wrap items-center gap-1.5 font-mono text-[10.5px]">
            <span class="bg-rose-100 text-rose-800 px-1.5 py-0.5 rounded font-bold">Scan: ${escAttr(s.ekspedisi || '-')}</span>
            <span class="text-slate-400 font-bold">&rarr;</span>
            <span class="bg-emerald-100 text-emerald-800 px-1.5 py-0.5 rounded font-extrabold">Order: ${escAttr(s.order_ekspedisi || '-')}</span>
            <span class="text-slate-500 text-[10px]">(${escAttr(s.scanned_sku)})</span>
          </div>
        </div>
      </label>
    `;
  }).join('');
}

function toggleAllBatchExpChecks(state) {
  document.querySelectorAll('.chk-batch-exp').forEach(cb => {
    cb.checked = Boolean(state);
  });
}

async function executeBatchEditExp(mode) {
  const checked = Array.from(document.querySelectorAll('.chk-batch-exp:checked'));
  if (!checked.length) {
    showFloatingToast({
      type: 'error',
      title: 'Belum Ada Resi Dipilih',
      message: 'Centang minimal 1 resi yang ingin diperbaiki.',
      duration: 4
    });
    return;
  }

  let customExp = '';
  if (mode === 'CUSTOM') {
    customExp = (document.getElementById('batchExpCustomInput')?.value || '').trim().toUpperCase();
    if (!customExp) {
      showFloatingToast({
        type: 'error',
        title: 'Ekspedisi Kosong',
        message: 'Ketik nama ekspedisi baru terlebih dahulu pada Opsi 2.',
        duration: 4
      });
      document.getElementById('batchExpCustomInput')?.focus();
      return;
    }
  }

  const btnMatch = document.getElementById('btnBatchExpMatchOrder');
  const btnCustom = document.getElementById('btnBatchExpCustom');
  if (btnMatch) btnMatch.disabled = true;
  if (btnCustom) btnCustom.disabled = true;

  let successCount = 0;
  let failCount = 0;

  try {
    for (const cb of checked) {
      const resi = cb.value;
      const scanId = cb.getAttribute('data-scan-id') || '';
      const scanItem = dashScansCache.find(s => (scanId && s.scan_id === scanId) || s.resi === resi);
      if (!scanItem) { failCount++; continue; }

      const targetExp = mode === 'MATCH_ORDER'
        ? String(scanItem.order_ekspedisi || '').trim().toUpperCase()
        : customExp;

      if (!targetExp) { failCount++; continue; }

      const pt_cv = normalizePtCvCode(scanItem.resolved_pt_cv) || '-';
      const res = await callGasApi({
        action: 'update_scan_item',
        scan_id: scanItem.scan_id || '',
        old_resi: scanItem.resi,
        resi: scanItem.resi,
        sku_scan: scanItem.scanned_sku,
        ekspedisi_scan: targetExp,
        pt_cv
      });

      if (res.status === 'ok') successCount++;
      else failCount++;
    }

    closeBatchEditExpModal();
    notifyScannerRealtimeUpdate('BATCH_EDIT_EXP');
    showFloatingToast({
      type: failCount === 0 ? 'upload_success' : 'partial',
      title: `Batch Edit Selesai (${successCount}/${checked.length})`,
      message: mode === 'MATCH_ORDER'
        ? `${successCount} resi disamakan dengan ekspedisi order${failCount ? `, ${failCount} gagal.` : '.'}`
        : `${successCount} resi diubah menjadi ${customExp}${failCount ? `, ${failCount} gagal.` : '.'}`,
      duration: 5
    });
    await loadDashboard();
  } catch (err) {
    showFloatingToast({ type: 'error', title: 'Error Batch Edit', message: err.message, duration: 6 });
  } finally {
    if (btnMatch) btnMatch.disabled = false;
    if (btnCustom) btnCustom.disabled = false;
  }
}

// =========================================================================
// SINKRONISASI REALTIME ANTAR TAB / HALAMAN ADMIN & SCANNER
// =========================================================================
function notifyScannerRealtimeUpdate(source = 'ADMIN') {
  try {
    localStorage.setItem(ADMIN_REALTIME_SIGNAL_KEY, JSON.stringify({
      source,
      ts: Date.now()
    }));
  } catch (e) {}
}

window.addEventListener('storage', (e) => {
  if (e.key === ADMIN_REALTIME_SIGNAL_KEY && !isAnyModalOpen()) {
    loadDashboard(true);
  }
});

// Jalankan satu timer auto-sync & koneksi WebSocket Supabase Realtime
startDashboardAutoSync();