// ============================================================================
// KONFIGURASI SUPABASE POSTGRESQL, REALTIME & ENGINE NORMALISASI SKU (v9.5)
// ============================================================================
const SUPABASE_URL = "https://ldlvsoppfiinpwchycfb.supabase.co";
const SUPABASE_KEY = "sb_publishable_R-E5CGtY_mFEtF-NDfPuLg_mbFMBjPV";

// Inisialisasi Client Supabase (otomatis mendeteksi CDN @supabase/supabase-js@2)
// Inisialisasi Client Supabase (otomatis mendeteksi CDN @supabase/supabase-js@2)
const sb = (typeof window !== "undefined" && window.supabase && typeof window.supabase.createClient === "function")
  ? window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY)
  : null;

// Expose ke global window agar terbaca oleh script lain (termasuk import hasil scan)
if (typeof window !== "undefined" && sb) {
  window.sb = sb;
  window.supabaseClient = sb;
}

// ============================================================================
// HELPER CHUNKING SUPABASE (ANTI "Warp: Request headers too large")
// ============================================================================
async function sbDeleteInChunks(tableName, columnName, values, chunkSize = 500) {
  let totalDeleted = 0;
  for (let i = 0; i < values.length; i += chunkSize) {
    const chunk = values.slice(i, i + chunkSize);
    const { data: deletedRows, error } = await sb
      .from(tableName)
      .delete()
      .in(columnName, chunk)
      .select(columnName);
    if (error) throw error;
    totalDeleted += deletedRows ? deletedRows.length : 0;
  }
  return totalDeleted;
}

async function sbUpdateInChunks(tableName, columnName, values, updatePayload, chunkSize = 80) {
  for (let i = 0; i < values.length; i += chunkSize) {
    const chunk = values.slice(i, i + chunkSize);
    const { error } = await sb
      .from(tableName)
      .update(updatePayload)
      .in(columnName, chunk);
    if (error) throw error;
  }
}

// ============================================================================
// HELPER NORMALISASI & FORMATTER BACKEND
// ============================================================================
function normalizeSkuCanonical(skuStr) {
  const clean = String(skuStr || "").trim().toUpperCase().replace(/\s+/g, "");
  if (!clean) return "";
  const tokens = clean.match(/[A-Z]+\d+/g);
  if (tokens && tokens.join("") === clean) {
    return tokens.slice().sort().join("");
  }
  return clean;
}

function parseSkuItemsBreakdown(skuStr, skuUtamaList = []) {
  const clean = String(skuStr || "").trim().toUpperCase().replace(/\s+/g, "");
  const map = {};
  if (!clean || clean === "-") return map;

  // Prioritaskan Kamus SKU Utama Gudang (HL100 -> HL50 -> HL10 -> HL, dll.)
  // sehingga HL104 terbaca sebagai HL10 = 4 (bukan HL = 104)
  const sourceUtama = (Array.isArray(skuUtamaList) && skuUtamaList.length > 0)
    ? skuUtamaList
    : (typeof window !== "undefined" && Array.isArray(window.skuUtamaList) ? window.skuUtamaList : []);

  const sortedUtama = [...sourceUtama]
    .map(u => String(u.kode || u.Kode_SKU || "").trim().toUpperCase().replace(/\s+/g, ""))
    .filter(Boolean)
    .sort((a, b) => b.length - a.length);

  if (sortedUtama.length > 0) {
    let remaining = clean;
    for (const kode of sortedUtama) {
      const escaped = kode.replace(/[-\/\\^$*+?.()|[\]{}]/g, "\\$&");
      const rx = new RegExp(`${escaped}(\\d*)(?![A-Z])`, "g");
      let m;
      let matched = false;
      while ((m = rx.exec(remaining)) !== null) {
        matched = true;
        const qty = m[1] ? (parseInt(m[1], 10) || 1) : 1;
        map[kode] = (map[kode] || 0) + qty;
      }
      if (matched) {
        remaining = remaining.replace(rx, "|");
      }
    }
    const leftover = remaining.replace(/\|/g, "").trim();
    if (!leftover && Object.keys(map).length > 0) {
      return map;
    }
  }

  // Fallback untuk kode di luar SKU Utama
  const tokens = clean.match(/([A-Z]+)(\d*)/g);
  if (tokens && tokens.join("") === clean) {
    tokens.forEach(tok => {
      const m = tok.match(/^([A-Z]+)(\d*)$/);
      if (m) {
        const code = m[1];
        const qty = m[2] ? (parseInt(m[2], 10) || 1) : 1;
        map[code] = (map[code] || 0) + qty;
      }
    });
  } else {
    map[clean] = (map[clean] || 0) + 1;
  }
  return map;
}

function resolveCrosscheckExpeditionLabel(expGroup, expRaw, sumber) {
  const grp = String(expGroup || "LAINNYA").trim().toUpperCase();
  const raw = String(expRaw || "").trim().toUpperCase();
  const src = String(sumber || "").trim().toUpperCase();

  if (grp === "J&T" || raw.includes("J&T") || raw.includes("JNT")) {
    if (src.includes("TIKTOK") || raw.includes("TIKTOK") || raw.includes("TOKOPEDIA")) {
      return "J&T TIKTOK";
    }
    return "J&T";
  }
  if (grp === "SPX" && (src.includes("TIKTOK") || raw.includes("TIKTOK"))) {
    return "SPX TIKTOK";
  }
  return grp;
}

function mapEkspedisiBackend(rawExp, expMapObj) {
  const clean = String(rawExp || "").trim().toUpperCase();
  if (!clean) return "LAINNYA";
  if (expMapObj && expMapObj[clean]) return expMapObj[clean];

  // 1. Cek INSTAN & SAMEDAY paling atas agar tidak tertangkap ANTERAJA / SHOPEE
  if (
    clean.includes("GRAB") ||
    clean.includes("GOSEND") ||
    clean.includes("GOJEK") ||
    clean.includes("SAMEDAY") ||
    clean.includes("INSTAN") ||
    clean.includes("INSTANT")
  ) {
    return "INSTAN & SAMEDAY";
  }

  // 2. Cek SHOPEE KILAT sebelum SHOPEE / SPX
  if (clean.includes("SHOPEE KILAT") || clean === "KILAT") return "SHOPEE KILAT";

  // 3. Cek J&T TIKTOK sebelum J&T biasa
  if ((clean.includes("J&T") || clean.includes("JNT")) && (clean.includes("TIKTOK") || clean.includes("TOKOPEDIA"))) {
    return "J&T TIKTOK";
  }

  // 4. Cek kurir spesifik lain sebelum SHOPEE / SPX
  if (clean.includes("ANTERAJA")) return "ANTERAJA";
  if (clean.includes("J&T") || clean.includes("JNT")) return "J&T";
  if (clean.includes("GTL") || clean.includes("GOTO")) return "GTL";
  if (clean.includes("NINJA")) return "NINJA";
  if (clean.includes("SICEPAT")) return "SICEPAT";
  if (clean.includes("IDX") || clean.includes("ID EXPRESS") || clean.includes("IDEXPRESS") || clean.includes("SHOPEEIDX") || clean.includes("SHOPEEIDXPRESS")) return "IDX";

  // 5. Terakhir baru SPX / SHOPEE
  if (clean.includes("SPX") || clean.includes("SHOPEE") || clean.includes("SHOPEEXPRESS") || clean.includes("SHOPEXPRESS")) {
    return "SPX";
  }

  return clean;
}

function getTodayJakartaYMD() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).format(new Date());
}

function extractDateOnlyStr(val) {
  if (!val) return "";
  if (val instanceof Date && !isNaN(val.getTime())) {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Jakarta",
      year: "numeric",
      month: "2-digit",
      day: "2-digit"
    }).format(val);
  }
  const s = String(val).trim();
  const m1 = s.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
  if (m1) return `${m1[3]}-${m1[2]}-${m1[1]}`;
  const m2 = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m2) {
    if (s.includes("T")) {
      const d = new Date(s);
      if (!isNaN(d.getTime())) {
        return new Intl.DateTimeFormat("en-CA", {
          timeZone: "Asia/Jakarta",
          year: "numeric",
          month: "2-digit",
          day: "2-digit"
        }).format(d);
      }
    }
    return `${m2[1]}-${m2[2]}-${m2[3]}`;
  }
  return "";
}

