// =========================================================================
// HELPER NORMALISASI EKSPEDISI (TERINTEGRASI DENGAN ekspedisi-gabungan.js)
// =========================================================================
function getNormalizedScannerExp(rawExp) {
  const clean = String(rawExp || '').trim().toUpperCase();
  if (!clean) return 'LAIN-LAIN';
  if (typeof resolveScannerGroup === 'function') {
    return resolveScannerGroup(clean);
  }
  return clean;
}

// =========================================================================
// FLOATING TAB SWITCHER (SCANNER vs HASIL + AUTO-RETURN 15 DETIK)
// =========================================================================
let currentWorkspaceTab = 'SCANNER';
let autoReturnInterval = null;
let autoReturnSecRemaining = 15;

function cancelAutoReturnToScanner() {
  if (autoReturnInterval) {
    clearInterval(autoReturnInterval);
    autoReturnInterval = null;
  }
  document.getElementById('autoReturnBanner')?.classList.add('hidden');
  document.getElementById('navAutoCountdownBadge')?.classList.add('hidden');
}

function switchWorkspaceTab(targetTab, cancelCountdown = true, start15SecCountdown = false) {
  currentWorkspaceTab = targetTab;
  if (cancelCountdown) {
    cancelAutoReturnToScanner();
  }

  const scanSec = document.getElementById('tabScannerSection');
  const hasilSec = document.getElementById('tabHasilSection');
  const btnScan = document.getElementById('navBtnScanner');
  const btnHasil = document.getElementById('navBtnHasil');

  if (targetTab === 'SCANNER') {
    scanSec?.classList.remove('hidden');
    hasilSec?.classList.add('hidden');
    if (btnScan) btnScan.className = 'py-2 px-3 rounded-full text-xs font-extrabold bg-indigo-600 text-white shadow flex items-center justify-center gap-1.5 transition';
    if (btnHasil) btnHasil.className = 'py-2 px-3 rounded-full text-xs font-bold text-slate-300 hover:text-white flex items-center justify-center gap-1.5 transition';
    window.scrollTo({ top: 0, behavior: 'smooth' });
  } else {
    scanSec?.classList.add('hidden');
    hasilSec?.classList.remove('hidden');
    if (btnHasil) btnHasil.className = 'py-2 px-3 rounded-full text-xs font-extrabold bg-indigo-600 text-white shadow flex items-center justify-center gap-1.5 transition';
    if (btnScan) btnScan.className = 'py-2 px-3 rounded-full text-xs font-bold text-slate-300 hover:text-white flex items-center justify-center gap-1.5 transition';

    // Pastikan hasil terakhir & ringkasan sesi tetap tampil utuh
    renderHistorySection();
    window.scrollTo({ top: 0, behavior: 'smooth' });

    if (start15SecCountdown) {
      cancelAutoReturnToScanner();
      autoReturnSecRemaining = 15;
      const banner = document.getElementById('autoReturnBanner');
      const secBadge = document.getElementById('autoReturnSecBadge');
      const textSec = document.getElementById('autoReturnTextSec');
      const navBadge = document.getElementById('navAutoCountdownBadge');

      if (secBadge) secBadge.innerText = autoReturnSecRemaining;
      if (textSec) textSec.innerText = autoReturnSecRemaining;
      if (navBadge) {
        navBadge.innerText = `${autoReturnSecRemaining}s`;
        navBadge.classList.remove('hidden');
      }
      banner?.classList.remove('hidden');

      autoReturnInterval = setInterval(() => {
        autoReturnSecRemaining--;
        if (secBadge) secBadge.innerText = autoReturnSecRemaining;
        if (textSec) textSec.innerText = autoReturnSecRemaining;
        if (navBadge) navBadge.innerText = `${autoReturnSecRemaining}s`;

        if (autoReturnSecRemaining <= 0) {
          switchWorkspaceTab('SCANNER', true, false);
        }
      }, 1000);
    }
  }
}

// =========================================================================
// GENERATOR PDF HANDOVER 3PL UKURAN KECIL (VEKTOR MURNI, ±15-25 KB)
// =========================================================================
function getNextHandoverNumber() {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Jakarta',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric'
  }).formatToParts(new Date());
  const p = {};
  parts.forEach(item => { p[item.type] = item.value; });
  const ddmmyyyy = `${p.day}${p.month}${p.year}`;
  const seqKey = `wms_ho_seq_${ddmmyyyy}`;
  const nextSeq = (parseInt(localStorage.getItem(seqKey) || '0', 10) || 0) + 1;
  localStorage.setItem(seqKey, String(nextSeq));
  return `NSR-${ddmmyyyy}-${String(nextSeq).padStart(3, '0')}`;
}

function downloadHandoverPdf() {
  if (!window.jspdf || !window.jspdf.jsPDF) {
    playErrorSound();
    showScannerToast('Library PDF belum siap. Cek koneksi internet Anda.', 'error');
    return;
  }

  const picFilter = document.getElementById('filterHistoryPic')?.value || 'MY';
  const expFilter = (document.getElementById('filterHistoryExp')?.value || '').trim().toUpperCase();
  const myPicStr = (activeUser?.nama_pic || activeUser?.username || '').toLowerCase();

  const isAllExp = !expFilter;
  const ekspedisiLabel = isAllExp ? 'SEMUA EKSPEDISI' : expFilter;

  const handoverItems = historyScans.filter(s => {
    if (s.status === 'SALAH') return false;
    if (picFilter === 'MY' && myPicStr) {
      const rowPic = String(s.pic || '').toLowerCase();
      if (!rowPic.includes(myPicStr)) return false;
    }
    if (!isAllExp && getNormalizedScannerExp(s.ekspedisi) !== expFilter) {
      return false;
    }
    return true;
  });

  if (!handoverItems.length) {
    playErrorSound();
    showScannerToast(`Tidak ada resi valid untuk ekspedisi "${ekspedisiLabel}".`, 'warn');
    return;
  }

  const signerName = String(
    activeUser?.nama_pic || activeUser?.nama || (activeUser?.username ? activeUser.username.split('@')[0] : 'admin')
  ).trim().toLowerCase();

  const nowParts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Jakarta',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  }).formatToParts(new Date());
  const np = {};
  nowParts.forEach(x => { np[x.type] = x.value; });
  const tanggalJamStr = `${np.day}/${np.month}/${np.year} ${np.hour}:${np.minute} WIB`;

  const noHo = getNextHandoverNumber();

  const { jsPDF } = window.jspdf;
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true
  });

  const pageW = doc.internal.pageSize.getWidth();
  const marginX = 18;
  const contentW = pageW - marginX * 2;
  let y = 20;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.text('SNM CV.SARANA NIAGA MULTIPACK', pageW / 2, y, { align: 'center' });
  y += 6.5;
  doc.setFontSize(11);
  doc.text('NSR GUDANG DEPOK', pageW / 2, y, { align: 'center' });
  y += 5;

  doc.setLineWidth(0.7);
  doc.line(marginX, y, pageW - marginX, y);
  y += 8;

  doc.setFontSize(13);
  doc.text('HANDOVER 3PL', pageW / 2, y, { align: 'center' });
  y += 10;

  doc.setFontSize(10);
  const metaRows = [
    ['No. HO', noHo],
    ['TANGGAL', tanggalJamStr],
    ['EKSPEDISI', ekspedisiLabel],
    ['TOTAL PAKET', `${handoverItems.length} Paket`]
  ];
  metaRows.forEach(([lbl, val]) => {
    doc.setFont('helvetica', 'bold');
    doc.text(lbl, marginX, y);
    doc.setFont('helvetica', 'normal');
    doc.text(val, marginX + 42, y);
    y += 6;
  });
  y += 4;

  const colNoW = 12;
  const colResiW = (contentW - colNoW * 2) / 2;
  const rowH = 6.5;
  const maxRowsPerPage = 16;

  const renderTableHeader = (startY) => {
    doc.setFillColor(217, 217, 217);
    doc.rect(marginX, startY, contentW, rowH + 1, 'F');
    doc.setDrawColor(200, 200, 200);
    doc.setLineWidth(0.2);
    doc.rect(marginX, startY, contentW, rowH + 1, 'S');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.text('NO', marginX + colNoW / 2, startY + 5, { align: 'center' });
    doc.text('RESI', marginX + colNoW + colResiW / 2, startY + 5, { align: 'center' });
    doc.text('NO', marginX + colNoW + colResiW + colNoW / 2, startY + 5, { align: 'center' });
    doc.text('RESI', marginX + colNoW * 2 + colResiW + colResiW / 2, startY + 5, { align: 'center' });
    return startY + rowH + 1;
  };

  let pointer = 0;
  while (pointer < handoverItems.length) {
    if (pointer > 0) {
      doc.addPage();
      y = 20;
    }
    y = renderTableHeader(y);

    const slice = handoverItems.slice(pointer, pointer + maxRowsPerPage * 2);
    const rowsCount = Math.max(10, Math.ceil(slice.length / 2));

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);

    for (let r = 0; r < rowsCount; r++) {
      const leftObj = slice[r];
      const rightObj = slice[r + rowsCount];

      doc.setDrawColor(210, 210, 210);
      doc.rect(marginX, y, colNoW, rowH);
      doc.rect(marginX + colNoW, y, colResiW, rowH);
      doc.rect(marginX + colNoW + colResiW, y, colNoW, rowH);
      doc.rect(marginX + colNoW * 2 + colResiW, y, colResiW, rowH);

      if (leftObj) {
        doc.text(String(pointer + r + 1), marginX + colNoW / 2, y + 4.4, { align: 'center' });
        doc.text(String(leftObj.resi || ''), marginX + colNoW + 2.5, y + 4.4);
      }
      if (rightObj) {
        doc.text(String(pointer + r + rowsCount + 1), marginX + colNoW + colResiW + colNoW / 2, y + 4.4, { align: 'center' });
        doc.text(String(rightObj.resi || ''), marginX + colNoW * 2 + colResiW + 2.5, y + 4.4);
      }
      y += rowH;
    }
    pointer += maxRowsPerPage * 2;
  }

  y += 10;
  if (y > 245) {
    doc.addPage();
    y = 25;
  }

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.text('Paket yang sudah diterima 3PL sudah sepenuhnya menjadi tanggung', marginX, y);
  y += 5;
  doc.text('jawab pihak tersebut.', marginX, y);
  y += 7;
  doc.text('Demikian surat serah terima dibuat agar dimanfaatkan sebaik-baiknya.', marginX, y);
  y += 5;
  doc.text('Terima kasih.', marginX, y);

  y += 18;
  const rightColX = pageW - marginX - 48;
  doc.text('Hormat kami,', marginX, y);
  doc.text('Diterima Oleh,', rightColX, y);

  y += 22;
  doc.text(`( ${signerName} )`, marginX, y);
  doc.text('(...........................)', rightColX, y);

  const safeExp = ekspedisiLabel.replace(/[^A-Z0-9]+/g, '_');
  doc.save(`${noHo}_${safeExp}.pdf`);
  playSuccessSound();
  showScannerToast(`PDF Handover ${noHo} (${handoverItems.length} paket) diunduh!`, 'success');
}

