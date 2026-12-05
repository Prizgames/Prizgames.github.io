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
  profile: 'Mi perfil',
  support: 'Soporte'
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
  if (name === 'support') { refreshSupportMessages(); }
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
/* ====== ANUNCIOS VIDEO (VAST + Google IMA SDK) ====== */
let adsLoader = null;
let adsManager = null;
let adDisplayContainer = null;
let imaInitialized = false;

function resetAdUI() {
  const idle = $('#adIdle');
  const running = $('#adRunning');
  if (idle) idle.classList.remove('hidden');
  if (running) running.classList.add('hidden');
  const btn = $('#watchAdBtn');
  if (btn) { btn.disabled = false; btn.querySelector('.btn-text').textContent = 'Ver anuncio'; }
  const hint = $('#adRunningHint');
  if (hint) hint.textContent = 'Completa el anuncio para reclamar.';
  destroyIma();
}
function stopAdTimer() { /* no-op (kept for compatibility) */ }
function destroyIma() {
  try { if (adsManager) { adsManager.destroy(); adsManager = null; } } catch(e) {}
  try { if (adsLoader) { adsLoader.destroy(); adsLoader = null; } } catch(e) {}
  try {
    const container = $('#adContainer');
    if (container) container.innerHTML = '';
  } catch(e) {}
  const video = $('#adVideoElement');
  if (video) { try { video.pause(); video.src=''; video.load(); } catch(e){} }
  imaInitialized = false;
}

async function startAdFlow() {
  if (state.adRunning) return;
  const msg = $('#adCooldownMsg');
  msg.textContent = '';

  if (!isApiConfigured()) {
    toast('Configura la API_URL en public/config.js para conectar con el backend.', 'error');
    return;
  }
  const vastUrl = (window.PRIZGAMES_CONFIG && window.PRIZGAMES_CONFIG.VAST_TAG_URL) || '';
  if (!vastUrl) {
    toast('Falta configurar VAST_TAG_URL en public/config.js.', 'error');
    return;
  }
  if (typeof google === 'undefined' || !google.ima) {
    toast('No se pudo cargar el reproductor de anuncios (IMA SDK). Revisa tu conexi?n o bloqueador.', 'error');
    return;
  }

  state.adRunning = true;
  $('#adIdle').classList.add('hidden');
  $('#adRunning').classList.remove('hidden');
  const btn = $('#watchAdBtn');
  btn.disabled = true;
  btn.querySelector('.btn-text').textContent = 'Cargando anuncio...';

  const videoEl = $('#adVideoElement');
  const adContainerEl = $('#adContainer');

  try {
    destroyIma();
    adDisplayContainer = new google.ima.AdDisplayContainer(adContainerEl, videoEl);
    // Must be initialized from a user gesture
    adDisplayContainer.initialize();

    adsLoader = new google.ima.AdsLoader(adDisplayContainer);
    adsLoader.addEventListener(google.ima.AdsManagerLoadedEvent.Type.ADS_MANAGER_LOADED, onAdsManagerLoaded, false);
    adsLoader.addEventListener(google.ima.AdErrorEvent.Type.AD_ERROR, onAdError, false);

    videoEl.addEventListener('ended', function() { /* content ended (no content) */ });

    const adsRequest = new google.ima.AdsRequest();
    adsRequest.adTagUrl = vastUrl;
    // Use linear size based on container
    const w = adContainerEl.clientWidth || 480;
    const h = adContainerEl.clientHeight || 270;
    adsRequest.linearAdSlotWidth = w;
    adsRequest.linearAdSlotHeight = h;
    adsRequest.nonLinearAdSlotWidth = w;
    adsRequest.nonLinearAdSlotHeight = 150;
    adsRequest.setAdWillAutoPlay(true);
    adsRequest.setAdWillPlayMuted(false);

    adsLoader.requestAds(adsRequest);
  } catch (err) {
    console.error('IMA init error', err);
    onAdError({ getError: () => ({ getMessage: () => err.message || 'Error iniciando anuncio' }) });
  }
}

