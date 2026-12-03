(function () {
  'use strict';

  const S = window.GALA;
  const parts = window.location.pathname.split('/').filter(Boolean);
  const eventCode = decodeURIComponent(parts[parts.length - 1] || '').toUpperCase();
  const clockNode = document.getElementById('screenClock');
  const fullscreenButton = document.getElementById('fullscreenButton');
  const emptyNode = document.getElementById('screenEmpty');
  const frame = document.getElementById('screenFrame');
  const stage = document.getElementById('screenStage');
  const liveRoll = document.getElementById('screenLiveRoll');
  const liveRollRiver = document.getElementById('screenRollRiver');
  const liveRollName = document.getElementById('screenRollName');
  const liveRollCenter = document.querySelector('.live-roll-center');
  const winnerReveal = document.getElementById('screenWinnerReveal');
  const winnerRevealNames = document.getElementById('winnerRevealNames');
  const screenCheer = document.getElementById('screenCheer');
  const screenMusic = document.getElementById('screenMusic');
  const screenDrawCue = document.getElementById('screenDrawCue');
  const screenSoundButton = document.getElementById('screenSoundButton');
  const screenSoundText = document.getElementById('screenSoundText');
  const screenAudioGate = document.getElementById('screenAudioGate');
  const screenAudioEnable = document.getElementById('screenAudioEnable');
  const screenAudioSkip = document.getElementById('screenAudioSkip');

  let currentEvent = null;
  let stream = null;
  let lastWinnerCounts = {};
  let firstLoad = true;
  let loadInFlight = false;
  let pendingLoad = null;
  let pollTimer = null;
  let rollNameTimer = null;
  let rollSafetyTimer = null;
  let rollNames = [];
  let winnerRevealTimer = null;
  let winnerRevealLeaveTimer = null;
  let screenSoundEnabled = false;
  let screenAudioContext = null;
  let screenMusicRestoreTimer = null;

  function setText(id, value) {
    const node = document.getElementById(id);
    if (node) node.textContent = value;
  }

  function tickClock() {
    if (clockNode) clockNode.textContent = S.formatClock(new Date());
  }

  function snapshotWinnerCounts(event) {
    return Object.fromEntries(event.rounds.map((round) => [round.id, round.winners.length]));
  }

  function winnersWereAdded(event) {
    return event.rounds.some(
      (round) => round.winners.length > Number(lastWinnerCounts[round.id] || 0)
    );
  }

  function showEmpty(message) {
    emptyNode.hidden = false;
    setText('screenEmptyText', message);
  }

  function renderWinners(round) {
    const list = document.getElementById('winnersList');
    const winners = round?.winners || [];
    list.className = 'winners-list';
    if (winners.length > 8) list.classList.add('count-many', 'count-dense');
    else if (winners.length > 1) list.classList.add('count-many');

    if (!winners.length) {
      list.innerHTML = `
        <div class="winners-empty">
          <span class="empty-star">✦</span>
          <p>等待第一个名字<br>被今晚念到</p>
        </div>`;
      return;
    }

    list.innerHTML = winners
      .map(
        (winner, index) => `
        <div class="winner-entry" style="animation-delay:${index * 70}ms">
          <span class="winner-number">${String(index + 1).padStart(2, '0')}</span>
          <div class="winner-entry-main">
            <strong>${S.escapeHtml(winner.name)}</strong>
            <small>${S.escapeHtml(winner.department || '现场嘉宾')}</small>
          </div>
          <span class="winner-ticket">编号 ${S.escapeHtml(winner.ticketNo)}</span>
        </div>`
      )
      .join('');
  }

  function renderTicker(event) {
    const track = document.getElementById('tickerTrack');
    let items = [];
    if (event.recentWinners.length) {
      items = event.recentWinners.map(
        (winner) =>
          `<span>${S.escapeHtml(winner.name)} · #${S.escapeHtml(winner.ticketNo)} · ${S.escapeHtml(winner.prizeName)}</span>`
      );
    } else {
      items = [
        '<span>好咖啡，好运气。</span>',
        '<span>扫码 · 签到 · 把好运带回家</span>',
        '<span>咖啡年会 · 年度盛会</span>',
      ];
    }
    const repeated = [...items, ...items].join('');
    track.innerHTML = repeated;
    track.style.animationDuration = `${Math.max(24, items.length * 5 + 6)}s`;
  }

  function renderEvent(event) {
    currentEvent = event;
    document.body.dataset.theme = event.theme || 'classic';
    syncScreenAudioSources();
    document.title = `${event.name} · 现场大屏`;
    document.getElementById('screenQr').src = S.qrSrc(event.links.checkin, 600);
    setText('screenEventName', event.name);
    setText(
      'screenEventMeta',
      `${S.formatDate(event.date)}${event.venue ? ` · ${event.venue}` : ''}`
    );
    setText('footerEventCode', event.code);
    setText('screenCheckedIn', S.formatNumber(event.stats.checkedIn));

    const liveMeta = S.statusMeta(event.status);
    setText('screenLiveText', event.status === 'ended' ? '已结束' : '现场');
    const live = document.getElementById('screenLive');
    if (event.status === 'ended') {
      live.style.opacity = '0.45';
      setText('stageStatusText', '本场活动已结束');
    } else {
      live.style.opacity = '1';
    }

    const qrSection = document.getElementById('screenQrPanel');
    if (qrSection) qrSection.hidden = event.showScreenQr === false;
    const qrOpen = event.checkinOpen && event.status !== 'ended';
    qrSection?.classList.toggle('is-closed', !qrOpen);
    setText('screenQrTitle', qrOpen ? '扫码签到' : '签到已结束');
    setText('screenQrDesc', qrOpen ? '领取你的电子抽奖券' : '中奖来宾请留在现场');

    const latest = event.latestRound;
    const upcoming = event.upcomingRound;
    const focus = latest || upcoming;
    const isComplete = Boolean(latest && latest.status === 'completed');
    const isDrawing = Boolean(latest && latest.status === 'drawing');
    const isResult = isComplete || isDrawing;

    if (!focus) {
      setText('stageEyebrow', '准备开始');
      setText('stageIndex', '咖啡年会');
      setText('stageEmblem', '✦');
      setText('stageTitle', '今晚的幸运，\n马上揭晓。');
      setText('stagePrize', '活动正在准备中');
      setText('stageCount', '—');
      setText('stageCountLabel', '位幸运儿');
      setText('stageStatusText', '等待开启');
      setText('winnersCount', '00');
      setText('winnersMeta', '每轮从未中奖来宾中抽取');
      setText('winnersTitle', '今晚的幸运儿');
      document.getElementById('stageUpnext').hidden = true;
      renderWinners(null);
      renderTicker(event);
      return;
    }

    const roundIndex = event.rounds.findIndex((round) => round.id === focus.id) + 1;
    setText(
      'stageEyebrow',
      isDrawing
        ? '逐位揭晓中'
        : isComplete
          ? '本轮已揭晓'
          : '即将开始'
    );
    setText(
      'stageIndex',
      `第 ${String(roundIndex).padStart(2, '0')} 轮 / 共 ${String(event.rounds.length).padStart(2, '0')} 轮`
    );
    setText('stageEmblem', focus.prizeIcon || '✦');
    setText('stageTitle', focus.title);
    setText(
      'stagePrize',
      isDrawing
        ? `${focus.prizeName} · 已抽出 ${focus.winners.length} / ${focus.count} 位`
        : isComplete
          ? `${focus.prizeName} · ${focus.winners.length} 位幸运儿已诞生`
          : `${focus.prizeName} · 本轮抽取 ${focus.count} 位`
    );
    setText('stageCount', isResult ? focus.winners.length : focus.count);
    setText('stageCountLabel', isDrawing ? '位已揭晓' : '位幸运儿');
    setText(
      'stageStatusText',
      event.status === 'ended'
        ? '本场活动已结束'
        : isDrawing
          ? '逐位抽取中'
          : isComplete
            ? '本轮已开奖'
            : liveMeta.label === '抽奖进行中'
              ? '抽奖进行中'
              : '等待开启'
    );
    setText('winnersTitle', isResult ? '本轮幸运儿' : '今晚的幸运儿');
    setText('winnersCount', String(isResult ? focus.winners.length : 0).padStart(2, '0'));
    setText(
      'winnersMeta',
      isDrawing
        ? `${focus.prizeName} · 已揭晓 ${focus.winners.length} / ${focus.count} 位`
        : isComplete
          ? `${focus.prizeName} · ${focus.winners.length} 位`
          : '每轮从未中奖来宾中抽取'
    );

    const upnext = isComplete ? event.upcomingRound : null;
    const upnextNode = document.getElementById('stageUpnext');
    if (upnext) {
      upnextNode.hidden = false;
      setText('stageUpnextText', `${upnext.title} · ${upnext.count} 位`);
    } else {
      upnextNode.hidden = true;
    }

    renderWinners(isResult ? focus : null);
    renderTicker(event);

    if (
      screenSoundEnabled &&
      liveRoll &&
      liveRoll.hidden &&
      winnerReveal &&
      winnerReveal.hidden
    ) {
      startScreenMusic(0.16);
    }
  }

  function celebrate() {
    if (!stage) return;
    stage.classList.remove('is-celebrating');
    void stage.offsetWidth;
    stage.classList.add('is-celebrating');
    S.confetti({
      count: 190,
      y: window.innerHeight * 0.3,
      duration: 5000,
      spread: 1.1,
      colors: ['#d9ab70', '#f6e6ca', '#b96b42', '#8aa084', '#fffaf2', '#9a6e3a'],
    });
    window.setTimeout(() => stage.classList.remove('is-celebrating'), 1600);
  }

  async function load(options = {}) {
    if (loadInFlight) {
      pendingLoad = {
        celebrate: Boolean(options.celebrate) || Boolean(pendingLoad?.celebrate),
      };
      return;
    }
    loadInFlight = true;
    try {
      const data = await S.api(`/api/public/events/${encodeURIComponent(eventCode)}`);
      const event = data.event;
      const gainedWinners = !firstLoad && winnersWereAdded(event);
      renderEvent(event);
      emptyNode.hidden = true;
      if (gainedWinners) stopScreenRoll();
      if (options.celebrate || gainedWinners) celebrate();
      lastWinnerCounts = snapshotWinnerCounts(event);
      firstLoad = false;
    } catch (error) {
      if (!currentEvent) showEmpty(error.message || '活动信息加载失败，请刷新页面');
    } finally {
      loadInFlight = false;
      if (pendingLoad) {
        const next = pendingLoad;
        pendingLoad = null;
        window.setTimeout(() => load(next), 80);
      }
    }
  }

  function buildRollRiver(names) {
    if (!liveRollRiver) return;
    const safeNames = names.filter(Boolean);
    if (!safeNames.length) {
      liveRollRiver.innerHTML = '';
      return;
    }
    const groupSize = Math.max(20, Math.min(32, safeNames.length * 2));
    const groupNames = [];
    for (let i = 0; i < groupSize; i += 1) {
      groupNames.push(safeNames[i % safeNames.length]);
    }
    const groupHtml = groupNames
      .map((name) => `<span>${S.escapeHtml(name)}</span>`)
      .join('');
    liveRollRiver.innerHTML = [0, 1, 2, 3]
      .map(
        () => `<div class="roll-screen-row">
          <div class="roll-screen-track">
            <div class="roll-screen-group">${groupHtml}</div>
            <div class="roll-screen-group">${groupHtml}</div>
          </div>
        </div>`
      )
      .join('');
  }

  function pickRollName() {
    if (!liveRollName || !rollNames.length) return;
    const name = rollNames[Math.floor(Math.random() * rollNames.length)];
    liveRollName.textContent = name;
  }

  function startScreenRoll(data) {
    if (!liveRoll) return;
    hideAudioGate();
    clearTimeout(screenMusicRestoreTimer);
    screenMusicRestoreTimer = null;
    if (screenSoundEnabled) {
      startScreenMusic(0.24);
      playScreenDrawCue();
    }
    if (screenCheer) {
      try {
        screenCheer.pause();
      } catch {
        /* Ignore. */
      }
    }
    clearInterval(rollNameTimer);
    clearTimeout(rollSafetyTimer);
    rollNames = Array.isArray(data.names) && data.names.length
      ? data.names
      : currentEvent?.rounds.flatMap((round) => round.winners.map((winner) => winner.name)) || ['幸运来宾'];
    if (!rollNames.length) rollNames = ['幸运来宾'];

    setText('screenRollRound', data.title || '现场抽奖');
    setText(
      'screenRollPrize',
      `${data.prizeName || '神秘奖品'} · ${data.mode === 'one-by-one' ? '逐位抽取' : '同时抽取'}`
    );
    setText('screenRollTicket', '等待停止 · 正在抽取');
    if (liveRollCenter) liveRollCenter.classList.add('is-flicking');
    buildRollRiver(rollNames);
    liveRoll.hidden = false;
    emptyNode.hidden = true;
    pickRollName();
    rollNameTimer = window.setInterval(pickRollName, 55);
    rollSafetyTimer = window.setTimeout(stopScreenRoll, 60000);
  }

  function stopScreenRoll() {
    clearInterval(rollNameTimer);
    clearTimeout(rollSafetyTimer);
    rollNameTimer = null;
    rollSafetyTimer = null;
    rollNames = [];
    if (!liveRoll) return;
    liveRoll.hidden = true;
    if (liveRollCenter) liveRollCenter.classList.remove('is-flicking');
    if (liveRollRiver) liveRollRiver.innerHTML = '';
  }

  function currentScreenAudioConfig() {
    return (
      currentEvent?.audio || {
        backgroundMusic: '/assets/draw-music.wav',
        drawSound: '/assets/draw-cue.wav',
        winSound: '/assets/winner-cheer.wav',
        backgroundEnabled: true,
        drawEnabled: true,
        winEnabled: true,
      }
    );
  }

  function syncScreenAudioSources() {
    const audio = currentScreenAudioConfig();
    for (const [element, url] of [
      [screenMusic, audio.backgroundMusic],
      [screenDrawCue, audio.drawSound],
      [screenCheer, audio.winSound],
    ]) {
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
    if (audio.backgroundEnabled === false && screenMusic) {
      try {
        screenMusic.pause();
      } catch {
        /* Ignore. */
      }
    }
  }

  function updateScreenSoundButton() {
    if (!screenSoundButton) return;
    screenSoundButton.classList.toggle('is-on', screenSoundEnabled);
    screenSoundButton.setAttribute('aria-pressed', String(screenSoundEnabled));
    screenSoundButton.setAttribute('aria-label', screenSoundEnabled ? '关闭现场音效' : '开启现场音效');
    if (screenSoundText) screenSoundText.textContent = screenSoundEnabled ? '音效开' : '开启音效';
  }

  function playUnlockChime() {
    try {
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      if (!AudioContextClass) return;
      if (!screenAudioContext) screenAudioContext = new AudioContextClass();
      if (screenAudioContext.state === 'suspended') screenAudioContext.resume().catch(() => {});
      const ctx = screenAudioContext;
      [1046.5, 1318.5].forEach((frequency, index) => {
        const start = ctx.currentTime + index * 0.11;
        const oscillator = ctx.createOscillator();
        const gain = ctx.createGain();
        oscillator.type = 'sine';
        oscillator.frequency.value = frequency;
        gain.gain.setValueAtTime(0.0001, start);
        gain.gain.exponentialRampToValueAtTime(0.05, start + 0.012);
        gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.5);
        oscillator.connect(gain);
        gain.connect(ctx.destination);
        oscillator.start(start);
        oscillator.stop(start + 0.55);
      });
    } catch {
      /* Sound remains enabled; the media elements can still play. */
    }
  }

  function startScreenMusic(volume = 0.16) {
    if (!screenSoundEnabled || !screenMusic) return;
    if (currentScreenAudioConfig().backgroundEnabled === false) return;
    syncScreenAudioSources();
    try {
      screenMusic.volume = Math.max(0, Math.min(1, volume));
      if (screenMusic.paused) {
        const promise = screenMusic.play();
        if (promise && promise.catch) promise.catch(() => {});
      }
    } catch {
      /* Ignore. */
    }
  }

  function setScreenMusicVolume(volume) {
    if (!screenMusic) return;
    screenMusic.volume = Math.max(0, Math.min(1, volume));
  }

  function hideAudioGate() {
    if (screenAudioGate) screenAudioGate.hidden = true;
  }

  function enableScreenSound(withChime = false) {
    if (screenSoundEnabled) return;
    screenSoundEnabled = true;
    updateScreenSoundButton();
    hideAudioGate();
    try {
      screenCheer.load();
      screenMusic.load();
    } catch {
      /* The next playback will attempt to load. */
    }
    startScreenMusic(0.16);
    if (withChime) playUnlockChime();
  }

  function disableScreenSound() {
    screenSoundEnabled = false;
    updateScreenSoundButton();
    clearTimeout(screenMusicRestoreTimer);
    screenMusicRestoreTimer = null;
    try {
      screenMusic.pause();
      screenDrawCue.pause();
      screenCheer.pause();
    } catch {
      /* Ignore. */
    }
  }

  function toggleScreenSound() {
    if (screenSoundEnabled) disableScreenSound();
    else enableScreenSound(true);
  }

  function playScreenDrawCue() {
    if (!screenSoundEnabled || !screenDrawCue) return;
    if (currentScreenAudioConfig().drawEnabled === false) return;
    syncScreenAudioSources();
    try {
      screenDrawCue.pause();
      screenDrawCue.currentTime = 0;
      screenDrawCue.volume = 0.5;
      const promise = screenDrawCue.play();
      if (promise && promise.catch) promise.catch(() => {});
    } catch {
      /* Ignore. */
    }
  }

  function playScreenCheer() {
    if (!screenSoundEnabled || !screenCheer) return;
    if (currentScreenAudioConfig().winEnabled === false) return;
    syncScreenAudioSources();
    if (screenDrawCue) {
      try {
        screenDrawCue.pause();
      } catch {
        /* Ignore. */
      }
    }
    setScreenMusicVolume(0.07);
    clearTimeout(screenMusicRestoreTimer);
    screenMusicRestoreTimer = window.setTimeout(() => {
      setScreenMusicVolume(0.16);
    }, 5600);
    try {
      screenCheer.pause();
      screenCheer.currentTime = 0;
      screenCheer.volume = 0.62;
      const promise = screenCheer.play();
      if (promise && promise.catch) {
        promise.catch(() => {
          screenSoundEnabled = false;
          updateScreenSoundButton();
        });
      }
    } catch {
      screenSoundEnabled = false;
      updateScreenSoundButton();
    }
  }

  function hideWinnerReveal(immediate = false) {
    clearTimeout(winnerRevealTimer);
    clearTimeout(winnerRevealLeaveTimer);
    winnerRevealTimer = null;
    winnerRevealLeaveTimer = null;
    if (!winnerReveal || winnerReveal.hidden) return;
    if (immediate) {
      winnerReveal.hidden = true;
      winnerReveal.classList.remove('is-leaving');
      if (screenSoundEnabled) setScreenMusicVolume(0.16);
      return;
    }
    winnerReveal.classList.add('is-leaving');
    winnerRevealLeaveTimer = window.setTimeout(() => {
      winnerReveal.hidden = true;
      winnerReveal.classList.remove('is-leaving');
      if (screenSoundEnabled) setScreenMusicVolume(0.16);
    }, 560);
  }

  function showWinnerReveal(data) {
    if (!winnerReveal || !winnerRevealNames) return;
    const winners = Array.isArray(data.winners) ? data.winners.filter((winner) => winner && winner.name) : [];
    if (!winners.length) return;
    clearTimeout(winnerRevealTimer);
    clearTimeout(winnerRevealLeaveTimer);
    winnerReveal.classList.remove('is-leaving');
    winnerRevealNames.className =
      'winner-reveal-names' +
      (winners.length > 1 ? ' names-many' : '') +
      (winners.length > 4 ? ' names-dense' : '');
    winnerRevealNames.innerHTML = winners
      .map(
        (winner) => `
        <div class="reveal-winner">
          <span>编号 ${S.escapeHtml(winner.ticketNo || '—')}</span>
          <strong>${S.escapeHtml(winner.name)}</strong>
          <small>${S.escapeHtml(winner.department || '现场嘉宾')}</small>
        </div>`
      )
      .join('');
    setText('winnerRevealRound', winners[0].roundTitle || '幸运时刻');
    setText(
      'winnerRevealPrize',
      `${data.prizeName || winners[0].prizeName || '今晚的好礼'} · ${winners.length} 位幸运儿${
        data.complete ? ' · 本轮完成' : ''
      }`
    );
    winnerReveal.hidden = false;
    playScreenCheer();
    S.confetti({
      count: winners.length === 1 ? 210 : 155,
      y: window.innerHeight * 0.34,
      duration: 5000,
      spread: 1.05,
    });
    winnerRevealTimer = window.setTimeout(() => hideWinnerReveal(), 7200);
  }

  function connectStream() {
    if (!window.EventSource || stream) return;
    try {
      stream = new EventSource(`/api/public/events/${encodeURIComponent(eventCode)}/stream`);
      stream.addEventListener('update', (event) => {
        let data = {};
        try {
          data = JSON.parse(event.data);
        } catch {
          /* Ignore malformed events. */
        }
        const type = data.type || '';
        if (type === 'draw-start') {
          hideWinnerReveal(true);
          startScreenRoll(data);
          return;
        }
        if (type === 'draw-cancel') {
          stopScreenRoll();
          hideWinnerReveal(true);
          return;
        }
        if (type === 'draw') {
          stopScreenRoll();
          showWinnerReveal(data);
          window.setTimeout(() => load({ celebrate: false }), 140);
          return;
        }
        if (type === 'reset') {
          hideWinnerReveal(true);
        }
        window.setTimeout(() => load(), 220);
      });
    } catch {
      stream = null;
    }
  }

  function toggleFullscreen() {
    if (!document.fullscreenElement) {
      const request = document.documentElement.requestFullscreen?.();
      if (request && request.catch) request.catch(() => S.toast('浏览器未允许全屏显示', 'error'));
    } else {
      document.exitFullscreen?.();
    }
  }

  fullscreenButton.addEventListener('click', toggleFullscreen);
  screenSoundButton?.addEventListener('click', (event) => {
    event.stopPropagation();
    toggleScreenSound();
  });
  screenAudioEnable?.addEventListener('click', () => {
    enableScreenSound(true);
    hideAudioGate();
  });
  screenAudioSkip?.addEventListener('click', () => {
    hideAudioGate();
  });
  document.addEventListener('fullscreenchange', () => {
    fullscreenButton.style.opacity = document.fullscreenElement ? '1' : '0.55';
  });
  updateScreenSoundButton();
  if (screenAudioGate) screenAudioGate.hidden = false;

  tickClock();
  window.setInterval(tickClock, 1000);
  load().then(connectStream);
  pollTimer = window.setInterval(() => load(), 45000);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) load();
  });
  window.addEventListener('beforeunload', () => {
    if (stream) stream.close();
    window.clearInterval(pollTimer);
    clearInterval(rollNameTimer);
    clearTimeout(rollSafetyTimer);
    clearTimeout(winnerRevealTimer);
    clearTimeout(winnerRevealLeaveTimer);
    clearTimeout(screenMusicRestoreTimer);
    if (screenCheer) {
      try {
        screenCheer.pause();
        screenMusic.pause();
        screenDrawCue.pause();
      } catch {
        /* Ignore. */
      }
    }
  });
})();