(function () {
  'use strict';

  const S = window.GALA;
  const pathParts = window.location.pathname.split('/').filter(Boolean);
  const eventCode = decodeURIComponent(pathParts[pathParts.length - 1] || '').toUpperCase();
  const storageKey = `coffee_gala_ticket_${eventCode}`;

  const el = {
    loader: document.getElementById('pageLoader'),
    loading: document.getElementById('stateLoading'),
    error: document.getElementById('stateError'),
    closed: document.getElementById('stateClosed'),
    form: document.getElementById('stateForm'),
    ticket: document.getElementById('stateTicket'),
    panel: document.getElementById('checkinPanel'),
    formEl: document.getElementById('checkinForm'),
    name: document.getElementById('nameInput'),
    phone: document.getElementById('phoneInput'),
    department: document.getElementById('departmentInput'),
    nameError: document.getElementById('nameError'),
    phoneError: document.getElementById('phoneError'),
    formError: document.getElementById('formError'),
    submit: document.getElementById('checkinSubmit'),
    ticketMount: document.getElementById('ticketMount'),
    ticketGuestName: document.getElementById('ticketGuestName'),
    ticketEyebrow: document.getElementById('ticketEyebrow'),
    ticketHelper: document.getElementById('ticketHelperText'),
    viewFull: document.getElementById('viewFullTicket'),
    restart: document.getElementById('restartCheckin'),
    findTicket: document.getElementById('findTicketBtn'),
    panelCount: document.getElementById('panelCount'),
    errorText: document.getElementById('errorText'),
  };

  let currentEvent = null;
  let currentTicket = null;
  let stream = null;

  function getSavedCode() {
    try {
      return window.localStorage.getItem(storageKey);
    } catch {
      return null;
    }
  }

  function saveCode(code) {
    try {
      window.localStorage.setItem(storageKey, code);
    } catch {
      /* Storage may be unavailable in private mode. */
    }
  }

  function clearSavedCode() {
    try {
      window.localStorage.removeItem(storageKey);
    } catch {
      /* Ignore. */
    }
  }

  function showState(target) {
    [el.loading, el.error, el.closed, el.form, el.ticket].forEach((node) => {
      if (node) node.hidden = node !== target;
    });
  }

  function statusPill(status) {
    const meta = S.statusMeta(status);
    document.getElementById('eventStatusText').textContent = meta.label;
    const pill = document.getElementById('eventStatusPill');
    pill.className = `pill ${status === 'checkin' || status === 'live' ? 'pill-dark' : 'pill-dark'}`;
  }

  function renderEvent(event) {
    document.body.dataset.theme = event.theme || 'classic';
    document.title = `扫码签到 · ${event.name}`;
    document.getElementById('eventName').textContent = event.name;
    document.getElementById('eventDate').textContent = S.formatDate(event.date);
    document.getElementById('eventVenue').textContent = event.venue || '地点待定';
    document.getElementById('eventCodeLabel').textContent = event.code;
    document.getElementById('eventCheckinCount').textContent = S.formatNumber(event.stats.checkedIn);
    document.getElementById('eventPrizeCount').textContent = S.formatNumber(event.stats.totalPrizes);
    document.getElementById('eventRoundCount').textContent = S.formatNumber(event.stats.rounds);
    el.panelCount.textContent = S.formatNumber(event.stats.checkedIn);
    statusPill(event.status);
  }

  function resetFieldErrors() {
    el.nameError.hidden = true;
    el.phoneError.hidden = true;
    el.formError.hidden = true;
    el.name.removeAttribute('aria-invalid');
    el.phone.removeAttribute('aria-invalid');
  }

  function showFieldError(field, message) {
    if (field === 'name') {
      el.nameError.textContent = message;
      el.nameError.hidden = false;
      el.name.setAttribute('aria-invalid', 'true');
      el.name.focus();
      return;
    }
    el.phoneError.textContent = message;
    el.phoneError.hidden = false;
    el.phone.setAttribute('aria-invalid', 'true');
    el.phone.focus();
  }

  function showTicket(ticket, options = {}) {
    currentTicket = ticket;
    saveCode(ticket.code);
    window.TicketCard.render(el.ticketMount, ticket);
    el.ticketGuestName.textContent = ticket.name;
    el.ticketEyebrow.textContent = options.recovered ? "欢迎回来 · 已找回" : "已入场";
    el.ticketHelper.textContent = options.recovered
      ? '欢迎回来。我们已为你找回之前领取的抽奖券。'
      : '这是你的专属电子抽奖券，请留在手机里。';
    el.viewFull.onclick = () => {
      window.location.href = `/ticket/${encodeURIComponent(ticket.code)}`;
    };
    showState(el.ticket);
    if (window.innerWidth < 920) {
      window.setTimeout(() => el.panel.scrollIntoView({ behavior: 'smooth', block: 'start' }), 80);
    }
  }

  function showClosed() {
    const savedCode = getSavedCode();
    el.findTicket.hidden = !savedCode;
    if (savedCode) {
      el.findTicket.onclick = async () => {
        S.setButtonLoading(el.findTicket, true, '查找中…');
        try {
          const data = await S.api(`/api/public/tickets/${encodeURIComponent(savedCode)}`);
          if (data.ticket.event.code !== currentEvent.code) throw new Error('这张券不属于本场活动');
          showTicket(data.ticket, { recovered: true });
        } catch (error) {
          S.toast(error.message || '没有找到抽奖券', 'error');
        } finally {
          S.setButtonLoading(el.findTicket, false);
        }
      };
    }
    showState(el.closed);
  }

  async function recoverSavedTicket() {
    const code = getSavedCode();
    if (!code) return false;
    try {
      const data = await S.api(`/api/public/tickets/${encodeURIComponent(code)}`);
      if (!data.ticket || data.ticket.event.code !== currentEvent.code) return false;
      showTicket(data.ticket, { recovered: true });
      return true;
    } catch {
      clearSavedCode();
      return false;
    }
  }

  function subscribe() {
    if (!window.EventSource || stream || !currentEvent) return;
    try {
      stream = new EventSource(`/api/public/events/${encodeURIComponent(currentEvent.code)}/stream`);
      stream.addEventListener('update', (event) => {
        try {
          const data = JSON.parse(event.data);
          if ((data.type === 'checkin' || data.type === 'participant-deleted') && typeof data.count === 'number') {
            document.getElementById('eventCheckinCount').textContent = S.formatNumber(data.count);
            el.panelCount.textContent = S.formatNumber(data.count);
          }
        } catch {
          /* Ignore malformed events. */
        }
      });
    } catch {
      /* EventSource is optional. */
    }
  }

  async function handleSubmit(event) {
    event.preventDefault();
    resetFieldErrors();
    const name = el.name.value.trim();
    const phone = el.phone.value.replace(/[^\d]/g, '');
    if (!name) {
      showFieldError('name', '请填写你的姓名');
      return;
    }
    if (!/^1\d{10}$/.test(phone)) {
      showFieldError('phone', '请输入 11 位手机号码');
      return;
    }

    S.setButtonLoading(el.submit, true, '正在生成抽奖券…');
    try {
      const data = await S.api(`/api/public/events/${encodeURIComponent(currentEvent.code)}/checkin`, {
        method: 'POST',
        body: {
          name,
          phone,
          department: el.department.value.trim(),
          existingTicketCode: getSavedCode() || '',
        },
      });
      if (currentEvent) currentEvent.stats.checkedIn += data.created ? 1 : 0;
      showTicket(data.ticket, { recovered: Boolean(data.duplicate || data.recovered) });
      if (data.duplicate) S.toast('这个手机号已领过券，已为你找回', 'success');
      if (data.created) {
        S.confetti({ count: 130, y: window.innerHeight * 0.34, duration: 4200 });
      }
      subscribe();
    } catch (error) {
      el.formError.textContent = error.message || '签到失败，请稍后再试';
      el.formError.hidden = false;
    } finally {
      S.setButtonLoading(el.submit, false);
    }
  }

  function restart() {
    if (!currentTicket) return;
    const previous = currentTicket;
    clearSavedCode();
    currentTicket = null;
    el.ticketMount.innerHTML = '';
    el.formEl.reset();
    resetFieldErrors();
    showState(el.form);
    el.name.focus();
    S.toast(`已退出 ${previous.name} 的抽奖券，可重新登记`, '');
  }

  async function boot() {
    try {
      const data = await S.api(`/api/public/events/${encodeURIComponent(eventCode)}`);
      currentEvent = data.event;
      renderEvent(currentEvent);
      subscribe();

      const recovered = await recoverSavedTicket();
      if (recovered) {
        el.loader.classList.add('is-hidden');
        return;
      }

      if (currentEvent.status === 'ended' || !currentEvent.checkinOpen) {
        showClosed();
      } else {
        showState(el.form);
      }
    } catch (error) {
      el.errorText.textContent = error.message || '请确认二维码链接是否完整。';
      showState(el.error);
    } finally {
      window.setTimeout(() => el.loader.classList.add('is-hidden'), 220);
    }
  }

  el.formEl.addEventListener('submit', handleSubmit);
  el.name.addEventListener('input', () => {
    el.nameError.hidden = true;
    el.name.removeAttribute('aria-invalid');
  });
  el.phone.addEventListener('input', () => {
    el.phone.value = el.phone.value.replace(/[^\d]/g, '').slice(0, 11);
    el.phoneError.hidden = true;
    el.phone.removeAttribute('aria-invalid');
  });
  el.restart.addEventListener('click', restart);
  window.addEventListener('beforeunload', () => {
    if (stream) stream.close();
  });

  boot();
})();