function formatShortJakartaTime(val) {
  if (!val) return "-";
  const d = (val instanceof Date) ? val : new Date(val);
  if (isNaN(d.getTime())) return String(val).trim();
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Jakarta",
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false
  }).formatToParts(d);
  const p = {};
  parts.forEach(item => { p[item.type] = item.value; });
  return `${p.day}/${p.month} ${p.hour}:${p.minute}`;
}

function cleanPtCvDbValue(val) {
  const s = String(val || "").trim().toUpperCase();
  return (!s || s === "-" || s === "KOSONG" || s === "NULL" || s === "UNDEFINED") ? "" : s;
}

function isGenericScannerExpedition(expStr) {
  const s = String(expStr || "").trim().toUpperCase();
  return !s || s === "-" || s === "LAINNYA" || s === "LAIN-LAIN" || s === "LAIN LAIN";
}

// ============================================================================
// HELPER SUPABASE REALTIME WEBSOCKET (INSTAN < 0.5 DETIK)
// ============================================================================
let wmsRealtimeChannel = null;

function subscribeWmsRealtime(onChangeCallback, onStatusCallback) {
  if (!sb || typeof onChangeCallback !== "function") return null;

  if (wmsRealtimeChannel) {
    try { sb.removeChannel(wmsRealtimeChannel); } catch (e) {}
    wmsRealtimeChannel = null;
  }

  let debounceTimer = null;
  const triggerDebounced = (payload) => {
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      onChangeCallback(payload);
    }, 350);
  };

  wmsRealtimeChannel = sb
    .channel("wms-live-sync-v9")
    .on("postgres_changes", { event: "*", schema: "public", table: "Master_Orders" }, triggerDebounced)
    .on("postgres_changes", { event: "*", schema: "public", table: "Scan_Logs" }, triggerDebounced)
    .on("postgres_changes", { event: "*", schema: "public", table: "Master_SKU_Utama" }, triggerDebounced)
    .on("postgres_changes", { event: "*", schema: "public", table: "PT_CV_Map" }, triggerDebounced)
    .on("postgres_changes", { event: "*", schema: "public", table: "Scanner_Config" }, triggerDebounced)
    .subscribe((status) => {
      if (typeof onStatusCallback === "function") {
        onStatusCallback(status);
      }
    });

  return wmsRealtimeChannel;
}

// ============================================================================
// ADAPTER UTAMA: callGasApi(payload) -> LANGSUNG KE SUPABASE
// ============================================================================
async function callGasApi(payload) {
  if (!sb) {
    throw new Error("Library Supabase belum dimuat. Pastikan tag <script src='https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2'></script> sudah dipasang di HTML.");
  }

  const action = String((payload && payload.action) || "").trim();

  try {
    switch (action) {
      case "login":
      case "login_user":
        return await sbHandleLogin(payload);
      case "register":
      case "register_user":
        return await sbHandleRegister(payload);
      case "get_init_data":
        return await sbHandleGetInitData();
      case "save_scanner_sku_list":
        return await sbHandleSaveScannerSkuList(payload);
      case "save_orders":
        return await sbHandleSaveOrders(payload);
      case "submit_scan":
        return await sbHandleSubmitScan(payload);
      case "submit_scan_batch":
        return await sbHandleSubmitScanBatch(payload);
      case "get_dashboard":
      case "get_dashboard_data":
        return await sbHandleGetDashboard();
      case "update_order_item":
        return await sbHandleUpdateOrderItem(payload);
      case "update_scan_item":
        return await sbHandleUpdateScanItem(payload);
      case "mark_titipan_besok":
        return await sbHandleMarkTitipanBesok(payload);
      case "delete_filtered_records":
        return await sbHandleDeleteRecords(payload);
      case "manage_sku":
        return await sbHandleManageSku(payload);
      case "manage_ptcv":
        return await sbHandleManagePtCv(payload);
      case "bulk_upload_alias":
        return await sbHandleBulkUploadAlias(payload);
      case "get_tutup_buku_candidates":
        return await sbHandleGetTutupBukuCandidates();
      case "execute_daily_reset":
        return await sbHandleExecuteDailyReset(payload);
      default:
        return { status: "error", message: "Action tidak dikenali: " + action };
    }
  } catch (err) {
    console.error("[Supabase WMS Error]", action, err);
    return {
      status: "error",
      message: "Database Error: " + (err.message || String(err))
    };
  }
}

// ----------------------------------------------------------------------------
// 1. AUTHENTICATION (Users)
// ----------------------------------------------------------------------------
async function sbHandleLogin(data) {
  const usernameInput = String(data.username || "").trim().toLowerCase();
  const passwordInput = String(data.password || "").trim();
  if (!usernameInput || !passwordInput) {
    return { status: "error", message: "Username dan password wajib diisi." };
  }

  const { data: users, error } = await sb.from("Users").select("*");
  if (error) return { status: "error", message: "Query Error: " + error.message };
  if (!users || users.length === 0) {
    return { status: "error", message: "Data pengguna tidak ditemukan di database." };
  }

  const matched = users.find(u => String(u.Username || u.username || "").trim().toLowerCase() === usernameInput);
  if (!matched) return { status: "error", message: "Username atau password salah." };

  const dbPass = String(matched.Password || matched.password || "").trim();
  if (dbPass !== passwordInput) return { status: "error", message: "Username atau password salah." };

  const namaPic = String(matched.Nama_PIC || matched.nama_pic || matched.Username || matched.username).trim();
  const role = String(matched.Role || matched.role || "SCANNER").trim().toUpperCase();

  return {
    status: "ok",
    user: {
      user_id: String(matched.User_ID || matched.user_id || ""),
      username: String(matched.Username || matched.username || "").trim().toLowerCase(),
      nama: namaPic,
      nama_pic: namaPic,
      role: role
    }
  };
}

async function sbHandleRegister(data) {
  let username = String(data.username || "").trim().toLowerCase();
  const password = String(data.password || "").trim();

  if (!username) {
    return { status: "error", message: "Username wajib diisi." };
  }

  if (!username.includes("@")) {
    username = username + "@nsr.com";
  } else if (!username.endsWith("@nsr.com")) {
    return { status: "error", message: "Username wajib menggunakan domain @nsr.com" };
  }

  const baseName = username.split("@")[0];
  if (baseName.length < 3) {
    return { status: "error", message: "Nama username minimal 3 karakter." };
  }
  if (password.length < 4) {
    return { status: "error", message: "Password minimal 4 karakter." };
  }

  const nama = String(data.nama || data.nama_pic || "").trim() || (baseName.charAt(0).toUpperCase() + baseName.slice(1));

  const { data: existing, error: checkErr } = await sb
    .from("Users")
    .select("Username")
    .ilike("Username", username)
    .limit(1);

  if (checkErr) throw checkErr;
  if (existing && existing.length > 0) {
    return { status: "error", message: `Username "${username}" sudah terdaftar. Silakan gunakan tab Masuk.` };
  }

  const newId = "USR-" + Date.now().toString().slice(-6);
  const { error: insertErr } = await sb.from("Users").insert([{
    User_ID: newId,
    Username: username,
    Password: password,
    Nama_PIC: nama,
    Role: "SCANNER",
    Created_At: new Date().toISOString()
  }]);

  if (insertErr) throw insertErr;

  return {
    status: "ok",
    message: "Akun scanner berhasil dibuat!",
    user: {
      user_id: newId,
      username: username,
      nama: nama,
      nama_pic: nama,
      role: "SCANNER"
    }
  };
}

