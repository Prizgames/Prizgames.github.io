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
    currentPackage: null
  };

  // DOM helpers
  const $ = (id) => document.getElementById(id);

  function showPage(pageId) {
    document.querySelectorAll('.page').forEach((p) => p.classList.remove('active'));
    const page = $('page-' + pageId);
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
    if (pageId === 'home' && state.token) loadNews();
    if (pageId === 'shop' && state.token) loadMyRedeems();
  }

  function navigateTo(pageId) {
    history.pushState(null, '', '#' + pageId);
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
    const payload = { action: action, ...body };
    const res = await fetch(APP_SCRIPT_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    if (!res.ok) throw new Error('Error del servidor: ' + res.status);
    return await res.json();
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
      const snt = $('stat-nontransferable');
      if (snt) snt.textContent = u.nonTransferableCredits != null ? u.nonTransferableCredits : (u.Creditos_No_Transferibles || 0);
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
    const pnt = $('profile-nontransferable');
    if (pnt) pnt.textContent = u.nonTransferableCredits != null ? u.nonTransferableCredits : (u.Creditos_No_Transferibles || 0);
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
  async function claimReward(action) {
    if (!state.token || !isValidToken(state.token)) { navigateTo('login'); return; }
    const btn = event.target;
    if (btn) btn.disabled = true;
    try {
      const data = await apiCall(action, {
        token: state.token,
        sessionToken: state.token
      });
      if (data.ok) {
        showToast(data.message || 'Recompensa reclamada', 'success');
        await loadProfile();
        if (data.cooldownSeconds) {
          const adCooldown = $('cooldown-ad');
          if (action === 'claimAd' && adCooldown) {
            adCooldown.style.display = '';
            const cd = $('cd-ad');
            if (cd) cd.textContent = data.cooldownSeconds;
          }
        }
      } else {
        showToast(data.error || 'No se pudo reclamar', 'error');
      }
    } catch (e) {
      showToast(e.message || CONFIG.SECURITY_MESSAGES.genericError, 'error');
    } finally {
      if (btn) btn.disabled = false;
    }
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
    if (!email) return;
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
      const data = await apiCall('supportGetOverview', {
        token: state.token,
        sessionToken: state.token,
        supportKey: key
      });
      if (data.ok) {
        $('admin-view').classList.add('hidden');
        $('admin-panel').classList.remove('hidden');
        // Guardar la clave en memoria (no en localStorage por seguridad)
        window._adminKey = key;
        renderAdminOverview(data.overview);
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
      '<div class="stat-box"><span class="stat-value">' + (overview.suspiciousCount || 0) + '</span><span class="stat-label">Sospechosos</span></div>' +
      '<div class="stat-box"><span class="stat-value">' + (overview.pendingRedeems || 0) + '</span><span class="stat-label">Canjes pendientes</span></div>';
  }

  // ---------- Utility ----------
  function copyReferralCode() {
    const code = (state.user && (state.user.referralCode || state.user.Codigo_Referido_Propio)) || '';
    if (!code || code === '—') { showToast('No hay código de referido', 'error'); return; }
    navigator.clipboard.writeText(code).then(() => showToast('Código copiado', 'success'));
  }

  // ---------- PWA ----------
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    state.deferredPrompt = e;
    if ($('install-btn')) $('install-btn').classList.remove('hidden');
  });

  const installBtn = $('install-btn');
  if (installBtn) {
    installBtn.addEventListener('click', async () => {
      if (!state.deferredPrompt) return;
      state.deferredPrompt.prompt();
      const choice = await state.deferredPrompt.userChoice;
      if (choice.outcome === 'accepted') {
        state.isInstalled = true;
        installBtn.classList.add('hidden');
        showToast('App instalada correctamente', 'success');
      }
      state.deferredPrompt = null;
    });
  }

  if (window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true) {
    state.isInstalled = true;
    if ($('install-btn')) $('install-btn').classList.add('hidden');
    document.body.classList.add('standalone');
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
    const hash = location.hash.replace('#', '') || (state.token ? 'home' : 'login');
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

    setTimeout(() => {
      const splash = $('splash-screen');
      if (splash) splash.classList.add('fade-out');
      const app = $('app');
      if (app) app.classList.remove('hidden');
      updateUI();
      const hash = location.hash.replace('#', '') || (state.token ? 'home' : 'login');
      showPage(hash);
      if (state.token) loadProfile();
    }, 1200);
  }

  // Expose globals
  window.claimReward = claimReward;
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

  // Service worker registration
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }

  init();
})();