// =========================================================================
// TAB SWITCHER & REGISTRASI AKUN CEPAT (TERKUNCI ROLE: SCANNER / NON-ADMIN)
// =========================================================================
function switchAuthTab(mode) {
  const errBox = document.getElementById('loginErrorMsg');
  if (errBox) {
    errBox.classList.add('hidden');
    errBox.innerText = '';
  }

  const isReg = mode === 'REGISTER';
  const tabLogin = document.getElementById('tabBtnLogin');
  const tabReg = document.getElementById('tabBtnRegister');
  const formLogin = document.getElementById('formLoginWrap');
  const formReg = document.getElementById('formRegisterWrap');
  const titleEl = document.getElementById('authModalTitle');
  const subEl = document.getElementById('authModalSubtitle');

  if (isReg) {
    tabReg.className = 'py-1.5 rounded-lg text-xs font-extrabold bg-white text-teal-700 shadow-2xs transition';
    tabLogin.className = 'py-1.5 rounded-lg text-xs font-bold text-slate-500 hover:text-slate-800 transition';
    formLogin.classList.add('hidden');
    formReg.classList.remove('hidden');
    if (titleEl) titleEl.innerText = 'Daftar Akun Scanner';
    if (subEl) subEl.innerText = 'Buat akun cepat untuk mulai scan resi (Role Scanner)';
    setTimeout(() => document.getElementById('regUsernameInput')?.focus(), 60);
  } else {
    tabLogin.className = 'py-1.5 rounded-lg text-xs font-extrabold bg-white text-indigo-700 shadow-2xs transition';
    tabReg.className = 'py-1.5 rounded-lg text-xs font-bold text-slate-500 hover:text-slate-800 transition';
    formReg.classList.add('hidden');
    formLogin.classList.remove('hidden');
    if (titleEl) titleEl.innerText = 'Login Scan Dispatch';
    if (subEl) subEl.innerText = 'Masuk menggunakan akun terdaftar di database gudang';
    setTimeout(() => document.getElementById('loginUsernameInput')?.focus(), 60);
  }
}

function toggleRegPasswordVisibility() {
  const inp = document.getElementById('regPasswordInput');
  const btn = document.getElementById('btnToggleRegPassEye');
  if (!inp || !btn) return;
  if (inp.type === 'password') {
    inp.type = 'text';
    btn.innerText = 'Sembunyikan';
  } else {
    inp.type = 'password';
    btn.innerText = 'Lihat';
  }
}

function showAuthInlineError(msg) {
  const errBox = document.getElementById('loginErrorMsg');
  if (!errBox) return;
  errBox.innerText = msg;
  errBox.classList.remove('hidden');
}

function getActiveSupabaseClient() {
  const directCandidates = [
    window.supabaseClient,
    window._supabase,
    window.sbClient,
    window.sb,
    window.db,
    window.client
  ];
  for (const c of directCandidates) {
    if (c && typeof c.from === 'function') return c;
  }

  for (const key of Object.keys(window)) {
    try {
      const obj = window[key];
      if (obj && typeof obj === 'object' && typeof obj.from === 'function' && (obj.rest || obj.auth)) {
        return obj;
      }
    } catch (e) {}
  }

  const url = window.SUPABASE_URL || window.WMS_SUPABASE_URL || (typeof SUPABASE_URL !== 'undefined' ? SUPABASE_URL : null);
  const key = window.SUPABASE_ANON_KEY || window.SUPABASE_KEY || window.WMS_SUPABASE_KEY || (typeof SUPABASE_ANON_KEY !== 'undefined' ? SUPABASE_ANON_KEY : null);
  if (url && key && window.supabase && typeof window.supabase.createClient === 'function') {
    window._autoSbClient = window.supabase.createClient(url, key);
    return window._autoSbClient;
  }

  return null;
}

async function submitQuickRegisterForm() {
  const rawUser = (document.getElementById('regUsernameInput')?.value || '').trim().toLowerCase();
  const cleanUser = rawUser.replace(/@nsr\.com$/i, '').replace(/[^a-z0-9._-]/g, '');
  const password = (document.getElementById('regPasswordInput')?.value || '').trim();

  if (!cleanUser || cleanUser.length < 3) {
    playErrorSound();
    showAuthInlineError('Username minimal 3 karakter (huruf/angka tanpa spasi).');
    return;
  }
  if (!password || password.length < 4) {
    playErrorSound();
    showAuthInlineError('Password minimal 4 karakter.');
    return;
  }

  const btn = document.getElementById('btnDoRegister');
  btn.disabled = true;
  btn.innerText = 'Mendaftarkan Akun...';

  const LOCKED_NON_ADMIN_ROLE = 'SCANNER';
  const picDisplayName = cleanUser.charAt(0).toUpperCase() + cleanUser.slice(1);
  const generatedUserId = 'USR-' + Date.now().toString(36).toUpperCase();

  try {
    let createdUserObj = null;

    if (typeof callGasApi === 'function') {
      try {
        const apiRes = await callGasApi({
          action: 'register_user',
          user_id: generatedUserId,
          username: cleanUser,
          password: password,
          nama_pic: picDisplayName,
          role: LOCKED_NON_ADMIN_ROLE
        });

        if (apiRes && apiRes.status === 'ok') {
          const uData = apiRes.user || apiRes.session || {};
          createdUserObj = {
            user_id: uData.user_id || uData.id || generatedUserId,
            username: cleanUser,
            nama_pic: uData.nama_pic || picDisplayName,
            role: LOCKED_NON_ADMIN_ROLE
          };
        } else if (apiRes && apiRes.message && /sudah|exist|terdaftar|duplicate/i.test(apiRes.message)) {
          playErrorSound();
          showAuthInlineError(`Username "${cleanUser}" sudah terpakai. Silakan pilih nama lain atau Login.`);
          return;
        }
      } catch (e) {}
    }

    if (!createdUserObj) {
      const sb = getActiveSupabaseClient();

      if (!sb) {
        playErrorSound();
        showAuthInlineError('Koneksi database pendaftaran belum aktif. Periksa config.js.');
        return;
      }

      let targetTable = 'users';
      let existingRows = null;

      for (const tblName of ['users', 'Users']) {
        const checkRes = await sb
          .from(tblName)
          .select('username')
          .or(`username.ilike.${cleanUser},username.ilike.${cleanUser}@nsr.com`)
          .limit(1);

        if (!checkRes.error) {
          targetTable = tblName;
          existingRows = checkRes.data;
          break;
        }
      }

      if (existingRows && existingRows.length > 0) {
        playErrorSound();
        showAuthInlineError(`Username "${cleanUser}" sudah terdaftar. Silakan gunakan tab Masuk.`);
        return;
      }

      const newUserPayload = {
        user_id: generatedUserId,
        username: cleanUser,
        password: password,
        nama_pic: picDisplayName,
        role: LOCKED_NON_ADMIN_ROLE
      };

      let { data: insertedData, error: insertErr } = await sb
        .from(targetTable)
        .insert([newUserPayload])
        .select()
        .single();

      if (insertErr && /user_id|invalid input syntax|integer/i.test(insertErr.message)) {
        const { user_id, ...payloadWithoutId } = newUserPayload;
        const retryRes = await sb
          .from(targetTable)
          .insert([payloadWithoutId])
          .select()
          .single();
        insertedData = retryRes.data;
        insertErr = retryRes.error;
      }

      if (insertErr) {
        playErrorSound();
        showAuthInlineError('Gagal mendaftar: ' + insertErr.message);
        return;
      }

      createdUserObj = {
        user_id: insertedData?.user_id || insertedData?.id || generatedUserId,
        username: cleanUser,
        nama_pic: insertedData?.nama_pic || picDisplayName,
        role: LOCKED_NON_ADMIN_ROLE
      };
    }

    createdUserObj.role = LOCKED_NON_ADMIN_ROLE;

    const savedSession = (typeof saveAuthSession === 'function')
      ? saveAuthSession(createdUserObj)
      : createdUserObj;

    document.getElementById('loginOverlay')?.classList.add('hidden');
    if (typeof applySessionToScannerUI === 'function') {
      applySessionToScannerUI(savedSession);
    }
    document.getElementById('btnHeaderAdmin')?.classList.add('hidden');

    playSuccessSound();
    showScannerToast(`Akun ${picDisplayName} (SCANNER) berhasil dibuat!`, 'success');
    await onScannerAuthenticated(savedSession);
  } catch (err) {
    playErrorSound();
    showAuthInlineError('Terjadi kesalahan: ' + err.message);
  } finally {
    btn.disabled = false;
    btn.innerHTML = 'Daftar &amp; Langsung Masuk &rarr;';
  }
}

// =========================================================================
// ENGINE EFEK SUARA PETIKAN GUZHENG (PENTATONIK CHINA) KERAS & KONTRAS
// =========================================================================
let wmsAudioCtx = null;
let wmsMasterGain = null;

function unlockScannerAudio() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    if (!wmsAudioCtx) {
      wmsAudioCtx = new AudioCtx();
      const compressor = wmsAudioCtx.createDynamicsCompressor();
      compressor.threshold.setValueAtTime(-20, wmsAudioCtx.currentTime);
      compressor.knee.setValueAtTime(10, wmsAudioCtx.currentTime);
      compressor.ratio.setValueAtTime(10, wmsAudioCtx.currentTime);
      compressor.attack.setValueAtTime(0.002, wmsAudioCtx.currentTime);
      compressor.release.setValueAtTime(0.15, wmsAudioCtx.currentTime);

      wmsMasterGain = wmsAudioCtx.createGain();
      wmsMasterGain.gain.setValueAtTime(2.0, wmsAudioCtx.currentTime);

      wmsMasterGain.connect(compressor);
      compressor.connect(wmsAudioCtx.destination);
    }
    if (wmsAudioCtx.state === 'suspended') {
      wmsAudioCtx.resume();
    }
    return wmsAudioCtx;
  } catch (e) {
    return null;
  }
}

['touchstart', 'mousedown', 'keydown'].forEach(evt => {
  document.addEventListener(evt, unlockScannerAudio, { once: true, passive: true });
});

function playGuzhengPluck(freq, duration, startOffset = 0, volume = 0.95, bendRatio = 1.0) {
  const ctx = unlockScannerAudio();
  if (!ctx || !wmsMasterGain) return;

  const t0 = ctx.currentTime + startOffset;
  const oscMain = ctx.createOscillator();
  const oscHarm = ctx.createOscillator();
  const filter = ctx.createBiquadFilter();
  const gainMain = ctx.createGain();
  const gainHarm = ctx.createGain();

  oscMain.type = 'triangle';
  oscHarm.type = 'sine';

  oscMain.frequency.setValueAtTime(freq, t0);
  oscHarm.frequency.setValueAtTime(freq * 2, t0);

  if (bendRatio !== 1.0) {
    oscMain.frequency.exponentialRampToValueAtTime(freq * bendRatio, t0 + duration * 0.65);
    oscHarm.frequency.exponentialRampToValueAtTime(freq * 2 * bendRatio, t0 + duration * 0.65);
  }

  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(freq * 5, t0);
  filter.frequency.exponentialRampToValueAtTime(freq * 1.4, t0 + duration);
  filter.Q.setValueAtTime(3.2, t0);

  gainMain.gain.setValueAtTime(0.001, t0);
  gainMain.gain.linearRampToValueAtTime(volume, t0 + 0.004);
  gainMain.gain.exponentialRampToValueAtTime(0.001, t0 + duration);

  gainHarm.gain.setValueAtTime(0.001, t0);
  gainHarm.gain.linearRampToValueAtTime(volume * 0.42, t0 + 0.003);
  gainHarm.gain.exponentialRampToValueAtTime(0.001, t0 + duration * 0.55);

  oscMain.connect(filter);
  oscHarm.connect(gainHarm);
  gainHarm.connect(filter);

  filter.connect(gainMain);
  gainMain.connect(wmsMasterGain);

  oscMain.start(t0);
  oscHarm.start(t0);
  oscMain.stop(t0 + duration + 0.03);
  oscHarm.stop(t0 + duration + 0.03);
}

function playQueuedSound() {
  playGuzhengPluck(739.99, 0.22, 0.00, 0.95, 1.0);
  playGuzhengPluck(880.00, 0.32, 0.09, 1.00, 1.015);
  if (navigator.vibrate) navigator.vibrate(45);
}

