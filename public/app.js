(function () {
  const bootEl = document.getElementById('seekfeed-boot');
  const BOOT = bootEl ? JSON.parse(bootEl.textContent || '{}') : { initialized: false, authenticated: false, categories: {} };

  const ICONS = {
    posts: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M4 6h16M4 12h16M4 18h10"/></svg>',
    bell: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/></svg>',
    rules: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M9 5H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2"/><rect x="9" y="3" width="6" height="4" rx="1"/><path d="M9 12h6M9 16h4"/></svg>',
    chart: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M3 3v18h18"/><path d="M7 14l4-4 4 3 5-6"/></svg>',
    rss: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M4 11a9 9 0 0 1 9 9"/><path d="M4 4a16 16 0 0 1 16 16"/><circle cx="5" cy="19" r="1.5"/></svg>',
    telegram: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M22 2L11 13"/><path d="M22 2l-7 20-4-9-9-4 20-7z"/></svg>',
    shield: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>',
    refresh: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M23 4v6h-6"/><path d="M1 20v-6h6"/><path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"/></svg>',
    plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
    search: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="M21 21l-4.35-4.35"/></svg>',
    external: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><path d="M15 3h6v6"/><path d="M10 14L21 3"/></svg>',
    close: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M18 6L6 18M6 6l12 12"/></svg>',
    trash: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/></svg>',
    edit: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4 12.5-12.5z"/></svg>',
    sun: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg>',
    moon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>',
    monitor: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="3" width="20" height="14" rx="2"/><path d="M8 21h8M12 17v4"/></svg>',
    menu: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"><path d="M3 6h18M3 12h18M3 18h18"/></svg>',
    github: '<svg viewBox="0 0 24 24" fill="currentColor"><path fill-rule="evenodd" clip-rule="evenodd" d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0112 6.844c.85.004 1.705.115 2.504.337 1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.019 10.019 0 0022 12.017C22 6.484 17.522 2 12 2z"/></svg>',
    expand: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7"/></svg>',
    send: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M22 2L11 13M22 2l-7 20-4-9-9-4 20-7z"/></svg>',
    lock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>',
    camera: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/></svg>',
    logout: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="M16 17l5-5-5-5M21 12H9"/></svg>',
    chevLeft: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 18l-6-6 6-6"/></svg>',
    chevRight: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18l6-6-6-6"/></svg>',
    chevronDown: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg>',
    check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6L9 17l-5-5"/></svg>',
  };

  const state = {
    initialized: Boolean(BOOT.initialized),
    authenticated: Boolean(BOOT.authenticated),
    user: BOOT.user || null,
    categories: BOOT.categories || {},
    githubUrl: BOOT.githubUrl || 'https://github.com/haoch1/SeekFeed',
    route: normalizeRoute(window.location.pathname),
    mobileMenuOpen: false,
    themeMode: localStorage.getItem('seekfeed-theme') || 'system',
    rssStatus: null,
    stats: null,
    postsQuery: { page: 1, limit: 30, search: '', searchMode: 'contains', category: '', pushStatus: '' },
    matchedQuery: { page: 1, limit: 30, search: '', searchMode: 'contains', category: '', subId: '' },
    statsDays: 30,
    keywordQuery: { q: '', date: new Date().toISOString().slice(0, 10), mode: 'contains' },
    subsCache: [],
    lastAnalytics: null,
    backgroundTimer: null,
  };

  function normalizeRoute(pathname) {
    if (!pathname || pathname === '/') return '/posts';
    if (pathname === '/settings') return '/settings/rss';
    return pathname.replace(/\/+$/, '') || '/posts';
  }

  function esc(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function formatNum(n) {
    const val = Number(n || 0);
    return val.toLocaleString('zh-CN');
  }

  function formatTime(iso) {
    if (!iso) return '—';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    const hh = String(d.getHours()).padStart(2, '0');
    const mi = String(d.getMinutes()).padStart(2, '0');
    return `${mm}/${dd} ${hh}:${mi}`;
  }

  let toastContainer = null;
  function toast(message, type = 'default') {
    if (!toastContainer) {
      toastContainer = document.createElement('div');
      toastContainer.className = 'toast-stack';
      document.body.appendChild(toastContainer);
    }
    const item = document.createElement('div');
    item.className = `toast ${type}`;
    item.innerHTML = `<span>${esc(message)}</span>`;
    toastContainer.appendChild(item);
    setTimeout(() => {
      item.style.opacity = '0';
      setTimeout(() => item.remove(), 180);
    }, 3200);
  }

  async function apiFetch(url, options = {}) {
    const res = await fetch(url, {
      credentials: 'same-origin',
      headers: {
        ...(options.body ? { 'Content-Type': 'application/json' } : {}),
        ...(options.headers || {}),
      },
      ...options,
    });
    const json = await res.json().catch(() => ({ success: false, message: `HTTP ${res.status}` }));
    if (res.status === 401 && url !== '/auth/login') {
      await syncAuthStatus();
    }
    return { ok: res.ok, status: res.status, data: json };
  }

  async function syncAuthStatus() {
    const res = await fetch('/auth/status', { credentials: 'same-origin' });
    const data = await res.json().catch(() => null);
    if (data && typeof data.initialized === 'boolean') {
      state.initialized = data.initialized;
      state.authenticated = Boolean(data.authenticated);
      state.user = data.user || null;
    }
  }

  function applyTheme(mode) {
    state.themeMode = mode;
    localStorage.setItem('seekfeed-theme', mode);
    const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
    const isDark = mode === 'dark' || (mode === 'system' && prefersDark);
    document.documentElement.dataset.theme = isDark ? 'dark' : 'light';
    document.documentElement.dataset.themeMode = mode;
    document.documentElement.style.colorScheme = isDark ? 'dark' : 'light';
    document.querySelectorAll('.theme-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.themeBtn === mode);
    });
  }

  window.addEventListener('storage', (e) => {
    if (e.key === 'seekfeed-theme' && e.newValue) {
      applyTheme(e.newValue);
    }
  });
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
    if (state.themeMode === 'system') applyTheme('system');
  });

  function navigate(path) {
    const target = normalizeRoute(path);
    if (window.location.pathname !== target) {
      window.history.pushState({}, '', target);
    }
    state.route = target;
    state.mobileMenuOpen = false;
    renderApp();
  }

  window.addEventListener('popstate', () => {
    state.route = normalizeRoute(window.location.pathname);
    renderApp();
  });

  function getRouteMeta(route) {
    const map = {
      '/posts': ['监控台', '最新帖子', 'SeekFeed · 最新帖子'],
      '/matched': ['监控台', '命中订阅', 'SeekFeed · 命中订阅'],
      '/subscriptions': ['监控台', '订阅管理', 'SeekFeed · 订阅管理'],
      '/statistics': ['监控台', '统计分析', 'SeekFeed · 统计分析'],
      '/settings/rss': ['系统设置', 'RSS 采集配置', 'SeekFeed · RSS 配置'],
      '/settings/telegram': ['系统设置', 'Telegram 推送', 'SeekFeed · Telegram 推送'],
      '/settings/account': ['系统设置', '账号与安全', 'SeekFeed · 账号与安全'],
      '/init': ['系统引导', '初始化设置', 'SeekFeed · 初始化向导'],
    };
    return map[route] || ['监控台', '最新帖子', 'SeekFeed'];
  }

  function statusPillHtml(status) {
    if (status === 3) return '<span class="pill pill-success">已推送</span>';
    if (status === 1) return '<span class="pill pill-info">待推送</span>';
    if (status === 2) return '<span class="pill pill-neutral">未命中</span>';
    return '<span class="pill pill-warning">待匹配</span>';
  }

  function closeAllSelects(exceptEl) {
    document.querySelectorAll('.sf-select.open').forEach((el) => {
      if (el !== exceptEl) {
        el.classList.remove('open');
        const btn = el.querySelector('.sf-select-trigger');
        if (btn) btn.setAttribute('aria-expanded', 'false');
      }
    });
  }

  document.addEventListener('click', (e) => {
    if (!e.target.closest('.sf-select')) closeAllSelects(null);
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeAllSelects(null);
  });

  function createStripeSelect(container, { id, options, value, ariaLabel, onChange }) {
    if (!container) return;
    const currentVal = String(value ?? '');
    const selectedOpt = options.find((o) => String(o.value) === currentVal) || options[0] || { value: '', label: '' };

    const root = document.createElement('div');
    root.className = 'sf-select';
    if (id) root.id = id;

    const trigger = document.createElement('button');
    trigger.type = 'button';
    trigger.className = 'sf-select-trigger';
    trigger.setAttribute('aria-haspopup', 'listbox');
    trigger.setAttribute('aria-expanded', 'false');
    if (ariaLabel) trigger.setAttribute('aria-label', ariaLabel);
    trigger.innerHTML = `<span class="sf-select-label">${esc(selectedOpt.label)}</span><span class="sf-select-chev">${ICONS.chevronDown}</span>`;

    const menu = document.createElement('div');
    menu.className = 'sf-select-menu';
    menu.setAttribute('role', 'listbox');

    let activeIndex = Math.max(0, options.findIndex((o) => String(o.value) === currentVal));
    const optButtons = [];

    options.forEach((opt, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      const isSelected = String(opt.value) === currentVal;
      btn.className = `sf-select-option${isSelected ? ' selected' : ''}`;
      btn.setAttribute('role', 'option');
      btn.setAttribute('aria-selected', isSelected ? 'true' : 'false');
      btn.innerHTML = `<span>${esc(opt.label)}</span>${isSelected ? `<span class="sf-select-check">${ICONS.check}</span>` : ''}`;
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        selectIndex(idx, true);
      });
      optButtons.push(btn);
      menu.appendChild(btn);
    });

    function updateFocusHighlight(idx) {
      optButtons.forEach((b, i) => b.classList.toggle('focused', i === idx));
      if (optButtons[idx]) optButtons[idx].scrollIntoView({ block: 'nearest' });
    }

    function openMenu() {
      closeAllSelects(root);
      root.classList.remove('align-right');
      root.classList.add('open');
      trigger.setAttribute('aria-expanded', 'true');
      const rect = menu.getBoundingClientRect();
      if (rect.right > window.innerWidth - 12) {
        root.classList.add('align-right');
      }
      updateFocusHighlight(activeIndex);
    }

    function closeMenu() {
      root.classList.remove('open');
      trigger.setAttribute('aria-expanded', 'false');
    }

    function selectIndex(idx, emit) {
      const chosen = options[idx];
      if (!chosen) return;
      activeIndex = idx;
      const valStr = String(chosen.value);
      trigger.querySelector('.sf-select-label').textContent = chosen.label;
      optButtons.forEach((b, i) => {
        const sel = i === idx;
        b.classList.toggle('selected', sel);
        b.setAttribute('aria-selected', sel ? 'true' : 'false');
        const oldCheck = b.querySelector('.sf-select-check');
        if (sel && !oldCheck) b.insertAdjacentHTML('beforeend', `<span class="sf-select-check">${ICONS.check}</span>`);
        if (!sel && oldCheck) oldCheck.remove();
      });
      closeMenu();
      trigger.focus();
      if (emit && typeof onChange === 'function') {
        onChange(valStr);
      }
    }

    trigger.addEventListener('click', (e) => {
      e.stopPropagation();
      if (root.classList.contains('open')) closeMenu();
      else openMenu();
    });

    trigger.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        if (!root.classList.contains('open')) openMenu();
        else {
          activeIndex = (activeIndex + 1) % Math.max(1, options.length);
          updateFocusHighlight(activeIndex);
        }
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        if (!root.classList.contains('open')) openMenu();
        else {
          activeIndex = (activeIndex - 1 + options.length) % Math.max(1, options.length);
          updateFocusHighlight(activeIndex);
        }
      } else if (e.key === 'Enter' || e.key === ' ') {
        if (root.classList.contains('open')) {
          e.preventDefault();
          selectIndex(activeIndex, true);
        }
      }
    });

    root.append(trigger, menu);
    container.replaceWith(root);
  }

  async function runWithSpin(btn, asyncTask) {
    if (!btn || btn.disabled) return;
    btn.disabled = true;
    btn.classList.add('is-spinning');
    try {
      await Promise.all([asyncTask(), new Promise((r) => setTimeout(r, 450))]);
    } finally {
      btn.classList.remove('is-spinning');
      btn.disabled = false;
    }
  }

  function openConfirmModal({ title, description, confirmText = '确认', cancelText = '取消', danger = false, onConfirm }) {
    const backdrop = document.createElement('div');
    backdrop.className = 'modal-backdrop';
    backdrop.innerHTML = `
      <div class="modal-card" style="max-width:420px" role="dialog" aria-modal="true">
        <div class="modal-header">
          <h3 class="modal-title">${esc(title)}</h3>
          <button type="button" class="btn btn-ghost btn-icon btn-sm" data-close="1">${ICONS.close}</button>
        </div>
        <div class="modal-body">
          <p style="margin:0;color:var(--text-secondary);font-size:var(--fs-sm);line-height:1.6">${esc(description)}</p>
        </div>
        <div class="modal-footer">
          <button type="button" class="btn btn-secondary" data-close="1">${esc(cancelText)}</button>
          <button type="button" class="btn ${danger ? 'btn-danger-outline' : 'btn-primary'}" id="confirm-ok-btn" style="${danger ? 'background:#a41c4e;color:#fff;border-color:#a41c4e;' : ''}">${esc(confirmText)}</button>
        </div>
      </div>
    `;
    const onKey = (e) => {
      if (e.key === 'Escape') close();
    };
    const close = () => {
      document.removeEventListener('keydown', onKey);
      backdrop.remove();
    };
    document.addEventListener('keydown', onKey);
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop || e.target.closest('[data-close]')) close();
    });
    document.body.appendChild(backdrop);
    const okBtn = backdrop.querySelector('#confirm-ok-btn');
    okBtn.focus();
    okBtn.addEventListener('click', async () => {
      okBtn.disabled = true;
      try {
        await onConfirm();
      } finally {
        close();
      }
    });
  }

  function openLoginModal(onSuccess) {
    const backdrop = document.createElement('div');
    backdrop.className = 'modal-backdrop';
    backdrop.innerHTML = `
      <div class="modal-card" role="dialog" aria-modal="true">
        <div class="modal-header">
          <h3 class="modal-title">登录 SeekFeed 控制台</h3>
          <button type="button" class="btn btn-ghost btn-icon btn-sm" data-close="1">${ICONS.close}</button>
        </div>
        <form id="login-modal-form">
          <div class="modal-body form-grid">
            <div class="field">
              <label class="field-label" for="login-username">管理员用户名</label>
              <input id="login-username" name="username" class="input" autocomplete="username" required />
            </div>
            <div class="field">
              <label class="field-label" for="login-password">密码</label>
              <input id="login-password" name="password" type="password" class="input" autocomplete="current-password" required />
            </div>
            <div id="login-error" class="pill pill-danger" style="display:none;width:100%;justify-content:center;padding:8px 12px;"></div>
          </div>
          <div class="modal-footer">
            <button type="button" class="btn btn-secondary" data-close="1">取消</button>
            <button type="submit" class="btn btn-primary" id="login-submit-btn">登录控制台</button>
          </div>
        </form>
      </div>
    `;
    const onKey = (e) => {
      if (e.key === 'Escape') close();
    };
    const close = () => {
      document.removeEventListener('keydown', onKey);
      backdrop.remove();
    };
    document.addEventListener('keydown', onKey);
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop || e.target.closest('[data-close]')) close();
    });
    document.body.appendChild(backdrop);
    backdrop.querySelector('#login-username').focus();

    backdrop.querySelector('#login-modal-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const form = e.target;
      const errBox = backdrop.querySelector('#login-error');
      const btn = backdrop.querySelector('#login-submit-btn');
      btn.disabled = true;
      btn.textContent = '验证中...';
      errBox.style.display = 'none';

      const res = await apiFetch('/auth/login', {
        method: 'POST',
        body: JSON.stringify({
          username: form.username.value.trim(),
          password: form.password.value,
        }),
      });
      if (!res.ok || !res.data.success) {
        errBox.textContent = res.data.message || '登录失败';
        errBox.style.display = 'inline-flex';
        btn.disabled = false;
        btn.textContent = '登录控制台';
        return;
      }

      await syncAuthStatus();
      close();
      toast('已登录控制台', 'success');
      if (typeof onSuccess === 'function') onSuccess();
      else renderApp();
    });
  }

  function renderAuthRequiredView(container, featureName) {
    container.innerHTML = `
      <div class="card">
        <div class="empty-state" style="padding:64px 24px">
          <div style="width:44px;height:44px;border-radius:12px;background:var(--accent-soft);color:var(--accent);display:flex;align-items:center;justify-content:center;">
            ${ICONS.lock}
          </div>
          <h3 style="margin:6px 0 2px;font-size:18px;color:var(--text-primary)">需要管理员权限</h3>
          <p class="field-hint" style="margin:0 0 12px">登录后即可管理「${esc(featureName)}」并接收实时订阅推送。</p>
          <button type="button" class="btn btn-primary" id="guard-login-btn">立即登录</button>
        </div>
      </div>
    `;
    container.querySelector('#guard-login-btn').addEventListener('click', () => openLoginModal(() => renderApp()));
  }

  function renderInitPage(root) {
    document.title = 'SeekFeed · 初始化设置';
    root.innerHTML = `
      <div class="auth-page">
        <div class="auth-card">
          <div style="display:flex;align-items:center;gap:12px;margin-bottom:18px">
            <img src="/icons/seekfeed.svg" alt="SeekFeed" style="width:36px;height:36px;border-radius:9px" />
            <div>
              <h1 style="margin:0;font-size:18px;font-weight:700;color:var(--text-primary)">初始化 SeekFeed</h1>
              <div class="field-hint">创建本地管理员账号以管理订阅规则与推送通道</div>
            </div>
          </div>
          <form id="init-form" class="form-grid">
            <div class="field">
              <label class="field-label" for="init-user">管理员用户名</label>
              <input id="init-user" name="username" class="input" placeholder="例如 admin" required />
            </div>
            <div class="field">
              <label class="field-label" for="init-pass">登录密码</label>
              <input id="init-pass" name="password" type="password" class="input" placeholder="至少 6 位字符" required minlength="6" />
            </div>
            <div class="field">
              <label class="field-label" for="init-confirm">确认密码</label>
              <input id="init-confirm" name="confirmPassword" type="password" class="input" placeholder="再次输入登录密码" required minlength="6" />
            </div>
            <div id="init-error" class="pill pill-danger" style="display:none;width:100%;justify-content:center;padding:8px 12px"></div>
            <button type="submit" class="btn btn-primary" id="init-submit" style="width:100%;margin-top:4px">完成初始化并进入控制台</button>
          </form>
        </div>
      </div>
    `;
    root.querySelector('#init-user').focus();
    root.querySelector('#init-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const form = e.target;
      const err = root.querySelector('#init-error');
      const btn = root.querySelector('#init-submit');
      err.style.display = 'none';
      btn.disabled = true;
      btn.textContent = '创建中...';
      const res = await apiFetch('/auth/init', {
        method: 'POST',
        body: JSON.stringify({
          username: form.username.value.trim(),
          password: form.password.value,
          confirmPassword: form.confirmPassword.value,
        }),
      });
      if (!res.ok || !res.data.success) {
        err.textContent = res.data.message || '初始化失败';
        err.style.display = 'inline-flex';
        btn.disabled = false;
        btn.textContent = '完成初始化并进入控制台';
        return;
      }
      await syncAuthStatus();
      toast('管理员账号创建成功', 'success');
      navigate('/posts');
    });
  }

  function renderShellLayout(root) {
    const [sectionLabel, pageLabel, docTitle] = getRouteMeta(state.route);
    document.title = docTitle;
    const isMatchedActive = state.route === '/matched';
    const matchedBadgeCount = state.authenticated && state.stats ? state.stats.visible_matched_posts : 0;

    const userInitial = state.user?.username ? state.user.username.slice(0, 1).toUpperCase() : 'G';
    const avatarHtml = state.user?.avatarUrl
      ? `<img src="${esc(state.user.avatarUrl)}" alt="头像" />`
      : `<span>${esc(userInitial)}</span>`;

    const rssInterval = state.rssStatus?.intervalSeconds || 60;
    const rssRunning = state.rssStatus?.running !== false;
    const hasErr = (state.rssStatus?.consecutiveErrors || 0) > 0;
    const dotClass = hasErr ? 'error' : rssRunning ? '' : 'paused';
    const statusText = hasErr ? '采集异常' : rssRunning ? `监控中 · ${rssInterval}s` : '监控暂停';

    root.innerHTML = `
      <div class="shell">
        <div class="sidebar-scrim ${state.mobileMenuOpen ? 'open' : ''}" id="sidebar-scrim"></div>
        <aside class="sidebar ${state.mobileMenuOpen ? 'open' : ''}" id="sidebar">
          <div class="sidebar-brand">
            <a href="/posts" class="brand-link" data-nav="/posts">
              <img src="/icons/seekfeed.svg" class="brand-logo" alt="SeekFeed" />
              <span class="brand-name">SeekFeed</span>
            </a>
            <span class="brand-ver">v2</span>
          </div>
          <nav class="sidebar-nav">
            <div>
              <div class="nav-group-label">监控台</div>
              <div class="nav-list">
                <a href="/posts" data-nav="/posts" class="nav-item ${state.route === '/posts' ? 'active' : ''}">
                  <span class="nav-item-main">${ICONS.posts}<span>最新帖子</span></span>
                </a>
                <a href="/matched" data-nav="/matched" class="nav-item ${isMatchedActive ? 'active' : ''}">
                  <span class="nav-item-main">${ICONS.bell}<span>命中订阅</span></span>
                  ${matchedBadgeCount > 0 ? `<span class="nav-badge tnum">${formatNum(matchedBadgeCount)}</span>` : ''}
                </a>
                <a href="/subscriptions" data-nav="/subscriptions" class="nav-item ${state.route === '/subscriptions' ? 'active' : ''}">
                  <span class="nav-item-main">${ICONS.rules}<span>订阅管理</span></span>
                </a>
                <a href="/statistics" data-nav="/statistics" class="nav-item ${state.route === '/statistics' ? 'active' : ''}">
                  <span class="nav-item-main">${ICONS.chart}<span>统计分析</span></span>
                </a>
              </div>
            </div>
            <div>
              <div class="nav-group-label">系统配置</div>
              <div class="nav-list">
                <a href="/settings/rss" data-nav="/settings/rss" class="nav-item ${state.route === '/settings/rss' ? 'active' : ''}">
                  <span class="nav-item-main">${ICONS.rss}<span>RSS 采集</span></span>
                </a>
                <a href="/settings/telegram" data-nav="/settings/telegram" class="nav-item ${state.route === '/settings/telegram' ? 'active' : ''}">
                  <span class="nav-item-main">${ICONS.telegram}<span>Telegram 推送</span></span>
                </a>
                <a href="/settings/account" data-nav="/settings/account" class="nav-item ${state.route === '/settings/account' ? 'active' : ''}">
                  <span class="nav-item-main">${ICONS.shield}<span>账号与安全</span></span>
                </a>
              </div>
            </div>
          </nav>
          <div class="sidebar-footer">
            <div class="user-card">
              <div class="user-card-info">
                <div class="avatar-circle">${avatarHtml}</div>
                <div class="user-meta">
                  <div class="user-name">${state.authenticated ? esc(state.user.username) : '访客只读模式'}</div>
                  <div class="user-role">${state.authenticated ? '管理员控制台' : '仅公开行情视图'}</div>
                </div>
              </div>
              ${
                state.authenticated
                  ? `<button type="button" class="btn btn-ghost btn-icon btn-sm" id="logout-btn" title="退出登录">${ICONS.logout}</button>`
                  : `<button type="button" class="btn btn-primary btn-sm" id="sidebar-login-btn">登录</button>`
              }
            </div>
          </div>
        </aside>
        <div class="main-col">
          <header class="topbar">
            <div class="topbar-left">
              <button type="button" class="mobile-menu-btn" id="mobile-menu-btn" aria-label="打开菜单">${ICONS.menu}</button>
              <div class="breadcrumb">
                <span class="breadcrumb-section">${esc(sectionLabel)}</span>
                <span class="breadcrumb-sep">/</span>
                <strong>${esc(pageLabel)}</strong>
              </div>
            </div>
            <div class="topbar-right">
              <div class="status-pill" id="topbar-rss-pill" title="后台 RSS 采集状态">
                <span class="status-dot ${dotClass}"></span>
                <span class="status-pill-text tnum">${esc(statusText)}</span>
              </div>
              <div class="theme-seg" role="group" aria-label="外观主题">
                <button type="button" class="theme-btn ${state.themeMode === 'light' ? 'active' : ''}" data-theme-btn="light" title="浅色外观">${ICONS.sun}</button>
                <button type="button" class="theme-btn ${state.themeMode === 'system' ? 'active' : ''}" data-theme-btn="system" title="跟随系统">${ICONS.monitor}</button>
                <button type="button" class="theme-btn ${state.themeMode === 'dark' ? 'active' : ''}" data-theme-btn="dark" title="深色外观">${ICONS.moon}</button>
              </div>
              <a href="${esc(state.githubUrl)}" target="_blank" rel="noopener noreferrer" class="btn btn-ghost btn-icon btn-sm" title="GitHub 仓库">${ICONS.github}</a>
            </div>
          </header>
          <main class="content-wrap" id="view-root"></main>
        </div>
      </div>
    `;

    root.querySelectorAll('[data-nav]').forEach((a) => {
      a.addEventListener('click', (e) => {
        e.preventDefault();
        navigate(a.getAttribute('data-nav'));
      });
    });

    root.querySelectorAll('[data-theme-btn]').forEach((btn) => {
      btn.addEventListener('click', () => applyTheme(btn.dataset.themeBtn));
    });

    const toggleMobile = (open) => {
      state.mobileMenuOpen = open;
      root.querySelector('#sidebar')?.classList.toggle('open', open);
      root.querySelector('#sidebar-scrim')?.classList.toggle('open', open);
    };
    root.querySelector('#mobile-menu-btn')?.addEventListener('click', () => toggleMobile(!state.mobileMenuOpen));
    root.querySelector('#sidebar-scrim')?.addEventListener('click', () => toggleMobile(false));

    root.querySelector('#sidebar-login-btn')?.addEventListener('click', () => openLoginModal(() => renderApp()));
    root.querySelector('#logout-btn')?.addEventListener('click', async () => {
      await apiFetch('/auth/logout', { method: 'POST' });
      await syncAuthStatus();
      toast('已退出控制台');
      renderApp();
    });

    return root.querySelector('#view-root');
  }

  function renderMetricStripHtml(stats) {
    if (!stats) {
      return `
        <div class="metric-strip">
          <div class="metric-cell"><div class="metric-label">已收录帖子</div><div class="metric-value tnum">—</div></div>
          <div class="metric-cell"><div class="metric-label">今日新增</div><div class="metric-value tnum">—</div></div>
        </div>
      `;
    }
    if (!state.authenticated) {
      return `
        <div class="metric-strip">
          <div class="metric-cell">
            <div class="metric-label"><span>已收录帖子</span></div>
            <div class="metric-value tnum">${formatNum(stats.total_posts)}</div>
            <div class="metric-hint">最近更新：${esc(formatTime(stats.last_update))}</div>
          </div>
          <div class="metric-cell">
            <div class="metric-label"><span>今日新发 (UTC)</span></div>
            <div class="metric-value tnum">${formatNum(stats.today_posts)}</div>
            <div class="metric-hint">访客公开行情总览</div>
          </div>
        </div>
      `;
    }
    return `
      <div class="metric-strip">
        <div class="metric-cell">
          <div class="metric-label"><span>已收录帖子</span></div>
          <div class="metric-value tnum">${formatNum(stats.total_posts)}</div>
          <div class="metric-hint">今日新增 +${formatNum(stats.today_posts)}</div>
        </div>
        <div class="metric-cell">
          <div class="metric-label"><span>命中订阅</span></div>
          <div class="metric-value tnum">${formatNum(stats.visible_matched_posts)}</div>
          <div class="metric-hint">待推送队列 ${formatNum(stats.matched_not_pushed)}</div>
        </div>
        <div class="metric-cell">
          <div class="metric-label"><span>成功推送</span></div>
          <div class="metric-value tnum">${formatNum(stats.pushed_posts)}</div>
          <div class="metric-hint">今日推送 +${formatNum(stats.today_pushed)}</div>
        </div>
        <div class="metric-cell">
          <div class="metric-label"><span>订阅规则</span></div>
          <div class="metric-value tnum">${formatNum(stats.total_subscriptions)}</div>
          <div class="metric-hint">最近采集：${esc(formatTime(stats.last_update))}</div>
        </div>
      </div>
    `;
  }

  function renderPostListView(viewRoot, isMatchedMode) {
    const qState = isMatchedMode ? state.matchedQuery : state.postsQuery;
    const catList = [
      { value: '', label: '全部分类' },
      ...Object.entries(state.categories).map(([k, label]) => ({ value: k, label })),
    ];
    const statusList = [
      { value: '', label: '全部状态' },
      { value: '1', label: '待推送' },
      { value: '3', label: '已推送' },
      { value: '2', label: '未命中' },
      { value: '0', label: '待匹配' },
    ];
    const subFilterList = [
      { value: '', label: '全部规则' },
      ...state.subsCache.map((s) => ({
        value: String(s.id),
        label: `#${s.id} ${[s.keyword1, s.keyword2, s.keyword3].filter(Boolean).join(' + ') || s.creator || s.category || ''}`,
      })),
    ];

    viewRoot.innerHTML = `
      <div class="page-header">
        <div>
          <h1 class="page-title">${isMatchedMode ? '命中订阅' : '最新帖子'}</h1>
          <p class="page-subtitle">${isMatchedMode ? '所有命中关键词规则且未忽略的帖子推送流水' : '实时同步 NodeSeek RSS 社区帖子，按发布时间倒序排列'}</p>
        </div>
        <div class="page-actions">
          ${
            state.authenticated
              ? `<button type="button" class="btn btn-secondary" id="goto-subs-btn">${ICONS.rules}<span>管理订阅</span></button>
                 <button type="button" class="btn btn-primary btn-refresh" id="manual-refresh-btn">${ICONS.refresh}<span>立即采集</span></button>`
              : `<button type="button" class="btn btn-primary" id="header-login-btn">${ICONS.lock}<span>管理员登录</span></button>`
          }
        </div>
      </div>
      <div id="posts-metric-slot">${renderMetricStripHtml(state.stats)}</div>
      <div class="card">
        <div class="filter-bar">
          <div class="filter-controls">
            <div class="search-box ${qState.search ? 'has-value' : ''}" id="post-search-wrap">
              ${ICONS.search}
              <input id="post-search-input" class="input search-input" value="${esc(qState.search)}" placeholder="搜索标题、摘要或作者..." />
              <button type="button" class="search-clear-btn" id="post-search-clear" title="清除搜索">${ICONS.close}</button>
              <button type="button" class="search-mode-btn ${qState.searchMode === 'fuzzy' ? 'active' : ''}" id="search-mode-toggle" title="切换包含/模糊匹配">${qState.searchMode === 'fuzzy' ? '模糊' : '包含'}</button>
            </div>
            <div id="post-category-slot"></div>
            ${!isMatchedMode && state.authenticated ? '<div id="post-status-slot"></div>' : ''}
            ${isMatchedMode && state.authenticated ? '<div id="matched-sub-slot"></div>' : ''}
            <button type="button" class="btn btn-secondary btn-icon btn-refresh" id="reload-list-btn" title="刷新列表">${ICONS.refresh}</button>
          </div>
          <div class="pager">
            <button type="button" class="btn btn-secondary btn-icon btn-sm" id="page-prev-btn">${ICONS.chevLeft}</button>
            <span class="tnum" id="page-indicator">1 / 1</span>
            <button type="button" class="btn btn-secondary btn-icon btn-sm" id="page-next-btn">${ICONS.chevRight}</button>
          </div>
        </div>
        <div id="posts-list-body">
          <div class="skeleton-row"><div class="skeleton-line" style="width:65%"></div><div class="skeleton-line" style="width:40%"></div></div>
          <div class="skeleton-row"><div class="skeleton-line" style="width:72%"></div><div class="skeleton-line" style="width:35%"></div></div>
          <div class="skeleton-row"><div class="skeleton-line" style="width:58%"></div><div class="skeleton-line" style="width:48%"></div></div>
        </div>
      </div>
    `;

    createStripeSelect(viewRoot.querySelector('#post-category-slot'), {
      id: 'post-category-select',
      options: catList,
      value: qState.category,
      ariaLabel: '按分类筛选',
      onChange: (val) => {
        qState.category = val;
        qState.page = 1;
        loadPostsData(viewRoot, isMatchedMode);
      },
    });

    if (!isMatchedMode && state.authenticated) {
      createStripeSelect(viewRoot.querySelector('#post-status-slot'), {
        id: 'post-status-select',
        options: statusList,
        value: qState.pushStatus,
        ariaLabel: '按状态筛选',
        onChange: (val) => {
          qState.pushStatus = val;
          qState.page = 1;
          loadPostsData(viewRoot, isMatchedMode);
        },
      });
    }

    if (isMatchedMode && state.authenticated) {
      createStripeSelect(viewRoot.querySelector('#matched-sub-slot'), {
        id: 'matched-sub-select',
        options: subFilterList,
        value: qState.subId,
        ariaLabel: '按订阅规则筛选',
        onChange: (val) => {
          qState.subId = val;
          qState.page = 1;
          loadPostsData(viewRoot, isMatchedMode);
        },
      });
    }

    viewRoot.querySelector('#goto-subs-btn')?.addEventListener('click', () => navigate('/subscriptions'));
    viewRoot.querySelector('#header-login-btn')?.addEventListener('click', () => openLoginModal(() => renderApp()));

    const searchWrap = viewRoot.querySelector('#post-search-wrap');
    const searchInput = viewRoot.querySelector('#post-search-input');
    let searchTimer = null;
    searchInput?.addEventListener('input', () => {
      searchWrap?.classList.toggle('has-value', searchInput.value.trim().length > 0);
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => {
        qState.search = searchInput.value.trim();
        qState.page = 1;
        loadPostsData(viewRoot, isMatchedMode);
      }, 260);
    });

    viewRoot.querySelector('#post-search-clear')?.addEventListener('click', () => {
      if (!searchInput) return;
      searchInput.value = '';
      searchWrap?.classList.remove('has-value');
      qState.search = '';
      qState.page = 1;
      searchInput.focus();
      loadPostsData(viewRoot, isMatchedMode);
    });

    viewRoot.querySelector('#search-mode-toggle')?.addEventListener('click', (e) => {
      qState.searchMode = qState.searchMode === 'fuzzy' ? 'contains' : 'fuzzy';
      e.currentTarget.textContent = qState.searchMode === 'fuzzy' ? '模糊' : '包含';
      e.currentTarget.classList.toggle('active', qState.searchMode === 'fuzzy');
      qState.page = 1;
      loadPostsData(viewRoot, isMatchedMode);
    });

    viewRoot.querySelector('#reload-list-btn')?.addEventListener('click', (e) => {
      runWithSpin(e.currentTarget, () => loadPostsData(viewRoot, isMatchedMode));
    });

    viewRoot.querySelector('#manual-refresh-btn')?.addEventListener('click', (e) => {
      const btn = e.currentTarget;
      const labelSpan = btn.querySelector('span:last-child');
      const oldText = labelSpan?.textContent || '立即采集';
      if (labelSpan) labelSpan.textContent = '采集中...';
      runWithSpin(btn, async () => {
        const res = await apiFetch('/api/rss/refresh', { method: 'POST' });
        if (labelSpan) labelSpan.textContent = oldText;
        if (res.ok && res.data.success) {
          const rssRes = res.data.data?.rss;
          const msg =
            rssRes?.status === 'not_modified'
              ? 'RSS 源无新变化（304 跳过）'
              : `采集完成：新增 ${rssRes?.inserted || 0} 条，更新 ${rssRes?.updated || 0} 条`;
          toast(msg, 'success');
          await refreshGlobalHeaderStats();
          await loadPostsData(viewRoot, isMatchedMode);
        } else {
          toast(res.data.message || '采集触发失败', 'error');
        }
      });
    });

    loadPostsData(viewRoot, isMatchedMode);
  }

  async function loadPostsData(viewRoot, isMatchedMode) {
    const qState = isMatchedMode ? state.matchedQuery : state.postsQuery;
    const params = new URLSearchParams();
    params.set('page', String(qState.page));
    params.set('limit', String(qState.limit));
    if (qState.search) params.set('search', qState.search);
    if (qState.searchMode) params.set('searchMode', qState.searchMode);
    if (qState.category) params.set('category', qState.category);

    if (isMatchedMode) {
      params.set('pushStatusIn', '1,3');
      if (qState.subId) params.set('subId', qState.subId);
    } else if (state.authenticated && qState.pushStatus !== '') {
      params.set('pushStatus', qState.pushStatus);
    }

    const [postsRes, statsRes] = await Promise.all([
      apiFetch(`/api/posts?${params.toString()}`),
      apiFetch('/api/stats'),
    ]);

    if (statsRes.ok && statsRes.data.success) {
      state.stats = statsRes.data.data;
      const slot = viewRoot.querySelector('#posts-metric-slot');
      if (slot) slot.innerHTML = renderMetricStripHtml(state.stats);
    }

    const bodyEl = viewRoot.querySelector('#posts-list-body');
    const indicatorEl = viewRoot.querySelector('#page-indicator');
    const prevBtn = viewRoot.querySelector('#page-prev-btn');
    const nextBtn = viewRoot.querySelector('#page-next-btn');
    if (!bodyEl) return;

    if (!postsRes.ok || !postsRes.data.success) {
      bodyEl.innerHTML = `<div class="empty-state">${ICONS.posts}<div>${esc(postsRes.data.message || '加载帖子失败')}</div></div>`;
      return;
    }

    const { posts, page, totalPages } = postsRes.data.data;
    if (indicatorEl) indicatorEl.textContent = `${page} / ${totalPages}`;
    if (prevBtn) {
      prevBtn.disabled = page <= 1;
      prevBtn.onclick = () => {
        qState.page = Math.max(1, page - 1);
        loadPostsData(viewRoot, isMatchedMode);
      };
    }
    if (nextBtn) {
      nextBtn.disabled = page >= totalPages;
      nextBtn.onclick = () => {
        qState.page = Math.min(totalPages, page + 1);
        loadPostsData(viewRoot, isMatchedMode);
      };
    }

    if (!posts || posts.length === 0) {
      bodyEl.innerHTML = `
        <div class="empty-state">
          ${ICONS.posts}
          <div style="font-weight:600;color:var(--text-primary)">没有符合条件的帖子</div>
          <div class="field-hint">调整搜索关键词、分类筛选或点击右上角立即采集</div>
        </div>
      `;
      return;
    }

    bodyEl.innerHTML = `<div class="post-list">${posts
      .map((p) => {
        const postUrl = `https://www.nodeseek.com/post-${p.post_id}-1`;
        const catLabel = p.categoryLabel || state.categories[p.category] || p.category;
        const kwPills = Array.isArray(p.keywords)
          ? p.keywords.map((k) => `<span class="pill pill-info">#${esc(k)}</span>`).join('')
          : '';
        return `
          <div class="post-row" data-post-id="${p.post_id}">
            <div class="post-main">
              <a href="${postUrl}" target="_blank" rel="noopener noreferrer" class="post-title-link">${esc(p.title)}</a>
              ${p.memo ? `<p class="post-memo">${esc(p.memo)}</p>` : ''}
              <div class="post-meta">
                <span class="pill pill-neutral">${esc(catLabel)}</span>
                <span>@${esc(p.creator)}</span>
                <span class="tnum">${esc(formatTime(p.pub_date))}</span>
                <span class="tnum">#${p.post_id}</span>
                ${kwPills}
              </div>
            </div>
            <div class="post-right">
              ${state.authenticated && typeof p.push_status === 'number' ? statusPillHtml(p.push_status) : ''}
              ${
                isMatchedMode && state.authenticated
                  ? `<button type="button" class="btn btn-secondary btn-sm" data-push-post="${p.post_id}" title="手动推送到 Telegram">${ICONS.send}<span>推送</span></button>
                     <button type="button" class="btn btn-ghost btn-sm" data-dismiss-post="${p.post_id}">忽略</button>`
                  : ''
              }
              <a href="${postUrl}" target="_blank" rel="noopener noreferrer" class="btn btn-ghost btn-icon btn-sm btn-ext" title="打开原帖">${ICONS.external}</a>
            </div>
          </div>
        `;
      })
      .join('')}</div>`;

    bodyEl.querySelectorAll('[data-dismiss-post]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.dataset.dismissPost;
        const res = await apiFetch(`/api/posts/${id}/dismiss`, { method: 'POST' });
        if (res.ok && res.data.success) {
          toast('已移出命中列表');
          loadPostsData(viewRoot, isMatchedMode);
          refreshGlobalHeaderStats();
        } else {
          toast(res.data.message || '操作失败', 'error');
        }
      });
    });

    bodyEl.querySelectorAll('[data-push-post]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.dataset.pushPost;
        btn.disabled = true;
        const res = await apiFetch(`/api/posts/${id}/push`, { method: 'POST' });
        btn.disabled = false;
        if (res.ok && res.data.success) {
          toast('已手动推送至 Telegram', 'success');
          loadPostsData(viewRoot, isMatchedMode);
          refreshGlobalHeaderStats();
        } else {
          toast(res.data.message || '推送失败', 'error');
        }
      });
    });
  }

  function openSubscriptionModal(existing, onSaved) {
    const selectedCats = new Set((existing?.category || '').split(',').map((s) => s.trim()).filter(Boolean));
    const backdrop = document.createElement('div');
    backdrop.className = 'modal-backdrop';
    backdrop.innerHTML = `
      <div class="modal-card wide" role="dialog" aria-modal="true">
        <div class="modal-header">
          <h3 class="modal-title">${existing ? `编辑订阅规则 #${existing.id}` : '新建订阅规则'}</h3>
          <button type="button" class="btn btn-ghost btn-icon btn-sm" data-close="1">${ICONS.close}</button>
        </div>
        <form id="sub-modal-form">
          <div class="modal-body form-grid">
            <div class="form-row-2">
              <div class="field">
                <label class="field-label">关键词 1</label>
                <input name="keyword1" class="input" value="${esc(existing?.keyword1 || '')}" placeholder="例如 DMIT" />
              </div>
              <div class="field">
                <label class="field-label">关键词 2（可选，与关系）</label>
                <input name="keyword2" class="input" value="${esc(existing?.keyword2 || '')}" placeholder="例如 LAX" />
              </div>
            </div>
            <div class="form-row-2">
              <div class="field">
                <label class="field-label">关键词 3（可选，与关系）</label>
                <input name="keyword3" class="input" value="${esc(existing?.keyword3 || '')}" placeholder="例如 出售" />
              </div>
              <div class="field">
                <label class="field-label">限定作者（可选）</label>
                <input name="creator" class="input" value="${esc(existing?.creator || '')}" placeholder="精确用户名" />
              </div>
            </div>
            <div class="field">
              <label class="field-label">屏蔽词（逗号分隔，命中任意即排除）</label>
              <input name="exclude_keywords" class="input" value="${esc(existing?.exclude_keywords || '')}" placeholder="例如 已出, 求购, 测评" />
            </div>
            <div class="field">
              <label class="field-label">限定版块分类（不选代表全版块）</label>
              <div class="preset-chips" id="sub-cat-chips">
                ${Object.entries(state.categories)
                  .map(([k, lbl]) => `<button type="button" class="chip-btn ${selectedCats.has(k) ? 'active' : ''}" data-cat="${esc(k)}">${esc(lbl)}</button>`)
                  .join('')}
              </div>
            </div>
            <div class="setting-switch-row" style="padding:8px 0 0;border:none">
              <div>
                <div class="field-label">启用此订阅规则</div>
                <div class="field-hint">关闭后将暂停匹配新采集帖子</div>
              </div>
              <button type="button" class="switch ${(existing ? existing.enabled !== 0 : true) ? 'on' : ''}" id="sub-enabled-switch" role="switch">
                <span class="switch-thumb"></span>
              </button>
            </div>
            <div id="sub-form-error" class="pill pill-danger" style="display:none;width:100%;justify-content:center;padding:8px 12px"></div>
          </div>
          <div class="modal-footer">
            <button type="button" class="btn btn-secondary" data-close="1">取消</button>
            <button type="submit" class="btn btn-primary" id="sub-save-btn">${existing ? '保存修改' : '创建规则'}</button>
          </div>
        </form>
      </div>
    `;
    const onKey = (e) => {
      if (e.key === 'Escape') close();
    };
    const close = () => {
      document.removeEventListener('keydown', onKey);
      backdrop.remove();
    };
    document.addEventListener('keydown', onKey);
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop || e.target.closest('[data-close]')) close();
    });
    document.body.appendChild(backdrop);

    let enabledVal = existing ? (existing.enabled !== 0 ? 1 : 0) : 1;
    backdrop.querySelector('#sub-enabled-switch').addEventListener('click', (e) => {
      enabledVal = enabledVal ? 0 : 1;
      e.currentTarget.classList.toggle('on', enabledVal === 1);
    });

    backdrop.querySelectorAll('#sub-cat-chips [data-cat]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.dataset.cat;
        if (selectedCats.has(key)) selectedCats.delete(key);
        else selectedCats.add(key);
        btn.classList.toggle('active', selectedCats.has(key));
      });
    });

    backdrop.querySelector('#sub-modal-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const form = e.target;
      const err = backdrop.querySelector('#sub-form-error');
      const saveBtn = backdrop.querySelector('#sub-save-btn');
      err.style.display = 'none';
      saveBtn.disabled = true;

      const payload = {
        keyword1: form.keyword1.value.trim(),
        keyword2: form.keyword2.value.trim(),
        keyword3: form.keyword3.value.trim(),
        creator: form.creator.value.trim(),
        category: Array.from(selectedCats).join(','),
        exclude_keywords: form.exclude_keywords.value.trim(),
        enabled: enabledVal,
      };
      const url = existing ? `/api/subscriptions/${existing.id}` : '/api/subscriptions';
      const method = existing ? 'PUT' : 'POST';
      const res = await apiFetch(url, { method, body: JSON.stringify(payload) });
      saveBtn.disabled = false;
      if (!res.ok || !res.data.success) {
        err.textContent = res.data.message || '保存失败';
        err.style.display = 'inline-flex';
        return;
      }
      close();
      toast(existing ? '订阅规则已更新' : '订阅规则已创建', 'success');
      onSaved();
    });
  }

  async function renderSubscriptionsView(viewRoot) {
    if (!state.authenticated) {
      renderAuthRequiredView(viewRoot, '订阅管理');
      return;
    }
    viewRoot.innerHTML = `
      <div class="page-header">
        <div>
          <h1 class="page-title">订阅管理</h1>
          <p class="page-subtitle">同一条规则内的多个关键词按“且（AND）”逻辑组合匹配；不同规则之间按“或（OR）”命中</p>
        </div>
        <div class="page-actions">
          <button type="button" class="btn btn-primary" id="add-sub-btn">${ICONS.plus}<span>新建规则</span></button>
        </div>
      </div>
      <div class="card">
        <div class="table-wrap" id="subs-table-box">
          <div class="skeleton-row"><div class="skeleton-line" style="width:70%"></div></div>
          <div class="skeleton-row"><div class="skeleton-line" style="width:60%"></div></div>
        </div>
      </div>
    `;

    const reload = async () => {
      const res = await apiFetch('/api/subscriptions');
      const box = viewRoot.querySelector('#subs-table-box');
      if (!res.ok || !res.data.success) {
        box.innerHTML = `<div class="empty-state">${esc(res.data.message || '加载失败')}</div>`;
        return;
      }
      const subs = res.data.data || [];
      state.subsCache = subs;
      if (subs.length === 0) {
        box.innerHTML = `
          <div class="empty-state">
            ${ICONS.rules}
            <div style="font-weight:600;color:var(--text-primary)">暂无订阅规则</div>
            <div class="field-hint">点击右上角“新建规则”，支持最多 3 个组合关键词、作者限定、版块多选与屏蔽词。</div>
          </div>
        `;
        return;
      }

      box.innerHTML = `
        <table class="data-table">
          <thead>
            <tr>
              <th>ID</th>
              <th>关键词组合</th>
              <th>作者 / 分类</th>
              <th>屏蔽词</th>
              <th>状态</th>
              <th class="num-col">操作</th>
            </tr>
          </thead>
          <tbody>
            ${subs
              .map((s) => {
                const kws = [s.keyword1, s.keyword2, s.keyword3].filter(Boolean);
                const kwHtml = kws.length
                  ? kws.map((k) => `<span class="pill pill-info">${esc(k)}</span>`).join(' ')
                  : '<span class="field-hint">无关键词（仅按条件）</span>';
                const catNames = (s.category || '')
                  .split(',')
                  .filter(Boolean)
                  .map((c) => state.categories[c] || c)
                  .join('、');
                const scopeParts = [
                  s.creator ? `@${esc(s.creator)}` : '',
                  catNames ? `版块：${esc(catNames)}` : '',
                ]
                  .filter(Boolean)
                  .join(' · ');
                return `
                  <tr>
                    <td class="tnum">#${s.id}</td>
                    <td><div style="display:flex;gap:6px;flex-wrap:wrap">${kwHtml}</div></td>
                    <td>${scopeParts || '<span class="field-hint">全站范围</span>'}</td>
                    <td>${s.exclude_keywords ? `<span class="pill pill-warning">${esc(s.exclude_keywords)}</span>` : '<span class="field-hint">—</span>'}</td>
                    <td>
                      <button type="button" class="switch ${s.enabled !== 0 ? 'on' : ''}" data-toggle-sub="${s.id}" data-enabled="${s.enabled !== 0 ? '1' : '0'}">
                        <span class="switch-thumb"></span>
                      </button>
                    </td>
                    <td class="num-col">
                      <button type="button" class="btn btn-ghost btn-icon btn-sm" data-edit-sub="${s.id}" title="编辑">${ICONS.edit}</button>
                      <button type="button" class="btn btn-ghost btn-icon btn-sm" data-del-sub="${s.id}" title="删除">${ICONS.trash}</button>
                    </td>
                  </tr>
                `;
              })
              .join('')}
          </tbody>
        </table>
      `;

      box.querySelectorAll('[data-toggle-sub]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const id = btn.dataset.toggleSub;
          const next = btn.dataset.enabled === '1' ? 0 : 1;
          const r = await apiFetch(`/api/subscriptions/${id}`, {
            method: 'PUT',
            body: JSON.stringify({ enabled: next }),
          });
          if (r.ok && r.data.success) {
            toast(next ? '已启用规则' : '已暂停规则');
            reload();
          } else {
            toast(r.data.message || '切换失败', 'error');
          }
        });
      });

      box.querySelectorAll('[data-edit-sub]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const id = Number(btn.dataset.editSub);
          const found = subs.find((item) => item.id === id);
          if (found) openSubscriptionModal(found, reload);
        });
      });

      box.querySelectorAll('[data-del-sub]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const id = Number(btn.dataset.delSub);
          openConfirmModal({
            title: `删除订阅规则 #${id}`,
            description: '删除后该规则将不再参与新帖匹配，历史已推送流水记录仍会保留。',
            confirmText: '确认删除',
            danger: true,
            onConfirm: async () => {
              const r = await apiFetch(`/api/subscriptions/${id}`, { method: 'DELETE' });
              if (r.ok && r.data.success) {
                toast('订阅规则已删除');
                await reload();
                refreshGlobalHeaderStats();
              } else {
                toast(r.data.message || '删除失败', 'error');
              }
            },
          });
        });
      });
    };

    viewRoot.querySelector('#add-sub-btn').addEventListener('click', () => openSubscriptionModal(null, reload));
    reload();
  }

  async function renderStatisticsView(viewRoot) {
    viewRoot.innerHTML = `
      <div class="page-header">
        <div>
          <h1 class="page-title">统计分析</h1>
          <p class="page-subtitle">单遍扫描聚合统计、热度分布矩阵与关键词时段诊断</p>
        </div>
        <div class="page-actions">
          <div class="seg-control" id="stats-range-seg">
            <button type="button" class="seg-btn ${state.statsDays === 7 ? 'active' : ''}" data-days="7">近 7 天</button>
            <button type="button" class="seg-btn ${state.statsDays === 30 ? 'active' : ''}" data-days="30">近 30 天</button>
            <button type="button" class="seg-btn ${state.statsDays === 90 ? 'active' : ''}" data-days="90">近 90 天</button>
            <button type="button" class="seg-btn ${state.statsDays === 0 ? 'active' : ''}" data-days="0">全部历史</button>
          </div>
        </div>
      </div>
      <div class="grid-stack">
        <div id="analytics-kpi-slot"></div>
        <div class="grid-2">
          <div class="card">
            <div class="card-header">
              <div><h2 class="card-title">发帖与命中趋势</h2><div class="card-subtitle">点击图例可单独显隐曲线</div></div>
              <button type="button" class="btn btn-ghost btn-icon btn-sm" id="expand-trend-btn" title="全屏检视">${ICONS.expand}</button>
            </div>
            <div class="card-body" id="chart-trend-slot"></div>
          </div>
          <div class="card">
            <div class="card-header">
              <div><h2 class="card-title">版块分类占比</h2><div class="card-subtitle">悬停扇区或行条目联动高亮</div></div>
              <button type="button" class="btn btn-ghost btn-icon btn-sm" id="expand-donut-btn" title="全屏检视">${ICONS.expand}</button>
            </div>
            <div class="card-body" id="chart-donut-slot"></div>
          </div>
        </div>
        <div class="grid-2">
          <div class="card">
            <div class="card-header">
              <div><h2 class="card-title">每周发帖活跃热力图 (UTC+8)</h2><div class="card-subtitle" id="heatmap-peak-note">统计周一至周日 24 小时密度</div></div>
              <button type="button" class="btn btn-ghost btn-icon btn-sm" id="expand-heatmap-btn" title="全屏检视">${ICONS.expand}</button>
            </div>
            <div class="card-body" id="chart-heatmap-slot"></div>
          </div>
          <div class="card">
            <div class="card-header">
              <div><h2 class="card-title">高频发布作者 Top 10</h2><div class="card-subtitle">所选区间发帖量排行</div></div>
            </div>
            <div class="card-body" id="authors-rank-slot"></div>
          </div>
        </div>
        <div class="card">
          <div class="card-header">
            <div><h2 class="card-title">关键词时段与频次诊断</h2><div class="card-subtitle">输入任意产品名、商家或词组查看特定日期 24 小时分布</div></div>
          </div>
          <div class="card-body">
            <div class="filter-controls" style="margin-bottom:16px">
              <div class="search-box ${state.keywordQuery.q ? 'has-value' : ''}" id="kw-search-wrap">
                ${ICONS.search}
                <input id="kw-stat-input" class="input search-input" value="${esc(state.keywordQuery.q)}" placeholder="输入关键词，例如 DMIT 或 瓦工" />
                <button type="button" class="search-clear-btn" id="kw-search-clear" title="清除关键词">${ICONS.close}</button>
                <button type="button" class="search-mode-btn ${state.keywordQuery.mode === 'fuzzy' ? 'active' : ''}" id="kw-mode-btn">${state.keywordQuery.mode === 'fuzzy' ? '模糊' : '包含'}</button>
              </div>
              <input type="date" id="kw-stat-date" class="input select-inline" value="${esc(state.keywordQuery.date)}" />
              <button type="button" class="btn btn-primary" id="kw-stat-run-btn">分析分布</button>
            </div>
            <div id="kw-stat-result"></div>
          </div>
        </div>
        ${
          state.authenticated
            ? `<div class="grid-2">
                <div class="card">
                  <div class="card-header"><h2 class="card-title">订阅规则命中排行</h2></div>
                  <div class="table-wrap" id="rule-stats-slot"></div>
                </div>
                <div class="card">
                  <div class="card-header"><h2 class="card-title">RSS 采集质量概览</h2></div>
                  <div class="card-body" id="stats-quality-slot"></div>
                </div>
              </div>`
            : ''
        }
      </div>
    `;

    viewRoot.querySelectorAll('#stats-range-seg [data-days]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.statsDays = Number(btn.dataset.days);
        viewRoot.querySelectorAll('#stats-range-seg [data-days]').forEach((b) => b.classList.toggle('active', b === btn));
        loadCohort();
      });
    });

    async function loadCohort() {
      const res = await apiFetch(`/api/stats/analytics?days=${state.statsDays}`);
      if (!res.ok || !res.data.success) return;
      const data = res.data.data;
      state.lastAnalytics = data;
      const s = data.summary || {};

      viewRoot.querySelector('#analytics-kpi-slot').innerHTML = state.authenticated
        ? `<div class="metric-strip">
            <div class="metric-cell"><div class="metric-label">区间发帖</div><div class="metric-value tnum">${formatNum(s.totalPosts)}</div><div class="metric-hint">今日 +${formatNum(s.todayPosts)}</div></div>
            <div class="metric-cell"><div class="metric-label">规则命中</div><div class="metric-value tnum">${formatNum(s.matchedPosts)}</div><div class="metric-hint">可见 ${formatNum(s.visibleMatchedPosts)}</div></div>
            <div class="metric-cell"><div class="metric-label">综合命中率</div><div class="metric-value tnum">${s.matchRate ?? 0}%</div><div class="metric-hint">推送累计 ${formatNum(s.pushedPosts)}</div></div>
            <div class="metric-cell"><div class="metric-label">活跃作者 / 分类</div><div class="metric-value tnum">${formatNum(s.activeAuthors)} / ${formatNum(s.activeCategories)}</div><div class="metric-hint">单遍计算</div></div>
          </div>`
        : `<div class="metric-strip">
            <div class="metric-cell"><div class="metric-label">区间发帖</div><div class="metric-value tnum">${formatNum(s.totalPosts)}</div></div>
            <div class="metric-cell"><div class="metric-label">今日发帖</div><div class="metric-value tnum">${formatNum(s.todayPosts)}</div></div>
            <div class="metric-cell"><div class="metric-label">活跃分类</div><div class="metric-value tnum">${formatNum(s.activeCategories)}</div></div>
            <div class="metric-cell"><div class="metric-label">发帖作者数</div><div class="metric-value tnum">${formatNum(s.activeAuthors)}</div></div>
          </div>`;

      window.SeekFeedCharts.renderTrendChart(viewRoot.querySelector('#chart-trend-slot'), data.daily, {
        includePrivate: state.authenticated,
      });
      window.SeekFeedCharts.renderCategoryDonut(viewRoot.querySelector('#chart-donut-slot'), data.categories);
      window.SeekFeedCharts.renderHeatmap(viewRoot.querySelector('#chart-heatmap-slot'), data.heatmap);

      const wdNames = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];
      if (data.heatmap?.maxCell > 0) {
        viewRoot.querySelector('#heatmap-peak-note').textContent = `峰值：${wdNames[data.heatmap.peakWeekday]} ${String(data.heatmap.peakHour).padStart(2, '0')}:00（${data.heatmap.maxCell} 篇）`;
      }

      const authors = (data.authors || []).slice(0, 10);
      const maxAuthor = authors[0]?.count || 1;
      viewRoot.querySelector('#authors-rank-slot').innerHTML = authors.length
        ? `<div class="legend-list">${authors
            .map(
              (a, idx) => `
              <div class="legend-row" style="cursor:default">
                <span class="tnum" style="width:20px;color:var(--text-muted);font-weight:600">${idx + 1}</span>
                <span style="font-weight:600;color:var(--text-primary)">@${esc(a.creator)}</span>
                <span class="bar-track" style="width:110px"><span class="bar-fill" style="width:${Math.round((a.count / maxAuthor) * 100)}%;background:var(--accent)"></span></span>
                <span class="tnum" style="color:var(--text-secondary)">${a.count} 篇 (${a.share}%)</span>
              </div>`
            )
            .join('')}</div>`
        : '<div class="empty-state" style="padding:30px">暂无作者数据</div>';

      viewRoot.querySelector('#expand-trend-btn').onclick = () =>
        window.SeekFeedCharts.openFullscreenChart('发帖与命中趋势', (el) =>
          window.SeekFeedCharts.renderTrendChart(el, data.daily, { includePrivate: state.authenticated, height: 380 })
        );
      viewRoot.querySelector('#expand-donut-btn').onclick = () =>
        window.SeekFeedCharts.openFullscreenChart('版块分类占比', (el) =>
          window.SeekFeedCharts.renderCategoryDonut(el, data.categories)
        );
      viewRoot.querySelector('#expand-heatmap-btn').onclick = () =>
        window.SeekFeedCharts.openFullscreenChart('每周发帖活跃热力图 (UTC+8)', (el) =>
          window.SeekFeedCharts.renderHeatmap(el, data.heatmap)
        );

      if (state.authenticated && data.ruleStats) {
        const ruleBox = viewRoot.querySelector('#rule-stats-slot');
        ruleBox.innerHTML = data.ruleStats.length
          ? `<table class="data-table"><thead><tr><th>规则</th><th>状态</th><th class="num-col">总命中</th><th class="num-col">已推送</th></tr></thead><tbody>
              ${data.ruleStats
                .map(
                  (r) => `<tr><td>${esc(r.label)}</td><td>${r.enabled ? '<span class="pill pill-success">启用</span>' : '<span class="pill pill-neutral">暂停</span>'}</td><td class="num-col">${r.totalMatched}</td><td class="num-col">${r.pushed}</td></tr>`
                )
                .join('')}
            </tbody></table>`
          : '<div class="empty-state" style="padding:28px">暂无订阅规则统计</div>';
      }
    }

    async function runKeywordAnalysis() {
      const q = viewRoot.querySelector('#kw-stat-input').value.trim();
      const date = viewRoot.querySelector('#kw-stat-date').value;
      state.keywordQuery.q = q;
      state.keywordQuery.date = date;
      const box = viewRoot.querySelector('#kw-stat-result');
      if (!q) {
        box.innerHTML = '<div class="field-hint">请输入关键词后点击“分析分布”</div>';
        return;
      }
      const res = await apiFetch(
        `/api/stats/keywords?q=${encodeURIComponent(q)}&date=${encodeURIComponent(date)}&mode=${state.keywordQuery.mode}`
      );
      if (!res.ok || !res.data.success) {
        box.innerHTML = `<div class="field-hint">${esc(res.data.message || '查询失败')}</div>`;
        return;
      }
      const d = res.data.data;
      box.innerHTML = `
        <div style="display:flex;gap:10px;flex-wrap:wrap;margin-bottom:14px">
          <span class="pill pill-info tnum">近 30 天累计：${d.summary.totalMatches} 篇</span>
          <span class="pill pill-success tnum">${esc(d.date)} 命中：${d.summary.selectedDateMatches} 篇</span>
          <span class="pill pill-neutral tnum">当日峰值：${String(d.summary.peakHour).padStart(2, '0')}:00（${d.summary.peakHourCount} 篇）</span>
        </div>
        <div id="kw-hourly-svg"></div>
      `;
      window.SeekFeedCharts.renderHourlyBars(box.querySelector('#kw-hourly-svg'), d.hourly);
    }

    viewRoot.querySelector('#kw-mode-btn').addEventListener('click', (e) => {
      state.keywordQuery.mode = state.keywordQuery.mode === 'fuzzy' ? 'contains' : 'fuzzy';
      e.currentTarget.textContent = state.keywordQuery.mode === 'fuzzy' ? '模糊' : '包含';
      e.currentTarget.classList.toggle('active', state.keywordQuery.mode === 'fuzzy');
    });
    const kwWrap = viewRoot.querySelector('#kw-search-wrap');
    const kwInput = viewRoot.querySelector('#kw-stat-input');
    kwInput.addEventListener('input', () => {
      kwWrap?.classList.toggle('has-value', kwInput.value.trim().length > 0);
    });
    viewRoot.querySelector('#kw-search-clear')?.addEventListener('click', () => {
      kwInput.value = '';
      kwWrap?.classList.remove('has-value');
      state.keywordQuery.q = '';
      kwInput.focus();
      runKeywordAnalysis();
    });
    viewRoot.querySelector('#kw-stat-run-btn').addEventListener('click', runKeywordAnalysis);
    kwInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        runKeywordAnalysis();
      }
    });

    loadCohort();
    runKeywordAnalysis();

    if (state.authenticated) {
      apiFetch('/api/collection/quality').then((qRes) => {
        const slot = viewRoot.querySelector('#stats-quality-slot');
        if (!slot || !qRes.ok || !qRes.data.success) return;
        const w = qRes.data.data.windows;
        slot.innerHTML = `
          <div class="form-row-2">
            <div><div class="field-hint">近 24 小时成功率</div><div class="metric-value tnum" style="font-size:20px">${w.last24h.successRate}%</div><div class="field-hint">执行 ${w.last24h.totalRuns} 次 · 304 省流 ${w.last24h.notModifiedRuns} 次</div></div>
            <div><div class="field-hint">24h 平均耗时</div><div class="metric-value tnum" style="font-size:20px">${w.last24h.avgDurationMs} ms</div><div class="field-hint">7 日新增 ${w.last7d.totalInserted} 篇</div></div>
          </div>
        `;
      });
    }
  }

  async function renderRssSettingsView(viewRoot) {
    if (!state.authenticated) {
      renderAuthRequiredView(viewRoot, 'RSS 采集配置');
      return;
    }
    const [cfgRes, qualRes] = await Promise.all([apiFetch('/api/config'), apiFetch('/api/collection/quality')]);
    const cfg = cfgRes.data?.data || {};
    const qual = qualRes.data?.data || { windows: { last24h: {} }, recentRuns: [] };

    viewRoot.innerHTML = `
      <div class="page-header">
        <div><h1 class="page-title">RSS 采集配置</h1><p class="page-subtitle">配置论坛 RSS 地址、条件请求间隔、代理与全局匹配策略</p></div>
        <div class="page-actions">
          <button type="button" class="btn btn-secondary btn-refresh" id="rss-trigger-now-btn">${ICONS.refresh}<span>立即抓取一次</span></button>
        </div>
      </div>
      <div class="settings-grid">
        <div class="card">
          <div class="card-header"><h2 class="card-title">源站与匹配参数</h2></div>
          <form id="rss-cfg-form" class="card-body form-grid">
            <div class="field">
              <label class="field-label" for="rss-url-input">RSS 订阅地址</label>
              <input id="rss-url-input" name="rss_url" class="input" value="${esc(cfg.rss_url || 'https://rss.nodeseek.com/')}" required />
            </div>
            <div class="field">
              <label class="field-label" for="rss-interval-input">轮询间隔（秒，10–3600）</label>
              <input id="rss-interval-input" name="rss_interval_seconds" type="number" min="10" max="3600" class="input tnum" value="${esc(cfg.rss_interval_seconds || 60)}" required />
              <div class="preset-chips" style="margin-top:4px">
                ${[30, 60, 120, 300]
                  .map((s) => `<button type="button" class="chip-btn ${Number(cfg.rss_interval_seconds) === s ? 'active' : ''}" data-preset-sec="${s}">${s} 秒</button>`)
                  .join('')}
              </div>
            </div>
            <div class="field">
              <label class="field-label" for="rss-proxy-input">代理地址（可选，留空直连）</label>
              <input id="rss-proxy-input" name="rss_proxy" class="input" value="${esc(cfg.rss_proxy || '')}" placeholder="例如 http://127.0.0.1:7890 或反向代理前缀" />
            </div>
            <div class="setting-switch-row">
              <div><div class="field-label">仅匹配标题</div><div class="field-hint">开启后只扫描帖子标题，不扫描正文摘要，降低误报</div></div>
              <button type="button" class="switch ${cfg.only_title ? 'on' : ''}" id="sw-only-title"><span class="switch-thumb"></span></button>
            </div>
            <div class="setting-switch-row">
              <div><div class="field-label">暂停全部推送</div><div class="field-hint">开启后仍继续采集与标记命中，但暂不向 Telegram 发消息</div></div>
              <button type="button" class="switch ${cfg.stop_push ? 'on' : ''}" id="sw-stop-push"><span class="switch-thumb"></span></button>
            </div>
            <div style="display:flex;justify-content:flex-end">
              <button type="submit" class="btn btn-primary" id="rss-save-btn">保存 RSS 配置</button>
            </div>
          </form>
        </div>
        <div class="card">
          <div class="card-header"><h2 class="card-title">近 24 小时采集指标</h2></div>
          <div class="card-body form-grid">
            <div class="form-row-2">
              <div><div class="field-hint">成功率</div><div class="metric-value tnum">${qual.windows?.last24h?.successRate ?? 100}%</div></div>
              <div><div class="field-hint">平均耗时</div><div class="metric-value tnum">${qual.windows?.last24h?.avgDurationMs ?? 0} ms</div></div>
            </div>
            <div class="field-hint tnum">近 24h 采集 ${qual.windows?.last24h?.totalRuns ?? 0} 次 · 304 跳过 ${qual.windows?.last24h?.notModifiedRuns ?? 0} 次 · 新增 ${qual.windows?.last24h?.totalInserted ?? 0} 条</div>
          </div>
        </div>
      </div>
      <div class="card" style="margin-top:20px">
        <div class="card-header"><h2 class="card-title">最近采集记录</h2></div>
        <div class="table-wrap">
          <table class="data-table">
            <thead><tr><th>时间</th><th>状态</th><th class="num-col">HTTP</th><th class="num-col">接收</th><th class="num-col">新增</th><th class="num-col">更新</th><th class="num-col">耗时</th></tr></thead>
            <tbody>
              ${(qual.recentRuns || []).length
                ? qual.recentRuns
                    .map(
                      (r) => `
                    <tr>
                      <td class="tnum">${esc(formatTime(r.started_at))}</td>
                      <td>${r.status === 'ok' ? '<span class="pill pill-success">成功</span>' : r.status === 'not_modified' ? '<span class="pill pill-info">304 无变更</span>' : `<span class="pill pill-danger">${esc(r.error_code || '错误')}</span>`}</td>
                      <td class="num-col">${r.http_status ?? '—'}</td>
                      <td class="num-col">${r.received}</td>
                      <td class="num-col">${r.inserted}</td>
                      <td class="num-col">${r.updated}</td>
                      <td class="num-col">${r.duration_ms} ms</td>
                    </tr>`
                    )
                    .join('')
                : '<tr><td colspan="7" style="text-align:center;color:var(--text-muted);padding:24px">暂无采集日志</td></tr>'}
            </tbody>
          </table>
        </div>
      </div>
    `;

    let onlyTitle = cfg.only_title ? 1 : 0;
    let stopPush = cfg.stop_push ? 1 : 0;
    viewRoot.querySelector('#sw-only-title').addEventListener('click', (e) => {
      onlyTitle = onlyTitle ? 0 : 1;
      e.currentTarget.classList.toggle('on', onlyTitle === 1);
    });
    viewRoot.querySelector('#sw-stop-push').addEventListener('click', (e) => {
      stopPush = stopPush ? 0 : 1;
      e.currentTarget.classList.toggle('on', stopPush === 1);
    });
    viewRoot.querySelectorAll('[data-preset-sec]').forEach((btn) => {
      btn.addEventListener('click', () => {
        viewRoot.querySelector('#rss-interval-input').value = btn.dataset.presetSec;
        viewRoot.querySelectorAll('[data-preset-sec]').forEach((b) => b.classList.toggle('active', b === btn));
      });
    });
    viewRoot.querySelector('#rss-cfg-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const f = e.target;
      const res = await apiFetch('/api/config', {
        method: 'PUT',
        body: JSON.stringify({
          rss_url: f.rss_url.value.trim(),
          rss_interval_seconds: Number(f.rss_interval_seconds.value),
          rss_proxy: f.rss_proxy.value.trim(),
          only_title: onlyTitle,
          stop_push: stopPush,
        }),
      });
      if (res.ok && res.data.success) {
        toast('RSS 采集配置已保存', 'success');
        await refreshGlobalHeaderStats();
      } else {
        toast(res.data.message || '保存失败', 'error');
      }
    });
    viewRoot.querySelector('#rss-trigger-now-btn').addEventListener('click', (e) => {
      runWithSpin(e.currentTarget, async () => {
        const res = await apiFetch('/api/rss/refresh', { method: 'POST' });
        if (res.ok && res.data.success) {
          toast('已完成一轮立即采集', 'success');
          renderRssSettingsView(viewRoot);
        } else {
          toast(res.data.message || '采集失败', 'error');
        }
      });
    });
  }

  async function renderTelegramSettingsView(viewRoot) {
    if (!state.authenticated) {
      renderAuthRequiredView(viewRoot, 'Telegram 推送');
      return;
    }
    const [cfgRes, tgRes] = await Promise.all([apiFetch('/api/config'), apiFetch('/telegram/status')]);
    const cfg = cfgRes.data?.data || {};
    const tg = tgRes.data?.data || {};
    const currentMode = tg.telegram_mode || 'disabled';

    viewRoot.innerHTML = `
      <div class="page-header">
        <div><h1 class="page-title">Telegram 推送</h1><p class="page-subtitle">内置零依赖原生 Bot 客户端，支持内网长轮询 Polling 与 HTTPS Webhook 双模式</p></div>
        <div class="page-actions">
          <button type="button" class="btn btn-secondary" id="tg-test-push-btn">${ICONS.send}<span>发送测试消息</span></button>
        </div>
      </div>
      <div class="settings-grid">
        <div class="card">
          <div class="card-header">
            <h2 class="card-title">机器人与接收配置</h2>
            <span class="pill ${currentMode === 'disabled' ? 'pill-neutral' : 'pill-success'}">${currentMode === 'polling' ? '长轮询运行中' : currentMode === 'webhook' ? 'Webhook 已接入' : '未启用'}</span>
          </div>
          <div class="card-body form-grid">
            <div class="field">
              <label class="field-label">工作模式</label>
              <div class="seg-control" id="tg-mode-seg">
                <button type="button" class="seg-btn ${currentMode === 'disabled' ? 'active' : ''}" data-tg-mode="disabled">已停用</button>
                <button type="button" class="seg-btn ${currentMode === 'polling' ? 'active' : ''}" data-tg-mode="polling">长轮询 (Polling)</button>
                <button type="button" class="seg-btn ${currentMode === 'webhook' ? 'active' : ''}" data-tg-mode="webhook">Webhook</button>
              </div>
            </div>
            <div class="field">
              <label class="field-label" for="tg-token-input">Bot Token</label>
              <div style="display:flex;gap:8px">
                <input id="tg-token-input" class="input" type="password" placeholder="${cfg.has_bot_token ? `已保存 (${esc(cfg.bot_token_masked)})，留空保持不变` : '例如 123456789:ABCdef...'}" />
                <button type="button" class="btn btn-secondary" id="tg-verify-btn">验证 Token</button>
              </div>
            </div>
            <div class="form-row-2">
              <div class="field">
                <label class="field-label" for="tg-chatid-input">接收 Chat ID</label>
                <input id="tg-chatid-input" class="input tnum" value="${esc(cfg.chat_id || '')}" placeholder="在 Bot 私聊发送 /start 获取" />
              </div>
              <div class="field">
                <label class="field-label" for="tg-username-input">授权用户名（可选）</label>
                <input id="tg-username-input" class="input" value="${esc(cfg.bound_user_username || '')}" placeholder="不含 @ 符号" />
              </div>
            </div>
            <div class="field" id="webhook-url-field" style="display:${currentMode === 'webhook' ? 'flex' : 'none'}">
              <label class="field-label" for="tg-webhook-input">公网 Webhook 回调地址</label>
              <input id="tg-webhook-input" class="input" value="${esc(tg.suggested_webhook_url || '')}" />
            </div>
            <div style="display:flex;gap:10px;justify-content:flex-end;flex-wrap:wrap">
              <button type="button" class="btn btn-secondary" id="tg-save-bind-btn">保存绑定参数</button>
              <button type="button" class="btn btn-primary" id="tg-apply-mode-btn">应用当前运行模式</button>
            </div>
          </div>
        </div>
        <div class="card">
          <div class="card-header"><h2 class="card-title">支持的 Bot 指令</h2></div>
          <div class="card-body" style="font-size:13.5px;color:var(--text-secondary);display:grid;gap:8px">
            <div><code>/start</code> — 绑定状态与获取当前 Chat ID</div>
            <div><code>/status</code> — 查看收录数、待推队列与推送开关</div>
            <div><code>/recent [N]</code> — 查看最新 N 条社区帖子</div>
            <div><code>/sub 词1 [词2] [词3]</code> — 直接新增关键词订阅</div>
            <div><code>/list</code> / <code>/toggle &lt;id&gt;</code> / <code>/del &lt;id&gt;</code> — 规则管理</div>
            <div><code>/search 关键词</code> — 检索已收录帖子</div>
            <div><code>/stop</code> / <code>/resume</code> — 一键暂停或恢复推送</div>
          </div>
        </div>
      </div>
    `;

    let selectedMode = currentMode;
    viewRoot.querySelectorAll('[data-tg-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        selectedMode = btn.dataset.tgMode;
        viewRoot.querySelectorAll('[data-tg-mode]').forEach((b) => b.classList.toggle('active', b === btn));
        viewRoot.querySelector('#webhook-url-field').style.display = selectedMode === 'webhook' ? 'flex' : 'none';
      });
    });

    const saveBaseBindings = async () => {
      const tokenVal = viewRoot.querySelector('#tg-token-input').value.trim();
      const payload = {
        chat_id: viewRoot.querySelector('#tg-chatid-input').value.trim(),
        bound_user_username: viewRoot.querySelector('#tg-username-input').value.trim(),
      };
      if (tokenVal) payload.bot_token = tokenVal;
      return apiFetch('/api/config', { method: 'PUT', body: JSON.stringify(payload) });
    };

    viewRoot.querySelector('#tg-verify-btn').addEventListener('click', async () => {
      const tokenVal = viewRoot.querySelector('#tg-token-input').value.trim();
      const res = await apiFetch('/telegram/verify', {
        method: 'POST',
        body: JSON.stringify(tokenVal ? { bot_token: tokenVal } : {}),
      });
      toast(res.data.message || (res.ok ? '验证成功' : '验证失败'), res.ok ? 'success' : 'error');
    });

    viewRoot.querySelector('#tg-save-bind-btn').addEventListener('click', async () => {
      const res = await saveBaseBindings();
      toast(res.data.message || '绑定已保存', res.ok ? 'success' : 'error');
    });

    viewRoot.querySelector('#tg-apply-mode-btn').addEventListener('click', async () => {
      await saveBaseBindings();
      const tokenVal = viewRoot.querySelector('#tg-token-input').value.trim();
      let res;
      if (selectedMode === 'disabled') {
        res = await apiFetch('/telegram/disable', { method: 'POST' });
      } else if (selectedMode === 'polling') {
        res = await apiFetch('/telegram/setup-polling', {
          method: 'POST',
          body: JSON.stringify(tokenVal ? { bot_token: tokenVal } : {}),
        });
      } else {
        const webhookUrl = viewRoot.querySelector('#tg-webhook-input').value.trim();
        res = await apiFetch('/telegram/setup-webhook', {
          method: 'POST',
          body: JSON.stringify({ ...(tokenVal ? { bot_token: tokenVal } : {}), webhook_url: webhookUrl }),
        });
      }
      toast(res.data.message || (res.ok ? '已更新模式' : '切换失败'), res.ok ? 'success' : 'error');
      if (res.ok) renderTelegramSettingsView(viewRoot);
    });

    viewRoot.querySelector('#tg-test-push-btn').addEventListener('click', async () => {
      const res = await apiFetch('/telegram/test-push', { method: 'POST' });
      toast(res.data.message || (res.ok ? '已发送测试消息' : '发送失败'), res.ok ? 'success' : 'error');
    });
  }

  async function cropAvatarTo256Png(file) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      const url = URL.createObjectURL(file);
      img.onload = () => {
        URL.revokeObjectURL(url);
        const side = Math.min(img.width, img.height);
        const sx = Math.floor((img.width - side) / 2);
        const sy = Math.floor((img.height - side) / 2);
        const canvas = document.createElement('canvas');
        canvas.width = 256;
        canvas.height = 256;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, sx, sy, side, side, 0, 0, 256, 256);
        resolve(canvas.toDataURL('image/png'));
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error('无法读取该图片文件'));
      };
      img.src = url;
    });
  }

  async function renderAccountSettingsView(viewRoot) {
    if (!state.authenticated) {
      renderAuthRequiredView(viewRoot, '账号与安全');
      return;
    }
    const sessRes = await apiFetch('/auth/session-config');
    const expiryHours = sessRes.data?.data?.sessionExpiryHours || 168;
    const initial = (state.user?.username || 'A').slice(0, 1).toUpperCase();

    viewRoot.innerHTML = `
      <div class="page-header">
        <div><h1 class="page-title">账号与安全</h1><p class="page-subtitle">管理管理员头像、登录凭据与浏览器会话有效期</p></div>
      </div>
      <div class="settings-grid">
        <div class="grid-stack">
          <div class="card">
            <div class="card-header"><h2 class="card-title">个人头像</h2></div>
            <div class="card-body" style="display:flex;align-items:center;gap:20px;flex-wrap:wrap">
              <div class="avatar-circle" style="width:68px;height:68px;font-size:24px" id="acc-avatar-preview">
                ${state.user?.avatarUrl ? `<img src="${esc(state.user.avatarUrl)}" alt="头像" />` : `<span>${esc(initial)}</span>`}
              </div>
              <div style="display:flex;flex-direction:column;gap:8px">
                <div style="display:flex;gap:8px;flex-wrap:wrap">
                  <label class="btn btn-secondary btn-sm" style="cursor:pointer">
                    ${ICONS.camera}<span>上传新头像</span>
                    <input type="file" id="avatar-file-input" accept="image/png,image/jpeg,image/webp,image/gif" style="display:none" />
                  </label>
                  ${state.user?.avatarUrl ? `<button type="button" class="btn btn-danger-outline btn-sm" id="avatar-clear-btn">恢复默认</button>` : ''}
                </div>
                <div class="field-hint">前端自动居中裁切为 256×256 PNG，不上传原图至服务器。</div>
              </div>
            </div>
          </div>
          <div class="card">
            <div class="card-header"><h2 class="card-title">修改用户名与密码</h2></div>
            <form id="cred-form" class="card-body form-grid">
              <div class="field">
                <label class="field-label">当前密码</label>
                <input name="currentPassword" type="password" class="input" required autocomplete="current-password" />
              </div>
              <div class="form-row-2">
                <div class="field">
                  <label class="field-label">新用户名（可选）</label>
                  <input name="newUsername" class="input" value="${esc(state.user?.username || '')}" />
                </div>
                <div class="field">
                  <label class="field-label">新密码（可选，至少 6 位）</label>
                  <input name="newPassword" type="password" class="input" minlength="6" autocomplete="new-password" />
                </div>
              </div>
              <div class="field">
                <label class="field-label">确认新密码</label>
                <input name="confirmPassword" type="password" class="input" minlength="6" autocomplete="new-password" />
              </div>
              <div style="display:flex;justify-content:flex-end">
                <button type="submit" class="btn btn-primary">更新安全凭据</button>
              </div>
            </form>
          </div>
        </div>
        <div class="card">
          <div class="card-header"><h2 class="card-title">会话有效期策略</h2></div>
          <div class="card-body form-grid">
            <div class="field">
              <label class="field-label" for="sess-hours-input">会话超时时长（小时）</label>
              <input id="sess-hours-input" type="number" min="1" max="8760" class="input tnum" value="${esc(expiryHours)}" />
              <div class="preset-chips" style="margin-top:6px">
                ${[
                  [24, '24 小时'],
                  [168, '7 天'],
                  [720, '30 天'],
                ]
                  .map(([h, lbl]) => `<button type="button" class="chip-btn ${Number(expiryHours) === h ? 'active' : ''}" data-sess-h="${h}">${lbl}</button>`)
                  .join('')}
              </div>
            </div>
            <button type="button" class="btn btn-primary" id="save-sess-btn">保存会话策略</button>
          </div>
        </div>
      </div>
    `;

    viewRoot.querySelector('#avatar-file-input').addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      try {
        const dataUrl = await cropAvatarTo256Png(file);
        const res = await apiFetch('/auth/avatar', { method: 'POST', body: JSON.stringify({ avatar: dataUrl }) });
        if (res.ok && res.data.success) {
          await syncAuthStatus();
          toast('头像已更新', 'success');
          renderApp();
        } else {
          toast(res.data.message || '头像更新失败', 'error');
        }
      } catch (err) {
        toast(err.message || '图片处理失败', 'error');
      }
    });

    viewRoot.querySelector('#avatar-clear-btn')?.addEventListener('click', async () => {
      const res = await apiFetch('/auth/avatar', { method: 'POST', body: JSON.stringify({ avatar: null }) });
      if (res.ok && res.data.success) {
        await syncAuthStatus();
        toast('已清除自定义头像');
        renderApp();
      }
    });

    viewRoot.querySelector('#cred-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const f = e.target;
      const body = { currentPassword: f.currentPassword.value };
      const u = f.newUsername.value.trim();
      if (u && u !== state.user?.username) body.newUsername = u;
      if (f.newPassword.value) {
        body.newPassword = f.newPassword.value;
        body.confirmPassword = f.confirmPassword.value;
      }
      if (!body.newUsername && !body.newPassword) {
        toast('未检测到凭据变更');
        return;
      }
      const res = await apiFetch('/auth/credentials', { method: 'PUT', body: JSON.stringify(body) });
      if (res.ok && res.data.success) {
        await syncAuthStatus();
        toast('凭据已更新，其他设备会话已自动注销', 'success');
        f.reset();
        renderApp();
      } else {
        toast(res.data.message || '更新失败', 'error');
      }
    });

    viewRoot.querySelectorAll('[data-sess-h]').forEach((btn) => {
      btn.addEventListener('click', () => {
        viewRoot.querySelector('#sess-hours-input').value = btn.dataset.sessH;
        viewRoot.querySelectorAll('[data-sess-h]').forEach((b) => b.classList.toggle('active', b === btn));
      });
    });

    viewRoot.querySelector('#save-sess-btn').addEventListener('click', async () => {
      const hours = Number(viewRoot.querySelector('#sess-hours-input').value);
      const res = await apiFetch('/auth/session-config', {
        method: 'PUT',
        body: JSON.stringify({ sessionExpiryHours: hours }),
      });
      toast(res.data.message || (res.ok ? '已保存' : '保存失败'), res.ok ? 'success' : 'error');
    });
  }

  async function refreshGlobalHeaderStats() {
    const [rssRes, statsRes] = await Promise.all([apiFetch('/api/rss/status'), apiFetch('/api/stats')]);
    if (rssRes.ok && rssRes.data.success) state.rssStatus = rssRes.data.data;
    if (statsRes.ok && statsRes.data.success) state.stats = statsRes.data.data;
  }

  async function renderApp() {
    const appRoot = document.getElementById('app');
    if (!appRoot) return;

    if (!state.initialized || state.route === '/init') {
      if (!state.initialized) {
        renderInitPage(appRoot);
        return;
      }
      state.route = '/posts';
      window.history.replaceState({}, '', '/posts');
    }

    if (state.authenticated && state.subsCache.length === 0) {
      const sRes = await apiFetch('/api/subscriptions');
      if (sRes.ok && sRes.data.success) state.subsCache = sRes.data.data || [];
    }

    await refreshGlobalHeaderStats();
    const viewRoot = renderShellLayout(appRoot);

    switch (state.route) {
      case '/posts':
        renderPostListView(viewRoot, false);
        break;
      case '/matched':
        if (!state.authenticated) renderAuthRequiredView(viewRoot, '命中订阅');
        else renderPostListView(viewRoot, true);
        break;
      case '/subscriptions':
        renderSubscriptionsView(viewRoot);
        break;
      case '/statistics':
        renderStatisticsView(viewRoot);
        break;
      case '/settings/rss':
        renderRssSettingsView(viewRoot);
        break;
      case '/settings/telegram':
        renderTelegramSettingsView(viewRoot);
        break;
      case '/settings/account':
        renderAccountSettingsView(viewRoot);
        break;
      default:
        renderPostListView(viewRoot, false);
    }
  }

  // 30s 可见性感知自动静默刷新
  function startBackgroundRefresh() {
    if (state.backgroundTimer) clearInterval(state.backgroundTimer);
    state.backgroundTimer = setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      if (document.querySelector('.modal-backdrop')) return;
      if (state.route === '/posts' || state.route === '/matched') {
        const viewRoot = document.getElementById('view-root');
        if (viewRoot) loadPostsData(viewRoot, state.route === '/matched');
      }
    }, 30000);
  }

  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('/sw.js').catch(() => undefined);
    });
  }

  applyTheme(state.themeMode);
  renderApp();
  startBackgroundRefresh();
})();
