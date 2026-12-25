// =====================================================================
// MODUL IMPORT DATA SCAN (EXCEL / CSV -> SUPABASE + AUTO MATCH)
// Kolom Supabase: Scan_ID, Timestamp, PIC, Ekspedisi_Scan, Resi,
//                 SKU_Scan, Status_Validasi, Keterangan_Error,
//                 Last_Edited, Titipan_Date, PT_CV
// =====================================================================

let importScanRawRows = [];
let importScanFinalRows = [];

function getImportSupabaseClient() {
  return (typeof window !== "undefined" && window.sb)
    || (typeof supabaseClient !== "undefined" && supabaseClient)
    || (typeof _supabase !== "undefined" && _supabase)
    || (typeof sbClient !== "undefined" && sbClient)
    || (typeof supabase !== "undefined" && typeof supabase.from === "function" ? supabase : null);
}

function normalizeImportSkuCanon(skuStr) {
  if (typeof normalizeSkuCanonical === "function") {
    return normalizeSkuCanonical(skuStr);
  }
  const clean = String(skuStr || "").trim().toUpperCase().replace(/\s+/g, "");
  if (!clean) return "";
  const tokens = clean.match(/[A-Z]+\d+/g);
  if (tokens && tokens.join("") === clean) {
    return tokens.slice().sort().join("");
  }
  return clean;
}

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
  const recalc = document.getElementById("chkImportRecalcStatus")?.checked !== false;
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
    const sku = String(s.SKU_Scan || s.sku_scan || s.scanned_sku || s.sku || "").trim().toUpperCase();
    if (r && sku) existingScanKeys.add(`${r}|${sku}`);
  });

  let skipCount = 0;
  importScanFinalRows = [];
  const previewHtml = [];

  importScanRawRows.forEach((row, idx) => {
    const resi = pickImportCol(row, ["Resi", "No. Resi", "No Resi", "no_resi"]).toUpperCase();
    const sku = pickImportCol(row, ["SKU_Scan", "SKU Scan", "sku_scan", "SKU Normalisasi", "SKU"]).toUpperCase();
    const exp = pickImportCol(row, ["Ekspedisi_Scan", "Ekspedisi Scan", "ekspedisi_scan", "Ekspedisi"]).toUpperCase();
    const pic = pickImportCol(row, ["PIC", "PIC Scan", "pic", "nama_pic", "username"], defaultPic);
    const ts = pickImportCol(row, ["Timestamp", "Waktu Scan", "waktu_scan", "created_at"], nowIso);
    const ptCv = pickImportCol(row, ["PT_CV", "PT / CV", "pt_cv"]).toUpperCase();
    const titipanDate = pickImportCol(row, ["Titipan_Date", "Titipan Date", "titipan_date"]);
    let status = pickImportCol(row, ["Status_Validasi", "Status", "status_scan"], "BENAR").toUpperCase();
    let ketError = pickImportCol(row, ["Keterangan_Error", "Keterangan Error", "keterangan_error"]);
    const lastEdited = pickImportCol(row, ["Last_Edited", "Last Edited", "last_edited"]);
    const scanId = pickImportCol(row, ["Scan_ID", "scan_id"]);

    // Normalisasi status KLOP -> BENAR agar terbaca di dashboard config.js
    if (status === "KLOP") status = "BENAR";

    if (recalc) {
      const ord = orderMap.get(resi);
      if (!ord) {
        status = "BLM_INPUT";
        ketError = "Resi belum diinput oleh Admin";
      } else {
        const ordSku = String(ord.sku_normalized || ord.sku || "").trim().toUpperCase();
        const ordExp = String(ord.ekspedisi_group || ord.ekspedisi || "").trim().toUpperCase();

        if (normalizeImportSkuCanon(sku) === normalizeImportSkuCanon(ordSku)) {
          // Resi benar & SKU benar -> tetap BENAR meski beda ekspedisi
          status = "BENAR";
          ketError = (exp && ordExp && !ordExp.includes(exp) && !exp.includes(ordExp))
            ? `BEDA EKSPEDISI: Scan ${exp} vs Order ${ordExp}`
            : "";
        } else {
          // Resi benar tapi SKU beda -> SALAH
          status = "SALAH";
          ketError = `Salah SKU. Seharusnya: ${ordSku}`;
        }
      }
    }

    const dupKey = `${resi}|${sku}`;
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
        Keterangan_Error: ketError || "",
        Last_Edited: lastEdited || null,
        Titipan_Date: titipanDate || "",
        PT_CV: ptCv || ""
      };
      if (scanId) payload.Scan_ID = scanId;
      importScanFinalRows.push(payload);
    }

    if (idx < 50) {
      const badge = (skipDup && isDup)
        ? `<span class="bg-amber-100 text-amber-800 px-1.5 py-0.5 rounded font-bold">SKIP (Duplikat)</span>`
        : `<span class="bg-emerald-100 text-emerald-800 px-1.5 py-0.5 rounded font-bold">IMPORT</span>`;

      const statusBadge = status === "BENAR"
        ? (ketError
            ? `<span class="text-amber-600 font-bold" title="${ketError}">KLOP (Beda Exp)</span>`
            : `<span class="text-emerald-600 font-bold">KLOP</span>`)
        : status === "SALAH"
          ? `<span class="text-rose-600 font-bold" title="${ketError}">SALAH</span>`
          : `<span class="text-slate-500 font-bold">BLM_INPUT</span>`;

      previewHtml.push(`
        <tr class="${(skipDup && isDup) ? 'opacity-50 bg-amber-50/40' : ''}">
          <td class="p-2 font-mono font-bold">${resi}</td>
          <td class="p-2 font-mono">${sku}</td>
          <td class="p-2">${exp || '-'}</td>
          <td class="p-2">${statusBadge}</td>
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
  const defaultPic = document.getElementById("adminHeaderNama")?.textContent?.trim() || "Admin";

  if (btn) btn.disabled = true;
  if (statusEl) statusEl.textContent = `Mengirim & mencocokkan ${importScanFinalRows.length} baris ke "${tableName}"...`;

  try {
    // Prioritas 1: Gunakan submit_scan_batch di config.js (auto-match live ke Master_Orders + anti Scan_Logs_pkey)
    if (typeof callGasApi === "function" && tableName === "Scan_Logs") {
      const batchPayload = importScanFinalRows.map(r => ({
        resi: r.Resi,
        sku_scan: r.SKU_Scan,
        ekspedisi_scan: r.Ekspedisi_Scan,
        pic: r.PIC || defaultPic,
        pt_cv: r.PT_CV || ""
      }));

      const res = await callGasApi({
        action: "submit_scan_batch",
        pic: defaultPic,
        scans: batchPayload
      });

      if (!res || res.status !== "ok") {
        throw new Error((res && res.message) || "Gagal menyimpan & mencocokkan batch scan.");
      }

      if (statusEl) statusEl.textContent = res.message || `Berhasil mengimpor & mencocokkan ${importScanFinalRows.length} data scan!`;
      if (typeof loadDashboard === "function") await loadDashboard(true);
      if (typeof showFloatingToast === "function") {
        showFloatingToast({
          type: "upload_success",
          title: "Import & Pencocokan Berhasil",
          message: res.message || `${importScanFinalRows.length} baris scan masuk & dicocokkan ke Master_Orders.`,
          duration: 4
        });
      }
      setTimeout(() => closeImportScanModal(), 800);
      return;
    }

    // Fallback: Upsert langsung ke Supabase jika nama tabel kustom / callGasApi tidak tersedia
    const sb = getImportSupabaseClient();
    if (!sb) {
      alert("Koneksi Supabase tidak ditemukan. Pastikan config.js sudah mendefinisikan client Supabase.");
      if (btn) btn.disabled = false;
      return;
    }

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

// =====================================================================
// COCOKKAN ULANG SEMUA DATA SCAN DI SUPABASE DENGAN MASTER_ORDERS
// Langsung membaca tabel Supabase (tanpa bergantung cache dashboard).
// Aturan: Resi + SKU sama = BENAR (tetap KLOP walau beda ekspedisi),
//         Resi sama + SKU beda = SALAH, Resi belum ada = BLM_INPUT.
// =====================================================================
async function rematchExistingScansWithOrders() {
  const tableName = (document.getElementById("importScanTableName")?.value || "Scan_Logs").trim();
  const statusEl = document.getElementById("importScanStatusMsg");
  const sb = getImportSupabaseClient();

  if (!sb) {
    alert("Koneksi Supabase tidak ditemukan. Pastikan config.js sudah mendefinisikan client Supabase.");
    return;
  }

  if (statusEl) statusEl.textContent = `Membaca data langsung dari "${tableName}" & "Master_Orders"...`;

  try {
    // 1. Ambil langsung dari Supabase agar Scan_ID & kolom asli pasti ada
    const [{ data: dbScans, error: scanErr }, { data: dbOrders, error: ordErr }] = await Promise.all([
      sb.from(tableName).select("Scan_ID, Resi, SKU_Scan, Ekspedisi_Scan, Status_Validasi, Keterangan_Error"),
      sb.from("Master_Orders").select("*")
    ]);

    if (scanErr) throw scanErr;
    if (ordErr) throw ordErr;

    const scans = Array.isArray(dbScans) ? dbScans : [];
    const orders = Array.isArray(dbOrders) ? dbOrders : [];

    if (!scans.length) {
      if (statusEl) statusEl.textContent = `Tabel "${tableName}" kosong (0 baris).`;
      return;
    }

    // 2. Bangun map resi -> order (mendukung berbagai variasi nama kolom Master_Orders)
    const orderMap = new Map();
    orders.forEach(o => {
      const r = String(o.Resi || o.No_Resi || o.no_resi || o.resi || "").trim().toUpperCase();
      if (r) orderMap.set(r, o);
    });

    const nowIso = new Date().toISOString();
    const updates = [];
    let cntBenar = 0;
    let cntSalah = 0;
    let cntBlmInput = 0;

    scans.forEach(s => {
      const scanId = s.Scan_ID;
      if (!scanId) return;

      const resi = String(s.Resi || "").trim().toUpperCase();
      const sku = String(s.SKU_Scan || "").trim().toUpperCase();
      const exp = String(s.Ekspedisi_Scan || "").trim().toUpperCase();

      const oldStatusRaw = String(s.Status_Validasi || "").trim().toUpperCase();
      const oldStatus = oldStatusRaw === "KLOP" ? "BENAR" : oldStatusRaw;
      const oldKet = String(s.Keterangan_Error || "").trim();

      let newStatus = "BLM_INPUT";
      let newKet = "Resi belum diinput oleh Admin";

      const ord = orderMap.get(resi);
      if (ord) {
        const ordSku = String(
          ord.SKU_Normalized || ord.sku_normalized || ord.SKU || ord.sku || ""
        ).trim().toUpperCase();
        const ordExp = String(
          ord.Ekspedisi_Group || ord.ekspedisi_group || ord.Ekspedisi || ord.ekspedisi || ""
        ).trim().toUpperCase();

        if (normalizeImportSkuCanon(sku) === normalizeImportSkuCanon(ordSku)) {
          newStatus = "BENAR";
          newKet = (exp && ordExp && !ordExp.includes(exp) && !exp.includes(ordExp))
            ? `BEDA EKSPEDISI: Scan ${exp} vs Order ${ordExp}`
            : "";
          cntBenar++;
        } else {
          newStatus = "SALAH";
          newKet = `Salah SKU. Seharusnya: ${ordSku}`;
          cntSalah++;
        }
      } else {
        cntBlmInput++;
      }

      if (newStatus !== oldStatus || newKet !== oldKet) {
        updates.push({
          Scan_ID: scanId,
          Status_Validasi: newStatus,
          Keterangan_Error: newKet,
          Last_Edited: nowIso
        });
      }
    });

    if (!updates.length) {
      const msg = `Dicek ${scans.length} baris di ${tableName} & ${orders.length} order -> sudah sesuai (BENAR: ${cntBenar}, SALAH: ${cntSalah}, BLM_INPUT: ${cntBlmInput}).`;
      if (statusEl) statusEl.textContent = msg;
      return;
    }

    // 3. Update per batch 20 baris ke Supabase
    const batchSize = 20;
    for (let i = 0; i < updates.length; i += batchSize) {
      const batch = updates.slice(i, i + batchSize);
      const results = await Promise.all(
        batch.map(item =>
          sb.from(tableName)
            .update({
              Status_Validasi: item.Status_Validasi,
              Keterangan_Error: item.Keterangan_Error,
              Last_Edited: item.Last_Edited
            })
            .eq("Scan_ID", item.Scan_ID)
        )
      );
      const failed = results.find(r => r && r.error);
      if (failed) throw failed.error;

      if (statusEl) {
        statusEl.textContent = `Mencocokkan ulang ${Math.min(i + batchSize, updates.length)} / ${updates.length}...`;
      }
    }

    const summaryMsg = `Berhasil update ${updates.length} dari ${scans.length} baris (BENAR: ${cntBenar}, SALAH: ${cntSalah}, BLM_INPUT: ${cntBlmInput}).`;
    if (statusEl) statusEl.textContent = summaryMsg;
    if (typeof loadDashboard === "function") await loadDashboard(true);
    if (typeof showFloatingToast === "function") {
      showFloatingToast({
        type: "upload_success",
        title: "Cocokkan Ulang Selesai",
        message: summaryMsg,
        duration: 5
      });
    }
  } catch (err) {
    console.error("[Rematch Scan Error]", err);
    if (statusEl) statusEl.textContent = "Gagal mencocokkan ulang: " + (err.message || err);
  }
}
