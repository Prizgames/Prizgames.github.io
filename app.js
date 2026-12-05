/**
 * PRIZGAMES - Frontend App
 * ==========================================
 * La URL de la API se configura en public/config.js (window.PRIZGAMES_CONFIG.API_URL)
 * para poder desplegar el frontend fuera de Apps Script sin tocar la lógica.
 */
const API_URL = (window.PRIZGAMES_CONFIG && window.PRIZGAMES_CONFIG.API_URL) || '';

/* ====== CONFIG LOCAL ====== */
const AD_TIMER_SECONDS = 20; // temporizador obligatorio del anuncio (15-30s)
const STORAGE_KEYS = {
  theme: 'pg_theme',
  token: 'pg_token',
  user: 'pg_user',
  hourlyNext: 'pg_hourly_next', // timestamp ms
  dailyClaimDate: 'pg_daily_claim_date',
  streakClaimDate: 'pg_streak_claim_date'
};

/* ====== ESTADO ====== */
const state = {
  user: null,
  token: null,
  config: null,
  currentView: 'dashboard',
  adRunning: false,
  adSecondsLeft: 0,
  adInterval: null,
  hourlyInterval: null,
  pendingRedeemPackage: null
};

/* ====== UTILIDADES ====== */
const $ = (sel, ctx = document) => ctx.querySelector(sel);
const $$ = (sel, ctx = document) => Array.from(ctx.querySelectorAll(sel));

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function formatNumber(n) {
  const num = Number(n || 0);
  return num.toLocaleString('es-ES');
}

function formatDate(value) {
  if (!value) return '-';
  const s = String(value);
  // If already in YYYY-MM-DD HH:mm:ss, display nicely
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/);
  if (m) return `${m[3]}/${m[2]}/${m[1]} ${m[4]}:${m[5]}`;
  const d = new Date(s);
  if (!isNaN(d.getTime())) {
    const dd = String(d.getDate()).padStart(2,'0');
    const mm = String(d.getMonth()+1).padStart(2,'0');
    const yy = d.getFullYear();
    const hh = String(d.getHours()).padStart(2,'0');
    const mi = String(d.getMinutes()).padStart(2,'0');
    return `${dd}/${mm}/${yy} ${hh}:${mi}`;
  }
  return s;
}

