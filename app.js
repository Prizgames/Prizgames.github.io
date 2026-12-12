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
  deviceId: 'pg_device_id',
  hourlyNext: 'pg_hourly_next', // timestamp ms
  dailyClaimDate: 'pg_daily_claim_date',
  streakClaimDate: 'pg_streak_claim_date'
};
const API_CACHE_PREFIX = `pg_api_cache_v1:${encodeURIComponent(API_URL)}:`;
const API_CACHE_TTL_MS = {
  getPublicConfig: 5 * 60 * 1000,
  getRankings: 5 * 60 * 1000,
  getRecentRedeems: 2 * 60 * 1000,
  getNews: 60 * 1000,
  getMyHistory: 60 * 1000,
  getMyRedeems: 60 * 1000,
  getSupportMessages: 5 * 1000
};
const API_CACHE_INVALIDATIONS = {
  register: ['getRankings', 'getCommunityPool'],
  claimAd: ['getMyHistory', 'getRankings', 'getCommunityPool'],
  claimHourly: ['getMyHistory', 'getRankings', 'getCommunityPool'],
  claimDailyMission: ['getMyHistory', 'getRankings', 'getCommunityPool'],
  claimShortenerTask: ['getMyHistory', 'getRankings', 'getCommunityPool'],
  createRedeem: ['getMyHistory', 'getMyRedeems', 'getRecentRedeems', 'getRankings', 'getSupportMessages'],
  sendGift: ['getMyHistory', 'getRankings', 'getCommunityPool'],
  sendSupportMessage: ['getSupportMessages'],
  votePoll: ['getNews']
};
const USER_SCOPED_CACHE_ACTIONS = new Set(['getMyHistory', 'getMyRedeems', 'getSupportMessages']);