// ----------------------------------------------------------------------------
// 2. GET INIT DATA & SIMPAN MASTER LIST SKU SCANNER (ADMIN ONLY)
// ----------------------------------------------------------------------------
async function sbHandleGetInitData() {
  const [resUtama, resAlias, resExp, resPtCv, resScannerCfg] = await Promise.all([
    sb.from("Master_SKU_Utama").select("*").order("Urutan", { ascending: true }),
    sb.from("Master_SKU_Alias").select("*"),
    sb.from("Master_Ekspedisi").select("*"),
    sb.from("PT_CV_Map").select("*").order("Id", { ascending: true }),
    sb.from("Scanner_Config").select("Config_Value").eq("Config_Key", "SCANNER_SKU_LIST").maybeSingle()
  ]);

  if (resUtama.error) throw resUtama.error;
  if (resAlias.error) throw resAlias.error;
  if (resExp.error) throw resExp.error;
  if (resPtCv.error) throw resPtCv.error;

  const sku_utama = (resUtama.data || []).map((r, idx) => ({
    kode: String(r.Kode_SKU || "").trim().toUpperCase(),
    nama: String(r.Nama_Produk || r.Kode_SKU || "").trim(),
    fast: Boolean(r.Fast_Moving),
    urutan: parseInt(r.Urutan, 10) || (idx + 1)
  })).filter(x => x.kode);

  const sku_alias = (resAlias.data || []).map(r => ({
    mentah: String(r.Kode_Mentah || "").trim().toUpperCase(),
    hasil: String(r.Hasil_Terjemahan || "").trim().toUpperCase()
  })).filter(x => x.mentah && x.hasil);

  const exp_map = {};
  (resExp.data || []).forEach(r => {
    const raw = String(r.Nama_Raw || "").trim().toUpperCase();
    const grp = String(r.Group_Ekspedisi || "").trim().toUpperCase();
    if (raw && grp) exp_map[raw] = grp;
  });

  const ptcv_list = (resPtCv.data || []).map(r => {
    const kode = String(r.Kode_PTCV || "").trim().toUpperCase();
    const nama = String(r.Nama_Perusahaan || "").trim();
    const kategori = String(r.Kategori_Brand || "").trim().toUpperCase();
    const rawProds = String(r.Daftar_Produk || "").trim().toUpperCase();
    const produk = rawProds ? rawProds.split(/[,;\n]+/).map(s => s.trim()).filter(Boolean) : [];
    return { kode, nama, kategori, produk };
  }).filter(x => x.kode);

  let scanner_sku_list = [];
  if (!resScannerCfg.error && resScannerCfg.data && Array.isArray(resScannerCfg.data.Config_Value)) {
    scanner_sku_list = resScannerCfg.data.Config_Value
      .map(s => String(s || "").trim().toUpperCase().replace(/\s+/g, ""))
      .filter(Boolean);
  }

  return { status: "ok", sku_utama, sku_alias, exp_map, ptcv_list, scanner_sku_list };
}

async function sbHandleSaveScannerSkuList(data) {
  const rawList = Array.isArray(data.scanner_sku_list) ? data.scanner_sku_list : [];
  const seen = new Set();
  const cleanList = [];

  rawList.forEach(item => {
    const code = String(item || "").trim().toUpperCase().replace(/\s+/g, "");
    if (!code || seen.has(code)) return;
    seen.add(code);
    cleanList.push(code);
  });

  const { error } = await sb
    .from("Scanner_Config")
    .upsert([{
      Config_Key: "SCANNER_SKU_LIST",
      Config_Value: cleanList,
      Updated_By: String(data.updated_by || "admin").trim(),
      Updated_At: new Date().toISOString()
    }], { onConflict: "Config_Key" });

  if (error) throw error;

  return {
    status: "ok",
    message: `Daftar ${cleanList.length} SKU scanner berhasil disimpan ke server.`,
    scanner_sku_list: cleanList
  };
}

// ----------------------------------------------------------------------------
// 3. SIMPAN ORDER DARI PARSER & RE-VALIDASI LOG SCAN
// ----------------------------------------------------------------------------
async function sbHandleSaveOrders(data) {
  const orders = Array.isArray(data.orders) ? data.orders : [];
  if (!orders.length) return { status: "error", message: "Tidak ada data order yang dikirim." };

  const nowIso = new Date().toISOString();
  const dedupMap = new Map();

  orders.forEach(o => {
    const resi = String(o.resi || "").trim().toUpperCase();
    if (!resi) return;

    const ptCvClean = cleanPtCvDbValue(o.pt_cv);
    const ptCv = ptCvClean || "-";
    const skuNorm = String(o.sku_normalized || o.sku || "").trim().toUpperCase();

    dedupMap.set(resi, {
      Timestamp: nowIso,
      Sumber: String(o.sumber || "ANA").trim().toUpperCase(),
      No_Order: String(o.no_order || "-").trim(),
      Resi: resi,
      Ekspedisi_Raw: String(o.ekspedisi_raw || o.ekspedisi || "LAINNYA").trim().toUpperCase(),
      Ekspedisi_Group: String(o.ekspedisi_group || o.ekspedisi || "LAINNYA").trim().toUpperCase(),
      SKU_Normalized: skuNorm,
      Detail_Item_JSON: Array.isArray(o.detail_items) ? o.detail_items : parseSkuItemsBreakdown(skuNorm),
      Total_Pcs: parseInt(o.total_pcs, 10) || 1,
      Kloter: String(o.kloter || "-").trim(),
      PT_CV: ptCv,
      Status_Scan: "BELUM",
      Instan_Status: String(o.instan_status || "").trim().toUpperCase()
    });
  });

  const rowsToUpsert = Array.from(dedupMap.values());
  if (!rowsToUpsert.length) return { status: "error", message: "Tidak ada resi valid." };

  const { error } = await sb
    .from("Master_Orders")
    .upsert(rowsToUpsert, { onConflict: "Resi" });

  if (error) throw error;

  await sbRevalidatePendingScans();

  return {
    status: "ok",
    message: `Berhasil menyimpan & memperbarui ${rowsToUpsert.length} order secara instan.`
  };
}

async function sbRevalidatePendingScans() {
  const { data: pendingScans, error: scanErr } = await sb
    .from("Scan_Logs")
    .select("*")
    .eq("Status_Validasi", "BLM_INPUT");

  if (scanErr || !pendingScans || pendingScans.length === 0) return;

  const resiList = [...new Set(pendingScans.map(s => String(s.Resi || "").trim().toUpperCase()).filter(Boolean))];
  if (!resiList.length) return;

  const { data: matchedOrders, error: ordErr } = await sb
    .from("Master_Orders")
    .select("Resi, Ekspedisi_Group, SKU_Normalized, PT_CV")
    .in("Resi", resiList);

  if (ordErr || !matchedOrders || matchedOrders.length === 0) return;

  const orderMap = {};
  matchedOrders.forEach(o => {
    orderMap[String(o.Resi || "").trim().toUpperCase()] = {
      ekspedisi: String(o.Ekspedisi_Group || "").trim().toUpperCase(),
      sku: String(o.SKU_Normalized || "").trim().toUpperCase(),
      pt_cv: cleanPtCvDbValue(o.PT_CV)
    };
  });

  const updates = [];
  pendingScans.forEach(s => {
    const resi = String(s.Resi || "").trim().toUpperCase();
    const ord = orderMap[resi];
    if (!ord) return;

    const expScan = String(s.Ekspedisi_Scan || "").trim().toUpperCase();
    const skuScan = String(s.SKU_Scan || "").trim().toUpperCase();
    const isSkuMatch = normalizeSkuCanonical(skuScan) === normalizeSkuCanonical(ord.sku);

    let newStatus = "SALAH";
    let newKet = `Salah SKU. Seharusnya: ${ord.sku}`;

    if (isSkuMatch) {
      newStatus = "BENAR";
      newKet = (!isGenericScannerExpedition(expScan) && ord.ekspedisi && expScan !== ord.ekspedisi)
        ? `BEDA EKSPEDISI: Scan ${expScan} vs Order ${ord.ekspedisi}`
        : "";
    }

    const existingScanPt = cleanPtCvDbValue(s.PT_CV);
    const finalPt = ord.pt_cv || existingScanPt || "";

    updates.push(
      sb.from("Scan_Logs")
        .update({
          Status_Validasi: newStatus,
          Keterangan_Error: newKet,
          PT_CV: finalPt
        })
        .eq("Scan_ID", s.Scan_ID)
    );
  });

  if (updates.length) await Promise.all(updates);
}

// ----------------------------------------------------------------------------
// 4. SUBMIT SCAN DARI HP SCANNER (TUNGGAL & BATCH)
// ----------------------------------------------------------------------------
async function sbHandleSubmitScan(data) {
  return await sbHandleSubmitScanBatch({
    pic: data.pic,
    scans: [data]
  });
}