function playSuccessSound() {
  playGuzhengPluck(587.33, 0.28, 0.00, 0.90, 1.0);
  playGuzhengPluck(739.99, 0.28, 0.075, 0.92, 1.0);
  playGuzhengPluck(880.00, 0.30, 0.15, 0.95, 1.0);
  playGuzhengPluck(1174.66, 0.65, 0.225, 1.00, 1.03);
  if (navigator.vibrate) navigator.vibrate([50, 35, 85]);
}

function playErrorSound() {
  const ctx = unlockScannerAudio();
  if (!ctx || !wmsMasterGain) return;

  [0, 0.22].forEach((offset, idx) => {
    const freq = idx === 0 ? 146.83 : 110.00;
    const t0 = ctx.currentTime + offset;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(freq, t0);
    osc.frequency.linearRampToValueAtTime(freq * 0.92, t0 + 0.22);

    gain.gain.setValueAtTime(0.001, t0);
    gain.gain.linearRampToValueAtTime(0.95, t0 + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.24);

    osc.connect(gain);
    gain.connect(wmsMasterGain);
    osc.start(t0);
    osc.stop(t0 + 0.26);
  });

  if (navigator.vibrate) navigator.vibrate([130, 60, 180]);
}

function testAllScannerSounds() {
  unlockScannerAudio();
  showScannerToast('1. Masuk Antrian -> 2. Sukses Guzheng -> 3. Duplikat/Salah', 'info');
  playQueuedSound();
  setTimeout(() => playSuccessSound(), 650);
  setTimeout(() => playErrorSound(), 1650);
}

// =========================================================================
// KONFIGURASI DEFAULT LIST SKU BERSIH
// =========================================================================
const STORAGE_MASTER_SKU_KEY = 'wms_master_scanner_sku_list_v10';
const STORAGE_SKU_SWITCH_PREFIX = 'wms_sku_switch_counts_v10_';
const STORAGE_SCAN_PTCV_KEY = 'wms_scan_ptcv_overrides_v9';
const STORAGE_PERSIST_WRONG_PREFIX = 'wms_persist_wrong_scans_v9_';
const REALTIME_CHANNEL_KEY = 'wms_realtime_sync_pulse_v9';
const ADMIN_REALTIME_SIGNAL_KEY = 'wms_realtime_sync_signal_v9';

const DEFAULT_SCANNER_SKU_CODES = [
  'HL101', 'HL102', 'HL103', 'HL104', 'HL501', 'HL502', 'HL503',
  'HL1001', 'HL1002', 'HL1003', 'HL101HL501',
  'XYZT1', 'XYZT2', 'XYZT3', 'XYZF2', 'XYZN1', 'XYZN2', 'XYZN3',
  'XYZN4', 'XYZN5', 'XYZN10', 'XYZ1', 'XYZ2', 'XYZ3', 'XYZO1',
  'XYZO2', 'XYZT1XYZN2', 'XYZF1', 'XYZT1XYZF1XYZN1', 'XYZF3',
  'XYZO1XYZF1XYZN1', 'XYZT1XYZN1', 'XYZT1XYZO1', 'XYZT1XYZ1',
  'XYZT1XYZF1', 'XYZO1XYZF1', 'XYZO1XYZ1', 'XYZO1XYZN1',
  'XYZF1XYZN1', 'XYZ1XYZF1', 'XYZ1XYZN1', 'XYZT2XYZN2', 'XYZT2XYZ2',
  'XYZT1XYZO1XYZF1', 'XYZT1XYZO1XYZN1', 'XYZT1XYZO1XYZ1',
  'XYZT1XYZ1XYZF1', 'XYZT1XYZO1XYZF1XYZN1', 'XYZT1XYZO1XYZ1XYZF1',
  'XYZT1XYZO1XYZ1XYZF1XYZN1',
  'GKB1GKK1GKL1GKP1GKC1GKM1'
];

const FALLBACK_PTCV_LIST = [
  { kode: 'NWA', nama: 'PT NIAGA WASILAH ALKHAIR', produk: ['XYZT', 'XYZO', 'XYZ', 'XYZF', 'XYZN', 'BBLS'] },
  { kode: 'SNI', nama: 'PT SAHABAT NIAGA INTERNASIONAL', produk: ['JLP', 'JLPP', 'JLPS', 'JLPG', 'JLPPJ'] },
  { kode: 'SLK', nama: 'CV SUKSES LINTANG KATULISTIWA', produk: ['JLP', 'JLPP', 'JLPS', 'JLPG', 'JLPPJ'] },
  { kode: 'NCI', nama: 'CV NASHIR CARE INNOVATION', produk: ['NSS', 'NSO', 'NSK', 'NSF'] },
  { kode: 'RAD', nama: 'CV RIZKI AMANAH DIGITAL', produk: ['HL10', 'HL50', 'HL100', 'HLOG', 'HLLV', 'HLJM', 'HLKP'] },
  { kode: 'SSS', nama: 'CV SUKSES SINAR SURYA', produk: ['HL10', 'HL50', 'HL100', 'HLOG', 'HLLV', 'HLJM', 'HLKP'] },
  { kode: 'SBS', nama: 'CV SEMUA BISA SUKSES', produk: ['XYZT', 'XYZO', 'XYZ', 'XYZF', 'XYZN'] },
  { kode: 'GHI', nama: 'PT GREENARA HERBAL INDONESIA', produk: ['GKB', 'GKC', 'GKK', 'GKL', 'GKM', 'GKP'] },
  { kode: 'NUA', nama: 'NUA OFFICIAL', produk: ['NUAEO'] }
];

let activeUser = null;
let backendSkuUtama = [];
let ptCvList = [...FALLBACK_PTCV_LIST];
let masterSkuList = [];
let activeSkuCategoryTab = 'ALL';
let skuSwitchCountMap = {};
let lastActivatedBatchSku = '';
let lastInitDataSignature = '';

let scanQueue = [];
let historyScans = [];
let historyOrdersMap = {};
let activeStatusFilter = 'ALL';
let lastHistorySignature = '';
let realtimePollTimer = null;
let scannerRealtimeSyncing = false;

let sessionSentResiSet = new Set();
let lastBatchSummaryInfo = { count: 0, wrongCount: 0 };
let sessionSentBannerTimer = null;
let trackedWrongBatchItems = [];

let html5QrInstance = null;
let cameraTargetMode = 'BATCH';
let toastTimer = null;

function isCurrentUserAdmin() {
  if (!activeUser) return false;
  const role = String(activeUser.role || '').trim().toUpperCase();
  const uname = String(activeUser.username || '').trim().toLowerCase();
  return role === 'ADMIN' || uname === 'admin' || uname === 'valencia';
}

function updateAdminGearVisibility() {
  const gearBtn = document.getElementById('btnSkuGearAdminOnly');
  if (!gearBtn) return;
  if (isCurrentUserAdmin()) {
    gearBtn.classList.remove('hidden');
    gearBtn.classList.add('inline-flex');
  } else {
    gearBtn.classList.add('hidden');
    gearBtn.classList.remove('inline-flex');
  }
}

function detectSkuCategory(skuCode) {
  const clean = String(skuCode || '').trim().toUpperCase();
  if (clean.startsWith('HL')) return 'HL';
  if (clean.startsWith('XYZ')) return 'XYZ';
  if (clean.startsWith('GK')) return 'GKB';
  const prefixMatch = clean.match(/^[A-Z]{2,4}/);
  return prefixMatch ? prefixMatch[0] : 'LAIN';
}

function showScannerToast(msg, type = 'success') {
  const el = document.getElementById('scannerToast');
  const txt = document.getElementById('scannerToastText');
  const iconBox = document.getElementById('scannerToastIcon');
  if (!el || !txt) return;

  const bgMap = {
    success: 'bg-emerald-600',
    error: 'bg-rose-600',
    warn: 'bg-amber-600',
    info: 'bg-indigo-600'
  };
  const iconMap = {
    success: '<svg xmlns="http://www.w3.org/2000/svg" class="w-3.5 h-3.5" viewBox="0 0 20 20" fill="currentColor"><path fill-rule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" clip-rule="evenodd"/></svg>',
    error: '<svg xmlns="http://www.w3.org/2000/svg" class="w-3.5 h-3.5" viewBox="0 0 20 20" fill="currentColor"><path fill-rule="evenodd" d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-7 4a1 1 0 11-2 0 1 1 0 012 0zm-1-9a1 1 0 00-1 1v4a1 1 0 102 0V6a1 1 0 00-1-1z" clip-rule="evenodd"/></svg>',
    warn: '<svg xmlns="http://www.w3.org/2000/svg" class="w-3.5 h-3.5" viewBox="0 0 20 20" fill="currentColor"><path fill-rule="evenodd" d="M8.257 3.099c.765-1.36 2.722-1.36 3.486 0l5.58 9.92c.75 1.334-.213 2.98-1.742 2.98H4.42c-1.53 0-2.493-1.646-1.743-2.98l5.58-9.92zM11 13a1 1 0 11-2 0 1 1 0 012 0zm-1-8a1 1 0 00-1 1v3a1 1 0 002 0V6a1 1 0 00-1-1z" clip-rule="evenodd"/></svg>',
    info: '<svg xmlns="http://www.w3.org/2000/svg" class="w-3.5 h-3.5" viewBox="0 0 20 20" fill="currentColor"><path fill-rule="evenodd" d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-7-4a1 1 0 11-2 0 1 1 0 012 0zM9 9a1 1 0 000 2v3a1 1 0 001 1h1a1 1 0 100-2v-3a1 1 0 00-1-1H9z" clip-rule="evenodd"/></svg>'
  };

  el.className = `fixed top-3 left-1/2 -translate-x-1/2 z-[60] w-[calc(100%-1.25rem)] max-w-md px-3.5 py-2.5 rounded-2xl shadow-xl font-bold text-xs text-white flex items-center justify-between gap-2.5 anim-slide-down ${bgMap[type] || bgMap.success}`;
  if (iconBox) iconBox.innerHTML = iconMap[type] || iconMap.success;
  txt.innerText = msg;
  el.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add('hidden'), 3200);
}

function hideScannerToast() {
  document.getElementById('scannerToast')?.classList.add('hidden');
}

// =========================================================================
// BOOT & HOOK DARI login.js
// =========================================================================
window.onload = async () => {
  const existingSession = getAuthSession();
  if (!existingSession) {
    document.getElementById('loginOverlay')?.classList.remove('hidden');
    setTimeout(() => document.getElementById('loginUsernameInput')?.focus(), 100);
    return;
  }
  applySessionToScannerUI(existingSession);
  await onScannerAuthenticated(existingSession);
};

async function onScannerAuthenticated(session) {
  activeUser = session;
  updateAdminGearVisibility();
  loadPersistedWrongItems();
  loadSkuSwitchStats();
  populateBatchPtCvDropdown();
  await loadBackendInitData();
  await loadScannerHistory(true);
  startRealtimeSyncEngine();
}

// =========================================================================
// PERSISTENSI FLOATING SALAH SCAN (TAHAN REFRESH HINGGA SEMUA BENAR)
// =========================================================================
function getPersistWrongStorageKey() {
  const uid = (activeUser?.user_id || activeUser?.username || 'default').toLowerCase().replace(/[^a-z0-9]/g, '_');
  return `${STORAGE_PERSIST_WRONG_PREFIX}${uid}`;
}

function loadPersistedWrongItems() {
  try {
    const raw = localStorage.getItem(getPersistWrongStorageKey());
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        trackedWrongBatchItems = parsed;
        return;
      }
    }
  } catch (e) {}
  trackedWrongBatchItems = [];
}