function onAdsManagerLoaded(adsManagerLoadedEvent) {
  try {
    const adsRenderingSettings = new google.ima.AdsRenderingSettings();
    adsRenderingSettings.restoreCustomPlaybackStateOnAdBreakComplete = true;
    adsManager = adsManagerLoadedEvent.getAdsManager($('#adVideoElement'), adsRenderingSettings);

    adsManager.addEventListener(google.ima.AdErrorEvent.Type.AD_ERROR, onAdError);
    adsManager.addEventListener(google.ima.AdEvent.Type.CONTENT_PAUSE_REQUESTED, () => { try { $('#adVideoElement').pause(); } catch(e){} });
    adsManager.addEventListener(google.ima.AdEvent.Type.CONTENT_RESUME_REQUESTED, () => {});
    adsManager.addEventListener(google.ima.AdEvent.Type.LOADED, () => {
      const btn = $('#watchAdBtn');
      if (btn) btn.querySelector('.btn-text').textContent = 'Viendo anuncio...';
    });
    adsManager.addEventListener(google.ima.AdEvent.Type.COMPLETE, () => { /* single ad complete */ });
    adsManager.addEventListener(google.ima.AdEvent.Type.ALL_ADS_COMPLETED, () => {
      handleAdCompleted();
    });
    // Some networks fire SKIPPED; we do NOT reward on skip
    adsManager.addEventListener(google.ima.AdEvent.Type.SKIPPED, () => {
      handleAdSkipped();
    });

    const container = $('#adContainer');
    const w = container.clientWidth || 480;
    const h = container.clientHeight || 270;
    adsManager.init(w, h, google.ima.ViewMode.NORMAL);
    adsManager.start();
  } catch (err) {
    onAdError({ getError: () => ({ getMessage: () => err.message || 'Error al reproducir anuncio' }) });
  }
}

function onAdError(adErrorEvent) {
  const msg = $('#adCooldownMsg');
  let errMsg = 'No se pudo cargar el anuncio. Intenta de nuevo.';
  try { if (adErrorEvent && adErrorEvent.getError) errMsg = adErrorEvent.getError().getMessage() || errMsg; } catch(e){}
  console.warn('Ad error:', errMsg);
  if (msg) msg.textContent = 'No se pudo cargar el anuncio. Intenta nuevamente en unos segundos.';
  toast('No se pudo cargar el anuncio. Intenta de nuevo.', 'error');
  state.adRunning = false;
  destroyIma();
  resetAdUI();
}

function handleAdSkipped() {
  const msg = $('#adCooldownMsg');
  if (msg) msg.textContent = 'Debes ver el anuncio completo para recibir cr?ditos.';
  toast('Anuncio saltado. Debes verlo completo.', 'error');
  state.adRunning = false;
  destroyIma();
  resetAdUI();
}

async function handleAdCompleted() {
  const btn = $('#watchAdBtn');
  if (btn) btn.querySelector('.btn-text').textContent = 'Acreditando...';
  try {
    await claimAdReward();
  } finally {
    state.adRunning = false;
    destroyIma();
    resetAdUI();
  }
}

async function claimAdReward() {
  const btn = $('#watchAdBtn');
  const msg = $('#adCooldownMsg');
  try {
    const res = await api('claimAd', { clientCompleted: true });
    if (!res.ok) {
      if (msg) msg.textContent = res.error || 'No se pudo acreditar el anuncio.';
      toast(res.error || 'No se pudo acreditar el anuncio.', 'error');
      return;
    }
    toast(res.message || `+${res.credited} cr?ditos`, 'success');
    markAdVideoWatchedToday();
    if (res.newBalance !== undefined) {
      updateStoredUser({ ...state.user, credits: res.newBalance });
      renderUser();
    } else {
      await refreshMe(true);
    }
    refreshMyHistory();
    syncActivityMissionUI();
  } catch (err) {
    if (msg) msg.textContent = err.message || 'Error de conexi?n.';
    toast(err.message || 'Error de conexi?n.', 'error');
  }
}