function getOrCreateDeviceId() {
  let deviceId = localStorage.getItem(STORAGE_KEYS.deviceId);
  const pattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  if (pattern.test(deviceId || '')) return deviceId;
  if (!window.crypto || !window.crypto.getRandomValues) {
    throw new Error('Este navegador no permite crear el identificador de registro.');
  }

  const bytes = new Uint8Array(16);
  window.crypto.getRandomValues(bytes);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, value => value.toString(16).padStart(2, '0')).join('');
  deviceId = `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  localStorage.setItem(STORAGE_KEYS.deviceId, deviceId);
  return deviceId;
}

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
  pendingRedeemPackage: null,
  supportInterval: null,
  communityPoolInterval: null,
  shortenerTaskInterval: null,
  shortenerTaskAvailableAt: {},
  shortenerTaskStatusLoaded: false,
  shortenerTaskStatusError: '',
  shortenerRewardProcessing: false,
  supportRefreshPromise: null,
  pollVotes: null
};
let adBlockDetected = false;
let adBlockMonitorTimer = null;
let adBlockCheckPromise = null;
let adBlockNetworkCache = { at: 0, blocked: false };
let adBlockNetworkStrikes = 0;
let imaSdkLoaderPromise = null;
const ADBLOCK_RECHECK_MS = 3000;
const ADBLOCK_NETWORK_CACHE_MS = 15000;
const ADBLOCK_PROBE_TIMEOUT_MS = 6000;
const ADBLOCK_NETWORK_STRIKES_REQUIRED = 2;
const ADBLOCK_CONTROL_URLS = [
  'https://www.gstatic.com/generate_204',
  'https://www.cloudflare.com/cdn-cgi/trace'
];
const ADBLOCK_GENERIC_AD_URLS = [
  'https://pagead2.googlesyndication.com/',
  'https://securepubads.g.doubleclick.net/',
  'https://imasdk.googleapis.com/'
];
const SUPPORT_POLL_INTERVAL_MS = 15000;
const COMMUNITY_POOL_POLL_INTERVAL_MS = 60000;
let deferredInstallPrompt = null;
let socialBarLoaded = false;

/* ====== UTILIDADES ====== */
const $ = (sel, ctx = document) => ctx.querySelector(sel);
const $$ = (sel, ctx = document) => Array.from(ctx.querySelectorAll(sel));

function escapeHtml(str) {
  return String(str || '')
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

function getApiCacheKey(action) {
  if (!Object.prototype.hasOwnProperty.call(API_CACHE_TTL_MS, action)) return null;
  const isUserScoped = USER_SCOPED_CACHE_ACTIONS.has(action);
  const userId = isUserScoped ? String(state.user && state.user.id || '') : '';
  if (isUserScoped && !userId) return null;
  const scope = isUserScoped ? `user:${encodeURIComponent(userId)}` : 'public';
  return `${API_CACHE_PREFIX}${scope}:${action}`;
}

function readApiCache(key) {
  try {
    const entry = JSON.parse(localStorage.getItem(key) || 'null');
    if (!entry || !entry.data || entry.data.ok !== true || !Number.isFinite(Number(entry.savedAt))) return null;
    return entry;
  } catch (err) {
    console.warn('No se pudo leer la caché local.', err);
    return null;
  }
}

function writeApiCache(key, data) {
  try {
    localStorage.setItem(key, JSON.stringify({ savedAt: Date.now(), data }));
  } catch (err) {
    console.warn('No se pudo guardar la caché local.', err);
  }
}

function invalidateApiCache(actions) {
  actions.forEach(action => {
    const key = getApiCacheKey(action);
    if (!key) return;
    try {
      localStorage.removeItem(key);
    } catch (err) {
      console.warn('No se pudo invalidar la caché local.', err);
    }
  });
}

function clearUserApiCache(userId) {
  if (!userId) return;
  const prefix = `${API_CACHE_PREFIX}user:${encodeURIComponent(String(userId))}:`;
  try {
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const key = localStorage.key(i);
      if (key && key.indexOf(prefix) === 0) localStorage.removeItem(key);
    }
  } catch (err) {
    console.warn('No se pudo limpiar la caché privada al cerrar sesión.', err);
  }
}

async function api(action, payload = {}, cacheOptions = {}) {
  if (!isApiConfigured()) {
    throw new Error('Configura la API_URL en public/app.js con la URL de tu Web App de Google Apps Script.');
  }
  const cacheKey = getApiCacheKey(action);
  const cacheOwnerId = USER_SCOPED_CACHE_ACTIONS.has(action)
    ? String(state.user && state.user.id || '')
    : '';
  const cacheEntry = cacheKey ? readApiCache(cacheKey) : null;
  if (cacheEntry && typeof cacheOptions.onCache === 'function') cacheOptions.onCache(cacheEntry.data);
  if (cacheEntry && !cacheOptions.force) {
    const age = Date.now() - Number(cacheEntry.savedAt);
    if (age >= 0 && age < API_CACHE_TTL_MS[action]) return cacheEntry.data;
  }

  const body = { action, ...payload };
  if (state.token) body.token = state.token;
  let data;
  try {
    const res = await fetch(API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' }, // avoids CORS preflight issues with Apps Script
      body: JSON.stringify(body)
    });
    const text = await res.text();
    try { data = JSON.parse(text); } catch (e) {
      throw new Error('Respuesta inválida del servidor. Verifica tu despliegue de Apps Script.');
    }
  } catch (err) {
    if (!cacheEntry) throw err;
    console.warn(`No se pudo actualizar ${action}; se conserva la última copia guardada.`, err);
    return cacheEntry.data;
  }

  if (data && data.ok === false &&
      String(data.error || '').toLowerCase().includes('baneada permanentemente') &&
      state.token) {
    const banMessage = String(data.error);
    handleLogout(true);
    const loginError = $('#loginError');
    if (loginError) loginError.textContent = banMessage;
  }

  if (data && data.ok === false && state.token &&
      /sesi[oó]n inv[aá]lida/i.test(String(data.error || ''))) {
    const sessionMessage = String(data.error);
    handleLogout(true);
    const loginError = $('#loginError');
    if (loginError) loginError.textContent = sessionMessage || 'Tu sesión expiró. Inicia sesión de nuevo.';
  }

  const mayPersistCache = !USER_SCOPED_CACHE_ACTIONS.has(action) ||
    (cacheOwnerId && state.user && String(state.user.id || '') === cacheOwnerId);
  if (data && data.ok === true && cacheKey && mayPersistCache) writeApiCache(cacheKey, data);
  if (data && data.ok === true && API_CACHE_INVALIDATIONS[action]) {
    invalidateApiCache(API_CACHE_INVALIDATIONS[action]);
  }
  return data;
}

function saveSession(token, user) {
  state.token = token;
  state.user = user;
  state.pollVotes = null;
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
  clearUserApiCache(state.user && state.user.id);
  state.token = null;
  state.user = null;
  state.pollVotes = null;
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
  support: 'Soporte',
  news: 'Novedades'
};

function showView(viewName) {
  const name = VIEW_TITLES[viewName] ? viewName : 'dashboard';
  state.currentView = name;
  $$('.view').forEach(v => v.classList.toggle('active', v.id === `view-${name}`));
  $$('.nav-item[data-view], .quick-nav-item[data-view]').forEach(btn => {
    const active = btn.dataset.view === name;
    btn.classList.toggle('active', active);
    if (active) btn.setAttribute('aria-current', 'page');
    else btn.removeAttribute('aria-current');
  });
  const title = $('#viewTitle');
  if (title) title.textContent = VIEW_TITLES[name];
  // close mobile sidebar
  const sidebar = $('.sidebar');
  const overlay = $('#sidebarOverlay');
  if (sidebar) sidebar.classList.remove('open');
  if (overlay) overlay.classList.remove('show');
  const menuButton = $('#mobileMenuBtn');
  if (menuButton) menuButton.setAttribute('aria-expanded', 'false');
  if (name === 'support') startSupportPolling();
  else stopSupportPolling();
  // lazy load per view
  if (name === 'dashboard') {
    refreshMyHistory();
    refreshRecentRedeems();
    refreshCommunityPool();
    startCommunityPoolPolling();
  } else stopCommunityPoolPolling();
  if (name === 'earn') {
    refreshShortenerTaskStatus();
    startShortenerTaskTicker();
  } else stopShortenerTaskTicker();
  if (name === 'shop') { refreshMyHistory(); refreshMyRedeems(); }
  if (name === 'rankings') { refreshRankings(); refreshRecentRedeems(true); }
  if (name === 'profile') { refreshMe(); }
  if (name === 'referrals') { refreshMe(true); }
  if (name === 'news') loadNews(true);
}

function initNavigation() {
  document.addEventListener('click', (event) => {
    const navButton = event.target.closest('.nav-item[data-view], .quick-nav-item[data-view]');
    if (!navButton) return;
    event.preventDefault();
    showView(navButton.dataset.view);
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
  const appScreen = $('#appScreen');
  // create overlay
  let overlay = $('#sidebarOverlay');
  if (!overlay) {
    overlay = document.createElement('div');
    overlay.id = 'sidebarOverlay';
    overlay.className = 'sidebar-overlay';
    if (appScreen && sidebar) appScreen.insertBefore(overlay, sidebar);
    else document.body.appendChild(overlay);
  }
  if (mobileBtn && sidebar) {
    mobileBtn.addEventListener('click', () => {
      const isOpen = !sidebar.classList.contains('open');
      sidebar.classList.toggle('open', isOpen);
      overlay.classList.toggle('show', isOpen);
      mobileBtn.setAttribute('aria-expanded', String(isOpen));
    });
  }
  overlay.addEventListener('click', (event) => {
    event.preventDefault();
    sidebar.classList.remove('open');
    overlay.classList.remove('show');
    if (mobileBtn) mobileBtn.setAttribute('aria-expanded', 'false');
  });
}

function isInstalledPwa() {
  return (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) ||
    (window.matchMedia && window.matchMedia('(display-mode: minimal-ui)').matches) ||
    (window.matchMedia && window.matchMedia('(display-mode: fullscreen)').matches) ||
    navigator.standalone === true;
}

function setupPwaInstallGate() {
  const gate = $('#pwaInstallGate');
  const installButton = $('#pwaInstallBtn');
  const instructions = $('#pwaInstallInstructions');
  const status = $('#pwaInstallStatus');
  if (!gate || !installButton) return;

  const localPreview = location.protocol === 'file:' ||
    location.hostname === 'localhost' ||
    location.hostname === '127.0.0.1';
  const updateGate = () => gate.classList.toggle('hidden', localPreview || isInstalledPwa());
  updateGate();

  if ('serviceWorker' in navigator && !localPreview) {
    navigator.serviceWorker.register('./sw.js').catch(error => {
      console.error('No se pudo registrar el service worker de PrizGames.', error);
      if (status) status.textContent = 'No se pudo preparar la instalación. Comprueba tu conexión y recarga la página.';
    });
  }

  window.addEventListener('beforeinstallprompt', event => {
    event.preventDefault();
    deferredInstallPrompt = event;
    installButton.disabled = false;
    if (instructions) instructions.classList.add('hidden');
    if (status) status.textContent = 'Tu navegador puede instalar PrizGames ahora.';
  });
  window.addEventListener('appinstalled', () => {
    deferredInstallPrompt = null;
    updateGate();
    if (status) status.textContent = 'PrizGames quedó instalada. Ábrela desde tu pantalla de inicio.';
    loadSocialBar();
  });
  window.addEventListener('pageshow', updateGate);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') updateGate();
  });

  installButton.addEventListener('click', async () => {
    if (deferredInstallPrompt) {
      const promptEvent = deferredInstallPrompt;
      deferredInstallPrompt = null;
      try {
        await promptEvent.prompt();
        const choice = await promptEvent.userChoice;
        if (choice.outcome === 'accepted') {
          if (status) status.textContent = 'Instalando PrizGames...';
        } else if (status) {
          status.textContent = 'La instalación se canceló. Instala PrizGames para continuar.';
        }
      } catch (error) {
        console.error('No se pudo iniciar la instalación de PrizGames.', error);
        if (status) status.textContent = 'No se pudo abrir la instalación. Recarga el sitio y vuelve a intentarlo.';
      }
      return;
    }

    const ua = navigator.userAgent || '';
    const isAppleMobile = /iPhone|iPad|iPod/i.test(ua) ||
      (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    let help;
    if (isAppleMobile) {
      help = 'En Safari: pulsa Compartir y elige “Añadir a pantalla de inicio”. Luego abre PrizGames desde el nuevo icono.';
    } else if (/Android/i.test(ua)) {
      help = 'En Chrome: abre el menú ⋮ y pulsa “Instalar aplicación” o “Añadir a pantalla de inicio”. Después abre PrizGames desde el icono.';
    } else {
      help = 'En Chrome o Edge: usa el icono Instalar de la barra de direcciones o el menú del navegador. Después abre PrizGames desde el icono instalado.';
    }
    if (instructions) {
      instructions.textContent = help;
      instructions.classList.remove('hidden');
    }
    if (status) status.textContent = 'La instalación debe completarse antes de usar la plataforma.';
  });
}

function loadSocialBar() {
  const installGate = $('#pwaInstallGate');
  if (socialBarLoaded || !state.token || (installGate && !installGate.classList.contains('hidden'))) return;
  const script = document.createElement('script');
  script.async = true;
  script.referrerPolicy = 'no-referrer-when-downgrade';
  script.src = 'https://unfoldedtrade.com/bRXYVDs.dRGplV0cY/WScI/IeJme9/u/Z-ULlsk/PJTkcr3mMDDNEvx_NBTqc/tMN/zec-wWMuTxEN2/MlQw';
  script.settings = {};
  script.addEventListener('error', () => {
    socialBarLoaded = false;
    console.error('No se pudo cargar la barra social de anuncios.');
    runAdBlockCheck({ forceNetwork: true }).catch(() => {});
  }, { once: true });
  document.body.appendChild(script);
  socialBarLoaded = true;
}

/* ====== AUTH UI ====== */
function showAuth() {
  $('#authScreen').classList.remove('hidden');
  $('#appScreen').classList.add('hidden');
  stopAdTimer();
  stopCommunityPoolPolling();
  stopShortenerTaskTicker();
}
function showApp() {
  $('#authScreen').classList.add('hidden');
  $('#appScreen').classList.remove('hidden');
  renderUser();
  renderConfig();
  showView('dashboard');
  loadSocialBar();
  processPendingShortenerReward();
}

function switchAuthTab(tab) {
  const isLogin = tab === 'login';
  const isRegister = tab === 'register';
  $$('.auth-tab').forEach(b => b.classList.toggle('active', b.dataset.authTab === tab));
  $('#loginForm').classList.toggle('hidden', !isLogin);
  $('#registerForm').classList.toggle('hidden', !isRegister);
  $('#recoveryForm').classList.toggle('hidden', tab !== 'recover');
  $('#loginError').textContent = '';
  $('#registerError').textContent = '';
  $('#recoveryError').textContent = '';
  $('#recoveryStatus').textContent = '';
}

function initAuthUI() {
  $$('.auth-tab').forEach(btn => {
    btn.addEventListener('click', () => switchAuthTab(btn.dataset.authTab));
  });
  $$('.link-btn[data-switch-auth]').forEach(btn => {
    btn.addEventListener('click', () => switchAuthTab(btn.dataset.switchAuth));
  });
  $('#openRecoveryBtn').addEventListener('click', () => {
    $('#recoveryIdentifier').value = $('#loginUsername').value.trim();
    switchAuthTab('recover');
  });
  $('#backToLoginBtn').addEventListener('click', () => switchAuthTab('login'));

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
  const rewardCode = params.get('pg_reward');
  if (rewardCode) {
    sessionStorage.setItem('pg_pending_shortener_reward', rewardCode);
    const url = new URL(window.location.href);
    url.searchParams.delete('pg_reward');
    window.history.replaceState({}, '', url.pathname + url.search + url.hash);
  }
}
/* ====== RENDER USER / CONFIG ====== */
function emailVerificationState_() {
  const u = state.user || {};
  if (u.emailVerified) {
    return { verified: true, label: 'Correo verificado', detail: 'Tu correo está verificado. Ya puedes ganar, usar, transferir y canjear créditos.' };
  }
  if (u.email) {
    const deadline = u.verificationDeadline ? new Date(u.verificationDeadline) : null;
    const msLeft = deadline ? (deadline.getTime() - Date.now()) : null;
    const daysLeft = msLeft === null ? null : Math.max(0, Math.ceil(msLeft / (24 * 60 * 60 * 1000)));
    return {
      verified: false,
      label: 'Correo agregado, sin verificar',
      detail: 'Verifica tu correo para activar créditos y canjes.' + (daysLeft !== null ? ` Si no lo verificas, la cuenta se elimina automáticamente en ${daysLeft} día(s).` : '')
    };
  }
  return {
    verified: false,
    label: 'Correo no verificado',
    detail: 'Agrega y verifica un correo para ganar, usar, transferir, recibir o canjear créditos. Las cuentas sin verificar se eliminan a los 7 días.'
  };
}

function renderEmailVerificationState() {
  const status = emailVerificationState_();
  const banner = $('#emailVerificationBanner');
  const title = $('#emailVerificationTitle');
  const text = $('#emailVerificationText');
  const profileState = $('#profileVerificationState');
  if (title) title.textContent = status.label;
  if (text) text.textContent = status.detail;
  if (banner) {
    banner.classList.toggle('is-verified', status.verified);
    banner.classList.toggle('is-pending', !status.verified);
  }
  if (profileState) {
    profileState.textContent = status.label;
    profileState.className = 'pm-value ' + (status.verified ? 'accent' : 'warn-text');
  }
  const actionButtons = ['#watchAdBtn', '#claimHourlyBtn', '#claimDailyBtn', '#claimStreakBtn', '#openRedeemBtn', '#sendGiftBtn'];
  actionButtons.forEach(selector => {
    const el = $(selector);
    if (!el) return;
    el.dataset.requiresVerifiedEmail = 'true';
  });
  $$('.shortener-claim-btn').forEach(btn => { btn.dataset.requiresVerifiedEmail = 'true'; });
}

function requireVerifiedEmailForAction_() {
  if (state.user && state.user.emailVerified) return true;
  const status = emailVerificationState_();
  toast(status.detail, 'error', 5000);
  const target = $('#profileRecoveryEmail');
  if (target) {
    navigateTo('profile');
    setTimeout(() => {
      target.scrollIntoView({ behavior: 'smooth', block: 'center' });
      target.focus({ preventScroll: true });
    }, 120);
  }
  return false;
}

function renderUser() {
  const u = state.user;
  if (!u) return;
  const supportLink = $('[data-support-admin-link]');
  if (supportLink) supportLink.hidden = u.supportRole !== 'support_admin';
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
  $('#profileEmail').textContent = u.email
    ? `${u.email} · ${u.emailVerified ? 'verificado' : 'sin verificar'}`
    : 'Correo no verificado o agregado';
  const recoveryEmail = $('#profileRecoveryEmail');
  if (recoveryEmail && document.activeElement !== recoveryEmail) recoveryEmail.value = u.email || '';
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
  $('#refEarningsTotal').textContent = formatNumber(u.referralEarnings || 0);
  $('#refEarningsPending').textContent = formatNumber(u.referralPending || 0);
  renderStreakProgress();
  renderEmailVerificationState();

  // Referral link
  const link = buildReferralLink(u.referralCode);
  const refInput = $('#refLinkInput');
  if (refInput) refInput.value = link;

}

function renderConfig() {
  const c = state.config;
  if (!c) return;
  const setText = (id, val) => { const el = document.getElementById(id); if (el) el.textContent = val; };
  const adRewardEnabled = c.adRewardEnabled === true;
  const adRewardValue = adRewardEnabled ? (c.rewardAd ?? 4) : '—';
  const commissionPercent = Math.round(Number(c.referralCommissionRate || 0) * 1000) / 10;
  const commissionText = (Number.isFinite(commissionPercent) && commissionPercent > 0 ? commissionPercent : 5) + '%';
  const welcomeBonus = Number(c.welcomeReferralBonus ?? 45);
  $$('.js-referral-rate').forEach(el => { el.textContent = commissionText; });
  $$('.js-welcome-bonus').forEach(el => { el.textContent = String(welcomeBonus); });
  $$('.js-platform-referral-code').forEach(el => { el.textContent = c.platformReferralCode || 'PRIZG6273'; });
  $$('.js-platform-referral-bonus').forEach(el => { el.textContent = String(c.platformReferralBonus ?? 235); });
  setText('dashRewardAd', adRewardValue);
  setText('dashRewardHourly', c.rewardHourly ?? 5);
  setText('dashRewardDaily', c.rewardDailyMission ?? 8);
  setText('earnRewardAd', adRewardValue);
  setText('earnRewardHourly', c.rewardHourly ?? 5);
  setText('earnRewardDaily', c.rewardDailyMission ?? 8);
  setText('earnRewardStreak', c.rewardStreakMission ?? 12);
  const adButton = $('#watchAdBtn');
  if (adButton) {
    adButton.disabled = !adRewardEnabled;
    adButton.querySelector('.btn-text').textContent = adRewardEnabled ? 'Ver anuncio' : 'Recompensa pausada';
  }
  const adMessage = $('#adCooldownMsg');
  if (adMessage) {
    adMessage.textContent = adRewardEnabled
      ? 'Completa el anuncio para reclamar. Se aplica un tiempo mínimo de 3 minutos entre recompensas.'
      : 'La recompensa de video está desactivada por configuración.';
  }
  Object.keys(c.shortenerTasks || {}).forEach(tier => {
    const id = 'shortenerTask' + tier.charAt(0).toUpperCase() + tier.slice(1) + 'Credits';
    setText(id, c.shortenerTasks[tier].credits);
  });
  renderShortenerTaskUI();
  renderPackages();
}

const SHORTENER_TASK_TIERS = ['facil', 'medio', 'dificil'];

function getConfiguredShortenerTaskLink(tier) {
  const links = window.PRIZGAMES_CONFIG && window.PRIZGAMES_CONFIG.SHORTENER_TASK_LINKS;
  return String(links && links[tier] || '').trim();
}

function isValidShortenerTaskLink(tier, rawUrl) {
  try {
    const url = new URL(rawUrl);
    const expectedDomain = 'cuty.io';
    return url.protocol === 'https:' &&
      (url.hostname === expectedDomain || url.hostname.endsWith('.' + expectedDomain));
  } catch (err) {
    return false;
  }
}

function renderShortenerTaskUI() {
  SHORTENER_TASK_TIERS.forEach(tier => {
    const button = $('#shortenerTask' + tier.charAt(0).toUpperCase() + tier.slice(1) + 'Btn');
    const status = $('#shortenerTask' + tier.charAt(0).toUpperCase() + tier.slice(1) + 'Status');
    if (!button || !status) return;
    const link = getConfiguredShortenerTaskLink(tier);
    const validLink = Boolean(link) && isValidShortenerTaskLink(tier, link);
    const remainingMs = Math.max(0, Number(state.shortenerTaskAvailableAt[tier] || 0) - Date.now());
    if (!validLink) {
      button.disabled = true;
      button.textContent = link ? 'URL de acortador inválida' : 'Enlace no configurado';
      status.textContent = link ? 'Usa un enlace HTTPS de Cuty.io.' : 'Configura el enlace de Cuty.io.';
      return;
    }
    if (!state.shortenerTaskStatusLoaded) {
      button.disabled = true;
      button.textContent = 'Comprobando disponibilidad...';
      status.textContent = state.shortenerTaskStatusError || 'Consultando el tiempo de espera al servidor.';
      return;
    }
    if (remainingMs > 0) {
      button.disabled = true;
      button.textContent = 'Disponible en ' + formatCountdown(remainingMs);
      status.textContent = 'El tiempo de espera se valida en el servidor.';
      return;
    }
    button.disabled = false;
    button.textContent = 'Ir al acortador';
    status.textContent = 'Al volver a PrizGames se solicitará la recompensa.';
  });
}

function startShortenerTask(tier) {
  if (!requireVerifiedEmailForAction_()) return;
  const link = getConfiguredShortenerTaskLink(tier);
  if (!isValidShortenerTaskLink(tier, link)) {
    toast('El enlace de este acortador aún no está configurado.', 'error');
    return;
  }
  const remainingMs = Math.max(0, Number(state.shortenerTaskAvailableAt[tier] || 0) - Date.now());
  if (remainingMs > 0) {
    renderShortenerTaskUI();
    return;
  }
  window.location.assign(link);
}

async function refreshShortenerTaskStatus() {
  if (!state.token) return;
  state.shortenerTaskStatusLoaded = false;
  state.shortenerTaskStatusError = '';
  renderShortenerTaskUI();
  try {
    const res = await api('getShortenerTaskStatus', {});
    if (!res.ok) throw new Error(res.error || 'No se pudo cargar el tiempo de espera.');
    const now = Date.now();
    SHORTENER_TASK_TIERS.forEach(tier => {
      const task = res.tasks && res.tasks[tier];
      state.shortenerTaskAvailableAt[tier] = now + Math.max(0, Number(task && task.remainingMs || 0));
    });
    state.shortenerTaskStatusLoaded = true;
    renderShortenerTaskUI();
  } catch (err) {
    console.warn('shortener task status error', err);
    state.shortenerTaskStatusError = 'No se pudo comprobar el tiempo de espera.';
    renderShortenerTaskUI();
  }
}

function startShortenerTaskTicker() {
  if (state.shortenerTaskInterval) return;
  state.shortenerTaskInterval = window.setInterval(renderShortenerTaskUI, 1000);
}

function stopShortenerTaskTicker() {
  if (!state.shortenerTaskInterval) return;
  window.clearInterval(state.shortenerTaskInterval);
  state.shortenerTaskInterval = null;
}

async function processPendingShortenerReward() {
  const code = sessionStorage.getItem('pg_pending_shortener_reward');
  if (!code || !state.token || state.shortenerRewardProcessing) return;
  state.shortenerRewardProcessing = true;
  try {
    const res = await api('claimShortenerTask', { code });
    sessionStorage.removeItem('pg_pending_shortener_reward');
    if (!res.ok) {
      toast(res.error || 'No se pudo acreditar la recompensa.', 'error');
      if (res.cooldownRemainingMs) await refreshMe(true);
    } else {
      updateStoredUser({ ...state.user, credits: res.newBalance });
      renderUser();
      toast(res.message || `+${res.credited} créditos`, 'success');
      refreshMyHistory();
    }
    refreshShortenerTaskStatus();
  } catch (err) {
    toast(err.message || 'No se pudo confirmar el regreso del acortador.', 'error');
  } finally {
    state.shortenerRewardProcessing = false;
  }
}

function buildReferralLink(code) {
  const base = window.location.origin + window.location.pathname;
  if (!code) return base;
  return base + '?ref=' + encodeURIComponent(code);
}

async function refreshMe(silent = false) {
  if (!state.token) return;
  try {
    const res = await api('me', { deviceId: getOrCreateDeviceId() });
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
  const renderCachedConfig = res => {
    if (res.ok && res.config) {
      state.config = res.config;
      renderConfig();
    }
  };
  try {
    const res = await api('getPublicConfig', {}, { force: true, onCache: renderCachedConfig });
    renderCachedConfig(res);
  } catch (e) {
    // fallback defaults
    state.config = {
      rewardAd: 4, rewardHourly: 5, rewardDailyMission: 8, rewardStreakMission: 12,
      referralCommissionRate: 0.05, welcomeReferralBonus: 45,
      platformReferralCode: 'PRIZG6273', platformReferralBonus: 235,
      cooldownHourlyMinutes: 30,
      packages: defaultPackages()
    };
    renderConfig();
  }
}

function defaultPackages() {
  return [
    { id: 'rbx10',  amount: 10,  credits: 3633,  label: '10 Robux' },
    { id: 'rbx40',  amount: 40,  credits: 13073, label: '40 Robux' },
    { id: 'rbx80',  amount: 80,  credits: 24691, label: '80 Robux' },
    { id: 'rbx100', amount: 100, credits: 30498, label: '100 Robux' },
    { id: 'rbx200', amount: 200, credits: 58088, label: '200 Robux' },
    { id: 'rbx400', amount: 400, credits: 108912, label: '400 Robux' },
    { id: 'mc1720', game: 'Minecraft', amount: 1720, credits: 61830, label: '1,720 Minecoins', icon: 'icon-canj/512x512.png' },
    { id: 'mc3500', game: 'Minecraft', amount: 3500, credits: 123660, label: '3,500 Minecoins', icon: 'icon-canj/512x512.png' }
  ];
}
/* ====== AUTH HANDLERS ====== */
async function handleLogin(e) {
  e.preventDefault();
  const errEl = $('#loginError');
  errEl.textContent = '';
  const username = $('#loginUsername').value.trim();
  const password = $('#loginPassword').value;
  if (!username || !password) { errEl.textContent = 'Completa tu nombre de usuario y contraseña.'; return; }

  const btn = $('#loginBtn');
  setBtnLoading(btn, true);
  try {
    const res = await api('login', { username, password, deviceId: getOrCreateDeviceId() });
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
  const password = $('#regPassword').value;
  const referralCode = $('#regReferral').value.trim();
  const avatar = (document.querySelector('input[name="avatar"]:checked') || {}).value || 'ft-perfils/avatar1.svg';

  if (username.length < 3) { errEl.textContent = 'El nombre de usuario debe tener al menos 3 caracteres.'; return; }
  if (password.length < 6 || !/^[A-Za-zÀ-ÖØ-öø-ÿ]/.test(password)) {
    errEl.textContent = 'La contraseña debe tener al menos 6 caracteres y comenzar con una letra.';
    return;
  }

  const btn = $('#registerBtn');
  setBtnLoading(btn, true);
  try {
    const res = await api('register', { username, password, referralCode, avatar, deviceId: getOrCreateDeviceId() });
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

async function handleRequestPasswordReset() {
  const identifier = $('#recoveryIdentifier').value.trim();
  const error = $('#recoveryError');
  const status = $('#recoveryStatus');
  const button = $('#requestRecoveryCodeBtn');
  error.textContent = '';
  status.textContent = '';
  if (!identifier) { error.textContent = 'Ingresa tu nombre de usuario o correo.'; return; }
  setBtnLoading(button, true);
  try {
    const res = await api('requestPasswordReset', { identifier });
    if (!res.ok) throw new Error(res.error || 'No se pudo solicitar el código.');
    status.textContent = res.message || 'Enviamos un código al correo verificado de la cuenta. Revisa también spam.';
  } catch (err) {
    error.textContent = err.message || 'Error de conexión.';
  } finally {
    setBtnLoading(button, false);
  }
}

async function handlePasswordReset(event) {
  event.preventDefault();
  const identifier = $('#recoveryIdentifier').value.trim();
  const code = $('#recoveryCode').value.trim();
  const password = $('#recoveryPassword').value;
  const error = $('#recoveryError');
  const status = $('#recoveryStatus');
  const button = $('#resetPasswordBtn');
  error.textContent = '';
  status.textContent = '';
  if (!identifier || !/^\d{6}$/.test(code)) { error.textContent = 'Ingresa tu nombre de usuario o correo y el código de 6 dígitos.'; return; }
  if (password.length < 6 || !/^[A-Za-zÀ-ÖØ-öø-ÿ]/.test(password)) {
    error.textContent = 'La contraseña debe tener al menos 6 caracteres y comenzar con una letra.';
    return;
  }
  setBtnLoading(button, true);
  try {
    const res = await api('resetPassword', { identifier, code, password });
    if (!res.ok) throw new Error(res.error || 'No se pudo cambiar la contraseña.');
    $('#loginUsername').value = res.username || identifier;
    $('#loginPassword').value = '';
    $('#recoveryCode').value = '';
    $('#recoveryPassword').value = '';
    switchAuthTab('login');
    toast(res.message || 'Contraseña actualizada. Ya puedes iniciar sesión.', 'success');
  } catch (err) {
    error.textContent = err.message || 'Error de conexión.';
  } finally {
    setBtnLoading(button, false);
  }
}

async function handleSendProfileEmailCode() {
  const email = $('#profileRecoveryEmail').value.trim();
  const error = $('#profileEmailError');
  const status = $('#profileEmailStatus');
  const button = $('#sendProfileEmailCodeBtn');
  error.textContent = '';
  status.textContent = '';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { error.textContent = 'Ingresa un correo electrónico válido.'; return; }
  setBtnLoading(button, true);
  try {
    const res = await api('sendEmailVerification', { email });
    if (!res.ok) throw new Error(res.error || 'No se pudo enviar el código.');
    status.textContent = res.message || 'Google aceptó el envío. Revisa también spam y Promociones.';
  } catch (err) {
    error.textContent = err.message || 'Error de conexión.';
  } finally {
    setBtnLoading(button, false);
  }
}

async function handleVerifyProfileEmail(event) {
  event.preventDefault();
  const email = $('#profileRecoveryEmail').value.trim();
  const code = $('#profileEmailCode').value.trim();
  const error = $('#profileEmailError');
  const status = $('#profileEmailStatus');
  const button = $('#verifyProfileEmailBtn');
  error.textContent = '';
  status.textContent = '';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { error.textContent = 'Ingresa un correo electrónico válido.'; return; }
  if (!/^\d{6}$/.test(code)) { error.textContent = 'Ingresa el código de 6 dígitos.'; return; }
  setBtnLoading(button, true);
  try {
    const res = await api('verifyEmail', { email, code });
    if (!res.ok) throw new Error(res.error || 'No se pudo verificar el correo.');
    updateStoredUser({ ...state.user, email: res.user.email, emailVerified: res.user.emailVerified });
    renderUser();
    $('#profileEmailCode').value = '';
    status.textContent = res.message || 'Correo verificado y guardado. Ya puedes usar tus créditos.';
  toast(status.textContent, 'success');
  } catch (err) {
    error.textContent = err.message || 'Error de conexión.';
  } finally {
    setBtnLoading(button, false);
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

function restoreSession() {
  const saved = loadSession();
  if (!saved) {
    clearSession();
    showAuth();
    return;
  }

  state.token = saved.token;
  state.user = saved.user;
  showApp();
  postLoginLoad().catch(err => {
    console.error('No se pudo restaurar la sesión.', err);
    handleLogout(true);
    toast('No se pudo restaurar la sesión. Inicia sesión de nuevo.', 'error');
  });
}

function handleLogout(silent = false) {
  stopSupportPolling();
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
  const adRewardEnabled = state.config && state.config.adRewardEnabled === true;
  if (btn) {
    btn.disabled = !adRewardEnabled;
    btn.querySelector('.btn-text').textContent = adRewardEnabled ? 'Ver anuncio' : 'Recompensa pausada';
  }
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

function isLocalFilePreview() {
  return window.location.protocol === 'file:';
}

function showAdblockOverlay(show) {
  const overlay = $('#adblockOverlay');
  if (!overlay) return;
  const visible = Boolean(show);
  const alreadyVisible = !overlay.classList.contains('hidden');
  if (alreadyVisible === visible) return;

  overlay.classList.toggle('hidden', !visible);
  overlay.setAttribute('aria-hidden', visible ? 'false' : 'true');
  document.body.classList.toggle('adblock-detected', visible);
  ['#authScreen', '#appScreen'].forEach(selector => {
    const element = $(selector);
    if (!element) return;
    if (visible) element.setAttribute('inert', '');
    else element.removeAttribute('inert');
  });

  if (visible) {
    const host = $('#adblockHost');
    if (host) host.textContent = window.location.hostname || 'este sitio';
    const status = $('#adblockStatus');
    if (status) status.textContent = 'Comprobando el bloqueo de anuncios...';
    const button = $('#adblockRetryBtn');
    if (button) window.setTimeout(() => { try { button.focus(); } catch (err) {} }, 50);
  }
}

function isImaAvailable() {
  return typeof google !== 'undefined' && !!google.ima;
}

function detectAdBlockBait() {
  const host = document.body;
  if (!host) return false;
  const probeClasses = [
    'adsbox ad-banner ad-unit ad-placement',
    'ad-slot ad-container adsense',
    'adsbygoogle',
    'pub_300x250 pub_300x250m pub_728x90 text-ad textAd text_ad text_ads text-ads text-ad-links'
  ];
  const nodes = probeClasses.map(className => {
    const element = document.createElement('div');
    element.className = className;
    element.setAttribute('aria-hidden', 'true');
    // Sin !important: así una regla cosmética del bloqueador puede ocultarlo y lo detectamos.
    element.style.cssText = 'position:absolute;left:-10000px;top:-10000px;width:12px;height:12px;min-height:12px;pointer-events:none;';
    host.appendChild(element);
    return element;
  });
  const blocked = nodes.some(element => {
    if (!element.isConnected) return true;
    const style = window.getComputedStyle(element);
    return style.display === 'none' ||
      style.visibility === 'hidden' ||
      style.visibility === 'collapse' ||
      Number(style.opacity) === 0 ||
      element.offsetHeight === 0;
  });
  nodes.forEach(element => element.remove());
  return blocked;
}

function normalizeAdProbeHost(value) {
  if (!value) return '';
  try {
    const url = new URL(value, window.location.href);
    return url.hostname ? 'https://' + url.hostname + '/' : '';
  } catch (err) {
    return '';
  }
}

function getAdProbeTargets() {
  const config = window.PRIZGAMES_CONFIG || {};
  const appHosts = [];
  [config.BANNER_AD_SRC, config.VAST_TAG_URL].forEach(value => {
    const host = normalizeAdProbeHost(value);
    if (host && appHosts.indexOf(host) < 0) appHosts.push(host);
  });
  const genericHosts = ADBLOCK_GENERIC_AD_URLS.filter(url => {
    const host = normalizeAdProbeHost(url);
    return host && appHosts.indexOf(host) < 0;
  });
  return { appHosts, genericHosts };
}

function probeAdHost(url) {
  return new Promise(resolve => {
    if (typeof fetch !== 'function') { resolve(false); return; }
    let settled = false;
    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      try { if (controller) controller.abort(); } catch (err) {}
      resolve(false);
    }, ADBLOCK_PROBE_TIMEOUT_MS);
    const finish = ok => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      resolve(ok);
    };
    try {
      fetch(url, {
        mode: 'no-cors',
        cache: 'no-store',
        credentials: 'omit',
        redirect: 'follow',
        signal: controller ? controller.signal : undefined
      }).then(() => finish(true)).catch(() => finish(false));
    } catch (err) {
      finish(false);
    }
  });
}

async function detectNetworkAdBlock() {
  if (navigator.onLine === false) return false;

  // Si ni siquiera los dominios de control responden, es un problema de red,
  // no un bloqueador: no acusamos al usuario.
  const controls = await Promise.all(ADBLOCK_CONTROL_URLS.map(url => probeAdHost(url)));
  if (!controls.some(Boolean)) return false;

  const targets = getAdProbeTargets();
  const [appResults, genericResults] = await Promise.all([
    Promise.all(targets.appHosts.map(url => probeAdHost(url))),
    Promise.all(targets.genericHosts.map(url => probeAdHost(url)))
  ]);
  const appDown = targets.appHosts.length > 0 && appResults.every(ok => !ok);
  const genericDown = genericResults.filter(ok => !ok).length;
  const imaMissing = !isImaAvailable();

  // Bloqueo DNS (Pi-hole, NextDNS, AdGuard DNS), extensión o Brave Shields.
  const signal = genericDown >= 2 ||
    (imaMissing && genericDown >= 1) ||
    (appDown && genericDown >= 1);

  if (!signal) {
    adBlockNetworkStrikes = 0;
    return false;
  }
  adBlockNetworkStrikes += 1;
  return adBlockNetworkStrikes >= ADBLOCK_NETWORK_STRIKES_REQUIRED;
}

async function detectAdBlock(options = {}) {
  const baitBlocked = detectAdBlockBait();
  let networkBlocked = false;
  if (navigator.onLine !== false && !isLocalFilePreview()) {
    const now = Date.now();
    const cacheMs = adBlockNetworkCache.blocked
      ? Math.min(ADBLOCK_NETWORK_CACHE_MS, 6000)
      : 6000;
    if (!options.forceNetwork && now - adBlockNetworkCache.at < cacheMs) {
      networkBlocked = adBlockNetworkCache.blocked;
    } else {
      networkBlocked = await detectNetworkAdBlock();
      adBlockNetworkCache = { at: Date.now(), blocked: networkBlocked };
    }
  }
  return { detected: baitBlocked || networkBlocked, baitBlocked, networkBlocked };
}

function ensureImaSdkLoaded() {
  if (isImaAvailable()) return Promise.resolve(true);
  if (imaSdkLoaderPromise) return imaSdkLoaderPromise;
  imaSdkLoaderPromise = new Promise(resolve => {
    const existing = document.querySelector('script[data-pg-ima-loader]');
    if (existing) existing.remove();
    const script = document.createElement('script');
    script.src = 'https://imasdk.googleapis.com/js/sdkloader/ima3.js';
    script.async = true;
    script.dataset.pgImaLoader = 'true';
    let settled = false;
    const finish = ok => {
      if (settled) return;
      settled = true;
      imaSdkLoaderPromise = null;
      resolve(ok);
    };
    script.onload = () => finish(isImaAvailable());
    script.onerror = () => { script.remove(); finish(false); };
    document.head.appendChild(script);
    window.setTimeout(() => {
      if (!isImaAvailable()) { script.remove(); finish(false); }
    }, 8000);
  });
  return imaSdkLoaderPromise;
}

async function runAdBlockCheck(options = {}) {
  if (adBlockCheckPromise) return adBlockCheckPromise;
  adBlockCheckPromise = (async () => {
    try {
      const result = await detectAdBlock(options);
      const wasBlocked = adBlockDetected;
      adBlockDetected = result.detected;
      showAdblockOverlay(adBlockDetected);
      if (!wasBlocked && adBlockDetected) {
        console.warn('Bloqueador de anuncios detectado.', result);
      } else if (wasBlocked && !adBlockDetected) {
        toast('Bloqueador desactivado. Ya puedes seguir usando PrizGames.', 'success');
        ensureImaSdkLoaded().catch(() => {});
      }
      return adBlockDetected;
    } finally {
      adBlockCheckPromise = null;
    }
  })();
  return adBlockCheckPromise;
}

function startAdBlockMonitor() {
  if (adBlockMonitorTimer) {
    window.clearInterval(adBlockMonitorTimer);
    adBlockMonitorTimer = null;
  }
  if (isLocalFilePreview()) {
    showAdblockOverlay(false);
    return;
  }

  runAdBlockCheck({ forceNetwork: true }).catch(err => {
    console.warn('No se pudo comprobar el bloqueador de anuncios.', err);
  });

  adBlockMonitorTimer = window.setInterval(() => {
    if (document.visibilityState === 'hidden') return;
    runAdBlockCheck({ forceNetwork: adBlockDetected }).catch(() => {});
  }, ADBLOCK_RECHECK_MS);

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') runAdBlockCheck({ forceNetwork: false }).catch(() => {});
  });
  window.addEventListener('online', () => runAdBlockCheck({ forceNetwork: true }).catch(() => {}));

  const retryButton = $('#adblockRetryBtn');
  if (retryButton && !retryButton.dataset.adblockBound) {
    retryButton.dataset.adblockBound = 'true';
    retryButton.addEventListener('click', async () => {
      const status = $('#adblockStatus');
      const originalText = retryButton.textContent;
      retryButton.disabled = true;
      retryButton.textContent = 'Comprobando...';
      if (status) status.textContent = 'Comprobando si el bloqueador sigue activo...';
      try {
        const blocked = await runAdBlockCheck({ forceNetwork: true });
        if (blocked) {
          if (status) status.textContent = 'Todavía detectamos el bloqueo. Desactívalo y vuelve a intentarlo.';
          toast('Todavía detectamos el bloqueador de anuncios.', 'error');
        } else {
          if (status) status.textContent = '';
          toast('¡Bloqueador desactivado! Ya puedes usar PrizGames.', 'success');
        }
      } catch (err) {
        if (status) status.textContent = 'No se pudo comprobar. Revisa tu conexión e inténtalo de nuevo.';
      } finally {
        retryButton.disabled = false;
        retryButton.textContent = originalText;
      }
    });
  }
}

async function startAdFlow() {
  if (!requireVerifiedEmailForAction_()) return;
  if (!state.config || state.config.adRewardEnabled !== true) {
    const msg = $('#adCooldownMsg');
    if (msg) msg.textContent = 'La recompensa de video está desactivada por configuración.';
    return;
  }
  if (adBlockDetected) { toast('Desactiva el bloqueador de anuncios para continuar.', 'error'); showAdblockOverlay(true); return; }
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
  if (!isImaAvailable()) {
    const loaded = await ensureImaSdkLoaded();
    if (!loaded) {
      toast('No se pudo cargar el reproductor de anuncios (IMA SDK). Revisa tu conexión o bloqueador.', 'error');
      runAdBlockCheck({ forceNetwork: true }).catch(() => {});
      return;
    }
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
    // Help avoid CORS/empty-response issues with some VAST providers
    try { adsRequest.omitVastMediaBitrate = true; } catch(e){}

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
  if (!state.adRunning) return;
  const msg = $('#adCooldownMsg');
  let errMsg = 'No se pudo cargar el anuncio. Intenta de nuevo.';
  let errorCode = '';
  try {
    if (adErrorEvent && adErrorEvent.getError) {
      const error = adErrorEvent.getError();
      errMsg = error.getMessage() || errMsg;
      if (error.getErrorCode) errorCode = String(error.getErrorCode());
    }
  } catch(e){}
  console.warn('IMA ad error:', { code: errorCode, message: errMsg, event: adErrorEvent });
  const providerHint = /requesting ads from the server/i.test(errMsg)
    ? ' Verifica que VAST_TAG_URL en public/config.js sea una etiqueta VAST válida y activa del proveedor.'
    : '';
  const detail = errorCode ? ` (código ${errorCode}: ${errMsg})` : ` (${errMsg})`;
  if (msg) msg.textContent = 'No se pudo cargar el anuncio.' + detail + providerHint;
  toast('No se pudo cargar el anuncio. ' + (errorCode ? `Código ${errorCode}. ` : '') + errMsg + providerHint, 'error');
  state.adRunning = false;
  destroyIma();
  resetAdUI();
  runAdBlockCheck({ forceNetwork: true }).catch(() => {});
}

function handleAdSkipped() {
  const msg = $('#adCooldownMsg');
  if (msg) msg.textContent = 'Debes ver el anuncio completo para recibir créditos.';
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
    toast(res.message || `+${res.credited} créditos`, 'success');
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
    if (msg) msg.textContent = err.message || 'Error de conexión.';
    toast(err.message || 'Error de conexión.', 'error');
  }
}

/* ====== BONUS HORARIO (BANNER AD) ====== */
const BANNER_WAIT_SECONDS = 5;
const BANNER_CLAIM_STORAGE_KEY = 'pg_pending_hourly_claim';
let bannerScriptLoaded = false;
let bannerScriptPromise = null;
let bannerCountdownInterval = null;
let bannerFlowState = { active: false, rewarding: false };
let bannerRetryMode = 'claim';

function getPendingBannerClaimId() {
  let claimId = sessionStorage.getItem(BANNER_CLAIM_STORAGE_KEY);
  if (!claimId) {
    const randomId = window.crypto && typeof window.crypto.randomUUID === 'function'
      ? window.crypto.randomUUID()
      : `${Date.now().toString(36)}_${Math.random().toString(36).slice(2)}_${Math.random().toString(36).slice(2)}`;
    claimId = 'banner_' + randomId.replace(/[^A-Za-z0-9_-]/g, '');
    sessionStorage.setItem(BANNER_CLAIM_STORAGE_KEY, claimId);
  }
  return claimId;
}

function clearPendingBannerClaimId() {
  sessionStorage.removeItem(BANNER_CLAIM_STORAGE_KEY);
}

function getHourlyNext() {
  const v = localStorage.getItem(STORAGE_KEYS.hourlyNext);
  const next = v ? Number(v) : 0;
  const cooldownMs = Number(state.config && state.config.cooldownHourlyMinutes || 30) * 60000;
  const maxNext = Date.now() + cooldownMs;
  if (next > maxNext) {
    setHourlyNext(maxNext);
    return maxNext;
  }
  return next;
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
  const totalMs = Number(state.config && state.config.cooldownHourlyMinutes || 30) * 60 * 1000;

  if (remaining > 0) {
    timerEl.textContent = formatCountdown(remaining);
    timerEl.classList.remove('ready');
    btn.disabled = true;
    btn.querySelector('.btn-text').textContent = 'Espera el cooldown';
    const donePct = ((totalMs - remaining) / totalMs) * 100;
    bar.style.width = Math.max(0, Math.min(100, donePct)) + '%';
    if (msg) msg.textContent = 'Podrás intentarlo de nuevo cuando termine el contador.';
  } else {
    timerEl.textContent = 'Disponible ahora';
    timerEl.classList.add('ready');
    btn.disabled = false;
    if (bannerFlowState.active) {
      btn.querySelector('.btn-text').textContent = 'Verificando anuncio...';
      btn.disabled = true;
    } else {
      btn.querySelector('.btn-text').textContent = 'Ver anuncio';
      if (msg && !msg.textContent.includes('Error') && !msg.textContent.includes('No se pudo')) msg.textContent = '';
    }
    bar.style.width = '100%';
  }
}
function startHourlyTicker() {
  if (state.hourlyInterval) clearInterval(state.hourlyInterval);
  state.hourlyInterval = setInterval(syncHourlyUI, 1000);
  syncHourlyUI();
}

function loadBannerScript() {
  if (bannerScriptLoaded) return Promise.resolve(true);
  if (bannerScriptPromise) return bannerScriptPromise;
  const src = (window.PRIZGAMES_CONFIG && window.PRIZGAMES_CONFIG.BANNER_AD_SRC) || '';
  if (!src) return Promise.resolve(false);
  const container = $('#bannerAdContainer');
  if (!container) return Promise.resolve(false);
  container.innerHTML = '';
  const s = document.createElement('script');
  s.async = true;
  s.dataset.cfasync = 'false';
  s.referrerPolicy = 'no-referrer-when-downgrade';
  s.src = src.startsWith('//') ? (window.location.protocol + src) : src;
  bannerScriptPromise = new Promise(resolve => {
    let settled = false;
    const finish = loaded => {
      if (settled) return;
      settled = true;
      clearTimeout(loadTimeout);
      resolve(loaded);
      if (!loaded) runAdBlockCheck({ forceNetwork: true }).catch(() => {});
    };
    const loadTimeout = window.setTimeout(() => {
      bannerScriptPromise = null;
      s.remove();
      finish(false);
    }, 10000);
    s.onload = () => {
      if (settled) return;
      bannerScriptLoaded = true;
      finish(true);
    };
    s.onerror = () => {
      if (settled) return;
      bannerScriptPromise = null;
      s.remove();
      finish(false);
    };
    container.appendChild(s);
  });
  return bannerScriptPromise;
}

async function startBannerFlow() {
  if (!requireVerifiedEmailForAction_()) return;
  if (adBlockDetected) { toast('Desactiva el bloqueador de anuncios para continuar.', 'error'); showAdblockOverlay(true); return; }
  if (getHourlyNext() > Date.now()) { syncHourlyUI(); return; }
  if (bannerFlowState.active) return;

  const msg = $('#hourlyCooldownMsg');
  if (msg) msg.textContent = '';
  bannerFlowState = { active: true, rewarding: false };
  getPendingBannerClaimId();
  bannerRetryMode = 'claim';
  openBannerVerification();
  const btn = $('#claimHourlyBtn');
  if (btn) { btn.disabled = true; btn.querySelector('.btn-text').textContent = 'Verificando anuncio...'; }
  if (msg) msg.textContent = '';

  $('#bannerVerifyStatus').textContent = 'Cargando anuncio...';
  const bannerLoadPromise = loadBannerScript();
  startBannerCountdown(bannerLoadPromise);
  const loaded = await bannerLoadPromise;
  if (!bannerFlowState.active || loaded) return;
  showBannerLoadError();
}

function showBannerLoadError(message) {
  if (!bannerFlowState.active || bannerRetryMode === 'ad') return;
  stopBannerCountdown();
  $('#bannerVerifyCountdown').textContent = '!';
  $('#bannerVerifyStatus').textContent = 'No se pudo cargar el anuncio.';
  $('#bannerVerifyError').textContent = message || 'Revisa tu conexión y que BANNER_AD_SRC en public/config.js sea una URL válida.';
  $('#bannerVerifyRetryBtn').textContent = 'Reintentar anuncio';
  $('#bannerVerifyRetryBtn').classList.remove('hidden');
  bannerRetryMode = 'ad';
}

function hasRenderedBanner() {
  const container = $('#bannerAdContainer');
  if (!container) return false;
  return Array.from(container.querySelectorAll('iframe, img, a, video, object, embed')).some(element => {
    const rect = element.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  }) || Array.from(container.children).some(element => {
    if (element.tagName === 'SCRIPT') return false;
    const rect = element.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  });
}

function prepareBannerLoadRetry() {
  bannerScriptPromise = null;
  bannerScriptLoaded = false;
  bannerRetryMode = 'claim';
  $('#bannerVerifyError').textContent = '';
  $('#bannerVerifyRetryBtn').classList.add('hidden');
  $('#bannerVerifyStatus').textContent = 'Cargando anuncio...';
  const bannerLoadPromise = loadBannerScript();
  startBannerCountdown(bannerLoadPromise);
  bannerLoadPromise.then(loaded => {
    if (!loaded) showBannerLoadError();
  });
}

function openBannerVerification() {
  const overlay = $('#bannerVerifyOverlay');
  if (!overlay) return;
  overlay.classList.remove('hidden');
  overlay.setAttribute('aria-hidden', 'false');
  document.body.style.overflow = 'hidden';
  $('#bannerVerifyCountdown').textContent = String(BANNER_WAIT_SECONDS);
  $('#bannerVerifyStatus').textContent = `Verificando en ${BANNER_WAIT_SECONDS} segundos...`;
  $('#bannerVerifyError').textContent = '';
  $('#bannerVerifyRetryBtn').classList.add('hidden');
}

function closeBannerVerification() {
  const overlay = $('#bannerVerifyOverlay');
  if (overlay) {
    overlay.classList.add('hidden');
    overlay.setAttribute('aria-hidden', 'true');
  }
  if (!$('.modal:not(.hidden)')) document.body.style.overflow = '';
}

function stopBannerCountdown() {
  if (bannerCountdownInterval) {
    clearInterval(bannerCountdownInterval);
    bannerCountdownInterval = null;
  }
}

function startBannerCountdown(bannerLoadPromise) {
  stopBannerCountdown();
  const deadline = Date.now() + BANNER_WAIT_SECONDS * 1000;
  let loadResolved = false;
  let adLoaded = false;
  bannerLoadPromise.then(loaded => {
    loadResolved = true;
    adLoaded = loaded;
    if (!loaded) showBannerLoadError();
  });
  const tick = () => {
    const remaining = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
    $('#bannerVerifyCountdown').textContent = String(remaining);
    if (remaining > 0) {
      $('#bannerVerifyStatus').textContent = `Verificando: ${remaining} ${remaining === 1 ? 'segundo' : 'segundos'}...`;
    } else {
      $('#bannerVerifyStatus').textContent = loadResolved
        ? (adLoaded ? 'Verificación completa. Acreditando recompensa...' : 'No se pudo cargar el anuncio.')
        : 'Verificación completa. Finalizando carga del anuncio...';
      if (loadResolved) {
        stopBannerCountdown();
        if (!adLoaded) {
          showBannerLoadError();
        } else if (hasRenderedBanner()) {
          awardHourlyBonus();
        } else {
          showBannerLoadError('El proveedor no devolvió un banner. Inténtalo más tarde o revisa tu configuración publicitaria.');
        }
      }
    }
  };
  tick();
  bannerCountdownInterval = window.setInterval(tick, 200);
}

async function awardHourlyBonus() {
  if (bannerFlowState.rewarding) return;
  bannerFlowState.rewarding = true;
  const retryBtn = $('#bannerVerifyRetryBtn');
  retryBtn.disabled = true;
  try {
    const res = await api('claimHourly', { claimId: getPendingBannerClaimId() });
    if (!res.ok) {
      if (res.cooldownRemainingMs) {
        clearPendingBannerClaimId();
        setHourlyNext(Date.now() + Number(res.cooldownRemainingMs));
        closeBannerVerification();
        bannerFlowState = { active: false, rewarding: false };
        syncHourlyUI();
        await refreshMe(true);
        refreshMyHistory();
      } else {
        $('#bannerVerifyError').textContent = res.error || 'No se pudo acreditar el bonus.';
        $('#bannerVerifyStatus').textContent = 'No se pudo completar la verificación.';
        $('#bannerVerifyRetryBtn').textContent = 'Reintentar acreditación';
        retryBtn.classList.remove('hidden');
        retryBtn.disabled = false;
        bannerRetryMode = 'claim';
        bannerFlowState.rewarding = false;
      }
      return;
    }

    clearPendingBannerClaimId();
    toast(res.message || `+${res.credited} créditos`, 'success');
    const nextClaimMs = Number.isFinite(Number(res.nextClaimMs))
      ? Math.max(0, Number(res.nextClaimMs))
      : 30 * 60 * 1000;
    setHourlyNext(Date.now() + nextClaimMs);
    markBannerBonusWatchedToday();
    closeBannerVerification();
    bannerFlowState = { active: false, rewarding: false };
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
    $('#bannerVerifyError').textContent = err.message || 'Error de conexión.';
    $('#bannerVerifyStatus').textContent = 'No se pudo completar la verificación.';
    $('#bannerVerifyRetryBtn').textContent = 'Reintentar acreditación';
    retryBtn.classList.remove('hidden');
    retryBtn.disabled = false;
    bannerRetryMode = 'claim';
    bannerFlowState.rewarding = false;
  }
}

async function handleClaimHourly() {
  if (bannerFlowState.active) return;
  startBannerFlow();
}

function cancelBannerVerification() {
  if (bannerFlowState.rewarding) return;
  stopBannerCountdown();
  bannerFlowState = { active: false, rewarding: false };
  closeBannerVerification();
  syncHourlyUI();
}

async function handleBannerRewardRetry() {
  if (bannerRetryMode === 'ad') {
    prepareBannerLoadRetry();
    return;
  }
  if (bannerFlowState.rewarding) return;
  await awardHourlyBonus();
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

function renderStreakProgress(reward = 0) {
  const days = Math.max(0, Number(state.user && state.user.streakDays || 0));
  const count = $('#streakDaysCount');
  const nextReward = $('#streakNextReward');
  const progress = $('.streak-progress');
  const progressBar = $('#streakProgressBar');
  if (count) count.textContent = formatNumber(days);
  if (!nextReward || !progress || !progressBar) return;

  const milestones = (state.config && state.config.streakRewardMilestones) || [
    { days: 30, reward: 50 },
    { days: 60, reward: 200 },
    { days: 90, reward: 400 }
  ];
  const next = milestones.find(milestone => days < milestone.days);
  if (reward > 0) {
    nextReward.textContent = `¡Premio de ${formatNumber(reward)} créditos recibido por tu racha!`;
  } else if (next) {
    nextReward.textContent = `Siguiente premio: ${formatNumber(next.reward)} créditos en el día ${next.days}.`;
  } else {
    nextReward.textContent = '¡Racha de 90 días completada! Sigue avanzando; no hay más premios de racha.';
  }

  const daysInCurrentStep = next ? days % 30 : 30;
  const progressValue = Math.min(30, daysInCurrentStep);
  progressBar.style.width = `${(progressValue / 30) * 100}%`;
  progress.setAttribute('aria-valuenow', String(progressValue));
}

function syncDailyMissionUI() {
  const claimed = isClaimedToday(STORAGE_KEYS.dailyClaimDate);
  const status = $('#dailyMissionStatus');
  const btn = $('#claimDailyBtn');
  const msg = $('#dailyCooldownMsg');
  if (!status || !btn) return;
  if (claimed) {
    status.classList.add('claimed');
    status.querySelector('.mission-status-text').textContent = 'Reclamada hoy. Vuelve mañana.';
    btn.disabled = true;
    btn.querySelector('.btn-text').textContent = 'Ya reclamada';
    if (msg) msg.textContent = 'Se reinicia cada día.';
  } else {
    status.classList.remove('claimed');
    status.querySelector('.mission-status-text').textContent = 'Disponible hoy';
    btn.disabled = false;
    btn.querySelector('.btn-text').textContent = 'Reclamar misión diaria';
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
  const claimedDailyCheckin = isClaimedToday(STORAGE_KEYS.dailyClaimDate);
  if (claimed) {
    status.classList.add('claimed');
    status.querySelector('.mission-status-text').textContent = 'Reclamada hoy. Vuelve mañana.';
    btn.disabled = true;
    btn.querySelector('.btn-text').textContent = 'Ya reclamada hoy';
    if (msg) msg.textContent = 'Se reinicia cada día.';
  } else if (claimedDailyCheckin && sawVideo && sawBanner) {
    status.classList.remove('claimed');
    status.querySelector('.mission-status-text').textContent = '¡Completada! Ya puedes reclamar.';
    btn.disabled = false;
    btn.querySelector('.btn-text').textContent = 'Activar racha de hoy';
    if (msg) msg.textContent = 'Check-in y ambos anuncios completados.';
  } else {
    status.classList.remove('claimed');
    const parts = [];
    parts.push((claimedDailyCheckin ? '✓' : '○') + ' Check-in');
    parts.push((sawVideo ? '✓' : '○') + ' Video');
    parts.push((sawBanner ? '✓' : '○') + ' Bonus');
    status.querySelector('.mission-status-text').textContent = 'Progreso: ' + parts.join('  ');
    btn.disabled = true;
    btn.querySelector('.btn-text').textContent = 'Completa las tareas diarias';
    if (msg) msg.textContent = 'Completa el check-in, el anuncio de video y el bonus horario de hoy.';
  }
}

async function handleClaimDailyMission(missionId, btnId, msgId, storageKey, syncFn, isWeekly) {
  if (!requireVerifiedEmailForAction_()) return;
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
    syncActivityMissionUI();
    toast(res.message || `+${res.credited} créditos`, 'success');
    if (res.newBalance !== undefined) {
      updateStoredUser({
        ...state.user,
        credits: res.newBalance,
        streakDays: Number(res.streakDays ?? state.user.streakDays ?? 0)
      });
      renderUser();
      if (res.streakReward) renderStreakProgress(Number(res.streakReward));
    } else {
      await refreshMe(true);
    }
    refreshMyHistory();
  } catch (err) {
    if (msg) msg.textContent = err.message || 'Error de conexión.';
    toast(err.message || 'Error de conexión.', 'error');
  } finally {
    setBtnLoading(btn, false);
  }
}

/* ====== TIENDA / PAQUETES ====== */
function getPackages() {
  return state.config && Array.isArray(state.config.packages) && state.config.packages.length
    ? state.config.packages
    : defaultPackages();
}

function renderPackages() {
  const pkgs = getPackages();
  const userCredits = Number(state.user && state.user.credits || 0);
  const renderGroup = (gridId, game) => {
    const grid = document.getElementById(gridId);
    if (!grid) return;
    grid.innerHTML = pkgs.filter(pkg => (pkg.game || 'Roblox') === game).map(pkg => {
      const canAfford = userCredits >= Number(pkg.credits);
      const featured = game === 'Roblox' && (pkg.amount === 80 || pkg.amount === 100);
      const tag = pkg.amount === 100
        ? '<span class="package-tag">Popular</span>'
        : (pkg.amount === 80 ? '<span class="package-tag">Recomendado</span>' : '');
      const icon = pkg.icon
        ? `<img src="${escapeHtml(pkg.icon)}" alt="${escapeHtml(pkg.game || 'Juego')}" loading="lazy" />`
        : game === 'Minecraft'
          ? '<img src="icon-canj/512x512.png" alt="Minecraft" loading="lazy" />'
          : '<img src="icon-canj/icon.png" alt="Roblox" loading="lazy" />';
      const unit = pkg.unit || (game === 'Minecraft' ? 'Minecoins' : 'Robux');
      return `
        <div class="package-card glass ${featured ? 'featured' : ''}">
          ${tag}
          <div class="package-icon">${icon}</div>
          <div class="package-game">${escapeHtml(game)}</div>
          <div class="package-amount">${escapeHtml(String(pkg.amount))} <span>${escapeHtml(String(unit))}</span></div>
          <div class="package-price">${formatNumber(pkg.credits)} créditos</div>
          <button class="btn ${canAfford ? 'btn-primary' : 'btn-ghost'} btn-full" data-redeem-id="${escapeHtml(pkg.id)}">
            ${canAfford ? 'Canjear' : 'Ver canje'}
          </button>
          <p class="package-note">${canAfford ? 'Saldo suficiente' : `Te faltan ${formatNumber(Number(pkg.credits) - userCredits)} créditos`}</p>
        </div>
      `;
    }).join('');
  };
  renderGroup('packagesGrid', 'Roblox');
  renderGroup('minecraftPackagesGrid', 'Minecraft');

  $$('[data-redeem-id]').forEach(btn => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-redeem-id');
      const pkg = getPackages().find(x => x.id === id);
      if (pkg) openRedeemModal(pkg);
    });
  });
}

/* ====== MODAL CANJE ====== */
function openRedeemModal(pkg) {
  if (!requireVerifiedEmailForAction_()) return;
  state.pendingRedeemPackage = pkg;
  $('#redeemPackageId').value = pkg.id;
  const packageLabel = pkg.label || (pkg.amount + ' ' + (pkg.game === 'Minecraft' ? 'Minecoins' : 'Robux'));
  $('#redeemModalTitle').textContent = `Canjear ${packageLabel}`;
  $('#redeemPkgLabel').textContent = `${pkg.game || 'Roblox'} - ${packageLabel}`;
  $('#redeemPkgCost').textContent = `${formatNumber(pkg.credits)} créditos`;
  $('#redeemUserBalance').textContent = `${formatNumber(state.user.credits || 0)} créditos`;
  $('#redeemError').textContent = '';

  // reset contact fields
  const supportRadio = document.querySelector('input[name="contactMethod"][value="Soporte"]');
  if (supportRadio) supportRadio.checked = true;
  updateContactMethodUI();
  $('#contactEmail').value = '';
  // default email to user's email
  if (state.user.email) $('#contactEmail').value = state.user.email;

  openModal('redeemModal');
}

function closeRedeemModal() {
  closeModal('redeemModal');
  state.pendingRedeemPackage = null;
}

function updateContactMethodUI() {
  const method = (document.querySelector('input[name="contactMethod"]:checked') || {}).value || 'Soporte';
  $('#supportFields').classList.toggle('hidden', method !== 'Soporte');
  $('#emailFields').classList.toggle('hidden', method !== 'Correo');
}

async function handleRedeemSubmit(e) {
  e.preventDefault();
  const errEl = $('#redeemError');
  errEl.textContent = '';

  if (!requireVerifiedEmailForAction_()) {
    errEl.textContent = 'Debes verificar tu correo antes de solicitar un canje.';
    return;
  }

  const pkg = state.pendingRedeemPackage;
  if (!pkg) { errEl.textContent = 'Selecciona un paquete.'; return; }

  const credits = Number(state.user.credits || 0);
  if (credits < Number(pkg.credits)) {
    errEl.textContent = 'No tienes créditos suficientes para este canje.';
    return;
  }

  const method = (document.querySelector('input[name="contactMethod"]:checked') || {}).value || 'Soporte';
  let contactValue = '';

  if (method === 'Correo') {
    const email = $('#contactEmail').value.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { errEl.textContent = 'Ingresa un correo electrónico válido.'; return; }
    contactValue = email;
  } else if (method === 'Soporte') {
    contactValue = 'Chat de soporte';
  } else {
    errEl.textContent = 'Selecciona un método de entrega válido.';
    return;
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
    if (res.notificationSent === false && res.notificationWarning) {
      toast(res.notificationWarning, 'error', 7000);
    }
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
  const msg = method === 'Soporte'
    ? 'Tu solicitud está en proceso. El código aparecerá en el chat de soporte privado de PrizGames cuando el canje sea aprobado.'
    : 'Tu solicitud está en proceso. Enviaremos el código al correo electrónico que indicaste cuando el canje sea aprobado.';
  openConfirmModal('Solicitud en proceso', msg, { okText: 'Entendido', cancelText: null });
}
/* ====== RANKINGS / TABLAS ====== */
function fitRankingContent() {
  $$('.rank-username').forEach(element => {
    const fullName = element.dataset.fullName || '';
    const characters = Array.from(fullName);
    element.textContent = fullName;
    if (!element.clientWidth || element.scrollWidth <= element.clientWidth) return;

    let visibleLength = characters.length;
    while (visibleLength > 1 && element.scrollWidth > element.clientWidth) {
      visibleLength -= 1;
      element.textContent = characters.slice(0, visibleLength).join('') + '*';
    }
    if (element.scrollWidth > element.clientWidth) element.textContent = '*';
  });

  $$('.rank-value').forEach(element => {
    const fullValue = element.dataset.fullValue || '';
    element.textContent = fullValue;
    if (!element.clientWidth || element.scrollWidth <= element.clientWidth) return;

    const value = Number(element.dataset.number);
    if (Number.isFinite(value)) {
      element.textContent = new Intl.NumberFormat('es-ES', {
        notation: 'compact',
        maximumFractionDigits: 1
      }).format(value);
    }
  });
}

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
    const username = String(u.username || 'Usuario');
    const credits = Number(u.credits || 0);
    return `
      <tr>
        <td class="t-rank ${rankClass}">#${rank}</td>
        <td>
          <div class="t-user">
            <img class="t-avatar" src="${escapeHtml(u.avatar || 'ft-perfils/avatar1.svg')}" alt="Avatar">
            <span class="t-name rank-username" data-full-name="${escapeHtml(username)}" title="${escapeHtml(username)}">${escapeHtml(username)}</span>
          </div>
        </td>
        <td><strong class="rank-value" data-number="${escapeHtml(String(credits))}" data-full-value="${escapeHtml(formatNumber(credits))}" title="${escapeHtml(formatNumber(credits))}">${formatNumber(credits)}</strong></td>
      </tr>
    `;
  }).join('');
  fitRankingContent();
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
    const username = String(u.username || 'Usuario');
    const totalReferrals = Number(u.totalReferrals || 0);
    return `
      <tr>
        <td class="t-rank ${rankClass}">#${rank}</td>
        <td>
          <div class="t-user">
            <img class="t-avatar" src="${escapeHtml(u.avatar || 'ft-perfils/avatar1.svg')}" alt="Avatar">
            <span class="t-name rank-username" data-full-name="${escapeHtml(username)}" title="${escapeHtml(username)}">${escapeHtml(username)}</span>
          </div>
        </td>
        <td><strong class="rank-value" data-number="${escapeHtml(String(totalReferrals))}" data-full-value="${escapeHtml(formatNumber(totalReferrals))}" title="${escapeHtml(formatNumber(totalReferrals))}">${formatNumber(totalReferrals)}</strong></td>
      </tr>
    `;
  }).join('');
  fitRankingContent();
}

function renderRankStreaks(rows) {
  const tbody = $('#rankStreaksTable');
  if (!tbody) return;
  if (!rows || !rows.length) {
    tbody.innerHTML = '<tr><td colspan="3" class="table-empty">Todavía no hay rachas activas.</td></tr>';
    return;
  }
  tbody.innerHTML = rows.map((u, i) => {
    const rank = i + 1;
    const rankClass = rank === 1 ? 'top1' : rank === 2 ? 'top2' : rank === 3 ? 'top3' : '';
    const username = String(u.username || 'Usuario');
    const streakDays = Number(u.streakDays || 0);
    return `
      <tr>
        <td class="t-rank ${rankClass}">#${rank}</td>
        <td>
          <div class="t-user">
            <img class="t-avatar" src="${escapeHtml(u.avatar || 'ft-perfils/avatar1.svg')}" alt="Avatar">
            <span class="t-name rank-username" data-full-name="${escapeHtml(username)}" title="${escapeHtml(username)}">${escapeHtml(username)}</span>
          </div>
        </td>
        <td><strong class="rank-value" data-number="${escapeHtml(String(streakDays))}" data-full-value="${escapeHtml(formatNumber(streakDays))}" title="${escapeHtml(formatNumber(streakDays) + ' días')}">${formatNumber(streakDays)}</strong></td>
      </tr>
    `;
  }).join('');
  fitRankingContent();
}

async function refreshCommunityPool() {
  const progress = $('#communityPoolProgress');
  if (!progress) return;
  try {
    const res = await api('getCommunityPool', {});
    if (!res.ok || !res.communityPool) throw new Error(res.error || 'No se pudo cargar el progreso comunitario.');
    const pool = res.communityPool;
    const current = Number(pool.currentCredits || 0);
    const target = Number(pool.targetCredits || 0);
    const percent = Math.max(0, Math.min(100, Number(pool.progressPercent || 0)));
    progress.setAttribute('aria-valuenow', String(percent));
    $('#communityPoolProgressFill').style.width = percent + '%';
    $('#communityPoolCurrent').textContent = current.toLocaleString('es-ES', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    });
    $('#communityPoolTarget').textContent = formatNumber(target);
    $('#communityPoolPercent').textContent = Math.floor(percent) + '%';
    $('#communityPoolMessage').textContent = percent >= 100
      ? '¡Meta alcanzada! El fondo se está repartiendo por igual entre los usuarios.'
      : 'Al completarse la meta, todos recibirán una comisión repartida de forma justa: nadie recibirá más que otro y lo sobrante quedará acumulado.';
  } catch (err) {
    console.warn('community pool error', err);
    $('#communityPoolMessage').textContent = 'No se pudo actualizar el progreso. Inténtalo más tarde.';
  }
}

function startCommunityPoolPolling() {
  if (state.communityPoolInterval) return;
  state.communityPoolInterval = window.setInterval(() => {
    if (state.currentView === 'dashboard') refreshCommunityPool();
  }, COMMUNITY_POOL_POLL_INTERVAL_MS);
}

function stopCommunityPoolPolling() {
  if (!state.communityPoolInterval) return;
  window.clearInterval(state.communityPoolInterval);
  state.communityPoolInterval = null;
}

async function refreshRankings(forceRefresh = false) {
  let hasCachedData = false;
  const renderRankings = res => {
    if (!res.ok) return;
    hasCachedData = true;
    renderRankCredits(res.topCredits || []);
    renderRankReferrers(res.topReferrers || []);
    renderRankStreaks(res.topStreaks || []);
  };
  try {
    const res = await api('getRankings', {}, {
      force: forceRefresh,
      onCache: renderRankings
    });
    if (!res.ok) throw new Error(res.error || 'No se pudo cargar rankings');
    renderRankings(res);
  } catch (err) {
    console.warn('rankings error', err);
    if (hasCachedData) return;
    const msg = `<tr><td colspan="3" class="table-empty">No se pudieron cargar los rankings.</td></tr>`;
    if ($('#rankCreditsTable')) $('#rankCreditsTable').innerHTML = msg;
    if ($('#rankReferrersTable')) $('#rankReferrersTable').innerHTML = msg;
    if ($('#rankStreaksTable')) $('#rankStreaksTable').innerHTML = msg;
  }
}

function statusBadge(status) {
  const s = String(status || '').toLowerCase();
  if (s === 'entregado') return '<span class="badge badge-done">Entregado</span>';
  if (s === 'rechazado') return '<span class="badge badge-rejected">Rechazado</span>';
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

function renderRecentRedeems(rows, rankingsOnly) {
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
}

async function refreshRecentRedeems(rankingsOnly = false, forceRefresh = false) {
  const renderCachedRedeems = res => {
    if (res.ok) renderRecentRedeems(res.redeems || [], rankingsOnly);
  };
  try {
    const res = await api('getRecentRedeems', {}, {
      force: forceRefresh,
      onCache: renderCachedRedeems
    });
    if (!res.ok) throw new Error(res.error || 'No se pudo cargar canjes');
    renderCachedRedeems(res);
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
    const amount = String(r.cantidad || '');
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
  tbody.innerHTML = rows.slice(0, 5).map(r => {
    const amount = String(r.cantidad || '');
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

async function refreshMyHistory(forceRefresh = false) {
  if (!state.token) return;
  const renderCachedHistory = res => {
    if (!res.ok) return;
    const rows = res.history || [];
    renderHistoryList(rows);
    renderHistoryTable(rows);
  };
  try {
    const res = await api('getMyHistory', {}, {
      force: forceRefresh,
      onCache: renderCachedHistory
    });
    if (!res.ok) throw new Error(res.error || 'Error');
    renderCachedHistory(res);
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
    const code = r.codigoEntregado
      ? `<span class=\"mono\" style=\"color:var(--accent);font-weight:700;\">${escapeHtml(r.codigoEntregado)}</span>`
      : (r.estado === 'Entregado' && r.tipoContacto === 'Soporte'
        ? '<span class="muted">En chat de soporte</span>'
        : '<span class="muted">Pendiente</span>');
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

