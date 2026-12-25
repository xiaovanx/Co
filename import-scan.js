// =====================================================================
// MODUL IMPORT DATA SCAN (EXCEL / CSV -> SUPABASE)
// Kolom Supabase: Scan_ID, Timestamp, PIC, Ekspedisi_Scan, Resi,
//                 SKU_Scan, Status_Validasi, Keterangan_Error,
//                 Last_Edited, Titipan_Date, PT_CV
// =====================================================================

let importScanRawRows = [];
let importScanFinalRows = [];

function openImportScanModal() {
  const modal = document.getElementById("importScanModal");
  if (!modal) return;
  modal.classList.remove("hidden");
  const statusEl = document.getElementById("importScanStatusMsg");
  if (statusEl) statusEl.textContent = "";
}

function closeImportScanModal() {
  const modal = document.getElementById("importScanModal");
  if (modal) modal.classList.add("hidden");
}

function downloadImportScanTemplate() {
  if (typeof XLSX === "undefined") {
    alert("Library XLSX belum siap.");
    return;
  }
  const sample = [
    {
      "Scan_ID": "",
      "Timestamp": new Date().toISOString().slice(0, 19).replace("T", " "),
      "PIC": document.getElementById("adminHeaderNama")?.textContent?.trim() || "Admin",
      "Ekspedisi_Scan": "J&T EXPRESS",
      "Resi": "JP1234567890",
      "SKU_Scan": "XYZO",
      "Status_Validasi": "",
      "Keterangan_Error": "",
      "Last_Edited": "",
      "Titipan_Date": "",
      "PT_CV": "SBS"
    }
  ];
  const ws = XLSX.utils.json_to_sheet(sample);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Hasil Scan");
  XLSX.writeFile(wb, "Template_Import_Scan_WMS.xlsx");
}

function pickImportCol(row, keys, fallback = "") {
  const map = {};
  Object.keys(row || {}).forEach(k => {
    map[k.trim().toLowerCase().replace(/[^a-z0-9]/g, "")] = row[k];
  });
  for (const key of keys) {
    const norm = key.trim().toLowerCase().replace(/[^a-z0-9]/g, "");
    if (map[norm] !== undefined && map[norm] !== null && String(map[norm]).trim() !== "") {
      return String(map[norm]).trim();
    }
  }
  return fallback;
}

function handleImportScanFile(event) {
  const file = event.target.files?.[0];
  if (!file) return;
  const statusEl = document.getElementById("importScanStatusMsg");
  if (statusEl) statusEl.textContent = "Membaca file...";

  const reader = new FileReader();
  reader.onload = function (e) {
    try {
      const data = new Uint8Array(e.target.result);
      const wb = XLSX.read(data, { type: "array" });
      const sheetName = wb.SheetNames.find(n => n.toLowerCase().includes("scan")) || wb.SheetNames[0];
      const ws = wb.Sheets[sheetName];
      const rows = XLSX.utils.sheet_to_json(ws, { defval: "" });

      importScanRawRows = rows.filter(r => {
        const resi = pickImportCol(r, ["Resi", "No. Resi", "No Resi", "no_resi"]);
        return resi !== "";
      });

      if (!importScanRawRows.length) {
        if (statusEl) statusEl.textContent = "Tidak ditemukan baris dengan kolom Resi / No. Resi.";
        document.getElementById("importScanSummary")?.classList.add("hidden");
        document.getElementById("importScanPreviewWrap")?.classList.add("hidden");
        const btn = document.getElementById("btnExecuteImportScan");
        if (btn) btn.disabled = true;
        return;
      }

      if (statusEl) statusEl.textContent = `Sheet "${sheetName}" terbaca (${importScanRawRows.length} baris valid).`;
      reprocessImportScanPreview();
    } catch (err) {
      console.error("[Import Scan]", err);
      if (statusEl) statusEl.textContent = "Gagal membaca file: " + err.message;
    }
  };
  reader.readAsArrayBuffer(file);
}