/* ====== BONUS HORARIO (BANNER AD) ====== */
const BANNER_WAIT_SECONDS = 5;
let bannerScriptLoaded = false;
let bannerFlowState = { clickedAt: 0, waiting: false, canClaim: false };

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
  if (!timerEl || !btn) return;
  const next = getHourlyNext();
  const now = Date.now();
  const remaining = next - now;
  const totalMs = 5 * 60 * 1000;

  if (remaining > 0) {
    timerEl.textContent = formatCountdown(remaining);
    timerEl.classList.remove('ready');
    btn.disabled = true;
    btn.querySelector('.btn-text').textContent = 'Espera el cooldown';
    const donePct = ((totalMs - remaining) / totalMs) * 100;
    bar.style.width = Math.max(0, Math.min(100, donePct)) + '%';
    if (msg) msg.textContent = 'Podr?s intentarlo de nuevo cuando termine el contador.';
  } else {
    timerEl.textContent = 'Disponible ahora';
    timerEl.classList.add('ready');
    btn.disabled = false;
    // if we are in the middle of banner flow, keep appropriate label
    if (bannerFlowState.canClaim) {
      btn.querySelector('.btn-text').textContent = 'Reclamar bonus';
      if (msg) msg.textContent = 'Banner confirmado. Reclama tu bonus.';
    } else if (bannerFlowState.waiting) {
      btn.querySelector('.btn-text').textContent = 'Esperando...';
      btn.disabled = true;
      if (msg) msg.textContent = 'Espera 5 segundos y vuelve a esta pesta?a.';
    } else {
      btn.querySelector('.btn-text').textContent = 'Ver anuncio';
      if (msg && !msg.textContent.includes('Error') && !msg.textContent.includes('No se pudo')) msg.textContent = '';
    }
    bar.style.width = '100%';
  }
}
function startHourlyTicker() {
  if (state.hourlyInterval) clearInterval(state.hourlyInterval);
  state.hourlyInterval = setInterval(() => { syncHourlyUI(); checkBannerReturn(); }, 1000);
  syncHourlyUI();
}

function loadBannerScript() {
  if (bannerScriptLoaded) return;
  const src = (window.PRIZGAMES_CONFIG && window.PRIZGAMES_CONFIG.BANNER_AD_SRC) || '';
  if (!src) return;
  const container = $('#bannerAdContainer');
  if (!container) return;
  container.innerHTML = '';
  const s = document.createElement('script');
  s.async = true;
  s.dataset.cfasync = 'false';
  s.referrerPolicy = 'no-referrer-when-downgrade';
  s.src = src.startsWith('//') ? (window.location.protocol + src) : src;
  // The ad network script expects to be inserted in document flow; append to container
  container.appendChild(s);
  bannerScriptLoaded = true;
}

function resetBannerUI() {
  const idle = $('#bannerIdle');
  const running = $('#bannerRunning');
  if (idle) idle.classList.remove('hidden');
  if (running) running.classList.add('hidden');
  bannerFlowState = { clickedAt: 0, waiting: false, canClaim: false };
  const btn = $('#claimHourlyBtn');
  if (btn) { btn.disabled = false; btn.querySelector('.btn-text').textContent = 'Ver anuncio'; }
  syncHourlyUI();
}

function startBannerFlow() {
  if (getHourlyNext() > Date.now()) { syncHourlyUI(); return; }
  const msg = $('#hourlyCooldownMsg');
  if (msg) msg.textContent = '';
  const idle = $('#bannerIdle');
  const running = $('#bannerRunning');
  if (idle) idle.classList.add('hidden');
  if (running) running.classList.remove('hidden');
  loadBannerScript();
  bannerFlowState = { clickedAt: 0, waiting: false, canClaim: false, armed: true };
  const label = $('#bannerStatusLabel');
  if (label) label.textContent = 'Toca el banner y espera 5 segundos...';
  const btn = $('#claimHourlyBtn');
  if (btn) { btn.disabled = true; btn.querySelector('.btn-text').textContent = 'Toca el banner'; }
  if (msg) msg.textContent = 'Toca el banner, espera 5 segundos y vuelve para reclamar.';
}

function onBannerClicked() {
  if (getHourlyNext() > Date.now()) return;
  if (bannerFlowState.canClaim) return;
  if (!bannerFlowState.armed && !bannerFlowState.waiting) return;
  // mark click time (first time only)
  if (!bannerFlowState.clickedAt) bannerFlowState.clickedAt = Date.now();
  bannerFlowState.waiting = true;
  bannerFlowState.canClaim = false;
  const label = $('#bannerStatusLabel');
  if (label) label.textContent = 'Banner abierto. Espera 5 segundos y vuelve...';
  const hint = $('#bannerHint');
  if (hint) hint.textContent = 'Esperando 5 segundos... luego vuelve a esta pesta?a.';
  const btn = $('#claimHourlyBtn');
  if (btn) { btn.disabled = true; btn.querySelector('.btn-text').textContent = 'Espera 5s...'; }
  setTimeout(() => { checkBannerReturn(); }, 5200);
}