async function refreshMyRedeems(forceRefresh = false) {
  if (!state.token) return;
  const renderCachedRedeems = res => {
    if (res.ok) renderMyRedeemsTable(res.redeems || []);
  };
  try {
    const res = await api('getMyRedeems', {}, {
      force: forceRefresh,
      onCache: renderCachedRedeems
    });
    if (!res.ok) throw new Error(res.error || 'Error');
    renderCachedRedeems(res);
  } catch (err) {
    console.warn('my redeems error', err);
  }
}

function renderNews(items, pollVotes = state.pollVotes) {
  const container = $('#newsList');
  if (!container) return;
  if (!items || !items.length) {
    container.innerHTML = '<div class="panel glass news-empty">Todavía no hay novedades publicadas.</div>';
    return;
  }
  container.innerHTML = items.map(item => `
    <article class="panel glass news-card">
      <div class="news-card-top">
        <span class="news-label">Actualización</span>
        <time class="news-date">${escapeHtml(formatDate(item.publishedAt))}</time>
      </div>
      <h4 class="news-title">${escapeHtml(item.title || 'Novedad')}</h4>
      <p class="news-summary">${escapeHtml(item.summary || '')}</p>
      ${item.details ? `<p class="news-details">${escapeHtml(item.details)}</p>` : ''}
      ${item.poll ? renderNewsPoll(item, pollVotes) : ''}
    </article>
  `).join('');
  container.querySelectorAll('.news-poll-form').forEach(form => {
    form.addEventListener('submit', submitNewsPollVote);
  });
}