async function sbHandleSubmitScanBatch(data) {
  const scans = Array.isArray(data.scans) ? data.scans : [];
  if (!scans.length) {
    return { status: "error", message: "Daftar scan batch kosong." };
  }

  const resiList = [...new Set(scans.map(s => String(s.resi || "").trim().toUpperCase()).filter(Boolean))];
  const [resExp, resOrders, resExistingScans] = await Promise.all([
    sb.from("Master_Ekspedisi").select("*"),
    sb.from("Master_Orders").select("Resi, Ekspedisi_Group, SKU_Normalized, PT_CV").in("Resi", resiList),
    sb.from("Scan_Logs").select("Scan_ID, Resi, PT_CV").in("Resi", resiList)
  ]);

  const expMap = {};
  (resExp.data || []).forEach(r => {
    const raw = String(r.Nama_Raw || "").trim().toUpperCase();
    const grp = String(r.Group_Ekspedisi || "").trim().toUpperCase();
    if (raw && grp) expMap[raw] = grp;
  });

  const orderMap = {};
  (resOrders.data || []).forEach(o => {
    orderMap[String(o.Resi || "").trim().toUpperCase()] = {
      ekspedisi: String(o.Ekspedisi_Group || "").trim().toUpperCase(),
      sku: String(o.SKU_Normalized || "").trim().toUpperCase(),
      pt_cv: cleanPtCvDbValue(o.PT_CV)
    };
  });

  const existingScanByResi = {};
  (resExistingScans.data || []).forEach(s => {
    existingScanByResi[String(s.Resi || "").trim().toUpperCase()] = {
      scan_id: s.Scan_ID,
      pt_cv: cleanPtCvDbValue(s.PT_CV)
    };
  });

  const nowIso = new Date().toISOString();
  const toInsert = [];
  const toUpdatePromises = [];
  let lastResult = { validation: "BENAR", warning_ekspedisi: false, message: "KLOP / BENAR" };

  scans.forEach((item, idx) => {
    const pic = String(item.pic || data.pic || "scanner@nsr.com").trim().toLowerCase();
    const rawExp = String(item.ekspedisi_scan || item.ekspedisi || "").trim().toUpperCase();
    const ekspedisiScan = mapEkspedisiBackend(rawExp, expMap);
    const resi = String(item.resi || "").trim().toUpperCase();
    const skuScan = String(item.sku_scan || item.sku || "").trim().toUpperCase();

    if (!resi || !skuScan) return;

    const matchedOrder = orderMap[resi] || null;
    let statusValidasi = "BLM_INPUT";
    let ketError = "Resi belum diinput oleh Admin";
    let warningExp = false;

    if (matchedOrder) {
      const isSkuMatch = normalizeSkuCanonical(skuScan) === normalizeSkuCanonical(matchedOrder.sku);
      if (isSkuMatch) {
        statusValidasi = "BENAR";
        if (!isGenericScannerExpedition(ekspedisiScan) && matchedOrder.ekspedisi && ekspedisiScan !== matchedOrder.ekspedisi) {
          ketError = `BEDA EKSPEDISI: Scan ${ekspedisiScan} vs Order ${matchedOrder.ekspedisi}`;
          warningExp = true;
        } else {
          ketError = "";
        }
      } else {
        statusValidasi = "SALAH";
        ketError = `Salah SKU. Seharusnya: ${matchedOrder.sku}`;
      }
    }

    lastResult = {
      validation: statusValidasi,
      warning_ekspedisi: warningExp,
      message: statusValidasi === "BENAR"
        ? (warningExp ? `LOLOS (Warning: ${ketError})` : "KLOP / BENAR")
        : ketError
    };

    const existingScan = existingScanByResi[resi];
    const resolvedPtCv = (matchedOrder && matchedOrder.pt_cv)
      || (existingScan && existingScan.pt_cv)
      || cleanPtCvDbValue(item.pt_cv)
      || "";

    if (existingScan && existingScan.scan_id) {
      toUpdatePromises.push(
        sb.from("Scan_Logs")
          .update({
            Timestamp: nowIso,
            PIC: pic,
            Ekspedisi_Scan: ekspedisiScan,
            SKU_Scan: skuScan,
            Status_Validasi: statusValidasi,
            Keterangan_Error: ketError,
            PT_CV: resolvedPtCv,
            Last_Edited: nowIso
          })
          .eq("Scan_ID", existingScan.scan_id)
      );
    } else {
      const newScanId = `SCN-${Date.now()}-${idx}-${Math.floor(100 + Math.random() * 900)}`;
      toInsert.push({
        Scan_ID: newScanId,
        Timestamp: nowIso,
        PIC: pic,
        Ekspedisi_Scan: ekspedisiScan,
        Resi: resi,
        SKU_Scan: skuScan,
        Status_Validasi: statusValidasi,
        Keterangan_Error: ketError,
        PT_CV: resolvedPtCv,
        Last_Edited: null,
        Titipan_Date: ""
      });
    }
  });

  if (toInsert.length > 0) {
    const { error: insErr } = await sb.from("Scan_Logs").insert(toInsert);
    if (insErr) throw insErr;
  }
  if (toUpdatePromises.length > 0) {
    await Promise.all(toUpdatePromises);
  }

  return {
    status: "ok",
    validation: lastResult.validation,
    warning_ekspedisi: lastResult.warning_ekspedisi,
    message: scans.length === 1
      ? lastResult.message
      : `${toInsert.length + toUpdatePromises.length} dari ${scans.length} resi berhasil divalidasi.`
  };
}

// ----------------------------------------------------------------------------
// 5. TANDAI RESI TITIPAN BESOK
// ----------------------------------------------------------------------------
async function sbHandleMarkTitipanBesok(data) {
  const resiList = Array.isArray(data.resi_list) ? data.resi_list.map(r => String(r).trim().toUpperCase()).filter(Boolean) : [];
  if (!resiList.length) return { status: "error", message: "Pilih minimal 1 resi titipan." };

  const { data: scans, error } = await sb
    .from("Scan_Logs")
    .select("Scan_ID, Timestamp, Resi")
    .in("Resi", resiList);

  if (error) throw error;

  const todayYMD = getTodayJakartaYMD();
  const nowIso = new Date().toISOString();

  const updates = (scans || []).map(s => {
    const scanDateYMD = extractDateOnlyStr(s.Timestamp) || todayYMD;
    return sb.from("Scan_Logs")
      .update({
        Titipan_Date: scanDateYMD,
        Last_Edited: nowIso
      })
      .eq("Scan_ID", s.Scan_ID);
  });

  await Promise.all(updates);

  return {
    status: "ok",
    message: `${updates.length} resi berhasil ditandai sebagai Titipan Besok.`
  };
}