function savePersistedWrongItems() {
  try {
    if (trackedWrongBatchItems.length > 0) {
      localStorage.setItem(getPersistWrongStorageKey(), JSON.stringify(trackedWrongBatchItems));
    } else {
      localStorage.removeItem(getPersistWrongStorageKey());
    }
  } catch (e) {}
}

// =========================================================================
// NOTIFIKASI SESI TERKIRIM & KOTAK STATISTIK KE-5
// =========================================================================
function updateSessionSentBannerAndCard(
  lastBatchCount = lastBatchSummaryInfo.count,
  lastBatchWrongCount = lastBatchSummaryInfo.wrongCount,
  showBanner = false,
  customBannerMsg = null
) {
  lastBatchSummaryInfo = { count: lastBatchCount, wrongCount: lastBatchWrongCount };
  const totalSessionSent = sessionSentResiSet.size;
  const bannerEl = document.getElementById('sessionSentBanner');
  const boxEl = document.getElementById('sessionSentBannerBox');
  const iconEl = document.getElementById('sessionSentBadgeIcon');
  const mainTxt = document.getElementById('sessionSentMainText');
  const subTxt = document.getElementById('sessionSentSubText');

  const gridEl = document.getElementById('statsCardsGrid');
  const cardEl = document.getElementById('statCardSession');
  const countEl = document.getElementById('statSessionCount');

  // Update kotak statistik ke-5 (Sesi Kirim) tetap berjalan tanpa memunculkan banner
  if (totalSessionSent > 0 && gridEl && cardEl && countEl) {
    gridEl.className = 'grid grid-cols-2 sm:grid-cols-5 gap-2';
    cardEl.classList.remove('hidden');
    countEl.innerText = totalSessionSent;
  }

  // Banner hanya muncul jika diminta secara eksplisit (showBanner === true)
  if (!showBanner || !bannerEl || !mainTxt || !subTxt) return;

  if (customBannerMsg) {
    boxEl.className = 'bg-sky-50 border-2 border-sky-500 text-sky-950 rounded-2xl px-3.5 py-2.5 shadow-2xs flex items-center justify-between gap-2';
    iconEl.className = 'w-6 h-6 rounded-full bg-sky-600 text-white font-black text-xs flex items-center justify-center shrink-0';
    iconEl.innerHTML = '<svg xmlns="http://www.w3.org/2000/svg" class="w-3.5 h-3.5" viewBox="0 0 20 20" fill="currentColor"><path fill-rule="evenodd" d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-7-4a1 1 0 11-2 0 1 1 0 012 0zM9 9a1 1 0 000 2v3a1 1 0 001 1h1a1 1 0 100-2v-3a1 1 0 00-1-1H9z" clip-rule="evenodd"/></svg>';
    mainTxt.innerText = customBannerMsg.title || 'Data Diperbarui';
    subTxt.className = 'text-[11px] text-sky-800';
    subTxt.innerText = customBannerMsg.sub || 'Admin memperbarui data hasil scan.';
  } else if (totalSessionSent > 0) {
    mainTxt.innerText = `${totalSessionSent} Resi Terkirim di Sesi Ini`;
    if (lastBatchWrongCount > 0) {
      boxEl.className = 'bg-amber-50 border-2 border-amber-500 text-amber-950 rounded-2xl px-3.5 py-2.5 shadow-2xs flex items-center justify-between gap-2';
      iconEl.className = 'w-6 h-6 rounded-full bg-amber-600 text-white font-black text-xs flex items-center justify-center shrink-0';
      iconEl.innerHTML = '<svg xmlns="http://www.w3.org/2000/svg" class="w-3.5 h-3.5" viewBox="0 0 20 20" fill="currentColor"><path fill-rule="evenodd" d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-7 4a1 1 0 11-2 0 1 1 0 012 0zm-1-9a1 1 0 00-1 1v4a1 1 0 102 0V6a1 1 0 00-1-1z" clip-rule="evenodd"/></svg>';
      subTxt.className = 'text-[11px] text-amber-800';
      subTxt.innerText = `Barusan kirim ${lastBatchCount} resi (${lastBatchWrongCount} salah cek pojok kanan atas).`;
    } else {
      boxEl.className = 'bg-emerald-50 border-2 border-emerald-500 text-emerald-950 rounded-2xl px-3.5 py-2.5 shadow-2xs flex items-center justify-between gap-2';
      iconEl.className = 'w-6 h-6 rounded-full bg-emerald-600 text-white font-black text-xs flex items-center justify-center shrink-0';
      iconEl.innerHTML = '<svg xmlns="http://www.w3.org/2000/svg" class="w-3.5 h-3.5" viewBox="0 0 20 20" fill="currentColor"><path fill-rule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" clip-rule="evenodd"/></svg>';
      subTxt.className = 'text-[11px] text-emerald-700';
      subTxt.innerText = `Barusan kirim ${lastBatchCount} resi dan semuanya klop.`;
    }
  }

  bannerEl.classList.remove('hidden');

  // Auto-hide banner setelah 6 detik
  clearTimeout(sessionSentBannerTimer);
  sessionSentBannerTimer = setTimeout(() => {
    closeSessionSentBanner();
  }, 6000);
}

function closeSessionSentBanner() {
  clearTimeout(sessionSentBannerTimer);
  document.getElementById('sessionSentBanner')?.classList.add('hidden');
}

// =========================================================================
// REALTIME SYNC ENGINE
// =========================================================================
function broadcastRealtimeChange(reason) {
  const payload = JSON.stringify({
    source: 'SCANNER',
    reason,
    by: activeUser?.username || 'scanner',
    ts: Date.now()
  });
  try {
    localStorage.setItem(REALTIME_CHANNEL_KEY, payload);
    localStorage.setItem(ADMIN_REALTIME_SIGNAL_KEY, payload);
  } catch (e) {}
}

async function silentRefreshScannerData() {
  if (!activeUser || scannerRealtimeSyncing) return;
  scannerRealtimeSyncing = true;
  try {
    await loadBackendInitData(true);
    await loadScannerHistory(true);
  } catch (e) {
    console.warn('[Scanner Realtime Sync]', e);
  } finally {
    scannerRealtimeSyncing = false;
  }
}

function startRealtimeSyncEngine() {
  if (typeof subscribeWmsRealtime === 'function') {
    subscribeWmsRealtime(
      () => {
        silentRefreshScannerData();
      },
      (status) => {
        const dot = document.getElementById('realtimeSyncDot');
        if (dot && status === 'SUBSCRIBED') {
          dot.innerHTML = '<span class="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse"></span> Live';
        }
      }
    );
  }

  if (realtimePollTimer) clearInterval(realtimePollTimer);
  realtimePollTimer = setInterval(() => {
    if (document.hidden || !activeUser) return;
    silentRefreshScannerData();
  }, 15000);
}

window.addEventListener('focus', () => {
  if (activeUser) silentRefreshScannerData();
});

window.addEventListener('storage', (e) => {
  if ((e.key === REALTIME_CHANNEL_KEY || e.key === ADMIN_REALTIME_SIGNAL_KEY || e.key === STORAGE_MASTER_SKU_KEY) && activeUser) {
    if (e.key === ADMIN_REALTIME_SIGNAL_KEY && e.newValue) {
      try {
        const msg = JSON.parse(e.newValue);
        if (msg.source && msg.source !== 'SCANNER') {
          updateSessionSentBannerAndCard(0, 0, true, {
            title: 'Admin Memperbarui Data',
            sub: 'Data order/SKU terbaru telah disinkronkan.'
          });
        }
      } catch (err) {}
    }
    silentRefreshScannerData();
  }
});

// =========================================================================
// LOAD INIT DATA BACKEND (PT/CV & MASTER LIST SKU ADMIN)
// =========================================================================
function normalizeSkuListClean(arr) {
  const seen = new Set();
  const cleaned = [];
  (arr || []).forEach(raw => {
    const code = String(raw || '').trim().toUpperCase().replace(/\s+/g, '');
    if (!code || seen.has(code)) return;
    seen.add(code);
    cleaned.push(code);
  });
  return cleaned;
}

async function loadBackendInitData(isSilent = false) {
  let remoteScannerSkus = null;

  try {
    const res = await callGasApi({ action: 'get_init_data' });
    if (res && res.status === 'ok') {
      backendSkuUtama = Array.isArray(res.sku_utama) ? res.sku_utama : [];
      if (Array.isArray(res.ptcv_list) && res.ptcv_list.length > 0) {
        ptCvList = res.ptcv_list;
      }
      if (Array.isArray(res.scanner_sku_list) && res.scanner_sku_list.length > 0) {
        remoteScannerSkus = normalizeSkuListClean(res.scanner_sku_list);
      }
    }
  } catch (e) {}

  let nextMasterSkuList = [];
  if (remoteScannerSkus && remoteScannerSkus.length > 0) {
    nextMasterSkuList = remoteScannerSkus;
    try { localStorage.setItem(STORAGE_MASTER_SKU_KEY, JSON.stringify(nextMasterSkuList)); } catch (e) {}
  } else {
    let localMaster = null;
    try {
      const raw = localStorage.getItem(STORAGE_MASTER_SKU_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) {
          localMaster = normalizeSkuListClean(parsed);
        }
      }
    } catch (e) {}

    if (localMaster && localMaster.length > 0) {
      nextMasterSkuList = localMaster;
    } else {
      nextMasterSkuList = [...DEFAULT_SCANNER_SKU_CODES];
      try { localStorage.setItem(STORAGE_MASTER_SKU_KEY, JSON.stringify(nextMasterSkuList)); } catch (e) {}
    }
  }

  const nextSignature = JSON.stringify({
    ptCv: ptCvList.map(p => `${p.kode}|${p.nama}`),
    sku: nextMasterSkuList
  });

  if (isSilent && nextSignature === lastInitDataSignature) {
    return;
  }

  lastInitDataSignature = nextSignature;
  masterSkuList = nextMasterSkuList;

  populateBatchPtCvDropdown();
  renderSkuCategoryTabsAndDropdown();
  renderTop4FrequentSkus();
}

function populateBatchPtCvDropdown() {
  const batchSel = document.getElementById('batchPtCv');
  if (!batchSel) return;
  const prev = batchSel.value;
  batchSel.innerHTML = '<option value="">-- Kosong (Opsional) --</option>' +
    ptCvList.map(p => `<option value="${p.kode}">(${p.kode}) ${p.nama}</option>`).join('');
  batchSel.value = prev;
}

// =========================================================================
// HITUNGAN 4 SKU PALING SERING DIGUNAKAN (BERDASARKAN PERGANTIAN SKU)
// =========================================================================
function getSkuSwitchStorageKey() {
  const uid = (activeUser?.user_id || activeUser?.username || 'default').toLowerCase().replace(/[^a-z0-9]/g, '_');
  return `${STORAGE_SKU_SWITCH_PREFIX}${uid}`;
}

function loadSkuSwitchStats() {
  try {
    const raw = localStorage.getItem(getSkuSwitchStorageKey());
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        skuSwitchCountMap = parsed;
        return;
      }
    }
  } catch (e) {}
  skuSwitchCountMap = {};
}

function saveSkuSwitchStats() {
  try {
    localStorage.setItem(getSkuSwitchStorageKey(), JSON.stringify(skuSwitchCountMap));
  } catch (e) {}
}

function recordSkuBatchActivation(skuCode) {
  const clean = String(skuCode || '').trim().toUpperCase();
  if (!clean) return;
  if (lastActivatedBatchSku === clean) return;

  lastActivatedBatchSku = clean;
  skuSwitchCountMap[clean] = (skuSwitchCountMap[clean] || 0) + 1;
  saveSkuSwitchStats();
  renderTop4FrequentSkus();
}

