(function () {
  'use strict';

  const S = window.GALA;
  const loader = document.getElementById('pageLoader');
  const ribbon = document.getElementById('eventRibbon');
  const otherSection = document.getElementById('otherEvents');
  const eventsGrid = document.getElementById('eventsGrid');

  function setText(id, value) {
    const node = document.getElementById(id);
    if (node) node.textContent = value;
  }

  function animateNumber(node, target) {
    if (!node) return;
    const end = Number(target) || 0;
    if (S.prefersReducedMotion()) {
      node.textContent = S.formatNumber(end);
      return;
    }
    const duration = 900;
    const start = performance.now();
    function tick(now) {
      const progress = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      node.textContent = S.formatNumber(Math.round(end * eased));
      if (progress < 1) requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
  }

  function featuredEvent(event) {
    document.body.dataset.theme = event.theme || 'classic';
    setText('heroEventName', event.name);
    setText(
      'heroEventMeta',
      `${S.formatDateShort(event.date)} · ${S.formatTime(event.date)}`
    );
    setText('heroEventCode', event.code);
    document.getElementById('heroQr').src = S.qrSrc(event.links.checkin, 320);

    setText('ribbonName', event.name);
    setText(
      'ribbonMeta',
      `${S.formatDate(event.date)}${event.venue ? ` · ${event.venue}` : ''}`
    );
    setText('ribbonCode', event.code);
    const status = S.statusMeta(event.status);
    setText('ribbonStatus', status.label);
    const pill = document.querySelector('#eventRibbon .pill');
    if (pill) pill.className = `pill ${status.className}`;
    const link = document.getElementById('ribbonLink');
    link.href = event.links.checkin;
    ribbon.hidden = false;

    setText('inviteDate', S.formatDate(event.date));
    setText('inviteVenue', event.venue || '地点待定');
    setText('inviteEventName', event.name);
    setText('inviteCode', `活动编号 · ${event.code}`);
    document.getElementById('inviteQr').src = S.qrSrc(event.links.checkin, 520);

    const heroCta = document.getElementById('heroCta');
    heroCta.href = event.links.checkin;
    document.getElementById('inviteCta').href = event.links.checkin;

    animateNumber(document.getElementById('metaSeats'), event.stats.checkedIn);
    animateNumber(document.getElementById('metaPrizes'), event.stats.totalPrizes);
    animateNumber(document.getElementById('metaRounds'), event.stats.rounds);

    document.title = `${event.name} · 咖啡年会`;
  }

  function emptyState() {
    document.body.dataset.theme = 'classic';
    setText('heroEventName', '等待下一场相聚');
    setText('heroEventMeta', '活动正在筹备中');
    setText('heroEventCode', '敬请期待');
    setText('ribbonName', '活动正在筹备中');
    setText('ribbonMeta', '新的幸运，正在路上');
    setText('ribbonCode', '—');
    setText('inviteDate', '敬请期待');
    setText('inviteVenue', '咖啡年会');
    setText('inviteEventName', '等待下一场相聚');
    setText('inviteCode', '敬请期待');
    setText('metaSeats', '—');
    setText('metaPrizes', '—');
    setText('metaRounds', '—');

    const heroCta = document.getElementById('heroCta');
    heroCta.href = '/admin';
    heroCta.querySelector('span').textContent = '前往后台创建活动';
    const inviteCta = document.getElementById('inviteCta');
    inviteCta.href = '/admin';
    inviteCta.querySelector('span').textContent = '前往后台创建活动';

    document.getElementById('heroQr').style.opacity = '0.25';
    document.getElementById('inviteQr').style.opacity = '0.25';
    ribbon.hidden = true;
  }

  function renderOtherEvents(events) {
    if (events.length < 2) {
      otherSection.hidden = true;
      return;
    }
    otherSection.hidden = false;
    eventsGrid.innerHTML = events
      .slice(1)
      .map(
        (event) => `
        <article class="event-card reveal">
          <div class="event-card-top">
            <span class="pill ${S.statusMeta(event.status).className}"><span class="dot"></span>${S.statusMeta(event.status).label}</span>
          </div>
          <h3>${S.escapeHtml(event.name)}</h3>
          <div>
            <p class="event-meta">${S.escapeHtml(S.formatDate(event.date))}${event.venue ? ` · ${S.escapeHtml(event.venue)}` : ''}</p>
            <p class="event-meta" style="margin-top:4px">${S.formatNumber(event.stats.checkedIn)} 位来宾 · ${S.formatNumber(event.stats.totalPrizes)} 份好礼</p>
          </div>
          <div class="event-foot">
            <span class="mono">${S.escapeHtml(event.code)}</span>
            <a class="link-arrow" href="${S.escapeHtml(event.links.checkin)}">进入活动 <span aria-hidden="true">→</span></a>
          </div>
        </article>`
      )
      .join('');
    observeReveals();
  }

  function observeReveals() {
    if (S.prefersReducedMotion() || !('IntersectionObserver' in window)) return;
    const items = document.querySelectorAll(
      '.ritual-head, .ritual-card, .invitation-copy, .invitation-qr-card, .event-card, .section-head'
    );
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            entry.target.classList.add('is-visible');
            observer.unobserve(entry.target);
          }
        }
      },
      { threshold: 0.12, rootMargin: '0px 0px -40px 0px' }
    );
    items.forEach((item) => {
      if (!item.classList.contains('reveal')) item.classList.add('reveal');
      observer.observe(item);
    });
  }

  async function boot() {
    try {
      const data = await S.api('/api/public/events');
      const events = data.events || [];
      if (events.length) {
        featuredEvent(events[0]);
        renderOtherEvents(events);
      } else {
        emptyState();
      }
    } catch (error) {
      emptyState();
      S.toast(error.message || '活动信息加载失败，请稍后刷新', 'error');
    } finally {
      window.setTimeout(() => loader.classList.add('is-hidden'), 260);
      observeReveals();
    }
  }

  boot();
})();