// Detect when user leaves/returns (ad click usually opens new tab or focuses ad)
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') {
    // if banner flow is armed, count as click
    if (bannerFlowState.armed && !bannerFlowState.clickedAt && getHourlyNext() <= Date.now()) {
      onBannerClicked();
    }
  } else {
    checkBannerReturn();
  }
});
window.addEventListener('blur', () => {
  if (bannerFlowState.armed && !bannerFlowState.clickedAt && getHourlyNext() <= Date.now()) {
    onBannerClicked();
  }
});

function checkBannerReturn() {
  if (!bannerFlowState.waiting || bannerFlowState.canClaim) return;
  const elapsed = Date.now() - (bannerFlowState.clickedAt || 0);
  if (elapsed >= BANNER_WAIT_SECONDS * 1000) {
    // User must have come back (tab visible) or enough time passed
    if (document.visibilityState === 'visible') {
      bannerFlowState.waiting = false;
      bannerFlowState.canClaim = true;
      const label = $('#bannerStatusLabel');
      if (label) label.textContent = '?Listo! Ya puedes reclamar tu bonus.';
      const hint = $('#bannerHint');
      if (hint) hint.textContent = 'Pulsa "Reclamar bonus" para acreditar.';
      const btn = $('#claimHourlyBtn');
      if (btn) { btn.disabled = false; btn.querySelector('.btn-text').textContent = 'Reclamar bonus'; }
      const msg = $('#hourlyCooldownMsg');
      if (msg) msg.textContent = 'Banner confirmado. Reclama tu bonus.';
    }
  } else {
    const left = Math.ceil((BANNER_WAIT_SECONDS * 1000 - elapsed) / 1000);
    const label = $('#bannerStatusLabel');
    if (label) label.textContent = `Espera ${left}s y vuelve...`;
    const btn = $('#claimHourlyBtn');
    if (btn) { btn.disabled = true; btn.querySelector('.btn-text').textContent = `Espera ${left}s...`; }
  }
}

async function handleClaimHourly() {
  // If banner not started / not confirmed yet, start or guide flow
  if (getHourlyNext() <= Date.now() && !bannerFlowState.canClaim) {
    if (!bannerFlowState.waiting && !bannerFlowState.clickedAt) {
      startBannerFlow();
      return;
    }
    // waiting for return
    checkBannerReturn();
    if (!bannerFlowState.canClaim) {
      toast('Toca el banner, espera 5 segundos y vuelve para reclamar.', 'info');
      return;
    }
  }

  const btn = $('#claimHourlyBtn');
  const msg = $('#hourlyCooldownMsg');
  if (msg) msg.textContent = '';
  setBtnLoading(btn, true);
  try {
    const res = await api('claimHourly', {});
    if (!res.ok) {
      if (msg) msg.textContent = res.error || 'No se pudo reclamar.';
      toast(res.error || 'No se pudo reclamar.', 'error');
      if (res.cooldownRemainingMs) {
        setHourlyNext(Date.now() + Number(res.cooldownRemainingMs));
        resetBannerUI();
        syncHourlyUI();
      }
      return;
    }
    toast(res.message || `+${res.credited} cr?ditos`, 'success');
    const nextMs = Number(res.nextClaimMs || (5 * 60 * 1000));
    setHourlyNext(Date.now() + nextMs);
    markBannerBonusWatchedToday();
    resetBannerUI();
    syncHourlyUI();
    if (res.newBalance !== undefined) {
      updateStoredUser({ ...state.user, credits: res.newBalance });
      renderUser();
    } else {
      await refreshMe(true);
    }
    refreshMyHistory();
    syncActivityMissionUI();
  } catch (err) {
    if (msg) msg.textContent = err.message || 'Error de conexi?n.';
    toast(err.message || 'Error de conexi?n.', 'error');
  } finally {
    setBtnLoading(btn, false);
  }
}

/* ====== MISIONES (SEMANAL + ACTIVIDAD DIARIA) ====== */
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
function weekKey() {
  const d = new Date();
  // ISO week-ish key: year-weekNumber
  const onejan = new Date(d.getFullYear(),0,1);
  const week = Math.ceil((((d - onejan) / 86400000) + onejan.getDay() + 1) / 7);
  return d.getFullYear() + '-W' + week;
}
function isClaimedThisWeek(key) {
  return localStorage.getItem(key) === weekKey();
}
function markClaimedThisWeek(key) {
  localStorage.setItem(key, weekKey());
}

