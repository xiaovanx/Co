// =========================================================================
// login.js — Proses Autentikasi Berbasis Sheet "Users" & Hak Akses Role
// Kolom Sheet Users: User_ID | Username | Password | Nama_PIC | Role | Created_At
// =========================================================================

const AUTH_SESSION_KEY = 'wms_auth_session_v9';

function getAuthSession() {
  try {
    const raw = localStorage.getItem(AUTH_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || !parsed.username) return null;
    return parsed;
  } catch (e) {
    return null;
  }
}

function saveAuthSession(userObj) {
  const sessionData = {
    user_id: String(userObj.user_id || userObj.User_ID || '').trim(),
    username: String(userObj.username || userObj.Username || '').trim(),
    nama_pic: String(userObj.nama_pic || userObj.Nama_PIC || userObj.username || '').trim(),
    role: String(userObj.role || userObj.Role || 'SCANNER').trim().toUpperCase(),
    login_at: new Date().toISOString()
  };
  localStorage.setItem(AUTH_SESSION_KEY, JSON.stringify(sessionData));
  return sessionData;
}

function clearAuthSession() {
  localStorage.removeItem(AUTH_SESSION_KEY);
}

function isCurrentUserAdmin() {
  const sess = getAuthSession();
  return Boolean(sess && sess.role === 'ADMIN');
}

function applySessionToScannerUI(session) {
  if (!session) return;
  const headerNameEl = document.getElementById('headerPicName');
  const headerRoleEl = document.getElementById('headerRoleBadge');
  const adminBtnEl = document.getElementById('btnHeaderAdmin');
  const picFilterEl = document.getElementById('filterHistoryPic');
  
  if (headerNameEl) headerNameEl.innerText = session.nama_pic || session.username;
  if (headerRoleEl) headerRoleEl.innerText = session.role;
  
  // Tombol Admin di pojok kanan HANYA muncul jika Role === 'ADMIN'
  if (adminBtnEl) {
    if (session.role === 'ADMIN') {
      adminBtnEl.classList.remove('hidden');
      adminBtnEl.classList.add('inline-flex');
    } else {
      adminBtnEl.classList.add('hidden');
      adminBtnEl.classList.remove('inline-flex');
    }
  }
  
  if (picFilterEl && picFilterEl.options[0]) {
    picFilterEl.options[0].text = `My Scan (${session.nama_pic || session.username})`;
  }
}

async function submitLoginForm() {
  const userInp = document.getElementById('loginUsernameInput');
  const passInp = document.getElementById('loginPasswordInput');
  const errBox = document.getElementById('loginErrorMsg');
  const btn = document.getElementById('btnDoLogin');
  
  const username = (userInp?.value || '').trim();
  const password = (passInp?.value || '').trim();
  
  if (errBox) {
    errBox.classList.add('hidden');
    errBox.innerText = '';
  }
  
  if (!username || !password) {
    if (errBox) {
      errBox.innerText = 'Username dan Password wajib diisi.';
      errBox.classList.remove('hidden');
    }
    return;
  }
  
  if (btn) {
    btn.disabled = true;
    btn.innerText = 'Memverifikasi akun...';
  }
  
  try {
    const res = await callGasApi({
      action: 'login_user',
      username,
      password
    });
    
    if (res && res.status === 'ok' && res.user) {
      const savedSession = saveAuthSession(res.user);
      document.getElementById('loginOverlay')?.classList.add('hidden');
      applySessionToScannerUI(savedSession);
      
      if (typeof onScannerAuthenticated === 'function') {
        await onScannerAuthenticated(savedSession);
      }
    } else {
      if (errBox) {
        errBox.innerText = (res && res.message) ? res.message : 'Username atau Password salah.';
        errBox.classList.remove('hidden');
      }
    }
  } catch (err) {
    if (errBox) {
      errBox.innerText = 'Gagal terhubung ke server: ' + err.message;
      errBox.classList.remove('hidden');
    }
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.innerHTML = 'Masuk &amp; Mulai Scan &rarr;';
    }
  }
}

function toggleLoginPasswordVisibility() {
  const passInp = document.getElementById('loginPasswordInput');
  const eyeBtn = document.getElementById('btnTogglePassEye');
  if (!passInp) return;
  const isPass = passInp.type === 'password';
  passInp.type = isPass ? 'text' : 'password';
  if (eyeBtn) eyeBtn.innerText = isPass ? 'Sembunyikan' : 'Lihat';
}

function openLogoutConfirmModal() {
  document.getElementById('logoutConfirmModal')?.classList.remove('hidden');
}

function closeLogoutConfirmModal() {
  document.getElementById('logoutConfirmModal')?.classList.add('hidden');
}

function confirmScannerLogout() {
  clearAuthSession();
  closeLogoutConfirmModal();
  location.reload();
}