// ----------------------------------------------------------------------------
// 6. GET DASHBOARD
// ----------------------------------------------------------------------------
async function sbHandleGetDashboard() {
  const todayYMD = getTodayJakartaYMD();

  const [resOrders, resScans] = await Promise.all([
    sb.from("Master_Orders").select("*").order("Id", { ascending: true }),
    sb.from("Scan_Logs").select("*").order("Timestamp", { ascending: true })
  ]);

  if (resOrders.error) throw resOrders.error;
  if (resScans.error) throw resScans.error;

  const orders = resOrders.data || [];
  const logs = resScans.data || [];

  const kurirStats = {};
  const initExp = (exp) => {
    const key = String(exp || "LAINNYA").trim().toUpperCase() || "LAINNYA";
    if (!kurirStats[key]) kurirStats[key] = { order: 0, scan_benar: 0 };
    return key;
  };

  let totalOrder = 0;
  let terpenuhi = 0;
  const orderMap = {};

  orders.forEach(r => {
    const resi = String(r.Resi || "").trim().toUpperCase();
    if (!resi) return;

    const tanggalInputStr = formatShortJakartaTime(r.Timestamp);
    const exp = initExp(r.Ekspedisi_Group || r.Ekspedisi_Raw);
    const expRaw = String(r.Ekspedisi_Raw || r.Ekspedisi_Group || "LAINNYA").trim().toUpperCase();
    const sku = String(r.SKU_Normalized || "").trim().toUpperCase();
    const instanFlag = String(r.Instan_Status || "").trim().toUpperCase();

    totalOrder++;
    kurirStats[exp].order++;

    orderMap[resi] = {
      tanggal_input: tanggalInputStr,
      resi: resi,
      no_order: String(r.No_Order || "-"),
      ekspedisi: exp,
      ekspedisi_raw: expRaw,
      ekspedisi_crosscheck: resolveCrosscheckExpeditionLabel(exp, expRaw, r.Sumber),
      sku: sku,
      pcs: Number(r.Total_Pcs) || 1,
      kloter: String(r.Kloter || "-"),
      pt_cv: cleanPtCvDbValue(r.PT_CV) || "-",
      sumber: String(r.Sumber || "-"),
      instan_status: instanFlag,
      scan_result: "BELUM_SCAN",
      is_titipan_past: false,
      titipan_date_dmy: ""
    };
  });

  const errorList = [];
  const scansList = [];
  const titipanPastSummary = { total_resi: 0, by_ekspedisi: {}, by_sku: {}, items: [] };

  logs.forEach((r, idx) => {
    const rowNum = idx + 2;
    const waktuStr = formatShortJakartaTime(r.Timestamp);
    const pic = String(r.PIC || "-");
    const expScan = String(r.Ekspedisi_Scan || "-").trim().toUpperCase();
    const resi = String(r.Resi || "").trim().toUpperCase();
    const skuScan = String(r.SKU_Scan || "-").trim().toUpperCase();
    const status = String(r.Status_Validasi || "").trim().toUpperCase();
    const ket = String(r.Keterangan_Error || "");

    const titipanColYMD = extractDateOnlyStr(r.Titipan_Date);
    const titipanKetMatch = ket.match(/TITIPAN_BESOK:(\d{4}-\d{2}-\d{2})/);
    const titipanOriginYMD = titipanColYMD || (titipanKetMatch ? titipanKetMatch[1] : "");

    const isTitipan = Boolean(titipanOriginYMD) && status !== "BENAR";
    const isTitipanToday = isTitipan && titipanOriginYMD === todayYMD;
    const isTitipanPast = isTitipan && titipanOriginYMD !== todayYMD;
    const titipanDateDMY = titipanOriginYMD
      ? `${titipanOriginYMD.slice(8, 10)}/${titipanOriginYMD.slice(5, 7)}`
      : "";

    if (isTitipanPast) {
      titipanPastSummary.total_resi++;
      titipanPastSummary.by_ekspedisi[expScan] = (titipanPastSummary.by_ekspedisi[expScan] || 0) + 1;
      const breakdown = parseSkuItemsBreakdown(skuScan);
      Object.keys(breakdown).forEach(code => {
        titipanPastSummary.by_sku[code] = (titipanPastSummary.by_sku[code] || 0) + breakdown[code];
      });
      titipanPastSummary.items.push({
        resi: resi,
        sku: skuScan,
        ekspedisi: expScan,
        tanggal: titipanDateDMY
      });
    }

    let expectedSku = "-";
    let kloterVal = "-";
    const ownScanPt = cleanPtCvDbValue(r.PT_CV);
    let ptCvVal = ownScanPt || "-";

    if (orderMap[resi]) {
      expectedSku = orderMap[resi].sku;
      kloterVal = orderMap[resi].kloter;
      const ordPt = cleanPtCvDbValue(orderMap[resi].pt_cv);
      ptCvVal = ordPt || ownScanPt || "-";

      if (isTitipanPast) {
        orderMap[resi].is_titipan_past = true;
        orderMap[resi].titipan_date_dmy = titipanDateDMY;
      }
      if (status === "BENAR") {
        if (orderMap[resi].scan_result !== "KLOP") {
          terpenuhi++;
          kurirStats[orderMap[resi].ekspedisi].scan_benar++;
        }
        orderMap[resi].scan_result = "KLOP";
      } else if (status === "SALAH" && orderMap[resi].scan_result !== "KLOP") {
        orderMap[resi].scan_result = "SALAH";
      }
    }

    scansList.push({
      scan_id: String(r.Scan_ID || `ROW_${rowNum}`),
      row_num: rowNum,
      waktu: waktuStr,
      resi: resi,
      ekspedisi: expScan,
      scanned_sku: skuScan,
      expected_sku: expectedSku,
      status: status,
      pic: pic,
      ket: ket,
      kloter: kloterVal,
      pt_cv: ptCvVal,
      is_titipan: isTitipan,
      is_titipan_today: isTitipanToday,
      is_titipan_past: isTitipanPast,
      titipan_date_dmy: titipanDateDMY,
      is_kilat: expScan.includes("KILAT") || (orderMap[resi] && orderMap[resi].ekspedisi.includes("KILAT"))
    });

    if (status === "SALAH" || status === "BLM_INPUT") {
      errorList.unshift({
        status: status === "SALAH" ? "SALAH SCAN" : (isTitipan ? `TITIPAN (${titipanDateDMY})` : "BLM INPUT"),
        resi: resi,
        sku: skuScan,
        pic: pic,
        scan_id: String(r.Scan_ID || `ROW_${rowNum}`),
        detail: ket
      });
    }
  });

  const ordersList = Object.values(orderMap);
  const persen = totalOrder > 0 ? Math.round((terpenuhi / totalOrder) * 100) : 0;

  return {
    status: "ok",
    today_ymd: todayYMD,
    progress: {
      total: totalOrder,
      terpenuhi: terpenuhi,
      belum: Math.max(0, totalOrder - terpenuhi),
      persen: persen
    },
    kurir: kurirStats,
    errors: errorList.slice(0, 30),
    orders_list: ordersList,
    scans_list: scansList.reverse(),
    titipan_past_summary: titipanPastSummary
  };
}

// ----------------------------------------------------------------------------
// 7. EDIT INPUTAN ORDER & EDIT HASIL SCAN (TERMASUK PT_CV LINTAS PERANGKAT)
// ----------------------------------------------------------------------------
async function sbHandleUpdateOrderItem(data) {
  const oldResi = String(data.old_resi || "").trim().toUpperCase();
  const newResi = String(data.resi || "").trim().toUpperCase();
  const newSku = String(data.sku || "").trim().toUpperCase();
  const newExp = String(data.ekspedisi || "LAINNYA").trim().toUpperCase();
  const newKloter = String(data.kloter || "-").trim();
  const newPtCv = cleanPtCvDbValue(data.pt_cv) || "-";
  const clearInstanFlag = Boolean(data.clear_instan_flag);

  if (!oldResi || !newResi || !newSku) {
    return { status: "error", message: "Resi dan SKU wajib diisi." };
  }

  const breakdown = parseSkuItemsBreakdown(newSku);
  const totalPcs = Object.values(breakdown).reduce((a, b) => a + b, 0) || 1;

  const updatePayload = {
    Resi: newResi,
    Ekspedisi_Group: newExp,
    SKU_Normalized: newSku,
    Detail_Item_JSON: breakdown,
    Total_Pcs: totalPcs,
    Kloter: newKloter,
    PT_CV: newPtCv
  };
  if (clearInstanFlag) {
    updatePayload.Instan_Status = "VERIFIED";
  }

  const { data: updatedRows, error } = await sb
    .from("Master_Orders")
    .update(updatePayload)
    .eq("Resi", oldResi)
    .select("Resi");

  if (error) throw error;
  if (!updatedRows || updatedRows.length === 0) {
    return { status: "error", message: "Data order tidak ditemukan." };
  }

  await sbRevalidateAllScansForResis([oldResi, newResi]);
  return { status: "ok", message: "Order berhasil diperbarui." };
}

async function sbHandleUpdateScanItem(data) {
  const scanId = String(data.scan_id || "").trim();
  const oldResi = String(data.old_resi || "").trim().toUpperCase();
  const newResi = String(data.resi || "").trim().toUpperCase();
  const newSku = String(data.sku_scan || "").trim().toUpperCase();
  const newExp = String(data.ekspedisi_scan || "").trim().toUpperCase();
  const hasPtCvParam = Object.prototype.hasOwnProperty.call(data, "pt_cv");
  const cleanPtCv = hasPtCvParam ? cleanPtCvDbValue(data.pt_cv) : undefined;

  if (!newResi || !newSku) {
    return { status: "error", message: "Nomor Resi dan SKU Scan wajib diisi." };
  }

  const { data: matchedOrders } = await sb
    .from("Master_Orders")
    .select("Resi, Ekspedisi_Group, SKU_Normalized, PT_CV")
    .eq("Resi", newResi)
    .limit(1);

  const matchedOrder = (matchedOrders && matchedOrders.length > 0) ? matchedOrders[0] : null;
  let newStatus = "BLM_INPUT";
  let newKet = "Resi belum diinput oleh Admin";

  if (matchedOrder) {
    const ordSku = String(matchedOrder.SKU_Normalized || "").trim().toUpperCase();
    const ordExp = String(matchedOrder.Ekspedisi_Group || "").trim().toUpperCase();
    if (normalizeSkuCanonical(newSku) === normalizeSkuCanonical(ordSku)) {
      newStatus = "BENAR";
      newKet = (!isGenericScannerExpedition(newExp) && ordExp && newExp !== ordExp)
        ? `BEDA EKSPEDISI: Scan ${newExp} vs Order ${ordExp}`
        : "";
    } else {
      newStatus = "SALAH";
      newKet = `Salah SKU. Seharusnya: ${ordSku}`;
    }
  }

  const updateFields = {
    Ekspedisi_Scan: newExp,
    Resi: newResi,
    SKU_Scan: newSku,
    Status_Validasi: newStatus,
    Keterangan_Error: newKet,
    Last_Edited: new Date().toISOString()
  };

  if (hasPtCvParam) {
    updateFields.PT_CV = cleanPtCv;
  }

  let query = sb.from("Scan_Logs").update(updateFields);
  if (scanId && !scanId.startsWith("ROW_")) {
    query = query.eq("Scan_ID", scanId);
  } else {
    query = query.eq("Resi", oldResi);
  }

  const { data: updatedRows, error } = await query.select("Scan_ID");
  if (error) throw error;
  if (!updatedRows || updatedRows.length === 0) {
    return { status: "error", message: "Baris hasil scan tidak ditemukan." };
  }

  return { status: "ok", message: "Hasil scan berhasil diperbarui & divalidasi ulang." };
}