function markAdVideoWatchedToday() { localStorage.setItem('pg_ad_video_watched', todayStr()); }
function markBannerBonusWatchedToday() { localStorage.setItem('pg_banner_bonus_watched', todayStr()); }
function didWatchAdVideoToday() { return localStorage.getItem('pg_ad_video_watched') === todayStr(); }
function didWatchBannerBonusToday() { return localStorage.getItem('pg_banner_bonus_watched') === todayStr(); }

function syncDailyMissionUI() {
  // Weekly check-in (reuses the old dailyCheckin card IDs)
  const claimed = isClaimedThisWeek('pg_weekly_checkin');
  const status = $('#dailyMissionStatus');
  const btn = $('#claimDailyBtn');
  const msg = $('#dailyCooldownMsg');
  if (!status || !btn) return;
  if (claimed) {
    status.classList.add('claimed');
    status.querySelector('.mission-status-text').textContent = 'Reclamada esta semana. Vuelve la pr?xima semana.';
    btn.disabled = true;
    btn.querySelector('.btn-text').textContent = 'Ya reclamada';
    if (msg) msg.textContent = 'Se reinicia cada 7 d?as.';
  } else {
    status.classList.remove('claimed');
    status.querySelector('.mission-status-text').textContent = 'Disponible esta semana';
    btn.disabled = false;
    btn.querySelector('.btn-text').textContent = 'Reclamar misi?n semanal';
    if (msg) msg.textContent = '';
  }
}

function syncStreakMissionUI() { syncActivityMissionUI(); }
function syncActivityMissionUI() {
  const claimed = isClaimedToday(STORAGE_KEYS.streakClaimDate);
  const status = $('#streakMissionStatus');
  const btn = $('#claimStreakBtn');
  const msg = $('#streakCooldownMsg');
  if (!status || !btn) return;
  const sawVideo = didWatchAdVideoToday();
  const sawBanner = didWatchBannerBonusToday();
  if (claimed) {
    status.classList.add('claimed');
    status.querySelector('.mission-status-text').textContent = 'Reclamada hoy. Vuelve ma?ana.';
    btn.disabled = true;
    btn.querySelector('.btn-text').textContent = 'Ya reclamada hoy';
    if (msg) msg.textContent = 'Se reinicia cada d?a.';
  } else if (sawVideo && sawBanner) {
    status.classList.remove('claimed');
    status.querySelector('.mission-status-text').textContent = '?Completada! Ya puedes reclamar.';
    btn.disabled = false;
    btn.querySelector('.btn-text').textContent = 'Reclamar misi?n actividad';
    if (msg) msg.textContent = 'Viste los 2 anuncios hoy.';
  } else {
    status.classList.remove('claimed');
    const parts = [];
    parts.push(sawVideo ? '? Video' : '? Video');
    parts.push(sawBanner ? '? Bonus banner' : '? Bonus banner');
    status.querySelector('.mission-status-text').textContent = 'Progreso: ' + parts.join(' ? ');
    btn.disabled = true;
    btn.querySelector('.btn-text').textContent = 'Completa los 2 anuncios';
    if (msg) msg.textContent = 'Debes ver el anuncio de video y el bonus horario (banner) hoy.';
  }
}