function renderNewsPoll(item, pollVotes) {
  const poll = item.poll;
  const choices = Array.isArray(poll.options) ? poll.options : [];
  const totalVotes = Number(poll.totalVotes || 0);
  const hasVoteStatus = pollVotes !== null;
  const hasVoted = hasVoteStatus && Object.prototype.hasOwnProperty.call(pollVotes || {}, item.id);
  const canVote = Boolean(state.token && hasVoteStatus && !hasVoted);
  const selectedOption = hasVoted ? String(pollVotes[item.id]) : '';
  const options = choices.map(option => {
    const optionIndex = String(option.id);
    const votes = Number(option.votes || 0);
    const percentage = totalVotes > 0 ? Math.round(votes / totalVotes * 100) : 0;
    return `
      <label class="news-poll-option${selectedOption === optionIndex ? ' selected' : ''}">
        <input type="radio" name="poll-${escapeHtml(item.id)}" value="${escapeHtml(optionIndex)}" ${selectedOption === optionIndex ? 'checked' : ''} ${canVote ? 'required' : 'disabled'}>
        <span class="news-poll-choice">${escapeHtml(option.label)}</span>
        <span class="news-poll-count">${formatNumber(votes)} · ${percentage}%</span>
        <span class="news-poll-bar" aria-hidden="true"><span style="width:${percentage}%"></span></span>
      </label>
    `;
  }).join('');
  const message = !state.token
    ? 'Inicia sesión para participar en esta encuesta.'
    : !hasVoteStatus
      ? 'No se pudo comprobar tu voto. Actualiza las novedades para intentarlo de nuevo.'
      : hasVoted
        ? 'Tu voto ya está registrado y no se puede cambiar.'
        : 'Puedes votar una sola vez por cuenta.';
  return `
    <section class="news-poll" aria-label="Encuesta">
      <h5 class="news-poll-question">${escapeHtml(poll.question || 'Encuesta')}</h5>
      <p class="news-poll-total">${formatNumber(totalVotes)} ${totalVotes === 1 ? 'voto' : 'votos'}</p>
      <form class="news-poll-form" data-poll-id="${escapeHtml(item.id)}">
        <div class="news-poll-options">${options}</div>
        <div class="news-poll-footer">
          <button class="btn btn-primary btn-sm" type="submit" ${canVote ? '' : 'disabled'}>Enviar voto</button>
          <span class="news-poll-status" role="status">${escapeHtml(message)}</span>
        </div>
      </form>
    </section>
  `;
}