function shortDate(value) {
  if (!value) return '-';
  const s = String(value);
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[3]}/${m[2]}/${m[1]}`;
  return formatDate(value);
}

function toast(message, type = 'info', durationMs = 3800) {
  const container = $('#toastContainer');
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.textContent = message;
  container.appendChild(el);
  const ms = Math.max(1200, Number(durationMs) || 3800);
  el.style.animation = `toastIn 0.25s ease, toastOut 0.25s ease ${Math.max(0, ms - 300)}ms forwards`;
  setTimeout(() => { el.remove(); }, ms);
}

function showLoading(show, text = 'Cargando...') {
  const overlay = $('#loadingOverlay');
  const label = overlay ? overlay.querySelector('.loading-text') : null;
  if (label) label.textContent = text;
  if (overlay) overlay.classList.toggle('hidden', !show);
}

function setBtnLoading(btn, loading) {
  if (!btn) return;
  btn.classList.toggle('is-loading', !!loading);
  btn.disabled = !!loading;
}

function isApiConfigured() {
  return API_URL && !API_URL.includes('PEGA_AQUI_TU_URL');
}

async function api(action, payload = {}) {
  if (!isApiConfigured()) {
    throw new Error('Configura la API_URL en public/app.js con la URL de tu Web App de Google Apps Script.');
  }
  const body = { action, ...payload };
  if (state.token) body.token = state.token;
  const res = await fetch(API_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' }, // avoids CORS preflight issues with Apps Script
    body: JSON.stringify(body)
  });
  const text = await res.text();
  let data;
  try { data = JSON.parse(text); } catch (e) {
    throw new Error('Respuesta inválida del servidor. Verifica tu despliegue de Apps Script.');
  }
  return data;
}

function saveSession(token, user) {
  state.token = token;
  state.user = user;
  localStorage.setItem(STORAGE_KEYS.token, token);
  localStorage.setItem(STORAGE_KEYS.user, JSON.stringify(user));
}
function loadSession() {
  const token = localStorage.getItem(STORAGE_KEYS.token);
  const userRaw = localStorage.getItem(STORAGE_KEYS.user);
  if (!token || !userRaw) return null;
  try {
    return { token, user: JSON.parse(userRaw) };
  } catch (e) { return null; }
}
function clearSession() {
  state.token = null;
  state.user = null;
  localStorage.removeItem(STORAGE_KEYS.token);
  localStorage.removeItem(STORAGE_KEYS.user);
}
function updateStoredUser(user) {
  state.user = user;
  localStorage.setItem(STORAGE_KEYS.user, JSON.stringify(user));
}
/* ====== TEMA ====== */
function applyTheme(theme) {
  const t = theme === 'light' ? 'light' : 'dark';
  document.documentElement.setAttribute('data-theme', t);
  localStorage.setItem(STORAGE_KEYS.theme, t);
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', t === 'light' ? '#f3f7fc' : '#060b19');
}
function initTheme() {
  const saved = localStorage.getItem(STORAGE_KEYS.theme) || 'dark';
  applyTheme(saved);
}
function toggleTheme() {
  const current = document.documentElement.getAttribute('data-theme') || 'dark';
  applyTheme(current === 'dark' ? 'light' : 'dark');
}

/* ====== NAVEGACIÓN / VISTAS ====== */
const VIEW_TITLES = {
  dashboard: 'Inicio',
  earn: 'Ganar créditos',
  shop: 'Tienda / Canjes',
  rankings: 'Rankings',
  referrals: 'Referidos',
  profile: 'Mi perfil'
};

function showView(viewName) {
  const name = VIEW_TITLES[viewName] ? viewName : 'dashboard';
  state.currentView = name;
  $$('.view').forEach(v => v.classList.toggle('active', v.id === `view-${name}`));
  $$('.nav-item[data-view]').forEach(btn => btn.classList.toggle('active', btn.dataset.view === name));
  const title = $('#viewTitle');
  if (title) title.textContent = VIEW_TITLES[name] || 'Inicio';
  // close mobile sidebar
  const sidebar = $('.sidebar');
  const overlay = $('#sidebarOverlay');
  if (sidebar) sidebar.classList.remove('open');
  if (overlay) overlay.classList.remove('show');
  // lazy load per view
  if (name === 'dashboard') { refreshMyHistory(); refreshRecentRedeems(); }
  if (name === 'shop') { refreshMyHistory(); refreshMyRedeems(); }
  if (name === 'rankings') { refreshRankings(); refreshRecentRedeems(true); }
  if (name === 'profile') { refreshMe(); }
}

function initNavigation() {
  $$('.nav-item[data-view]').forEach(btn => {
    btn.addEventListener('click', () => showView(btn.dataset.view));
  });
  // any element with data-view-goto
  document.addEventListener('click', (e) => {
    const target = e.target.closest('[data-view-goto]');
    if (target) {
      const view = target.getAttribute('data-view-goto');
      if (view) showView(view);
    }
  });

  // mobile menu
  const mobileBtn = $('#mobileMenuBtn');
  const sidebar = $('.sidebar');
  // create overlay
  let overlay = $('#sidebarOverlay');
  if (!overlay) {
    overlay = document.createElement('div');
    overlay.id = 'sidebarOverlay';
    overlay.className = 'sidebar-overlay';
    document.body.appendChild(overlay);
  }
  if (mobileBtn) {
    mobileBtn.addEventListener('click', () => {
      sidebar.classList.toggle('open');
      overlay.classList.toggle('show', sidebar.classList.contains('open'));
    });
  }
  overlay.addEventListener('click', () => {
    sidebar.classList.remove('open');
    overlay.classList.remove('show');
  });
}

/* ====== AUTH UI ====== */
function showAuth() {
  $('#authScreen').classList.remove('hidden');
  $('#appScreen').classList.add('hidden');
  stopAdTimer();
}
function showApp() {
  $('#authScreen').classList.add('hidden');
  $('#appScreen').classList.remove('hidden');
  renderUser();
  renderConfig();
  showView('dashboard');
}

function switchAuthTab(tab) {
  const isLogin = tab === 'login';
  $$('.auth-tab').forEach(b => b.classList.toggle('active', b.dataset.authTab === tab));
  $('#loginForm').classList.toggle('hidden', !isLogin);
  $('#registerForm').classList.toggle('hidden', isLogin);
  $('#loginError').textContent = '';
  $('#registerError').textContent = '';
}

function initAuthUI() {
  $$('.auth-tab').forEach(btn => {
    btn.addEventListener('click', () => switchAuthTab(btn.dataset.authTab));
  });
  $$('.link-btn[data-switch-auth]').forEach(btn => {
    btn.addEventListener('click', () => switchAuthTab(btn.dataset.switchAuth));
  });

  // password toggles
  $$('.toggle-pass').forEach(btn => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-toggle-pass');
      const input = document.getElementById(id);
      if (!input) return;
      input.type = input.type === 'password' ? 'text' : 'password';
    });
  });

  // Prefill referral from URL
  const params = new URLSearchParams(window.location.search);
  const ref = params.get('ref');
  if (ref) {
    const refInput = $('#regReferral');
    if (refInput) refInput.value = ref.trim();
    switchAuthTab('register');
  }
}
/* ====== RENDER USER / CONFIG ====== */
function renderUser() {
  const u = state.user;
  if (!u) return;
  const credits = Number(u.credits || 0);
  $('#headerBalance').textContent = formatNumber(credits);
  $('#dashBalance').textContent = formatNumber(credits);
  $('#shopBalance').textContent = formatNumber(credits);
  $('#statCredits').textContent = formatNumber(credits);
  $('#profileCredits').textContent = formatNumber(credits) + ' créditos';

  $('#dashUsername').textContent = u.username || 'Jugador';
  $('#headerAvatar').src = u.avatar || 'ft-perfils/avatar1.svg';
  $('#profileAvatar').src = u.avatar || 'ft-perfils/avatar1.svg';
  $('#profileUsername').textContent = u.username || '-';
  $('#profileEmail').textContent = u.email || '-';
  $('#profileId').textContent = u.id || '-';
  $('#profileRefCode').textContent = u.referralCode || '-';
  $('#profileRefCount').textContent = formatNumber(u.totalReferrals || 0);
  $('#profileJoined').textContent = shortDate(u.registeredAt);
  $('#profileLastActive').textContent = formatDate(u.lastActivity);

  $('#statReferrals').textContent = formatNumber(u.totalReferrals || 0);
  $('#statMyCode').textContent = u.referralCode || '----';
  $('#statUserId').textContent = u.id || '----';

  $('#refCodeBig').textContent = u.referralCode || '------';
  $('#refTotalCount').textContent = formatNumber(u.totalReferrals || 0);

  // Referral link
  const link = buildReferralLink(u.referralCode);
  const refInput = $('#refLinkInput');
  if (refInput) refInput.value = link;

  // Founder banner
  const founderBanner = $('#founderBanner');
  if (founderBanner) founderBanner.classList.toggle('hidden', !u.isTop2Founder);
}

function renderConfig() {
  const c = state.config;
  if (!c) return;
  const setText = (id, val) => { const el = document.getElementById(id); if (el) el.textContent = val; };
  setText('dashRewardAd', c.rewardAd ?? 20);
  setText('dashRewardHourly', c.rewardHourly ?? 10);
  setText('dashRewardDaily', c.rewardDailyMission ?? 30);
  setText('earnRewardAd', c.rewardAd ?? 20);
  setText('earnRewardHourly', c.rewardHourly ?? 10);
  setText('earnRewardDaily', c.rewardDailyMission ?? 30);
  setText('earnRewardStreak', c.rewardStreakMission ?? 50);
  renderPackages();
}

function buildReferralLink(code) {
  const base = window.location.origin + window.location.pathname;
  if (!code) return base;
  return base + '?ref=' + encodeURIComponent(code);
}

async function refreshMe(silent = false) {
  if (!state.token) return;
  try {
    const res = await api('me', {});
    if (res.ok && res.user) {
      updateStoredUser(res.user);
      renderUser();
    } else if (!silent && res.error) {
      // If session invalid, logout
      if (String(res.error).toLowerCase().includes('sesión') || String(res.error).toLowerCase().includes('sesion')) {
        handleLogout(true);
        toast('Tu sesión expiró. Inicia sesión de nuevo.', 'error');
      }
    }
  } catch (e) {
    if (!silent) console.warn('refreshMe error', e);
  }
}

async function loadPublicConfig() {
  try {
    const res = await api('getPublicConfig', {});
    if (res.ok && res.config) {
      state.config = res.config;
      renderConfig();
    }
  } catch (e) {
    // fallback defaults
    state.config = {
      rewardAd: 20, rewardHourly: 10, rewardDailyMission: 30, rewardStreakMission: 50,
      packages: defaultPackages()
    };
    renderConfig();
  }
}

function defaultPackages() {
  return [
    { id: 'rbx10',  amount: 10,  credits: 500,  label: '10 Robux' },
    { id: 'rbx40',  amount: 40,  credits: 1800, label: '40 Robux' },
    { id: 'rbx80',  amount: 80,  credits: 3400, label: '80 Robux' },
    { id: 'rbx100', amount: 100, credits: 4200, label: '100 Robux' },
    { id: 'rbx200', amount: 200, credits: 8000, label: '200 Robux' },
    { id: 'rbx400', amount: 400, credits: 15000,label: '400 Robux' }
  ];
}
/* ====== AUTH HANDLERS ====== */
async function handleLogin(e) {
  e.preventDefault();
  const errEl = $('#loginError');
  errEl.textContent = '';
  const email = $('#loginEmail').value.trim();
  const password = $('#loginPassword').value;
  if (!email || !password) { errEl.textContent = 'Completa correo y contraseña.'; return; }

  const btn = $('#loginBtn');
  setBtnLoading(btn, true);
  try {
    const res = await api('login', { email, password });
    if (!res.ok) { errEl.textContent = res.error || 'No se pudo iniciar sesión.'; return; }
    saveSession(res.token, res.user);
    toast('¡Bienvenido de vuelta!', 'success');
    showApp();
    await postLoginLoad();
  } catch (err) {
    errEl.textContent = err.message || 'Error de conexión.';
  } finally {
    setBtnLoading(btn, false);
  }
}

async function handleRegister(e) {
  e.preventDefault();
  const errEl = $('#registerError');
  errEl.textContent = '';
  const username = $('#regUsername').value.trim();
  const email = $('#regEmail').value.trim();
  const password = $('#regPassword').value;
  const referralCode = $('#regReferral').value.trim();
  const avatar = (document.querySelector('input[name="avatar"]:checked') || {}).value || 'ft-perfils/avatar1.svg';

  if (username.length < 3) { errEl.textContent = 'El nombre de usuario debe tener al menos 3 caracteres.'; return; }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { errEl.textContent = 'Ingresa un correo válido.'; return; }
  if (password.length < 6) { errEl.textContent = 'La contraseña debe tener al menos 6 caracteres.'; return; }

  const btn = $('#registerBtn');
  setBtnLoading(btn, true);
  try {
    const res = await api('register', { username, email, password, referralCode, avatar });
    if (!res.ok) { errEl.textContent = res.error || 'No se pudo crear la cuenta.'; return; }
    saveSession(res.token, res.user);
    toast(res.message || 'Cuenta creada con éxito.', 'success');
    showApp();
    await postLoginLoad();
  } catch (err) {
    errEl.textContent = err.message || 'Error de conexión.';
  } finally {
    setBtnLoading(btn, false);
  }
}

async function postLoginLoad() {
  await loadPublicConfig();
  await refreshMe(true);
  renderUser();
  syncDailyMissionUI();
  syncStreakMissionUI();
  syncHourlyUI();
  refreshRecentRedeems();
  refreshMyHistory();
}

function handleLogout(silent = false) {
  clearSession();
  stopAdTimer();
  showAuth();
  switchAuthTab('login');
  if (!silent) toast('Sesión cerrada.', 'info');
}
/* ====== ANUNCIOS (SIMULADO CON TIMER) ====== */
function resetAdUI() {
  $('#adIdle').classList.remove('hidden');
  $('#adRunning').classList.add('hidden');
  $('#adTimerNum').textContent = String(AD_TIMER_SECONDS);
  setAdRingProgress(0);
  const btn = $('#watchAdBtn');
  btn.disabled = false;
  btn.querySelector('.btn-text').textContent = 'Ver anuncio';
}
function setAdRingProgress(pct) {
  const circle = $('#adRingFg');
  if (!circle) return;
  const circumference = 2 * Math.PI * 42; // r=42
  const offset = circumference * (1 - Math.max(0, Math.min(1, pct)));
  circle.style.strokeDasharray = circumference.toFixed(2);
  circle.style.strokeDashoffset = offset.toFixed(2);
}
function stopAdTimer() {
  if (state.adInterval) { clearInterval(state.adInterval); state.adInterval = null; }
  state.adRunning = false;
}

async function startAdFlow() {
  if (state.adRunning) return;
  const msg = $('#adCooldownMsg');
  msg.textContent = '';

  if (!isApiConfigured()) {
    toast('Configura la API_URL en app.js para conectar con el backend.', 'error');
    return;
  }

  state.adRunning = true;
  state.adSecondsLeft = AD_TIMER_SECONDS;
  $('#adIdle').classList.add('hidden');
  $('#adRunning').classList.remove('hidden');
  const btn = $('#watchAdBtn');
  btn.disabled = true;
  btn.querySelector('.btn-text').textContent = 'Viendo anuncio...';
  $('#adTimerNum').textContent = String(state.adSecondsLeft);
  setAdRingProgress(0);

  state.adInterval = setInterval(async () => {
    state.adSecondsLeft -= 1;
    const elapsed = AD_TIMER_SECONDS - state.adSecondsLeft;
    const pct = elapsed / AD_TIMER_SECONDS;
    $('#adTimerNum').textContent = String(Math.max(0, state.adSecondsLeft));
    setAdRingProgress(pct);

    if (state.adSecondsLeft <= 0) {
      stopAdTimer();
      $('#adTimerNum').textContent = '0';
      setAdRingProgress(1);
      btn.querySelector('.btn-text').textContent = 'Acreditando...';
      await claimAdReward();
    }
  }, 1000);
}

async function claimAdReward() {
  const btn = $('#watchAdBtn');
  const msg = $('#adCooldownMsg');
  try {
    const res = await api('claimAd', { clientCompleted: true });
    if (!res.ok) {
      msg.textContent = res.error || 'No se pudo acreditar el anuncio.';
      toast(res.error || 'No se pudo acreditar el anuncio.', 'error');
      resetAdUI();
      return;
    }
    toast(res.message || `+${res.credited} créditos`, 'success');
    if (res.newBalance !== undefined) {
      updateStoredUser({ ...state.user, credits: res.newBalance });
      renderUser();
    } else {
      await refreshMe(true);
    }
    refreshMyHistory();
  } catch (err) {
    msg.textContent = err.message || 'Error de conexión.';
    toast(err.message || 'Error de conexión.', 'error');
  } finally {
    resetAdUI();
  }
}

/* ====== BONUS HORARIO ====== */
function getHourlyNext() {
  const v = localStorage.getItem(STORAGE_KEYS.hourlyNext);
  return v ? Number(v) : 0;
}
function setHourlyNext(ts) {
  localStorage.setItem(STORAGE_KEYS.hourlyNext, String(ts));
}
function formatCountdown(ms) {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `${String(h).padStart(2,'0')}:${String(m).padStart(2,'0')}:${String(s).padStart(2,'0')}`;
  return `${String(m).padStart(2,'0')}:${String(s).padStart(2,'0')}`;
}
function syncHourlyUI() {
  const timerEl = $('#hourlyTimer');
  const btn = $('#claimHourlyBtn');
  const bar = $('#hourlyBar');
  const msg = $('#hourlyCooldownMsg');
  const next = getHourlyNext();
  const now = Date.now();
  const remaining = next - now;
  const totalMs = 60 * 60 * 1000;

  if (remaining > 0) {
    timerEl.textContent = formatCountdown(remaining);
    timerEl.classList.remove('ready');
    btn.disabled = true;
    btn.querySelector('.btn-text').textContent = 'Espera el cooldown';
    const donePct = ((totalMs - remaining) / totalMs) * 100;
    bar.style.width = Math.max(0, Math.min(100, donePct)) + '%';
    msg.textContent = 'Podrás reclamar cuando el contador llegue a 00:00.';
  } else {
    timerEl.textContent = 'Disponible ahora';
    timerEl.classList.add('ready');
    btn.disabled = false;
    btn.querySelector('.btn-text').textContent = 'Reclamar bonus';
    bar.style.width = '100%';
    msg.textContent = '';
  }
}
function startHourlyTicker() {
  if (state.hourlyInterval) clearInterval(state.hourlyInterval);
  state.hourlyInterval = setInterval(syncHourlyUI, 1000);
  syncHourlyUI();
}

async function handleClaimHourly() {
  const btn = $('#claimHourlyBtn');
  const msg = $('#hourlyCooldownMsg');
  msg.textContent = '';
  setBtnLoading(btn, true);
  try {
    const res = await api('claimHourly', {});
    if (!res.ok) {
      msg.textContent = res.error || 'No se pudo reclamar.';
      toast(res.error || 'No se pudo reclamar.', 'error');
      // If server says cooldown remaining, sync
      if (res.cooldownRemainingMs) {
        setHourlyNext(Date.now() + Number(res.cooldownRemainingMs));
        syncHourlyUI();
      }
      return;
    }
    toast(res.message || `+${res.credited} créditos`, 'success');
    const nextMs = Number(res.nextClaimMs || 3600000);
    setHourlyNext(Date.now() + nextMs);
    syncHourlyUI();
    if (res.newBalance !== undefined) {
      updateStoredUser({ ...state.user, credits: res.newBalance });
      renderUser();
    } else {
      await refreshMe(true);
    }
    refreshMyHistory();
  } catch (err) {
    msg.textContent = err.message || 'Error de conexión.';
    toast(err.message || 'Error de conexión.', 'error');
  } finally {
    setBtnLoading(btn, false);
  }
}
/* ====== MISIONES DIARIAS ====== */
function todayStr() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth()+1).padStart(2,'0');
  const day = String(d.getDate()).padStart(2,'0');
  return `${y}-${m}-${day}`;
}
function isClaimedToday(key) {
  return localStorage.getItem(key) === todayStr();
}
function markClaimedToday(key) {
  localStorage.setItem(key, todayStr());
}
function syncDailyMissionUI() {
  const claimed = isClaimedToday(STORAGE_KEYS.dailyClaimDate);
  const status = $('#dailyMissionStatus');
  const btn = $('#claimDailyBtn');
  const msg = $('#dailyCooldownMsg');
  if (claimed) {
    status.classList.add('claimed');
    status.querySelector('.mission-status-text').textContent = 'Reclamada hoy. Vuelve mañana.';
    btn.disabled = true;
    btn.querySelector('.btn-text').textContent = 'Ya reclamada hoy';
    msg.textContent = 'Se reinicia cada día.';
  } else {
    status.classList.remove('claimed');
    status.querySelector('.mission-status-text').textContent = 'Disponible hoy';
    btn.disabled = false;
    btn.querySelector('.btn-text').textContent = 'Reclamar misión diaria';
    msg.textContent = '';
  }
}
function syncStreakMissionUI() {
  const claimed = isClaimedToday(STORAGE_KEYS.streakClaimDate);
  const status = $('#streakMissionStatus');
  const btn = $('#claimStreakBtn');
  const msg = $('#streakCooldownMsg');
  if (claimed) {
    status.classList.add('claimed');
    status.querySelector('.mission-status-text').textContent = 'Reclamada hoy. Vuelve mañana.';
    btn.disabled = true;
    btn.querySelector('.btn-text').textContent = 'Ya reclamada hoy';
    msg.textContent = 'Se reinicia cada día.';
  } else {
    status.classList.remove('claimed');
    status.querySelector('.mission-status-text').textContent = 'Disponible hoy';
    btn.disabled = false;
    btn.querySelector('.btn-text').textContent = 'Reclamar misión actividad';
    msg.textContent = '';
  }
}

async function handleClaimDailyMission(missionId, btnId, msgId, storageKey, syncFn) {
  const btn = document.getElementById(btnId);
  const msg = document.getElementById(msgId);
  msg.textContent = '';
  setBtnLoading(btn, true);
  try {
    const res = await api('claimDailyMission', { missionId });
    if (!res.ok) {
      msg.textContent = res.error || 'No se pudo reclamar.';
      toast(res.error || 'No se pudo reclamar.', 'error');
      // If server says already claimed, mark locally too
      if (String(res.error || '').toLowerCase().includes('ya reclamaste')) {
        markClaimedToday(storageKey);
        syncFn();
      }
      return;
    }
    markClaimedToday(storageKey);
    syncFn();
    toast(res.message || `+${res.credited} créditos`, 'success');
    if (res.newBalance !== undefined) {
      updateStoredUser({ ...state.user, credits: res.newBalance });
      renderUser();
    } else {
      await refreshMe(true);
    }
    refreshMyHistory();
  } catch (err) {
    msg.textContent = err.message || 'Error de conexión.';
    toast(err.message || 'Error de conexión.', 'error');
  } finally {
    setBtnLoading(btn, false);
  }
}
/* ====== TIENDA / PAQUETES ====== */
function getPackages() {
  return (state.config && Array.isArray(state.config.packages) && state.config.packages.length)
    ? state.config.packages
    : defaultPackages();
}

function renderPackages() {
  const grid = $('#packagesGrid');
  if (!grid) return;
  const pkgs = getPackages();
  const userCredits = Number(state.user?.credits || 0);
  grid.innerHTML = pkgs.map((p, idx) => {
    const canAfford = userCredits >= Number(p.credits);
    const featured = p.amount === 80 || p.amount === 100;
    const tag = p.amount === 100 ? '<span class="package-tag">Popular</span>' : (p.amount === 80 ? '<span class="package-tag">Recomendado</span>' : '');
    return `
      <div class="package-card glass ${featured ? 'featured' : ''}">
        ${tag}
        <div class="package-icon">💎</div>
        <div class="package-game">Roblox</div>
        <div class="package-amount">${escapeHtml(String(p.amount))}<span>Robux</span></div>
        <div class="package-price">${formatNumber(p.credits)} créditos</div>
        <button class="btn ${canAfford ? 'btn-primary' : 'btn-ghost'} btn-full" data-redeem-id="${escapeHtml(p.id)}" ${canAfford ? '' : ''}>
          ${canAfford ? 'Canjear' : 'Ver canje'}
        </button>
        <p class="package-note">${canAfford ? 'Saldo suficiente' : `Te faltan ${formatNumber(Number(p.credits) - userCredits)} créditos`}</p>
      </div>
    `;
  }).join('');

  // bind
  $$('#packagesGrid [data-redeem-id]').forEach(btn => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-redeem-id');
      const pkg = getPackages().find(x => x.id === id);
      if (pkg) openRedeemModal(pkg);
    });
  });
}

/* ====== MODAL CANJE ====== */
function openRedeemModal(pkg) {
  state.pendingRedeemPackage = pkg;
  $('#redeemPackageId').value = pkg.id;
  $('#redeemPkgLabel').textContent = `Roblox - ${pkg.label || (pkg.amount + ' Robux')}`;
  $('#redeemPkgCost').textContent = `${formatNumber(pkg.credits)} créditos`;
  $('#redeemUserBalance').textContent = `${formatNumber(state.user?.credits || 0)} créditos`;
  $('#redeemError').textContent = '';

  // reset contact fields
  const waRadio = document.querySelector('input[name="contactMethod"][value="WhatsApp"]');
  if (waRadio) waRadio.checked = true;
  updateContactMethodUI();
  $('#phoneNumber').value = '';
  $('#contactEmail').value = '';
  // default email to user's email
  if (state.user?.email) $('#contactEmail').value = state.user.email;

  openModal('redeemModal');
}

function closeRedeemModal() {
  closeModal('redeemModal');
  state.pendingRedeemPackage = null;
}

function updateContactMethodUI() {
  const method = (document.querySelector('input[name="contactMethod"]:checked') || {}).value || 'WhatsApp';
  $('#whatsappFields').classList.toggle('hidden', method !== 'WhatsApp');
  $('#emailFields').classList.toggle('hidden', method !== 'Correo');
}

async function handleRedeemSubmit(e) {
  e.preventDefault();
  const errEl = $('#redeemError');
  errEl.textContent = '';

  const pkg = state.pendingRedeemPackage;
  if (!pkg) { errEl.textContent = 'Selecciona un paquete.'; return; }

  const credits = Number(state.user?.credits || 0);
  if (credits < Number(pkg.credits)) {
    errEl.textContent = 'No tienes créditos suficientes para este canje.';
    return;
  }

  const method = (document.querySelector('input[name="contactMethod"]:checked') || {}).value || 'WhatsApp';
  let contactValue = '';

  if (method === 'WhatsApp') {
    const code = $('#countryCode').value.trim();
    const phone = $('#phoneNumber').value.trim().replace(/[\s\-().]/g, '');
    if (!code) { errEl.textContent = 'Selecciona el código de país.'; return; }
    if (!/^\d{6,15}$/.test(phone)) { errEl.textContent = 'Ingresa un número de WhatsApp válido (solo números, 6 a 15 dígitos).'; return; }
    contactValue = `${code} ${phone}`;
  } else {
    const email = $('#contactEmail').value.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { errEl.textContent = 'Ingresa un correo electrónico válido.'; return; }
    contactValue = email;
  }

  const btn = $('#redeemSubmitBtn');
  setBtnLoading(btn, true);
  try {
    const res = await api('createRedeem', {
      packageId: pkg.id,
      contactType: method,
      contactValue
    });
    if (!res.ok) {
      errEl.textContent = res.error || 'No se pudo crear la solicitud.';
      return;
    }
    toast(res.message || 'Solicitud de canje creada. Está en proceso.', 'success', 5000);
    closeRedeemModal();
    if (res.newBalance !== undefined) {
      updateStoredUser({ ...state.user, credits: res.newBalance });
    } else {
      await refreshMe(true);
    }
    renderUser();
    renderPackages();
    refreshMyHistory();
    refreshMyRedeems();
    refreshRecentRedeems();
    showAfterRedeemNotice(method);
  } catch (err) {
    errEl.textContent = err.message || 'Error de conexión.';
  } finally {
    setBtnLoading(btn, false);
  }
}

function showAfterRedeemNotice(method) {
  const msg = method === 'WhatsApp'
    ? 'Tu solicitud está en proceso. Recibirás tu código por WhatsApp y una notificación por correo electrónico (Google/Gmail) cuando tu código haya sido entregado.'
    : 'Tu solicitud está en proceso. Recibirás tu código por correo electrónico y una notificación por Gmail cuando tu código haya sido entregado.';
  openConfirmModal('Solicitud en proceso', msg, { okText: 'Entendido', cancelText: null });
}
/* ====== RANKINGS / TABLAS ====== */
function renderRankCredits(rows) {
  const tbody = $('#rankCreditsTable');
  if (!tbody) return;
  if (!rows || !rows.length) {
    tbody.innerHTML = '<tr><td colspan="3" class="table-empty">Aún no hay usuarios para mostrar.</td></tr>';
    return;
  }
  tbody.innerHTML = rows.map((u, i) => {
    const rank = i + 1;
    const rankClass = rank === 1 ? 'top1' : rank === 2 ? 'top2' : rank === 3 ? 'top3' : '';
    const founder = u.isTop2Founder ? '<span class="badge badge-founder">Fundador Top 2</span>' : '';
    return `
      <tr>
        <td class="t-rank ${rankClass}">#${rank}</td>
        <td>
          <div class="t-user">
            <img class="t-avatar" src="${escapeHtml(u.avatar || 'ft-perfils/avatar1.svg')}" alt="Avatar">
            <span class="t-name">${escapeHtml(u.username || 'Usuario')}${founder}</span>
          </div>
        </td>
        <td><strong>${formatNumber(u.credits || 0)}</strong></td>
      </tr>
    `;
  }).join('');
}

function renderRankReferrers(rows) {
  const tbody = $('#rankReferrersTable');
  if (!tbody) return;
  if (!rows || !rows.length) {
    tbody.innerHTML = '<tr><td colspan="3" class="table-empty">Todavía no hay referidos registrados.</td></tr>';
    return;
  }
  tbody.innerHTML = rows.map((u, i) => {
    const rank = i + 1;
    const rankClass = rank === 1 ? 'top1' : rank === 2 ? 'top2' : rank === 3 ? 'top3' : '';
    return `
      <tr>
        <td class="t-rank ${rankClass}">#${rank}</td>
        <td>
          <div class="t-user">
            <img class="t-avatar" src="${escapeHtml(u.avatar || 'ft-perfils/avatar1.svg')}" alt="Avatar">
            <span class="t-name">${escapeHtml(u.username || 'Usuario')}</span>
          </div>
        </td>
        <td><strong>${formatNumber(u.totalReferrals || 0)}</strong></td>
      </tr>
    `;
  }).join('');
}

async function refreshRankings() {
  try {
    const res = await api('getRankings', {});
    if (!res.ok) throw new Error(res.error || 'No se pudo cargar rankings');
    renderRankCredits(res.topCredits || []);
    renderRankReferrers(res.topReferrers || []);
  } catch (err) {
    console.warn('rankings error', err);
    const msg = `<tr><td colspan="3" class="table-empty">No se pudieron cargar los rankings.</td></tr>`;
    if ($('#rankCreditsTable')) $('#rankCreditsTable').innerHTML = msg;
    if ($('#rankReferrersTable')) $('#rankReferrersTable').innerHTML = msg;
  }
}

function statusBadge(status) {
  const s = String(status || '').toLowerCase();
  if (s === 'entregado') return '<span class="badge badge-done">Entregado</span>';
  return '<span class="badge badge-pending">Pendiente</span>';
}

function renderRecentRedeemsTable(rows, targetId) {
  const tbody = document.getElementById(targetId);
  if (!tbody) return;
  if (!rows || !rows.length) {
    tbody.innerHTML = `<tr><td colspan="5" class="table-empty">Aún no hay canjes registrados.</td></tr>`;
    return;
  }
  tbody.innerHTML = rows.map(r => `
    <tr>
      <td>${escapeHtml(formatDate(r.fecha))}</td>
      <td>${escapeHtml(r.username || '-')}</td>
      <td>${escapeHtml(r.paquete || '-')}</td>
      <td>${formatNumber(r.creditos || 0)}</td>
      <td>${statusBadge(r.estado)}</td>
    </tr>
  `).join('');
}

async function refreshRecentRedeems(rankingsOnly = false) {
  try {
    const res = await api('getRecentRedeems', {});
    if (!res.ok) throw new Error(res.error || 'No se pudo cargar canjes');
    const rows = res.redeems || [];
    // Dashboard table (has 5 columns in same order? let's check)
    const dashTbody = $('#dashRecentRedeems');
    if (dashTbody && !rankingsOnly) {
      if (!rows.length) {
        dashTbody.innerHTML = '<tr><td colspan="5" class="table-empty">Aún no hay canjes registrados.</td></tr>';
      } else {
        dashTbody.innerHTML = rows.slice(0, 10).map(r => `
          <tr>
            <td>
              <div class="t-user">
                <span class="t-name">${escapeHtml(r.username || '-')}</span>
              </div>
            </td>
            <td>${escapeHtml(r.paquete || '-')}</td>
            <td>${formatNumber(r.creditos || 0)}</td>
            <td>${statusBadge(r.estado)}</td>
            <td>${escapeHtml(formatDate(r.fecha))}</td>
          </tr>
        `).join('');
      }
    }
    // Rankings table
    const rankTbody = $('#rankRedeemsTable');
    if (rankTbody) {
      if (!rows.length) {
        rankTbody.innerHTML = '<tr><td colspan="5" class="table-empty">Aún no hay canjes registrados.</td></tr>';
      } else {
        rankTbody.innerHTML = rows.slice(0, 30).map(r => `
          <tr>
            <td>${escapeHtml(formatDate(r.fecha))}</td>
            <td>${escapeHtml(r.username || '-')}</td>
            <td>${escapeHtml(r.paquete || '-')}</td>
            <td>${formatNumber(r.creditos || 0)}</td>
            <td>${statusBadge(r.estado)}</td>
          </tr>
        `).join('');
      }
    }
  } catch (err) {
    console.warn('recent redeems error', err);
  }
}

function renderHistoryList(rows) {
  const container = $('#dashHistoryList');
  if (!container) return;
  if (!rows || !rows.length) {
    container.innerHTML = `
      <div class="empty-state small">
        <span class="empty-icon">📭</span>
        <p>Aún no hay movimientos. ¡Empieza a ganar créditos!</p>
      </div>`;
    return;
  }
  container.innerHTML = rows.slice(0, 8).map(r => {
    const amount = String(r.cantidad ?? '');
    const isPos = amount.trim().startsWith('+');
    const isNeg = amount.trim().startsWith('-');
    const cls = isPos ? 'pos' : (isNeg ? 'neg' : '');
    return `
      <div class="history-item">
        <div class="hi-left">
          <span class="hi-type">${escapeHtml(r.tipo || 'Movimiento')}</span>
          <span class="hi-date">${escapeHtml(formatDate(r.fecha))}</span>
        </div>
        <div class="hi-amount ${cls}">${escapeHtml(amount)} 💎</div>
      </div>
    `;
  }).join('');
}

function renderHistoryTable(rows) {
  const tbody = $('#myHistoryTable');
  if (!tbody) return;
  if (!rows || !rows.length) {
    tbody.innerHTML = '<tr><td colspan="4" class="table-empty">No hay movimientos todavía.</td></tr>';
    return;
  }
  tbody.innerHTML = rows.map(r => {
    const amount = String(r.cantidad ?? '');
    const isPos = amount.trim().startsWith('+');
    const isNeg = amount.trim().startsWith('-');
    const color = isPos ? 'style="color:var(--success);font-weight:700;"' : (isNeg ? 'style="color:#ff7e96;font-weight:700;"' : '');
    return `
      <tr>
        <td>${escapeHtml(formatDate(r.fecha))}</td>
        <td>${escapeHtml(r.tipo || '-')}</td>
        <td ${color}>${escapeHtml(amount)}</td>
        <td>${escapeHtml(String(r.saldo ?? '-'))}</td>
      </tr>
    `;
  }).join('');
}

async function refreshMyHistory() {
  if (!state.token) return;
  try {
    const res = await api('getMyHistory', {});
    if (!res.ok) throw new Error(res.error || 'Error');
    const rows = res.history || [];
    renderHistoryList(rows);
    renderHistoryTable(rows);
  } catch (err) {
    // silent fail for history
    console.warn('history error', err);
  }
}

function renderMyRedeemsTable(rows) {
  const tbody = $('#myRedeemsTable');
  if (!tbody) return;
  if (!rows || !rows.length) {
    tbody.innerHTML = '<tr><td colspan="6" class="table-empty">No has hecho solicitudes de canje todavía.</td></tr>';
    return;
  }
  tbody.innerHTML = rows.map(r => {
    const code = r.codigoEntregado ? `<span class="mono" style="color:var(--accent);font-weight:700;">${escapeHtml(r.codigoEntregado)}</span>` : '<span class="muted">—</span>';
    return `
      <tr>
        <td>${escapeHtml(formatDate(r.fecha))}</td>
        <td>${escapeHtml(r.paquete || '-')}</td>
        <td>${formatNumber(r.creditos || 0)}</td>
        <td>${escapeHtml(r.tipoContacto || '-')}: ${escapeHtml(r.datoContacto || '')}</td>
        <td>${statusBadge(r.estado)}</td>
        <td>${code}</td>
      </tr>
    `;
  }).join('');
}

async function refreshMyRedeems() {
  if (!state.token) return;
  try {
    const res = await api('getMyRedeems', {});
    if (!res.ok) throw new Error(res.error || 'Error');
    renderMyRedeemsTable(res.redeems || []);
  } catch (err) {
    console.warn('my redeems error', err);
  }
}
/* ====== MODALES ====== */
function openModal(id) {
  const m = document.getElementById(id);
  if (!m) return;
  m.classList.remove('hidden');
  m.setAttribute('aria-hidden', 'false');
  document.body.style.overflow = 'hidden';
}
function closeModal(id) {
  const m = document.getElementById(id);
  if (!m) return;
  m.classList.add('hidden');
  m.setAttribute('aria-hidden', 'true');
  // only restore scroll if no other modals open
  if (!$('.modal:not(.hidden)')) document.body.style.overflow = '';
}

let confirmResolve = null;
function openConfirmModal(title, message, opts = {}) {
  $('#confirmModalTitle').textContent = title || 'Confirmar';
  $('#confirmModalMessage').textContent = message || '';
  const okBtn = $('#confirmOkBtn');
  const cancelBtn = $('#confirmCancelBtn');
  okBtn.textContent = opts.okText || 'Aceptar';
  if (opts.cancelText === null) {
    cancelBtn.classList.add('hidden');
  } else {
    cancelBtn.classList.remove('hidden');
    cancelBtn.textContent = opts.cancelText || 'Cancelar';
  }
  openModal('confirmModal');
  return new Promise((resolve) => { confirmResolve = resolve; });
}
function closeConfirmModal(result) {
  closeModal('confirmModal');
  if (confirmResolve) { confirmResolve(result); confirmResolve = null; }
}

/* ====== PAÍSES (CÓDIGOS TELEFÓNICOS) ====== */
const COUNTRIES = [
  { code: '+93', name: 'Afganistán', flag: '🇦🇫' },
  { code: '+355', name: 'Albania', flag: '🇦🇱' },
  { code: '+49', name: 'Alemania', flag: '🇩🇪' },
  { code: '+376', name: 'Andorra', flag: '🇦🇩' },
  { code: '+244', name: 'Angola', flag: '🇦🇴' },
  { code: '+1264', name: 'Anguila', flag: '🇦🇮' },
  { code: '+1268', name: 'Antigua y Barbuda', flag: '🇦🇬' },
  { code: '+966', name: 'Arabia Saudita', flag: '🇸🇦' },
  { code: '+213', name: 'Argelia', flag: '🇩🇿' },
  { code: '+54', name: 'Argentina', flag: '🇦🇷' },
  { code: '+374', name: 'Armenia', flag: '🇦🇲' },
  { code: '+297', name: 'Aruba', flag: '🇦🇼' },
  { code: '+61', name: 'Australia', flag: '🇦🇺' },
  { code: '+43', name: 'Austria', flag: '🇦🇹' },
  { code: '+994', name: 'Azerbaiyán', flag: '🇦🇿' },
  { code: '+1242', name: 'Bahamas', flag: '🇧🇸' },
  { code: '+973', name: 'Baréin', flag: '🇧🇭' },
  { code: '+880', name: 'Bangladés', flag: '🇧🇩' },
  { code: '+1246', name: 'Barbados', flag: '🇧🇧' },
  { code: '+32', name: 'Bélgica', flag: '🇧🇪' },
  { code: '+501', name: 'Belice', flag: '🇧🇿' },
  { code: '+229', name: 'Benín', flag: '🇧🇯' },
  { code: '+1441', name: 'Bermudas', flag: '🇧🇲' },
  { code: '+375', name: 'Bielorrusia', flag: '🇧🇾' },
  { code: '+591', name: 'Bolivia', flag: '🇧🇴' },
  { code: '+387', name: 'Bosnia y Herzegovina', flag: '🇧🇦' },
  { code: '+267', name: 'Botsuana', flag: '🇧🇼' },
  { code: '+55', name: 'Brasil', flag: '🇧🇷' },
  { code: '+673', name: 'Brunéi', flag: '🇧🇳' },
  { code: '+359', name: 'Bulgaria', flag: '🇧🇬' },
  { code: '+226', name: 'Burkina Faso', flag: '🇧🇫' },
  { code: '+257', name: 'Burundi', flag: '🇧🇮' },
  { code: '+975', name: 'Bután', flag: '🇧🇹' },
  { code: '+238', name: 'Cabo Verde', flag: '🇨🇻' },
  { code: '+855', name: 'Camboya', flag: '🇰🇭' },
  { code: '+237', name: 'Camerún', flag: '🇨🇲' },
  { code: '+1', name: 'Canadá', flag: '🇨🇦' },
  { code: '+974', name: 'Catar', flag: '🇶🇦' },
  { code: '+235', name: 'Chad', flag: '🇹🇩' },
  { code: '+56', name: 'Chile', flag: '🇨🇱' },
  { code: '+86', name: 'China', flag: '🇨🇳' },
  { code: '+357', name: 'Chipre', flag: '🇨🇾' },
  { code: '+57', name: 'Colombia', flag: '🇨🇴' },
  { code: '+269', name: 'Comoras', flag: '🇰🇲' },
  { code: '+242', name: 'Congo', flag: '🇨🇬' },
  { code: '+243', name: 'Congo (R.D.)', flag: '🇨🇩' },
  { code: '+850', name: 'Corea del Norte', flag: '🇰🇵' },
  { code: '+82', name: 'Corea del Sur', flag: '🇰🇷' },
  { code: '+225', name: 'Costa de Marfil', flag: '🇨🇮' },
  { code: '+506', name: 'Costa Rica', flag: '🇨🇷' },
  { code: '+385', name: 'Croacia', flag: '🇭🇷' },
  { code: '+53', name: 'Cuba', flag: '🇨🇺' },
  { code: '+599', name: 'Curazao', flag: '🇨🇼' },
  { code: '+45', name: 'Dinamarca', flag: '🇩🇰' },
  { code: '+1767', name: 'Dominica', flag: '🇩🇲' },
  { code: '+593', name: 'Ecuador', flag: '🇪🇨' },
  { code: '+20', name: 'Egipto', flag: '🇪🇬' },
  { code: '+503', name: 'El Salvador', flag: '🇸🇻' },
  { code: '+971', name: 'Emiratos Árabes Unidos', flag: '🇦🇪' },
  { code: '+291', name: 'Eritrea', flag: '🇪🇷' },
  { code: '+421', name: 'Eslovaquia', flag: '🇸🇰' },
  { code: '+386', name: 'Eslovenia', flag: '🇸🇮' },
  { code: '+34', name: 'España', flag: '🇪🇸' },
  { code: '+1', name: 'Estados Unidos', flag: '🇺🇸' },
  { code: '+372', name: 'Estonia', flag: '🇪🇪' },
  { code: '+251', name: 'Etiopía', flag: '🇪🇹' },
  { code: '+63', name: 'Filipinas', flag: '🇵🇭' },
  { code: '+358', name: 'Finlandia', flag: '🇫🇮' },
  { code: '+679', name: 'Fiyi', flag: '🇫🇯' },
  { code: '+33', name: 'Francia', flag: '🇫🇷' },
  { code: '+241', name: 'Gabón', flag: '🇬🇦' },
  { code: '+220', name: 'Gambia', flag: '🇬🇲' },
  { code: '+995', name: 'Georgia', flag: '🇬🇪' },
  { code: '+233', name: 'Ghana', flag: '🇬🇭' },
  { code: '+350', name: 'Gibraltar', flag: '🇬🇮' },
  { code: '+1473', name: 'Granada', flag: '🇬🇩' },
  { code: '+30', name: 'Grecia', flag: '🇬🇷' },
  { code: '+299', name: 'Groenlandia', flag: '🇬🇱' },
  { code: '+590', name: 'Guadalupe', flag: '🇬🇵' },
  { code: '+1671', name: 'Guam', flag: '🇬🇺' },
  { code: '+502', name: 'Guatemala', flag: '🇬🇹' },
  { code: '+594', name: 'Guayana Francesa', flag: '🇬🇫' },
  { code: '+44', name: 'Guernsey', flag: '🇬🇬' },
  { code: '+224', name: 'Guinea', flag: '🇬🇳' },
  { code: '+240', name: 'Guinea Ecuatorial', flag: '🇬🇶' },
  { code: '+245', name: 'Guinea-Bisáu', flag: '🇬🇼' },
  { code: '+592', name: 'Guyana', flag: '🇬🇾' },
  { code: '+509', name: 'Haití', flag: '🇭🇹' },
  { code: '+504', name: 'Honduras', flag: '🇭🇳' },
  { code: '+852', name: 'Hong Kong', flag: '🇭🇰' },
  { code: '+36', name: 'Hungría', flag: '🇭🇺' },
  { code: '+91', name: 'India', flag: '🇮🇳' },
  { code: '+62', name: 'Indonesia', flag: '🇮🇩' },
  { code: '+964', name: 'Irak', flag: '🇮🇶' },
  { code: '+98', name: 'Irán', flag: '🇮🇷' },
  { code: '+353', name: 'Irlanda', flag: '🇮🇪' },
  { code: '+354', name: 'Islandia', flag: '🇮🇸' },
  { code: '+1345', name: 'Islas Caimán', flag: '🇰🇾' },
  { code: '+298', name: 'Islas Feroe', flag: '🇫🇴' },
  { code: '+44', name: 'Isla de Man', flag: '🇮🇲' },
  { code: '+692', name: 'Islas Marshall', flag: '🇲🇭' },
  { code: '+677', name: 'Islas Salomón', flag: '🇸🇧' },
  { code: '+1649', name: 'Islas Turcas y Caicos', flag: '🇹🇨' },
  { code: '+1284', name: 'Islas Vírgenes Británicas', flag: '🇻🇬' },
  { code: '+1340', name: 'Islas Vírgenes EE.UU.', flag: '🇻🇮' },
  { code: '+972', name: 'Israel', flag: '🇮🇱' },
  { code: '+39', name: 'Italia', flag: '🇮🇹' },
  { code: '+1876', name: 'Jamaica', flag: '🇯🇲' },
  { code: '+81', name: 'Japón', flag: '🇯🇵' },
  { code: '+44', name: 'Jersey', flag: '🇯🇪' },
  { code: '+962', name: 'Jordania', flag: '🇯🇴' },
  { code: '+7', name: 'Kazajistán', flag: '🇰🇿' },
  { code: '+254', name: 'Kenia', flag: '🇰🇪' },
  { code: '+996', name: 'Kirguistán', flag: '🇰🇬' },
  { code: '+686', name: 'Kiribati', flag: '🇰🇮' },
  { code: '+383', name: 'Kosovo', flag: '🇽🇰' },
  { code: '+965', name: 'Kuwait', flag: '🇰🇼' },
  { code: '+856', name: 'Laos', flag: '🇱🇦' },
  { code: '+266', name: 'Lesoto', flag: '🇱🇸' },
  { code: '+371', name: 'Letonia', flag: '🇱🇻' },
  { code: '+961', name: 'Líbano', flag: '🇱🇧' },
  { code: '+231', name: 'Liberia', flag: '🇱🇷' },
  { code: '+218', name: 'Libia', flag: '🇱🇾' },
  { code: '+423', name: 'Liechtenstein', flag: '🇱🇮' },
  { code: '+370', name: 'Lituania', flag: '🇱🇹' },
  { code: '+352', name: 'Luxemburgo', flag: '🇱🇺' },
  { code: '+853', name: 'Macao', flag: '🇲🇴' },
  { code: '+389', name: 'Macedonia del Norte', flag: '🇲🇰' },
  { code: '+261', name: 'Madagascar', flag: '🇲🇬' },
  { code: '+60', name: 'Malasia', flag: '🇲🇾' },
  { code: '+265', name: 'Malaui', flag: '🇲🇼' },
  { code: '+960', name: 'Maldivas', flag: '🇲🇻' },
  { code: '+223', name: 'Malí', flag: '🇲🇱' },
  { code: '+356', name: 'Malta', flag: '🇲🇹' },
  { code: '+212', name: 'Marruecos', flag: '🇲🇦' },
  { code: '+596', name: 'Martinica', flag: '🇲🇶' },
  { code: '+230', name: 'Mauricio', flag: '🇲🇺' },
  { code: '+222', name: 'Mauritania', flag: '🇲🇷' },
  { code: '+262', name: 'Mayotte', flag: '🇾🇹' },
  { code: '+52', name: 'México', flag: '🇲🇽' },
  { code: '+691', name: 'Micronesia', flag: '🇫🇲' },
  { code: '+373', name: 'Moldavia', flag: '🇲🇩' },
  { code: '+377', name: 'Mónaco', flag: '🇲🇨' },
  { code: '+976', name: 'Mongolia', flag: '🇲🇳' },
  { code: '+382', name: 'Montenegro', flag: '🇲🇪' },
  { code: '+1664', name: 'Montserrat', flag: '🇲🇸' },
  { code: '+258', name: 'Mozambique', flag: '🇲🇿' },
  { code: '+95', name: 'Myanmar', flag: '🇲🇲' },
  { code: '+264', name: 'Namibia', flag: '🇳🇦' },
  { code: '+674', name: 'Nauru', flag: '🇳🇷' },
  { code: '+977', name: 'Nepal', flag: '🇳🇵' },
  { code: '+505', name: 'Nicaragua', flag: '🇳🇮' },
  { code: '+227', name: 'Níger', flag: '🇳🇪' },
  { code: '+234', name: 'Nigeria', flag: '🇳🇬' },
  { code: '+47', name: 'Noruega', flag: '🇳🇴' },
  { code: '+687', name: 'Nueva Caledonia', flag: '🇳🇨' },
  { code: '+64', name: 'Nueva Zelanda', flag: '🇳🇿' },
  { code: '+968', name: 'Omán', flag: '🇴🇲' },
  { code: '+31', name: 'Países Bajos', flag: '🇳🇱' },
  { code: '+92', name: 'Pakistán', flag: '🇵🇰' },
  { code: '+680', name: 'Palaos', flag: '🇵🇼' },
  { code: '+970', name: 'Palestina', flag: '🇵🇸' },
  { code: '+507', name: 'Panamá', flag: '🇵🇦' },
  { code: '+675', name: 'Papúa Nueva Guinea', flag: '🇵🇬' },
  { code: '+595', name: 'Paraguay', flag: '🇵🇾' },
  { code: '+51', name: 'Perú', flag: '🇵🇪' },
  { code: '+689', name: 'Polinesia Francesa', flag: '🇵🇫' },
  { code: '+48', name: 'Polonia', flag: '🇵🇱' },
  { code: '+351', name: 'Portugal', flag: '🇵🇹' },
  { code: '+1', name: 'Puerto Rico', flag: '🇵🇷' },
  { code: '+44', name: 'Reino Unido', flag: '🇬🇧' },
  { code: '+236', name: 'República Centroafricana', flag: '🇨🇫' },
  { code: '+420', name: 'República Checa', flag: '🇨🇿' },
  { code: '+1', name: 'República Dominicana', flag: '🇩🇴' },
  { code: '+262', name: 'Reunión', flag: '🇷🇪' },
  { code: '+250', name: 'Ruanda', flag: '🇷🇼' },
  { code: '+40', name: 'Rumania', flag: '🇷🇴' },
  { code: '+7', name: 'Rusia', flag: '🇷🇺' },
  { code: '+212', name: 'Sahara Occidental', flag: '🇪🇭' },
  { code: '+685', name: 'Samoa', flag: '🇼🇸' },
  { code: '+1684', name: 'Samoa Americana', flag: '🇦🇸' },
  { code: '+378', name: 'San Marino', flag: '🇸🇲' },
  { code: '+590', name: 'San Bartolomé', flag: '🇧🇱' },
  { code: '+290', name: 'Santa Elena', flag: '🇸🇭' },
  { code: '+1869', name: 'San Cristóbal y Nieves', flag: '🇰🇳' },
  { code: '+1758', name: 'Santa Lucía', flag: '🇱🇨' },
  { code: '+590', name: 'San Martín', flag: '🇲🇫' },
  { code: '+508', name: 'San Pedro y Miquelón', flag: '🇵🇲' },
  { code: '+1784', name: 'San Vicente y las Granadinas', flag: '🇻🇨' },
  { code: '+239', name: 'Santo Tomé y Príncipe', flag: '🇸🇹' },
  { code: '+221', name: 'Senegal', flag: '🇸🇳' },
  { code: '+381', name: 'Serbia', flag: '🇷🇸' },
  { code: '+248', name: 'Seychelles', flag: '🇸🇨' },
  { code: '+232', name: 'Sierra Leona', flag: '🇸🇱' },
  { code: '+65', name: 'Singapur', flag: '🇸🇬' },
  { code: '+1721', name: 'Sint Maarten', flag: '🇸🇽' },
  { code: '+963', name: 'Siria', flag: '🇸🇾' },
  { code: '+252', name: 'Somalia', flag: '🇸🇴' },
  { code: '+94', name: 'Sri Lanka', flag: '🇱🇰' },
  { code: '+27', name: 'Sudáfrica', flag: '🇿🇦' },
  { code: '+211', name: 'Sudán del Sur', flag: '🇸🇸' },
  { code: '+249', name: 'Sudán', flag: '🇸🇩' },
  { code: '+46', name: 'Suecia', flag: '🇸🇪' },
  { code: '+41', name: 'Suiza', flag: '🇨🇭' },
  { code: '+597', name: 'Surinam', flag: '🇸🇷' },
  { code: '+66', name: 'Tailandia', flag: '🇹🇭' },
  { code: '+886', name: 'Taiwán', flag: '🇹🇼' },
  { code: '+255', name: 'Tanzania', flag: '🇹🇿' },
  { code: '+992', name: 'Tayikistán', flag: '🇹🇯' },
  { code: '+670', name: 'Timor Oriental', flag: '🇹🇱' },
  { code: '+228', name: 'Togo', flag: '🇹🇬' },
  { code: '+676', name: 'Tonga', flag: '🇹🇴' },
  { code: '+1868', name: 'Trinidad y Tobago', flag: '🇹🇹' },
  { code: '+216', name: 'Túnez', flag: '🇹🇳' },
  { code: '+993', name: 'Turkmenistán', flag: '🇹🇲' },
  { code: '+90', name: 'Turquía', flag: '🇹🇷' },
  { code: '+688', name: 'Tuvalu', flag: '🇹🇻' },
  { code: '+380', name: 'Ucrania', flag: '🇺🇦' },
  { code: '+256', name: 'Uganda', flag: '🇺🇬' },
  { code: '+598', name: 'Uruguay', flag: '🇺🇾' },
  { code: '+998', name: 'Uzbekistán', flag: '🇺🇿' },
  { code: '+678', name: 'Vanuatu', flag: '🇻🇺' },
  { code: '+379', name: 'Ciudad del Vaticano', flag: '🇻🇦' },
  { code: '+58', name: 'Venezuela', flag: '🇻🇪' },
  { code: '+84', name: 'Vietnam', flag: '🇻🇳' },
  { code: '+967', name: 'Yemen', flag: '🇾🇪' },
  { code: '+253', name: 'Yibuti', flag: '🇩🇯' },
  { code: '+260', name: 'Zambia', flag: '🇿🇲' },
  { code: '+263', name: 'Zimbabue', flag: '🇿🇼' }
];

function populateCountrySelect() {
  const sel = $('#countryCode');
  if (!sel) return;
  sel.innerHTML = '<option value="">Selecciona un país...</option>' +
    COUNTRIES.map(c => {
      const label = `${c.flag} ${c.name} (${c.code})`;
      return `<option value="${escapeHtml(c.code)}" data-name="${escapeHtml(c.name)}">${escapeHtml(label)}</option>`;
    }).join('');
  // Default to a common one (Venezuela as placeholder-friendly? Or leave empty). Let's default to +58? No, better pick based on nothing.
  // We'll leave "Selecciona..." but also set a sensible default like Mexico/US not forced. Better empty.
}
/* ====== REGALOS ====== */
async function handleGiftSubmit(e) {
  e.preventDefault();
  const errEl = $('#giftError');
  errEl.textContent = '';
  const to = $('#giftTo').value.trim();
  const amount = Math.floor(Number($('#giftAmount').value));
  if (!to) { errEl.textContent = 'Indica el usuario destino.'; return; }
  if (!amount || amount < 10) { errEl.textContent = 'El mínimo para regalar es 10 créditos.'; return; }
  if (amount > Number(state.user?.credits || 0)) { errEl.textContent = 'No tienes suficientes créditos.'; return; }

  const btn = $('#giftBtn');
  setBtnLoading(btn, true);
  try {
    const res = await api('sendGift', { toUsername: to, amount });
    if (!res.ok) {
      errEl.textContent = res.error || 'No se pudo enviar el regalo.';
      return;
    }
    toast(res.message || 'Regalo enviado.', 'success');
    $('#giftTo').value = '';
    $('#giftAmount').value = '';
    if (res.newBalance !== undefined) {
      updateStoredUser({ ...state.user, credits: res.newBalance });
      renderUser();
    } else {
      await refreshMe(true);
    }
    refreshMyHistory();
  } catch (err) {
    errEl.textContent = err.message || 'Error de conexión.';
  } finally {
    setBtnLoading(btn, false);
  }
}

/* ====== COPIAR REFERIDO ====== */
async function copyToClipboard(text, successMsg) {
  const val = String(text || '').trim();
  if (!val) { toast('No hay nada para copiar.', 'error'); return; }
  try {
    await navigator.clipboard.writeText(val);
    toast(successMsg || 'Copiado al portapapeles.', 'success');
  } catch (e) {
    // fallback
    const ta = document.createElement('textarea');
    ta.value = val;
    ta.style.position = 'fixed';
    ta.style.left = '-9999px';
    document.body.appendChild(ta);
    ta.select();
    try {
      document.execCommand('copy');
      toast(successMsg || 'Copiado al portapapeles.', 'success');
    } catch (err) {
      toast('No se pudo copiar. Copia manualmente.', 'error');
    }
    document.body.removeChild(ta);
  }
}

function bindCopyButtons() {
  const copyCode = () => copyToClipboard(state.user?.referralCode || '', 'Código de referido copiado.');
  const copyLink = () => copyToClipboard(buildReferralLink(state.user?.referralCode || ''), 'Enlace de referido copiado.');
  $('#copyRefCodeBtn')?.addEventListener('click', copyCode);
  $('#copyRefCodeBtn2')?.addEventListener('click', copyCode);
  $('#copyRefLinkBtn')?.addEventListener('click', copyLink);
}

/* ====== EVENT BINDINGS ====== */
function bindEvents() {
  // Auth
  $('#loginForm').addEventListener('submit', handleLogin);
  $('#registerForm').addEventListener('submit', handleRegister);

  // Theme
  $('#themeToggleAuth').addEventListener('click', toggleTheme);
  $('#themeToggleApp').addEventListener('click', toggleTheme);

  // Logout
  $('#logoutBtn').addEventListener('click', () => handleLogout(false));
  $('#logoutBtn2').addEventListener('click', () => handleLogout(false));

  // Earn
  $('#watchAdBtn').addEventListener('click', startAdFlow);
  $('#claimHourlyBtn').addEventListener('click', handleClaimHourly);
  $('#claimDailyBtn').addEventListener('click', () => handleClaimDailyMission('daily_checkin', 'claimDailyBtn', 'dailyCooldownMsg', STORAGE_KEYS.dailyClaimDate, syncDailyMissionUI));
  $('#claimStreakBtn').addEventListener('click', () => handleClaimDailyMission('daily_streak', 'claimStreakBtn', 'streakCooldownMsg', STORAGE_KEYS.streakClaimDate, syncStreakMissionUI));

  // Rankings / history refresh
  $('#refreshRankingsBtn').addEventListener('click', () => { refreshRankings(); refreshRecentRedeems(true); toast('Rankings actualizados.', 'info'); });
  $('#refreshHistoryBtn').addEventListener('click', () => { refreshMyHistory(); toast('Historial actualizado.', 'info'); });
  $('#refreshMyHistoryBtn').addEventListener('click', () => { refreshMyHistory(); toast('Historial actualizado.', 'info'); });
  $('#refreshMyRedeemsBtn').addEventListener('click', () => { refreshMyRedeems(); toast('Solicitudes actualizadas.', 'info'); });
  $('#refreshProfileBtn').addEventListener('click', async () => { await refreshMe(false); toast('Perfil actualizado.', 'info'); });

  // Gift
  $('#giftForm').addEventListener('submit', handleGiftSubmit);

  // Redeem modal
  $('#redeemModalClose').addEventListener('click', closeRedeemModal);
  $('#redeemModalBackdrop').addEventListener('click', closeRedeemModal);
  $('#redeemCancelBtn').addEventListener('click', closeRedeemModal);
  $('#redeemForm').addEventListener('submit', handleRedeemSubmit);
  $$('#redeemForm input[name="contactMethod"]').forEach(r => r.addEventListener('change', updateContactMethodUI));

  // Confirm modal
  $('#confirmModalClose').addEventListener('click', () => closeConfirmModal(false));
  $('#confirmModalBackdrop').addEventListener('click', () => closeConfirmModal(false));
  $('#confirmCancelBtn').addEventListener('click', () => closeConfirmModal(false));
  $('#confirmOkBtn').addEventListener('click', () => closeConfirmModal(true));

  // Escape closes modals
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (!$('#confirmModal').classList.contains('hidden')) { closeConfirmModal(false); return; }
      if (!$('#redeemModal').classList.contains('hidden')) { closeRedeemModal(); return; }
      // close sidebar
      $('.sidebar')?.classList.remove('open');
      $('#sidebarOverlay')?.classList.remove('show');
    }
  });

  // Avatar header click
  $('#headerAvatarBtn').addEventListener('click', () => showView('profile'));

  bindCopyButtons();
}
/* ====== INIT ====== */
function showAppFromSession() {
  const session = loadSession();
  if (session && session.token && session.user) {
    state.token = session.token;
    state.user = session.user;
    return true;
  }
  return false;
}

async function bootstrap() {
  initTheme();
  initAuthUI();
  initNavigation();
  bindEvents();
  populateCountrySelect();
  startHourlyTicker();
  syncDailyMissionUI();
  syncStreakMissionUI();
  resetAdUI();

  // Load config early (works even before login for packages display later)
  loadPublicConfig();

  if (showAppFromSession()) {
    showApp();
    // refresh in background
    refreshMe(true).then(() => { renderUser(); renderPackages(); });
    refreshMyHistory();
    refreshRecentRedeems();
  } else {
    showAuth();
  }

  // If URL has ?ref=, the auth UI already prefilled and switched to register.
}

document.addEventListener('DOMContentLoaded', bootstrap);