function renderTop4FrequentSkus() {
  const grid = document.getElementById('top4SkuButtonsGrid');
  if (!grid) return;

  const activeSku = (document.getElementById('batchSkuManual')?.value || '').trim().toUpperCase();
  const masterSet = new Set(masterSkuList);

  const ranked = masterSkuList
    .map((kode, origIdx) => ({
      kode,
      switches: skuSwitchCountMap[kode] || 0,
      origIdx
    }))
    .filter(item => masterSet.has(item.kode))
    .sort((a, b) => (b.switches - a.switches) || (a.origIdx - b.origIdx));

  const top4 = ranked.slice(0, 4);
  if (!top4.length) {
    grid.innerHTML = '<div class="col-span-full text-[11px] text-slate-400 italic py-1 text-center">Daftar SKU belum tersedia.</div>';
    return;
  }

  grid.innerHTML = top4.map(item => {
    const isSelected = activeSku === item.kode;
    const btnCls = isSelected
      ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
      : 'bg-white hover:bg-indigo-50 text-slate-800 border-slate-200';
    return `
      <button type="button" onclick="selectQuickSku('${item.kode}')" class="border rounded-xl px-2 py-1.5 text-left flex items-center justify-between gap-1 transition ${btnCls}">
        <span class="font-mono font-extrabold text-[11px] truncate">${item.kode}</span>
        <span title="Dipakai pada ${item.switches} sesi batch" class="text-[9px] font-bold px-1 rounded shrink-0 ${isSelected ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-500'}">${item.switches}x</span>
      </button>`;
  }).join('');
}

// =========================================================================
// TAB KATEGORI PER JENIS (SEMUA / HL / XYZ / GKB) & DROPDOWN SKU
// =========================================================================
function setSkuCategoryTab(cat) {
  activeSkuCategoryTab = cat;
  renderSkuCategoryTabsAndDropdown();
}

function renderSkuCategoryTabsAndDropdown() {
  const tabsBar = document.getElementById('skuCategoryTabsBar');
  const dropdown = document.getElementById('batchSkuDropdown');
  const activeSku = (document.getElementById('batchSkuManual')?.value || '').trim().toUpperCase();

  const categoryCounts = {};
  const orderedCategories = [];
  masterSkuList.forEach(code => {
    const cat = detectSkuCategory(code);
    if (!categoryCounts[cat]) {
      categoryCounts[cat] = 0;
      orderedCategories.push(cat);
    }
    categoryCounts[cat]++;
  });

  if (activeSkuCategoryTab !== 'ALL' && !categoryCounts[activeSkuCategoryTab]) {
    activeSkuCategoryTab = 'ALL';
  }

  if (tabsBar) {
    const allTabs = [{ key: 'ALL', label: `Semua (${masterSkuList.length})` }].concat(
      orderedCategories.map(cat => ({ key: cat, label: `${cat} (${categoryCounts[cat]})` }))
    );

    tabsBar.innerHTML = allTabs.map(t => {
      const isActive = activeSkuCategoryTab === t.key;
      const cls = isActive
        ? 'bg-indigo-600 text-white border-indigo-600 shadow-2xs'
        : 'bg-white hover:bg-indigo-50 text-slate-600 border-slate-300';
      return `<button type="button" onclick="setSkuCategoryTab('${t.key}')" class="border rounded-lg px-2 py-1 text-[10px] font-extrabold transition ${cls}">${t.label}</button>`;
    }).join('');
  }

  if (dropdown) {
    const filteredSkus = activeSkuCategoryTab === 'ALL'
      ? masterSkuList
      : masterSkuList.filter(c => detectSkuCategory(c) === activeSkuCategoryTab);

    const labelCat = activeSkuCategoryTab === 'ALL' ? 'Semua Jenis' : `Jenis ${activeSkuCategoryTab}`;
    dropdown.innerHTML = `<option value="">-- Pilih SKU ${labelCat} (${filteredSkus.length}) --</option>` +
      filteredSkus.map((kode, i) => `<option value="${kode}">${i + 1}. ${kode}</option>`).join('');

    if (filteredSkus.includes(activeSku)) {
      dropdown.value = activeSku;
    } else {
      dropdown.value = '';
    }
  }
}

function onSelectSkuFromDropdown() {
  const selVal = (document.getElementById('batchSkuDropdown')?.value || '').trim().toUpperCase();
  if (!selVal) return;
  selectQuickSku(selVal);
}

function selectQuickSku(kode) {
  const inp = document.getElementById('batchSkuManual');
  if (inp) {
    inp.value = kode;
    onManualSkuChanged();
  }
}

function clearBatchSkuInput() {
  const inp = document.getElementById('batchSkuManual');
  if (inp) inp.value = '';
  onManualSkuChanged();
}

function onManualSkuChanged() {
  const val = (document.getElementById('batchSkuManual')?.value || '').trim().toUpperCase();
  const clearBtn = document.getElementById('btnClearSkuManual');
  if (clearBtn) clearBtn.classList.toggle('hidden', !val);

  if (val && masterSkuList.includes(val)) {
    const cat = detectSkuCategory(val);
    if (activeSkuCategoryTab !== 'ALL' && activeSkuCategoryTab !== cat) {
      activeSkuCategoryTab = cat;
    }
  }

  renderSkuCategoryTabsAndDropdown();
  renderTop4FrequentSkus();

  const hintEl = document.getElementById('ptCvSuggestHint');
  if (hintEl) {
    const suggested = getSuggestedPtCvBySku(val);
    hintEl.innerText = suggested.length ? `Saran: ${suggested.map(s => s.kode).join('/')}` : '';
  }
}

// =========================================================================
// PENGATURAN MASTER LIST SKU (KHUSUS ROLE ADMIN VIA ICON GERIGI)
// =========================================================================
async function persistMasterSkuListToServer() {
  try {
    localStorage.setItem(STORAGE_MASTER_SKU_KEY, JSON.stringify(masterSkuList));
  } catch (e) {}

  broadcastRealtimeChange('update_master_scanner_sku_list');

  try {
    await callGasApi({
      action: 'save_scanner_sku_list',
      scanner_sku_list: masterSkuList,
      updated_by: activeUser?.username || 'admin'
    });
  } catch (e) {}
}

function openSkuGearModal() {
  if (!isCurrentUserAdmin()) {
    playErrorSound();
    showScannerToast('Akses ditolak: Hanya akun Admin yang dapat mengatur daftar SKU.', 'error');
    return;
  }
  renderAdminSkuManagerList();
  document.getElementById('skuGearModal').classList.remove('hidden');
}

function closeSkuGearModal() {
  document.getElementById('skuGearModal').classList.add('hidden');
  renderSkuCategoryTabsAndDropdown();
  renderTop4FrequentSkus();
}

function renderAdminSkuManagerList() {
  const box = document.getElementById('deviceSkuManagerList');
  if (!box) return;
  if (!masterSkuList.length) {
    box.innerHTML = '<p class="text-xs text-slate-400 text-center py-4 italic">Master list SKU kosong.</p>';
    return;
  }

  box.innerHTML = masterSkuList.map((kode, idx) => {
    const cat = detectSkuCategory(kode);
    return `
      <div class="p-2 rounded-xl border bg-slate-50 border-slate-200 flex items-center justify-between gap-2">
        <div class="flex items-center gap-2 min-w-0">
          <span class="w-5 h-5 rounded-full bg-slate-700 text-white text-[10px] font-black flex items-center justify-center shrink-0">${idx + 1}</span>
          <div class="truncate">
            <div class="flex items-center gap-1.5">
              <span class="font-mono font-extrabold text-xs text-slate-900">${kode}</span>
              <span class="bg-indigo-100 text-indigo-800 text-[9px] font-extrabold px-1.5 py-0.2 rounded">${cat}</span>
            </div>
          </div>
        </div>
        <div class="flex items-center gap-1 shrink-0">
          <button type="button" onclick="moveMasterSkuStep(${idx}, -1)" title="Naik 1 Posisi" class="bg-white border border-slate-200 hover:bg-indigo-100 text-indigo-700 font-bold px-2 py-1 rounded-lg text-[10px]">&uarr;</button>
          <button type="button" onclick="moveMasterSkuStep(${idx}, 1)" title="Turun 1 Posisi" class="bg-white border border-slate-200 hover:bg-slate-200 text-slate-700 font-bold px-2 py-1 rounded-lg text-[10px]">&darr;</button>
          <button type="button" onclick="editMasterSkuItem(${idx})" title="Ubah Kode SKU" class="bg-white border border-slate-200 hover:bg-amber-100 text-amber-800 font-bold px-2 py-1 rounded-lg text-[10px]">Edit</button>
          <button type="button" onclick="deleteMasterSkuItem(${idx})" title="Hapus SKU" class="bg-white border border-slate-200 hover:bg-rose-100 text-rose-700 font-bold px-2 py-1 rounded-lg text-[10px]">&times;</button>
        </div>
      </div>`;
  }).join('');
}

async function addCustomSkuToMaster() {
  if (!isCurrentUserAdmin()) return;
  const inp = document.getElementById('newCustomSkuInput');
  const val = (inp?.value || '').trim().toUpperCase().replace(/\s+/g, '');
  if (!val) return;
  if (masterSkuList.includes(val)) {
    playErrorSound();
    showScannerToast(`SKU ${val} sudah ada di daftar.`, 'warn');
    return;
  }

  const newCat = detectSkuCategory(val);
  let insertAt = masterSkuList.length;
  for (let i = masterSkuList.length - 1; i >= 0; i--) {
    if (detectSkuCategory(masterSkuList[i]) === newCat) {
      insertAt = i + 1;
      break;
    }
  }
  masterSkuList.splice(insertAt, 0, val);

  inp.value = '';
  renderAdminSkuManagerList();
  await persistMasterSkuListToServer();
  playQueuedSound();
  showScannerToast(`SKU ${val} ditambahkan ke kategori ${newCat}.`, 'success');
}

async function moveMasterSkuStep(idx, delta) {
  if (!isCurrentUserAdmin()) return;
  const targetIdx = idx + delta;
  if (targetIdx < 0 || targetIdx >= masterSkuList.length) return;
  const temp = masterSkuList[idx];
  masterSkuList[idx] = masterSkuList[targetIdx];
  masterSkuList[targetIdx] = temp;
  renderAdminSkuManagerList();
  await persistMasterSkuListToServer();
}

async function editMasterSkuItem(idx) {
  if (!isCurrentUserAdmin()) return;
  const oldCode = masterSkuList[idx];
  if (!oldCode) return;
  const nextVal = prompt('Ubah kode SKU:', oldCode);
  if (!nextVal) return;
  const clean = nextVal.trim().toUpperCase().replace(/\s+/g, '');
  if (!clean) return;
  if (clean !== oldCode && masterSkuList.includes(clean)) {
    playErrorSound();
    showScannerToast(`SKU ${clean} sudah ada.`, 'warn');
    return;
  }
  masterSkuList[idx] = clean;
  renderAdminSkuManagerList();
  await persistMasterSkuListToServer();
  showScannerToast(`SKU diperbarui menjadi ${clean}.`, 'success');
}

async function deleteMasterSkuItem(idx) {
  if (!isCurrentUserAdmin()) return;
  const removed = masterSkuList[idx];
  masterSkuList.splice(idx, 1);
  renderAdminSkuManagerList();
  await persistMasterSkuListToServer();
  showScannerToast(`SKU ${removed} dihapus.`, 'info');
}

async function resetMasterSkusToDefault() {
  if (!isCurrentUserAdmin()) return;
  if (!confirm('Kembalikan master list SKU ke 51 SKU default awal (HL, XYZ huruf O, GKB)?')) return;
  masterSkuList = [...DEFAULT_SCANNER_SKU_CODES];
  renderAdminSkuManagerList();
  await persistMasterSkuListToServer();
  showScannerToast('Master list SKU dikembalikan ke 51 SKU default.', 'info');
}