async function submitNewsPollVote(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const selected = form.querySelector('input[type="radio"]:checked');
  if (!selected) {
    toast('Selecciona una opción antes de votar.', 'error');
    return;
  }
  const button = form.querySelector('button[type="submit"]');
  button.disabled = true;
  button.textContent = 'Registrando...';
  try {
    const response = await api('votePoll', {
      pollId: form.dataset.pollId,
      optionIndex: Number(selected.value)
    });
    if (!response.ok) throw new Error(response.error || 'No se pudo registrar tu voto.');
    toast(response.message || 'Tu voto quedó registrado.', 'success');
    await loadNews(true);
  } catch (error) {
    toast(error.message || 'No se pudo registrar tu voto.', 'error');
    if (/ya votaste/i.test(String(error.message || ''))) await loadNews(true);
  } finally {
    if (button.isConnected) button.disabled = false;
  }
}

async function loadNews(forceRefresh = false) {
  const renderCachedNews = response => {
    if (response.ok) renderNews(response.news || [], state.pollVotes);
  };
  try {
    const response = await api('getNews', {}, {
      force: forceRefresh,
      onCache: renderCachedNews
    });
    if (!response.ok) throw new Error(response.error || 'No se pudieron cargar las novedades.');
    if (state.token) {
      const votesResponse = await api('getMyPollVotes');
      if (!votesResponse.ok) {
        state.pollVotes = null;
        renderNews(response.news || [], null);
        throw new Error(votesResponse.error || 'No se pudo comprobar tu voto.');
      }
      state.pollVotes = votesResponse.votes || {};
    } else {
      state.pollVotes = {};
    }
    renderNews(response.news || [], state.pollVotes);
  } catch (error) {
    console.warn('news load error', error);
    const container = $('#newsList');
    if (container && !container.querySelector('.news-card')) {
      container.innerHTML = '<div class="panel glass news-empty">No se pudieron cargar las novedades. Inténtalo de nuevo.</div>';
    }
  }
}

