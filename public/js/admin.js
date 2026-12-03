(function () {
  'use strict';

  const S = window.GALA;
  const TOKEN_KEY = 'coffee_gala_admin_token';
  const ACTIVE_EVENT_KEY = 'coffee_gala_active_event';
  const PAGE_SIZE = 20;
  const VALID_VIEWS = ['overview', 'checkin', 'prizes', 'draw', 'settings'];
  const VIEW_LABELS = {
    overview: '活动总览',
    checkin: '签到台',
    prizes: '奖品与轮次',
    draw: '抽奖现场',
    settings: '系统设置',
  };

  const state = {
    token: null,
    events: [],
    event: null,
    system: null,
    view: 'overview',
    activeEventId: null,
    participantQuery: '',
    participantPage: 1,
    selectedRoundId: null,
    modalOpen: false,
    drawInProgress: false,
    drawPhase: 'idle',
    drawTimer: null,
    stream: null,
    isDefaultPassword: false,
    musicOn: true,
    lastFocus: null,
    suppressHash: false,
  };

  const el = {
    loginView: document.getElementById('loginView'),
    appView: document.getElementById('appView'),
    loginForm: document.getElementById('loginForm'),
    loginError: document.getElementById('loginError'),
    password: document.getElementById('adminPassword'),
    passwordToggle: document.getElementById('passwordToggle'),
    loginButton: document.getElementById('loginButton'),
    content: document.getElementById('adminContent'),
    eventSelect: document.getElementById('eventSelect'),
    sidebar: document.getElementById('adminSidebar'),
    sidebarScrim: document.getElementById('sidebarScrim'),
    sidebarClose: document.getElementById('sidebarClose'),
    mobileMenu: document.getElementById('mobileMenu'),
    sidebarEventName: document.getElementById('sidebarEventName'),
    sidebarEventMeta: document.getElementById('sidebarEventMeta'),
    topbarStatus: document.getElementById('topbarStatus'),
    topbarQrToggle: document.getElementById('topbarQrToggle'),
    topbarScreenQrToggle: document.getElementById('topbarScreenQrToggle'),
    topbarQrState: document.getElementById('topbarQrState'),
    passwordWarning: document.getElementById('passwordWarning'),
    topbarLogout: document.getElementById('topbarLogout'),
    sidebarLogout: document.getElementById('logoutButton'),
    drawOverlay: document.getElementById('drawOverlay'),
    drawClose: document.getElementById('drawClose'),
    drawTitle: document.getElementById('drawTitle'),
    drawPrizeLine: document.getElementById('drawPrizeLine'),
    drawRoller: document.getElementById('drawRoller'),
    drawNameRiver: document.getElementById('drawNameRiver'),
    drawControls: document.getElementById('drawControls'),
    drawAfter: document.getElementById('drawAfter'),
    drawNextBtn: document.getElementById('drawNextBtn'),
    drawAnotherBtn: document.getElementById('drawAnotherBtn'),
    drawScreenLink: document.getElementById('drawScreenLink'),
    drawFinish: document.getElementById('drawFinishBtn'),
    drawStart: document.getElementById('startDrawBtn'),
    drawHint: document.getElementById('drawHint'),
    drawError: document.getElementById('drawError'),
    drawMetaKicker: document.getElementById('drawMetaKicker'),
    drawMetaCount: document.getElementById('drawMetaCount'),
    drawStageLabel: document.getElementById('drawStageLabel'),
    drawMusic: document.getElementById('drawMusic'),
    drawCue: document.getElementById('drawCue'),
    winnerCheer: document.getElementById('winnerCheer'),
    drawSoundButton: document.getElementById('drawSoundButton'),
    drawSoundText: document.getElementById('drawSoundText'),
    modalBackdrop: document.getElementById('modalBackdrop'),
    modalHost: document.getElementById('modalHost'),
  };

  /* ------------------------------------------------------------------ */
  /* Small utilities                                                     */
  /* ------------------------------------------------------------------ */

  const esc = (value) => S.escapeHtml(value);

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  function wait(ms) {
    return new Promise((resolve) => window.setTimeout(resolve, ms));
  }

  function randomItem(items) {
    if (!items.length) return null;
    return items[Math.floor(Math.random() * items.length)];
  }

  function localDateTimeValue(date = new Date()) {
    const d = new Date(date);
    if (Number.isNaN(d.getTime())) return '';
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  function defaultEventDate() {
    const date = new Date();
    date.setDate(date.getDate() + 7);
    date.setHours(18, 30, 0, 0);
    return localDateTimeValue(date);
  }

  function getViewFromHash() {
    const match = window.location.hash.match(/^#\/([a-z-]+)/);
    return match && VALID_VIEWS.includes(match[1]) ? match[1] : null;
  }

  function statusPill(status, dark = false) {
    const meta = S.statusMeta(status);
    if (dark) return `<span class="pill pill-dark"><span class="dot"></span>${esc(meta.label)}</span>`;
    return `<span class="pill ${meta.className}"><span class="dot"></span>${esc(meta.label)}</span>`;
  }

  function scrollToTop() {
    window.scrollTo({ top: 0, behavior: S.prefersReducedMotion() ? 'auto' : 'smooth' });
  }

  function progressPercent(part, total) {
    if (!total) return 0;
    return clamp(Math.round((Number(part) / Number(total)) * 100), 0, 100);
  }

  const ROUND_MODE_LABELS = {
    all: '同时抽取',
    'one-by-one': '逐位抽取',
  };

  const THEME_OPTIONS = [
  {
    id: 'classic',
    name: '暖咖经典',
    description: '奶油 · 咖啡 · 暖金',
    colors: ['#f4ecdf', '#241813', '#b98548'],
  },
  {
    id: 'crimson',
    name: '赤霞',
    description: '米白 · 中国红 · 鎏金',
    colors: ['#f5e8da', '#2a0e0f', '#9d302d'],
  },
  {
    id: 'jade',
    name: '青黛',
    description: '月白 · 松柏绿 · 黄铜',
    colors: ['#eef1e7', '#10231b', '#2f5d4a'],
  },
  {
    id: 'midnight',
    name: '午夜',
    description: '雾白 · 深海蓝 · 香槟金',
    colors: ['#e9eef1', '#0d1a24', '#345b78'],
  },
];

function themeOptions(selected = 'classic') {
  return `
    <div class="theme-picker">
      ${THEME_OPTIONS.map(
        (theme) => `
        <label class="theme-option">
          <input type="radio" name="theme" value="${theme.id}" ${theme.id === selected ? 'checked' : ''}>
          <span class="theme-swatch" aria-hidden="true">
            ${theme.colors.map((color) => `<i style="background:${color}"></i>`).join('')}
          </span>
          <span class="theme-option-copy">
            <strong>${theme.name}</strong>
            <small>${theme.description}</small>
          </span>
        </label>`
      ).join('')}
    </div>`;
}

const AUDIO_KIND_META = {
    background: {
      title: '背景音乐',
      description: '抽奖舞台与大屏循环播放，营造现场氛围',
      urlKey: 'backgroundMusic',
      customKey: 'backgroundMusic',
      enabledKey: 'backgroundEnabled',
      defaultName: 'draw-music.wav',
      icon: '♫',
    },
    draw: {
      title: '抽奖提示音',
      description: '第一次点击开始抽奖时播放；关闭后滚动与停止提示音也会静音',
      urlKey: 'drawSound',
      customKey: 'drawSound',
      enabledKey: 'drawEnabled',
      defaultName: 'draw-cue.wav',
      icon: '◌',
    },
    win: {
      title: '中奖音效',
      description: '停止抽奖、揭晓姓名时播放掌声与恭喜音效',
      urlKey: 'winSound',
      customKey: 'winSound',
      enabledKey: 'winEnabled',
      defaultName: 'winner-cheer.wav',
      icon: '✦',
    },
  };

  function roundModeLabel(round) {
    return ROUND_MODE_LABELS[round?.mode] || ROUND_MODE_LABELS.all;
  }

  function lockBody() {
    if (state.modalOpen || !el.drawOverlay.hidden) document.body.classList.add('no-scroll');
    else document.body.classList.remove('no-scroll');
  }

  /* ------------------------------------------------------------------ */
  /* API                                                                 */
  /* ------------------------------------------------------------------ */

  async function adminApi(path, options = {}) {
    try {
      return await S.api(path, {
        ...options,
        headers: {
          Authorization: `Bearer ${state.token}`,
          ...(options.headers || {}),
        },
      });
    } catch (error) {
      if (error.status === 401) {
        signOut('登录已过期，请重新登录');
      }
      throw error;
    }
  }

  /* ------------------------------------------------------------------ */
  /* Auth / boot                                                         */
  /* ------------------------------------------------------------------ */

  function showLogin() {
    el.loginView.hidden = false;
    el.appView.hidden = true;
    document.body.classList.remove('no-scroll');
    window.setTimeout(() => el.password && el.password.focus(), 80);
  }

  function showApp() {
    el.loginView.hidden = true;
    el.appView.hidden = false;
  }

  function signOut(message = '') {
    if (state.stream) {
      state.stream.close();
      state.stream = null;
    }
    state.token = null;
    state.event = null;
    state.events = [];
    state.activeEventId = null;
    window.localStorage.removeItem(TOKEN_KEY);
    closeModal(true);
    if (!el.drawOverlay.hidden) {
      el.drawOverlay.hidden = true;
      state.drawInProgress = false;
      state.drawPhase = 'idle';
      clearInterval(state.drawTimer);
      clearNameRiver();
      stopDrawMusic();
      try {
        el.drawCue.pause();
        el.winnerCheer.pause();
      } catch {
        /* Ignore. */
      }
    }
    showLogin();
    if (message) S.toast(message, 'error');
  }

  async function handleLogin(event) {
    event.preventDefault();
    if (el.loginError) el.loginError.hidden = true;
    const password = el.password.value;
    if (!password) {
      el.loginError.textContent = '请输入管理密码';
      el.loginError.hidden = false;
      el.password.focus();
      return;
    }
    S.setButtonLoading(el.loginButton, true, '正在进入…');
    try {
      const data = await S.api('/api/admin/login', { method: 'POST', body: { password } });
      state.token = data.token;
      state.isDefaultPassword = Boolean(data.isDefaultPassword);
      window.localStorage.setItem(TOKEN_KEY, data.token);
      el.password.value = '';
      await bootWorkspace();
      S.toast('欢迎回来，控制台已就绪', 'success');
    } catch (error) {
      el.loginError.textContent = error.message || '登录失败，请重试';
      el.loginError.hidden = false;
    } finally {
      S.setButtonLoading(el.loginButton, false);
    }
  }

  async function bootWorkspace() {
    const [eventsData, systemData] = await Promise.all([
      adminApi('/api/admin/events'),
      adminApi('/api/admin/system'),
    ]);
    state.events = eventsData.events || [];
    state.system = systemData.system || {};
    state.isDefaultPassword = Boolean(state.system.isDefaultPassword);
    showApp();
    updatePasswordWarning();
    populateEventSelect();

    const storedId = window.localStorage.getItem(ACTIVE_EVENT_KEY);
    const candidate =
      state.events.find((item) => item.id === storedId)?.id ||
      state.events.find((item) => item.id === state.activeEventId)?.id ||
      state.events[0]?.id ||
      null;

    if (candidate) {
      await selectEvent(candidate, { render: false, subscribe: true });
    } else {
      state.activeEventId = null;
      state.event = null;
      updateChrome();
    }

    const initialView = getViewFromHash() || 'overview';
    state.view = initialView;
    updateNav();
    renderView(initialView, { skipHash: true });
  }

  let bootStarted = false;

  async function boot() {
    if (bootStarted) return;
    bootStarted = true;
    bindGlobalEvents();
    try {
      state.musicOn = window.localStorage.getItem('coffee_gala_sound_on') !== '0';
    } catch {
      state.musicOn = true;
    }
    updateSoundButton();
    const token = window.localStorage.getItem(TOKEN_KEY);
    if (!token) {
      showLogin();
      return;
    }
    state.token = token;
    try {
      const me = await adminApi('/api/admin/me');
      state.isDefaultPassword = Boolean(me.isDefaultPassword);
      await bootWorkspace();
    } catch (error) {
      if (error.status !== 401) {
        showLogin();
        S.toast(error.message || '无法连接服务器', 'error');
      }
    }
  }

  /* ------------------------------------------------------------------ */
  /* Data loading / chrome                                               */
  /* ------------------------------------------------------------------ */

  async function selectEvent(id, options = {}) {
    if (!id) {
      state.activeEventId = null;
      state.event = null;
      updateChrome();
      populateEventSelect();
      return;
    }
    const data = await adminApi(`/api/admin/events/${encodeURIComponent(id)}`);
    state.event = data.event;
    state.activeEventId = id;
    state.selectedRoundId = null;
    state.participantPage = 1;
    window.localStorage.setItem(ACTIVE_EVENT_KEY, id);
    populateEventSelect();
    updateChrome();
    subscribeEventStream();
    if (options.render !== false) renderView(state.view);
  }

  async function loadEventsOnly() {
    const data = await adminApi('/api/admin/events');
    state.events = data.events || [];
    populateEventSelect();
  }

  async function reloadWorkspace(options = {}) {
    try {
      const eventsData = await adminApi('/api/admin/events');
      state.events = eventsData.events || [];
      if (state.activeEventId && !state.events.some((item) => item.id === state.activeEventId)) {
        state.activeEventId = state.events[0]?.id || null;
      }
      if (!state.activeEventId && state.events.length) {
        state.activeEventId = state.events[0].id;
      }
      if (state.activeEventId) {
        const eventData = await adminApi(`/api/admin/events/${state.activeEventId}`);
        state.event = eventData.event;
        window.localStorage.setItem(ACTIVE_EVENT_KEY, state.activeEventId);
        subscribeEventStream();
      } else {
        state.event = null;
        if (state.stream) {
          state.stream.close();
          state.stream = null;
        }
      }
      populateEventSelect();
      updateChrome();
      if (options.render !== false) renderView(state.view);
    } catch (error) {
      if (error.status !== 401) S.toast(error.message || '数据刷新失败', 'error');
    }
  }

  function populateEventSelect() {
    if (!el.eventSelect) return;
    if (!state.events.length) {
      el.eventSelect.innerHTML = '<option value="">暂无活动</option>';
      el.eventSelect.disabled = true;
      return;
    }
    el.eventSelect.disabled = false;
    el.eventSelect.innerHTML = state.events
      .map(
        (event) =>
          `<option value="${esc(event.id)}" ${event.id === state.activeEventId ? 'selected' : ''}>${esc(event.name)}</option>`
      )
      .join('');
  }

  function updatePasswordWarning() {
    if (!el.passwordWarning) return;
    el.passwordWarning.hidden = !state.isDefaultPassword;
  }

  function updateChrome() {
    const event = state.event;
    document.body.dataset.eventTheme = event?.theme || 'classic';
    if (el.sidebarEventName) el.sidebarEventName.textContent = event ? event.name : '尚未创建活动';
    if (el.sidebarEventMeta) {
      el.sidebarEventMeta.textContent = event
        ? `${S.formatDate(event.date)} · ${event.code}`
        : '从「活动总览」开始筹备';
    }
    if (el.topbarStatus) {
      if (!event) {
        el.topbarStatus.className = 'topbar-status is-ended';
        el.topbarStatus.innerHTML = '<span class="dot"></span><span>暂无进行中的活动</span>';
      } else {
        const meta = S.statusMeta(event.status);
        const isEnded = event.status === 'ended' || event.status === 'draft';
        el.topbarStatus.className = `topbar-status${isEnded ? ' is-ended' : ''}`;
        el.topbarStatus.innerHTML = `<span class="dot"></span><span>${esc(meta.label)}</span>`;
      }
    }
    if (el.topbarQrToggle) {
      el.topbarQrToggle.hidden = !event;
      if (event) {
        const qrVisible = event.showScreenQr !== false;
        if (el.topbarScreenQrToggle) el.topbarScreenQrToggle.checked = qrVisible;
        if (el.topbarQrState) el.topbarQrState.textContent = qrVisible ? '显示中' : '已隐藏';
      }
    }
    updatePasswordWarning();
    document.title = event
      ? `${VIEW_LABELS[state.view] || '控制台'} · ${event.name}`
      : '控制台 · 咖啡行业年会抽奖';
  }

  function subscribeEventStream() {
    if (state.stream) {
      state.stream.close();
      state.stream = null;
    }
    if (!state.event || !window.EventSource) return;
    try {
      state.stream = new EventSource(
        `/api/public/events/${encodeURIComponent(state.event.code)}/stream`
      );
      state.stream.addEventListener('update', () => scheduleLiveRefresh());
      state.stream.addEventListener('error', () => {
        /* EventSource reconnects by itself. */
      });
    } catch {
      state.stream = null;
    }
  }

  const scheduleLiveRefresh = S.debounce(async function liveRefresh() {
    if (state.modalOpen || !el.drawOverlay.hidden) return;
    const active = document.activeElement;
    if (active && active.matches('input, textarea, select')) {
      window.setTimeout(scheduleLiveRefresh, 1800);
      return;
    }
    await reloadWorkspace({ render: true });
  }, 900);

  /* ------------------------------------------------------------------ */
  /* Navigation                                                          */
  /* ------------------------------------------------------------------ */

  function updateNav() {
    document.querySelectorAll('.admin-nav-item').forEach((button) => {
      button.classList.toggle('is-active', button.dataset.view === state.view);
    });
  }

  function navigate(view, options = {}) {
    if (!VALID_VIEWS.includes(view)) view = 'overview';
    state.view = view;
    updateNav();
    if (!options.skipHash) {
      const desired = `#/${view}`;
      if (window.location.hash !== desired) {
        state.suppressHash = true;
        window.location.hash = desired;
      }
    }
    renderView(view);
    scrollToTop();
    if (window.innerWidth < 980) closeSidebar();
  }

  function renderView(view) {
    state.view = view;
    stopAudioPreview();
    updateNav();
    updateChrome();
    renderSkeleton();
    try {
      if (view === 'overview') renderOverview();
      else if (!state.event) renderNoEvent(view);
      else if (view === 'checkin') renderCheckin();
      else if (view === 'prizes') renderPrizes();
      else if (view === 'draw') renderDraw();
      else if (view === 'settings') renderSettings();
    } catch (error) {
      console.error(error);
      el.content.innerHTML = `
        <div class="empty-panel">
          <div class="empty-symbol">!</div>
          <h3>页面加载出错</h3>
          <p>${esc(error.message || '请刷新后再试')}</p>
          <button class="btn btn-primary" type="button" data-action="reload">刷新页面</button>
        </div>`;
    }
  }

  function renderSkeleton() {
    el.content.innerHTML = `
      <div class="content-loading">
        <span class="loader-ring" aria-label="加载中"></span>
      </div>`;
  }

  function pageHead(eyebrow, title, description, actions = '') {
    return `
      <div class="page-head">
        <div>
          <span class="eyebrow">${eyebrow}</span>
          <h1>${title}</h1>
          ${description ? `<p class="page-desc">${description}</p>` : ''}
        </div>
        ${actions ? `<div class="page-actions">${actions}</div>` : ''}
      </div>`;
  }

  function emptyPage(view, title, eyebrow, description) {
    el.content.innerHTML = `
      ${pageHead(eyebrow, title, description, '<button class="btn btn-primary" type="button" data-action="create-event">新建活动 <span class="arrow">→</span></button>')}
      <div class="section-card">
        <div class="empty-panel">
          <div class="empty-symbol">✦</div>
          <h3>先创建一场活动</h3>
          <p>活动创建后即可生成签到二维码、配置奖品与抽奖轮次。</p>
          <button class="btn btn-primary" type="button" data-action="create-event">创建第一场活动</button>
        </div>
      </div>`;
    updateChrome();
  }

  function renderNoEvent(view) {
    const labels = {
      checkin: ['现场签到', '签到台', '创建活动后，签到二维码与来宾名单会出现在这里。'],
      prizes: ['奖品与轮次', '奖品与轮次', '创建活动后，可为它配置奖品、抽取人数与开奖顺序。'],
      draw: ['现场抽奖', '抽奖现场', '创建活动、签到并配置轮次后，即可开启现场抽奖。'],
      settings: ['设置', '系统设置', '创建活动后，可在这里调整活动资料与访问地址。'],
    };
    const copy = labels[view] || ['控制台', '控制台', ''];
    emptyPage(view, copy[1], copy[0], copy[2]);
  }

  /* ------------------------------------------------------------------ */
  /* Overview                                                            */
  /* ------------------------------------------------------------------ */

  function renderOverview() {
    const events = state.events;
    const active = state.event;
    const createButton = '<button class="btn btn-primary" type="button" data-action="create-event">新建活动 <span class="arrow">→</span></button>';

    let hero = '';
    if (active) {
      const awarded = active.stats.awarded || 0;
      const totalPrizes = active.stats.totalPrizes || 0;
      const percent = progressPercent(awarded, totalPrizes);
      const next = active.rounds.find((round) => round.status !== 'completed');
      hero = `
        <section class="overview-hero">
          <div class="overview-hero-main">
            <div class="hero-pill-row">
              ${statusPill(active.status, true)}
              <span class="hero-event-code">${esc(active.code)}</span>
            </div>
            <span class="eyebrow eyebrow-light" style="color:rgba(244,236,223,.38);margin-bottom:13px">活动控制中</span>
            <h2>${esc(active.name)}</h2>
            ${active.subtitle ? `<p class="overview-hero-sub">${esc(active.subtitle)}</p>` : ''}
            <div class="overview-event-meta">
              <span><i></i>${esc(S.formatDate(active.date))}</span>
              ${active.venue ? `<span><i></i>${esc(active.venue)}</span>` : ''}
              <span><i></i>${esc(active.code)}</span>
            </div>
            <div class="overview-metrics">
              <div class="overview-metric"><strong>${S.formatNumber(active.stats.checkedIn)}</strong><span>已签到来宾</span></div>
              <div class="overview-metric"><strong>${S.formatNumber(active.stats.awarded)}</strong><span>已抽出奖项</span></div>
              <div class="overview-metric"><strong>${S.formatNumber(active.stats.totalPrizes)}</strong><span>奖品总数</span></div>
              <div class="overview-metric"><strong>${S.formatNumber(active.stats.rounds)}</strong><span>抽奖轮次</span></div>
            </div>
            <div class="overview-hero-actions">
              <button class="btn btn-gold" type="button" data-action="goto-view" data-view="checkin">打开签到台 <span class="arrow">→</span></button>
              <button class="btn btn-light" type="button" data-action="goto-view" data-view="draw">抽奖控制</button>
              <a class="btn btn-light" href="${esc(active.links.screen)}" target="_blank" rel="noopener">现场大屏 ↗</a>
            </div>
          </div>
          <div class="overview-side">
            <div class="progress-block">
              <span>奖品进度</span>
              <div class="progress-headline"><strong>${awarded}</strong><span>/ ${totalPrizes} 份已揭晓</span></div>
              <div class="progress-bar"><span style="width:${percent}%"></span></div>
              <div style="margin-top:12px;font-size:8px;color:rgba(244,236,223,.33)">${next ? `下一轮 · ${esc(next.title)}` : '所有轮次已完成'}</div>
            </div>
            <div class="hero-qr">
              <img src="${S.qrSrc(active.links.checkin, 260)}" alt="签到二维码" width="74" height="74">
              <div>
                <span>签到二维码</span>
                <strong>${esc(active.code)}</strong>
                <small>扫码领取电子抽奖券</small>
              </div>
            </div>
          </div>
        </section>`;
    }

    const cards = events
      .map((event) => {
        const current = active && event.id === active.id;
        const meta = S.statusMeta(event.status);
        return `
          <article class="event-tile ${current ? 'is-current' : ''}">
            <div class="event-tile-actions">
              <button class="event-icon-btn" type="button" data-action="edit-event" data-id="${esc(event.id)}" aria-label="编辑活动">✎</button>
            </div>
            <div class="event-tile-top">
              <span class="pill ${meta.className}"><span class="dot"></span>${esc(meta.label)}</span>
            </div>
            <div>
              <h3>${esc(event.name)}</h3>
              <p class="event-tile-meta" style="margin-top:5px">${esc(S.formatDate(event.date))}${event.venue ? ` · ${esc(event.venue)}` : ''}</p>
            </div>
            <div class="event-tile-stats">
              <div><strong>${S.formatNumber(event.stats.checkedIn)}</strong><span>已签到</span></div>
              <div><strong>${S.formatNumber(event.stats.awarded)}</strong><span>已中奖</span></div>
              <div><strong>${S.formatNumber(event.stats.rounds)}</strong><span>轮次</span></div>
            </div>
            <div class="event-tile-foot">
              <span class="event-tile-code">${esc(event.code)}</span>
              <button class="event-tile-open" type="button" data-action="open-event" data-id="${esc(event.id)}">进入管理 <span aria-hidden="true">↗</span></button>
            </div>
          </article>`;
      })
      .join('');

    el.content.innerHTML = `
      ${pageHead(
        '控制台 · 活动总览',
        '让好运，如期发生。',
        '在这里创建活动、盯住签到节奏、安排奖品与轮次，并在恰好的时刻揭晓幸运。',
        createButton
      )}
      ${hero}
      ${
        events.length
          ? `<div class="overview-section-head">
              <div>
                <span class="eyebrow">活动一览</span>
                <h2 style="margin-top:9px">活动一览</h2>
              </div>
              <p>共 ${events.length} 场活动 · 每场都有独立的签到与抽奖数据</p>
            </div>
            <div class="event-grid">${cards}
              <button class="create-tile" type="button" data-action="create-event">
                <span class="plus">+</span>
                <strong>新建一场活动</strong>
                <span>CREATE A NEW EVENT</span>
              </button>
            </div>`
          : `<div class="section-card" style="margin-top:24px">
              <div class="empty-panel">
                <div class="empty-symbol">✦</div>
                <h3>今晚，从第一场活动开始</h3>
                <p>创建活动后，系统会自动生成签到二维码、电子抽奖券与抽奖控制台。</p>
                <button class="btn btn-primary" type="button" data-action="create-event">创建第一场活动</button>
              </div>
            </div>`
      }
    `;
  }

  /* ------------------------------------------------------------------ */
  /* Check-in                                                            */
  /* ------------------------------------------------------------------ */

  function participantsForDisplay() {
    const participants = state.event?.participants || [];
    const query = state.participantQuery.trim().toLowerCase();
    if (!query) return participants;
    return participants.filter((participant) =>
      [participant.name, participant.phone, participant.phoneMasked, participant.department, participant.ticketNo, participant.code]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(query))
    );
  }

  function renderCheckin() {
    const event = state.event;
    const checkinUrl = event.links.checkin;
    let isLocal = false;
    try {
      const url = new URL(checkinUrl);
      isLocal = ['localhost', '127.0.0.1', '::1'].includes(url.hostname);
    } catch {
      isLocal = false;
    }
    const lanUrl = state.system?.lanUrls?.[0];
    const warning =
      isLocal && lanUrl
        ? `<div class="inline-warning">
            <span>◌</span>
            <div>
              <strong>当前二维码指向本机地址，手机扫码无法打开。</strong>
              建议使用局域网地址，或在「系统设置」中填写对外访问地址。
              <br><button class="warning-action" type="button" data-action="use-lan-url" data-url="${esc(lanUrl)}">使用 ${esc(lanUrl)}</button>
            </div>
          </div>`
        : '';
    const nextRound = event.rounds.find((round) => round.status !== 'completed');
    const checkedIn = event.stats.checkedIn || 0;
    const totalPrizes = event.stats.totalPrizes || 0;

    el.content.innerHTML = `
      ${pageHead(
        '现场签到 · 现场',
        '签到台',
        '把二维码放在签到牌或大屏上。来宾扫码、留下名字，就会得到一张专属电子抽奖券。',
        `<button class="btn btn-ghost" type="button" data-action="manual-add">手动补录</button>
         <button class="btn btn-primary" type="button" data-action="export-participants">导出名单 <span aria-hidden="true">↗</span></button>`
      )}

      <div class="checkin-grid">
        <section class="section-card qr-panel">
          <div class="section-head">
            <div>
              <span class="eyebrow">签到二维码 · 现场入口</span>
              <h2>扫码签到</h2>
              <p>手机相机扫码，或使用微信扫一扫</p>
            </div>
            ${statusPill(event.status)}
          </div>
          <div class="qr-panel-body">
            <div class="qr-frame">
              <img src="${S.qrSrc(checkinUrl, 760)}" alt="签到二维码" width="760" height="760">
            </div>
            <div class="qr-copy">
              <span>扫码签到</span>
              <h3>${esc(event.name)}</h3>
              <p>扫码后填写姓名和手机号，即刻领取本年度的专属抽奖券。${event.checkinOpen ? '' : ' 当前签到通道已关闭。'}</p>
              <div class="qr-code-line"><span>活动编号</span><strong>${esc(event.code)}</strong></div>
              <div class="url-box">
                <input id="checkinUrlInput" type="text" readonly value="${esc(checkinUrl)}" aria-label="签到链接">
                <button type="button" data-action="copy-checkin">复制</button>
              </div>
              ${warning}
              <div class="qr-actions">
                <a class="btn btn-primary" href="${esc(checkinUrl)}" target="_blank" rel="noopener">打开签到页 ↗</a>
                <a class="btn btn-ghost" href="${S.qrSrc(checkinUrl, 1000)}" download="${esc(event.code)}-checkin-qr.png">下载二维码</a>
              </div>
              <label class="qr-screen-toggle" for="screenQrVisibleToggle">
                <span class="switch-copy">
                  <strong>大屏显示签到二维码</strong>
                  <span>只隐藏大屏上的二维码；签到链接、手机扫码和签到页仍然正常可用</span>
                </span>
                <span class="switch">
                  <input id="screenQrVisibleToggle" type="checkbox" ${event.showScreenQr !== false ? 'checked' : ''}>
                  <span class="switch-track"></span>
                </span>
              </label>
            </div>
          </div>
        </section>

        <div class="checkin-side">
          <div class="metric-card is-dark">
            <div class="metric-label"><span>已签到</span><span class="live-dot"></span></div>
            <div><strong>${S.formatNumber(checkedIn)}</strong><small style="display:block;margin-top:3px">位来宾已签到</small></div>
          </div>
          <div class="metric-card">
            <div class="metric-label"><span>已抽出</span><span>✦</span></div>
            <div><strong>${S.formatNumber(event.stats.awarded)}</strong><small style="display:block;margin-top:3px">共 ${totalPrizes} 份好礼</small></div>
          </div>
          <div class="metric-card">
            <div class="metric-label"><span>轮次</span><span>◎</span></div>
            <div><strong>${S.formatNumber(event.stats.completedRounds)}<span style="font-family:var(--sans);font-size:10px;color:var(--ink-3)"> / ${event.stats.rounds}</span></strong><small style="display:block;margin-top:3px">轮次已完成</small></div>
          </div>
          <div class="metric-card">
            <div class="metric-label"><span>剩余</span><span>◇</span></div>
            <div><strong>${S.formatNumber(event.stats.remainingPrizes)}</strong><small style="display:block;margin-top:3px">份奖品待揭晓</small></div>
          </div>
          ${
            nextRound
              ? `<div class="next-round-card">
                  <div class="next-round-icon">${esc(nextRound.prizeIcon || '✦')}</div>
                  <div class="next-round-copy">
                    <span>下一轮</span>
                    <strong>${esc(nextRound.title)}</strong>
                    <small>${esc(nextRound.prizeName)} · ${nextRound.count} 人</small>
                  </div>
                  <button class="next-round-arrow" type="button" data-action="go-draw" data-id="${esc(nextRound.id)}" aria-label="前往抽奖">↗</button>
                </div>`
              : `<div class="next-round-card">
                  <div class="next-round-icon">✓</div>
                  <div class="next-round-copy"><span>全部轮次</span><strong>所有轮次已完成</strong><small>今晚的好运已经全部揭晓</small></div>
                </div>`
          }
        </div>
      </div>

      <section class="section-card table-panel">
        <div class="table-panel-head">
          <div>
            <h2>签到名单</h2>
            <p id="participantCountLabel">共 ${event.participants.length} 位来宾</p>
          </div>
          <div class="table-tools">
            <div class="search-box">
              <input id="participantSearch" type="search" placeholder="搜索姓名、手机号或券号" value="${esc(state.participantQuery)}" aria-label="搜索签到来宾">
            </div>
            <button class="btn btn-ghost btn-sm" type="button" data-action="export-participants">导出</button>
          </div>
        </div>
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>券号</th>
                <th>来宾</th>
                <th>部门</th>
                <th>手机号</th>
                <th>抽奖状态</th>
                <th>签到时间</th>
                <th></th>
              </tr>
            </thead>
            <tbody id="participantRows"></tbody>
          </table>
        </div>
        <div class="table-foot">
          <span id="participantFootCount"></span>
          <div class="pager">
            <button type="button" data-action="participant-page" data-page="prev" aria-label="上一页">←</button>
            <span id="participantPageLabel">1 / 1</span>
            <button type="button" data-action="participant-page" data-page="next" aria-label="下一页">→</button>
          </div>
        </div>
      </section>`;

    renderParticipantTable();
    const search = document.getElementById('participantSearch');
    if (search) {
      let timer = null;
      search.addEventListener('input', () => {
        state.participantQuery = search.value;
        state.participantPage = 1;
        window.clearTimeout(timer);
        timer = window.setTimeout(renderParticipantTable, 120);
      });
    }
    const screenQrToggle = document.getElementById('screenQrVisibleToggle');
    if (screenQrToggle) {
      screenQrToggle.addEventListener('change', async () => {
        const next = screenQrToggle.checked;
        screenQrToggle.disabled = true;
        try {
          await updateScreenQrVisibility(next);
        } catch (error) {
          screenQrToggle.checked = !next;
          screenQrToggle.disabled = false;
          S.toast(error.message || '大屏二维码设置失败', 'error');
        }
      });
    }
  }

  async function updateScreenQrVisibility(visible) {
    const data = await adminApi(`/api/admin/events/${encodeURIComponent(state.event.id)}`, {
      method: 'PATCH',
      body: { showScreenQr: Boolean(visible) },
    });
    state.event = data.event;
    await loadEventsOnly();
    updateChrome();
    renderView(state.view);
    S.toast(visible ? '大屏已显示签到二维码' : '大屏已隐藏签到二维码', 'success');
  }

  function renderParticipantTable() {
    const tbody = document.getElementById('participantRows');
    if (!tbody || !state.event) return;
    const filtered = participantsForDisplay();
    const pages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
    state.participantPage = clamp(state.participantPage, 1, pages);
    const start = (state.participantPage - 1) * PAGE_SIZE;
    const rows = filtered.slice(start, start + PAGE_SIZE);

    if (!rows.length) {
      tbody.innerHTML = `<tr><td colspan="7">
        <div class="empty-panel" style="padding:38px 16px">
          <div class="empty-symbol" style="width:48px;height:48px;font-size:18px">${state.participantQuery ? '⌕' : '✦'}</div>
          <h3 style="font-size:19px">${state.participantQuery ? '没有找到匹配的来宾' : '还没有来宾签到'}</h3>
          <p>${state.participantQuery ? '换一个姓名、手机号或券号试试。' : '把签到二维码放到现场，第一位来宾马上就会出现在这里。'}</p>
        </div>
      </td></tr>`;
    } else {
      tbody.innerHTML = rows
        .map(
          (participant) => `
          <tr>
            <td><span class="table-ticket">#${esc(participant.ticketNo)}</span></td>
            <td>
              <div class="table-person">
                <span class="avatar">${esc(S.initials(participant.name))}</span>
                <div>
                  <strong>${esc(participant.name)}</strong>
                  <small>${participant.source === 'manual' ? '后台补录' : esc(participant.code)}</small>
                </div>
              </div>
            </td>
            <td class="table-muted">${esc(participant.department || '—')}</td>
            <td class="table-muted">${esc(participant.phone || participant.phoneMasked || '—')}</td>
            <td>${participant.hasWon ? '<span class="won-mark">已中奖</span>' : '<span class="pill pill-live" style="height:21px;padding:0 8px"><span class="dot"></span>已签到</span>'}</td>
            <td class="table-muted">${esc(S.formatDate(participant.checkedInAt))}</td>
            <td>${participant.hasWon ? '' : `<button class="row-action" type="button" data-action="remove-participant" data-id="${esc(participant.id)}">移除</button>`}</td>
          </tr>`
        )
        .join('');
    }

    const countLabel = document.getElementById('participantCountLabel');
    if (countLabel) {
      countLabel.textContent = state.participantQuery
        ? `找到 ${filtered.length} 位来宾 · 共 ${state.event.participants.length} 位`
        : `共 ${state.event.participants.length} 位来宾 · ${state.event.participants.filter((p) => p.hasWon).length} 位已中奖`;
    }
    const footCount = document.getElementById('participantFootCount');
    if (footCount) {
      footCount.textContent = filtered.length
        ? `显示 ${start + 1}–${Math.min(start + PAGE_SIZE, filtered.length)} 条，共 ${filtered.length} 条`
        : '暂无记录';
    }
    const pageLabel = document.getElementById('participantPageLabel');
    if (pageLabel) pageLabel.textContent = `${state.participantPage} / ${pages}`;
    const prev = document.querySelector('[data-action="participant-page"][data-page="prev"]');
    const next = document.querySelector('[data-action="participant-page"][data-page="next"]');
    if (prev) prev.disabled = state.participantPage <= 1;
    if (next) next.disabled = state.participantPage >= pages;
  }

  /* ------------------------------------------------------------------ */
  /* Prizes                                                              */
  /* ------------------------------------------------------------------ */

  function renderPrizes() {
    const event = state.event;
    const prizeCards = event.prizes
      .map((prize) => {
        const percent = progressPercent(prize.awarded, prize.quantity);
        return `
          <article class="prize-card" data-letter="${esc(prize.icon)}">
            <div class="prize-card-top">
              <span class="prize-glyph" style="color:${esc(prize.accent)}">${esc(prize.icon)}</span>
              <span class="prize-qty">${prize.quantity} 份</span>
            </div>
            <span class="prize-tier">${esc(prize.tier || '奖品')}</span>
            <h3>${esc(prize.name)}</h3>
            <p class="prize-desc">${esc(prize.description || '为本场活动准备的一份好礼')}</p>
            <div class="prize-progress-block">
              <div class="prize-progress-label"><span>已抽出 ${prize.awarded} 份</span><strong>${prize.scheduled} / ${prize.quantity} 已安排</strong></div>
              <div class="progress-bar"><span style="width:${percent}%"></span></div>
            </div>
            <div class="prize-actions">
              <button type="button" data-action="edit-prize" data-id="${esc(prize.id)}">编辑</button>
              <button type="button" class="danger" data-action="delete-prize" data-id="${esc(prize.id)}">删除</button>
            </div>
          </article>`;
      })
      .join('');

    const roundRows = event.rounds
      .map((round, index) => {
        const complete = round.status === 'completed';
        const partial = round.status === 'drawing';
        const winnerChips = round.winners.length
          ? round.winners
              .slice(0, 4)
              .map((winner) => `<span class="winner-chip">${esc(winner.name)}</span>`)
              .join('') + (round.winners.length > 4 ? `<span class="winner-chip">+${round.winners.length - 4}</span>` : '')
          : '<span class="round-waiting">等待开奖</span>';
        const statusPillMarkup = complete
          ? '<span class="pill pill-gold" style="height:21px;padding:0 8px"><span class="dot"></span>已开奖</span>'
          : partial
            ? `<span class="pill pill-gold" style="height:21px;padding:0 8px"><span class="dot"></span>已抽 ${round.winners.length}/${round.count}</span>`
            : '<span class="pill pill-live" style="height:21px;padding:0 8px"><span class="dot"></span>待抽</span>';
        return `
          <div class="round-row">
            <div class="round-order">${String(index + 1).padStart(2, '0')}</div>
            <div class="round-info">
              <div class="round-info-top">
                ${statusPillMarkup}
                <span class="round-prize-name">${esc(round.prizeName)} · ${roundModeLabel(round)}</span>
              </div>
              <h3>${esc(round.title)}</h3>
              <p>${round.count} 位中奖名额 · ${complete ? `${round.winners.length} 位已产生` : partial ? `已抽出 ${round.winners.length} 位，还剩 ${round.remaining} 位` : '等待开启'}</p>
            </div>
            <div class="round-winners">${winnerChips}${complete ? '<span class="round-waiting" style="margin-left:3px">已开奖</span>' : ''}</div>
            <div class="round-actions">
              <button class="btn ${complete ? 'btn-ghost' : 'btn-primary'} btn-sm" type="button" data-action="go-draw" data-id="${esc(round.id)}">${complete ? '查看结果' : partial ? '继续抽取' : '去抽奖'}</button>
              <button class="round-more" type="button" data-action="edit-round" data-id="${esc(round.id)}" aria-label="编辑轮次">✎</button>
              ${complete || partial ? `<button class="row-action icon-danger" type="button" data-action="reset-round" data-id="${esc(round.id)}">撤销</button>` : `<button class="row-action icon-danger" type="button" data-action="delete-round" data-id="${esc(round.id)}">删除</button>`}
            </div>
          </div>`;
      })
      .join('');

    el.content.innerHTML = `
      ${pageHead(
        '奖品与轮次',
        '奖品与轮次。',
        '先放好奖品，再安排轮次。每轮可选择「同时抽取」或「逐位抽取」，抽取人数不能超过该奖品剩余的可安排数量。',
        `<button class="btn btn-ghost" type="button" data-action="add-prize">新增奖品</button>
         <button class="btn btn-primary" type="button" data-action="add-round">新增轮次 <span class="arrow">→</span></button>`
      )}

      <section class="section-card prizes-section">
        <div class="section-head">
          <div>
            <span class="eyebrow">奖品清单</span>
            <h2>奖品清单</h2>
            <p>共 ${event.prizes.length} 种奖品 · ${event.stats.totalPrizes} 份好礼 · 已抽出 ${event.stats.awarded} 份</p>
          </div>
        </div>
        <div class="prize-grid">
          ${prizeCards}
          <button class="prize-add-tile" type="button" data-action="add-prize">
            <span class="plus">+</span>
            <span>添加一份奖品</span>
          </button>
        </div>
      </section>

      <section class="section-card rounds-section">
        <div class="section-head">
          <div>
            <span class="eyebrow">抽奖 SCHEDULE</span>
            <h2>抽奖轮次</h2>
            <p>${event.stats.completedRounds} / ${event.stats.rounds} 轮已完成 · 每轮不重复中奖</p>
          </div>
          <button class="section-link" type="button" data-action="add-round">+ 添加轮次</button>
        </div>
        ${
          event.rounds.length
            ? `<div class="round-list">${roundRows}</div>`
            : `<div class="empty-panel" style="padding:45px 20px">
                <div class="empty-symbol">◎</div>
                <h3>还没有安排抽奖轮次</h3>
                <p>为奖品安排第一轮抽奖，系统会自动从未中奖来宾中随机抽取。</p>
                <button class="btn btn-primary" type="button" data-action="add-round">安排第一轮</button>
              </div>`
        }
      </section>`;
  }

  /* ------------------------------------------------------------------ */
  /* Draw console                                                        */
  /* ------------------------------------------------------------------ */

  function renderDraw() {
    const event = state.event;
    if (!event.rounds.length) {
      el.content.innerHTML = `
        ${pageHead(
          '现场抽奖 · 准备开始',
          '抽奖现场',
          '所有轮次都已准备就绪时，这里会是今晚最让人屏息的地方。',
          `<button class="btn btn-ghost" type="button" data-action="add-round">新增轮次</button>`
        )}
        <div class="section-card">
          <div class="empty-panel">
            <div class="empty-symbol">✦</div>
            <h3>还没有可抽取的轮次</h3>
            <p>先去「奖品与轮次」准备好奖品，再安排第一轮抽奖。</p>
            <button class="btn btn-primary" type="button" data-action="add-round">安排第一轮</button>
          </div>
        </div>`;
      return;
    }

    if (!state.selectedRoundId || !event.rounds.some((round) => round.id === state.selectedRoundId)) {
      state.selectedRoundId =
        event.rounds.find((round) => round.status !== 'completed')?.id || event.rounds[event.rounds.length - 1].id;
    }
    const selected = event.rounds.find((round) => round.id === state.selectedRoundId);
    const prize = selected.prize;
    const eligible = event.stats.eligibleCount;
    const complete = selected.status === 'completed';
    const partial = selected.status === 'drawing';
    const remaining = Math.max(0, Number(selected.remaining ?? selected.count - (selected.winners?.length || 0)));
    const enoughPeople = eligible >= remaining;
    const canDraw = !complete && enoughPeople;
    const winners = selected.winners || [];
    const modeText = roundModeLabel(selected);

    const choices = event.rounds
      .map(
        (round) =>
          `<button class="round-choice ${round.status === 'completed' ? 'is-completed' : ''} ${round.status === 'drawing' ? 'is-drawing' : ''} ${round.id === selected.id ? 'is-selected' : ''}" type="button" data-action="select-round" data-id="${esc(round.id)}">
            <span class="choice-dot"></span>${esc(round.title)}
          </button>`
      )
      .join('');
    const feed = event.winners
      .slice(0, 8)
      .map(
        (winner, index) => `
        <div class="winner-feed-item">
          <span class="feed-rank">${String(index + 1).padStart(2, '0')}</span>
          <div class="feed-copy"><strong>${esc(winner.name)}</strong><span>${esc(winner.roundTitle)} · ${esc(winner.prizeName)}</span></div>
          <span class="feed-ticket">#${esc(winner.ticketNo)}</span>
        </div>`
      )
      .join('');

    el.content.innerHTML = `
      ${pageHead(
        '现场抽奖 · 幸运时刻',
        '抽奖现场。',
        '第一次点击开始滚动名字，第二次点击停止并揭晓。支持「同时抽取」与「逐位抽取」，结果会实时同步到现场大屏。',
        `<a class="btn btn-ghost" href="${esc(event.links.screen)}" target="_blank" rel="noopener">打开大屏 ↗</a>
         <button class="btn btn-ghost" type="button" data-action="toggle-screen-qr">${event.showScreenQr === false ? '显示大屏二维码' : '隐藏大屏二维码'}</button>
         <button class="btn btn-primary" type="button" data-action="export-winners">导出中奖名单</button>`
      )}

      <div class="draw-console">
        <section class="section-card draw-picker">
          <div class="section-head">
            <div>
              <span class="eyebrow">选择轮次</span>
              <h2>选择本轮轮次</h2>
              <p>可随时切换查看已开奖轮次</p>
            </div>
          </div>
          <div class="round-choice-list">${choices}</div>

          <div class="draw-ready-card">
            <span class="ready-kicker">${complete ? '本轮完成' : partial ? '逐位揭晓中' : enoughPeople ? '准备抽奖' : '等待来宾'}</span>
            <div class="ready-main">
              <div class="ready-glyph">${esc(selected.prizeIcon || '✦')}</div>
              <div class="ready-copy">
                <h2>${esc(selected.title)}</h2>
                <p>${esc(prize?.name || selected.prizeName)} · ${selected.count} 位中奖名额 · ${modeText}</p>
              </div>
            </div>
            <div class="ready-stats">
              <div><strong>${winners.length}</strong><span>已抽出</span></div>
              <div><strong>${selected.count}</strong><span>本轮名额</span></div>
              <div><strong>${eligible}</strong><span>可参与来宾</span></div>
              <div><strong>${prize?.remaining ?? 0}</strong><span>奖品剩余</span></div>
            </div>
            ${
              winners.length
                ? `<div class="ready-winners">${winners.map((winner) => `<span class="winner-chip">${esc(winner.name)} · #${esc(winner.ticketNo)}</span>`).join('')}</div>`
                : ''
            }
            ${
              complete
                ? `<div class="ready-completed"><span>✓</span>本轮已开奖，中奖结果已写入记录</div>
                   <div class="ready-actions">
                     <button class="btn btn-light" type="button" data-action="open-draw" data-id="${esc(selected.id)}">再看一次结果</button>
                     <button class="btn btn-danger btn-sm" type="button" data-action="reset-round" data-id="${esc(selected.id)}">撤销本轮</button>
                   </div>`
                : partial
                  ? `<div class="ready-actions">
                       <button class="btn btn-gold" type="button" data-action="open-draw" data-id="${esc(selected.id)}" ${canDraw ? '' : 'disabled'}>继续逐位抽取 <span class="arrow">→</span></button>
                       <button class="btn btn-danger btn-sm" type="button" data-action="reset-round" data-id="${esc(selected.id)}">撤销本轮</button>
                       ${!enoughPeople ? `<span class="settings-small">可参与来宾不足</span>` : ''}
                     </div>`
                  : `<div class="ready-actions">
                       <button class="btn btn-gold" type="button" data-action="open-draw" data-id="${esc(selected.id)}" ${canDraw ? '' : 'disabled'}>进入抽奖舞台 <span class="arrow">→</span></button>
                       ${!enoughPeople ? `<span class="settings-small">还差 ${Math.max(0, remaining - eligible)} 位可参与来宾</span>` : ''}
                     </div>`
            }
          </div>
        </section>

        <aside class="section-card recent-winners">
          <div class="section-head">
            <div>
              <span class="eyebrow">幸运来宾</span>
              <h2>今晚的幸运儿</h2>
              <p>共 ${event.stats.awarded} 位来宾已中奖</p>
            </div>
          </div>
          ${
            feed
              ? `<div class="winners-feed">${feed}</div>`
              : `<div class="no-feed">还没有揭晓的幸运儿。<br>当第一轮抽奖开始，名字会在这里一一亮起。</div>`
          }
          ${event.winners.length > 8 ? `<button class="section-link" type="button" data-action="export-winners" style="margin-top:15px">导出完整名单 ↗</button>` : ''}
        </aside>
      </div>`;
  }

  /* ------------------------------------------------------------------ */
  /* Settings                                                            */
  /* ------------------------------------------------------------------ */

  function renderAudioSettings(event) {
    const audio = event.audio || {};
    const rows = Object.entries(AUDIO_KIND_META)
      .map(([kind, meta]) => {
        const custom = Boolean(audio.custom?.[meta.customKey]);
        const enabled = audio[meta.enabledKey] !== false;
        let fileName = `内置 · ${meta.defaultName}`;
        if (custom && audio[meta.urlKey]) {
          try {
            fileName = decodeURIComponent(new URL(audio[meta.urlKey], window.location.href).pathname.split('/').pop());
          } catch {
            fileName = meta.defaultName;
          }
        }
        return `
          <div class="audio-setting" data-audio-kind="${kind}">
            <span class="audio-setting-icon">${meta.icon}</span>
            <div class="audio-setting-copy">
              <div class="audio-setting-title">
                <strong>${meta.title}</strong>
                <span class="audio-source-badge ${custom ? 'is-custom' : ''}">${custom ? '自定义' : '内置'}</span>
              </div>
              <p>${meta.description}</p>
              <span class="audio-filename">${esc(fileName)}</span>
            </div>
            <div class="audio-setting-controls">
              <div class="audio-setting-tools">
                <button class="audio-mini" type="button" data-action="preview-audio" data-kind="${kind}">试听</button>
                <label class="audio-upload-label">
                  <span>${custom ? '更换' : '上传'}</span>
                  <input type="file" accept="audio/*,.mp3,.wav,.ogg,.m4a,.webm,.flac" data-audio-upload="${kind}">
                </label>
                ${custom ? `<button class="audio-mini is-muted" type="button" data-action="reset-audio" data-kind="${kind}">恢复默认</button>` : ''}
              </div>
              <label class="switch" title="${enabled ? '已开启' : '已关闭'}">
                <input type="checkbox" data-audio-toggle="${kind}" ${enabled ? 'checked' : ''} aria-label="${meta.title}开关">
                <span class="switch-track"></span>
              </label>
            </div>
          </div>`;
      })
      .join('');
    return `
      <section class="section-card settings-card audio-settings-card">
        <div class="section-head">
          <div>
            <span class="eyebrow">现场 SOUND</span>
            <h2>现场声音</h2>
            <p>背景音乐、抽奖提示音和中奖音效可分别上传、替换和关闭</p>
          </div>
          <span class="audio-master-note">舞台右上角「声音开」为总开关</span>
        </div>
        <div class="audio-settings-list">${rows}</div>
        <p class="settings-note">支持 WAV / MP3 / OGG / M4A / WEBM / FLAC，单个文件不超过 25 兆字节。上传后立即保存，并自动同步到大屏；关闭某一项只会静音该类声音，不影响其他声音。</p>
      </section>`;
  }

  function stopAudioPreview() {
    if (audioPreview) {
      try {
        audioPreview.pause();
      } catch {
        /* Ignore. */
      }
      audioPreview = null;
      audioPreviewKind = null;
    }
    document.querySelectorAll('[data-action="preview-audio"]').forEach((button) => {
      button.textContent = '试听';
      button.classList.remove('is-playing');
    });
  }

  function previewAudioSetting(kind) {
    const meta = AUDIO_KIND_META[kind];
    if (!meta) return;
    if (audioPreview && audioPreviewKind === kind && !audioPreview.paused) {
      stopAudioPreview();
      return;
    }
    stopAudioPreview();
    const url = state.event?.audio?.[meta.urlKey];
    if (!url) {
      S.toast('这段声音还没有设置', 'error');
      return;
    }
    const preview = new Audio(url);
    preview.volume = 0.7;
    audioPreview = preview;
    audioPreviewKind = kind;
    const button = document.querySelector(`[data-action="preview-audio"][data-kind="${kind}"]`);
    if (button) {
      button.textContent = '停止';
      button.classList.add('is-playing');
    }
    const reset = () => {
      if (audioPreview === preview) stopAudioPreview();
    };
    preview.addEventListener('ended', reset);
    preview.addEventListener('error', () => {
      reset();
      S.toast('试听失败，音频格式可能不受浏览器支持', 'error');
    });
    preview.play().catch(() => {
      reset();
      S.toast('浏览器未能播放这段音频', 'error');
    });
  }

  function bindAudioSettings() {
    document.querySelectorAll('[data-audio-upload]').forEach((input) => {
      input.addEventListener('change', async () => {
        const file = input.files && input.files[0];
        if (!file) return;
        await uploadAudioSetting(input.dataset.audioUpload, file, input);
        input.value = '';
      });
    });
    document.querySelectorAll('[data-audio-toggle]').forEach((input) => {
      input.addEventListener('change', async () => {
        const kind = input.dataset.audioToggle;
        const enabled = input.checked;
        input.disabled = true;
        try {
          await updateAudioToggle(kind, enabled);
        } catch (error) {
          input.checked = !enabled;
          input.disabled = false;
          S.toast(error.message || '声音开关更新失败', 'error');
        }
      });
    });
  }

  async function updateAudioToggle(kind, enabled) {
    const meta = AUDIO_KIND_META[kind];
    if (!meta) return;
    const data = await adminApi(`/api/admin/events/${encodeURIComponent(state.event.id)}/audio`, {
      method: 'PATCH',
      body: { [meta.enabledKey]: enabled },
    });
    state.event = data.event;
    await loadEventsOnly();
    updateChrome();
    renderSettings();
    S.toast(`${meta.title}已${enabled ? '开启' : '关闭'}`, 'success');
  }

  async function uploadAudioSetting(kind, file, input) {
    const meta = AUDIO_KIND_META[kind];
    if (!meta) return;
    if (file.size > 25 * 1024 * 1024) {
      S.toast('音频文件不能超过 25 兆字节', 'error');
      return;
    }
    const row = input.closest('.audio-setting');
    const labelText = input.closest('.audio-upload-label')?.querySelector('span');
    if (row) row.classList.add('is-uploading');
    if (labelText) labelText.textContent = '上传中…';
    input.disabled = true;
    try {
      const response = await fetch(
        `/api/admin/events/${encodeURIComponent(state.event.id)}/audio/${encodeURIComponent(kind)}`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${state.token}`,
            'Content-Type': file.type || 'application/octet-stream',
          },
          body: file,
        }
      );
      const data = await response.json().catch(() => null);
      if (!response.ok) {
        if (response.status === 401) signOut('登录已过期，请重新登录');
        throw new Error(data?.error || '音频上传失败');
      }
      state.event = data.event;
      await loadEventsOnly();
      updateChrome();
      renderSettings();
      S.toast(`${meta.title}已更新，将自动同步到大屏`, 'success');
    } catch (error) {
      S.toast(error.message || '音频上传失败', 'error');
      if (labelText) labelText.textContent = '上传';
      if (row) row.classList.remove('is-uploading');
      input.disabled = false;
    }
  }

  async function resetAudioSetting(kind) {
    const meta = AUDIO_KIND_META[kind];
    if (!meta) return;
    try {
      const data = await adminApi(
        `/api/admin/events/${encodeURIComponent(state.event.id)}/audio/${encodeURIComponent(kind)}`,
        { method: 'DELETE' }
      );
      state.event = data.event;
      await loadEventsOnly();
      updateChrome();
      renderSettings();
      S.toast(`${meta.title}已恢复内置音频`, 'success');
    } catch (error) {
      S.toast(error.message || '恢复默认失败', 'error');
    }
  }

  function renderSettings() {
    stopAudioPreview();
    const event = state.event;
    const system = state.system || {};
    const publicBase = system.publicBaseUrl || '';
    const detected = system.lanUrls || [];
    const currentUrl = event.links.checkin;

    el.content.innerHTML = `
      ${pageHead(
        '系统 设置',
        '系统设置。',
        '调整活动资料、手机扫码所使用的外部访问地址，以及控制台的安全设置。',
        ''
      )}

      <div class="settings-grid">
        <div class="settings-stack">
          <section class="section-card settings-card">
            <div class="section-head">
              <div>
                <span class="eyebrow">活动资料</span>
                <h2>活动资料</h2>
                <p>会同步到签到页、抽奖券与现场大屏</p>
              </div>
              ${statusPill(event.status)}
            </div>
            <form class="settings-form" id="settingsEventForm" novalidate>
              <div class="form-row">
                <div class="field">
                  <label for="settingName">活动名称</label>
                  <input class="input" id="settingName" name="name" type="text" maxlength="60" value="${esc(event.name)}" required>
                </div>
                <div class="field">
                  <label for="settingBrand">品牌标识</label>
                  <input class="input" id="settingBrand" name="brand" type="text" maxlength="40" value="${esc(event.brand || '')}">
                </div>
              </div>
              <div class="field">
                <label for="settingSubtitle">活动副标题 <span class="field-hint">选填</span></label>
                <input class="input" id="settingSubtitle" name="subtitle" type="text" maxlength="80" value="${esc(event.subtitle || '')}">
              </div>
              <div class="form-row">
                <div class="field">
                  <label for="settingDate">活动时间</label>
                  <input class="input" id="settingDate" name="date" type="datetime-local" value="${esc(S.toDateTimeLocal(event.date))}" required>
                </div>
                <div class="field">
                  <label for="settingVenue">活动地点</label>
                  <input class="input" id="settingVenue" name="venue" type="text" maxlength="80" value="${esc(event.venue || '')}">
                </div>
              </div>
              <div class="form-row">
                <div class="field">
                  <label for="settingStatus">活动状态</label>
                  <select class="select" id="settingStatus" name="status">
                    <option value="checkin" ${event.status === 'checkin' ? 'selected' : ''}>签到进行中</option>
                    <option value="live" ${event.status === 'live' ? 'selected' : ''}>抽奖进行中</option>
                    <option value="ended" ${event.status === 'ended' ? 'selected' : ''}>活动已结束</option>
                    <option value="draft" ${event.status === 'draft' ? 'selected' : ''}>草稿 / 不公开</option>
                  </select>
                </div>
                <div class="field">
                  <label>签到通道</label>
                  <div class="switch-row" style="border-top:0;padding:5px 0 0">
                    <div class="switch-copy"><strong>允许来宾扫码签到</strong><span>关闭后签到页将提示通道已关闭</span></div>
                    <label class="switch">
                      <input id="settingCheckinOpen" name="checkinOpen" type="checkbox" ${event.checkinOpen ? 'checked' : ''}>
                      <span class="switch-track"></span>
                    </label>
                  </div>
                </div>
              </div>
              <div class="field">
                <label>视觉风格 <span class="field-hint">应用到签到页、抽奖券与大屏</span></label>
                ${themeOptions(event.theme || 'classic')}
              </div>
              <div class="settings-actions">
                <button class="btn btn-primary" id="saveEventSettings" type="submit">保存活动资料</button>
              </div>
            </form>
          </section>

          ${renderAudioSettings(event)}

          <section class="section-card settings-card danger-card">
            <span class="eyebrow">危险操作</span>
            <h2 style="font-family:var(--serif);font-size:24px;font-weight:500;margin-top:8px">删除这场活动</h2>
            <p style="margin-top:7px">活动、签到名单、奖品与所有中奖记录都会被永久删除，且无法恢复。</p>
            <div class="danger-actions">
              <button class="btn btn-danger btn-sm" id="deleteEventButton" type="button">删除活动</button>
            </div>
          </section>
        </div>

        <div class="settings-stack">
          <section class="section-card settings-card">
            <div class="section-head">
              <div>
                <span class="eyebrow">外部访问</span>
                <h2>手机访问地址</h2>
                <p>二维码里使用的地址</p>
              </div>
            </div>
            <form class="settings-form" id="baseUrlForm" novalidate>
              <div class="field">
                <label for="publicBaseUrl">外部访问地址</label>
                <input class="input" id="publicBaseUrl" name="publicBaseUrl" type="url" placeholder="http://192.168.1.8:${esc(system.port || 3000)}" value="${esc(publicBase)}">
                <p class="settings-small">留空时自动使用当前访问域名。如果手机与电脑在同一局域网，请填写电脑的局域网 IP 地址。</p>
              </div>
              <div class="field">
                <label>检测到的局域网地址</label>
                <div class="detect-list">
                  ${
                    detected.length
                      ? detected
                          .map(
                            (url) => `<div class="detect-url"><span>${esc(url)}</span><button type="button" data-action="use-lan-url" data-url="${esc(url)}">使用</button></div>`
                          )
                          .join('')
                      : '<span class="settings-small">未检测到局域网地址，请确认电脑已连接网络。</span>'
                  }
                </div>
              </div>
              <div class="settings-note">当前签到链接：<span class="mono" style="font-size:8px">${esc(currentUrl)}</span></div>
              <div class="settings-actions">
                <button class="btn btn-primary" type="submit">保存访问地址</button>
              </div>
            </form>
          </section>

          <section class="section-card settings-card">
            <div class="section-head">
              <div>
                <span class="eyebrow">安全</span>
                <h2>修改管理密码</h2>
                <p>建议在活动开始前完成修改</p>
              </div>
            </div>
            <form class="settings-form" id="passwordForm" novalidate>
              <div class="field">
                <label for="currentPassword">当前密码</label>
                <input class="input" id="currentPassword" name="currentPassword" type="password" autocomplete="current-password" required>
              </div>
              <div class="form-row">
                <div class="field">
                  <label for="newPassword">新密码</label>
                  <input class="input" id="newPassword" name="newPassword" type="password" minlength="8" autocomplete="new-password" required>
                </div>
                <div class="field">
                  <label for="confirmPassword">确认新密码</label>
                  <input class="input" id="confirmPassword" name="confirmPassword" type="password" minlength="8" autocomplete="new-password" required>
                </div>
              </div>
              <p class="settings-small">至少 8 位字符。修改成功后其他设备上的登录状态会失效。</p>
              <div class="settings-actions">
                <button class="btn btn-primary" type="submit">更新密码</button>
              </div>
            </form>
          </section>

          <section class="section-card settings-card">
            <span class="eyebrow">系统</span>
            <div class="settings-note" style="margin-top:12px">
              <strong>活动编号</strong> ${esc(event.code)}<br>
              <strong>数据存储</strong> 本地 JSON 数据库<br>
              <strong>实时同步</strong> Server-Sent Events<br>
              <strong>服务端口</strong> ${esc(system.port || '')}
            </div>
          </section>
        </div>
      </div>`;

    bindSettingsForms();
    bindAudioSettings();
  }

  function bindSettingsForms() {
    const eventForm = document.getElementById('settingsEventForm');
    if (eventForm) {
      eventForm.addEventListener('submit', async (event) => {
        event.preventDefault();
        const button = document.getElementById('saveEventSettings');
        const formData = new FormData(eventForm);
        const dateValue = String(formData.get('date') || '');
        if (!String(formData.get('name') || '').trim()) {
          S.toast('请填写活动名称', 'error');
          return;
        }
        if (!dateValue) {
          S.toast('请选择活动时间', 'error');
          return;
        }
        S.setButtonLoading(button, true, '保存中…');
        try {
          const data = await adminApi(`/api/admin/events/${encodeURIComponent(state.event.id)}`, {
            method: 'PATCH',
            body: {
              name: String(formData.get('name')).trim(),
              brand: String(formData.get('brand') || '').trim(),
              subtitle: String(formData.get('subtitle') || '').trim(),
              date: new Date(dateValue).toISOString(),
              venue: String(formData.get('venue') || '').trim(),
              status: String(formData.get('status')),
              theme: String(formData.get('theme') || 'classic'),
              checkinOpen: document.getElementById('settingCheckinOpen').checked,
            },
          });
          state.event = data.event;
          await loadEventsOnly();
          updateChrome();
          renderSettings();
          S.toast('活动资料已保存', 'success');
        } catch (error) {
          S.toast(error.message || '保存失败', 'error');
        } finally {
          S.setButtonLoading(button, false);
        }
      });
    }

    const baseForm = document.getElementById('baseUrlForm');
    if (baseForm) {
      baseForm.addEventListener('submit', async (event) => {
        event.preventDefault();
        const button = baseForm.querySelector('button[type="submit"]');
        const value = document.getElementById('publicBaseUrl').value.trim();
        S.setButtonLoading(button, true, '保存中…');
        try {
          await adminApi('/api/admin/settings', { method: 'PATCH', body: { publicBaseUrl: value } });
          state.system.publicBaseUrl = value;
          await reloadWorkspace({ render: false });
          renderSettings();
          S.toast('访问地址已更新，二维码已重新生成', 'success');
        } catch (error) {
          S.toast(error.message || '访问地址保存失败', 'error');
        } finally {
          S.setButtonLoading(button, false);
        }
      });
    }

    const passwordForm = document.getElementById('passwordForm');
    if (passwordForm) {
      passwordForm.addEventListener('submit', async (event) => {
        event.preventDefault();
        const button = passwordForm.querySelector('button[type="submit"]');
        const currentPassword = document.getElementById('currentPassword').value;
        const newPassword = document.getElementById('newPassword').value;
        const confirmPassword = document.getElementById('confirmPassword').value;
        if (newPassword.length < 8) {
          S.toast('新密码至少需要 8 位字符', 'error');
          return;
        }
        if (newPassword !== confirmPassword) {
          S.toast('两次输入的新密码不一致', 'error');
          return;
        }
        S.setButtonLoading(button, true, '更新中…');
        try {
          const data = await adminApi('/api/admin/password', {
            method: 'POST',
            body: { currentPassword, newPassword },
          });
          state.token = data.token;
          state.isDefaultPassword = false;
          window.localStorage.setItem(TOKEN_KEY, data.token);
          updatePasswordWarning();
          passwordForm.reset();
          S.toast('管理密码已更新', 'success');
        } catch (error) {
          S.toast(error.message || '密码更新失败', 'error');
        } finally {
          S.setButtonLoading(button, false);
        }
      });
    }

    const deleteButton = document.getElementById('deleteEventButton');
    if (deleteButton) {
      deleteButton.addEventListener('click', () => {
        confirmDialog({
          title: '删除这场活动？',
          message: `活动「<strong>${esc(state.event.name)}</strong>」以及它的签到名单、奖品与全部中奖记录都会被永久删除，无法恢复。`,
          confirmLabel: '确认删除',
          onConfirm: async () => {
            await adminApi(`/api/admin/events/${encodeURIComponent(state.event.id)}`, {
              method: 'DELETE',
              body: { confirm: true },
            });
            state.activeEventId = null;
            state.event = null;
            await reloadWorkspace({ render: false });
            navigate('overview');
            S.toast('活动已删除', 'success');
          },
        });
      });
    }
  }

  /* ------------------------------------------------------------------ */
  /* Modal                                                               */
  /* ------------------------------------------------------------------ */

  function openModal(options) {
    state.modalOpen = true;
    state.lastFocus = document.activeElement;
    el.modalHost.className = `modal${options.wide ? ' modal-lg' : ''}`;
    el.modalHost.innerHTML = `
      <div class="modal-header">
        <div>
          <span class="eyebrow">${esc(options.eyebrow || 'EDIT')}</span>
          <h2 id="modalTitle">${esc(options.title || '')}</h2>
          ${options.description ? `<p>${esc(options.description)}</p>` : ''}
        </div>
        <button class="modal-close" type="button" data-modal-close aria-label="关闭">×</button>
      </div>
      <form id="modalForm" novalidate>
        ${options.body || ''}
        <div class="modal-actions">
          ${options.extraActions || ''}
          <button class="btn btn-ghost" type="button" data-modal-close>${esc(options.cancelText || '取消')}</button>
          <button class="btn ${options.submitClass || 'btn-primary'}" id="modalSubmit" type="submit">${esc(options.submitText || '保存')}</button>
        </div>
      </form>`;
    el.modalBackdrop.hidden = false;
    lockBody();
    el.modalHost.querySelectorAll('[data-modal-close]').forEach((button) => {
      button.addEventListener('click', () => closeModal());
    });
    el.modalBackdrop.addEventListener(
      'mousedown',
      (event) => {
        if (event.target === el.modalBackdrop) closeModal();
      },
      { once: true }
    );
    const form = document.getElementById('modalForm');
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      const submit = document.getElementById('modalSubmit');
      S.setButtonLoading(submit, true, '保存中…');
      try {
        const result = await options.onSubmit(new FormData(form), form, submit);
        if (result !== false) closeModal();
      } catch (error) {
        S.toast(error.message || '操作失败，请重试', 'error');
      } finally {
        S.setButtonLoading(submit, false);
      }
    });
    if (typeof options.onMount === 'function') options.onMount(form);
    const first = form.querySelector('input:not([type="hidden"]), select, textarea');
    if (first) window.setTimeout(() => first.focus(), 100);
  }

  function closeModal(immediate = false) {
    if (el.modalBackdrop.hidden) return;
    el.modalBackdrop.hidden = true;
    el.modalHost.innerHTML = '';
    state.modalOpen = false;
    lockBody();
    if (state.lastFocus && typeof state.lastFocus.focus === 'function') {
      const node = state.lastFocus;
      state.lastFocus = null;
      if (!immediate) window.setTimeout(() => node.focus(), 30);
    }
  }

  function confirmDialog({ title, message, confirmLabel = '确认', onConfirm }) {
    openModal({
      eyebrow: '请确认',
      title,
      body: `<p class="modal-confirm-copy">${message}</p>`,
      submitText: confirmLabel,
      submitClass: 'btn-danger',
      cancelText: '取消',
      onSubmit: async () => {
        await onConfirm();
      },
    });
  }

  /* ------------------------------------------------------------------ */
  /* Event modal                                                         */
  /* ------------------------------------------------------------------ */

  function openEventModal(event = null) {
    const editing = Boolean(event);
    const status = event?.status || 'checkin';
    openModal({
      eyebrow: editing ? '编辑活动' : '新建活动',
      title: editing ? '编辑活动资料' : '新建一场活动',
      description: editing ? '修改会同步到签到页和大屏。' : '创建后将自动生成签到二维码与电子抽奖券。',
      submitText: editing ? '保存修改' : '创建活动',
      wide: true,
      body: `
        <div class="form-grid">
          <div class="form-row">
            <div class="field">
              <label for="eventName">活动名称</label>
              <input class="input" id="eventName" name="name" type="text" maxlength="60" value="${esc(event?.name || '')}" placeholder="例如：2026 咖啡行业年会盛典" required>
            </div>
            <div class="field">
              <label for="eventBrand">品牌标识</label>
              <input class="input" id="eventBrand" name="brand" type="text" maxlength="40" value="${esc(event?.brand || '咖啡年会')}">
            </div>
          </div>
          <div class="field">
            <label for="eventSubtitle">活动副标题 <span class="field-hint">选填</span></label>
            <input class="input" id="eventSubtitle" name="subtitle" type="text" maxlength="80" value="${esc(event?.subtitle || '')}" placeholder="例如：把这一年的故事，酿成今晚的好运">
          </div>
          <div class="form-row">
            <div class="field">
              <label for="eventDate">活动时间</label>
              <input class="input" id="eventDate" name="date" type="datetime-local" value="${esc(event ? S.toDateTimeLocal(event.date) : defaultEventDate())}" required>
            </div>
            <div class="field">
              <label for="eventVenue">活动地点</label>
              <input class="input" id="eventVenue" name="venue" type="text" maxlength="80" value="${esc(event?.venue || '')}" placeholder="例如：城市文化空间">
            </div>
          </div>
          <div class="form-row">
            <div class="field">
              <label for="eventStatus">活动状态</label>
              <select class="select" id="eventStatus" name="status">
                <option value="checkin" ${status === 'checkin' ? 'selected' : ''}>签到进行中</option>
                <option value="live" ${status === 'live' ? 'selected' : ''}>抽奖进行中</option>
                <option value="ended" ${status === 'ended' ? 'selected' : ''}>活动已结束</option>
                <option value="draft" ${status === 'draft' ? 'selected' : ''}>草稿 / 暂不公开</option>
              </select>
            </div>
            <div class="field">
              <label>签到通道</label>
              <div class="switch-row" style="border-top:0;padding:7px 0 0">
                <div class="switch-copy"><strong>允许扫码签到</strong><span>默认开启</span></div>
                <label class="switch">
                  <input id="eventCheckinOpen" name="checkinOpen" type="checkbox" ${event ? (event.checkinOpen ? 'checked' : '') : 'checked'}>
                  <span class="switch-track"></span>
                </label>
              </div>
            </div>
          </div>
          <div class="field">
            <label>视觉风格 <span class="field-hint">应用到签到页、抽奖券与大屏</span></label>
            ${themeOptions(event?.theme || 'classic')}
          </div>
          ${editing ? `<div class="settings-note">活动编号 <span class="mono">${esc(event.code)}</span> · 签到时生成的二维码不会因改名而失效。</div>` : ''}
        </div>`,
      onSubmit: async (formData) => {
        const name = String(formData.get('name') || '').trim();
        const dateValue = String(formData.get('date') || '');
        if (!name) {
          S.toast('请填写活动名称', 'error');
          return false;
        }
        if (!dateValue) {
          S.toast('请选择活动时间', 'error');
          return false;
        }
        const payload = {
          name,
          brand: String(formData.get('brand') || '').trim(),
          subtitle: String(formData.get('subtitle') || '').trim(),
          date: new Date(dateValue).toISOString(),
          venue: String(formData.get('venue') || '').trim(),
          status: String(formData.get('status') || 'checkin'),
          theme: String(formData.get('theme') || 'classic'),
          checkinOpen: document.getElementById('eventCheckinOpen').checked,
        };
        if (editing) {
          const data = await adminApi(`/api/admin/events/${encodeURIComponent(event.id)}`, {
            method: 'PATCH',
            body: payload,
          });
          await reloadWorkspace({ render: false });
          renderView(state.view);
          S.toast('活动资料已更新', 'success');
        } else {
          const data = await adminApi('/api/admin/events', { method: 'POST', body: payload });
          await loadEventsOnly();
          state.activeEventId = data.event.id;
          await selectEvent(data.event.id, { render: false });
          navigate('checkin');
          S.toast('活动已创建，签到二维码已准备好', 'success');
        }
        return true;
      },
    });
  }

  /* ------------------------------------------------------------------ */
  /* Prize modal                                                         */
  /* ------------------------------------------------------------------ */

  const ACCENTS = ['#C89651', '#A96C43', '#7D6A4C', '#8B563C', '#436148', '#B25F33'];

  function openPrizeModal(prize = null) {
    const editing = Boolean(prize);
    const accent = prize?.accent || ACCENTS[0];
    openModal({
      eyebrow: editing ? '编辑奖品' : '新增奖品',
      title: editing ? '编辑奖品' : '新增奖品',
      description: '奖品数量决定总共可以抽出多少份；轮次会从奖品库存中安排名额。',
      submitText: editing ? '保存奖品' : '添加奖品',
      wide: true,
      body: `
        <div class="form-grid">
          <div class="form-row">
            <div class="field">
              <label for="prizeName">奖品名称</label>
              <input class="input" id="prizeName" name="name" type="text" maxlength="40" value="${esc(prize?.name || '')}" placeholder="例如：一等奖" required>
            </div>
            <div class="field">
              <label for="prizeQuantity">奖品数量</label>
              <input class="input" id="prizeQuantity" name="quantity" type="number" min="1" max="999" step="1" value="${esc(prize?.quantity ?? 1)}" required>
            </div>
          </div>
          <div class="form-row">
            <div class="field">
              <label for="prizeTier">奖项标签 <span class="field-hint">选填</span></label>
              <input class="input" id="prizeTier" name="tier" type="text" maxlength="40" value="${esc(prize?.tier || '')}" placeholder="例如：一等奖">
            </div>
            <div class="field">
              <label for="prizeIcon">图标字符 <span class="field-hint">最多 4 个字符</span></label>
              <input class="input" id="prizeIcon" name="icon" type="text" maxlength="4" value="${esc(prize?.icon || '✦')}" placeholder="✦">
            </div>
          </div>
          <div class="field">
            <label for="prizeDesc">奖品描述 <span class="field-hint">选填</span></label>
            <input class="input" id="prizeDesc" name="description" type="text" maxlength="100" value="${esc(prize?.description || '')}" placeholder="例如：双人咖啡庄园之旅，含往返机票与酒店">
          </div>
          <div class="field">
            <label>点缀色</label>
            <input type="hidden" id="prizeAccent" name="accent" value="${esc(accent)}">
            <div class="modal-choice-row">
              ${ACCENTS.map(
                (color) =>
                  `<button class="color-swatch ${color === accent ? 'is-selected' : ''}" type="button" data-color="${color}" style="background:${color}" aria-label="选择颜色 ${color}"></button>`
              ).join('')}
            </div>
          </div>
          <div class="modal-icon-preview">
            <span class="preview-glyph" id="prizePreviewGlyph" style="color:${esc(accent)}">${esc(prize?.icon || '✦')}</span>
            <p>预览 · 奖品图标会出现在轮次与现场大屏上</p>
          </div>
          <p class="form-help">抽奖方式在「新增轮次」时选择：例如奖品数量为 3，可把本轮人数设为 3，再选择「同时抽取」或「逐位抽取」。</p>
        </div>`,
      onMount: (form) => {
        const iconInput = document.getElementById('prizeIcon');
        const preview = document.getElementById('prizePreviewGlyph');
        iconInput.addEventListener('input', () => {
          preview.textContent = iconInput.value.slice(0, 4) || '✦';
        });
        form.querySelectorAll('.color-swatch').forEach((button) => {
          button.addEventListener('click', () => {
            form.querySelectorAll('.color-swatch').forEach((item) => item.classList.remove('is-selected'));
            button.classList.add('is-selected');
            document.getElementById('prizeAccent').value = button.dataset.color;
            preview.style.color = button.dataset.color;
          });
        });
      },
      onSubmit: async (formData) => {
        const name = String(formData.get('name') || '').trim();
        const quantity = Number(formData.get('quantity'));
        if (!name) {
          S.toast('请填写奖品名称', 'error');
          return false;
        }
        if (!Number.isInteger(quantity) || quantity < 1 || quantity > 999) {
          S.toast('奖品数量需为 1–999 的整数', 'error');
          return false;
        }
        const payload = {
          name,
          quantity,
          tier: String(formData.get('tier') || '').trim(),
          icon: String(formData.get('icon') || '').trim(),
          description: String(formData.get('description') || '').trim(),
          accent: String(formData.get('accent') || ACCENTS[0]),
        };
        if (editing) {
          await adminApi(
            `/api/admin/events/${encodeURIComponent(state.event.id)}/prizes/${encodeURIComponent(prize.id)}`,
            { method: 'PATCH', body: payload }
          );
          S.toast('奖品已更新', 'success');
        } else {
          await adminApi(`/api/admin/events/${encodeURIComponent(state.event.id)}/prizes`, {
            method: 'POST',
            body: payload,
          });
          S.toast('奖品已添加', 'success');
        }
        await reloadWorkspace({ render: true });
        return true;
      },
    });
  }

  /* ------------------------------------------------------------------ */
  /* Round modal                                                         */
  /* ------------------------------------------------------------------ */

  function openRoundModal(round = null) {
    if (!state.event.prizes.length) {
      S.toast('请先添加至少一种奖品', 'error');
      return;
    }
    const editing = Boolean(round);
    const hasWinners = Boolean(round?.winners?.length);
    const selectedPrize = round?.prizeId || state.event.prizes[0].id;
    const mode = round?.mode === 'one-by-one' ? 'one-by-one' : 'all';

    function optionsFor(selectedId, currentRound) {
      return state.event.prizes
        .map((prize) => {
          const alreadyScheduled = state.event.rounds
            .filter((item) => item.prizeId === prize.id && item.id !== currentRound?.id)
            .reduce((sum, item) => sum + item.count, 0);
          const available = Math.max(0, prize.quantity - alreadyScheduled);
          return `<option value="${esc(prize.id)}" ${prize.id === selectedId ? 'selected' : ''}>${esc(prize.name)}（可安排 ${available} 份）</option>`;
        })
        .join('');
    }

    openModal({
      eyebrow: editing ? '编辑轮次' : '新增轮次',
      title: editing ? '编辑抽奖轮次' : '新增抽奖轮次',
      description: hasWinners ? '本轮已经抽取过，只能修改轮次名称。' : '每轮从未中奖来宾中随机抽取，所有人只会中奖一次。',
      submitText: editing ? '保存轮次' : '添加轮次',
      wide: true,
      body: `
        <div class="form-grid">
          <div class="field">
            <label for="roundTitle">轮次名称 <span class="field-hint">留空自动命名</span></label>
            <input class="input" id="roundTitle" name="title" type="text" maxlength="50" value="${esc(round?.title || '')}" placeholder="例如：三等奖 · 第一轮">
          </div>
          <div class="form-row">
            <div class="field">
              <label for="roundPrize">关联奖品</label>
              <select class="select" id="roundPrize" name="prizeId" ${hasWinners ? 'disabled' : ''}>
                ${optionsFor(selectedPrize, round)}
              </select>
            </div>
            <div class="field">
              <label for="roundCount">本轮抽取人数</label>
              <input class="input" id="roundCount" name="count" type="number" min="1" max="999" step="1" value="${esc(round?.count || 1)}" ${hasWinners ? 'disabled' : ''}>
            </div>
          </div>
          <div class="field">
            <label>开奖方式</label>
            <div class="mode-choice-row">
              <label class="mode-choice">
                <input name="mode" type="radio" value="all" ${mode === 'all' ? 'checked' : ''} ${hasWinners ? 'disabled' : ''}>
                <span>
                  <strong>同时抽取</strong>
                  <small>一次抽出本轮全部中奖者</small>
                </span>
              </label>
              <label class="mode-choice">
                <input name="mode" type="radio" value="one-by-one" ${mode === 'one-by-one' ? 'checked' : ''} ${hasWinners ? 'disabled' : ''}>
                <span>
                  <strong>逐位抽取</strong>
                  <small>每位中奖者点一次，直到抽满本轮</small>
                </span>
              </label>
            </div>
            <p class="form-help" id="roundModeHelp"></p>
          </div>
          <p class="form-help" id="roundAvailability"></p>
          ${hasWinners ? '<p class="form-alert">本轮已经产生中奖结果，需先在抽奖现场撤销本轮后，才能更换奖品、人数或开奖方式。</p>' : ''}
        </div>`,
      onMount: (form) => {
        const prizeSelect = document.getElementById('roundPrize');
        const countInput = document.getElementById('roundCount');
        const availability = document.getElementById('roundAvailability');
        const modeHelp = document.getElementById('roundModeHelp');
        function updateHelp() {
          const prize = state.event.prizes.find((item) => item.id === prizeSelect.value);
          if (!prize) return;
          const alreadyScheduled = state.event.rounds
            .filter((item) => item.prizeId === prize.id && item.id !== round?.id)
            .reduce((sum, item) => sum + item.count, 0);
          const available = Math.max(0, prize.quantity - alreadyScheduled);
          availability.textContent = `「${prize.name}」共 ${prize.quantity} 份，其他轮次已安排 ${alreadyScheduled} 份，本奖品剩余可安排 ${available} 份。`;
        }
        function updateModeHelp() {
          const selectedMode = form.querySelector('input[name="mode"]:checked')?.value || 'all';
          const total = Math.max(1, Number(countInput.value) || 1);
          modeHelp.textContent = selectedMode === 'one-by-one'
            ? `本轮 ${total} 位将分 ${total} 次抽取，每次抽出 1 位。`
            : `本轮将一次性抽出 ${total} 位中奖者。`;
        }
        prizeSelect.addEventListener('change', updateHelp);
        form.querySelectorAll('input[name="mode"]').forEach((input) => {
          input.addEventListener('change', updateModeHelp);
        });
        updateHelp();
        updateModeHelp();
        if (!hasWinners) {
          countInput.addEventListener('input', () => {
            const max = Number(countInput.max || 999);
            if (Number(countInput.value) > max) countInput.value = max;
            updateModeHelp();
          });
        }
      },
      onSubmit: async (formData) => {
        const prizeId = document.getElementById('roundPrize').value || selectedPrize;
        const count = Number(formData.get('count') || document.getElementById('roundCount').value);
        const title = String(formData.get('title') || '').trim();
        const choseMode =
          formData.get('mode') ||
          document.querySelector('input[name="mode"]:checked')?.value ||
          mode;
        if (!Number.isInteger(count) || count < 1) {
          S.toast('抽取人数需为大于 0 的整数', 'error');
          return false;
        }
        const payload = { title, prizeId, count, mode: choseMode };
        if (editing) {
          if (hasWinners) {
            await adminApi(
              `/api/admin/events/${encodeURIComponent(state.event.id)}/rounds/${encodeURIComponent(round.id)}`,
              { method: 'PATCH', body: { title } }
            );
          } else {
            await adminApi(
              `/api/admin/events/${encodeURIComponent(state.event.id)}/rounds/${encodeURIComponent(round.id)}`,
              { method: 'PATCH', body: payload }
            );
          }
          S.toast('轮次已更新', 'success');
        } else {
          await adminApi(`/api/admin/events/${encodeURIComponent(state.event.id)}/rounds`, {
            method: 'POST',
            body: payload,
          });
          S.toast('轮次已添加', 'success');
        }
        await reloadWorkspace({ render: true });
        return true;
      },
    });
  }

  /* ------------------------------------------------------------------ */
  /* Manual participant modal                                            */
  /* ------------------------------------------------------------------ */

  function openParticipantModal() {
    openModal({
      eyebrow: '手动补录',
      title: '手动补录来宾',
      description: '适用于无法扫码的来宾。补录后会生成同样有效的电子抽奖券。',
      submitText: '完成补录',
      body: `
        <div class="form-grid">
          <div class="form-row">
            <div class="field">
              <label for="manualName">姓名</label>
              <input class="input" id="manualName" name="name" type="text" maxlength="24" required>
            </div>
            <div class="field">
              <label for="manualPhone">手机号</label>
              <input class="input" id="manualPhone" name="phone" type="tel" maxlength="11" inputmode="numeric" required>
            </div>
          </div>
          <div class="field">
            <label for="manualDept">所属部门 <span class="field-hint">选填</span></label>
            <input class="input" id="manualDept" name="department" type="text" maxlength="30">
          </div>
        </div>`,
      onMount: (form) => {
        const phone = document.getElementById('manualPhone');
        phone.addEventListener('input', () => {
          phone.value = phone.value.replace(/[^\d]/g, '').slice(0, 11);
        });
      },
      onSubmit: async (formData) => {
        const name = String(formData.get('name') || '').trim();
        const phone = String(formData.get('phone') || '').replace(/[^\d]/g, '');
        if (!name) {
          S.toast('请填写姓名', 'error');
          return false;
        }
        if (!/^1\d{10}$/.test(phone)) {
          S.toast('请输入 11 位手机号码', 'error');
          return false;
        }
        await adminApi(`/api/admin/events/${encodeURIComponent(state.event.id)}/participants`, {
          method: 'POST',
          body: { name, phone, department: String(formData.get('department') || '').trim() },
        });
        await reloadWorkspace({ render: true });
        S.toast('来宾已补录，抽奖券已生成', 'success');
        return true;
      },
    });
  }

  /* ------------------------------------------------------------------ */
  /* API actions                                                         */
  /* ------------------------------------------------------------------ */

  async function applyBaseUrl(url) {
    try {
      await adminApi('/api/admin/settings', { method: 'PATCH', body: { publicBaseUrl: url } });
      state.system.publicBaseUrl = url.replace(/\/+$/, '');
      await reloadWorkspace({ render: false });
      renderView(state.view);
      S.toast('访问地址已更新，请重新展示二维码', 'success');
    } catch (error) {
      S.toast(error.message || '地址更新失败', 'error');
    }
  }

  function exportParticipants() {
    if (!state.event) return;
    const rows = [
      ['抽奖券号', '姓名', '部门', '手机号', '抽奖状态', '签到时间', '签到方式'],
      ...[...state.event.participants]
        .sort((a, b) => Number(a.ticketNo) - Number(b.ticketNo))
        .map((participant) => [
          participant.ticketNo,
          participant.name,
          participant.department,
          participant.phone,
          participant.hasWon ? '已中奖' : '未中奖',
          S.formatDate(participant.checkedInAt),
          participant.source === 'manual' ? '后台补录' : '扫码签到',
        ]),
    ];
    downloadCsv(`${state.event.name}-签到名单.csv`, rows);
    S.toast('签到名单已导出', 'success');
  }

  function exportWinners() {
    if (!state.event) return;
    if (!state.event.winners.length) {
      S.toast('还没有产生中奖记录', 'error');
      return;
    }
    const rows = [
      ['轮次', '奖品', '抽奖券号', '姓名', '部门', '中奖时间'],
      ...state.event.winners.map((winner) => [
        winner.roundTitle,
        winner.prizeName,
        winner.ticketNo,
        winner.name,
        winner.department,
        S.formatDate(winner.wonAt),
      ]),
    ];
    downloadCsv(`${state.event.name}-中奖名单.csv`, rows);
    S.toast('中奖名单已导出', 'success');
  }

  function downloadCsv(filename, rows) {
    const csv = '\ufeff' + rows.map((row) => row.map(csvCell).join(',')).join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = filename.replace(/[\\/:*?"<>|]/g, '-');
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(link.href), 2000);
  }

  function csvCell(value) {
    return `"${String(value == null ? '' : value).replace(/"/g, '""')}"`;
  }

  /* ------------------------------------------------------------------ */
  /* Draw overlay                                                        */
  /* ------------------------------------------------------------------ */

  function drawClass(count) {
    if (count === 1) return 'count-1';
    if (count > 16) return 'count-many is-dense';
    if (count > 8) return 'count-many';
    return '';
  }

  function slotMarkup(name = '?', ticketNo = '—', department = '等待开始', extraClass = 'placeholder') {
    return `<div class="draw-slot ${extraClass}">
      <span class="slot-no">编号 ${esc(ticketNo)}</span>
      <strong>${esc(name)}</strong>
      <small>${esc(department)}</small>
    </div>`;
  }

  function openDrawOverlay(roundId) {
    const round = state.event.rounds.find((item) => item.id === roundId);
    if (!round) return;
    const complete = round.status === 'completed';
    const sequential = round.mode === 'one-by-one';
    const drawn = round.winners?.length || 0;
    const remaining = Math.max(0, Number(round.count) - drawn);
    state.selectedRoundId = round.id;
    state.drawInProgress = false;
    state.drawPhase = complete ? 'revealed' : 'idle';
    clearInterval(state.drawTimer);
    state.drawTimer = null;
    clearNameRiver();
    el.drawOverlay.hidden = false;
    lockBody();
    el.drawOverlay.classList.remove('is-rolling', 'is-revealed', 'is-resolving');
    el.drawControls.hidden = false;
    el.drawAfter.hidden = true;
    el.drawAnotherBtn.hidden = true;
    el.drawNextBtn.hidden = true;
    el.drawError.hidden = true;
    el.drawClose.disabled = false;
    el.drawStart.disabled = false;
    el.drawRoller.setAttribute('aria-live', 'polite');
    el.drawMetaKicker.textContent = complete ? '本轮完成' : sequential && drawn ? '逐位抽取中' : '准备抽奖';
    el.drawMetaCount.textContent = complete
      ? `${drawn} 位中奖者 · 本轮已揭晓`
      : `${drawn} / ${round.count} 已抽出 · ${state.event.stats.eligibleCount} 位可参与`;
    el.drawScreenLink.href = state.event.links.screen;
    el.drawTitle.textContent = complete ? '这些名字，已被好运选中。' : drawn ? '继续，把好运抽完。' : '幸运，正在路上。';
    el.drawPrizeLine.textContent = `${round.title} · ${round.prizeName} · 已抽出 ${drawn}/${round.count} 位`;
    el.drawHint.hidden = false;
    startDrawMusic();

    if (!complete) {
      setLaunchState(
        sequential ? (drawn > 0 ? `开始抽取第 ${drawn + 1} 位` : '开始抽取第一位') : '开启本轮抽奖',
        '点击开始',
        'start'
      );
    }

    if (complete) {
      const displayCount = round.winners.length;
      el.drawRoller.className = `draw-roller ${drawClass(displayCount)}`.trim();
      renderDrawWinners(round.winners);
      el.drawStart.disabled = true;
      el.drawControls.hidden = true;
      el.drawAfter.hidden = false;
      el.drawStageLabel.textContent = '幸运来宾';
      el.drawMetaKicker.textContent = '本轮完成';
      el.drawHint.textContent = '本轮结果已记录，可在抽奖现场撤销后重新抽取';
      return;
    }

    el.drawStageLabel.textContent = drawn ? '继续抽奖' : '幸运时刻';
    el.drawHint.textContent = sequential
      ? `第一次点击开始滚动名字，第二次点击停止并揭晓第 ${drawn + 1} 位`
      : '第一次点击开始滚动名字，第二次点击停止并揭晓结果';
    const displayCount = sequential ? 1 : Math.min(remaining || round.count, 24);
    el.drawRoller.className = `draw-roller ${drawClass(displayCount)}`.trim();
    el.drawRoller.innerHTML = Array.from({ length: displayCount }, () =>
      slotMarkup('?', '—', sequential ? '逐位抽取' : '等待开始', 'placeholder')
    ).join('');
  }

  function closeDrawOverlay(force = false) {
    if (state.drawInProgress && !force) return;
    clearInterval(state.drawTimer);
    state.drawTimer = null;
    clearNameRiver();
    el.drawOverlay.hidden = true;
    el.drawOverlay.classList.remove('is-rolling', 'is-revealed', 'is-resolving');
    state.drawInProgress = false;
    state.drawPhase = 'idle';
    stopDrawMusic();
    if (el.winnerCheer) {
      try {
        el.drawCue.pause();
        el.winnerCheer.pause();
      } catch {
        /* Ignore. */
      }
    }
    lockBody();
    reloadWorkspace({ render: true });
  }

  function renderDrawWinners(winners) {
    el.drawRoller.className = `draw-roller ${drawClass(winners.length)}`.trim();
    el.drawRoller.innerHTML = winners
      .map(
        (winner, index) => `
        <div class="draw-slot is-winner" style="animation-delay:${index * 55}ms">
          <span class="slot-no">编号 ${esc(winner.ticketNo)}</span>
          <strong>${esc(winner.name)}</strong>
          <small>${esc(winner.department || '现场嘉宾')}</small>
        </div>`
      )
      .join('');
  }

  function setLaunchState(label, sub, mode = 'start') {
    const labelNode = el.drawStart.querySelector('.draw-launch-label');
    const subNode = el.drawStart.querySelector('.draw-launch-sub');
    if (labelNode) labelNode.textContent = label;
    if (subNode) subNode.textContent = sub;
    el.drawStart.classList.toggle('is-stop', mode === 'stop');
    el.drawStart.classList.toggle('is-resolving', mode === 'resolving');
  }

  function buildNameRiver(eligible) {
    if (!el.drawNameRiver) return;
    const names = eligible.map((participant) => participant.name).filter(Boolean);
    if (!names.length) {
      el.drawNameRiver.innerHTML = '';
      return;
    }
    const groupNames = [];
    const quantity = Math.max(24, Math.min(36, names.length * 3));
    for (let i = 0; i < quantity; i += 1) groupNames.push(names[i % names.length]);
    const groupHtml = groupNames.map((name) => `<span>${esc(name)}</span>`).join('');
    el.drawNameRiver.innerHTML = [0, 1, 2]
      .map(
        () => `<div class="name-river-row">
          <div class="name-river-track">
            <div class="name-river-group">${groupHtml}</div>
            <div class="name-river-group">${groupHtml}</div>
          </div>
        </div>`
      )
      .join('');
  }

  function clearNameRiver() {
    if (!el.drawNameRiver) return;
    el.drawNameRiver.innerHTML = '';
  }

  function announceDrawStart(round) {
    if (!round || !state.event) return;
    adminApi(
      `/api/admin/events/${encodeURIComponent(state.event.id)}/rounds/${encodeURIComponent(round.id)}/draw/start`,
      { method: 'POST' }
    ).catch(() => {
      /* The live screen is a bonus mirror; the local stage must keep working. */
    });
  }

  function announceDrawCancel(round) {
    if (!round || !state.event) return;
    adminApi(
      `/api/admin/events/${encodeURIComponent(state.event.id)}/rounds/${encodeURIComponent(round.id)}/draw/cancel`,
      { method: 'POST' }
    ).catch(() => {
      /* Ignore mirror errors. */
    });
  }

  /* ------------------------------------------------------------------ */
  /* Draw music & sound effects                                          */
  /* ------------------------------------------------------------------ */

  let audioContext = null;
  let musicFadeTimer = null;
  let rollTickCounter = 0;
  let audioPreview = null;
  let audioPreviewKind = null;

  function currentAudioConfig() {
    return (
      state.event?.audio || {
        backgroundMusic: '/assets/draw-music.wav',
        drawSound: '/assets/draw-cue.wav',
        winSound: '/assets/winner-cheer.wav',
        backgroundEnabled: true,
        drawEnabled: true,
        winEnabled: true,
      }
    );
  }

  function syncAudioSources() {
    const audio = currentAudioConfig();
    const pairs = [
      [el.drawMusic, audio.backgroundMusic],
      [el.drawCue, audio.drawSound],
      [el.winnerCheer, audio.winSound],
    ];
    for (const [element, url] of pairs) {
      if (!element || !url) continue;
      const absolute = new URL(url, window.location.href).href;
      if (element.src !== absolute) {
        element.src = absolute;
        try {
          element.load();
        } catch {
          /* Ignore. */
        }
      }
    }
  }

  function ensureAudioContext() {
    if (!state.musicOn) return null;
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) return null;
    if (!audioContext) audioContext = new AudioContextClass();
    if (audioContext.state === 'suspended') audioContext.resume().catch(() => {});
    return audioContext;
  }

  function scheduleTone(frequency, duration, options = {}) {
    const ctx = ensureAudioContext();
    if (!ctx) return;
    const startAt = ctx.currentTime + (options.delay || 0);
    const oscillator = ctx.createOscillator();
    const gain = ctx.createGain();
    oscillator.type = options.type || 'sine';
    oscillator.frequency.setValueAtTime(frequency, startAt);
    if (options.endFrequency) {
      oscillator.frequency.exponentialRampToValueAtTime(
        Math.max(20, options.endFrequency),
        startAt + duration
      );
    }
    const volume = options.volume == null ? 0.04 : options.volume;
    gain.gain.setValueAtTime(0.0001, startAt);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, volume), startAt + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, startAt + duration);
    oscillator.connect(gain);
    gain.connect(ctx.destination);
    oscillator.start(startAt);
    oscillator.stop(startAt + duration + 0.03);
  }

  function playNoiseBurst(duration = 0.25, volume = 0.02, highpass = 1400) {
    const ctx = ensureAudioContext();
    if (!ctx) return;
    const length = Math.max(1, Math.floor(ctx.sampleRate * duration));
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i += 1) {
      data[i] = (Math.random() * 2 - 1) * (1 - i / length) ** 2;
    }
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.value = highpass;
    const gain = ctx.createGain();
    gain.gain.value = volume;
    source.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    source.start();
  }

  function playStartWhoosh() {
    if (!state.musicOn || currentAudioConfig().drawEnabled === false) return;
    syncAudioSources();
    if (!el.drawCue) return;
    try {
      el.drawCue.pause();
      el.drawCue.currentTime = 0;
      el.drawCue.volume = 0.52;
      const promise = el.drawCue.play();
      if (promise && promise.catch) promise.catch(() => {});
    } catch {
      /* Ignore. */
    }
  }

  function playRollTick() {
    if (!state.musicOn || currentAudioConfig().drawEnabled === false) return;
    scheduleTone(1250, 0.045, {
      type: 'triangle',
      endFrequency: 820,
      volume: 0.014,
    });
  }

  function playStopImpact() {
    if (!state.musicOn || currentAudioConfig().drawEnabled === false) return;
    scheduleTone(170, 0.55, {
      type: 'sine',
      endFrequency: 42,
      volume: 0.2,
    });
    playNoiseBurst(0.55, 0.055, 240);
  }

  function playWinnerCheer() {
    if (!state.musicOn || currentAudioConfig().winEnabled === false || !el.winnerCheer) return;
    syncAudioSources();
    try {
      el.winnerCheer.pause();
      el.winnerCheer.currentTime = 0;
      el.winnerCheer.volume = 0.58;
      const promise = el.winnerCheer.play();
      if (promise && promise.catch) promise.catch(() => {});
    } catch {
      /* Browsers can block audio until the first gesture. */
    }
  }

  function playWinnerFanfare() {
    if (!state.musicOn) return;
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((note, index) => {
      scheduleTone(note, 0.7, {
        type: 'triangle',
        delay: index * 0.09,
        volume: 0.055,
      });
      scheduleTone(note * 2, 0.5, {
        type: 'sine',
        delay: index * 0.09 + 0.015,
        volume: 0.017,
      });
    });
    [523.25, 659.25, 783.99].forEach((note) => {
      scheduleTone(note, 1.5, { type: 'sine', delay: 0.4, volume: 0.025 });
    });
    playNoiseBurst(0.8, 0.018, 2600);
  }

  function updateSoundButton() {
    if (!el.drawSoundButton) return;
    el.drawSoundButton.classList.toggle('is-on', state.musicOn);
    el.drawSoundButton.setAttribute('aria-pressed', String(state.musicOn));
    el.drawSoundButton.setAttribute('aria-label', state.musicOn ? '关闭抽奖声音' : '开启抽奖声音');
    if (el.drawSoundText) el.drawSoundText.textContent = state.musicOn ? '声音开' : '声音关';
  }

  function fadeMusicTo(targetVolume, duration = 650) {
    if (!el.drawMusic) return;
    clearInterval(musicFadeTimer);
    const startVolume = el.drawMusic.volume;
    const startedAt = performance.now();
    musicFadeTimer = window.setInterval(() => {
      const progress = Math.min(1, (performance.now() - startedAt) / duration);
      el.drawMusic.volume = Math.max(
        0,
        Math.min(1, startVolume + (targetVolume - startVolume) * progress)
      );
      if (progress >= 1) {
        clearInterval(musicFadeTimer);
        musicFadeTimer = null;
      }
    }, 35);
  }

  function startDrawMusic() {
    if (!el.drawMusic || !state.musicOn || currentAudioConfig().backgroundEnabled === false) {
      if (el.drawMusic) {
        try {
          el.drawMusic.pause();
        } catch {
          /* Ignore. */
        }
      }
      updateSoundButton();
      return;
    }
    syncAudioSources();
    ensureAudioContext();
    try {
      el.drawMusic.volume = 0;
      if (el.drawMusic.paused || el.drawMusic.ended) el.drawMusic.currentTime = 0;
      const playPromise = el.drawMusic.play();
      if (playPromise && playPromise.then) {
        playPromise
          .then(() => {
            if (state.musicOn) fadeMusicTo(0.32, 900);
          })
          .catch(() => {
            state.musicOn = false;
            updateSoundButton();
          });
      } else {
        fadeMusicTo(0.32, 900);
      }
    } catch {
      state.musicOn = false;
      updateSoundButton();
    }
  }

  function stopDrawMusic() {
    if (!el.drawMusic) return;
    fadeMusicTo(0, 500);
    window.setTimeout(() => {
      if (!state.musicOn || el.drawOverlay.hidden) {
        try {
          el.drawMusic.pause();
        } catch {
          /* Ignore. */
        }
        el.drawMusic.currentTime = 0;
      }
    }, 540);
  }

  function toggleDrawMusic() {
    state.musicOn = !state.musicOn;
    try {
      window.localStorage.setItem('coffee_gala_sound_on', state.musicOn ? '1' : '0');
    } catch {
      /* Storage is optional. */
    }
    updateSoundButton();
    if (state.musicOn) {
      startDrawMusic();
      playRollTick();
    } else {
      clearInterval(musicFadeTimer);
      musicFadeTimer = null;
      try {
        el.drawMusic.pause();
        el.drawCue.pause();
        el.winnerCheer.pause();
      } catch {
        /* Ignore. */
      }
    }
  }

  function beginRoll(round) {
    if (!round || round.status === 'completed') return;
    if (state.drawPhase === 'rolling' || state.drawPhase === 'resolving') return;
    const eligible = state.event.eligibleParticipants || [];
    const sequential = round.mode === 'one-by-one';
    const alreadyDrawn = round.winners?.length || 0;
    const remaining = Math.max(0, Number(round.count) - alreadyDrawn);
    const drawCount = sequential ? 1 : remaining;
    if (remaining <= 0) return;
    if (eligible.length < drawCount) {
      S.toast(
        drawCount === 1
          ? '当前没有可参与抽奖的未中奖来宾'
          : `可参与来宾只有 ${eligible.length} 人，少于本轮待抽的 ${drawCount} 人`,
        'error'
      );
      return;
    }

    state.selectedRoundId = round.id;
    state.drawPhase = 'rolling';
    state.drawInProgress = true;
    if (el.winnerCheer) {
      el.winnerCheer.pause();
      el.winnerCheer.currentTime = 0;
    }
    clearInterval(state.drawTimer);
    state.drawTimer = null;
    el.drawError.hidden = true;
    el.drawClose.disabled = true;
    el.drawStart.disabled = false;
    el.drawControls.hidden = false;
    el.drawAfter.hidden = true;
    el.drawAnotherBtn.hidden = true;
    el.drawNextBtn.hidden = true;
    el.drawOverlay.classList.add('is-rolling');
    el.drawOverlay.classList.remove('is-revealed', 'is-resolving');
    setLaunchState('停止抽奖', '再次点击停止', 'stop');
    el.drawStageLabel.textContent = sequential
      ? `现场抽奖 · 抽取第 ${alreadyDrawn + 1} 位`
      : '现场抽奖 · 名字飞速划过';
    el.drawTitle.textContent = '让好运，发生。';
    el.drawPrizeLine.textContent = `${round.title} · ${round.prizeName} · 已抽出 ${alreadyDrawn}/${round.count} 位`;
    el.drawHint.textContent = '第一次点击开始滚动，第二次点击停止并揭晓结果';
    el.drawMetaKicker.textContent = '正在抽取';
    el.drawMetaCount.textContent = `${eligible.length} 个名字正在等待今晚的好运`;
    el.drawRoller.setAttribute('aria-live', 'off');
    buildNameRiver(eligible);
    announceDrawStart(round);
    rollTickCounter = 0;
    if (el.drawMusic.paused) startDrawMusic();
    playStartWhoosh();

    const displayCount = sequential ? 1 : Math.min(drawCount, 24);
    el.drawRoller.className = `draw-roller ${drawClass(displayCount)} is-rolling`.trim();
    el.drawRoller.innerHTML = Array.from({ length: displayCount }, () =>
      slotMarkup('?', '—', '...', '')
    ).join('');
    const slots = Array.from(el.drawRoller.querySelectorAll('.draw-slot'));

    function tick() {
      rollTickCounter += 1;
      if (rollTickCounter % 5 === 0) playRollTick();
      for (const slot of slots) {
        const person = randomItem(eligible);
        const no = slot.querySelector('.slot-no');
        const name = slot.querySelector('strong');
        const dept = slot.querySelector('small');
        if (person) {
          if (no) no.textContent = `编号 ${person.ticketNo}`;
          if (name) name.textContent = person.name;
          if (dept) dept.textContent = person.department || '现场嘉宾';
        }
      }
    }
    tick();
    if (!S.prefersReducedMotion()) {
      state.drawTimer = window.setInterval(tick, 68);
    }
  }

  async function stopRoll(round) {
    if (state.drawPhase !== 'rolling') return;
    clearInterval(state.drawTimer);
    state.drawTimer = null;
    state.drawPhase = 'resolving';
    state.drawInProgress = true;
    el.drawOverlay.classList.add('is-resolving');
    el.drawStart.disabled = true;
    setLaunchState('正在揭晓…', '正在揭晓', 'resolving');
    el.drawHint.textContent = '名字已经停下，正在确认今晚的幸运结果…';
    el.drawStageLabel.textContent = '正在揭晓';
    el.drawTitle.textContent = '让好运，停在这一刻。';
    playStopImpact();
    await wait(520);

    try {
      const result = await adminApi(
        `/api/admin/events/${encodeURIComponent(state.event.id)}/rounds/${encodeURIComponent(round.id)}/draw`,
        { method: 'POST' }
      );
      state.event = result.event;
      state.selectedRoundId = round.id;
      state.drawPhase = 'revealed';
      state.drawInProgress = false;
      const winners = result.winners || [];
      const updatedRound = state.event.rounds.find((item) => item.id === round.id) || round;
      const sequential = updatedRound.mode === 'one-by-one';
      const totalDrawn = updatedRound.winners?.length || winners.length;
      const complete = updatedRound.status === 'completed';
      const stillRemaining = Math.max(0, Number(updatedRound.count) - totalDrawn);
      el.drawRoller.setAttribute('aria-live', 'polite');
      renderDrawWinners(winners);
      el.drawOverlay.classList.remove('is-rolling', 'is-resolving');
      el.drawOverlay.classList.add('is-revealed');
      el.drawTitle.textContent =
        sequential && !complete
          ? `第 ${totalDrawn} 位幸运儿，诞生了。`
          : winners.length === 1
            ? '今晚的幸运儿，就是这位来宾。'
            : '今晚的幸运儿，诞生了。';
      el.drawPrizeLine.textContent = `${updatedRound.title} · ${updatedRound.prizeName} · 已抽出 ${totalDrawn}/${updatedRound.count} 位`;
      el.drawStageLabel.textContent = sequential
        ? `幸运来宾 · ${totalDrawn} / ${updatedRound.count}`
        : `幸运来宾 · ${winners.length} 位`;
      el.drawMetaKicker.textContent = complete ? '本轮完成' : '逐位抽取中';
      el.drawMetaCount.textContent = complete
        ? `${state.event.stats.awarded} / ${state.event.stats.totalPrizes} 份已揭晓`
        : `本轮还剩 ${stillRemaining} 位 · 结果已同步大屏`;
      el.drawHint.textContent = complete
        ? '中奖结果已实时同步至现场大屏，并写入中奖记录'
        : `本轮已抽出 ${totalDrawn} / ${updatedRound.count} 位，点击「开始抽下一位」继续`;
      el.drawControls.hidden = true;
      el.drawAfter.hidden = false;
      el.drawAnotherBtn.hidden = !(sequential && !complete);
      if (sequential && !complete) {
        el.drawAnotherBtn.innerHTML = `开始抽下一位（还剩 ${stillRemaining} 位） <span class="arrow">→</span>`;
      }

      let nextRound = null;
      if (complete) {
        nextRound = state.event.rounds.find(
          (item) => item.status !== 'completed' && item.id !== round.id
        );
      }
      el.drawNextBtn.hidden = !nextRound;
      if (nextRound) {
        el.drawNextBtn.dataset.roundId = nextRound.id;
        el.drawNextBtn.innerHTML = `继续下一轮 <span class="arrow">→</span>`;
      }
      el.drawClose.disabled = false;
      window.setTimeout(() => {
        S.confetti({
          count: sequential ? 120 : 190,
          y: window.innerHeight * 0.32,
          duration: sequential ? 3400 : 4600,
        });
        playWinnerCheer();
      }, 100);
    } catch (error) {
      state.drawPhase = 'idle';
      state.drawInProgress = false;
      announceDrawCancel(round);
      el.drawOverlay.classList.remove('is-rolling', 'is-resolving');
      el.drawError.textContent = error.message || '抽奖失败，请重试';
      el.drawError.hidden = false;
      el.drawClose.disabled = false;
      el.drawStart.disabled = false;
      el.drawControls.hidden = false;
      el.drawAfter.hidden = true;
      el.drawRoller.setAttribute('aria-live', 'polite');
      setLaunchState('重新开始', '重试', 'start');
      el.drawHint.textContent = '本次未完成抽取，请检查后重试';
      S.toast(error.message || '抽奖失败，请重试', 'error');
    }
  }

  /* ------------------------------------------------------------------ */
  /* Global bindings                                                     */
  /* ------------------------------------------------------------------ */

  function bindGlobalEvents() {
    el.loginForm.addEventListener('submit', handleLogin);
    el.passwordToggle.addEventListener('click', () => {
      const visible = el.password.type === 'text';
      el.password.type = visible ? 'password' : 'text';
      el.passwordToggle.textContent = visible ? '显示' : '隐藏';
    });

    document.querySelectorAll('.admin-nav-item').forEach((button) => {
      button.addEventListener('click', () => navigate(button.dataset.view));
    });

    el.topbarScreenQrToggle.addEventListener('change', async () => {
      if (!state.event) return;
      const next = el.topbarScreenQrToggle.checked;
      el.topbarScreenQrToggle.disabled = true;
      try {
        await updateScreenQrVisibility(next);
      } catch (error) {
        el.topbarScreenQrToggle.checked = !next;
        S.toast(error.message || '大屏二维码设置失败', 'error');
      } finally {
        el.topbarScreenQrToggle.disabled = false;
      }
    });

    el.eventSelect.addEventListener('change', async () => {
      const id = el.eventSelect.value;
      if (!id || id === state.activeEventId) return;
      state.participantQuery = '';
      state.participantPage = 1;
      state.selectedRoundId = null;
      try {
        renderSkeleton();
        await selectEvent(id, { render: true });
      } catch (error) {
        S.toast(error.message || '活动切换失败', 'error');
      }
    });

    el.topbarLogout.addEventListener('click', () => signOut());
    el.sidebarLogout.addEventListener('click', () => signOut());

    el.mobileMenu.addEventListener('click', () => {
      el.sidebar.classList.add('is-open');
      el.sidebarScrim.hidden = false;
    });
    el.sidebarClose.addEventListener('click', closeSidebar);
    el.sidebarScrim.addEventListener('click', closeSidebar);

    el.drawClose.addEventListener('click', () => closeDrawOverlay());
    el.drawFinish.addEventListener('click', () => closeDrawOverlay());
    el.drawSoundButton.addEventListener('click', toggleDrawMusic);
    el.drawStart.addEventListener('click', () => {
      const round = state.event.rounds.find((item) => item.id === state.selectedRoundId);
      if (!round) return;
      if (state.drawPhase === 'rolling') stopRoll(round);
      else if (state.drawPhase === 'idle') beginRoll(round);
    });
    el.drawAnotherBtn.addEventListener('click', () => {
      const round = state.event.rounds.find((item) => item.id === state.selectedRoundId);
      if (round && round.status !== 'completed') beginRoll(round);
    });
    el.drawNextBtn.addEventListener('click', () => {
      const nextId = el.drawNextBtn.dataset.roundId;
      if (nextId) openDrawOverlay(nextId);
    });
    el.drawScreenLink.addEventListener('click', () => {
      if (state.event) el.drawScreenLink.href = state.event.links.screen;
    });

    window.addEventListener('hashchange', () => {
      if (state.suppressHash) {
        state.suppressHash = false;
        return;
      }
      const view = getViewFromHash();
      if (view && view !== state.view && !el.appView.hidden) renderView(view);
    });

    document.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape') return;
      if (state.modalOpen) {
        closeModal();
        return;
      }
      if (!el.drawOverlay.hidden && !state.drawInProgress) closeDrawOverlay();
    });

    el.content.addEventListener('click', handleContentClick);
    el.modalBackdrop.addEventListener('click', (event) => {
      if (event.target === el.modalBackdrop) closeModal();
    });
    el.modalHost.addEventListener('click', (event) => {
      if (event.target.closest('[data-modal-close]')) closeModal();
    });

    window.addEventListener('beforeunload', () => {
      if (state.stream) state.stream.close();
      clearInterval(state.drawTimer);
      if (el.drawMusic) {
        try {
          el.drawMusic.pause();
          el.drawCue.pause();
          el.winnerCheer.pause();
        } catch {
          /* Ignore. */
        }
      }
    });
  }

  function closeSidebar() {
    el.sidebar.classList.remove('is-open');
    el.sidebarScrim.hidden = true;
  }

  async function handleContentClick(event) {
    const trigger = event.target.closest('[data-action]');
    if (!trigger || trigger.disabled) return;
    const action = trigger.dataset.action;
    try {
      switch (action) {
        case 'reload':
          window.location.reload();
          break;
        case 'create-event':
          openEventModal();
          break;
        case 'edit-event': {
          const summary = state.events.find((item) => item.id === trigger.dataset.id);
          if (summary) {
            const data = await adminApi(`/api/admin/events/${encodeURIComponent(summary.id)}`);
            openEventModal(data.event);
          }
          break;
        }
        case 'open-event': {
          const id = trigger.dataset.id;
          await selectEvent(id, { render: false });
          navigate('checkin');
          break;
        }
        case 'goto-view':
          navigate(trigger.dataset.view);
          break;
        case 'copy-checkin':
          if (state.event) {
            await S.copyText(state.event.links.checkin);
            S.toast('签到链接已复制', 'success');
          }
          break;
        case 'use-lan-url':
          await applyBaseUrl(trigger.dataset.url);
          break;
        case 'manual-add':
          openParticipantModal();
          break;
        case 'export-participants':
          exportParticipants();
          break;
        case 'export-winners':
          exportWinners();
          break;
        case 'remove-participant': {
          const participant = state.event.participants.find((item) => item.id === trigger.dataset.id);
          if (!participant) break;
          confirmDialog({
            title: '移除此位来宾？',
            message: `将移除 <strong>${esc(participant.name)}</strong>（#${esc(participant.ticketNo)}）的签到记录和抽奖券。此操作不可撤销。`,
            confirmLabel: '确认移除',
            onConfirm: async () => {
              await adminApi(
                `/api/admin/events/${encodeURIComponent(state.event.id)}/participants/${encodeURIComponent(participant.id)}`,
                { method: 'DELETE' }
              );
              await reloadWorkspace({ render: true });
              S.toast('来宾已移除', 'success');
            },
          });
          break;
        }
        case 'participant-page': {
          const pages = Math.max(1, Math.ceil(participantsForDisplay().length / PAGE_SIZE));
          state.participantPage = clamp(
            state.participantPage + (trigger.dataset.page === 'prev' ? -1 : 1),
            1,
            pages
          );
          renderParticipantTable();
          break;
        }
        case 'add-prize':
          openPrizeModal();
          break;
        case 'edit-prize': {
          const prize = state.event.prizes.find((item) => item.id === trigger.dataset.id);
          if (prize) openPrizeModal(prize);
          break;
        }
        case 'delete-prize': {
          const prize = state.event.prizes.find((item) => item.id === trigger.dataset.id);
          if (!prize) break;
          confirmDialog({
            title: '删除这份奖品？',
            message: `将删除奖品「<strong>${esc(prize.name)}</strong>」。如果它已被轮次使用，需要先删除相关轮次。`,
            confirmLabel: '删除奖品',
            onConfirm: async () => {
              await adminApi(
                `/api/admin/events/${encodeURIComponent(state.event.id)}/prizes/${encodeURIComponent(prize.id)}`,
                { method: 'DELETE' }
              );
              await reloadWorkspace({ render: true });
              S.toast('奖品已删除', 'success');
            },
          });
          break;
        }
        case 'add-round':
          openRoundModal();
          break;
        case 'edit-round': {
          const round = state.event.rounds.find((item) => item.id === trigger.dataset.id);
          if (round) openRoundModal(round);
          break;
        }
        case 'delete-round': {
          const round = state.event.rounds.find((item) => item.id === trigger.dataset.id);
          if (!round) break;
          confirmDialog({
            title: '删除这个轮次？',
            message: `将删除「<strong>${esc(round.title)}</strong>」。只有未开奖的轮次可以删除。`,
            confirmLabel: '删除轮次',
            onConfirm: async () => {
              await adminApi(
                `/api/admin/events/${encodeURIComponent(state.event.id)}/rounds/${encodeURIComponent(round.id)}`,
                { method: 'DELETE' }
              );
              await reloadWorkspace({ render: true });
              S.toast('轮次已删除', 'success');
            },
          });
          break;
        }
        case 'reset-round': {
          const round = state.event.rounds.find((item) => item.id === trigger.dataset.id);
          if (!round) break;
          confirmDialog({
            title: '撤销本轮中奖结果？',
            message: `将清空「<strong>${esc(round.title)}</strong>」的 ${round.winners.length} 位中奖记录，来宾会重新回到可抽奖池。撤销后可以重新抽取。`,
            confirmLabel: '确认撤销',
            onConfirm: async () => {
              await adminApi(
                `/api/admin/events/${encodeURIComponent(state.event.id)}/rounds/${encodeURIComponent(round.id)}/reset`,
                { method: 'POST', body: { confirm: true } }
              );
              state.selectedRoundId = round.id;
              await reloadWorkspace({ render: true });
              S.toast('本轮结果已撤销', 'success');
            },
          });
          break;
        }
        case 'go-draw': {
          state.selectedRoundId = trigger.dataset.id;
          navigate('draw');
          break;
        }
        case 'select-round':
          state.selectedRoundId = trigger.dataset.id;
          renderDraw();
          break;
        case 'open-draw':
          openDrawOverlay(trigger.dataset.id);
          break;
        case 'open-screen':
          if (state.event) window.open(state.event.links.screen, '_blank', 'noopener');
          break;
        case 'toggle-screen-qr':
          if (state.event) {
            await updateScreenQrVisibility(state.event.showScreenQr === false);
          }
          break;
        case 'preview-audio':
          previewAudioSetting(trigger.dataset.kind);
          break;
        case 'reset-audio':
          await resetAudioSetting(trigger.dataset.kind);
          break;
        default:
          break;
      }
    } catch (error) {
      S.toast(error.message || '操作失败，请重试', 'error');
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot, { once: true });
  } else {
    boot();
  }
})();