async function sbRevalidateAllScansForResis(resiList) {
  const cleanList = [...new Set((resiList || []).map(r => String(r || "").trim().toUpperCase()).filter(Boolean))];
  if (!cleanList.length) return;

  const [resOrders, resScans] = await Promise.all([
    sb.from("Master_Orders").select("Resi, Ekspedisi_Group, SKU_Normalized, PT_CV").in("Resi", cleanList),
    sb.from("Scan_Logs").select("*").in("Resi", cleanList)
  ]);

  const orderMap = {};
  (resOrders.data || []).forEach(o => {
    orderMap[String(o.Resi || "").trim().toUpperCase()] = {
      ekspedisi: String(o.Ekspedisi_Group || "").trim().toUpperCase(),
      sku: String(o.SKU_Normalized || "").trim().toUpperCase(),
      pt_cv: cleanPtCvDbValue(o.PT_CV)
    };
  });

  const updates = (resScans.data || []).map(s => {
    const resi = String(s.Resi || "").trim().toUpperCase();
    const expScan = String(s.Ekspedisi_Scan || "").trim().toUpperCase();
    const skuScan = String(s.SKU_Scan || "").trim().toUpperCase();
    const ord = orderMap[resi];

    let newStatus = "BLM_INPUT";
    let newKet = "Resi belum diinput oleh Admin";
    let finalPt = cleanPtCvDbValue(s.PT_CV);

    if (ord) {
      if (ord.pt_cv) finalPt = ord.pt_cv;
      if (normalizeSkuCanonical(skuScan) === normalizeSkuCanonical(ord.sku)) {
        newStatus = "BENAR";
        newKet = (!isGenericScannerExpedition(expScan) && ord.ekspedisi && expScan !== ord.ekspedisi)
          ? `BEDA EKSPEDISI: Scan ${expScan} vs Order ${ord.ekspedisi}`
          : "";
      } else {
        newStatus = "SALAH";
        newKet = `Salah SKU. Seharusnya: ${ord.sku}`;
      }
    }

    return sb.from("Scan_Logs")
      .update({ Status_Validasi: newStatus, Keterangan_Error: newKet, PT_CV: finalPt })
      .eq("Scan_ID", s.Scan_ID);
  });

  if (updates.length) await Promise.all(updates);
}

// ----------------------------------------------------------------------------
// 8. HAPUS DATA (DENGAN CHUNKING AGAR AMAN DARI ERROR WARP)
// ----------------------------------------------------------------------------
async function sbHandleDeleteRecords(data) {
  const targetType = String(data.target_type || "BOTH").trim().toUpperCase();
  const resiList = Array.isArray(data.resi_list) ? data.resi_list.map(r => String(r).trim().toUpperCase()).filter(Boolean) : [];
  if (!resiList.length) return { status: "error", message: "Daftar resi kosong." };

  let deletedOrders = 0;
  let deletedScans = 0;

  if (targetType === "PARSE_ONLY" || targetType === "BOTH") {
    deletedOrders = await sbDeleteInChunks("Master_Orders", "Resi", resiList, 80);
  }

  if (targetType === "SCAN_ONLY" || targetType === "BOTH") {
    deletedScans = await sbDeleteInChunks("Scan_Logs", "Resi", resiList, 80);
  }

  if (targetType === "PARSE_ONLY") {
    await sbRevalidateAllScansForResis(resiList);
  }

  return {
    status: "ok",
    message: `Selesai: ${deletedOrders} data order dihapus, ${deletedScans} log scan dihapus.`
  };
}

// ----------------------------------------------------------------------------
// 9. MANAJEMEN KAMUS SKU, BULK ALIAS & PT/CV
// ----------------------------------------------------------------------------
async function sbHandleManageSku(data) {
  const dictType = String(data.dict_type || "").trim().toUpperCase();
  const operation = String(data.operation || "").trim().toUpperCase();

  if (dictType === "PTCV") {
    return await sbHandleManagePtCv(data);
  }

  if (dictType === "ALIAS") {
    const mentah = String(data.mentah || "").trim().toUpperCase();
    const hasil = String(data.hasil || "").trim().toUpperCase();
    if (!mentah) return { status: "error", message: "SKU Mentah wajib diisi." };

    if (operation === "DELETE") {
      const { error } = await sb.from("Master_SKU_Alias").delete().eq("Kode_Mentah", mentah);
      if (error) throw error;
      return { status: "ok", message: `Kamus ${mentah} berhasil dihapus.` };
    }

    if (!hasil) return { status: "error", message: "Maksudnya wajib diisi." };
    const { error } = await sb.from("Master_SKU_Alias").upsert([{
      Kode_Mentah: mentah,
      Hasil_Terjemahan: hasil,
      Keterangan: String(data.keterangan || "").trim()
    }], { onConflict: "Kode_Mentah" });
    if (error) throw error;
    return { status: "ok", message: `Kamus ${mentah} -> ${hasil} disimpan.` };
  }

  if (dictType === "UTAMA") {
    const kode = String(data.kode || "").trim().toUpperCase();
    const nama = String(data.nama || kode).trim();
    const fast = Boolean(data.fast);
    if (!kode) return { status: "error", message: "Kode SKU Utama wajib diisi." };

    if (operation === "DELETE") {
      const { error } = await sb.from("Master_SKU_Utama").delete().eq("Kode_SKU", kode);
      if (error) throw error;
      return { status: "ok", message: `SKU Utama ${kode} berhasil dihapus.` };
    }

    const { count } = await sb.from("Master_SKU_Utama").select("*", { count: "exact", head: true });
    const urutan = parseInt(data.urutan, 10) || ((count || 0) + 1);

    const { error } = await sb.from("Master_SKU_Utama").upsert([{
      Kode_SKU: kode,
      Nama_Produk: nama,
      Fast_Moving: fast,
      Urutan: urutan
    }], { onConflict: "Kode_SKU" });
    if (error) throw error;
    return { status: "ok", message: `SKU Utama ${kode} disimpan.` };
  }

  return { status: "error", message: "Tipe kamus tidak valid." };
}

async function sbHandleManagePtCv(data) {
  const kode = String(data.kode || "").trim().toUpperCase();
  const nama = String(data.nama || "").trim().toUpperCase();
  const kategori = String(data.kategori || "").trim().toUpperCase();
  const produkArr = Array.isArray(data.produk)
    ? data.produk.map(p => String(p).trim().toUpperCase()).filter(Boolean)
    : String(data.produk || "").split(/[,;\n]+/).map(p => p.trim().toUpperCase()).filter(Boolean);

  if (!kode) return { status: "error", message: "Kode PT/CV wajib diisi." };

  const uniqueProds = Array.from(new Set(produkArr)).join(", ");
  const { data: existing } = await sb.from("PT_CV_Map").select("*").eq("Kode_PTCV", kode).limit(1);

  if (existing && existing.length > 0) {
    const { error } = await sb.from("PT_CV_Map").update({
      Nama_Perusahaan: nama || existing[0].Nama_Perusahaan,
      Kategori_Brand: kategori || existing[0].Kategori_Brand,
      Daftar_Produk: uniqueProds
    }).eq("Kode_PTCV", kode);
    if (error) throw error;
    return { status: "ok", message: `Produk untuk (${kode}) berhasil diperbarui.` };
  } else {
    const { error } = await sb.from("PT_CV_Map").insert([{
      Kode_PTCV: kode,
      Nama_Perusahaan: nama || kode,
      Kategori_Brand: kategori || kode,
      Daftar_Produk: uniqueProds
    }]);
    if (error) throw error;
    return { status: "ok", message: `PT/CV (${kode}) berhasil ditambahkan.` };
  }
}