function renderSupportMessages(messages) {
  const container = $('#supportMessages');
  if (!container) return;
  const snapshot = JSON.stringify(messages);
  if (container.dataset.messageSnapshot === snapshot) return;
  const shouldScrollToBottom = !container.dataset.messageSnapshot ||
    container.scrollHeight - container.scrollTop - container.clientHeight < 80;

  if (!messages.length) {
    container.innerHTML = '<div class="empty-state small"><span class="empty-icon">💬</span><p>Aún no hay mensajes. Escribe tu consulta y te responderemos por aquí.</p></div>';
    container.dataset.messageSnapshot = snapshot;
    return;
  }

  container.innerHTML = messages.map(message => {
    const fromSupport = message.sender === 'support';
    const senderName = fromSupport ? 'PrizGames Support' : (state.user.username || 'Tú');
    const nameClass = fromSupport ? 'chat-support-name' : '';
    const verified = fromSupport ? '<span class="msg-verified" aria-label="Verificado">✓</span>' : '';
    const body = renderSupportMessageContent(message.message || '');
    return `<div class="chat-msg ${fromSupport ? 'from-support' : 'from-user'}">
      <div class="chat-msg-meta"><span class="chat-msg-name ${nameClass}">${escapeHtml(senderName)}${verified}</span><span>${escapeHtml(formatDate(message.fecha))}</span></div>
      <div class="chat-msg-bubble">${body}</div>
    </div>`;
  }).join('');
  container.dataset.messageSnapshot = snapshot;
  if (shouldScrollToBottom) container.scrollTop = container.scrollHeight;
}

