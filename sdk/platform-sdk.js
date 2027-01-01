/**
 * CVMS12 Student Hub — Shared Platform SDK (v1.0)
 * Drop this single script into any cvms12.github.io app to enable:
 *   - Shared SSO session (same-origin localStorage across all 5 apps + Dashboard)
 *   - Auto-synced submissions, XP & Rs 500/month reward wallet
 *   - Cross-app shared state (weak topics, saved books, assignments)
 *   - Instant cross-tab updates via BroadcastChannel
 */
(function (global) {
  'use strict';

  const SESSION_KEY = 'cvms12_hub_session';
  const API_OVERRIDE_KEY = 'cvms12_hub_api_url';
  const HUB_OVERRIDE_KEY = 'cvms12_hub_dashboard_url';
  const DEFAULT_API_BASE = 'https://cvms12-student-hub-api.collabs-vms.workers.dev';
  const DEFAULT_HUB_URL = 'https://cvms12.github.io/student-dashboard/';

  const channel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('cvms12_hub_events') : null;
  const listeners = new Set();

  if (channel) {
    channel.addEventListener('message', (ev) => {
      listeners.forEach((fn) => {
        try { fn(ev.data); } catch (e) { console.warn('[CVMS12Hub] listener error', e); }
      });
    });
  }

  function emit(type, payload = {}) {
    const msg = { type, payload, at: Date.now() };
    if (channel) {
      try { channel.postMessage(msg); } catch (_) {}
    }
    listeners.forEach((fn) => {
      try { fn(msg); } catch (_) {}
    });
  }

  function getApiBase() {
    const urlParam = new URLSearchParams(location.search).get('hubApi');
    if (urlParam && /^https?:\/\//.test(urlParam)) {
      localStorage.setItem(API_OVERRIDE_KEY, urlParam.replace(/\/+$/, ''));
    }
    return (
      global.CVMS12_API_BASE ||
      localStorage.getItem(API_OVERRIDE_KEY) ||
      DEFAULT_API_BASE
    ).replace(/\/+$/, '');
  }

  function setApiBase(url) {
    const clean = String(url || '').trim().replace(/\/+$/, '');
    if (clean) localStorage.setItem(API_OVERRIDE_KEY, clean);
    else localStorage.removeItem(API_OVERRIDE_KEY);
    return getApiBase();
  }

  function getHubUrl() {
    return (
      global.CVMS12_HUB_URL ||
      localStorage.getItem(HUB_OVERRIDE_KEY) ||
      DEFAULT_HUB_URL
    );
  }

  function getSession() {
    try {
      const raw = localStorage.getItem(SESSION_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!parsed || !parsed.token) return null;
      if (parsed.expiresAt && new Date(parsed.expiresAt).getTime() <= Date.now()) {
        localStorage.removeItem(SESSION_KEY);
        return null;
      }
      return parsed;
    } catch {
      return null;
    }
  }

  function saveSession(session) {
    if (!session || !session.token) {
      localStorage.removeItem(SESSION_KEY);
      return null;
    }
    const existing = getSession() || {};
    const merged = {
      token: session.token,
      expiresAt: session.expiresAt || existing.expiresAt,
      user: session.user || existing.user || null,
      wallet: session.wallet || existing.wallet || null
    };
    localStorage.setItem(SESSION_KEY, JSON.stringify(merged));
    emit('auth_changed', { user: merged.user });
    return merged;
  }

  function clearSession() {
    localStorage.removeItem(SESSION_KEY);
    emit('auth_changed', { user: null });
  }

  function isApiConfigured() {
    const base = getApiBase();
    return Boolean(base && !base.includes('YOUR_SUBDOMAIN'));
  }

  async function apiFetch(path, options = {}) {
    const base = getApiBase();
    const session = getSession();
    const headers = Object.assign({ 'Content-Type': 'application/json' }, options.headers || {});
    if (session && session.token && !options.skipAuth) {
      headers.Authorization = `Bearer ${session.token}`;
    }

    const res = await fetch(`${base}${path}`, {
      method: options.method || 'GET',
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined
    });

    if (options.rawResponse) {
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res;
    }

    const data = await res.json().catch(() => ({ ok: false, error: `HTTP ${res.status}` }));
    if (res.status === 401 && session && !options.skipAuth) {
      clearSession();
    }
    if (!res.ok && data.ok !== false) {
      data.ok = false;
      data.error = data.error || `Request failed (${res.status})`;
    }
    return data;
  }

  function getLaunchContext() {
    const sp = new URLSearchParams(location.search);
    return {
      assignmentId: sp.get('assignmentId') || null,
      topic: sp.get('topic') || '',
      grade: sp.get('grade') || '',
      mode: sp.get('mode') || '',
      fromHub: sp.get('fromHub') === '1'
    };
  }

  function showToast(message, tone = 'info') {
    if (typeof document === 'undefined') return;
    let el = document.getElementById('cvms12-hub-toast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'cvms12-hub-toast';
      el.style.cssText =
        'position:fixed;bottom:70px;right:16px;z-index:99999;max-width:340px;padding:10px 14px;border-radius:12px;' +
        'font:600 13px/1.4 system-ui,-apple-system,sans-serif;box-shadow:0 12px 30px rgba(15,23,42,.2);' +
        'transition:opacity .25s,transform .25s;opacity:0;transform:translateY(8px);pointer-events:none;';
      document.body.appendChild(el);
    }
    const palette = {
      success: 'background:#065f46;color:#ecfdf5;border:1px solid #10b981;',
      warn: 'background:#92400e;color:#fffbeb;border:1px solid #f59e0b;',
      error: 'background:#9f1239;color:#fff1f2;border:1px solid #f43f5e;',
      info: 'background:#0f172a;color:#f8fafc;border:1px solid #334155;'
    };
    el.style.cssText += palette[tone] || palette.info;
    el.textContent = message;
    requestAnimationFrame(() => {
      el.style.opacity = '1';
      el.style.transform = 'translateY(0)';
    });
    clearTimeout(el._hideTimer);
    el._hideTimer = setTimeout(() => {
      el.style.opacity = '0';
      el.style.transform = 'translateY(8px)';
    }, 4200);
  }

  function mountBadge(opts = {}) {
    if (typeof document === 'undefined' || document.getElementById('cvms12-hub-badge')) return;
    const render = () => {
      let wrap = document.getElementById('cvms12-hub-badge');
      if (!wrap) {
        wrap = document.createElement('div');
        wrap.id = 'cvms12-hub-badge';
        wrap.style.cssText =
          'position:fixed;bottom:14px;right:14px;z-index:99998;display:flex;align-items:center;gap:8px;' +
          'padding:7px 11px;border-radius:999px;background:rgba(15,23,42,.92);color:#f8fafc;' +
          'backdrop-filter:blur(10px);border:1px solid rgba(148,163,184,.28);' +
          'box-shadow:0 8px 24px rgba(15,23,42,.28);font:600 12px/1 system-ui,-apple-system,sans-serif;';
        document.body.appendChild(wrap);
      }

      const session = getSession();
      const hubUrl = getHubUrl();
      if (session && session.user) {
        const name = (session.user.fullName || 'Student').split(' ')[0];
        const pts = session.wallet
          ? `${Number(session.wallet.availableMpc ?? session.wallet.availablePoints ?? 0).toLocaleString()} MPC (₹${session.wallet.availableRupees ?? (Number(session.wallet.availablePoints || 0) / 100)})`
          : `${session.user.totalXp || 0} XP`;
        const ctx = getLaunchContext();
        const taskTag = ctx.assignmentId ? `<span style="background:#f59e0b;color:#0f172a;padding:3px 7px;border-radius:999px;font-size:10px;font-weight:800;">ASSIGNED</span>` : '';
        wrap.innerHTML =
          `<a href="${hubUrl}" style="color:#7dd3fc;text-decoration:none;display:flex;align-items:center;gap:5px;font-weight:700;">← Hub</a>` +
          `<span style="opacity:.35;">|</span>` +
          `<span style="max-width:120px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(name)}</span>` +
          `<span style="background:#059669;color:#ecfdf5;padding:3px 7px;border-radius:999px;font-size:11px;font-weight:700;">${escapeHtml(pts)}</span>` +
          taskTag;
      } else {
        wrap.innerHTML =
          `<a href="${hubUrl}" style="color:#38bdf8;text-decoration:none;font-weight:700;">⚡ Sign in to Student Hub to sync points</a>`;
      }
    };

    render();
    listeners.add(render);
    window.addEventListener('storage', (e) => {
      if (e.key === SESSION_KEY) render();
    });
    if (getSession() && isApiConfigured()) {
      hub.refreshProfile().then(render).catch(() => {});
    }
    return render;
  }

  function escapeHtml(s) {
    return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  const hub = {
    SESSION_KEY,
    getApiBase,
    setApiBase,
    getHubUrl,
    isApiConfigured,
    getSession,
    getUser: () => (getSession() ? getSession().user : null),
    isAuthenticated: () => Boolean(getSession()),
    isTeacher: () => {
      const u = hub.getUser();
      return Boolean(u && (u.role === 'teacher' || u.role === 'admin'));
    },
    getLaunchContext,
    showToast,
    mountBadge,
    async requireLogin(opts = {}) {
      if (typeof document === 'undefined') return null;
      const hubUrl = getHubUrl();
      const currentUrl = location.href;
      const loginUrl = `${hubUrl}${hubUrl.includes('?') ? '&' : '?'}returnTo=${encodeURIComponent(currentUrl)}`;

      const ensureLoaderStyles = () => {
        if (document.getElementById('mathipie-gate-style')) return;
        const st = document.createElement('style');
        st.id = 'mathipie-gate-style';
        st.textContent =
          '@keyframes mpSpin{to{transform:rotate(360deg)}}' +
          '@keyframes mpPulse{0%,100%{transform:scale(1);opacity:.92}50%{transform:scale(1.07);opacity:1}}' +
          '@keyframes mpFloat{0%,100%{transform:translateY(0)}50%{transform:translateY(-10px)}}' +
          '@keyframes mpBar{0%{transform:translateX(-100%)}100%{transform:translateX(220%)}}';
        document.head.appendChild(st);
      };

      const showMathipieLoader = () => {
        ensureLoaderStyles();
        let ov = document.getElementById('cvms12-login-gate');
        if (!ov) {
          ov = document.createElement('div');
          ov.id = 'cvms12-login-gate';
          document.body.appendChild(ov);
        }
        ov.style.cssText =
          'position:fixed;inset:0;z-index:2147483647;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:24px;' +
          'background:radial-gradient(circle at 50% 35%,#1e1b4b 0%,#0f172a 55%,#020617 100%);color:#f8fafc;' +
          'font-family:system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;transition:opacity .25s ease;';
        document.documentElement.style.overflow = 'hidden';
        ov.innerHTML =
          '<div style="position:relative;width:96px;height:96px;display:flex;align-items:center;justify-content:center;margin-bottom:20px;">' +
            '<div style="position:absolute;inset:0;border-radius:999px;border:2.5px solid rgba(99,102,241,.22);border-top-color:#38bdf8;border-right-color:#a855f7;animation:mpSpin 1.1s linear infinite;"></div>' +
            '<div style="position:absolute;inset:10px;border-radius:999px;border:2px dashed rgba(56,189,248,.28);animation:mpSpin 3.4s linear infinite reverse;"></div>' +
            '<div style="width:58px;height:58px;border-radius:999px;background:linear-gradient(135deg,#0284c7,#6366f1,#a855f7);display:flex;align-items:center;justify-content:center;font-weight:900;font-size:28px;color:#fff;box-shadow:0 0 36px rgba(99,102,241,.55);animation:mpPulse 1.8s ease-in-out infinite;">π</div>' +
          '</div>' +
          '<div style="font-size:18px;font-weight:800;letter-spacing:-0.02em;background:linear-gradient(90deg,#e0f2fe,#c7d2fe,#f5d0fe);-webkit-background-clip:text;color:transparent;">Student\'s Mathipie</div>' +
          '<div style="width:140px;height:3px;border-radius:999px;background:rgba(148,163,184,.18);overflow:hidden;margin-top:14px;">' +
            '<div style="width:45%;height:100%;border-radius:999px;background:linear-gradient(90deg,#38bdf8,#818cf8,#c084fc);animation:mpBar 1.15s ease-in-out infinite;"></div>' +
          '</div>' +
          '<div style="display:flex;gap:18px;margin-top:22px;font-size:15px;font-weight:700;color:rgba(148,163,184,.45);">' +
            '<span style="animation:mpFloat 2.2s ease-in-out infinite;">∑</span>' +
            '<span style="animation:mpFloat 2.6s ease-in-out .3s infinite;">∫</span>' +
            '<span style="animation:mpFloat 2.4s ease-in-out .6s infinite;">√</span>' +
            '<span style="animation:mpFloat 2.8s ease-in-out .9s infinite;">∞</span>' +
          '</div>';
      };

      const ensureOverlay = (title, message, showButton = false) => {
        let ov = document.getElementById('cvms12-login-gate');
        if (!ov) {
          ov = document.createElement('div');
          ov.id = 'cvms12-login-gate';
          document.body.appendChild(ov);
        }
        ov.style.cssText =
          'position:fixed;inset:0;z-index:2147483647;display:flex;align-items:center;justify-content:center;padding:24px;' +
          'background:radial-gradient(circle at 50% 35%,#1e1b4b 0%,#0f172a 55%,#020617 100%);color:#f8fafc;' +
          'font-family:system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;';
        document.documentElement.style.overflow = 'hidden';
        ov.innerHTML =
          `<div style="max-width:420px;width:100%;padding:32px;border-radius:24px;background:rgba(15,23,42,.86);border:1px solid rgba(148,163,184,.28);box-shadow:0 24px 60px rgba(0,0,0,.45);text-align:center;">` +
          `<div style="width:52px;height:52px;margin:0 auto 16px;border-radius:999px;background:linear-gradient(135deg,#0284c7,#6366f1,#a855f7);display:flex;align-items:center;justify-content:center;font-weight:900;font-size:24px;color:#fff;">π</div>` +
          `<h2 style="margin:0 0 8px;font-size:21px;font-weight:800;">${escapeHtml(title)}</h2>` +
          `<p style="margin:0 0 22px;font-size:13px;line-height:1.5;color:#cbd5e1;">${escapeHtml(message)}</p>` +
          (showButton
            ? `<a href="${escapeHtml(loginUrl)}" style="display:inline-block;padding:12px 24px;border-radius:12px;background:#0284c7;color:#fff;text-decoration:none;font-weight:700;font-size:14px;">Sign In at Student's Mathipie →</a>`
            : '') +
          `</div>`;
      };

      const removeOverlay = () => {
        const ov = document.getElementById('cvms12-login-gate');
        if (ov) {
          ov.style.opacity = '0';
          setTimeout(() => ov.remove(), 220);
        }
        document.documentElement.style.overflow = '';
      };

      const lockAndRedirect = (msg) => {
        ensureOverlay("Student's Mathipie Sign-In", msg || "Please sign in with your Student's Mathipie account to open this app. Redirecting you now…", true);
        setTimeout(() => {
          if (location.href !== loginUrl) location.replace(loginUrl);
        }, 700);
      };

      // Show Mathipie's smooth branded web animation while verifying session (no popup box)
      showMathipieLoader();

      const session = getSession();
      if (!session || !session.token) {
        lockAndRedirect();
        return null;
      }

      // Live server verification prevents forged/tampered localStorage values
      try {
        const check = await hub.refreshProfile();
        if (!check || !check.ok || !check.user) {
          clearSession();
          lockAndRedirect('Your session expired or is invalid. Please sign in again.');
          return null;
        }
      } catch {
        // Only unlock if we could not reach API? Fail closed for login enforcement.
        ensureOverlay('Connection Needed', 'Could not verify your login session right now. Please check your connection or sign in again.', true);
        return null;
      }

      removeOverlay();

      // Re-lock immediately if user signs out in another tab
      const onAuthLoss = (ev) => {
        if (ev && ev.type === 'auth_changed' && (!ev.payload || !ev.payload.user)) {
          lockAndRedirect('You signed out in another tab. Redirecting to login…');
        }
      };
      listeners.add(onAuthLoss);
      window.addEventListener('storage', (e) => {
        if (e.key === SESSION_KEY && !e.newValue) {
          lockAndRedirect('You signed out in another tab. Redirecting to login…');
        }
      });

      return hub.getUser();
    },
    onEvent(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },

    // Auth
    async register(payload) {
      return apiFetch('/api/auth/register', { method: 'POST', body: payload, skipAuth: true });
    },
    async verifyMasterOtp(email, masterOtp) {
      return apiFetch('/api/auth/verify-master-otp', { method: 'POST', body: { email, masterOtp }, skipAuth: true });
    },
    async resendMasterOtp(email) {
      return apiFetch('/api/auth/resend-master-otp', { method: 'POST', body: { email }, skipAuth: true });
    },
    async login(payload) {
      const res = await apiFetch('/api/auth/login', { method: 'POST', body: payload, skipAuth: true });
      if (res.ok && res.token) saveSession(res);
      return res;
    },
    async requestOtp(email, purpose = 'login') {
      return apiFetch('/api/auth/request-otp', { method: 'POST', body: { email, purpose }, skipAuth: true });
    },
    async verifyOtp(email, otp, purpose = 'login') {
      const res = await apiFetch('/api/auth/verify-otp', { method: 'POST', body: { email, otp, purpose }, skipAuth: true });
      if (res.ok && res.token) saveSession(res);
      return res;
    },
    async resetPassword(email, otp, newPassword) {
      return apiFetch('/api/auth/reset-password', { method: 'POST', body: { email, otp, newPassword }, skipAuth: true });
    },
    async logout() {
      if (getSession() && isApiConfigured()) {
        await apiFetch('/api/auth/logout', { method: 'POST' }).catch(() => {});
      }
      clearSession();
    },
    async refreshProfile() {
      if (!getSession() || !isApiConfigured()) return null;
      const res = await apiFetch('/api/auth/me');
      if (res.ok && res.user) {
        saveSession({ token: getSession().token, expiresAt: getSession().expiresAt, user: res.user, wallet: res.wallet });
      }
      return res;
    },
    async updateProfile(patch) {
      const res = await apiFetch('/api/auth/me', { method: 'PATCH', body: patch });
      if (res.ok && res.user && getSession()) {
        saveSession({ ...getSession(), user: res.user });
      }
      return res;
    },

    // Dashboard & Sync
    getDashboard: () => apiFetch('/api/dashboard'),
    getAssignments: (appId) => apiFetch(`/api/assignments${appId ? `?appId=${encodeURIComponent(appId)}` : ''}`),
    async submitResult(payload) {
      if (!getSession()) {
        showToast('Sign in to Student Hub to save your score & earn rewards.', 'warn');
        return { ok: false, unauthenticated: true };
      }
      if (!isApiConfigured()) {
        return { ok: false, error: 'Hub API URL not configured yet.' };
      }
      const ctx = getLaunchContext();
      const body = Object.assign({ assignmentId: ctx.assignmentId }, payload);
      const res = await apiFetch('/api/submissions', { method: 'POST', body });
      if (res.ok) {
        if (res.wallet) {
          saveSession({ ...getSession(), wallet: res.wallet });
        }
        emit('submission_created', { appId: payload.appId, percentage: res.percentage, reward: res.reward });
        const msg = res.duplicate
          ? 'Already synced to Student Hub.'
          : res.reward && res.reward.awardedPoints > 0
          ? `Synced! +${res.reward.awardedPoints.toLocaleString()} MPC (₹${res.reward.awardedRupees ?? (res.reward.awardedPoints / 100)}) • +${res.reward.awardedXp} XP`
          : res.reward && res.reward.awardedXp > 0
          ? `Synced! +${res.reward.awardedXp} XP`
          : 'Synced to Student Hub!';
        showToast(msg, 'success');
      } else {
        showToast(`Sync skipped: ${res.error || 'Try again'}`, 'warn');
      }
      return res;
    },

    // Rewards
    getRewards: (month) => apiFetch(`/api/rewards${month ? `?month=${encodeURIComponent(month)}` : ''}`),
    async redeemPoints(points, category, notes = '') {
      const res = await apiFetch('/api/rewards/redeem', { method: 'POST', body: { points, category, notes } });
      if (res.ok && res.wallet) {
        saveSession({ ...getSession(), wallet: res.wallet });
        emit('rewards_changed', { wallet: res.wallet });
      }
      return res;
    },
    redeemXpGift: () => apiFetch('/api/rewards/redeem-gift', { method: 'POST' }),
    convertXpToMpc: () => apiFetch('/api/rewards/convert-xp', { method: 'POST' }),

    // Cross-App Shared State
    getSharedState: (namespace, key) =>
      apiFetch(`/api/state/${encodeURIComponent(namespace)}${key ? `/${encodeURIComponent(key)}` : ''}`),
    async setSharedState(namespace, key, value, appId = '') {
      if (!getSession() || !isApiConfigured()) return { ok: false };
      const res = await apiFetch(`/api/state/${encodeURIComponent(namespace)}/${encodeURIComponent(key)}`, {
        method: 'PUT',
        body: { value, appId }
      });
      if (res.ok) emit('state_updated', { namespace, key, appId });
      return res;
    },

    // Per-student 1-on-1 EduBoard Whiteboard persistence (silent — does not trigger full dashboard re-render)
    getWhiteboardState: () => apiFetch('/api/state/eduboard/board'),
    saveWhiteboardState: (value) =>
      apiFetch('/api/state/eduboard/board', { method: 'PUT', body: { value, appId: 'eduboard' } }),
    teacherGetWhiteboard: (studentId) =>
      apiFetch(`/api/teacher/whiteboard/${encodeURIComponent(studentId)}`),
    teacherSaveWhiteboard: (studentId, value) =>
      apiFetch(`/api/teacher/whiteboard/${encodeURIComponent(studentId)}`, { method: 'PUT', body: { value } }),

    // Per-student 1-on-1 Mathipie Meet session status (silent — does not interrupt active call)
    getMeetState: () => apiFetch('/api/state/meet/session'),
    saveMeetState: (value) =>
      apiFetch('/api/state/meet/session', { method: 'PUT', body: { value, appId: 'meet' } }),
    teacherGetMeet: (studentId) =>
      apiFetch(`/api/teacher/meet/${encodeURIComponent(studentId)}`),
    teacherSaveMeet: (studentId, value) =>
      apiFetch(`/api/teacher/meet/${encodeURIComponent(studentId)}`, { method: 'PUT', body: { value } }),
    getLiveClassroomSignal: (studentId) =>
      apiFetch(`/api/live-classroom/signal${studentId ? `?studentId=${encodeURIComponent(studentId)}` : ''}`),
    saveLiveClassroomSignal: (studentId, signal) =>
      apiFetch('/api/live-classroom/signal', { method: 'PUT', body: { studentId, signal } }),
    meetHeartbeat: (deltaSec = 30) =>
      apiFetch('/api/meet/heartbeat', { method: 'POST', body: { deltaSec } }),
    teacherMeetHeartbeat: (studentId, deltaSec = 30) =>
      apiFetch(`/api/teacher/meet/${encodeURIComponent(studentId)}/heartbeat`, { method: 'POST', body: { deltaSec } }),

    // Per-student 1-on-1 CoBrowser session control (teacher initiates/closes; student auto-syncs)
    getCoBrowserState: () => apiFetch('/api/state/cobrowser/session'),
    saveCoBrowserStudentEvents: (value) =>
      apiFetch('/api/state/cobrowser/student_events', { method: 'PUT', body: { value, appId: 'cobrowser' } }),
    teacherGetCoBrowser: (studentId) =>
      apiFetch(`/api/teacher/cobrowser/${encodeURIComponent(studentId)}`),
    teacherSaveCoBrowser: (studentId, value) =>
      apiFetch(`/api/teacher/cobrowser/${encodeURIComponent(studentId)}`, { method: 'PUT', body: { value } }),
    getInfBoardState: () => apiFetch('/api/state/infboard/session'),
    saveInfBoardStudentEvents: (value) =>
      apiFetch('/api/state/infboard/student_events', { method: 'PUT', body: { value, appId: 'infinite-board' } }),
    teacherGetInfBoard: (studentId) =>
      apiFetch(`/api/teacher/infboard/${encodeURIComponent(studentId)}`),
    teacherSaveInfBoard: (studentId, value) =>
      apiFetch(`/api/teacher/infboard/${encodeURIComponent(studentId)}`, { method: 'PUT', body: { value } }),

    // Per-student Time-Table & Loop Requests (login-protected)
    getTimetable: () => apiFetch('/api/timetable'),
    submitLoopRequest: (payload) =>
      apiFetch('/api/timetable/loop-requests', { method: 'POST', body: payload }),
    teacherGetTimetable: (studentId) =>
      apiFetch(`/api/teacher/timetable/${encodeURIComponent(studentId)}`),
    teacherSaveTimetable: (studentId, value) =>
      apiFetch(`/api/teacher/timetable/${encodeURIComponent(studentId)}`, { method: 'PUT', body: { value } }),
    teacherListLoopRequests: () => apiFetch('/api/teacher/loop-requests'),
    teacherReviewLoopRequest: (studentId, requestId, status) =>
      apiFetch(`/api/teacher/loop-requests/${encodeURIComponent(studentId)}/${encodeURIComponent(requestId)}`, {
        method: 'PATCH',
        body: { status }
      }),

    // ClassDrop Native Integration (Auto Drive Folder, Files, Download, Upload)
    ensureClassDropSession: () => apiFetch('/api/classdrop/session', { method: 'POST' }),
    listClassDropFiles: (payload = {}) => apiFetch('/api/classdrop/files', { method: 'POST', body: payload }),
    downloadClassDropPdf: (payload) => apiFetch('/api/classdrop/download', { method: 'POST', body: payload }),
    uploadClassDropAssignment: (payload) => apiFetch('/api/classdrop/upload', { method: 'POST', body: payload }),

    // Teacher / Admin
    teacherOverview: () => apiFetch('/api/teacher/overview'),
    createAssignment: (payload) => apiFetch('/api/teacher/assignments', { method: 'POST', body: payload }),
    deleteAssignment: (id) => apiFetch(`/api/teacher/assignments/${encodeURIComponent(id)}`, { method: 'DELETE' }),
    reviewRedemption: (id, status) => apiFetch(`/api/teacher/redemptions/${encodeURIComponent(id)}`, { method: 'PATCH', body: { status } }),
    setStudentBackupMeet: (studentId, url) => apiFetch(`/api/teacher/students/${encodeURIComponent(studentId)}/backup-meet`, { method: 'PUT', body: { url } }),
    generateGammitCoupons: (payload) => apiFetch('/api/teacher/gammit-coupons/generate', { method: 'POST', body: payload }),
    shareGammitCoupon: (couponId, payload) => apiFetch(`/api/teacher/gammit-coupons/${encodeURIComponent(couponId)}/share`, { method: 'POST', body: payload }),
    gradeSubmission: (id, payload) => apiFetch(`/api/teacher/submissions/${encodeURIComponent(id)}/grade`, { method: 'POST', body: payload }),
    adjustPoints: (payload) => apiFetch('/api/teacher/points/adjust', { method: 'POST', body: payload }),
    async downloadReportCsv() {
      const res = await apiFetch('/api/teacher/reports/export.csv', { rawResponse: true });
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `cvms12-student-report-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    }
  };

  global.CVMS12Hub = hub;
})(window);