async function sbHandleBulkUploadAlias(data) {
  const items = Array.isArray(data.items) ? data.items : [];
  if (!items.length) return { status: "error", message: "Tidak ada item untuk diupload." };

  const dedupMap = new Map();
  items.forEach(it => {
    const mentah = String(it.mentah || "").trim().toUpperCase();
    const hasil = String(it.hasil || "").trim().toUpperCase();
    if (mentah && hasil) {
      dedupMap.set(mentah, {
        Kode_Mentah: mentah,
        Hasil_Terjemahan: hasil,
        Keterangan: String(it.keterangan || "").trim()
      });
    }
  });

  const rows = Array.from(dedupMap.values());
  if (!rows.length) return { status: "error", message: "Format item tidak valid." };

  const { error } = await sb.from("Master_SKU_Alias").upsert(rows, { onConflict: "Kode_Mentah" });
  if (error) throw error;

  return {
    status: "ok",
    message: `Bulk Kamus selesai: ${rows.length} aturan kamus berhasil disimpan.`
  };
}

// ----------------------------------------------------------------------------
// 10. TUTUP BUKU HARIAN, CARRY-OVER (TITIPAN VS PDF BESOK) & RESET DATA HARIAN
// ----------------------------------------------------------------------------
async function sbHandleGetTutupBukuCandidates() {
  const dash = await sbHandleGetDashboard();
  if (dash.status !== "ok") return dash;

  const todayYMD = dash.today_ymd || getTodayJakartaYMD();

  const pendingScans = (dash.scans_list || []).filter(s => s.status === "BLM_INPUT");
  const pendingOrders = (dash.orders_list || []).filter(o => o.scan_result !== "KLOP");

  const { data: oldOrd } = await sb.from("Master_Orders").select("Timestamp").limit(50);
  const { data: oldScn } = await sb.from("Scan_Logs").select("Timestamp").limit(50);

  let oldestDateYMD = "";
  [...(oldOrd || []), ...(oldScn || [])].forEach(row => {
    const d = extractDateOnlyStr(row.Timestamp);
    if (d && d < todayYMD) {
      if (!oldestDateYMD || d < oldestDateYMD) oldestDateYMD = d;
    }
  });

  return {
    status: "ok",
    today_ymd: todayYMD,
    has_unclosed_past_data: Boolean(oldestDateYMD),
    oldest_unclosed_ymd: oldestDateYMD,
    dashboard: dash,
    pending_scans: pendingScans,
    pending_orders: pendingOrders
  };
}

async function sbHandleExecuteDailyReset(data) {
  const todayYMD = getTodayJakartaYMD();
  const nowIso = new Date().toISOString();

  const keepTitipanResis = new Set(
    (Array.isArray(data.keep_titipan_resis) ? data.keep_titipan_resis : [])
      .map(r => String(r || "").trim().toUpperCase())
      .filter(Boolean)
  );

  const keepPdfBesokResis = new Set(
    (Array.isArray(data.keep_pdf_besok_resis) ? data.keep_pdf_besok_resis : [])
      .map(r => String(r || "").trim().toUpperCase())
      .filter(Boolean)
  );

  const [resOrders, resScans] = await Promise.all([
    sb.from("Master_Orders").select("Id, Resi, Kloter"),
    sb.from("Scan_Logs").select("Scan_ID, Resi, Titipan_Date")
  ]);

  if (resOrders.error) throw resOrders.error;
  if (resScans.error) throw resScans.error;

  const ordersToDeleteIds = [];
  const ordersToKeepUpdate = [];

  (resOrders.data || []).forEach(o => {
    const resi = String(o.Resi || "").trim().toUpperCase();
    if (keepPdfBesokResis.has(resi)) {
      ordersToKeepUpdate.push(o.Id);
    } else {
      ordersToDeleteIds.push(o.Id);
    }
  });

  const scansToDeleteIds = [];
  const scansToKeepUpdate = [];

  (resScans.data || []).forEach(s => {
    const resi = String(s.Resi || "").trim().toUpperCase();
    if (keepTitipanResis.has(resi)) {
      scansToKeepUpdate.push(s.Scan_ID);
    } else {
      scansToDeleteIds.push(s.Scan_ID);
    }
  });

  // 1. Update carry-over (pakai chunking agar aman walau jumlahnya banyak)
  if (ordersToKeepUpdate.length > 0) {
    await sbUpdateInChunks(
      "Master_Orders",
      "Id",
      ordersToKeepUpdate,
      { Kloter: `CARRY_OVER_${todayYMD}`, Timestamp: nowIso },
      80
    );
  }

  if (scansToKeepUpdate.length > 0) {
    await sbUpdateInChunks(
      "Scan_Logs",
      "Scan_ID",
      scansToKeepUpdate,
      { Titipan_Date: todayYMD, Last_Edited: nowIso },
      80
    );
  }

  // 2. Hapus Master_Orders
  if (ordersToKeepUpdate.length === 0) {
    if (ordersToDeleteIds.length > 0) {
      const { error: delOrdErr } = await sb
        .from("Master_Orders")
        .delete()
        .neq("Resi", "__NEVER_MATCH__");
      if (delOrdErr) throw delOrdErr;
    }
  } else if (ordersToDeleteIds.length > 0) {
    await sbDeleteInChunks("Master_Orders", "Id", ordersToDeleteIds, 80);
  }

  // 3. Hapus Scan_Logs
  if (scansToKeepUpdate.length === 0) {
    if (scansToDeleteIds.length > 0) {
      const { error: delScnErr } = await sb
        .from("Scan_Logs")
        .delete()
        .neq("Scan_ID", "__NEVER_MATCH__");
      if (delScnErr) throw delScnErr;
    }
  } else if (scansToDeleteIds.length > 0) {
    await sbDeleteInChunks("Scan_Logs", "Scan_ID", scansToDeleteIds, 80);
  }

  return {
    status: "ok",
    message: `Reset Harian Selesai! ${ordersToDeleteIds.length} inputan & ${scansToDeleteIds.length} log scan dibersihkan. Dipertahankan untuk besok: ${scansToKeepUpdate.length} Titipan & ${ordersToKeepUpdate.length} PDF Resi Besok.`
  };
}

// ============================================================================
// 11. MESIN PENGELOMPOKAN EKSPEDISI KHUSUS LAPORAN PICK UP WHATSAPP (v9.3)
// ============================================================================
const WA_PICKUP_ORDER_TEMPLATE = [
  "INSTAN & SAMEDAY",
  "GRAB",
  "GOSEND",
  "TIKI",
  "LION",
  "POS",
  "SICEPAT",
  "JNE",
  "ANTERAJA",
  "SAP EXPRESS",
  "NINJA EXPRESS",
  "ID EXPRESS",
  "J&T EXPRESS",
  "SHOPEE EXPRESS",
  "KIRIMAN KILAT(SHOPEE)",
  "LAZADA LEX",
  "TIKTOK GOTO"
];

function classifyExpeditionForPickupReport(rawExpStr) {
  const s = String(rawExpStr || "")
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9&]/g, "");

  if (!s || s === "-" || s === "LAINNYA" || s === "LAINLAIN") return "LAINNYA";

  if (
    s.includes("INSTANT") ||
    s.includes("INSTAN") ||
    s.includes("SAMEDAY") ||
    s.includes("GOJEK") ||
    s.includes("GOSEND") ||
    s.includes("GRAB")
  ) {
    return "INSTAN & SAMEDAY";
  }

  if (s.includes("KILAT")) {
    return "KIRIMAN KILAT(SHOPEE)";
  }

  if (s.includes("GOTO") || s.includes("GTL")) return "TIKTOK GOTO";
  if (s.includes("JNT") || s.includes("J&T")) return "J&T EXPRESS";
  if (s.includes("ANTERAJA")) return "ANTERAJA";
  if (s.includes("IDX") || s.includes("IDEXPRESS")) return "ID EXPRESS";
  if (s.includes("SPX") || s.includes("SHOPEEEXPRESS") || s.includes("SHOPEEXPRESS")) return "SHOPEE EXPRESS";
  if (s.includes("LION")) return "LION";
  if (s.includes("SICEPAT")) return "SICEPAT";
  if (s.includes("JNE")) return "JNE";
  if (s.includes("TIKI")) return "TIKI";
  if (s === "POS" || s.includes("POSINDONESIA")) return "POS";
  if (s.includes("SAP")) return "SAP EXPRESS";
  if (s.includes("NINJA")) return "NINJA EXPRESS";
  if (s.includes("LEX") || s.includes("LAZADA")) return "LAZADA LEX";

  return String(rawExpStr || "").trim().toUpperCase();
}

