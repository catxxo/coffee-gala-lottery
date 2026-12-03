(function () {
  'use strict';

  const S = window.GALA;
  const parts = window.location.pathname.split('/').filter(Boolean);
  const ticketCode = decodeURIComponent(parts[parts.length - 1] || '');
  const stage = document.getElementById('ticketStage');
  const actions = document.getElementById('ticketActions');
  const note = document.getElementById('ticketPageNote');
  const head = document.getElementById('ticketPageHead');
  const sub = document.getElementById('ticketPageSub');
  const back = document.getElementById('backToEvent');
  const checkinLink = document.getElementById('eventCheckinLink');
  const copyButton = document.getElementById('copyTicketLink');

  function showMissing(message) {
    head.querySelector('h1').textContent = '这张券，没找到。';
    sub.textContent = '请确认链接完整，或回到活动页面重新签到。';
    stage.innerHTML = `
      <div class="ticket-missing">
        <div class="missing-mark">?</div>
        <h2>抽奖券不存在</h2>
        <p>${S.escapeHtml(message)}</p>
        <a class="btn btn-gold" href="/">返回首页</a>
      </div>
    `;
    actions.hidden = true;
    note.hidden = true;
  }

  async function boot() {
    if (!ticketCode) {
      showMissing('这个链接缺少抽奖券编号。');
      return;
    }
    try {
      const data = await S.api(`/api/public/tickets/${encodeURIComponent(ticketCode)}`);
      const ticket = data.ticket;
      document.body.dataset.theme = ticket.event.theme || 'classic';
      window.TicketCard.render(stage, ticket);
      document.title = `${ticket.name} 的抽奖券 · ${ticket.event.name}`;
      sub.textContent = `${ticket.name}，请将屏幕亮度调高，向工作人员出示此券。`;
      actions.hidden = false;
      note.hidden = false;
      back.href = `/e/${encodeURIComponent(ticket.event.code)}`;
      checkinLink.href = `/e/${encodeURIComponent(ticket.event.code)}`;
      checkinLink.innerHTML = '返回活动页面 <span class="arrow" aria-hidden="true">→</span>';
      copyButton.addEventListener('click', async () => {
        try {
          await S.copyText(ticket.links.ticket);
          S.toast('抽奖券链接已复制', 'success');
        } catch {
          S.toast('复制失败，请手动保存链接', 'error');
        }
      });
      window.setTimeout(() => {
        S.confetti({ count: 70, y: window.innerHeight * 0.35, duration: 3200, spread: 0.8 });
      }, 250);
    } catch (error) {
      showMissing(error.message || '无法加载这张抽奖券。');
    }
  }

  boot();
})();