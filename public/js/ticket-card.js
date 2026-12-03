(function () {
  'use strict';

  const S = window.GALA;

  function render(container, ticket, options = {}) {
    if (!container || !ticket) return;
    const event = ticket.event || {};
    const brand = String(event.brand || '咖啡年会').trim();
    const qr = S.qrSrc(ticket.links.ticket, 420);
    const checkedAt = ticket.checkedInAt
      ? `${S.formatDateShort(ticket.checkedInAt)} ${S.formatTime(ticket.checkedInAt)}`
      : '—';

    container.innerHTML = `
      <article class="eticket ${options.className || ''}">
        <div class="eticket-inner-line" aria-hidden="true"></div>
        <div class="eticket-top">
          <div class="eticket-brand">
            <span class="eticket-brand-mark">咖</span>
            <div>
              <strong>${S.escapeHtml(brand)}</strong>
              <small>年度抽奖 · 电子入场</small>
            </div>
          </div>
          <div class="eticket-kind">
            <span>入场凭证</span>
            <strong>电子抽奖券</strong>
          </div>
        </div>

        <div class="eticket-body">
          <div class="eticket-event">
            <span class="eticket-overline">入场凭证 · 幸运抽奖</span>
            <h2>${S.escapeHtml(event.name || '年会盛典')}</h2>
            <p>${S.escapeHtml(S.formatDate(event.date))}${event.venue ? ` · ${S.escapeHtml(event.venue)}` : ''}</p>
          </div>

          <div class="eticket-name-row">
            <div class="eticket-guest">
              <span>来宾姓名</span>
              <strong>${S.escapeHtml(ticket.name)}</strong>
              <small>${S.escapeHtml(ticket.department || '现场嘉宾')}</small>
            </div>
            <div class="eticket-number">
              <span>编号</span>
              <strong>${S.escapeHtml(ticket.ticketNo)}</strong>
            </div>
          </div>
        </div>

        <div class="eticket-divider" aria-hidden="true">
          <span class="ticket-notch notch-left"></span>
          <span class="ticket-notch notch-right"></span>
        </div>

        <div class="eticket-stub">
          <div class="eticket-qr">
            <img src="${qr}" alt="抽奖券二维码" width="96" height="96">
          </div>
          <div class="eticket-stub-info">
            <span>票券编号</span>
            <strong>${S.escapeHtml(ticket.code)}</strong>
            <small>开奖时请出示这张券</small>
          </div>
          <div class="eticket-checkin-time">
            <span>已签到</span>
            <strong>${S.escapeHtml(checkedAt)}</strong>
            <small>${S.escapeHtml(ticket.phoneMasked || '')}</small>
          </div>
        </div>

        <div class="eticket-footer">
          <span>好咖啡，好运气。</span>
          <span>不可兑换现金 · 仅限本人使用</span>
        </div>
      </article>
    `;
  }

  window.TicketCard = { render };
})();