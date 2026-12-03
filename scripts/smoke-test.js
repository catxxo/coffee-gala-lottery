'use strict';

/**
 * End-to-end API smoke test.
 * Creates a temporary event, exercises check-in / prizes / rounds / draw,
 * then removes the event. Run while the server is running:
 *   npm run smoke
 */

const BASE = process.env.BASE_URL || 'http://localhost:3000';
const PASSWORD = process.env.ADMIN_PASSWORD || 'nianhui2026';
let token = '';
let event = null;
let failures = 0;

function assert(condition, label, details = '') {
  if (condition) {
    console.log(`  ✓ ${label}`);
  } else {
    failures += 1;
    console.error(`  ✗ ${label}${details ? ` · ${details}` : ''}`);
  }
}

async function request(path, options = {}) {
  const headers = { Accept: 'application/json', ...(options.headers || {}) };
  if (token && !headers.Authorization) headers.Authorization = `Bearer ${token}`;
  if (options.body !== undefined && typeof options.body !== 'string') {
    headers['Content-Type'] = 'application/json';
    options.body = JSON.stringify(options.body);
  }
  const response = await fetch(`${BASE}${path}`, { ...options, headers });
  const type = response.headers.get('content-type') || '';
  let data = null;
  if (type.includes('application/json')) data = await response.json().catch(() => null);
  return { status: response.status, data, response };
}

function uniqueSuffix() {
  return Date.now().toString(36).slice(-5).toUpperCase();
}