function formatIndoDateHeader(ymdStr) {
  const bulanIndo = [
    "JANUARI", "FEBRUARI", "MARET", "APRIL", "MEI", "JUNI",
    "JULI", "AGUSTUS", "SEPTEMBER", "OKTOBER", "NOVEMBER", "DESEMBER"
  ];
  const parts = String(ymdStr || getTodayJakartaYMD()).split("-");
  if (parts.length !== 3) return String(ymdStr || "");
  const thn = parts[0];
  const blnIdx = Math.max(0, Math.min(11, (parseInt(parts[1], 10) || 1) - 1));
  const tgl = parseInt(parts[2], 10) || 1;
  return `${tgl} ${bulanIndo[blnIdx]} ${thn}`;
}

function buildWhatsAppPickupReportText(ordersList = [], scansList = [], options = {}) {
  const ptFilter = String(options.ptFilter || "ALL").trim().toUpperCase();
  const mode = String(options.mode || "SCAN_KLOP").trim().toUpperCase();
  const todayYmd = options.todayYmd || getTodayJakartaYMD();

  const counts = {};
  WA_PICKUP_ORDER_TEMPLATE.forEach(name => { counts[name] = 0; });
  const dynamicExtraExpeditions = new Set();

  const orderByResi = {};
  ordersList.forEach(o => {
    orderByResi[String(o.resi || "").trim().toUpperCase()] = o;
  });

  const addCount = (rawExp, ptCvVal) => {
    const cleanPt = cleanPtCvDbValue(ptCvVal) || "TANPA PT";
    if (ptFilter !== "ALL" && cleanPt !== ptFilter) return;

    const groupName = classifyExpeditionForPickupReport(rawExp);
    if (!Object.prototype.hasOwnProperty.call(counts, groupName)) {
      counts[groupName] = 0;
      dynamicExtraExpeditions.add(groupName);
    }
    counts[groupName]++;
  };

  if (mode === "ALL_ORDER") {
    ordersList.forEach(o => {
      addCount(o.ekspedisi_raw || o.ekspedisi, o.pt_cv);
    });
  } else {
    const countedResis = new Set();
    scansList.forEach(s => {
      const resi = String(s.resi || "").trim().toUpperCase();
      if (!resi || countedResis.has(resi)) return;
      if (s.status !== "BENAR" && s.status !== "BLM_INPUT") return;

      countedResis.add(resi);
      const matchedOrd = orderByResi[resi];

      const effectiveExp = matchedOrd
        ? (matchedOrd.ekspedisi_raw || matchedOrd.ekspedisi)
        : s.ekspedisi;
      const effectivePt = (matchedOrd && cleanPtCvDbValue(matchedOrd.pt_cv))
        ? matchedOrd.pt_cv
        : s.pt_cv;

      addCount(effectiveExp, effectivePt);
    });
  }

  const targetWidth = 31;
  const formatLine = (label, qty) => {
    const padLen = Math.max(3, targetWidth - label.length);
    return `${label}${"_".repeat(padLen)} ${qty}`;
  };

  const lines = [
    "INFO TOTAL PICK UP EKSPEDISI",
    "WAREHOUSE NASHIR DEPOK",
    `TGL ${formatIndoDateHeader(todayYmd)}`,
    ...(ptFilter !== "ALL" ? [`FILTER PT/CV : ${ptFilter}`] : []),
    "",
    "EKSPEDISI________________AWB",
    ""
  ];

  let totalAwb = 0;
  WA_PICKUP_ORDER_TEMPLATE.forEach(expName => {
    const val = counts[expName] || 0;
    totalAwb += val;
    lines.push(formatLine(expName, val));
  });

  Array.from(dynamicExtraExpeditions).sort().forEach(extraName => {
    const val = counts[extraName] || 0;
    if (val > 0) {
      totalAwb += val;
      lines.push(formatLine(extraName, val));
    }
  });

  lines.push("");
  lines.push("");
  lines.push(`TOTAL AWB ${totalAwb}`);
  lines.push("");
  lines.push("NB : ");

  return lines.join("\n");
}

// ============================================================================
// ENGINE NORMALISASI SKU CERDAS
// ============================================================================
function normalizeSkuEngine(rawSku, qtyOrder = 1, skuUtamaList = [], skuAliasList = []) {
  const originalClean = String(rawSku || "").trim().toUpperCase().replace(/\s+/g, '');
  let text = originalClean;
  const qty = Math.max(1, parseInt(qtyOrder, 10) || 1);
  if (!text) return { normalized: "", items: {}, isKnown: false };

  let matchedViaAlias = false;

  const sortedAliases = [...skuAliasList]
    .map(a => ({
      mentah: String(a.mentah || "").trim().toUpperCase().replace(/\s+/g, ''),
      hasil: String(a.hasil || "").trim().toUpperCase().replace(/\s+/g, '')
    }))
    .filter(a => a.mentah && a.hasil)
    .sort((a, b) => b.mentah.length - a.mentah.length);

  const exactAlias = sortedAliases.find(a => a.mentah === text);
  if (exactAlias) {
    text = exactAlias.hasil;
    matchedViaAlias = true;
  } else {
    for (const a of sortedAliases) {
      if (text.includes(a.mentah)) {
        text = text.split(a.mentah).join(a.hasil);
        matchedViaAlias = true;
      }
    }
  }

  if (!matchedViaAlias && /[\-\(\)]/.test(text)) {
    return { normalized: "", items: {}, isKnown: false };
  }

  const sortedUtama = [...skuUtamaList]
    .map((u, idx) => ({
      kode: String(u.kode || "").trim().toUpperCase().replace(/\s+/g, ''),
      urutan: u.urutan || (idx + 1)
    }))
    .filter(u => u.kode)
    .sort((a, b) => b.kode.length - a.kode.length);

  const orderIndex = {};
  skuUtamaList.forEach((u, idx) => {
    const k = String(u.kode || "").trim().toUpperCase().replace(/\s+/g, '');
    if (k) orderIndex[k] = u.urutan || (idx + 1);
  });

  const itemTotals = {};
  let remainingText = text;

  for (const u of sortedUtama) {
    const escaped = u.kode.replace(/[-\/\\^$*+?.()|[\]{}]/g, '\\$&');
    const rx = new RegExp(`${escaped}(\\d*)(?![A-Z])`, 'g');
    let match;
    let foundThisUtama = false;

    while ((match = rx.exec(remainingText)) !== null) {
      foundThisUtama = true;
      const numPart = match[1] ? parseInt(match[1], 10) : 1;
      itemTotals[u.kode] = (itemTotals[u.kode] || 0) + (numPart * qty);
    }

    if (foundThisUtama) {
      remainingText = remainingText.replace(rx, '|');
    }
  }

  const sortedKeys = Object.keys(itemTotals).sort((a, b) => (orderIndex[a] || 999) - (orderIndex[b] || 999));

  if (sortedKeys.length > 0) {
    const finalStr = sortedKeys.map(k => `${k}${itemTotals[k]}`).join('');
    return { normalized: finalStr, items: itemTotals, isKnown: true };
  }

  if (matchedViaAlias && text) {
    const fallbackItems = {};
    const tokens = text.match(/([A-Z]+)(\d*)/g);
    if (tokens && tokens.join('') === text) {
      tokens.forEach(tok => {
        const m = tok.match(/^([A-Z]+)(\d*)$/);
        if (m) {
          const code = m[1];
          const numPart = m[2] ? parseInt(m[2], 10) : 1;
          fallbackItems[code] = (fallbackItems[code] || 0) + (numPart * qty);
        }
      });
      const fallbackStr = Object.keys(fallbackItems).map(k => `${k}${fallbackItems[k]}`).join('');
      return { normalized: fallbackStr, items: fallbackItems, isKnown: true };
    }
    fallbackItems[text] = qty;
    return { normalized: `${text}${qty > 1 ? qty : ''}`, items: fallbackItems, isKnown: true };
  }

  return { normalized: "", items: {}, isKnown: false };
}