// =========================================================================
// ANTRIAN RESI
// =========================================================================
function findExistingSentResi(resiCode) {
  const clean = String(resiCode || '').trim().toUpperCase();
  if (!clean) return null;
  return historyScans.find(h => String(h.resi || '').trim().toUpperCase() === clean) || null;
}

function addCurrentResiToQueue(overrideResi = '') {
  const ekspedisi = (document.getElementById('batchEkspedisi')?.value || '').trim().toUpperCase();
  const pt_cv = (document.getElementById('batchPtCv')?.value || '').trim().toUpperCase();
  const sku = (document.getElementById('batchSkuManual')?.value || '').trim().toUpperCase().replace(/\s+/g, '');
  const resiInp = document.getElementById('scanResiInput');
  const resi = (overrideResi || resiInp?.value || '').trim().toUpperCase().replace(/\s+/g, '');

  if (!ekspedisi) {
    playErrorSound();
    showScannerToast('Pilih Ekspedisi terlebih dahulu!', 'error');
    return false;
  }
  if (!sku) {
    playErrorSound();
    showScannerToast('Pilih dari list atau ketik SKU dulu!', 'error');
    return false;
  }
  if (!resi) {
    playErrorSound();
    showScannerToast('Scan atau ketik Nomor Resi!', 'error');
    return false;
  }

  if (scanQueue.some(q => q.resi === resi)) {
    playErrorSound();
    showScannerToast(`DUPLIKAT ANTRIAN! Resi ${resi} sudah ada di antrian.`, 'error');
    if (resiInp) resiInp.value = '';
    return false;
  }

  const alreadySent = findExistingSentResi(resi);
  if (alreadySent) {
    playErrorSound();
    const stLabel = alreadySent.status === 'SALAH'
      ? 'SALAH (perbaiki lewat ikon pensil di tabel)'
      : alreadySent.status;
    showScannerToast(`DUPLIKAT RESI! ${resi} sudah pernah dikirim (Status: ${stLabel}).`, 'error');
    if (resiInp) {
      resiInp.value = '';
      resiInp.focus();
    }
    return false;
  }

  scanQueue.push({
    resi,
    sku,
    ekspedisi,
    pt_cv,
    scanOrder: scanQueue.length + 1
  });

  playQueuedSound();
  recordSkuBatchActivation(sku);
  if (resiInp) {
    resiInp.value = '';
    resiInp.focus();
  }
  renderQueueList();
  return true;
}

function removeQueueItem(idx) {
  scanQueue.splice(idx, 1);
  scanQueue.forEach((item, i) => { item.scanOrder = i + 1; });
  renderQueueList();
}

function openResetQueueModal() {
  if (!scanQueue.length) {
    showScannerToast('Antrian resi sudah kosong.', 'info');
    return;
  }
  document.getElementById('resetModalCount').innerText = scanQueue.length;
  document.getElementById('resetQueueModal').classList.remove('hidden');
}

function closeResetQueueModal() {
  document.getElementById('resetQueueModal').classList.add('hidden');
}

function confirmResetScanQueue() {
  scanQueue = [];
  renderQueueList();
  closeResetQueueModal();
  showScannerToast('Semua antrian batch berhasil dihapus.', 'info');
}

function resetScannerBatchForm() {
  const expEl = document.getElementById('batchEkspedisi');
  if (expEl) expEl.value = '';

  const ptEl = document.getElementById('batchPtCv');
  if (ptEl) ptEl.value = '';

  const skuManualEl = document.getElementById('batchSkuManual');
  if (skuManualEl) skuManualEl.value = '';

  const skuDropEl = document.getElementById('batchSkuDropdown');
  if (skuDropEl) skuDropEl.value = '';

  const resiEl = document.getElementById('scanResiInput');
  if (resiEl) resiEl.value = '';

  activeSkuCategoryTab = 'ALL';
  lastActivatedBatchSku = '';
  onManualSkuChanged();
}

function renderQueueList() {
  const box = document.getElementById('queueListContainer');
  const cntEl = document.getElementById('queueCountText');
  const badgeEl = document.getElementById('btnQueueBadge');
  const navBadgeEl = document.getElementById('navQueueBadge');
  if (cntEl) cntEl.innerText = scanQueue.length;
  if (badgeEl) badgeEl.innerText = scanQueue.length;
  if (navBadgeEl) navBadgeEl.innerText = scanQueue.length;
  if (!box) return;

  if (!scanQueue.length) {
    box.innerHTML = `<div class="h-full flex items-center justify-center text-xs text-slate-400 italic">Belum ada resi diantrikan.</div>`;
    return;
  }

  const reversed = [...scanQueue].map((item, idx) => ({ ...item, realIdx: idx })).reverse();
  box.innerHTML = reversed.map(item => `
    <div class="bg-white border border-slate-200 rounded-lg px-2 py-1 flex items-center justify-between gap-1.5 shadow-2xs">
      <div class="flex items-center gap-1.5 min-w-0 flex-1">
        <span class="bg-slate-800 text-white text-[10px] font-mono font-bold px-1.5 py-0.5 rounded shrink-0">#${item.scanOrder}</span>
        <span class="font-mono font-extrabold text-xs text-slate-900 truncate">${item.resi}</span>
      </div>
      <div class="flex items-center gap-1 shrink-0">
        <span class="font-mono font-extrabold text-[10px] sm:text-[11px] bg-indigo-50 text-indigo-700 border border-indigo-200 px-1.5 py-0.5 rounded">${item.sku}</span>
        <span class="text-[10px] sm:text-[11px] font-bold text-slate-600">${item.ekspedisi}</span>
        ${item.pt_cv ? `<span class="bg-amber-100 text-amber-900 text-[9px] sm:text-[10px] font-extrabold px-1 rounded">${item.pt_cv}</span>` : ''}
        <button type="button" onclick="removeQueueItem(${item.realIdx})" title="Hapus dari antrian" class="text-rose-500 hover:bg-rose-100 font-black text-sm px-1.5 leading-none rounded">&times;</button>
      </div>
    </div>
  `).join('');
}

async function submitScanQueueToBackend() {
  if (!scanQueue.length) {
    playErrorSound();
    showScannerToast('Antrian resi masih kosong!', 'warn');
    return;
  }

  unlockScannerAudio();
  const btn = document.getElementById('btnSubmitQueue');
  btn.disabled = true;
  btn.innerHTML = '<span>Mengecek Duplikat &amp; Validasi...</span>';

  try {
    await loadScannerHistory(true);

    const duplicates = [];
    const cleanQueue = [];

    scanQueue.forEach(item => {
      const dup = findExistingSentResi(item.resi);
      if (dup) {
        duplicates.push({ resi: item.resi, status: dup.status });
      } else {
        cleanQueue.push(item);
      }
    });

    if (duplicates.length > 0) {
      playErrorSound();
      const dupListStr = duplicates.map(d => `${d.resi} (${d.status})`).join(', ');
      showScannerToast(`GAGAL KIRIM! Duplikat resi: ${dupListStr}. Hapus dulu dari antrian.`, 'error');
      return;
    }

    const submittedBatch = [...cleanQueue];
    const totalBatch = submittedBatch.length;
    const picLabel = activeUser?.nama_pic || activeUser?.username || 'scanner';

    submittedBatch.forEach(item => {
      if (item.pt_cv) saveLocalScanPtCv(item.resi, item.pt_cv);
    });

    const payloadItems = submittedBatch.map(item => ({
      resi: item.resi,
      sku_scan: item.sku,
      ekspedisi_scan: item.ekspedisi,
      pt_cv: item.pt_cv || '-',
      pic: picLabel
    }));

    const res = await callGasApi({
      action: 'submit_scan_batch',
      pic: picLabel,
      scans: payloadItems
    });

    if (res.status !== 'ok') {
      playErrorSound();
      showScannerToast(res.message || 'Gagal mengirim batch scan.', 'error');
      return;
    }

    // Reset isi sesi agar hanya menyimpan batch yang BARUSAN dikirim (mis: 10 lalu 5 -> tampil 5)
    sessionSentResiSet.clear();
    submittedBatch.forEach(item => sessionSentResiSet.add(item.resi));

    scanQueue = [];
    resetScannerBatchForm();
    renderQueueList();
    broadcastRealtimeChange('submit_scan_batch');
    await loadScannerHistory(true);

    const newWrongBatch = [];
    submittedBatch.forEach((item, idx) => {
      const foundInHist = historyScans.find(h => h.resi === item.resi);
      if (foundInHist && foundInHist.status === 'SALAH') {
        newWrongBatch.push({
          resi: item.resi,
          fromFirst: idx + 1,
          fromLast: totalBatch - idx,
          totalBatch
        });
      }
    });

    updateSessionSentBannerAndCard(totalBatch, newWrongBatch.length, true);
    renderHistorySection();

    if (newWrongBatch.length > 0) {
      newWrongBatch.forEach(nw => {
        const existingIdx = trackedWrongBatchItems.findIndex(x => x.resi === nw.resi);
        if (existingIdx >= 0) trackedWrongBatchItems[existingIdx] = nw;
        else trackedWrongBatchItems.push(nw);
      });
      savePersistedWrongItems();
      playErrorSound();
      syncWrongScanFloatingBanner();
    } else {
      playSuccessSound();
      syncWrongScanFloatingBanner();
    }

    // Pindah otomatis ke Tab Hasil & mulai countdown 15 detik kembali ke Scanner
    switchWorkspaceTab('HASIL', false, true);
  } catch (err) {
    playErrorSound();
    showScannerToast('Error jaringan: ' + err.message, 'error');
  } finally {
    btn.disabled = false;
    btn.innerHTML = `
      <svg xmlns="http://www.w3.org/2000/svg" class="w-4 h-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2.2">
        <path stroke-linecap="round" stroke-linejoin="round" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12" />
      </svg>
      <span>Simpan &amp; Validasi Semua (<span id="btnQueueBadge">${scanQueue.length}</span>)</span>`;
  }
}

// =========================================================================
// FLOATING BANNER SALAH SCAN POJOK KANAN ATAS (TAHAN REFRESH)
// =========================================================================
function syncWrongScanFloatingBanner() {
  const banner = document.getElementById('wrongScanFloatingBanner');
  const countEl = document.getElementById('wrongScanRemainingCount');
  const headline = document.getElementById('wrongScanHeadline');
  const listEl = document.getElementById('wrongScanQuickList');
  if (!banner || !listEl) return;

  const stillWrongList = [];
  let changed = false;

  trackedWrongBatchItems = trackedWrongBatchItems.filter(item => {
    const latestRow = historyScans.find(h => h.resi === item.resi);
    if (latestRow && latestRow.status === 'SALAH') {
      stillWrongList.push({
        ...item,
        scannedSku: latestRow.scanned_sku,
        expectedSku: latestRow.expected_sku || '-'
      });
      return true;
    }
    changed = true;
    return false;
  });

  if (changed) savePersistedWrongItems();

  if (stillWrongList.length === 0) {
    banner.classList.add('hidden');
    return;
  }

  if (countEl) countEl.innerText = stillWrongList.length;
  if (headline) headline.innerText = `${stillWrongList.length} resi belum benar`;

  listEl.innerHTML = stillWrongList.map(w => {
    const isCloserToEnd = w.fromLast <= w.fromFirst;
    const posLabel = isCloserToEnd
      ? `Urutan ke-${w.fromLast} dari TERAKHIR`
      : `Urutan ke-${w.fromFirst} dari PERTAMA`;

    return `
      <button type="button" onclick="scrollToWrongScanRow('${w.resi}')" class="w-full text-left bg-rose-900/95 hover:bg-rose-800 border border-rose-400/60 rounded-xl px-2.5 py-2 flex items-center justify-between gap-2 transition shadow-2xs">
        <div class="min-w-0">
          <div class="flex flex-wrap items-center gap-1">
            <span class="bg-amber-400 text-slate-950 text-[10px] font-black px-1.5 py-0.5 rounded">${posLabel}</span>
            <span class="font-mono font-black text-xs text-white truncate">${w.resi}</span>
          </div>
          <div class="text-[11px] font-mono mt-0.5 text-rose-100 truncate">
            Scan: <b class="text-rose-300 underline">${w.scannedSku}</b> &rarr; Benar: <b class="text-emerald-300">${w.expectedSku}</b>
          </div>
        </div>
        <span class="text-[11px] font-extrabold bg-white text-rose-900 px-2 py-1 rounded-lg shrink-0">Cek &darr;</span>
      </button>`;
  }).join('');

  banner.classList.remove('hidden');
}