function reprocessImportScanPreview() {
  if (!importScanRawRows.length) return;
  const recalc = document.getElementById("chkImportRecalcStatus")?.checked;
  const skipDup = document.getElementById("chkImportSkipDuplicate")?.checked;
  const defaultPic = document.getElementById("adminHeaderNama")?.textContent?.trim() || "Admin";
  const nowIso = new Date().toISOString();

  const orders = (typeof dashDataCache !== "undefined" && dashDataCache && Array.isArray(dashDataCache.orders_list))
    ? dashDataCache.orders_list : [];
  const scans = (typeof dashDataCache !== "undefined" && dashDataCache && Array.isArray(dashDataCache.scans_list))
    ? dashDataCache.scans_list : [];

  const orderMap = new Map();
  orders.forEach(o => {
    const r = String(o.no_resi || o.resi || "").trim().toUpperCase();
    if (r) orderMap.set(r, o);
  });

  const existingScanKeys = new Set();
  scans.forEach(s => {
    const r = String(s.Resi || s.no_resi || s.resi || "").trim().toUpperCase();
    const sku = String(s.SKU_Scan || s.sku_scan || s.sku || "").trim().toUpperCase();
    const ts = String(s.Timestamp || s.waktu_scan || s.created_at || "").slice(0, 16);
    if (r) existingScanKeys.add(`${r}|${sku}|${ts}`);
  });

  let skipCount = 0;
  importScanFinalRows = [];
  const previewHtml = [];

  importScanRawRows.forEach((row, idx) => {
    const resi = pickImportCol(row, ["Resi", "No. Resi", "No Resi", "no_resi"]).toUpperCase();
    const sku = pickImportCol(row, ["SKU_Scan", "SKU Scan", "sku_scan", "SKU"]).toUpperCase();
    const exp = pickImportCol(row, ["Ekspedisi_Scan", "Ekspedisi Scan", "ekspedisi_scan", "Ekspedisi"]).toUpperCase();
    const pic = pickImportCol(row, ["PIC", "PIC Scan", "pic", "nama_pic", "username"], defaultPic);
    const ts = pickImportCol(row, ["Timestamp", "Waktu Scan", "waktu_scan", "created_at"], nowIso);
    const ptCv = pickImportCol(row, ["PT_CV", "PT / CV", "pt_cv"]).toUpperCase();
    const titipanDate = pickImportCol(row, ["Titipan_Date", "Titipan Date", "titipan_date"]);
    let status = pickImportCol(row, ["Status_Validasi", "Status", "status_scan"], "KLOP").toUpperCase();
    let ketError = pickImportCol(row, ["Keterangan_Error", "Keterangan Error", "keterangan_error"]);
    const lastEdited = pickImportCol(row, ["Last_Edited", "Last Edited", "last_edited"]);

    if (recalc) {
      const ord = orderMap.get(resi);
      if (!ord) {
        status = "BLM_INPUT";
        ketError = ketError || "Resi belum ada di Master Orders";
      } else {
        const ordSku = String(ord.sku_normalized || ord.sku || "").trim().toUpperCase();
        const ordExp = String(ord.ekspedisi_group || ord.ekspedisi || "").trim().toUpperCase();
        if (ordSku && sku && ordSku !== sku) {
          status = "SALAH";
          ketError = `SKU scan (${sku}) != Order (${ordSku})`;
        } else if (ordExp && exp && !ordExp.includes(exp) && !exp.includes(ordExp)) {
          status = "BEDA_EKSPEDISI";
          ketError = `Exp scan (${exp}) != Order (${ordExp})`;
        } else {
          status = "KLOP";
          ketError = "";
        }
      }
    }

    const dupKey = `${resi}|${sku}|${String(ts).slice(0, 16)}`;
    const isDup = existingScanKeys.has(dupKey);
    if (skipDup && isDup) {
      skipCount++;
    } else {
      const payload = {
        Timestamp: ts || nowIso,
        PIC: pic,
        Ekspedisi_Scan: exp,
        Resi: resi,
        SKU_Scan: sku,
        Status_Validasi: status,
        Keterangan_Error: ketError || null,
        Last_Edited: lastEdited || null,
        Titipan_Date: titipanDate || null,
        PT_CV: ptCv || null
      };
      const scanId = pickImportCol(row, ["Scan_ID", "scan_id"]);
      if (scanId) payload.Scan_ID = scanId;
      importScanFinalRows.push(payload);
    }

    if (idx < 50) {
      const badge = (skipDup && isDup)
        ? `<span class="bg-amber-100 text-amber-800 px-1.5 py-0.5 rounded font-bold">SKIP (Duplikat)</span>`
        : `<span class="bg-emerald-100 text-emerald-800 px-1.5 py-0.5 rounded font-bold">IMPORT</span>`;
      previewHtml.push(`
        <tr class="${(skipDup && isDup) ? 'opacity-50 bg-amber-50/40' : ''}">
          <td class="p-2 font-mono font-bold">${resi}</td>
          <td class="p-2 font-mono">${sku}</td>
          <td class="p-2">${exp}</td>
          <td class="p-2 font-bold">${status}</td>
          <td class="p-2">${ptCv || '-'}</td>
          <td class="p-2">${pic}<div class="text-[9px] text-slate-400">${String(ts).slice(0, 16)}</div></td>
          <td class="p-2">${badge}</td>
        </tr>
      `);
    }
  });

  document.getElementById("impCntTotal").textContent = importScanRawRows.length;
  document.getElementById("impCntReady").textContent = importScanFinalRows.length;
  document.getElementById("impCntSkip").textContent = skipCount;
  document.getElementById("importScanPreviewBody").innerHTML = previewHtml.join("");
  document.getElementById("importScanSummary")?.classList.remove("hidden");
  document.getElementById("importScanPreviewWrap")?.classList.remove("hidden");
  const btn = document.getElementById("btnExecuteImportScan");
  if (btn) btn.disabled = importScanFinalRows.length === 0;
}

