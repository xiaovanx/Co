const EXP_GROUPS_STORAGE_KEY = "wms_ekspedisi_groups_v1";

function getEffectiveOrdersAndScans(orders, scans) {
  const effOrders = (Array.isArray(orders) && orders.length > 0)
    ? orders
    : (typeof dashOrdersCache !== "undefined" && Array.isArray(dashOrdersCache)
        ? dashOrdersCache
        : ((typeof dashDataCache !== "undefined" && dashDataCache?.orders_list) || []));

  const effScans = (Array.isArray(scans) && scans.length > 0)
    ? scans
    : (typeof dashScansCache !== "undefined" && Array.isArray(dashScansCache)
        ? dashScansCache
        : ((typeof dashDataCache !== "undefined" && dashDataCache?.scans_list) || []));

  return { effOrders, effScans };
}

function loadEkspedisiGroups() {
  try {
    const raw = localStorage.getItem(EXP_GROUPS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (_) {
    return [];
  }
}

function saveEkspedisiGroups(groups) {
  localStorage.setItem(EXP_GROUPS_STORAGE_KEY, JSON.stringify(groups || []));
}

function getAllRawEkspedisiNames() {
  const { effOrders: orders, effScans: scans } = getEffectiveOrdersAndScans([], []);
  const set = new Set();

  orders.forEach(o => {
    const e = String(o.ekspedisi_mentah || o.ekspedisi || "").trim().toUpperCase();
    if (e && e !== "-") set.add(e);
  });
  scans.forEach(s => {
    const e = String(s.ekspedisi_mentah || s.ekspedisi || "").trim().toUpperCase();
    if (e && e !== "-") set.add(e);
  });

  loadEkspedisiGroups().forEach(g => (g.members || []).forEach(m => set.add(String(m).toUpperCase())));
  return Array.from(set).sort((a, b) => a.localeCompare(b, "id"));
}

function resolveGroupNameForRaw(rawExp, groups) {
  const clean = String(rawExp || "").trim().toUpperCase();
  if (!clean) return "-";
  for (const g of (groups || [])) {
    const members = (g.members || []).map(x => String(x).trim().toUpperCase());
    if (members.includes(clean)) return String(g.name || clean).trim().toUpperCase();
  }
  return clean;
}

function openGabunganEkspedisiModal() {
  const modal = document.getElementById("gabunganEkspedisiModal");
  if (!modal) return;
  renderGabunganRawChecklist();
  renderGabunganSavedList();
  modal.classList.remove("hidden");
}

function closeGabunganEkspedisiModal() {
  const modal = document.getElementById("gabunganEkspedisiModal");
  if (modal) modal.classList.add("hidden");
  if (typeof renderLaporanSection === "function") renderLaporanSection();
  if (typeof refreshWaPickupPreview === "function") refreshWaPickupPreview();
  syncWaPickupModalUI();
}

function renderGabunganRawChecklist(selectedMembers = []) {
  const box = document.getElementById("gabRawExpChecklist");
  if (!box) return;
  const raws = getAllRawEkspedisiNames();
  const selSet = new Set(selectedMembers.map(x => String(x).toUpperCase()));

  if (!raws.length) {
    box.innerHTML = `<p class="text-[11px] text-slate-400 italic col-span-full">Belum ada data ekspedisi.</p>`;
    return;
  }

  box.innerHTML = raws.map(r => `
    <label class="flex items-center gap-1.5 text-[11px] font-semibold text-slate-700 cursor-pointer truncate">
      <input type="checkbox" class="gab-raw-chk" value="${r}" ${selSet.has(r) ? "checked" : ""} />
      <span class="truncate" title="${r}">${r}</span>
    </label>
  `).join("");
}

function renderGabunganSavedList() {
  const listEl = document.getElementById("gabSavedGroupsList");
  const countEl = document.getElementById("gabSavedCount");
  if (!listEl) return;

  const groups = loadEkspedisiGroups();
  if (countEl) countEl.textContent = groups.length;

  if (!groups.length) {
    listEl.innerHTML = `<p class="text-[11px] text-slate-400 italic">Belum ada grup gabungan. Semua ekspedisi tampil mentah.</p>`;
    return;
  }

  listEl.innerHTML = groups.map((g, idx) => `
    <div class="border border-slate-200 rounded-xl p-2.5 flex justify-between items-start gap-2 bg-white">
      <div class="min-w-0">
        <div class="font-extrabold text-xs text-indigo-800">${g.name}</div>
        <div class="text-[10px] text-slate-500 mt-0.5 break-words">${(g.members || []).join(", ")}</div>
      </div>
      <div class="flex gap-1 shrink-0">
        <button type="button" onclick="editGabunganGroup(${idx})" class="text-[10px] bg-amber-100 hover:bg-amber-200 text-amber-900 font-bold px-2 py-1 rounded-lg">Edit</button>
        <button type="button" onclick="deleteGabunganGroup(${idx})" class="text-[10px] bg-rose-100 hover:bg-rose-200 text-rose-700 font-bold px-2 py-1 rounded-lg">Hapus</button>
      </div>
    </div>
  `).join("");
}

function saveGabunganGroup() {
  const nameInput = document.getElementById("gabGroupNameInput");
  const name = String(nameInput?.value || "").trim().toUpperCase();
  const checked = Array.from(document.querySelectorAll(".gab-raw-chk:checked")).map(el => el.value.toUpperCase());

  if (!name) return alert("Isi nama grup terlebih dahulu.");
  if (!checked.length) return alert("Centang minimal 1 ekspedisi mentah.");

  const groups = loadEkspedisiGroups();
  groups.forEach(g => {
    g.members = (g.members || []).filter(m => !checked.includes(String(m).toUpperCase()));
  });

  const existingIdx = groups.findIndex(g => String(g.name).toUpperCase() === name);
  if (existingIdx >= 0) {
    groups[existingIdx].members = checked;
  } else {
    groups.push({ name, members: checked });
  }

  saveEkspedisiGroups(groups.filter(g => (g.members || []).length > 0));
  if (nameInput) nameInput.value = "";
  renderGabunganRawChecklist([]);
  renderGabunganSavedList();
}

function editGabunganGroup(idx) {
  const groups = loadEkspedisiGroups();
  const g = groups[idx];
  if (!g) return;
  const nameInput = document.getElementById("gabGroupNameInput");
  if (nameInput) nameInput.value = g.name;
  renderGabunganRawChecklist(g.members || []);
}

function deleteGabunganGroup(idx) {
  const groups = loadEkspedisiGroups();
  groups.splice(idx, 1);
  saveEkspedisiGroups(groups);
  renderGabunganSavedList();
}

function resetGabunganGroupsDefault() {
  if (!confirm("Hapus semua grup gabungan custom?")) return;
  saveEkspedisiGroups([]);
  renderGabunganRawChecklist([]);
  renderGabunganSavedList();
}

function formatWaHeaderDate(ymd) {
  const months = ["JANUARI","FEBRUARI","MARET","APRIL","MEI","JUNI","JULI","AGUSTUS","SEPTEMBER","OKTOBER","NOVEMBER","DESEMBER"];
  const parts = String(ymd || "").split("-");
  if (parts.length !== 3) return String(ymd || "").toUpperCase();
  const d = parseInt(parts[2], 10);
  const m = months[parseInt(parts[1], 10) - 1] || parts[1];
  return `${d} ${m}  ${parts[0]}`;
}

// Ambil catatan/notes dari bawah Laporan (tidak terpengaruh toggle sembunyikan keterangan)
function getLaporanBottomNotesText() {
  const eNote = document.getElementById("laporanEkspedisiNoteBox");
  if (eNote && eNote.innerText.trim()) {
    return eNote.innerText.trim().replace(/\n{3,}/g, "\n\n");
  }

  const candidates = [
    document.getElementById("laporanNotesInput"),
    document.getElementById("laporanNotes"),
    document.getElementById("laporanCatatanInput"),
    document.getElementById("laporanCatatan"),
    document.getElementById("notesLaporan")
  ].filter(Boolean);

  for (const el of candidates) {
    const val = "value" in el ? el.value : el.textContent;
    const clean = String(val || "").trim();
    if (clean) return clean;
  }
  return "";
}

// Samakan nama grup WA dengan Dashboard & Tab 4 (prioritas: grup custom -> scanner group)
function normalizeWaPickupKey(rawExp, groups) {
  const clean = String(rawExp || "").trim().toUpperCase();
  if (!clean || clean === "-") return "LAIN-LAIN";

  const customKey = resolveGroupNameForRaw(clean, groups);
  if (customKey && customKey !== clean) return customKey;

  const grp = resolveScannerGroup(clean);
  if (grp === "INSTAN / SAMEDAY") return "INSTAN & SAMEDAY";
  return grp;
}

function aggregateEkspedisiCounts(orders, scans, opts = {}) {
  const { effOrders, effScans } = getEffectiveOrdersAndScans(orders, scans);
  const { ptFilter = "ALL", mode = "SCAN_KLOP", groupMode = "gabungan" } = opts;
  const groups = groupMode === "gabungan" ? loadEkspedisiGroups() : [];

  const orderByResi = {};
  effOrders.forEach(o => {
    const r = String(o.no_resi || o.resi || "").trim().toUpperCase();
    if (r) orderByResi[r] = o;
  });

  const cleanPtFilter = String(ptFilter || "ALL").trim().toUpperCase();
  const isAllPt = !cleanPtFilter || cleanPtFilter === "ALL" || cleanPtFilter === "SEMUA";
  const isOnlyEmptyPt = cleanPtFilter === "__KOSONG__" || cleanPtFilter === "KOSONG" || cleanPtFilter === "-";

  const source = mode === "ALL_ORDER" ? effOrders : effScans;
  const counts = {};
  const details = {};
  const detailCounts = {};
  const seenResi = new Set();

  source.forEach(item => {
    const resi = String(item.no_resi || item.resi || "").trim().toUpperCase();
    if (!resi || seenResi.has(resi)) return;

    const ord = orderByResi[resi];
    const rawPt = String(
      (ord ? ord.pt_cv : "") || item.resolved_pt_cv || item.pt_cv || ""
    ).trim().toUpperCase();
    const normPt = (!rawPt || rawPt === "-" || rawPt === "NULL" || rawPt === "UNDEFINED") ? "" : rawPt;

    if (!isAllPt) {
      if (isOnlyEmptyPt && normPt !== "") return;
      if (!isOnlyEmptyPt && normPt !== cleanPtFilter) return;
    }

    if (mode === "SCAN_KLOP") {
      if (item.is_titipan_past) return;
      const st = String(item.status || item.status_scan || "").trim().toUpperCase();
      const isValidScan = st === "BENAR" || st === "KLOP" || Boolean(item.is_titipan_today);
      if (!isValidScan) return;
    }

    seenResi.add(resi);

    const rawExp = String(
      (ord ? (ord.ekspedisi || ord.ekspedisi_mentah) : "") ||
      item.ekspedisi ||
      item.ekspedisi_mentah ||
      "LAIN-LAIN"
    ).trim().toUpperCase() || "LAIN-LAIN";

    const key = groupMode === "gabungan" ? normalizeWaPickupKey(rawExp, groups) : rawExp;

    counts[key] = (counts[key] || 0) + 1;
    if (!details[key]) details[key] = new Set();
    details[key].add(rawExp);

    if (!detailCounts[key]) detailCounts[key] = {};
    detailCounts[key][rawExp] = (detailCounts[key][rawExp] || 0) + 1;
  });

  return { counts, details, detailCounts, total: seenResi.size };
}

function getWaPickupTextarea() {
  const modal = document.getElementById("waPickupReportModal");
  return (
    document.getElementById("waPickupPreviewText") ||
    document.getElementById("waPickupTextarea") ||
    document.getElementById("waPickupPreview") ||
    (modal && modal.querySelector("textarea")) ||
    null
  );
}

function parseTotalAwbFromText(text) {
  const m = String(text || "").match(/\*?TOTAL\s*AWB\*?\s*[:\t ]*\s*(\d+)/i);
  return m ? parseInt(m[1], 10) : 0;
}

function readTotalAwbFromWaTextarea() {
  const ta = getWaPickupTextarea();
  const txt = ta ? ("value" in ta ? ta.value : ta.textContent) : "";
  return parseTotalAwbFromText(txt);
}

let _isSyncingWaBadge = false;
let _waBadgeTimer = null;

function applyTotalToWaBadges(total) {
  if (_isSyncingWaBadge) return;
  const modal = document.getElementById("waPickupReportModal");
  if (!modal) return;

  _isSyncingWaBadge = true;
  try {
    const knownIds = [
      "waPickupTotalBadge",
      "waPickupTotalAwb",
      "waPickupTotalValue",
      "waTotalAwbBadge",
      "waTotalAwbCount"
    ];

    knownIds.forEach(id => {
      const el = document.getElementById(id);
      if (!el) return;
      const nextText = /total\s*awb/i.test(el.textContent || "")
        ? `TOTAL AWB: ${total}`
        : String(total);
      if (el.textContent !== nextText) el.textContent = nextText;
    });

    modal.querySelectorAll("span, div, strong, b").forEach(el => {
      if (el.children.length > 0) return;
      const t = (el.textContent || "").trim();
      if (/^TOTAL\s*AWB\s*:/i.test(t)) {
        const nextText = `TOTAL AWB: ${total}`;
        if (el.textContent !== nextText) el.textContent = nextText;
      }
    });
  } finally {
    _isSyncingWaBadge = false;
  }
}

function syncWaBadgeFromTextarea() {
  const total = readTotalAwbFromWaTextarea();
  applyTotalToWaBadges(total);
  return total;
}

function scheduleWaBadgeSync(delay = 50) {
  clearTimeout(_waBadgeTimer);
  _waBadgeTimer = setTimeout(syncWaBadgeFromTextarea, delay);
}

function updateWaPickupTotalBadgeFromText(text) {
  const total = parseTotalAwbFromText(text);
  applyTotalToWaBadges(total);
  return total;
}

function syncWaPickupModalUI(customText) {
  const { effOrders, effScans } = getEffectiveOrdersAndScans([], []);
  const previewEl = getWaPickupTextarea();

  const text = typeof customText === "string"
    ? customText
    : window.buildWhatsAppPickupReportText(effOrders, effScans);

  if (previewEl) {
    if ("value" in previewEl) {
      if (previewEl.value !== text) previewEl.value = text;
    } else if (previewEl.textContent !== text) {
      previewEl.textContent = text;
    }
  }

  const totalVal = parseTotalAwbFromText(text);
  applyTotalToWaBadges(totalVal);
  return text;
}

// Auto: INSTAN & SAMEDAY selalu paling atas, LAIN-LAIN dipecah per ekspedisi mentah, sisanya urut abjad, NB : auto-isi dari notes bawah
window.buildWhatsAppPickupReportText = function(orders, scans, opts = {}) {
  const { effOrders, effScans } = getEffectiveOrdersAndScans(orders, scans);

  const modalPtVal = document.getElementById("waPickupPtFilter")?.value ??
    document.getElementById("filterWaPickupPtCv")?.value ??
    document.getElementById("filterLaporanPtCv")?.value ??
    "ALL";
  const modalModeVal = document.getElementById("waPickupModeFilter")?.value ??
    document.getElementById("filterWaPickupMode")?.value ??
    "SCAN_KLOP";

  const ptFilter = opts.ptFilter !== undefined ? opts.ptFilter : modalPtVal;
  const mode = opts.mode || modalModeVal || "SCAN_KLOP";
  const todayYmd = opts.todayYmd || document.getElementById("laporanDateInput")?.value || "";

  const { counts, detailCounts, total } = aggregateEkspedisiCounts(effOrders, effScans, {
    ptFilter,
    mode,
    groupMode: "gabungan"
  });

  const instantKey = "INSTAN & SAMEDAY";
  const otherMap = {};

  Object.keys(counts).forEach(k => {
    if (k === instantKey || (counts[k] || 0) <= 0) return;

    // Khusus LAIN-LAIN, pecah jadi nama ekspedisi mentah beserta jumlah AWB-nya
    if (k === "LAIN-LAIN" && detailCounts && detailCounts[k]) {
      Object.entries(detailCounts[k]).forEach(([rawName, rawCount]) => {
        if ((rawCount || 0) > 0) {
          otherMap[rawName] = (otherMap[rawName] || 0) + rawCount;
        }
      });
    } else {
      otherMap[k] = (otherMap[k] || 0) + counts[k];
    }
  });

  const others = Object.keys(otherMap)
    .sort((a, b) => a.localeCompare(b, "id"));

  // Kumpulkan semua baris agar panjang kolom otomatis menyesuaikan nama terpanjang
  const rows = [
    { key: instantKey, val: counts[instantKey] || 0 },
    ...others.map(k => ({ key: k, val: otherMap[k] }))
  ];

  // Lebar kolom otomatis: nama terpanjang + 4 strip minimal (atau minimal 20 karakter)
  const maxKeyLen = Math.max(
    "EKSPEDISI".length,
    ...rows.map(r => r.key.length)
  );
  const targetWidth = Math.max(20, maxKeyLen + 4);
  const maxValLen = Math.max("AWB".length, String(total).length, ...rows.map(r => String(r.val).length));

  const formatRow = (label, value, fillChar = "_") => {
    const padCount = Math.max(1, targetWidth - label.length);
    const valStr = String(value).padStart(maxValLen, " ");
    return `${label}${fillChar.repeat(padCount)} ${valStr}`;
  };

  const tableLines = [
    formatRow("EKSPEDISI", "AWB", "_"),
    ...rows.map(r => formatRow(r.key, r.val, "_")),
    "-".repeat(targetWidth + 1 + maxValLen),
    formatRow("TOTAL AWB", total, " ")
  ];

  const bottomNotes = opts.notes !== undefined
    ? String(opts.notes || "").trim()
    : getLaporanBottomNotesText();

  const lines = [
    `*INFO TOTAL PICK UP EKSPEDISI*`,
    `*WAREHOUSE NASHIR DEPOK*`,
    `*TGL ${formatWaHeaderDate(todayYmd)}*`,
    "```",
    ...tableLines,
    "```",
    bottomNotes ? `NB :${bottomNotes}` : `NB :`
  ];

  return lines.join("\n");
};

function printLaporanEkspedisiPdfA5Mode(groupMode = "gabungan") {
  const { effOrders: orders, effScans: scans } = getEffectiveOrdersAndScans([], []);
  const dateInput = document.getElementById("laporanDateInput");
  const selectedYmd = (dateInput && dateInput.value) ? dateInput.value : "";

  const targetAgg = aggregateEkspedisiCounts(orders, scans, { mode: "ALL_ORDER", groupMode });
  const scanAgg = aggregateEkspedisiCounts(orders, scans, { mode: "SCAN_KLOP", groupMode });

  const allKeys = new Set([...Object.keys(targetAgg.counts), ...Object.keys(scanAgg.counts)]);
  // Urut abjad penuh (A-Z) untuk induk ekspedisi di laporan
  const sortedKeys = Array.from(allKeys).sort((a, b) => a.localeCompare(b, "id"));

  const rowsHtml = sortedKeys.map((k, i) => {
    const rawList = Array.from(new Set([...(targetAgg.details[k] || []), ...(scanAgg.details[k] || [])])).join(", ");
    const ketHtml = (groupMode === "gabungan" && rawList !== k)
      ? `<div style="font-size:9px;color:#64748b;">(${rawList})</div>`
      : "";
    return `
      <tr>
        <td style="padding:4px 6px;border:1px solid #cbd5e1;text-align:center;">${i + 1}</td>
        <td style="padding:4px 6px;border:1px solid #cbd5e1;font-weight:700;">${k}${ketHtml}</td>
        <td style="padding:4px 6px;border:1px solid #cbd5e1;text-align:right;">${targetAgg.counts[k] || 0}</td>
        <td style="padding:4px 6px;border:1px solid #cbd5e1;text-align:right;font-weight:700;">${scanAgg.counts[k] || 0}</td>
      </tr>
    `;
  }).join("");

  const titleLabel = groupMode === "gabungan" ? "VERSI GABUNGAN" : "VERSI MENTAH";
  const win = window.open("", "_blank", "width=600,height=800");
  if (!win) return alert("Izinkan pop-up browser untuk mencetak PDF A5.");

  win.document.write(`
    <!DOCTYPE html>
    <html lang="id">
    <head>
      <meta charset="UTF-8" />
      <title>Laporan Ekspedisi A5 - ${titleLabel}</title>
      <style>
        @page { size: A5 portrait; margin: 10mm; }
        body { font-family: Arial, sans-serif; font-size: 11px; color: #0f172a; margin: 0; }
        h2 { margin: 0 0 2px; font-size: 14px; }
        p { margin: 0 0 10px; font-size: 10px; color: #475569; }
        table { width: 100%; border-collapse: collapse; }
        th { background: #e2e8f0; padding: 5px 6px; border: 1px solid #cbd5e1; font-size: 10px; text-align: left; }
        tfoot td { background: #f1f5f9; font-weight: 800; padding: 6px; border: 1px solid #cbd5e1; }
      </style>
    </head>
    <body>
      <h2>LAPORAN EKSPEDISI (${titleLabel})</h2>
      <p>Warehouse Nashir Depok &bull; Tanggal: ${formatWaHeaderDate(selectedYmd)}</p>
      <table>
        <thead>
          <tr>
            <th style="width:28px;text-align:center;">No</th>
            <th>Ekspedisi</th>
            <th style="width:65px;text-align:right;">Target</th>
            <th style="width:75px;text-align:right;">Ter-scan</th>
          </tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
        <tfoot>
          <tr>
            <td colspan="2">TOTAL AWB</td>
            <td style="text-align:right;">${targetAgg.total}</td>
            <td style="text-align:right;">${scanAgg.total}</td>
          </tr>
        </tfoot>
      </table>
      <script>window.onload = () => { window.print(); };<\/script>
    </body>
    </html>
  `);
  win.document.close();
}

// =========================================================================
// NORMALISASI GRUP SCANNER & VALIDASI BEDA EKSPEDISI (NON-DESTRUKTIF)
// =========================================================================

const SCANNER_EXPEDITION_LIST = [
  "INSTAN / SAMEDAY",
  "TIKTOK GOTO",
  "J&T TIKTOK",
  "JNE",
  "J&T",
  "ANTERAJA",
  "ID EXPRESS",
  "LION",
  "POS",
  "SHOPEE KILAT",
  "SPX",
  "LAIN-LAIN"
];

function isPosCourier(rawExp) {
  const spaced = String(rawExp || "")
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, " ")
    .trim();

  if (!spaced) return false;
  if (/\bPOS\b/.test(spaced)) return true;

  const compact = spaced.replace(/\s+/g, "");
  const validPosPatterns = [
    /^POS(INDONESIA|ID|AJA|KILAT|REG|REGULER|NEXTDAY|EXPRESS)$/,
    /^(SHOPEE|SHOPE|TIKTOK|LAZADA|TOKOPEDIA)POS(INDONESIA|ID|AJA|KILAT)?$/
  ];

  return validPosPatterns.some((rx) => rx.test(compact));
}

function resolveScannerGroup(rawExp) {
  const s = String(rawExp || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (!s) return "LAIN-LAIN";

  if (
    s.includes("INSTAN") ||
    s.includes("SAMEDAY") ||
    s.includes("GOSEND") ||
    s.includes("SHOPEEEXPRESSINSTANT") ||
    s.includes("SHOPEEEXPRESSSAMEDAY") ||
    s.includes("SHOPEEGOSENDINSTAN") ||
    s.includes("SHOPEEGRABSAMEDAY") ||
    s.includes("SHOPEEXPRESSAMEDAY") ||
    s.includes("SHOPEEXPRESSINSTANT") ||
    s.includes("SHOPEEANTERAJASAMEDAY") ||
    s.includes("ANTERAJASAMEDAY") ||
    s.includes("GRAB")
  ) {
    return "INSTAN / SAMEDAY";
  }

  if (s.includes("CARGO") || s.includes("KARGO")) {
    return "LAIN-LAIN";
  }

  if ((s.includes("TIKTOK") && s.includes("GOTO")) || s === "GTL" || s.includes("GOTO")) {
    return "TIKTOK GOTO";
  }

  if (s.includes("TIKTOK") && (s.includes("JNT") || s === "JT" || s.includes("JT"))) {
    return "J&T TIKTOK";
  }

  if (s.includes("JNE")) return "JNE";
  if (s.includes("JNT") || s === "JT") return "J&T";
  if (s.includes("ANTERAJA") || s.includes("SHOPEEANTERAJA") || s.includes("SHOPEANTERAJA")) return "ANTERAJA";
  if (s.includes("IDX") || s.includes("IDEXPRESS")) return "ID EXPRESS";
  if (s.includes("LION")) return "LION";
  if (isPosCourier(rawExp)) return "POS";
  if (s.includes("KILAT")) return "SHOPEE KILAT";

  if (
    s.includes("SPX") ||
    s.includes("SHOPEEXPRESS") ||
    s.includes("SHOPEEEXPRESS") ||
    s.includes('SHOPEEXPRESS') ||
  s.includes('SHOPEXPRESS') ||
  s.includes('SHOPEEEXPRESS') ||
    s === "SHOPEE"
  ) {
    return "SPX";
  }

  return "LAIN-LAIN";
}

function isEkspedisiMismatch(adminRawExp, scanExp) {
  return resolveScannerGroup(adminRawExp) !== resolveScannerGroup(scanExp);
}

window.resolveEkspedisiGabungan = function(rawExp) {
  const clean = String(rawExp || "").trim().toUpperCase();
  if (!clean) return "LAIN-LAIN";
  const groups = loadEkspedisiGroups();
  const customMatch = resolveGroupNameForRaw(clean, groups);
  if (customMatch && customMatch !== clean) return customMatch;
  return resolveScannerGroup(clean);
};
window.getEkspedisiGabunganName = window.resolveEkspedisiGabungan;

// Listener ringan (tanpa hook prototype & tanpa subtree MutationObserver)
document.addEventListener("input", (e) => {
  const modal = document.getElementById("waPickupReportModal");
  if (!modal || !e.target || !modal.contains(e.target)) return;
  if (e.target.tagName === "TEXTAREA" || e.target.isContentEditable) {
    scheduleWaBadgeSync(40);
  }
});

document.addEventListener("change", (e) => {
  const modal = document.getElementById("waPickupReportModal");
  if (!modal || !e.target || !modal.contains(e.target)) return;
  if (e.target.tagName === "SELECT") {
    scheduleWaBadgeSync(80);
  }
});

document.addEventListener("click", (e) => {
  const modal = document.getElementById("waPickupReportModal");
  if (!modal || !e.target || !modal.contains(e.target)) return;
  if (e.target.closest("button")) {
    scheduleWaBadgeSync(120);
  }
});

const _waModalEl = document.getElementById("waPickupReportModal");
if (_waModalEl && typeof MutationObserver !== "undefined") {
  new MutationObserver(() => {
    if (!_waModalEl.classList.contains("hidden")) {
      scheduleWaBadgeSync(30);
    }
  }).observe(_waModalEl, {
    attributes: true,
    attributeFilter: ["class"],
    subtree: false
  });
}

window.getLaporanBottomNotesText = getLaporanBottomNotesText;
window.syncWaPickupModalUI = syncWaPickupModalUI;
window.syncWaBadgeFromTextarea = syncWaBadgeFromTextarea;
window.updateWaPickupTotalBadgeFromText = updateWaPickupTotalBadgeFromText;
window.SCANNER_EXPEDITION_LIST = SCANNER_EXPEDITION_LIST;
window.isPosCourier = isPosCourier;
window.resolveScannerGroup = resolveScannerGroup;
window.isEkspedisiMismatch = isEkspedisiMismatch;