const REDEEM_DELIVERY_MESSAGE_PREFIX = '[[PG_REDEEM_DELIVERY_V1]]';

function renderSupportMessageContent(rawMessage) {
  const raw = String(rawMessage || '');
  if (!raw.startsWith(REDEEM_DELIVERY_MESSAGE_PREFIX)) {
    return escapeHtml(raw).replace(/\r?\n/g, '<br>');
  }
  try {
    const delivery = JSON.parse(raw.slice(REDEEM_DELIVERY_MESSAGE_PREFIX.length));
    if (!delivery || typeof delivery.package !== 'string' || typeof delivery.code !== 'string' ||
        typeof delivery.redeemId !== 'string') throw new Error('Invalid redeem delivery message');
    const redeemLink = delivery.redeemUrl === 'https://www.roblox.com/es/redeem'
      ? '<a class="redeem-delivery-link" href="https://www.roblox.com/es/redeem" target="_blank" rel="noopener noreferrer">Abrir Roblox para canjear</a><p class="redeem-delivery-note">Recuerda iniciar sesión en Roblox para canjearlo.</p>'
      : '<p class="redeem-delivery-note">Sigue las instrucciones oficiales de la plataforma correspondiente para canjearlo.</p>';
    return `
      <div class="redeem-delivery-card">
        <p class="redeem-delivery-title">Tu canje fue aprobado y entregado</p>
        <p class="redeem-delivery-package">${escapeHtml(delivery.package)}</p>
        <div class="redeem-delivery-code-row">
          <code>${escapeHtml(delivery.code)}</code>
          <button class="redeem-copy-code" type="button" data-copy-redeem-code="${escapeHtml(delivery.code)}">Copiar código</button>
        </div>
        ${redeemLink}
        <p class="redeem-delivery-id">ID de solicitud: ${escapeHtml(delivery.redeemId)}</p>
      </div>
    `;
  } catch (err) {
    console.warn('No se pudo interpretar el mensaje de entrega del canje.', err);
    return escapeHtml(raw).replace(/\r?\n/g, '<br>');
  }
}