function scrollToWrongScanRow(resi) {
  if (currentWorkspaceTab !== 'HASIL') {
    switchWorkspaceTab('HASIL', true, false);
  }

  activeStatusFilter = 'ALL';
  const expEl = document.getElementById('filterHistoryExp');
  if (expEl) expEl.value = '';
  renderHistorySection();

  setTimeout(() => {
    const rowEl = document.getElementById(`hist-row-${resi}`);
    if (rowEl) {
      rowEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
      rowEl.classList.remove('row-highlight-target');
      void rowEl.offsetWidth;
      rowEl.classList.add('row-highlight-target');
    }
  }, 100);
}

// =========================================================================
// RIWAYAT SCAN & VALIDASI SKU/QTY
// =========================================================================
function extractSkuBreakdown(skuStr) {
  const clean = String(skuStr || '').trim().toUpperCase().replace(/\s+/g, '');
  const map = {};
  if (!clean || clean === '-') return map;

  // Normalisasi langsung per token KODE+QTY (tidak bergantung urutan)
  const tokens = clean.match(/([A-Z]+)(\d+)/g);
  if (tokens && tokens.join('') === clean) {
    tokens.forEach(tok => {
      const m = tok.match(/^([A-Z]+)(\d+)$/);
      if (m) {
        map[m[1]] = (map[m[1]] || 0) + (parseInt(m[2], 10) || 1);
      }
    });
    return map;
  }

  // Fallback jika format mengandung SKU khusus dari parseSkuItemsBreakdown
  if (typeof parseSkuItemsBreakdown === 'function') {
    const parsed = parseSkuItemsBreakdown(clean, backendSkuUtama);
    if (parsed && typeof parsed === 'object' && Object.keys(parsed).length > 0) {
      return parsed;
    }
  }

  map[clean] = 1;
  return map;
}

function isSkuAndQtyEqual(skuA, skuB) {
  const mapA = extractSkuBreakdown(skuA);
  const mapB = extractSkuBreakdown(skuB);
  const keysA = Object.keys(mapA).sort();
  const keysB = Object.keys(mapB).sort();
  if (keysA.length === 0 || keysA.length !== keysB.length) return false;
  return keysA.every((k, i) => k === keysB[i] && mapA[k] === mapB[k]);
}

function getLocalScanPtCvMap() {
  try { return JSON.parse(localStorage.getItem(STORAGE_SCAN_PTCV_KEY) || '{}'); } catch (e) { return {}; }
}

function saveLocalScanPtCv(resi, ptCv) {
  const r = String(resi || '').trim().toUpperCase();
  if (!r) return;
  const map = getLocalScanPtCvMap();
  const clean = String(ptCv || '').trim().toUpperCase();
  if (clean && clean !== '-') map[r] = clean;
  else delete map[r];
  try { localStorage.setItem(STORAGE_SCAN_PTCV_KEY, JSON.stringify(map)); } catch (e) {}
}

// =========================================================================
// NOTIFIKASI PERUBAHAN ADMIN (KHUSUS 3 CASE YANG BERDAMPAK KE SCANNER)
// =========================================================================
let lastUserResiStatusMap = new Map();
let isFirstHistoryLoad = true;
let ignoreNextAdminDiffUntil = 0;

function detectAndNotifyAdminChanges(latestMappedRows) {
  const myName = String(activeUser?.nama_pic || activeUser?.username || '').trim().toLowerCase();
  const nextMap = new Map();

  // Filter hanya resi milik PIC scanner yang sedang login
  const myRows = (latestMappedRows || []).filter(r => {
    if (!myName) return false;
    return String(r.pic || '').toLowerCase().includes(myName);
  });

  const fixedByAdmin = [];
  const flaggedWrongByAdmin = [];
  const newlyMatchedByAdmin = [];

  const skipNotify = isFirstHistoryLoad || Date.now() < ignoreNextAdminDiffUntil;

  myRows.forEach(row => {
    const resi = String(row.resi || '').trim().toUpperCase();
    const newStatus = String(row.status || '').trim().toUpperCase();
    if (!resi) return;

    nextMap.set(resi, newStatus);

    if (skipNotify) return;

    const oldStatus = lastUserResiStatusMap.get(resi);
    if (!oldStatus || oldStatus === newStatus) return;

    // CASE 1: SALAH -> BENAR (Admin memperbaiki data / SKU)
    if (oldStatus === 'SALAH' && newStatus === 'BENAR') {
      fixedByAdmin.push(resi);
    }
    // CASE 2: BENAR / BLM_INPUT -> SALAH (Baru terdeteksi salah karena perubahan Admin)
    else if (oldStatus !== 'SALAH' && newStatus === 'SALAH') {
      flaggedWrongByAdmin.push(resi);
    }
    // CASE 3: BLM_INPUT -> BENAR (Data order Admin baru masuk & langsung cocok)
    else if (oldStatus === 'BLM_INPUT' && newStatus === 'BENAR') {
      newlyMatchedByAdmin.push(resi);
    }
  });

  lastUserResiStatusMap = nextMap;
  isFirstHistoryLoad = false;

  if (skipNotify) return;

  // Prioritas notif: Merah (Salah) > Hijau (Diperbaiki) > Biru (Data Masuk)
  if (flaggedWrongByAdmin.length > 0) {
    playErrorSound();
    const msg = flaggedWrongByAdmin.length === 1
      ? `Cek ulang! ${flaggedWrongByAdmin[0]} berubah jadi SALAH oleh Admin`
      : `Cek ulang! ${flaggedWrongByAdmin.length} resi berubah jadi SALAH oleh Admin`;
    showScannerToast(msg, 'error');
    updateSessionSentBannerAndCard(0, 0, true, {
      title: 'Ada Perubahan dari Admin',
      sub: msg
    });
  } else if (fixedByAdmin.length > 0) {
    playSuccessSound();
    const msg = fixedByAdmin.length === 1
      ? `Admin memperbaiki ${fixedByAdmin[0]} → BENAR`
      : `Admin memperbaiki ${fixedByAdmin.length} resi → BENAR`;
    showScannerToast(msg, 'success');
    updateSessionSentBannerAndCard(0, 0, true, {
      title: 'Diperbaiki Admin',
      sub: msg
    });
  } else if (newlyMatchedByAdmin.length > 0) {
    const msg = newlyMatchedByAdmin.length === 1
      ? `Data Admin masuk: ${newlyMatchedByAdmin[0]} sekarang BENAR`
      : `Data Admin masuk: ${newlyMatchedByAdmin.length} resi sekarang BENAR`;
    showScannerToast(msg, 'info');
    updateSessionSentBannerAndCard(0, 0, true, {
      title: 'Data Admin Masuk',
      sub: msg
    });
  }
}

async function loadScannerHistory(isSilent = false) {
  try {
    const res = await callGasApi({ action: 'get_dashboard' });
    if (!res || res.status !== 'ok') return;

    const orders = Array.isArray(res.orders_list) ? res.orders_list : [];
    const scans = Array.isArray(res.scans_list) ? res.scans_list : [];
    const localPtMap = getLocalScanPtCvMap();

    historyOrdersMap = {};
    orders.forEach(o => { historyOrdersMap[o.resi] = o; });

    const mapped = scans.map(s => {
      const ord = historyOrdersMap[s.resi];
      let computedStatus = s.status;

      if (ord) {
        computedStatus = isSkuAndQtyEqual(s.scanned_sku, ord.sku) ? 'BENAR' : 'SALAH';
      } else if (s.expected_sku && s.expected_sku !== '-') {
        computedStatus = isSkuAndQtyEqual(s.scanned_sku, s.expected_sku) ? 'BENAR' : 'SALAH';
      } else {
        computedStatus = 'BLM_INPUT';
      }

      const resolvedPt = (ord && ord.pt_cv && ord.pt_cv !== '-' ? ord.pt_cv : '')
        || (s.pt_cv && s.pt_cv !== '-' ? s.pt_cv : '')
        || (localPtMap[s.resi] || '');

      return {
        ...s,
        status: computedStatus,
        expected_sku: ord ? ord.sku : (s.expected_sku || '-'),
        resolved_pt_cv: resolvedPt
      };
    });

    const newSignature = JSON.stringify(mapped.map(x => `${x.resi}|${x.scanned_sku}|${x.status}|${x.resolved_pt_cv}`));
    if (newSignature !== lastHistorySignature || !isSilent) {
      lastHistorySignature = newSignature;
      historyScans = mapped;
      populateHistoryExpDropdown();
      renderHistorySection();
      syncWrongScanFloatingBanner();
      detectAndNotifyAdminChanges(mapped);
    }
    if (!isSilent) showScannerToast('Data hasil scan diperbarui.', 'info');
  } catch (err) {
    if (!isSilent) showScannerToast('Gagal memuat riwayat: ' + err.message, 'error');
  }
}

function populateHistoryExpDropdown() {
  const sel = document.getElementById('filterHistoryExp');
  if (!sel) return;
  const prev = sel.value;
  const expSet = new Set();
  historyScans.forEach(s => {
    if (s.ekspedisi) expSet.add(getNormalizedScannerExp(s.ekspedisi));
  });
  const sorted = Array.from(expSet).sort();
  sel.innerHTML = '<option value="">Ekspedisi (Semua)</option>' + sorted.map(e => `<option value="${e}">${e}</option>`).join('');
  if (sorted.includes(prev)) sel.value = prev;
}

function setHistoryStatusFilter(st) {
  activeStatusFilter = st;
  renderHistorySection();
}