async function main() {
  console.log(`\n咖啡行业年会抽奖系统 · 接口自检\n${BASE}\n`);

  const health = await request('/api/health');
  assert(health.status === 200 && health.data?.ok, 'health endpoint is available');

  const publicEvents = await request('/api/public/events');
  assert(publicEvents.status === 200 && Array.isArray(publicEvents.data.events), 'public event list loads');

  const login = await request('/api/admin/login', {
    method: 'POST',
    body: { password: PASSWORD },
  });
  assert(login.status === 200 && login.data?.token, 'admin login succeeds');
  if (!login.data?.token) throw new Error('Cannot continue without admin token');
  token = login.data.token;

  const unauthorized = await request('/api/admin/events', {
    headers: { Authorization: 'Bearer invalid-token' },
  });
  assert(unauthorized.status === 401, 'invalid token is rejected');

  const suffix = uniqueSuffix();
  const created = await request('/api/admin/events', {
    method: 'POST',
    body: {
      name: `测试活动 ${suffix}`,
      subtitle: '自动化测试活动',
      brand: '咖啡年会',
      date: new Date(Date.now() + 86400000).toISOString(),
      venue: '测试门店',
      status: 'checkin',
      checkinOpen: true,
    },
  });
  assert(created.status === 201 && created.data?.event?.code, 'event can be created');
  event = created.data.event;
  if (!event) throw new Error('Temporary event was not created');
  console.log(`  → 临时活动 ${event.code} (${event.id})`);

  // Check-in 12 people.
  for (let i = 1; i <= 12; i += 1) {
    const response = await request(`/api/public/events/${event.code}/checkin`, {
      method: 'POST',
      body: {
        name: `测试来宾${String(i).padStart(2, '0')}`,
        phone: `139${String(70000000 + i).slice(-8)}`,
        department: i % 2 ? '测试一部' : '测试二部',
      },
    });
    assert(response.status === 201 && response.data?.ticket?.code, `check-in #${i} returns an e-ticket`);
  }

  const duplicate = await request(`/api/public/events/${event.code}/checkin`, {
    method: 'POST',
    body: { name: '重复签到', phone: `139${String(70000000 + 1).slice(-8)}` },
  });
  assert(
    duplicate.status === 200 && duplicate.data?.duplicate === true,
    'duplicate phone returns the original ticket'
  );

  const eventDetail = await request(`/api/admin/events/${event.id}`);
  assert(eventDetail.status === 200 && eventDetail.data.event.participants.length === 12, 'exactly 12 guests checked in');
  assert(eventDetail.data.event.participants[0].phone?.startsWith('139'), 'admin view can see full phone for export');
  const publicEvent = await request(`/api/public/events/${event.code}`);
  assert(
    !JSON.stringify(publicEvent.data.event).includes('1397000'),
    'public event payload never exposes full phone numbers'
  );

  const firstPrize = await request(`/api/admin/events/${event.id}/prizes`, {
    method: 'POST',
    body: { name: '测试大奖', tier: 'TEST PRIZE', quantity: 3, icon: '✦', description: '烟雾测试奖品' },
  });
  assert(firstPrize.status === 201, 'prize can be created');

  const secondPrize = await request(`/api/admin/events/${event.id}/prizes`, {
    method: 'POST',
    body: { name: '测试小奖', tier: 'LUCKY', quantity: 6, icon: '✧' },
  });
  assert(secondPrize.status === 201, 'second prize can be created');

  const roundOne = await request(`/api/admin/events/${event.id}/rounds`, {
    method: 'POST',
    body: { title: '测试第一轮', prizeId: firstPrize.data.prize.id, count: 2 },
  });
  assert(roundOne.status === 201, 'round can be created');
  const roundTwo = await request(`/api/admin/events/${event.id}/rounds`, {
    method: 'POST',
    body: { title: '测试第二轮', prizeId: secondPrize.data.prize.id, count: 3 },
  });
  assert(roundTwo.status === 201, 'second round can be created');

  const tooMany = await request(`/api/admin/events/${event.id}/rounds`, {
    method: 'POST',
    body: { title: '超额轮次', prizeId: firstPrize.data.prize.id, count: 2 },
  });
  assert(tooMany.status === 409, 'over-scheduling a prize is rejected');

  const drawOne = await request(
    `/api/admin/events/${event.id}/rounds/${roundOne.data.round.id}/draw`,
    { method: 'POST' }
  );
  assert(drawOne.status === 200 && drawOne.data?.winners?.length === 2, 'first round draws the expected number');
  const firstWinnerIds = drawOne.data.winners.map((winner) => winner.ticketNo);
  assert(new Set(firstWinnerIds).size === 2, 'draw returns unique winners');
  assert(drawOne.data.event.status === 'live', 'event switches to live after first draw');

  const drawAgain = await request(
    `/api/admin/events/${event.id}/rounds/${roundOne.data.round.id}/draw`,
    { method: 'POST' }
  );
  assert(drawAgain.status === 409, 'drawing a completed round is rejected');

  const drawTwo = await request(
    `/api/admin/events/${event.id}/rounds/${roundTwo.data.round.id}/draw`,
    { method: 'POST' }
  );
  const secondWinnerIds = (drawTwo.data?.winners || []).map((winner) => winner.ticketNo);
  assert(drawTwo.status === 200 && secondWinnerIds.length === 3, 'second round draws the expected number');
  assert(
    secondWinnerIds.every((ticketNo) => !firstWinnerIds.includes(ticketNo)),
    'a guest cannot win twice'
  );

  // One-by-one draw mode: a round with 2 slots requires two separate draws.
  const sequentialPrize = await request(`/api/admin/events/${event.id}/prizes`, {
    method: 'POST',
    body: { name: '逐位抽取测试奖', tier: 'TEST', quantity: 2, icon: '✧' },
  });
  const sequentialRound = await request(`/api/admin/events/${event.id}/rounds`, {
    method: 'POST',
    body: {
      title: '逐位抽取测试轮',
      prizeId: sequentialPrize.data.prize.id,
      count: 2,
      mode: 'one-by-one',
    },
  });
  assert(
    sequentialRound.status === 201 && sequentialRound.data.round.mode === 'one-by-one',
    'one-by-one draw mode can be configured'
  );

  const sequentialFirst = await request(
    `/api/admin/events/${event.id}/rounds/${sequentialRound.data.round.id}/draw`,
    { method: 'POST' }
  );
  assert(
    sequentialFirst.status === 200 &&
      sequentialFirst.data.winners.length === 1 &&
      sequentialFirst.data.complete === false &&
      sequentialFirst.data.round.status === 'drawing',
    'one-by-one mode draws a single winner per request'
  );
  const sequentialSecond = await request(
    `/api/admin/events/${event.id}/rounds/${sequentialRound.data.round.id}/draw`,
    { method: 'POST' }
  );
  assert(
    sequentialSecond.status === 200 &&
      sequentialSecond.data.winners.length === 1 &&
      sequentialSecond.data.complete === true &&
      sequentialSecond.data.round.winners.length === 2,
    'one-by-one mode completes after the configured number of draws'
  );
  assert(
    sequentialSecond.data.winners[0].ticketNo !== sequentialFirst.data.winners[0].ticketNo,
    'one-by-one draws are unique'
  );
  const sequentialAgain = await request(
    `/api/admin/events/${event.id}/rounds/${sequentialRound.data.round.id}/draw`,
    { method: 'POST' }
  );
  assert(sequentialAgain.status === 409, 'completed one-by-one round rejects extra draws');

  const reset = await request(
    `/api/admin/events/${event.id}/rounds/${roundTwo.data.round.id}/reset`,
    { method: 'POST', body: { confirm: true } }
  );
  assert(reset.status === 200, 'round result can be rolled back');
  const afterReset = await request(`/api/admin/events/${event.id}`);
  assert(
    afterReset.data.event.rounds.find((round) => round.id === roundTwo.data.round.id).winners.length === 0,
    'reset clears the round winners'
  );

  const checkinClosed = await request(`/api/admin/events/${event.id}`, {
    method: 'PATCH',
    body: { checkinOpen: false },
  });
  assert(checkinClosed.status === 200, 'check-in can be closed');
  const blockedCheckin = await request(`/api/public/events/${event.code}/checkin`, {
    method: 'POST',
    body: { name: '迟到来宾', phone: '13977778888' },
  });
  assert(blockedCheckin.status === 403, 'closed check-in is rejected');

  const ticketUrl = `/api/public/tickets/${duplicate.data.ticket.code}`;
  const ticket = await request(ticketUrl);
  assert(ticket.status === 200 && ticket.data.ticket.ticketNo, 'e-ticket can be retrieved by ticket code');

  const qr = await fetch(
    `${BASE}/api/qr?data=${encodeURIComponent(`${BASE}/e/${event.code}`)}&size=320`
  );
  assert(qr.status === 200 && (qr.headers.get('content-type') || '').includes('image/png'), 'QR code endpoint returns PNG');

  const removed = await request(`/api/admin/events/${event.id}`, {
    method: 'DELETE',
    body: { confirm: true },
  });
  assert(removed.status === 200, 'temporary event is deleted');
  event = null;

  console.log(`\n${failures ? `✗ ${failures} check(s) failed` : '✓ all smoke checks passed'}\n`);
  process.exitCode = failures ? 1 : 0;
}

main().catch(async (error) => {
  console.error('\nSmoke test crashed:', error.message);
  if (event && token) {
    try {
      await request(`/api/admin/events/${event.id}`, { method: 'DELETE', body: { confirm: true } });
      console.log('Temporary event cleaned up.');
    } catch {
      /* Ignore cleanup errors. */
    }
  }
  process.exitCode = 1;
});