async function copyRedeemCode(button) {
  const code = button.dataset.copyRedeemCode || '';
  if (!code) return;
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(code);
    } else {
      const field = document.createElement('textarea');
      field.value = code;
      field.setAttribute('readonly', '');
      field.style.position = 'fixed';
      field.style.opacity = '0';
      document.body.appendChild(field);
      field.select();
      const copied = document.execCommand('copy');
      field.remove();
      if (!copied) throw new Error('El navegador no permitió copiar el código.');
    }
    toast('Código de canje copiado.', 'success');
  } catch (err) {
    toast('No se pudo copiar el código. Selecciónalo y cópialo manualmente.', 'error');
  }
}

async function refreshSupportMessages() {
  if (!state.token || state.currentView !== 'support') return;
  if (state.supportRefreshPromise) return state.supportRefreshPromise;
  state.supportRefreshPromise = (async () => {
    const container = $('#supportMessages');
    try {
      const renderCachedMessages = response => {
        if (response.ok && state.currentView === 'support') {
          renderSupportMessages(response.messages || []);
        }
      };
      const res = await api('getSupportMessages', {}, { onCache: renderCachedMessages });
      if (!res.ok) throw new Error(res.error || 'No se pudieron cargar los mensajes.');
      if (!state.token || state.currentView !== 'support') return;
      renderCachedMessages(res);
    } catch (err) {
      console.warn('Error al cargar soporte.', err);
      if (container && !container.querySelector('.chat-msg')) {
        container.textContent = 'No se pudieron cargar los mensajes. Inténtalo de nuevo.';
      }
    } finally {
      state.supportRefreshPromise = null;
    }
  })();
  return state.supportRefreshPromise;
}

function startSupportPolling() {
  stopSupportPolling();
  refreshSupportMessages();
  state.supportInterval = window.setInterval(() => {
    if (state.currentView === 'support' && !document.hidden) refreshSupportMessages();
  }, SUPPORT_POLL_INTERVAL_MS);
}

function stopSupportPolling() {
  if (state.supportInterval) {
    clearInterval(state.supportInterval);
    state.supportInterval = null;
  }
}

function closeSupportInfoMenu() {
  const menu = $('#supportInfoMenu');
  const button = $('#supportInfoMenuBtn');
  if (menu) menu.classList.add('hidden');
  if (button) button.setAttribute('aria-expanded', 'false');
}

function closeSupportInfoModal() {
  closeModal('supportInfoModal');
  $('#supportInfoMenuBtn').focus();
}

async function handleSupportSubmit(e) {
  e.preventDefault();
  const input = $('#supportInput');
  const error = $('#supportError');
  const button = $('#supportSendBtn');
  const message = input.value.trim();
  error.textContent = '';
  if (!message) {
    error.textContent = 'Escribe un mensaje.';
    return;
  }

  setBtnLoading(button, true);
  try {
    const res = await api('sendSupportMessage', { message });
    if (!res.ok) {
      error.textContent = res.error || 'No se pudo enviar el mensaje.';
      return;
    }
    input.value = '';
    toast(res.message || 'Mensaje enviado.', 'success');
    await refreshSupportMessages();
  } catch (err) {
    error.textContent = err.message || 'Error de conexión.';
  } finally {
    setBtnLoading(button, false);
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

/* ====== REGALOS ====== */
async function handleGiftSubmit(e) {
  e.preventDefault();
  const errEl = $('#giftError');
  errEl.textContent = '';
  if (!requireVerifiedEmailForAction_()) {
    errEl.textContent = 'Debes verificar tu correo antes de enviar o recibir créditos.';
    return;
  }
  const to = $('#giftTo').value.trim();
  const amount = Math.floor(Number($('#giftAmount').value));
  if (!to) { errEl.textContent = 'Indica el usuario destino.'; return; }
  if (!amount || amount < 10) { errEl.textContent = 'El mínimo para regalar es 10 créditos.'; return; }
  if (amount > Number(state.user.credits || 0)) { errEl.textContent = 'No tienes suficientes créditos.'; return; }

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

/* ====== EVENTOS / WIRING ====== */
function wireEvents() {
  // Auth
  $('#loginForm').addEventListener('submit', handleLogin);
  $('#registerForm').addEventListener('submit', handleRegister);
  $('#recoveryForm').addEventListener('submit', handlePasswordReset);
  $('#requestRecoveryCodeBtn').addEventListener('click', handleRequestPasswordReset);
  $('#profileEmailForm').addEventListener('submit', handleVerifyProfileEmail);
  $('#sendProfileEmailCodeBtn').addEventListener('click', handleSendProfileEmailCode);

  const robloxStoreToggle = $('#robloxStoreToggle');
  const robloxRedeemOptions = $('#robloxRedeemOptions');
  robloxStoreToggle.addEventListener('click', () => {
    const expanded = robloxStoreToggle.getAttribute('aria-expanded') === 'true';
    robloxStoreToggle.setAttribute('aria-expanded', String(!expanded));
    robloxRedeemOptions.classList.toggle('hidden', expanded);
  });
  const minecraftStoreToggle = $('#minecraftStoreToggle');
  const minecraftRedeemOptions = $('#minecraftRedeemOptions');
  minecraftStoreToggle.addEventListener('click', () => {
    const expanded = minecraftStoreToggle.getAttribute('aria-expanded') === 'true';
    minecraftStoreToggle.setAttribute('aria-expanded', String(!expanded));
    minecraftRedeemOptions.classList.toggle('hidden', expanded);
  });

  // Logout
  $('#logoutBtn').addEventListener('click', (e) => {
    e.preventDefault();
    handleLogout();
  });

  // Theme
  $$('.theme-toggle').forEach(button => button.addEventListener('click', toggleTheme));

  // Earn
  $('#watchAdBtn').addEventListener('click', startAdFlow);
  $('#claimHourlyBtn').addEventListener('click', handleClaimHourly);
  $$('[data-shortener-task]').forEach(button => {
    button.addEventListener('click', () => startShortenerTask(button.dataset.shortenerTask));
  });
  $('#bannerVerifyCancel').addEventListener('click', cancelBannerVerification);
  $('#bannerVerifyRetryBtn').addEventListener('click', handleBannerRewardRetry);
  $('#claimDailyBtn').addEventListener('click', () => handleClaimDailyMission('daily_checkin', 'claimDailyBtn', 'dailyCooldownMsg', STORAGE_KEYS.dailyClaimDate, syncDailyMissionUI, false));
  $('#claimStreakBtn').addEventListener('click', () => handleClaimDailyMission('daily_activity', 'claimStreakBtn', 'streakCooldownMsg', STORAGE_KEYS.streakClaimDate, syncActivityMissionUI, false));

  // Rankings tabs
  $$('.rank-tab').forEach(tab => {
    tab.addEventListener('click', () => {
      $$('.rank-tab').forEach(t => t.classList.remove('active'));
      tab.classList.add('active');
      const target = tab.getAttribute('data-rank-tab');
      $$('.rank-panel').forEach(p => p.classList.toggle('active', p.id === 'rank-' + target));
      if (target) refreshRankings();
    });
  });

  // Redeem modal
  $('#redeemModalClose').addEventListener('click', closeRedeemModal);
  $('#redeemCancelBtn').addEventListener('click', closeRedeemModal);
  $('#redeemModal').addEventListener('click', (e) => {
    if (e.target && e.target.id === 'redeemModalBackdrop') closeRedeemModal();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      closeRedeemModal();
      closeSupportInfoMenu();
      if (!$('#supportInfoModal').classList.contains('hidden')) closeSupportInfoModal();
      if (!$('#bannerVerifyOverlay').classList.contains('hidden')) cancelBannerVerification();
    }
  });

  $$('input[name="contactMethod"]').forEach(r => {
    r.addEventListener('change', updateContactMethodUI);
  });
  $('#redeemForm').addEventListener('submit', handleRedeemSubmit);

  // History / refresh buttons
  $('#refreshHistoryBtn').addEventListener('click', () => { refreshMyHistory(true); toast('Historial actualizado.', 'info'); });
  $('#refreshMyRedeemsBtn').addEventListener('click', () => { refreshMyRedeems(true); toast('Solicitudes actualizadas.', 'info'); });
  $('#refreshNewsBtn').addEventListener('click', () => loadNews(true));

  // Referral copy
  $('#copyRefLinkBtn').addEventListener('click', async () => {
    const link = $('#refLinkInput').value.trim();
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link);
      toast('Enlace de referido copiado.', 'success');
    } catch (e) {
      const ta = document.createElement('textarea');
      ta.value = link; document.body.appendChild(ta); ta.select();
      document.execCommand('copy'); ta.remove();
      toast('Enlace de referido copiado.', 'success');
    }
  });
  $$('#copyRefCodeBtn, #copyRefCodeBtn2').forEach(button => button.addEventListener('click', async () => {
    const code = ($('#profileRefCode').textContent || '').trim();
    if (!code || code === '-') return;
    try {
      await navigator.clipboard.writeText(code);
      toast('Código de referido copiado.', 'success');
    } catch (e) {
      const ta = document.createElement('textarea');
      ta.value = code; document.body.appendChild(ta); ta.select();
      document.execCommand('copy'); ta.remove();
      toast('Código de referido copiado.', 'success');
    }
  }));

  // Gift
  $('#giftForm').addEventListener('submit', handleGiftSubmit);

  // Support
  $('#supportForm').addEventListener('submit', handleSupportSubmit);
  $('#supportMessages').addEventListener('click', event => {
    const button = event.target.closest('[data-copy-redeem-code]');
    if (button) copyRedeemCode(button);
  });
  $('#supportInfoMenuBtn').addEventListener('click', () => {
    const menu = $('#supportInfoMenu');
    const isOpen = !menu.classList.contains('hidden');
    menu.classList.toggle('hidden', isOpen);
    $('#supportInfoMenuBtn').setAttribute('aria-expanded', String(!isOpen));
    if (!isOpen) $('#supportHowItWorksBtn').focus();
  });
  $('#supportHowItWorksBtn').addEventListener('click', () => {
    closeSupportInfoMenu();
    openModal('supportInfoModal');
    $('#supportInfoModalClose').focus();
  });
  $('#supportInfoModalClose').addEventListener('click', closeSupportInfoModal);
  $('#supportInfoModal').addEventListener('click', (e) => {
    if (e.target && e.target.id === 'supportInfoModalBackdrop') closeSupportInfoModal();
  });
  document.addEventListener('click', (e) => {
    if (!e.target.closest('.support-header-actions')) closeSupportInfoMenu();
  });

  $('#logoutBtn2').addEventListener('click', () => handleLogout());
  $('#refreshProfileBtn').addEventListener('click', () => refreshMe());
  $('#refreshRankingsBtn').addEventListener('click', () => refreshRankings(true));
  window.addEventListener('resize', () => requestAnimationFrame(fitRankingContent), { passive: true });

}

/* ====== ARRANQUE ====== */
function bootstrap() {
  initTheme();
  setupPwaInstallGate();
  initAuthUI();
  wireEvents();
  initNavigation();
  syncHourlyUI();
  startHourlyTicker();
  syncDailyMissionUI();
  syncStreakMissionUI();
  updateContactMethodUI();
  startAdBlockMonitor();

  // Try restore session
  restoreSession();
}

document.addEventListener('DOMContentLoaded', bootstrap);