async function executeImportScanToSupabase() {
  if (!importScanFinalRows.length) return;
  const tableName = (document.getElementById("importScanTableName")?.value || "Scan_Logs").trim();
  const statusEl = document.getElementById("importScanStatusMsg");
  const btn = document.getElementById("btnExecuteImportScan");

  const sb = (typeof window !== "undefined" && window.sb)
    || (typeof supabaseClient !== "undefined" && supabaseClient)
    || (typeof _supabase !== "undefined" && _supabase)
    || (typeof sbClient !== "undefined" && sbClient)
    || (typeof supabase !== "undefined" && typeof supabase.from === "function" ? supabase : null);

  if (!sb) {
    alert("Koneksi Supabase tidak ditemukan. Pastikan config.js sudah mendefinisikan client Supabase.");
    return;
  }

  if (btn) btn.disabled = true;
  if (statusEl) statusEl.textContent = `Menyiapkan ${importScanFinalRows.length} baris untuk "${tableName}"...`;

  try {
    // Pastikan setiap baris punya Scan_ID unik (anti duplicate key Scan_Logs_pkey)
    const nowMs = Date.now();
    const preparedRows = importScanFinalRows.map((row, idx) => ({
      ...row,
      Scan_ID: row.Scan_ID || `SCN-${nowMs}-${idx}-${Math.floor(1000 + Math.random() * 9000)}`
    }));

    const chunkSize = 100;
    for (let i = 0; i < preparedRows.length; i += chunkSize) {
      const chunk = preparedRows.slice(i, i + chunkSize);
      const { error } = await sb
        .from(tableName)
        .upsert(chunk, { onConflict: "Scan_ID" });
      if (error) throw error;
      if (statusEl) {
        statusEl.textContent = `Tersimpan ${Math.min(i + chunkSize, preparedRows.length)} / ${preparedRows.length}...`;
      }
    }

    if (statusEl) statusEl.textContent = `Berhasil mengimpor ${preparedRows.length} data scan!`;
    if (typeof loadDashboard === "function") await loadDashboard(true);
    if (typeof showFloatingToast === "function") {
      showFloatingToast({
        type: "upload_success",
        title: "Import Scan Berhasil",
        message: `${preparedRows.length} baris scan masuk ke ${tableName}.`,
        duration: 4
      });
    }
    setTimeout(() => closeImportScanModal(), 800);
  } catch (err) {
    console.error("[Import Scan Error]", err);
    if (statusEl) statusEl.textContent = "Gagal import ke Supabase: " + (err.message || err);
    if (btn) btn.disabled = false;
  }
}
