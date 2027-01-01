// ============================================================
// PRIZGAMES – PWA / TWA Application Logic (español)
// ============================================================
(function () {
  'use strict';

  const CONFIG = window.CONFIG || {};
  const APP_SCRIPT_URL = CONFIG.APP_SCRIPT_URL;
  const DEVICE_ID = localStorage.getItem(CONFIG.DEVICE_KEY_STORAGE_KEY);

  const state = {
    token: null,
    user: null,
    isInstalled: false,
    isOnline: navigator.onLine,
    deferredPrompt: null,
    currentPackage: null,
    adToken: '',
    adReady: false,
    adClaimAction: '',
    adProvider: '',
    rewardCooldowns: {},
    rewardFlags: {},
    onlineUsers: 0
  };

  // DOM helpers
  const $ = (id) => document.getElementById(id);

  function showPage(pageId) {
    // Si intenta acceder a admin desde la URL (hash #admin), forzar la navegación sin hash
    if (pageId === 'admin') {
      if (location.hash === '#admin') {
        history.replaceState(null, '', location.pathname + location.search);
      }
    }
    const page = $('page-' + pageId);
    // Guard: páginas que requieren login
    if (page && page.classList.contains('auth-only') && !state.token) {
      navigateTo('login');
      return;
    }
    document.querySelectorAll('.page').forEach((p) => p.classList.remove('active'));
    if (page) page.classList.add('active');

    document.querySelectorAll('#bottom-nav .nav-item, #side-menu a[data-page]').forEach((item) => {
      if (item.dataset.page === pageId) item.classList.add('active');
      else item.classList.remove('active');
    });

    closeMenu();

    if (pageId === 'rewards' || pageId === 'earn') loadShortenerTasks();
    if (pageId === 'shop') loadPackages();
    if (pageId === 'history') loadHistory();
    if (pageId === 'support') loadSupportMessages();
    if (pageId === 'ranks') loadRankings('credits');
    if (pageId === 'news') loadNews();
    if (pageId === 'profile') updateProfileUI();
    if (pageId === 'admin' && window._adminKey) {
      loadAdminUsers();
      loadAdminRedeems();
      loadAdminSupport();
    }
  }
  function navigateTo(pageId) {
    if (pageId !== 'admin') {
      history.pushState(null, '', '#' + pageId);
    } else {
      history.replaceState(null, '', location.pathname + location.search);
    }
    showPage(pageId);
  }

  function closeMenu() {
    const sm = $('side-menu');
    const mo = $('menu-overlay');
    if (sm) sm.classList.add('hidden');
    if (mo) mo.classList.add('hidden');
  }
  function openMenu() {
    const sm = $('side-menu');
    const mo = $('menu-overlay');
    if (sm) sm.classList.remove('hidden');
    if (mo) mo.classList.remove('hidden');
  }

  function setError(el, msg) {
    if (!el) return;
    el.textContent = msg || '';
    el.style.display = msg ? 'block' : 'none';
  }

  function showToast(msg, type) {
    type = type || 'info';
    const toast = document.createElement('div');
    toast.className = 'message-area ' + type;
    toast.textContent = msg;
    toast.style.position = 'fixed';
    toast.style.top = '70px';
    toast.style.left = '50%';
    toast.style.transform = 'translateX(-50%)';
    toast.style.zIndex = '9999';
    toast.style.maxWidth = '90vw';
    document.body.appendChild(toast);
    setTimeout(() => toast.remove(), 4000);
  }

  function sanitize(v) {
    if (typeof v !== 'string') return String(v);
    return v.replace(/[<>"'&]/g, '');
  }

  function isValidToken(token) {
    return token && typeof token === 'string' && token.includes('.');
  }

  // ---------- API ----------
  async function apiCall(action, body) {
    if (!navigator.onLine) throw new Error(CONFIG.SECURITY_MESSAGES.noInternet);
    body = body || {};
    const payload = { action: action, deviceId: DEVICE_ID, ...body };
    try {
      const res = await fetch(APP_SCRIPT_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain' },
        body: JSON.stringify(payload)
      });
      const text = await res.text();
      if (!res.ok) {
        throw new Error('Error del servidor: ' + res.status + (text ? ' - ' + text.substring(0, 200) : ''));
      }
      try { return JSON.parse(text);             } catch (e) {
        throw new Error('Respuesta inválida del servidor: ' + text.substring(0, 200));
      }
    } catch (e) {
      console.error('apiCall error:', action, e.message);
      throw e;
    }
  }

  // ---------- Auth ----------
  async function login(username, password) {
    setError($('login-error'), '');
    const btn = $('login-btn');
    if (btn) btn.disabled = true;
    try {
      const data = await apiCall('login', {
        username: sanitize(username),
        password: password,
        deviceId: DEVICE_ID
      });
      if (data.ok) {
        state.token = data.token;
        state.user = data.user;
        localStorage.setItem(CONFIG.TOKEN_STORAGE_KEY, data.token);
        localStorage.setItem(CONFIG.USER_STORAGE_KEY, JSON.stringify(data.user));
        updateUI();
        navigateTo('home');
      } else {
        setError($('login-error'), data.error || 'Error al iniciar sesión');
      }
    } catch (err) {
      setError($('login-error'), err.message || CONFIG.SECURITY_MESSAGES.genericError);
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  async function register(username, password, referral) {
    setError($('register-error'), '');
    const btn = $('register-btn');
    if (btn) btn.disabled = true;
    try {
      const data = await apiCall('register', {
        username: sanitize(username),
        password: password,
        referralCode: referral ? sanitize(referral) : '',
        deviceId: DEVICE_ID
      });
      if (data.ok) {
        navigateTo('login');
        showToast('Cuenta creada correctamente. Inicia sesión.', 'success');
      } else {
        setError($('register-error'), data.error || 'Error al crear cuenta');
      }
    } catch (err) {
      setError($('register-error'), err.message || CONFIG.SECURITY_MESSAGES.genericError);
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  async function logout() {
    state.token = null;
    state.user = null;
    localStorage.removeItem(CONFIG.TOKEN_STORAGE_KEY);
    localStorage.removeItem(CONFIG.USER_STORAGE_KEY);
    updateUI();
    navigateTo('login');
  }

  // ---------- UI updates ----------
  function updateUI() {
    const isLogged = !!state.token && !!state.user;

    document.querySelectorAll('.auth-only').forEach((el) => {
      el.style.display = isLogged ? '' : 'none';
    });
    document.querySelectorAll('.guest-only').forEach((el) => {
      el.style.display = isLogged ? 'none' : '';
    });

    const logoutItem = $('logout-item');
    if (logoutItem) logoutItem.style.display = isLogged ? '' : 'none';

    const adminItem = $('admin-menu-item');
    if (adminItem) {
      adminItem.classList.toggle('hidden', !(isLogged && state.user && state.user.supportRole === 'support_admin'));
    }

    if (isLogged && state.user) {
      const u = state.user;
      const name = sanitize(u.username || u.Username || 'Usuario');
      const welcome = $('home-welcome');
      if (welcome) welcome.textContent = '¡Hola, ' + name + '!';

      const stats = $('home-stats');
      if (stats) stats.style.display = '';
      const actions = $('home-actions');
      if (actions) actions.style.display = '';
      const news = $('home-news');
      if (news) news.style.display = '';

      const sc = $('stat-credits');
      if (sc) sc.textContent = u.credits != null ? u.credits : (u.Creditos || 0);
      const snt = $('stat-referidos');
      if (snt) snt.textContent = u.totalReferidos != null ? u.totalReferidos : (u.Total_Referidos || 0);
      const ss = $('stat-streak');
      if (ss) ss.textContent = u.streakDays != null ? u.streakDays : (u.Racha_Dias || 0);

      updateProfileUI();
      loadNews();
    } else {
      const welcome = $('home-welcome');
      if (welcome) welcome.textContent = 'Inicia sesión para comenzar a ganar créditos.';
      const stats = $('home-stats');
      if (stats) stats.style.display = 'none';
      const actions = $('home-actions');
      if (actions) actions.style.display = 'none';
      const news = $('home-news');
      if (news) news.style.display = 'none';
    }
  }

  function updateProfileUI() {
    if (!state.user) return;
    const u = state.user;
    const avatar = $('profile-avatar');
    if (avatar) avatar.src = u.avatar || 'icon/app_icon_192.png';
    const pu = $('profile-username');
    if (pu) pu.textContent = u.username || u.Username || 'Usuario';
    const pe = $('profile-email');
    if (pe) pe.textContent = u.email || u.Email || 'Sin correo';
    const ps = $('profile-status');
    if (ps) ps.textContent = 'Estado: ' + (u.accountStatus || u.Estado_Cuenta || 'Activa');
    const pc = $('profile-credits');
    if (pc) pc.textContent = u.credits != null ? u.credits : (u.Creditos || 0);
    const pr = $('profile-referrals');
    if (pr) pr.textContent = u.totalReferrals != null ? u.totalReferrals : (u.Total_Referidos || 0);
    const pst = $('profile-streak');
    if (pst) pst.textContent = u.streakDays != null ? u.streakDays : (u.Racha_Dias || 0);
    const rc = $('profile-referral-code');
    if (rc) rc.textContent = u.referralCode || u.Codigo_Referido_Propio || '—';
    const rcp = $('profile-referral-code-profile');
    if (rcp) rcp.textContent = u.referralCode || u.Codigo_Referido_Propio || '—';
    const refTotal = $('referrals-total');
    if (refTotal) refTotal.textContent = u.totalReferrals != null ? u.totalReferrals : (u.Total_Referidos || 0);
    const vs = $('verification-status');
    if (vs) vs.textContent = (u.emailVerified || u.Email_Verificado) ? 'Correo verificado' : 'No verificado';

    const isVerified = Boolean(u.emailVerified || u.Email_Verificado);
    const startBtn = $('verification-start-btn');
    const form = $('verification-form');
    if (startBtn) startBtn.classList.toggle('hidden', isVerified);
    if (isVerified && form) form.classList.add('hidden');
  }

  // ---------- Profile / me ----------
  async function loadProfile() {
    if (!state.token) return;
    try {
      const data = await apiCall('me', {
        token: state.token,
        sessionToken: state.token,
        deviceId: DEVICE_ID
      });
      if (data.ok && data.user) {
        state.user = data.user;
        localStorage.setItem(CONFIG.USER_STORAGE_KEY, JSON.stringify(data.user));
        updateUI();
      }
    } catch (e) {
      console.error('Error cargando perfil', e);
    }
  }

  // ---------- Rewards ----------
  async function claimReward(action, missionId) {
    if (!state.token || !isValidToken(state.token)) { navigateTo('login'); return; }
    const btn = document.querySelector('#btn-claim-' + (
      action === 'claimHourly' ? 'hourly' :
      action === 'claimDailyMission' ? (missionId === 'weekly_checkin' ? 'weekly' : missionId === 'daily_activity' ? 'streak' : 'daily') :
      ''
    ));
    if (btn) btn.disabled = true;
    try {
      const data = await apiCall(action, {
        token: state.token,
        sessionToken: state.token,
        missionId: missionId || undefined
      });
      if (data.ok) {
        showToast(data.message || 'Recompensa reclamada', 'success');
        await loadProfile();
        if (data.cooldownSeconds) {
          saveRewardCooldown('ad', data.cooldownSeconds * 1000);
        }
        if (action === 'claimHourly' && data.nextClaimMs) {
          saveRewardCooldown('hourly', data.nextClaimMs);
          saveRewardFlag('hourlyCompletedToday');
        }
        if (action === 'claimDailyMission') {
          if (missionId === 'weekly_checkin') saveRewardCooldown('weekly', 7 * 24 * 60 * 60 * 1000);
          else if (missionId === 'daily_activity') {
            saveRewardCooldown('streak', 24 * 60 * 60 * 1000);
            saveRewardFlag('streakCompletedToday');
          } else {
            saveRewardCooldown('daily', 24 * 60 * 60 * 1000);
            saveRewardFlag('dailyCompletedToday');
          }
        }
        updateRewardCountdowns();
        return data;
      } else {
        showToast(data.error || 'No se pudo reclamar', 'error');
        return data;
      }
    } catch (e) {
      showToast(e.message || CONFIG.SECURITY_MESSAGES.genericError, 'error');
      return null;
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  async function claimMission(missionId) {
    return claimReward('claimDailyMission', missionId);
  }

  function formatCountdown(ms) {
    ms = Math.max(0, Number(ms) || 0);
    const totalSeconds = Math.ceil(ms / 1000);
    const days = Math.floor(totalSeconds / 86400);
    const hours = Math.floor((totalSeconds % 86400) / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;
    if (days) return days + 'd ' + hours + 'h';
    if (hours) return hours + 'h ' + minutes + 'm';
    if (minutes) return minutes + 'm ' + seconds + 's';
    return seconds + 's';
  }

  function setRewardButtonState(id, disabled) {
    const el = $(id);
    if (el) el.disabled = disabled;
  }

  function setText(id, text) {
    const el = $(id);
    if (el) el.textContent = text;
  }

  function updateRewardCountdowns() {
    const now = Date.now();
    const cd = state.rewardCooldowns;
    const adRemaining = Math.max(0, Number(cd.ad || 0) - (Date.now() - (cd.adUpdatedAt || now)));
    const hourlyRemaining = Math.max(0, Number(cd.hourly || 0) - (Date.now() - (cd.hourlyUpdatedAt || now)));
    const dailyRemaining = Math.max(0, Number(cd.daily || 0) - (Date.now() - (cd.dailyUpdatedAt || now)));
    const weeklyRemaining = Math.max(0, Number(cd.weekly || 0) - (Date.now() - (cd.weeklyUpdatedAt || now)));
    const streakRemaining = Math.max(0, Number(cd.streak || 0) - (Date.now() - (cd.streakUpdatedAt || now)));
    setText('cooldown-ad', adRemaining ? 'Espera ' + formatCountdown(adRemaining) : 'Disponible ahora');
    setText('cooldown-ad-google', adRemaining ? 'Espera ' + formatCountdown(adRemaining) : 'Disponible ahora');
    setText('cooldown-ad-banner', adRemaining ? 'Espera ' + formatCountdown(adRemaining) : 'Disponible ahora');
    setText('cooldown-ad-slider', adRemaining ? 'Espera ' + formatCountdown(adRemaining) : 'Disponible ahora');
    setText('cooldown-hourly', hourlyRemaining ? 'Espera ' + formatCountdown(hourlyRemaining) : 'Disponible ahora');
    setText('cooldown-daily', dailyRemaining ? 'Disponible en ' + formatCountdown(dailyRemaining) : 'Disponible hoy');
    setText('cooldown-weekly', weeklyRemaining ? 'Disponible en ' + formatCountdown(weeklyRemaining) : 'Disponible esta semana');
    setText('cooldown-streak', streakRemaining ? 'Racha ya activada hoy' : 'Completa los requisitos diarios');
    setRewardButtonState('btn-claim-hourly', hourlyRemaining > 0);
    setRewardButtonState('btn-claim-daily', dailyRemaining > 0 || !state.rewardFlags.adCompletedToday || !state.rewardFlags.hourlyCompletedToday);
    setRewardButtonState('btn-claim-weekly', weeklyRemaining > 0);
    setRewardButtonState('btn-claim-streak', streakRemaining > 0 || !state.rewardFlags.adCompletedToday || !state.rewardFlags.hourlyCompletedToday || !state.rewardFlags.dailyCompletedToday);
    const adButtons = ['btn-play-vast', 'btn-play-google-vast', 'btn-load-banner'];
    adButtons.forEach((id) => setRewardButtonState(id, adRemaining > 0));
  }

  function saveRewardCooldown(key, remainingMs) {
    state.rewardCooldowns[key] = remainingMs;
    state.rewardCooldowns[key + 'UpdatedAt'] = Date.now();
    try {
      localStorage.setItem('prizgames_reward_cooldowns', JSON.stringify(state.rewardCooldowns));
    } catch (e) {}
  }

  function saveRewardFlag(key) {
    state.rewardFlags[key] = true;
    state.rewardFlags.date = new Date().toISOString().slice(0, 10);
    try {
      localStorage.setItem('prizgames_reward_flags', JSON.stringify(state.rewardFlags));
    } catch (e) {}
  }

  function restoreRewardCooldowns() {
    try {
      const saved = JSON.parse(localStorage.getItem('prizgames_reward_cooldowns') || '{}');
      const now = Date.now();
      Object.keys(saved).forEach((key) => {
        if (key.endsWith('UpdatedAt')) return;
        const updatedAt = Number(saved[key + 'UpdatedAt'] || 0);
        state.rewardCooldowns[key] = Math.max(0, Number(saved[key] || 0) - (now - updatedAt));
        state.rewardCooldowns[key + 'UpdatedAt'] = now;
      });
    } catch (e) {}
  }

  function restoreRewardFlags() {
    try {
      state.rewardFlags = JSON.parse(localStorage.getItem('prizgames_reward_flags') || '{}');
      const today = new Date().toISOString().slice(0, 10);
      if (state.rewardFlags.date !== today) state.rewardFlags = {};
    } catch (e) {
      state.rewardFlags = {};
    }
  }

  setInterval(() => {
    if (state.rewardCooldowns && Object.keys(state.rewardCooldowns).length) updateRewardCountdowns();
  }, 1000);

  function getCooldownRemaining(key) {
    const cd = state.rewardCooldowns;
    const updatedAt = Number(cd[key + 'UpdatedAt'] || 0);
    return Math.max(0, Number(cd[key] || 0) - (Date.now() - updatedAt));
  }

  setTimeout(loadSliderAd, 1500);
  setInterval(() => {
    const container = $('global-slider-ad');
    if (container) container.innerHTML = '';
    loadSliderAd();
  }, 60000);

  const VAST_TAGS = {
    google: 'https://funny-tooth.com/dJmqF.zId/GPN/vWZ/GxUs/SeUmM9YuJZcUxlXkjPITvcL4LMYTRQ/0RNSjFU/teN/z/gaxvNODNQ_2XO/SSZcsHaKWP1/p/dADW0vxz'
  };

  function loadScriptOnce(src) {
    return new Promise((resolve, reject) => {
      const existing = document.querySelector('script[data-src="' + src + '"]');
      if (existing) {
        if (window.google && window.google.ima) resolve();
        else existing.addEventListener('load', resolve, { once: true });
        existing.addEventListener('error', reject, { once: true });
        return;
      }
      const script = document.createElement('script');
      script.src = src;
      script.async = true;
      script.dataset.src = src;
      script.onload = resolve;
      script.onerror = reject;
      document.head.appendChild(script);
    });
  }

  async function playRewardAd(provider) {
    if (getCooldownRemaining('ad') > 0) {
      showToast('Espera a que termine el contador de video.', 'error');
      return;
    }
    try {
      await loadScriptOnce('https://imasdk.googleapis.com/js/sdkloader/ima3.js');
      const isGoogle = provider === 'google';
      const containerId = 'google-vast-ad-container';
      const videoId = 'google-vast-ad-video';
      const container = $(containerId);
      const video = $(videoId);
      const slot = $('google-vast-ad-slot');
      if (!container || !video || !slot) throw new Error('No se pudo preparar el anuncio.');
      container.classList.remove('hidden');
      const adDisplayContainer = new google.ima.AdDisplayContainer(slot, video);
      const adsLoader = new google.ima.AdsLoader(adDisplayContainer);
      const adsManagerLoaded = () => {
        const adsManager = adsManagerLoaded.adsManager;
        const viewMode = google.ima.ViewMode.NORMAL;
        const width = container.clientWidth || 640;
        const height = container.clientHeight || 360;
        adsManager.init(width, height, viewMode);
        adsManager.setVolume(0);
        adsManager.start();
        const videoTimer = setInterval(() => {
          const remaining = adsManager.getRemainingTime();
          if (!Number.isFinite(remaining)) return;
          setText('cooldown-ad-google', remaining > 0 ? 'Video: ' + formatCountdown(remaining * 1000) : 'Video completado');
          if (remaining <= 0) clearInterval(videoTimer);
        }, 250);
      };
      adsLoader.addEventListener(google.ima.AdsManagerLoadedEvent.Type.ADS_MANAGER_LOADED, (event) => {
        const adsManager = event.getAdsManager(video);
        adsManager.addEventListener(google.ima.AdErrorEvent.Type.AD_ERROR, () => {
          showToast('No se pudo cargar el video. Inténtalo de nuevo.', 'error');
        });
        adsManager.addEventListener(google.ima.AdEvent.Type.COMPLETE, () => {
          state.adReady = true;
          state.adProvider = provider;
          setText('cooldown-ad-google', 'Video completado');
          claimRewardAd();
        });
        adsManagerLoaded.adsManager = adsManager;
        adsManagerLoaded();
      }, false);
      adsLoader.addEventListener(google.ima.AdErrorEvent.Type.AD_ERROR, () => {
        showToast('No se pudo cargar el video. Inténtalo de nuevo.', 'error');
      }, false);
      const adsRequest = new google.ima.AdsRequest();
      adsRequest.adTagUrl = VAST_TAGS.google;
      adsRequest.linearAdSlotWidth = container.clientWidth || 640;
      adsRequest.linearAdSlotHeight = container.clientHeight || 360;
      adDisplayContainer.initialize();
      adsLoader.requestAds(adsRequest);
    } catch (e) {
      showToast(e.message || 'No se pudo iniciar el anuncio.', 'error');
    }
  }

  function loadExternalAdScript(containerId, settings, src) {
    const container = $(containerId);
    if (!container) return;
    container.innerHTML = '';
    const script = document.createElement('script');
    script.settings = settings || {};
    script.src = src;
    script.async = true;
    script.referrerPolicy = 'no-referrer-when-downgrade';
    container.appendChild(script);
  }

  function loadBannerAd() {
    if (getCooldownRemaining('ad') > 0) {
      showToast('Espera a que termine el contador de anuncio.', 'error');
      return;
    }
    loadExternalAdScript(
      'banner-ad-container',
      {},
      '//unfoldedtrade.com/bgXjVDs.doGtlY0uYDW/cn/ae/mW9gujZtUIlJkiP/Ttca2yOyT/c/yDOqDAkvtHNIzAYN5_NjzoIj5YMIwN'
    );
    state.adReady = true;
    state.adProvider = 'banner';
    setText('cooldown-ad-banner', 'Visualizando banner: 5s');
    let secondsLeft = 5;
    const timer = setInterval(() => {
      secondsLeft -= 1;
      setText('cooldown-ad-banner', secondsLeft > 0 ? 'Visualizando banner: ' + secondsLeft + 's' : 'Banner completado');
      if (secondsLeft <= 0) {
        clearInterval(timer);
        claimRewardAd();
      }
    }, 1000);
  }

  function loadSliderAd() {
    loadExternalAdScript(
      'global-slider-ad',
      {},
      '//unfoldedtrade.com/bgXIVHsqd.GDlg0JY/WAcy/Feomq9DuZZXU/lek/PxTEcS4XMQTiQn0HNxzXMLtJNaz/gjxINfDIQW3qNEwS'
    );
  }

  async function claimRewardAd() {
    if (!state.adReady) {
      showToast('Completa el anuncio antes de reclamar.', 'error');
      return;
    }
    state.adReady = false;
    const result = await claimReward('claimAd');
    if (result && result.ok) saveRewardFlag('adCompletedToday');
    const provider = state.adProvider;
    const claimIds = {
      google: 'btn-claim-google-vast',
      banner: 'btn-claim-banner'
    };
    const btn = $(claimIds[provider]);
    if (btn) btn.classList.add('hidden');
    setRewardButtonState('btn-play-google-vast', true);
    setRewardButtonState('btn-load-banner', true);
  }

  async function loadShortenerTasks() {
    if (!state.token) return;
    try {
      const data = await apiCall('getShortenerTaskStatus', {
        token: state.token,
        sessionToken: state.token
      });
      if (data.ok && data.tasks) {
        const list = $('shortener-list');
        if (!list) return;
        list.innerHTML = '';
        const tasks = data.tasks;
        for (const id in tasks) {
          const t = tasks[id];
          const div = document.createElement('div');
          div.className = 'shortener-item';
          div.innerHTML =
            '<h4>' + id.charAt(0).toUpperCase() + id.slice(1) + '</h4>' +
            '<p>+' + t.credits + ' créditos</p>' +
            '<span class="muted">Cooldown: ' + Math.round(t.cooldownSeconds / 60) + ' min</span>' +
            '<button class="btn-primary small" style="margin-top:10px;" onclick="claimShortener(\'' + t.code + '\')">Reclamar</button>';
          list.appendChild(div);
        }
      }
    } catch (e) {
      console.error('Error cargando shortener tasks', e);
    }
  }

  async function claimShortener(code) {
    if (!state.token) { navigateTo('login'); return; }
    try {
      const data = await apiCall('claimShortenerTask', {
        token: state.token,
        sessionToken: state.token,
        code: code
      });
      if (data.ok) {
        showToast(data.message || 'Recompensa reclamada', 'success');
        await loadProfile();
        loadShortenerTasks();
      } else {
        showToast(data.error || 'No se pudo reclamar', 'error');
      }
    } catch (e) {
      showToast(e.message || CONFIG.SECURITY_MESSAGES.genericError, 'error');
    }
  }

  // ---------- Shop / Redeems ----------
  async function loadPackages(game) {
    if (!state.token) return;
    try {
      const data = await apiCall('getPublicConfig', {});
      const pkgs = (data.config && data.config.packages) || [];
      const list = $('packages-list');
      if (!list) return;
      list.innerHTML = '';
      pkgs.forEach((pkg) => {
        if (game && pkg.game !== game) return;
        const card = document.createElement('div');
        card.className = 'package-card';
        card.innerHTML =
          '<div class="pkg-game"><img src="icon-canj/' + (pkg.game === 'Roblox' ? 'roblox-icon.png' : 'minecraft-icon.png') + '" alt="' + sanitize(pkg.game) + '" style="width:48px;height:48px;object-fit:contain;" /></div>' +
          '<h4>' + sanitize(pkg.label) + '</h4>' +
          '<p>' + pkg.credits + '</p>' +
          '<span class="muted">créditos</span>';
        card.onclick = function () { selectPackage(pkg); };
        list.appendChild(card);
      });
    } catch (e) {
      console.error('Error cargando paquetes', e);
    }
  }

  function selectPackage(pkg) {
    state.currentPackage = pkg;
    const form = $('redeem-form');
    if (form) form.classList.remove('hidden');
    const rp = $('redeem-package');
    if (rp) rp.value = pkg.label;
    const rc = $('redeem-credits');
    if (rc) rc.value = pkg.credits;
  }

  function cancelRedeem() {
    state.currentPackage = null;
    const form = $('redeem-form');
    if (form) form.classList.add('hidden');
  }

  async function confirmRedeem() {
    if (!state.currentPackage) return;
    const pkg = state.currentPackage;
    const contactType = $('redeem-contact-type').value;
    const contactValue = $('redeem-contact-value').value.trim();
    if (contactType === 'Correo' && !contactValue) {
      setError($('redeem-message'), 'Ingresa el correo de contacto.');
      return;
    }
    try {
      const data = await apiCall('createRedeem', {
        token: state.token,
        sessionToken: state.token,
        packageId: pkg.id,
        contactType: contactType,
        contactValue: contactValue
      });
      if (data.ok) {
        showToast(data.message || 'Solicitud creada', 'success');
        cancelRedeem();
        await loadProfile();
        loadMyRedeems();
      } else {
        setError($('redeem-message'), data.error || 'Error al crear canje');
      }
    } catch (e) {
      setError($('redeem-message'), e.message || CONFIG.SECURITY_MESSAGES.genericError);
    }
  }

  async function loadMyRedeems() {
    if (!state.token) return;
    try {
      const data = await apiCall('getMyRedeems', {
        token: state.token,
        sessionToken: state.token
      });
      const list = $('myredeems-list');
      if (!list || !data.ok) return;
      list.innerHTML = '';
      (data.redeems || []).forEach((r) => {
        const item = document.createElement('div');
        item.className = 'list-item';
        const statusClass = 'status-' + (r.estado || '').toLowerCase().replace(' ', '');
        item.innerHTML =
          '<div><strong>' + sanitize(r.paquete) + '</strong><br><span class="muted">' + r.fecha + '</span></div>' +
          '<div style="text-align:right;"><span class="status-pill ' + statusClass + '">' + sanitize(r.estado) + '</span><br><span class="muted">' + r.creditos + ' cr</span></div>';
        list.appendChild(item);
      });
    } catch (e) {
      console.error('Error cargando mis canjes', e);
    }
  }

  // ---------- History ----------
  async function loadHistory() {
    if (!state.token) return;
    try {
      const data = await apiCall('getMyHistory', {
        token: state.token,
        sessionToken: state.token
      });
      const list = $('history-list');
      if (!list || !data.ok) return;
      list.innerHTML = '';
      (data.history || []).forEach((h) => {
        const item = document.createElement('div');
        item.className = 'list-item';
        item.innerHTML =
          '<div><strong>' + sanitize(h.tipo) + '</strong><br><span class="muted">' + h.fecha + '</span></div>' +
          '<div style="text-align:right;"><span style="color:' + (Number(h.cantidad) >= 0 ? 'var(--primary)' : 'var(--red)') + '; font-weight:800;">' + h.cantidad + '</span><br><span class="muted">Saldo: ' + h.saldo + '</span></div>';
        list.appendChild(item);
      });
    } catch (e) {
      console.error('Error cargando historial', e);
    }
  }

  // ---------- Rankings ----------
  async function loadRankings(tab) {
    if (!state.token) return;
    try {
      const data = await apiCall('getRankings', {
        token: state.token,
        sessionToken: state.token
      });
      if (!data.ok) return;
      const list = $('rankings-list');
      if (!list) return;
      list.innerHTML = '';
      let items = [];
      if (tab === 'credits') items = data.topCredits || [];
      else if (tab === 'referrals') items = data.topReferrers || [];
      else if (tab === 'streaks') items = data.topStreaks || [];

      items.forEach((r, i) => {
        const item = document.createElement('div');
        item.className = 'rank-item rank-' + (i + 1);
        let value = '';
        if (tab === 'credits') value = r.credits + ' cr';
        else if (tab === 'referrals') value = r.totalReferrals + ' ref';
        else value = r.streakDays + ' días';
        item.innerHTML =
          '<div class="rank-pos">' + (i + 1) + '</div>' +
          '<img class="rank-avatar" src="icon/app_icon_192.png" alt="' + sanitize(r.username) + '" />' +
          '<div style="flex:1;"><strong>' + sanitize(r.username) + '</strong></div>' +
          '<div style="font-weight:800; color:var(--gold);">' + value + '</div>';
        list.appendChild(item);
      });
    } catch (e) {
      console.error('Error cargando rankings', e);
    }
  }

  // ---------- News ----------
  async function loadNews() {
    if (!state.token) return;
    try {
      const data = await apiCall('getNews', {});
      if (!data.ok) return;
      const container = $('news-list') || $('news-detail-list');
      if (!container) return;
      container.innerHTML = '';
      (data.news || []).forEach((n) => {
        const card = document.createElement('div');
        card.className = 'news-card';
        let html = '<h3>' + sanitize(n.title) + '</h3>';
        html += '<p class="muted">' + sanitize(n.publishedAt || '') + '</p>';
        html += '<p>' + sanitize(n.summary || '') + '</p>';
        if (n.details) html += '<p class="muted" style="margin-top:8px;">' + sanitize(n.details) + '</p>';
        if (n.poll) {
          html += '<div style="margin-top:12px;"><strong>' + sanitize(n.poll.question) + '</strong></div>';
          const total = n.poll.totalVotes || 0;
          (n.poll.options || []).forEach((opt) => {
            const pct = total > 0 ? Math.round((opt.votes / total) * 100) : 0;
            html += '<div class="poll-option" onclick="votePoll(\'' + n.id + '\', ' + opt.id + ')">' +
              '<span>' + sanitize(opt.label) + '</span>' +
              '<span style="color:var(--primary); font-weight:800;">' + opt.votes + ' votos</span>' +
              '</div>' +
              '<div class="poll-bar"><div class="poll-bar-fill" style="width:' + pct + '%"></div></div>';
          });
        }
        card.innerHTML = html;
        container.appendChild(card);
      });
    } catch (e) {
      console.error('Error cargando noticias', e);
    }
  }

  async function votePoll(pollId, optionIndex) {
    if (!state.token) return;
    try {
      const data = await apiCall('votePoll', {
        token: state.token,
        sessionToken: state.token,
        pollId: pollId,
        optionIndex: parseInt(optionIndex)
      });
      if (data.ok) {
        showToast(data.message || 'Voto registrado', 'success');
        loadNews();
      } else {
        showToast(data.error || 'No se pudo votar', 'error');
      }
    } catch (e) {
      showToast(e.message || CONFIG.SECURITY_MESSAGES.genericError, 'error');
    }
  }

  // ---------- Support ----------
  async function loadSupportMessages() {
    if (!state.token) return;
    try {
      const data = await apiCall('getSupportMessages', {
        token: state.token,
        sessionToken: state.token
      });
      const chat = $('support-messages');
      if (!chat || !data.ok) return;
      chat.innerHTML = '';
      (data.messages || []).forEach((m) => {
        const div = document.createElement('div');
        div.className = 'msg ' + (m.sender === 'user' ? 'user' : 'support');
        div.textContent = m.message;
        chat.appendChild(div);
      });
      chat.scrollTop = chat.scrollHeight;
    } catch (e) {
      console.error('Error cargando mensajes de soporte', e);
    }
  }

  async function sendSupportMessage() {
    if (!state.token) return;
    const input = $('support-input');
    const msg = input.value.trim();
    if (!msg) return;
    try {
      const data = await apiCall('sendSupportMessage', {
        token: state.token,
        sessionToken: state.token,
        message: msg
      });
      if (data.ok) {
        input.value = '';
        showToast(data.message || 'Mensaje enviado', 'success');
        loadSupportMessages();
      } else {
        setError($('support-message'), data.error || 'Error al enviar');
      }
    } catch (e) {
      setError($('support-message'), e.message || CONFIG.SECURITY_MESSAGES.genericError);
    }
  }

  // ---------- Email verification ----------
  async function startEmailVerification() {
    const form = $('verification-form');
    if (form) form.classList.remove('hidden');
  }

  async function sendVerificationCode() {
    const email = $('verify-email-input').value.trim();
    if (!email) {
      showToast('Ingresa el correo al que deseas recibir el código', 'error');
      return;
    }
    const btn = document.querySelector('#verification-form button[onclick="sendVerificationCode()"]');
    if (btn) btn.disabled = true;
    try {
      const data = await apiCall('sendEmailVerification', {
        token: state.token,
        sessionToken: state.token,
        email: email
      });
      if (data.ok) {
        showToast(data.message || 'Código enviado', 'success');
      } else {
        showToast(data.error || 'Error al enviar código', 'error');
      }
    } catch (e) {
      showToast(e.message || CONFIG.SECURITY_MESSAGES.genericError, 'error');
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  async function confirmEmailVerification() {
    const email = $('verify-email-input').value.trim();
    const code = $('verify-code-input').value.trim();
    if (!email || !code) return;
    try {
      const data = await apiCall('verifyEmail', {
        token: state.token,
        sessionToken: state.token,
        email: email,
        code: code
      });
      if (data.ok) {
        if (data.user) {
          state.user = data.user;
          localStorage.setItem(CONFIG.USER_STORAGE_KEY, JSON.stringify(data.user));
        }
        showToast(data.message || 'Correo verificado', 'success');
        updateUI();
        updateProfileUI();
      } else {
        showToast(data.error || 'Código inválido', 'error');
      }
    } catch (e) {
      showToast(e.message || CONFIG.SECURITY_MESSAGES.genericError, 'error');
    }
  }

  // ---------- Admin ----------
  async function openAdmin() {
    const key = $('admin-key').value.trim();
    if (!key) { setError($('admin-error'), 'Ingresa la clave de soporte.'); return; }
    try {
      const data = await apiCall('adminStats', {
        token: state.token,
        sessionToken: state.token,
        adminKey: key,
        supportKey: key
      });
      if (data.ok) {
        $('admin-view').classList.add('hidden');
        $('admin-panel').classList.remove('hidden');
        window._adminKey = key;
        renderAdminOverview(data.stats);
        loadAdminUsers();
        loadAdminRedeems();
        loadAdminSupport();
      } else {
        setError($('admin-error'), data.error || 'Clave incorrecta o sin permisos');
      }
    } catch (e) {
      setError($('admin-error'), e.message || CONFIG.SECURITY_MESSAGES.genericError);
    }
  }

  function renderAdminOverview(overview) {
    const stats = $('admin-stats');
    if (!stats || !overview) return;
    stats.innerHTML =
      '<div class="stat-box"><span class="stat-value">' + (overview.totalUsers || 0) + '</span><span class="stat-label">Usuarios</span></div>' +
      '<div class="stat-box"><span class="stat-value">' + (overview.pendingRedeems || 0) + '</span><span class="stat-label">Canjes pendientes</span></div>' +
      '<div class="stat-box"><span class="stat-value">' + (overview.deliveredRedeems || 0) + '</span><span class="stat-label">Canjes entregados</span></div>' +
      '<div class="stat-box"><span class="stat-value">' + (overview.totalCreditsCirculating || 0) + '</span><span class="stat-label">Créditos circulando</span></div>' +
      '<div class="stat-box"><span class="stat-value">' + (overview.communityPool || 0) + '</span><span class="stat-label">Pool Comunitario</span></div>';
  }

  async function loadAdminUsers() {
    if (!window._adminKey) return;
    const listEl = $('admin-users-list');
    if (!listEl) return;
    listEl.innerHTML = '<p class="muted">Cargando usuarios...</p>';
    try {
      const data = await apiCall('adminListUsers', {
        token: state.token,
        sessionToken: state.token,
        adminKey: window._adminKey,
        supportKey: window._adminKey
      });
      if (data.ok && data.users) {
        if (data.users.length === 0) {
          listEl.innerHTML = '<p class="muted">No hay usuarios registrados.</p>';
          return;
        }
        let html = '';
        data.users.forEach(u => {
          const uid = u.id || u.ID_Usuario || '';
          const uname = u.username || u.Username || 'Sin nombre';
          const credits = u.credits != null ? u.credits : (u.Creditos || 0);
          const role = u.supportRole || u.User_Role || 'usuario';
          const banned = u.banned || u.Cuenta_Bloqueada || false;
          html += '<div class="card" style="margin-bottom:10px; padding:12px;">' +
            '<strong>' + sanitize(uname) + '</strong> (' + sanitize(uid) + ')<br>' +
            '<span class="muted">Créditos: ' + credits + ' | Rol: ' + sanitize(role) + ' | Estado: ' + (banned ? 'Bloqueado' : 'Activo') + '</span>' +
            '<div class="btn-row" style="margin-top:8px;">' +
            '<button class="btn-secondary small" onclick="adminGiftCredits(\'' + uid + '\')">Dar Créditos</button>' +
            '<button class="btn-secondary small" onclick="adminToggleRole(\'' + uid + '\', \'' + role + '\')">' + (role === 'support_admin' ? 'Quitar Soporte' : 'Hacer Soporte') + '</button>' +
            '</div></div>';
        });
        listEl.innerHTML = html;
      } else {
        listEl.innerHTML = '<p class="error-text">' + (data.error || 'Error cargando usuarios') + '</p>';
      }
    } catch (e) {
      listEl.innerHTML = '<p class="error-text">' + e.message + '</p>';
    }
  }

  async function loadAdminRedeems() {
    if (!window._adminKey) return;
    const listEl = $('admin-redeems-list');
    if (!listEl) return;
    listEl.innerHTML = '<p class="muted">Cargando canjes...</p>';
    try {
      const data = await apiCall('adminListRedeems', {
        token: state.token,
        sessionToken: state.token,
        adminKey: window._adminKey,
        supportKey: window._adminKey
      });
      if (data.ok && data.redeems) {
        if (data.redeems.length === 0) {
          listEl.innerHTML = '<p class="muted">No hay solicitudes de canje.</p>';
          return;
        }
        let html = '';
        data.redeems.forEach(r => {
          const id = r.id || r.ID_Retiro || '';
          const uname = r.username || r.Username || '';
          const pkg = r.packageName || r.Paquete || '';
          const credits = r.credits || r.Creditos || 0;
          const status = r.status || r.Estado || '';
          const contact = r.contactValue || r.Contacto || '';
          html += '<div class="card" style="margin-bottom:10px; padding:12px;">' +
            '<strong>Canje #' + sanitize(id) + '</strong> - ' + sanitize(uname) + '<br>' +
            '<span class="muted">Paquete: ' + sanitize(pkg) + ' (' + credits + ' créditos) | Contacto: ' + sanitize(contact) + ' | Estado: <b>' + sanitize(status) + '</b></span>';
          if (status === 'Pendiente') {
            html += '<div class="btn-row" style="margin-top:8px;">' +
              '<button class="btn-primary small" onclick="adminApproveRedeem(\'' + id + '\')">Aprobar (Entregado)</button>' +
              '<button class="btn-secondary small" onclick="adminRejectRedeem(\'' + id + '\')">Rechazar</button>' +
              '</div>';
          }
          html += '</div>';
        });
        listEl.innerHTML = html;
      } else {
        listEl.innerHTML = '<p class="error-text">' + (data.error || 'Error cargando canjes') + '</p>';
      }
    } catch (e) {
      listEl.innerHTML = '<p class="error-text">' + e.message + '</p>';
    }
  }

  async function loadAdminSupport() {
    if (!window._adminKey) return;
    const listEl = $('admin-support-list');
    if (!listEl) return;
    listEl.innerHTML = '<p class="muted">Cargando chats de soporte...</p>';
    try {
      const data = await apiCall('adminListSupportThreads', {
        token: state.token,
        sessionToken: state.token,
        adminKey: window._adminKey,
        supportKey: window._adminKey
      });
      if (data.ok && data.threads) {
        if (data.threads.length === 0) {
          listEl.innerHTML = '<p class="muted">No hay hilos de soporte.</p>';
          return;
        }
        let html = '';
        data.threads.forEach(t => {
          const uid = t.userId || '';
          const uname = t.username || uid;
          html += '<div class="card" style="margin-bottom:10px; padding:12px; display:flex; justify-content:space-between; align-items:center;">' +
            '<div><strong>' + sanitize(uname) + '</strong><br><span class="muted">ID: ' + sanitize(uid) + '</span></div>' +
            '<button class="btn-primary small" onclick="adminOpenSupportChat(\'' + uid + '\', \'' + sanitize(uname) + '\')">Ver Chat</button>' +
            '</div>';
        });
        listEl.innerHTML = html;
      } else {
        listEl.innerHTML = '<p class="error-text">' + (data.error || 'Error cargando soporte') + '</p>';
      }
    } catch (e) {
      listEl.innerHTML = '<p class="error-text">' + e.message + '</p>';
    }
  }

  async function adminGiftCredits(userId) {
    const amountStr = prompt('¿Cuántos créditos deseas regalar/otorgar a este usuario?', '100');
    if (!amountStr) return;
    const amount = Number(amountStr);
    if (isNaN(amount) || amount <= 0) { showToast('Cantidad inválida', 'error'); return; }
    try {
      const data = await apiCall('adminGift', {
        token: state.token,
        sessionToken: state.token,
        adminKey: window._adminKey,
        supportKey: window._adminKey,
        userId: userId,
        amount: amount,
        reason: 'Regalo administrativo'
      });
      if (data.ok) {
        showToast('Créditos otorgados correctamente', 'success');
        loadAdminUsers();
      } else {
        showToast(data.error || 'No se pudo otorgar créditos', 'error');
      }
    } catch (e) {
      showToast(e.message, 'error');
    }
  }

  async function adminToggleRole(userId, currentRole) {
    const makeAdmin = currentRole !== 'support_admin';
    try {
      const data = await apiCall('adminSetSupportRole', {
        token: state.token,
        sessionToken: state.token,
        adminKey: window._adminKey,
        supportKey: window._adminKey,
        userId: userId,
        enabled: makeAdmin
      });
      if (data.ok) {
        showToast(data.message || 'Rol actualizado', 'success');
        loadAdminUsers();
      } else {
        showToast(data.error || 'No se pudo actualizar rol', 'error');
      }
    } catch (e) {
      showToast(e.message, 'error');
    }
  }

  async function adminApproveRedeem(redeemId) {
    if (!confirm('¿Aprobar y marcar como entregado este canje?')) return;
    try {
      const data = await apiCall('adminApproveRedeem', {
        token: state.token,
        sessionToken: state.token,
        adminKey: window._adminKey,
        supportKey: window._adminKey,
        redeemId: redeemId,
        deliveryMessage: 'Canje entregado correctamente por soporte.'
      });
      if (data.ok) {
        showToast('Canje aprobado y marcado como entregado', 'success');
        loadAdminRedeems();
      } else {
        showToast(data.error || 'No se pudo aprobar', 'error');
      }
    } catch (e) {
      showToast(e.message, 'error');
    }
  }

  async function adminRejectRedeem(redeemId) {
    const reason = prompt('Motivo del rechazo (los créditos serán devueltos al usuario):', 'Información de cuenta incorrecta');
    if (!reason) return;
    try {
      const data = await apiCall('adminRejectRedeem', {
        token: state.token,
        sessionToken: state.token,
        adminKey: window._adminKey,
        supportKey: window._adminKey,
        redeemId: redeemId,
        reason: reason
      });
      if (data.ok) {
        showToast('Canje rechazado y créditos devueltos', 'success');
        loadAdminRedeems();
      } else {
        showToast(data.error || 'No se pudo rechazar', 'error');
      }
    } catch (e) {
      showToast(e.message, 'error');
    }
  }

  async function adminOpenSupportChat(userId, username) {
    const msg = prompt('Enviar mensaje de soporte a ' + username + ':');
    if (!msg) return;
    try {
      const data = await apiCall('adminSendSupportMessage', {
        token: state.token,
        sessionToken: state.token,
        adminKey: window._adminKey,
        supportKey: window._adminKey,
        userId: userId,
        message: msg
      });
      if (data.ok) {
        showToast('Mensaje enviado correctamente', 'success');
      } else {
        showToast(data.error || 'No se pudo enviar', 'error');
      }
    } catch (e) {
      showToast(e.message, 'error');
    }
  }

  // ---------- Utility ----------
  function copyReferralCode() {
    const code = (state.user && (state.user.referralCode || state.user.Codigo_Referido_Propio)) || '';
    if (!code || code === '—') { showToast('No hay código de referido', 'error'); return; }
    navigator.clipboard.writeText(code).then(() => showToast('Código copiado', 'success'));
  }

  // ---------- PWA ----------
  const installOverlay = $('install-overlay');
  const installPwaBtn = $('install-pwa-btn');
  const installDetailsBtn = $('install-details-btn');
  const installDetails = $('install-details');
  const installStatus = $('install-status');
  const networkBlockOverlay = $('network-block-overlay');
  const networkBlockMessage = $('network-block-message');
  const networkBlockRetry = $('network-block-retry');

  async function testExternalEndpoint(url) {
    try {
      await fetch(url, {
        method: 'HEAD',
        mode: 'no-cors',
        cache: 'no-store'
      });
      return true;
    } catch (e) {
      return false;
    }
  }

  function detectAdBlockWithBait() {
    const bait = document.createElement('div');
    bait.className = 'ad-banner adsbox ad-unit ad-placement advertisement';
    bait.style.cssText = 'position:absolute;left:-10000px;top:-10000px;width:1px;height:1px;';
    document.body.appendChild(bait);
    const blocked = window.getComputedStyle(bait).display === 'none' ||
      window.getComputedStyle(bait).visibility === 'hidden' ||
      bait.offsetHeight === 0 ||
      bait.offsetWidth === 0;
    bait.remove();
    return blocked;
  }

  async function runNetworkProtectionCheck() {
    const adBlocked = detectAdBlockWithBait();
    const adEndpointReady = await testExternalEndpoint('https://funny-tooth.com/');
    const presenceEndpointReady = await testExternalEndpoint('https://panelmcaddon.falix.org/');
    const googleEndpointReady = await testExternalEndpoint('https://imasdk.googleapis.com/');

    let reason = '';
    if (adBlocked) reason = 'bloqueador de anuncios';
    else if (!adEndpointReady && !googleEndpointReady) reason = 'DNS, VPN o filtros de red';
    else if (!presenceEndpointReady) reason = 'DNS, VPN o filtros de red';

    if (reason) {
      if (networkBlockMessage) {
        networkBlockMessage.textContent =
          'PrizGames detectó un ' + reason + ' activo. Desactívalo para continuar.';
      }
      if (networkBlockOverlay) networkBlockOverlay.classList.remove('hidden');
      document.body.classList.add('network-blocked');
      return false;
    }
    if (networkBlockOverlay) networkBlockOverlay.classList.add('hidden');
    document.body.classList.remove('network-blocked');
    return true;
  }

  if (networkBlockRetry) {
    networkBlockRetry.addEventListener('click', async () => {
      networkBlockRetry.disabled = true;
      networkBlockRetry.textContent = 'Verificando...';
      await runNetworkProtectionCheck();
      networkBlockRetry.disabled = false;
      networkBlockRetry.textContent = 'Ya lo desactivé, verificar de nuevo';
    });
  }

  setTimeout(runNetworkProtectionCheck, 1000);

  function isRunningAsInstalledApp() {
    return window.matchMedia('(display-mode: standalone)').matches ||
      window.matchMedia('(display-mode: fullscreen)').matches ||
      window.matchMedia('(display-mode: minimal-ui)').matches ||
      window.navigator.standalone === true ||
      document.referrer.indexOf('android-app://') === 0;
  }

  function enterInstalledMode() {
    state.isInstalled = true;
    document.body.classList.remove('install-required');
    document.body.classList.add('standalone');
    if (installOverlay) installOverlay.classList.add('hidden');
    if ($('install-btn')) $('install-btn').classList.add('hidden');
  }

  function showInstallDetails(message) {
    if (installDetails) installDetails.classList.remove('hidden');
    if (installDetailsBtn) installDetailsBtn.setAttribute('aria-expanded', 'true');
    if (installStatus) installStatus.textContent = message || 'Sigue los pasos mostrados para instalar PrizGames.';
  }

  if (isRunningAsInstalledApp()) {
    enterInstalledMode();
  } else {
    document.body.classList.add('install-required');
  }

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    state.deferredPrompt = e;
    if (installPwaBtn) installPwaBtn.disabled = false;
    if (installStatus) installStatus.textContent = 'La instalación está lista para este navegador.';
  });

  function mountPresenceWidget() {
    const slot = $('brandPresence');
    if (!slot || slot.childElementCount > 0) return;
    const host = Array.from(document.body.children).find((el) =>
      el.shadowRoot && el.shadowRoot.querySelector('.live-presence')
    );
    if (host) slot.appendChild(host);
  }

  window.addEventListener('load', mountPresenceWidget);
  const presenceMountTimer = setInterval(mountPresenceWidget, 250);
  setTimeout(() => clearInterval(presenceMountTimer), 10000);

  window.addEventListener('appinstalled', () => {
    enterInstalledMode();
    showToast('PrizGames instalada correctamente', 'success');
  });

  async function installPwa() {
    if (isRunningAsInstalledApp()) {
      enterInstalledMode();
      return;
    }
    if (state.deferredPrompt) {
      try {
        state.deferredPrompt.prompt();
        const choice = await state.deferredPrompt.userChoice;
        state.deferredPrompt = null;
        if (choice.outcome === 'accepted') {
          if (installStatus) installStatus.textContent = 'Instalando... Abre PrizGames desde su icono al finalizar.';
        } else {
          showInstallDetails('Instalación cancelada. Puedes usar los pasos siguientes o volver a intentarlo.');
        }
      } catch (e) {
        showInstallDetails('No se pudo iniciar el instalador automático. Sigue los pasos manuales.');
      }
      return;
    }
    showInstallDetails('Tu navegador no mostró el instalador automático. Sigue estos pasos.');
  }

  if (installPwaBtn) installPwaBtn.addEventListener('click', installPwa);
  if (installDetailsBtn) {
    installDetailsBtn.addEventListener('click', () => {
      const isOpen = installDetails && !installDetails.classList.contains('hidden');
      if (isOpen) {
        installDetails.classList.add('hidden');
        installDetailsBtn.setAttribute('aria-expanded', 'false');
      } else {
        showInstallDetails();
      }
    });
  }

  if (navigator.getInstalledRelatedApps) {
    navigator.getInstalledRelatedApps().then((apps) => {
      if (apps && apps.length) enterInstalledMode();
    }).catch(() => {});
  }

  // ---------- Event binding ----------
  const menuBtn = $('menu-btn');
  if (menuBtn) menuBtn.addEventListener('click', () => {
    const sm = $('side-menu');
    if (sm && sm.classList.contains('hidden')) openMenu(); else closeMenu();
  });
  const menuOverlay = $('menu-overlay');
  if (menuOverlay) menuOverlay.addEventListener('click', closeMenu);

  document.querySelectorAll('#side-menu a[data-page]').forEach((link) => {
    link.addEventListener('click', (e) => {
      e.preventDefault();
      navigateTo(link.dataset.page);
    });
  });

  document.querySelectorAll('#bottom-nav a[data-page]').forEach((link) => {
    link.addEventListener('click', (e) => {
      e.preventDefault();
      navigateTo(link.dataset.page);
    });
  });

  document.querySelectorAll('.auth-switch a[data-page]').forEach((link) => {
    link.addEventListener('click', (e) => {
      e.preventDefault();
      navigateTo(link.dataset.page);
    });
  });

  const loginForm = $('login-form');
  if (loginForm) loginForm.addEventListener('submit', (e) => {
    e.preventDefault();
    login(loginForm.username.value.trim(), loginForm.password.value);
  });

  const registerForm = $('register-form');
  if (registerForm) registerForm.addEventListener('submit', (e) => {
    e.preventDefault();
    register(registerForm.username.value.trim(), registerForm.password.value, registerForm.referral.value.trim());
  });

  window.addEventListener('hashchange', () => {
    let hash = location.hash.replace('#', '');
    if (hash === 'admin') {
      // Bloquear acceso por hash a admin: limpiar el hash de la URL y volver a home/login
      history.replaceState(null, '', location.pathname + location.search);
      hash = state.token ? 'home' : 'login';
    }
    hash = hash || (state.token ? 'home' : 'login');
    showPage(hash);
  });

  window.addEventListener('online', () => { state.isOnline = true; });
  window.addEventListener('offline', () => { state.isOnline = false; showToast(CONFIG.SECURITY_MESSAGES.noInternet, 'error'); });

  // Tabs (rankings)
  document.querySelectorAll('[data-tab]').forEach((tab) => {
    tab.addEventListener('click', () => {
      document.querySelectorAll('[data-tab]').forEach((t) => t.classList.remove('active'));
      tab.classList.add('active');
      loadRankings(tab.dataset.tab);
    });
  });

  // Admin tabs
  document.querySelectorAll('[data-admin-tab]').forEach((tab) => {
    tab.addEventListener('click', () => {
      document.querySelectorAll('[data-admin-tab]').forEach((t) => t.classList.remove('active'));
      tab.classList.add('active');
      document.querySelectorAll('.admin-tab-content').forEach((c) => c.classList.add('hidden'));
      const target = $('admin-' + tab.dataset.adminTab);
      if (target) target.classList.remove('hidden');
    });
  });

  // ---------- Init ----------
  function init() {
    const savedToken = localStorage.getItem(CONFIG.TOKEN_STORAGE_KEY);
    const savedUser = localStorage.getItem(CONFIG.USER_STORAGE_KEY);
    if (savedToken && savedUser) {
      try {
        state.token = savedToken;
        state.user = JSON.parse(savedUser);
      } catch (e) {
        localStorage.removeItem(CONFIG.TOKEN_STORAGE_KEY);
        localStorage.removeItem(CONFIG.USER_STORAGE_KEY);
      }
    }
    restoreRewardCooldowns();
    restoreRewardFlags();

    setTimeout(() => {
      const app = $('app');
      if (app) app.classList.remove('hidden');
      updateUI();
      const hash = location.hash.replace('#', '') || (state.token ? 'home' : 'login');
      showPage(hash);
      if (state.token) loadProfile();
    }, 100);
  }

  // Expose globals
  window.claimReward = claimReward;
  window.claimMission = claimMission;
  window.playRewardAd = playRewardAd;
  window.loadBannerAd = loadBannerAd;
  window.claimRewardAd = claimRewardAd;
  window.claimShortener = claimShortener;
  window.navigateTo = navigateTo;
  window.logout = logout;
  window.confirmRedeem = confirmRedeem;
  window.cancelRedeem = cancelRedeem;
  window.loadPackages = loadPackages;
  window.sendSupportMessage = sendSupportMessage;
  window.copyReferralCode = copyReferralCode;
  window.startEmailVerification = startEmailVerification;
  window.sendVerificationCode = sendVerificationCode;
  window.confirmEmailVerification = confirmEmailVerification;
  window.openAdmin = openAdmin;
  window.votePoll = votePoll;
  window.adminGiftCredits = adminGiftCredits;
  window.adminToggleRole = adminToggleRole;
  window.adminApproveRedeem = adminApproveRedeem;
  window.adminRejectRedeem = adminRejectRedeem;
  window.adminOpenSupportChat = adminOpenSupportChat;
  window.loadAdminUsers = loadAdminUsers;
  window.loadAdminRedeems = loadAdminRedeems;
  window.loadAdminSupport = loadAdminSupport;
  window.adminDeleteInactive = adminDeleteInactive;
  window.adminSetSupportRole = adminSetSupportRole;
  window.adminSetCommunityPoolTarget = adminSetCommunityPoolTarget;
  window.adminGift = adminGift;
  window.adminPublishNews = adminPublishNews;
  window.adminListUsers = adminListUsers;

  // Service worker registration
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }

  // Admin action functions
  async function adminDeleteInactive() {
    if (!window._adminKey) { showToast('No hay clave de admin activa', 'error'); return; }
    if (!confirm('¿Eliminar todas las cuentas inactivas (>30 días sin actividad)?')) return;
    try {
      const data = await apiCall('adminDeleteInactive', {
        token: state.token,
        sessionToken: state.token,
        adminKey: window._adminKey,
        supportKey: window._adminKey
      });
      if (data.ok) {
        showToast(data.message || 'Proceso completado', 'success');
        loadAdminUsers();
        loadAdminRedeems();
      } else {
        showToast(data.error || 'Error', 'error');
      }
    } catch (e) {
      showToast(e.message || CONFIG.SECURITY_MESSAGES.genericError, 'error');
    }
  }

  async function adminSetSupportRole(userId, enabled) {
    if (!window._adminKey) { showToast('No hay clave de admin activa', 'error'); return; }
    try {
      const data = await apiCall('adminSetSupportRole', {
        token: state.token,
        sessionToken: state.token,
        adminKey: window._adminKey,
        supportKey: window._adminKey,
        userId: userId,
        enabled: enabled
      });
      if (data.ok) {
        showToast(data.message || 'Rol actualizado', 'success');
        loadAdminUsers();
      } else {
        showToast(data.error || 'Error', 'error');
      }
    } catch (e) {
      showToast(e.message || CONFIG.SECURITY_MESSAGES.genericError, 'error');
    }
  }

  async function adminSetCommunityPoolTarget(targetCredits) {
    if (!window._adminKey) { showToast('No hay clave de admin activa', 'error'); return; }
    if (!targetCredits || isNaN(Number(targetCredits))) { showToast('Ingresa un número válido', 'error'); return; }
    try {
      const data = await apiCall('adminSetCommunityPoolTarget', {
        token: state.token,
        sessionToken: state.token,
        adminKey: window._adminKey,
        supportKey: window._adminKey,
        targetCredits: Number(targetCredits)
      });
      if (data.ok) {
        showToast(data.message || 'Meta actualizada', 'success');
        loadAdminUsers();
      } else {
        showToast(data.error || 'Error', 'error');
      }
    } catch (e) {
      showToast(e.message || CONFIG.SECURITY_MESSAGES.genericError, 'error');
    }
  }

  async function adminGift(userId, amount) {
    if (!window._adminKey) { showToast('No hay clave de admin activa', 'error'); return; }
    if (!amount || isNaN(Number(amount)) || Number(amount) === 0) { showToast('Cantidad inválida', 'error'); return; }
    const amt = Math.trunc(Number(amount));
    if (amt < 1 || amt > 1000000) { showToast('Entre 1 y 1.000.000 créditos', 'error'); return; }
    const reason = prompt('Motivo del regalo/ajuste:', 'Regalo administrativo');
    if (!reason) return;
    try {
      const data = await apiCall('adminGift', {
        token: state.token,
        sessionToken: state.token,
        adminKey: window._adminKey,
        supportKey: window._adminKey,
        userId: userId,
        amount: amt,
        reason: reason
      });
      if (data.ok) {
        showToast('Saldo actualizado: +' + amt + ' créditos', 'success');
        loadAdminUsers();
      } else {
        showToast(data.error || 'Error', 'error');
      }
    } catch (e) {
      showToast(e.message || CONFIG.SECURITY_MESSAGES.genericError, 'error');
    }
  }

  async function adminPublishNews() {
    if (!window._adminKey) { showToast('No hay clave de admin activa', 'error'); return; }
    const title = prompt('Título de la noticia:', '');
    if (!title) return;
    const bodyText = prompt('Cuerpo/descripción de la noticia:', '');
    if (!bodyText) return;
    const optionsStr = prompt('Opciones de encuesta (separadas por coma, ej: Opción A,Opción B):', '');
    let options = [];
    if (optionsStr) options = optionsStr.split(',').map(o => o.trim()).filter(o => o !== '');
    try {
      const data = await apiCall('adminPublishNews', {
        token: state.token,
        sessionToken: state.token,
        adminKey: window._adminKey,
        supportKey: window._adminKey,
        title: title,
        body: bodyText,
        options: options
      });
      if (data.ok) {
        showToast('Noticia publicada', 'success');
        loadAdminUsers();
      } else {
        showToast(data.error || 'Error', 'error');
      }
    } catch (e) {
      showToast(e.message || CONFIG.SECURITY_MESSAGES.genericError, 'error');
    }
  }

  async function adminListUsers() {
    if (!window._adminKey) { showToast('No hay clave de admin activa', 'error'); return; }
    const listEl = $('admin-users-list');
    if (!listEl) return;
    listEl.innerHTML = '<p class="muted">Cargando...</p>';
    try {
      const data = await apiCall('adminListUsers', {
        token: state.token,
        sessionToken: state.token,
        adminKey: window._adminKey,
        supportKey: window._adminKey
      });
      if (data.ok && data.users) {
        if (data.users.length === 0) {
          listEl.innerHTML = '<p class="muted">No hay usuarios registrados.</p>';
          return;
        }
        let html = '';
        data.users.forEach(u => {
          const uid = u.id || u.ID_Usuario || '';
          const uname = u.username || u.Username || 'Sin nombre';
          const credits = u.credits != null ? u.credits : (u.Creditos || 0);
          const role = u.supportRole || u.User_Role || 'usuario';
          const banned = u.banned || u.Cuenta_Bloqueada || false;
          const suspicious = u.suspicious || false;
          html += '<div class="card" style="margin-bottom:10px; padding:12px;">' +
            '<strong>' + sanitize(uname) + '</strong> (' + sanitize(uid) + ')<br>' +
            '<span class="muted">Créditos: ' + credits + ' | Rol: ' + sanitize(role) + ' | Estado: ' + (banned ? 'Bloqueado' : 'Activo') + (suspicious ? ' | Sospechoso' : '') + '</span>' +
            '<div class="btn-row" style="margin-top:8px;">' +
            '<button class="btn-secondary small" onclick="adminSetSupportRole(\'' + uid + '\', ' + (role !== 'support_admin' ? 'true' : 'false') + ')">' + (role === 'support_admin' ? 'Quitar Soporte' : 'Hacer Soporte') + '</button>' +
            '<button class="btn-secondary small" onclick="adminSetCommunityPoolTarget(' + credits + ')">Ajustar Pool</button>' +
            '</div></div>';
        });
        listEl.innerHTML = html;
      } else {
        listEl.innerHTML = '<p class="error-text">' + (data.error || 'Error') + '</p>';
      }
    } catch (e) {
      listEl.innerHTML = '<p class="error-text">' + e.message + '</p>';
    }
  }

  init();
})();