async function handleClaimDailyMission(missionId, btnId, msgId, storageKey, syncFn, isWeekly) {
  const btn = document.getElementById(btnId);
  const msg = document.getElementById(msgId);
  if (msg) msg.textContent = '';
  setBtnLoading(btn, true);
  try {
    const res = await api('claimDailyMission', { missionId });
    if (!res.ok) {
      if (msg) msg.textContent = res.error || 'No se pudo reclamar.';
      toast(res.error || 'No se pudo reclamar.', 'error');
      if (String(res.error || '').toLowerCase().includes('ya reclamaste')) {
        if (isWeekly) markClaimedThisWeek(storageKey); else markClaimedToday(storageKey);
        syncFn();
      }
      return;
    }
    if (isWeekly) markClaimedThisWeek(storageKey); else markClaimedToday(storageKey);
    syncFn();
    toast(res.message || `+${res.credited} cr?ditos`, 'success');
    if (res.newBalance !== undefined) {
      updateStoredUser({ ...state.user, credits: res.newBalance });
      renderUser();
    } else {
      await refreshMe(true);
    }
    refreshMyHistory();
  } catch (err) {
    if (msg) msg.textContent = err.message || 'Error de conexi?n.';
    toast(err.message || 'Error de conexi?n.', 'error');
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
        <div class="package-icon">◈</div>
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
        <div class="hi-amount ${cls}">${escapeHtml(amount)} ◈</div>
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
  $('#claimDailyBtn').addEventListener('click', () => handleClaimDailyMission('weekly_checkin', 'claimDailyBtn', 'dailyCooldownMsg', 'pg_weekly_checkin', syncDailyMissionUI, true));
  $('#claimStreakBtn').addEventListener('click', () => handleClaimDailyMission('daily_activity', 'claimStreakBtn', 'streakCooldownMsg', STORAGE_KEYS.streakClaimDate, syncActivityMissionUI, false));

  // Rankings / history refresh
  $('#refreshRankingsBtn').addEventListener('click', () => { refreshRankings(); refreshRecentRedeems(true); toast('Rankings actualizados.', 'info'); });
  $('#refreshHistoryBtn').addEventListener('click', () => { refreshMyHistory(); toast('Historial actualizado.', 'info'); });
  $('#refreshMyHistoryBtn').addEventListener('click', () => { refreshMyHistory(); toast('Historial actualizado.', 'info'); });
  $('#refreshMyRedeemsBtn').addEventListener('click', () => { refreshMyRedeems(); toast('Solicitudes actualizadas.', 'info'); });
  $('#refreshProfileBtn').addEventListener('click', async () => { await refreshMe(false); toast('Perfil actualizado.', 'info'); });

  // Gift
  $('#giftForm').addEventListener('submit', handleGiftSubmit);

  // Support
  $('#supportForm').addEventListener('submit', handleSupportSubmit);
  $('#refreshSupportBtn').addEventListener('click', () => { refreshSupportMessages(); toast('Chat actualizado.', 'info'); });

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

  // Banner: detect click via focus/blur/visibility (ad scripts often use iframes)
  const bannerSlot = $('#bannerSlot');
  if (bannerSlot) {
    bannerSlot.addEventListener('click', () => { if (bannerFlowState.armed) onBannerClicked(); });
  }
}

document.addEventListener('DOMContentLoaded', bootstrap);

/* ====== SOPORTE / CHAT ====== */
function renderSupportMessages(messages) {
  const container = $('#supportMessages');
  if (!container) return;
  if (!messages || !messages.length) {
    container.innerHTML = `
      <div class="empty-state small">
        <span class="empty-icon">💬</span>
        <p>Aún no hay mensajes. Escribe tu consulta y te responderemos por aquí.</p>
      </div>`;
    return;
  }
  container.innerHTML = messages.map(m => {
    const isSupport = String(m.sender) === 'support';
    const name = isSupport ? 'Prizgames Support' : 'Tú';
    const badge = isSupport ? '<span class="msg-verified" title="Cuenta verificada">✓</span>' : '';
    return `
      <div class="chat-msg ${isSupport ? 'from-support' : 'from-user'}">
        <div class="chat-msg-meta">
          <span class="chat-msg-name">${isSupport ? '<span class="chat-support-name">Prizgames Support</span>' + badge : escapeHtml(name)}</span>
          <span class="chat-msg-time">${escapeHtml(formatDate(m.fecha))}</span>
        </div>
        <div class="chat-msg-bubble">${escapeHtml(m.message || '')}</div>
      </div>
    `;
  }).join('');
  container.scrollTop = container.scrollHeight;
}

async function refreshSupportMessages(silent = false) {
  if (!state.token) return;
  try {
    const res = await api('getSupportMessages', {});
    if (!res.ok) throw new Error(res.error || 'Error');
    renderSupportMessages(res.messages || []);
  } catch (err) {
    if (!silent) console.warn('support messages error', err);
  }
}

async function handleSupportSubmit(e) {
  e.preventDefault();
  const errEl = $('#supportError');
  const input = $('#supportInput');
  errEl.textContent = '';
  const message = (input.value || '').trim();
  if (!message) { errEl.textContent = 'Escribe un mensaje.'; return; }
  const btn = $('#supportSendBtn');
  setBtnLoading(btn, true);
  try {
    const res = await api('sendSupportMessage', { message });
    if (!res.ok) { errEl.textContent = res.error || 'No se pudo enviar.'; return; }
    input.value = '';
    toast(res.message || 'Mensaje enviado.', 'success');
    await refreshSupportMessages(true);
  } catch (err) {
    errEl.textContent = err.message || 'Error de conexión.';
  } finally {
    setBtnLoading(btn, false);
  }
}