function renderHistorySection() {
  const picFilter = document.getElementById('filterHistoryPic')?.value || 'MY';
  const expFilter = (document.getElementById('filterHistoryExp')?.value || '').trim().toUpperCase();
  const myPicStr = (activeUser?.nama_pic || activeUser?.username || '').toLowerCase();

  const baseFiltered = historyScans.filter(s => {
    if (picFilter === 'MY' && myPicStr) {
      const rowPic = String(s.pic || '').toLowerCase();
      if (!rowPic.includes(myPicStr)) return false;
    }
    if (expFilter && getNormalizedScannerExp(s.ekspedisi) !== expFilter) return false;
    return true;
  });

  document.getElementById('statTotalCount').innerText = baseFiltered.length;
  document.getElementById('statBenarCount').innerText = baseFiltered.filter(s => s.status === 'BENAR').length;
  document.getElementById('statSalahCount').innerText = baseFiltered.filter(s => s.status === 'SALAH').length;
  document.getElementById('statBlmInputCount').innerText = baseFiltered.filter(s => s.status === 'BLM_INPUT').length;
  if (document.getElementById('statSessionCount')) {
    document.getElementById('statSessionCount').innerText = sessionSentResiSet.size;
  }

  if (sessionSentResiSet.size > 0) {
    updateSessionSentBannerAndCard(lastBatchSummaryInfo.count, lastBatchSummaryInfo.wrongCount, false);
  }

  const cardStyles = {
    ALL: ['statCardAll', 'border-indigo-500'],
    BENAR: ['statCardBenar', 'border-emerald-500'],
    SALAH: ['statCardSalah', 'border-rose-500'],
    BLM_INPUT: ['statCardBlmInput', 'border-amber-500'],
    SESSION: ['statCardSession', 'border-sky-500']
  };
  Object.entries(cardStyles).forEach(([key, [elId, borderCls]]) => {
    const el = document.getElementById(elId);
    if (!el) return;
    el.classList.remove('border-indigo-500', 'border-emerald-500', 'border-rose-500', 'border-amber-500', 'border-sky-500');
    if (activeStatusFilter === key) el.classList.add(borderCls);
  });

  const finalRows = baseFiltered.filter(s => {
    if (activeStatusFilter === 'ALL') return true;
    if (activeStatusFilter === 'SESSION') return sessionSentResiSet.has(s.resi);
    return s.status === activeStatusFilter;
  });

  const tbody = document.getElementById('historyTableBody');
  if (!tbody) return;

  if (!finalRows.length) {
    tbody.innerHTML = '<tr><td colspan="5" class="py-6 text-center text-slate-400 italic">Tidak ada data scan pada filter ini.</td></tr>';
    return;
  }

  tbody.innerHTML = finalRows.map(s => {
    let statusBadge = '<span class="bg-emerald-100 text-emerald-700 font-extrabold px-2 py-0.5 rounded-full text-[10px]">Benar</span>';
    let rowBg = '';
    if (s.status === 'SALAH') {
      statusBadge = '<span class="bg-rose-600 text-white font-extrabold px-2 py-0.5 rounded-full text-[10px]">Salah</span>';
      rowBg = 'bg-rose-50/70';
    } else if (s.status === 'BLM_INPUT') {
      statusBadge = '<span class="bg-amber-100 text-amber-800 font-extrabold px-2 py-0.5 rounded-full text-[10px]">Blm Input</span>';
    }

    const safeScanId = String(s.scan_id || '').replace(/'/g, "\\'");
    const safeResi = String(s.resi || '').replace(/'/g, "\\'");
    const picShort = String(s.pic || '-').split('@')[0];
    const displayExp = getNormalizedScannerExp(s.ekspedisi);

    return `
      <tr id="hist-row-${s.resi}" class="hover:bg-slate-50 transition-colors ${rowBg}">
        <td class="py-2.5 px-2.5 align-top font-bold text-slate-700">
          <div>${displayExp}</div>
          ${s.resolved_pt_cv ? `<span class="inline-block mt-0.5 bg-indigo-100 text-indigo-800 text-[9px] font-extrabold px-1.5 rounded">${s.resolved_pt_cv}</span>` : ''}
        </td>
        <td class="py-2.5 px-2 align-top font-mono font-bold text-slate-900 break-all">${s.resi}</td>
        <td class="py-2.5 px-2 align-top">
          <div class="font-mono font-extrabold text-slate-800">${s.scanned_sku}</div>
          ${s.status === 'SALAH' ? `<div class="text-[9px] font-mono text-rose-700 font-bold">Target: ${s.expected_sku}</div>` : ''}
        </td>
        <td class="py-2.5 px-2 align-top">${statusBadge}</td>
        <td class="py-2.5 px-2.5 align-top text-right whitespace-nowrap">
          <div class="inline-flex items-center justify-end gap-1.5">
            <span class="text-[11px] font-semibold text-slate-600">${picShort}</span>
            <button type="button" onclick="openFrontendEditModal('${safeScanId}', '${safeResi}')" title="Edit Resi, SKU, atau PT/CV" class="p-1.5 rounded-lg bg-slate-100 hover:bg-indigo-100 text-slate-600 hover:text-indigo-700 transition">
              <svg xmlns="http://www.w3.org/2000/svg" class="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2.2">
                <path stroke-linecap="round" stroke-linejoin="round" d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z" />
              </svg>
            </button>
          </div>
        </td>
      </tr>`;
  }).join('');
}

// =========================================================================
// EDIT HASIL SCAN (IKON PENSIL)
// =========================================================================
function getSuggestedPtCvBySku(skuStr) {
  const brk = extractSkuBreakdown(skuStr);
  const prods = Object.keys(brk);
  if (!prods.length) return [];
  return ptCvList.filter(p => {
    const list = (p.produk || []).map(x => String(x || '').trim().toUpperCase()).filter(Boolean);
    return prods.some(pr => list.some(dp => dp === pr || dp.startsWith(pr) || pr.startsWith(dp)));
  });
}

function updateEditPtCvSuggestions() {
  const skuVal = document.getElementById('feEditSkuInput')?.value || '';
  const chipsBox = document.getElementById('feEditPtSuggestChips');
  const selEl = document.getElementById('feEditPtCvSelect');
  if (!selEl) return;

  const curVal = selEl.value;
  const suggested = getSuggestedPtCvBySku(skuVal);
  const sugCodes = new Set(suggested.map(s => s.kode));
  const others = ptCvList.filter(p => !sugCodes.has(p.kode));

  let html = '<option value="">-- Kosong --</option>';
  if (suggested.length > 0) {
    html += `<optgroup label="Disarankan (${suggested.map(s => s.kode).join(', ')})">` +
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
  selEl.innerHTML = html;
  selEl.value = curVal;

  if (chipsBox) {
    chipsBox.innerHTML = suggested.map(p =>
      `<button type="button" onclick="document.getElementById('feEditPtCvSelect').value='${p.kode}'" class="bg-indigo-100 hover:bg-indigo-600 text-indigo-900 hover:text-white text-[10px] font-extrabold px-2 py-0.5 rounded transition">${p.kode}</button>`
    ).join('');
  }
}

function openFrontendEditModal(scanId, resi) {
  const item = historyScans.find(s => (scanId && s.scan_id === scanId) || s.resi === resi);
  if (!item) return;

  document.getElementById('feEditScanId').value = item.scan_id || '';
  document.getElementById('feEditOldResi').value = item.resi;
  document.getElementById('feEditScanExp').value = item.ekspedisi || '';
  document.getElementById('feEditResiInput').value = item.resi;
  document.getElementById('feEditSkuInput').value = item.scanned_sku;

  updateEditPtCvSuggestions();
  document.getElementById('feEditPtCvSelect').value = item.resolved_pt_cv || '';
  document.getElementById('editScanFrontendModal').classList.remove('hidden');
}

function closeFrontendEditModal() {
  document.getElementById('editScanFrontendModal').classList.add('hidden');
}

async function saveFrontendEditScan() {
  const scan_id = document.getElementById('feEditScanId').value.trim();
  const old_resi = document.getElementById('feEditOldResi').value.trim().toUpperCase();
  const resi = document.getElementById('feEditResiInput').value.trim().toUpperCase().replace(/\s+/g, '');
  const sku_scan = document.getElementById('feEditSkuInput').value.trim().toUpperCase().replace(/\s+/g, '');
  const ekspedisi_scan = document.getElementById('feEditScanExp').value.trim().toUpperCase();
  const pt_cv_raw = document.getElementById('feEditPtCvSelect').value.trim().toUpperCase();
  const pt_cv = pt_cv_raw || '-';

  if (!resi || !sku_scan) {
    playErrorSound();
    showScannerToast('Nomor Resi dan SKU wajib diisi!', 'error');
    return;
  }

  const btn = document.getElementById('btnFeSaveEdit');
  btn.disabled = true;
  btn.innerText = 'Menyimpan...';

  try {
    const res = await callGasApi({
      action: 'update_scan_item',
      scan_id,
      old_resi,
      resi,
      sku_scan,
      ekspedisi_scan,
      pt_cv
    });

    if (res.status === 'ok') {
      saveLocalScanPtCv(resi, pt_cv_raw);

      if (old_resi !== resi) {
        const idxTracked = trackedWrongBatchItems.findIndex(x => x.resi === old_resi);
        if (idxTracked >= 0) {
          trackedWrongBatchItems[idxTracked].resi = resi;
          savePersistedWrongItems();
        }
        if (sessionSentResiSet.has(old_resi)) {
          sessionSentResiSet.delete(old_resi);
          sessionSentResiSet.add(resi);
        }
      }

      // Abaikan notif perubahan Admin selama 2.5 detik karena ini hasil edit scanner sendiri
      ignoreNextAdminDiffUntil = Date.now() + 2500;

      closeFrontendEditModal();
      broadcastRealtimeChange('update_scan_item');
      await loadScannerHistory(true);
      syncWrongScanFloatingBanner();

      const updatedRow = historyScans.find(h => h.resi === resi);
      if (updatedRow && updatedRow.status === 'BENAR') {
        playSuccessSound();
        showScannerToast(`Tersimpan! Resi ${resi} (${sku_scan}) sekarang BENAR.`, 'success');
      } else {
        playErrorSound();
        showScannerToast(`Tersimpan, tapi SKU ${sku_scan} masih belum cocok dengan order.`, 'warn');
      }
    } else {
      playErrorSound();
      showScannerToast(res.message || 'Gagal menyimpan perubahan.', 'error');
    }
  } catch (err) {
    playErrorSound();
    showScannerToast('Error: ' + err.message, 'error');
  } finally {
    btn.disabled = false;
    btn.innerText = 'Simpan';
  }
}

// =========================================================================
// KAMERA BARCODE SCANNER
// =========================================================================
function openCameraScanner(mode = 'BATCH') {
  unlockScannerAudio();
  cameraTargetMode = mode;
  document.getElementById('cameraModalTitle').innerText = mode === 'EDIT'
    ? 'Scan Ulang Resi (Mode Edit)'
    : 'Scan Resi ke Antrian';
  document.getElementById('cameraModalSub').innerText = mode === 'EDIT'
    ? 'Barcode yang terbaca langsung mengganti Nomor Resi yang diedit'
    : 'Otomatis menambahkan ke antrian setiap scan berhasil';
  document.getElementById('cameraLastScannedInfo').innerText = '';
  document.getElementById('cameraModal').classList.remove('hidden');

  setTimeout(() => {
    if (html5QrInstance) {
      try { html5QrInstance.clear(); } catch (e) {}
    }
    html5QrInstance = new Html5Qrcode('qrReaderBox');
    html5QrInstance.start(
      { facingMode: 'environment' },
      { fps: 12, qrbox: { width: 250, height: 130 } },
      (decodedText) => {
        const cleanCode = String(decodedText || '').trim().toUpperCase().replace(/\s+/g, '');
        if (!cleanCode) return;

        if (cameraTargetMode === 'EDIT') {
          document.getElementById('feEditResiInput').value = cleanCode;
          playSuccessSound();
          closeCameraScanner();
          showScannerToast(`Resi diganti ke: ${cleanCode}`, 'success');
        } else {
          const added = addCurrentResiToQueue(cleanCode);
          if (added) {
            document.getElementById('cameraLastScannedInfo').innerText = `Terbaca: ${cleanCode}`;
            document.getElementById('cameraLastScannedInfo').className = 'text-center text-xs font-mono font-bold text-emerald-700';
          } else {
            document.getElementById('cameraLastScannedInfo').innerText = `Ditolak / Duplikat: ${cleanCode}`;
            document.getElementById('cameraLastScannedInfo').className = 'text-center text-xs font-mono font-bold text-rose-600';
          }
        }
      },
      () => {}
    ).catch(err => {
      playErrorSound();
      document.getElementById('cameraLastScannedInfo').innerText = 'Kamera tidak dapat diakses: ' + err;
    });
  }, 150);
}

function closeCameraScanner() {
  document.getElementById('cameraModal').classList.add('hidden');
  if (html5QrInstance) {
    html5QrInstance.stop().then(() => html5QrInstance.clear()).catch(() => {});
  }
}