'use strict';

const express = require('express');
const path = require('path');
const fs = require('fs');
const os = require('os');
const crypto = require('crypto');
const QRCode = require('qrcode');
const {
  db,
  saveDB,
  makeId,
  makeEventCode,
  makeTicketCode,
  hashPassword,
  verifyPassword,
  createPasswordRecord,
  DB_FILE,
} = require('./lib/db');

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '0.0.0.0';
const PUBLIC_DIR = path.join(__dirname, 'public');
const AUDIO_UPLOAD_DIR = path.join(PUBLIC_DIR, 'uploads', 'audio');
const AUDIO_KINDS = {
  background: { field: 'backgroundMusicUrl', label: '背景音乐', defaultUrl: '/assets/draw-music.wav' },
  draw: { field: 'drawSoundUrl', label: '抽奖提示音', defaultUrl: '/assets/draw-cue.wav' },
  win: { field: 'winSoundUrl', label: '中奖音效', defaultUrl: '/assets/winner-cheer.wav' },
};
const EVENT_THEMES = ['classic', 'crimson', 'jade', 'midnight'];
const SESSION_TTL = 12 * 60 * 60 * 1000;

fs.mkdirSync(AUDIO_UPLOAD_DIR, { recursive: true });

function defaultAudioSettings() {
  return {
    backgroundMusicUrl: '',
    drawSoundUrl: '',
    winSoundUrl: '',
    backgroundEnabled: true,
    drawEnabled: true,
    winEnabled: true,
    updatedAt: null,
  };
}

function normalizeAudioSettings(event) {
  if (!event.audio || typeof event.audio !== 'object') event.audio = defaultAudioSettings();
  const audio = event.audio;
  for (const kind of Object.values(AUDIO_KINDS)) {
    if (typeof audio[kind.field] !== 'string') audio[kind.field] = '';
  }
  for (const key of ['backgroundEnabled', 'drawEnabled', 'winEnabled']) {
    if (typeof audio[key] !== 'boolean') audio[key] = true;
  }
  if (typeof audio.updatedAt !== 'string') audio.updatedAt = null;
  return audio;
}

function detectAudioFormat(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) return null;
  if (buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WAVE') {
    return { ext: 'wav', mime: 'audio/wav' };
  }
  if (buffer.toString('ascii', 0, 3) === 'ID3') return { ext: 'mp3', mime: 'audio/mpeg' };
  if (buffer[0] === 0xff && (buffer[1] & 0xe0) === 0xe0) return { ext: 'mp3', mime: 'audio/mpeg' };
  if (buffer.toString('ascii', 0, 4) === 'OggS') return { ext: 'ogg', mime: 'audio/ogg' };
  if (buffer.toString('ascii', 4, 8) === 'ftyp') return { ext: 'm4a', mime: 'audio/mp4' };
  if (buffer[0] === 0x1a && buffer[1] === 0x45 && buffer[2] === 0xdf && buffer[3] === 0xa3) {
    return { ext: 'webm', mime: 'audio/webm' };
  }
  if (buffer.toString('ascii', 0, 4) === 'fLaC') return { ext: 'flac', mime: 'audio/flac' };
  return null;
}

function removeManagedAudio(url) {
  if (typeof url !== 'string' || !url.startsWith('/uploads/audio/')) return;
  const fileName = path.basename(url.split('?')[0]);
  if (!/^[a-zA-Z0-9._-]+$/.test(fileName)) return;
  const target = path.join(AUDIO_UPLOAD_DIR, fileName);
  if (!target.startsWith(AUDIO_UPLOAD_DIR + path.sep)) return;
  try {
    if (fs.existsSync(target)) fs.unlinkSync(target);
  } catch (error) {
    console.error('[audio] 无法删除旧音频文件：', error.message);
  }
}

function cleanupEventAudio(event) {
  const audio = normalizeAudioSettings(event);
  for (const kind of Object.values(AUDIO_KINDS)) removeManagedAudio(audio[kind.field]);
}

function publicAudioSettings(event) {
  const audio = normalizeAudioSettings(event);
  return {
    backgroundMusic: audio.backgroundMusicUrl || AUDIO_KINDS.background.defaultUrl,
    drawSound: audio.drawSoundUrl || AUDIO_KINDS.draw.defaultUrl,
    winSound: audio.winSoundUrl || AUDIO_KINDS.win.defaultUrl,
    backgroundEnabled: audio.backgroundEnabled !== false,
    drawEnabled: audio.drawEnabled !== false,
    winEnabled: audio.winEnabled !== false,
    custom: {
      backgroundMusic: Boolean(audio.backgroundMusicUrl),
      drawSound: Boolean(audio.drawSoundUrl),
      winSound: Boolean(audio.winSoundUrl),
    },
  };
}

app.disable('x-powered-by');
app.set('trust proxy', process.env.TRUST_PROXY === '1');

app.use((req, res, next) => {
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
    'Content-Security-Policy': [
      "default-src 'self'",
      "img-src 'self' data: blob:",
      "style-src 'self' 'unsafe-inline'",
      "script-src 'self'",
      "font-src 'self' data:",
      "connect-src 'self'",
      "media-src 'self' blob:",
      "frame-ancestors 'none'",
      "base-uri 'self'",
      "form-action 'self'",
    ].join('; '),
  });
  next();
});

app.use(express.json({ limit: '1mb' }));

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function fail(status, message) {
  throw new ApiError(status, message);
}

function cleanText(value, maxLength = 120) {
  return String(value == null ? '' : value).trim().replace(/\s+/g, ' ').slice(0, maxLength);
}

function normalizePhone(value) {
  return String(value == null ? '' : value).replace(/[^\d]/g, '');
}

function isPhone(value) {
  return /^1\d{10}$/.test(value);
}

function asInt(value, min, max, fallback) {
  const number = Number(value);
  if (!Number.isFinite(number) || !Number.isInteger(number)) return fallback;
  return Math.min(max, Math.max(min, number));
}

function nowISO() {
  return new Date().toISOString();
}

function getBaseUrl(req) {
  const configured = cleanText(db.settings.publicBaseUrl, 240).replace(/\/+$/, '');
  if (configured) return configured;
  return `${req.protocol}://${req.get('host')}`;
}

function eventLink(req, event, suffix = '') {
  return `${getBaseUrl(req)}${suffix}`;
}

function getLanUrls() {
  const addresses = [];
  for (const entries of Object.values(os.networkInterfaces())) {
    for (const entry of entries || []) {
      const isV4 = entry.family === 'IPv4' || entry.family === 4;
      if (!isV4 || entry.internal) continue;
      if (entry.address.startsWith('169.254.')) continue;
      addresses.push(entry.address);
    }
  }
  const rank = (address) => {
    const looksLikeVirtualGateway = address.endsWith('.1');
    if (address.startsWith('192.168.')) return looksLikeVirtualGateway ? 3 : 0;
    if (address.startsWith('10.')) return looksLikeVirtualGateway ? 3 : 1;
    if (/^172\.(1[6-9]|2\d|3[01])\./.test(address)) return looksLikeVirtualGateway ? 3 : 2;
    if (address.startsWith('100.')) return 4;
    return 5;
  };
  return [...new Set(addresses)]
    .sort((a, b) => rank(a) - rank(b) || a.localeCompare(b))
    .map((address) => `http://${address}:${PORT}`);
}

function findEventById(id) {
  return db.events.find((event) => event.id === id);
}

function findEventByCode(code) {
  return db.events.find((event) => event.code === String(code || '').toUpperCase());
}

function requireEventByCode(code) {
  const event = findEventByCode(code);
  if (!event) fail(404, '没有找到这个活动，请确认链接是否正确');
  return event;
}

function requireEventById(id) {
  const event = findEventById(id);
  if (!event) fail(404, '活动不存在或已被删除');
  return event;
}

function maskPhone(phone) {
  const clean = normalizePhone(phone);
  if (!clean) return '';
  if (clean.length < 7) return `${clean.slice(0, 2)}****`;
  return `${clean.slice(0, 3)}****${clean.slice(-4)}`;
}

function sortedRounds(event) {
  return [...event.rounds].sort((a, b) => (a.order || 0) - (b.order || 0));
}

function isRoundComplete(round) {
  return (round.winners || []).length >= Number(round.count || 0);
}

function roundStatus(round) {
  if (isRoundComplete(round)) return 'completed';
  return (round.winners || []).length > 0 ? 'drawing' : 'pending';
}

function winnerIds(event) {
  const result = new Set();
  for (const round of event.rounds) {
    for (const winner of round.winners || []) result.add(winner.participantId);
  }
  return result;
}

function collectedWinners(event) {
  const winners = [];
  for (const round of sortedRounds(event)) {
    const prize = event.prizes.find((item) => item.id === round.prizeId);
    for (const winner of round.winners || []) {
      winners.push({
        ...winner,
        roundId: round.id,
        roundTitle: round.title,
        prizeId: round.prizeId,
        prizeName: prize ? prize.name : '神秘奖品',
        prizeIcon: prize ? prize.icon : '✦',
      });
    }
  }
  return winners.sort((a, b) => {
    const left = a.wonAt ? new Date(a.wonAt).getTime() : 0;
    const right = b.wonAt ? new Date(b.wonAt).getTime() : 0;
    return right - left;
  });
}

function awardedCount(event, prizeId) {
  return event.rounds
    .filter((round) => round.prizeId === prizeId)
    .reduce((sum, round) => sum + (round.winners || []).length, 0);
}

function scheduledCount(event, prizeId) {
  return event.rounds
    .filter((round) => round.prizeId === prizeId)
    .reduce((sum, round) => sum + Number(round.count || 0), 0);
}

function eventStats(event) {
  const winners = collectedWinners(event);
  const totalPrizes = event.prizes.reduce((sum, prize) => sum + Number(prize.quantity || 0), 0);
  const completedRounds = event.rounds.filter((round) => isRoundComplete(round)).length;
  const allWon = winnerIds(event);
  return {
    checkedIn: event.participants.length,
    totalPrizes,
    awarded: winners.length,
    remainingPrizes: Math.max(0, totalPrizes - winners.length),
    prizeKinds: event.prizes.length,
    rounds: event.rounds.length,
    completedRounds,
    eligibleCount: Math.max(0, event.participants.length - allWon.size),
  };
}

function publicWinner(winner, round, prize) {
  return {
    ticketNo: winner.ticketNo,
    name: winner.name,
    department: winner.department,
    wonAt: winner.wonAt,
    roundId: round.id,
    roundTitle: round.title,
    prizeName: prize ? prize.name : '神秘奖品',
    prizeIcon: prize ? prize.icon : '✦',
  };
}

function publicPrize(event, prize) {
  return {
    id: prize.id,
    name: prize.name,
    tier: prize.tier,
    quantity: prize.quantity,
    icon: prize.icon,
    accent: prize.accent,
    description: prize.description,
    awarded: awardedCount(event, prize.id),
    scheduled: scheduledCount(event, prize.id),
  };
}

function publicRound(event, round) {
  const prize = event.prizes.find((item) => item.id === round.prizeId);
  return {
    id: round.id,
    title: round.title,
    prizeId: round.prizeId,
    prizeName: prize ? prize.name : '神秘奖品',
    prizeIcon: prize ? prize.icon : '✦',
    prizeAccent: prize ? prize.accent : '#C89651',
    count: round.count,
    order: round.order,
    mode: round.mode === 'one-by-one' ? 'one-by-one' : 'all',
    status: roundStatus(round),
    remaining: Math.max(0, Number(round.count || 0) - (round.winners || []).length),
    drawnAt: round.drawnAt || null,
    winners: (round.winners || []).map((winner) => publicWinner(winner, round, prize)),
  };
}

function publicEvent(event, req) {
  const rounds = sortedRounds(event);
  const stats = eventStats(event);
  const allWinners = collectedWinners(event);
  const latestRoundData =
    [...rounds]
      .filter((round) => (round.winners || []).length)
      .sort((a, b) => {
        const left = new Date(a.drawnAt || a.winners[0]?.wonAt || 0).getTime();
        const right = new Date(b.drawnAt || b.winners[0]?.wonAt || 0).getTime();
        return right - left;
      })[0] || null;
  const nextRound = rounds.find((round) => !isRoundComplete(round)) || null;

  return {
    id: event.id,
    code: event.code,
    name: event.name,
    subtitle: event.subtitle,
    brand: event.brand,
    date: event.date,
    venue: event.venue,
    status: event.status,
    checkinOpen: Boolean(event.checkinOpen),
    showScreenQr: event.showScreenQr !== false,
    theme: EVENT_THEMES.includes(event.theme) ? event.theme : 'classic',
    audio: publicAudioSettings(event),
    createdAt: event.createdAt,
    updatedAt: event.updatedAt,
    stats,
    prizes: event.prizes.map((prize) => publicPrize(event, prize)),
    rounds: rounds.map((round) => publicRound(event, round)),
    recentWinners: allWinners.slice(0, 12).map((winner) => ({
      ticketNo: winner.ticketNo,
      name: winner.name,
      department: winner.department,
      wonAt: winner.wonAt,
      roundTitle: winner.roundTitle,
      prizeName: winner.prizeName,
      prizeIcon: winner.prizeIcon,
    })),
    latestRound: latestRoundData ? publicRound(event, latestRoundData) : null,
    upcomingRound: nextRound ? publicRound(event, nextRound) : null,
    links: {
      checkin: eventLink(req, event, `/e/${event.code}`),
      screen: eventLink(req, event, `/screen/${event.code}`),
      home: `${getBaseUrl(req)}/`,
    },
    serverTime: nowISO(),
  };
}

function publicTicket(event, participant, req) {
  return {
    code: participant.code,
    ticketNo: participant.ticketNo,
    name: participant.name,
    department: participant.department,
    phoneMasked: maskPhone(participant.phone),
    checkedInAt: participant.checkedInAt,
    event: {
      id: event.id,
      code: event.code,
      name: event.name,
      subtitle: event.subtitle,
      brand: event.brand,
      date: event.date,
      venue: event.venue,
      status: event.status,
      theme: EVENT_THEMES.includes(event.theme) ? event.theme : 'classic',
    },
    links: {
      ticket: eventLink(req, event, `/ticket/${participant.code}`),
      checkin: eventLink(req, event, `/e/${event.code}`),
    },
  };
}

function adminRound(event, round) {
  const publicData = publicRound(event, round);
  const prize = event.prizes.find((item) => item.id === round.prizeId);
  return {
    ...publicData,
    prize: prize ? publicPrize(event, prize) : null,
    winners: (round.winners || []).map((winner) => ({
      ...winner,
      roundTitle: round.title,
      prizeName: prize ? prize.name : '神秘奖品',
    })),
  };
}

function adminEvent(event, req) {
  const won = winnerIds(event);
  const stats = eventStats(event);
  return {
    id: event.id,
    code: event.code,
    name: event.name,
    subtitle: event.subtitle,
    brand: event.brand,
    date: event.date,
    venue: event.venue,
    status: event.status,
    checkinOpen: Boolean(event.checkinOpen),
    showScreenQr: event.showScreenQr !== false,
    theme: EVENT_THEMES.includes(event.theme) ? event.theme : 'classic',
    audio: publicAudioSettings(event),
    createdAt: event.createdAt,
    updatedAt: event.updatedAt,
    stats,
    participants: [...event.participants]
      .sort((a, b) => new Date(b.checkedInAt) - new Date(a.checkedInAt))
      .map((participant) => ({
        ...participant,
        phoneMasked: maskPhone(participant.phone),
        hasWon: won.has(participant.id),
      })),
    eligibleParticipants: event.participants
      .filter((participant) => !won.has(participant.id))
      .map((participant) => ({
        id: participant.id,
        name: participant.name,
        department: participant.department,
        ticketNo: participant.ticketNo,
        code: participant.code,
      })),
    prizes: event.prizes.map((prize) => ({
      ...publicPrize(event, prize),
      remaining: Math.max(0, Number(prize.quantity) - awardedCount(event, prize.id)),
    })),
    rounds: sortedRounds(event).map((round) => adminRound(event, round)),
    winners: collectedWinners(event),
    links: {
      checkin: eventLink(req, event, `/e/${event.code}`),
      screen: eventLink(req, event, `/screen/${event.code}`),
      home: `${getBaseUrl(req)}/`,
    },
  };
}

function adminEventCard(event) {
  const stats = eventStats(event);
  const nextRound = sortedRounds(event).find((round) => !isRoundComplete(round)) || null;
  return {
    id: event.id,
    code: event.code,
    name: event.name,
    subtitle: event.subtitle,
    brand: event.brand,
    date: event.date,
    venue: event.venue,
    status: event.status,
    checkinOpen: Boolean(event.checkinOpen),
    showScreenQr: event.showScreenQr !== false,
    theme: EVENT_THEMES.includes(event.theme) ? event.theme : 'classic',
    stats,
    nextRound: nextRound ? nextRound.title : null,
    updatedAt: event.updatedAt,
  };
}

function broadcast(eventCode, type, payload = {}) {
  const clients = sseClients.get(eventCode);
  if (!clients || clients.size === 0) return;
  const message = `event: update\ndata: ${JSON.stringify({
    type,
    at: nowISO(),
    ...payload,
  })}\n\n`;
  for (const response of clients) {
    try {
      response.write(message);
    } catch {
      clients.delete(response);
    }
  }
}

function participantPayload(participant) {
  return {
    ticketNo: participant.ticketNo,
    name: participant.name,
    department: participant.department,
    checkedInAt: participant.checkedInAt,
  };
}

/* ------------------------------------------------------------------ */
/* Admin auth                                                          */
/* ------------------------------------------------------------------ */

const sessions = new Map();
const loginAttempts = new Map();

function issueSession() {
  const token = crypto.randomBytes(32).toString('hex');
  const expiresAt = Date.now() + SESSION_TTL;
  sessions.set(token, { expiresAt });
  return { token, expiresAt: new Date(expiresAt).toISOString() };
}

function getSession(req) {
  const header = String(req.get('authorization') || '');
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (!token) return null;
  const session = sessions.get(token);
  if (!session) return null;
  if (session.expiresAt <= Date.now()) {
    sessions.delete(token);
    return null;
  }
  return { token, ...session };
}

function requireAdmin(req, res, next) {
  const session = getSession(req);
  if (!session) {
    return res.status(401).json({ ok: false, error: '登录已过期，请重新登录' });
  }
  req.adminSession = session;
  return next();
}

function attemptsFor(ip) {
  const now = Date.now();
  const recent = (loginAttempts.get(ip) || []).filter((time) => now - time < 10 * 60 * 1000);
  loginAttempts.set(ip, recent);
  return recent;
}

setInterval(() => {
  const now = Date.now();
  for (const [token, session] of sessions) {
    if (session.expiresAt <= now) sessions.delete(token);
  }
  for (const [ip, attempts] of loginAttempts) {
    if (!attempts.some((time) => now - time < 10 * 60 * 1000)) loginAttempts.delete(ip);
  }
}, 15 * 60 * 1000).unref();

/* ------------------------------------------------------------------ */
/* SSE                                                                 */
/* ------------------------------------------------------------------ */

const sseClients = new Map();

function addSseClient(code, res) {
  if (!sseClients.has(code)) sseClients.set(code, new Set());
  sseClients.get(code).add(res);
}

function removeSseClient(code, res) {
  const clients = sseClients.get(code);
  if (!clients) return;
  clients.delete(res);
  if (clients.size === 0) sseClients.delete(code);
}

setInterval(() => {
  for (const clients of sseClients.values()) {
    for (const response of clients) {
      try {
        response.write(': heartbeat\n\n');
      } catch {
        clients.delete(response);
      }
    }
  }
}, 25000).unref();

/* ------------------------------------------------------------------ */
/* Public API                                                          */
/* ------------------------------------------------------------------ */

app.get('/api/health', (req, res) => {
  res.json({ ok: true, service: 'coffee-gala-lottery', time: nowISO() });
});

app.get('/api/public/events', (req, res) => {
  const events = [...db.events]
    .filter((event) => event.status !== 'draft')
    .sort((a, b) => {
      const statusRank = { live: 0, checkin: 1, ended: 2 };
      const rankDiff = (statusRank[a.status] ?? 3) - (statusRank[b.status] ?? 3);
      if (rankDiff !== 0) return rankDiff;
      return new Date(a.date) - new Date(b.date);
    })
    .map((event) => {
      const stats = eventStats(event);
      return {
        id: event.id,
        code: event.code,
        name: event.name,
        subtitle: event.subtitle,
        brand: event.brand,
        date: event.date,
        venue: event.venue,
        status: event.status,
        checkinOpen: Boolean(event.checkinOpen),
        showScreenQr: event.showScreenQr !== false,
        theme: EVENT_THEMES.includes(event.theme) ? event.theme : 'classic',
        stats: {
          checkedIn: stats.checkedIn,
          totalPrizes: stats.totalPrizes,
          awarded: stats.awarded,
          rounds: stats.rounds,
        },
        links: {
          checkin: eventLink(req, event, `/e/${event.code}`),
          screen: eventLink(req, event, `/screen/${event.code}`),
        },
      };
    });
  res.json({ ok: true, events, baseUrl: getBaseUrl(req) });
});

app.get('/api/public/events/:code', (req, res) => {
  const event = requireEventByCode(req.params.code);
  if (event.status === 'draft') fail(404, '活动尚未发布');
  res.json({ ok: true, event: publicEvent(event, req) });
});

app.post('/api/public/events/:code/checkin', (req, res) => {
  const event = requireEventByCode(req.params.code);
  const body = req.body || {};
  const existingCode = cleanText(body.existingTicketCode, 40).toUpperCase();

  if (existingCode) {
    const found = event.participants.find((participant) => participant.code === existingCode);
    if (found) {
      return res.json({
        ok: true,
        created: false,
        recovered: true,
        ticket: publicTicket(event, found, req),
      });
    }
  }

  if (event.status === 'ended') fail(403, '活动已经结束，签到通道已关闭');
  if (!event.checkinOpen) fail(403, '签到通道暂未开放，请联系现场工作人员');

  const name = cleanText(body.name, 24);
  const phone = normalizePhone(body.phone);
  const department = cleanText(body.department, 30) || '现场嘉宾';

  if (!name) fail(400, '请填写你的姓名');
  if (name.length < 1) fail(400, '请填写正确的姓名');
  if (!isPhone(phone)) fail(400, '请填写 11 位手机号码');
  if (event.participants.length >= 5000) fail(409, '本场活动签到人数已达上限');

  const duplicate = event.participants.find((participant) => participant.phone === phone);
  if (duplicate) {
    return res.json({
      ok: true,
      created: false,
      duplicate: true,
      message: '这个手机号已经领过抽奖券，已为你找回',
      ticket: publicTicket(event, duplicate, req),
    });
  }

  let nextTicketNumber = event.participants.reduce(
    (max, participant) => Math.max(max, Number(participant.ticketNo) || 0),
    0
  ) + 1;
  let ticketNo = String(nextTicketNumber).padStart(4, '0');
  while (event.participants.some((participant) => participant.ticketNo === ticketNo)) {
    nextTicketNumber += 1;
    ticketNo = String(nextTicketNumber).padStart(4, '0');
  }

  const participant = {
    id: makeId('p'),
    ticketNo,
    code: makeTicketCode(event),
    name,
    phone,
    department,
    checkedInAt: nowISO(),
    source: 'checkin',
  };
  event.participants.push(participant);
  event.updatedAt = nowISO();
  saveDB();
  broadcast(event.code, 'checkin', { count: event.participants.length });

  res.status(201).json({
    ok: true,
    created: true,
    ticket: publicTicket(event, participant, req),
  });
});

app.get('/api/public/tickets/:code', (req, res) => {
  const code = cleanText(req.params.code, 40).toUpperCase();
  for (const event of db.events) {
    const participant = event.participants.find((item) => item.code === code);
    if (participant) {
      return res.json({ ok: true, ticket: publicTicket(event, participant, req) });
    }
  }
  return fail(404, '没有找到这张抽奖券，请确认链接完整');
});

app.get('/api/public/events/:code/stream', (req, res) => {
  const event = requireEventByCode(req.params.code);
  res.set({
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  res.flushHeaders?.();
  res.write(`retry: 3000\n\n`);
  res.write(`event: ready\ndata: ${JSON.stringify({ code: event.code, at: nowISO() })}\n\n`);
  addSseClient(event.code, res);
  req.on('close', () => removeSseClient(event.code, res));
});

app.get('/api/qr', async (req, res, next) => {
  try {
    const data = String(req.query.data || '').slice(0, 700);
    if (!data) return fail(400, '缺少二维码内容');
    const width = asInt(req.query.size, 160, 1200, 480);
    const dark = /^#[0-9a-fA-F]{6}$/.test(String(req.query.dark || '')) ? req.query.dark : '#241712';
    const light = /^#[0-9a-fA-F]{6}$/.test(String(req.query.light || '')) ? req.query.light : '#FFFCF5';
    const buffer = await QRCode.toBuffer(data, {
      type: 'png',
      width,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: { dark, light },
    });
    res.set({
      'Content-Type': 'image/png',
      'Cache-Control': 'public, max-age=86400',
    });
    return res.send(buffer);
  } catch (error) {
    return next(error);
  }
});

/* ------------------------------------------------------------------ */
/* Admin API                                                           */
/* ------------------------------------------------------------------ */

app.post('/api/admin/login', (req, res) => {
  const ip = req.ip || req.socket.remoteAddress || 'unknown';
  const attempts = attemptsFor(ip);
  if (attempts.length >= 8) {
    return res.status(429).json({ ok: false, error: '尝试次数过多，请 10 分钟后再试' });
  }
  const password = String((req.body || {}).password || '');
  const admin = db.settings.admin;
  if (!password || !verifyPassword(password, admin)) {
    attempts.push(Date.now());
    loginAttempts.set(ip, attempts);
    return res.status(401).json({ ok: false, error: '密码不正确，请重试' });
  }
  loginAttempts.delete(ip);
  const session = issueSession();
  return res.json({
    ok: true,
    ...session,
    isDefaultPassword: Boolean(admin.isDefault),
  });
});

app.use('/api/admin', requireAdmin);

app.get('/api/admin/me', (req, res) => {
  res.json({
    ok: true,
    expiresAt: new Date(req.adminSession.expiresAt).toISOString(),
    isDefaultPassword: Boolean(db.settings.admin.isDefault),
  });
});

app.get('/api/admin/system', (req, res) => {
  const lanUrls = getLanUrls();
  res.json({
    ok: true,
    system: {
      publicBaseUrl: db.settings.publicBaseUrl || '',
      detectedBaseUrl: `${req.protocol}://${req.get('host')}`,
      lanUrls,
      port: PORT,
      node: process.version,
      dataFile: DB_FILE,
      isDefaultPassword: Boolean(db.settings.admin.isDefault),
    },
  });
});

app.patch('/api/admin/settings', (req, res) => {
  const body = req.body || {};
  if (Object.prototype.hasOwnProperty.call(body, 'publicBaseUrl')) {
    let value = cleanText(body.publicBaseUrl, 240).replace(/\/+$/, '');
    if (value) {
      let parsed;
      try {
        parsed = new URL(value);
      } catch {
        fail(400, '访问地址格式不正确，请填写例如 http://192.168.1.8:3000');
      }
      if (!['http:', 'https:'].includes(parsed.protocol)) {
        fail(400, '访问地址必须以 http:// 或 https:// 开头');
      }
      if (parsed.username || parsed.password) fail(400, '访问地址不能包含账号密码');
      value = value.replace(/\/+$/, '');
    }
    db.settings.publicBaseUrl = value;
    saveDB();
  }
  res.json({ ok: true, publicBaseUrl: db.settings.publicBaseUrl });
});

app.post('/api/admin/password', (req, res) => {
  const body = req.body || {};
  const current = String(body.currentPassword || '');
  const next = String(body.newPassword || '');
  if (!verifyPassword(current, db.settings.admin)) fail(400, '当前密码不正确');
  if (next.length < 8) fail(400, '新密码至少需要 8 位字符');
  if (next.length > 100) fail(400, '新密码过长');
  if (next === current) fail(400, '新密码不能与当前密码相同');
  db.settings.admin = createPasswordRecord(next, false);
  saveDB();
  sessions.clear();
  const session = issueSession();
  res.json({ ok: true, ...session });
});

app.get('/api/admin/events', (req, res) => {
  const events = [...db.events]
    .sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0))
    .map((event) => adminEventCard(event));
  res.json({ ok: true, events });
});

app.post('/api/admin/events', (req, res) => {
  const body = req.body || {};
  const name = cleanText(body.name, 60);
  if (name.length < 2) fail(400, '活动名称至少需要 2 个字');
  const dateValue = body.date ? new Date(body.date) : null;
  if (!dateValue || Number.isNaN(dateValue.getTime())) fail(400, '请选择活动时间');

  const event = {
    id: makeId('evt'),
    code: makeEventCode(),
    name,
    subtitle: cleanText(body.subtitle, 80),
    brand: cleanText(body.brand, 40) || '咖啡年会',
    date: dateValue.toISOString(),
    venue: cleanText(body.venue, 80),
    status: ['checkin', 'live', 'ended', 'draft'].includes(body.status) ? body.status : 'checkin',
    checkinOpen: body.checkinOpen !== false,
    showScreenQr: body.showScreenQr !== false,
    theme: EVENT_THEMES.includes(body.theme) ? body.theme : 'classic',
    audio: defaultAudioSettings(),
    createdAt: nowISO(),
    updatedAt: nowISO(),
    participants: [],
    prizes: [],
    rounds: [],
  };
  db.events.push(event);
  saveDB();
  res.status(201).json({ ok: true, event: adminEvent(event, req) });
});

app.get('/api/admin/events/:id', (req, res) => {
  const event = requireEventById(req.params.id);
  res.json({ ok: true, event: adminEvent(event, req) });
});

app.patch('/api/admin/events/:id', (req, res) => {
  const event = requireEventById(req.params.id);
  const body = req.body || {};
  if (Object.prototype.hasOwnProperty.call(body, 'name')) {
    const name = cleanText(body.name, 60);
    if (name.length < 2) fail(400, '活动名称至少需要 2 个字');
    event.name = name;
  }
  if (Object.prototype.hasOwnProperty.call(body, 'subtitle')) {
    event.subtitle = cleanText(body.subtitle, 80);
  }
  if (Object.prototype.hasOwnProperty.call(body, 'brand')) {
    event.brand = cleanText(body.brand, 40) || '咖啡年会';
  }
  if (Object.prototype.hasOwnProperty.call(body, 'date')) {
    const dateValue = new Date(body.date);
    if (Number.isNaN(dateValue.getTime())) fail(400, '活动时间格式不正确');
    event.date = dateValue.toISOString();
  }
  if (Object.prototype.hasOwnProperty.call(body, 'venue')) {
    event.venue = cleanText(body.venue, 80);
  }
  if (Object.prototype.hasOwnProperty.call(body, 'status')) {
    if (!['checkin', 'live', 'ended', 'draft'].includes(body.status)) fail(400, '活动状态不正确');
    event.status = body.status;
  }
  if (Object.prototype.hasOwnProperty.call(body, 'checkinOpen')) {
    event.checkinOpen = Boolean(body.checkinOpen);
  }
  if (Object.prototype.hasOwnProperty.call(body, 'showScreenQr')) {
    event.showScreenQr = Boolean(body.showScreenQr);
  }
  if (Object.prototype.hasOwnProperty.call(body, 'theme')) {
    if (!EVENT_THEMES.includes(body.theme)) fail(400, '视觉风格不正确');
    event.theme = body.theme;
  }
  event.updatedAt = nowISO();
  saveDB();
  broadcast(event.code, 'event', {});
  res.json({ ok: true, event: adminEvent(event, req) });
});

app.post(
  '/api/admin/events/:id/audio/:kind',
  express.raw({ type: () => true, limit: '25mb' }),
  (req, res) => {
    const event = requireEventById(req.params.id);
    const kind = AUDIO_KINDS[req.params.kind];
    if (!kind) fail(400, '未知的音频类型');
    const buffer = req.body;
    if (!Buffer.isBuffer(buffer) || buffer.length < 128) {
      fail(400, '没有收到有效的音频文件');
    }
    const format = detectAudioFormat(buffer);
    if (!format) {
      fail(415, '仅支持 WAV、MP3、OGG、M4A、WEBM 或 FLAC 音频');
    }
    const audio = normalizeAudioSettings(event);
    const previous = audio[kind.field];
    const fileName = `${event.code}-${req.params.kind}-${Date.now().toString(36)}-${crypto
      .randomBytes(4)
      .toString('hex')}.${format.ext}`;
    fs.writeFileSync(path.join(AUDIO_UPLOAD_DIR, fileName), buffer);
    audio[kind.field] = `/uploads/audio/${fileName}`;
    audio.updatedAt = nowISO();
    event.updatedAt = nowISO();
    saveDB();
    removeManagedAudio(previous);
    broadcast(event.code, 'event', { audio: true });
    res.json({
      ok: true,
      kind: req.params.kind,
      mime: format.mime,
      bytes: buffer.length,
      event: adminEvent(event, req),
    });
  }
);

app.delete('/api/admin/events/:id/audio/:kind', (req, res) => {
  const event = requireEventById(req.params.id);
  const kind = AUDIO_KINDS[req.params.kind];
  if (!kind) fail(400, '未知的音频类型');
  const audio = normalizeAudioSettings(event);
  removeManagedAudio(audio[kind.field]);
  audio[kind.field] = '';
  audio.updatedAt = nowISO();
  event.updatedAt = nowISO();
  saveDB();
  broadcast(event.code, 'event', { audio: true });
  res.json({ ok: true, event: adminEvent(event, req) });
});

app.patch('/api/admin/events/:id/audio', (req, res) => {
  const event = requireEventById(req.params.id);
  const audio = normalizeAudioSettings(event);
  const body = req.body || {};
  const fields = ['backgroundEnabled', 'drawEnabled', 'winEnabled'];
  let changed = false;
  for (const field of fields) {
    if (Object.prototype.hasOwnProperty.call(body, field)) {
      audio[field] = Boolean(body[field]);
      changed = true;
    }
  }
  if (!changed) fail(400, '没有需要更新的声音设置');
  audio.updatedAt = nowISO();
  event.updatedAt = nowISO();
  saveDB();
  broadcast(event.code, 'event', { audio: true });
  res.json({ ok: true, event: adminEvent(event, req) });
});

app.delete('/api/admin/events/:id', (req, res) => {
  const event = requireEventById(req.params.id);
  if (!(req.body || {}).confirm) fail(400, '请确认删除操作');
  cleanupEventAudio(event);
  const index = db.events.findIndex((item) => item.id === event.id);
  if (index < 0) fail(404, '活动不存在');
  db.events.splice(index, 1);
  saveDB();
  broadcast(event.code, 'deleted', {});
  res.json({ ok: true });
});

app.post('/api/admin/events/:id/participants', (req, res) => {
  const event = requireEventById(req.params.id);
  const body = req.body || {};
  const name = cleanText(body.name, 24);
  const phone = normalizePhone(body.phone);
  const department = cleanText(body.department, 30) || '现场嘉宾';
  if (!name) fail(400, '请填写姓名');
  if (!isPhone(phone)) fail(400, '请填写 11 位手机号码');
  if (event.participants.some((participant) => participant.phone === phone)) {
    fail(409, '这个手机号已经签到过');
  }
  let sequence = event.participants.reduce(
    (max, participant) => Math.max(max, Number(participant.ticketNo) || 0),
    0
  ) + 1;
  let ticketNo = String(sequence).padStart(4, '0');
  while (event.participants.some((participant) => participant.ticketNo === ticketNo)) {
    sequence += 1;
    ticketNo = String(sequence).padStart(4, '0');
  }
  const participant = {
    id: makeId('p'),
    ticketNo,
    code: makeTicketCode(event),
    name,
    phone,
    department,
    checkedInAt: nowISO(),
    source: 'manual',
  };
  event.participants.push(participant);
  event.updatedAt = nowISO();
  saveDB();
  broadcast(event.code, 'checkin', { count: event.participants.length });
  res.status(201).json({ ok: true, participant, event: adminEvent(event, req) });
});

app.delete('/api/admin/events/:id/participants/:participantId', (req, res) => {
  const event = requireEventById(req.params.id);
  const participant = event.participants.find((item) => item.id === req.params.participantId);
  if (!participant) fail(404, '签到人员不存在');
  if (winnerIds(event).has(participant.id)) {
    fail(409, '这位来宾已经中奖，请先撤销对应轮次的中奖结果');
  }
  event.participants = event.participants.filter((item) => item.id !== participant.id);
  event.updatedAt = nowISO();
  saveDB();
  broadcast(event.code, 'participant-deleted', {});
  res.json({ ok: true });
});

app.post('/api/admin/events/:id/prizes', (req, res) => {
  const event = requireEventById(req.params.id);
  const body = req.body || {};
  const name = cleanText(body.name, 40);
  if (!name) fail(400, '请填写奖品名称');
  const quantity = Number(body.quantity);
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 999) {
    fail(400, '奖品数量需为 1–999 的整数');
  }
  const prize = {
    id: makeId('prize'),
    name,
    tier: cleanText(body.tier, 40),
    quantity,
    icon: cleanText(body.icon, 4) || '✦',
    accent: /^#[0-9a-fA-F]{6}$/.test(String(body.accent || '')) ? body.accent : '#C89651',
    description: cleanText(body.description, 100),
  };
  event.prizes.push(prize);
  event.updatedAt = nowISO();
  saveDB();
  broadcast(event.code, 'prize', {});
  res.status(201).json({ ok: true, prize: publicPrize(event, prize), event: adminEvent(event, req) });
});

app.patch('/api/admin/events/:id/prizes/:prizeId', (req, res) => {
  const event = requireEventById(req.params.id);
  const prize = event.prizes.find((item) => item.id === req.params.prizeId);
  if (!prize) fail(404, '奖品不存在');
  const body = req.body || {};
  if (Object.prototype.hasOwnProperty.call(body, 'name')) {
    const name = cleanText(body.name, 40);
    if (!name) fail(400, '请填写奖品名称');
    prize.name = name;
  }
  if (Object.prototype.hasOwnProperty.call(body, 'tier')) prize.tier = cleanText(body.tier, 40);
  if (Object.prototype.hasOwnProperty.call(body, 'description')) {
    prize.description = cleanText(body.description, 100);
  }
  if (Object.prototype.hasOwnProperty.call(body, 'icon')) {
    prize.icon = cleanText(body.icon, 4) || '✦';
  }
  if (Object.prototype.hasOwnProperty.call(body, 'accent')) {
    if (/^#[0-9a-fA-F]{6}$/.test(String(body.accent || ''))) prize.accent = body.accent;
  }
  if (Object.prototype.hasOwnProperty.call(body, 'quantity')) {
    const quantity = Number(body.quantity);
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 999) {
      fail(400, '奖品数量需为 1–999 的整数');
    }
    const scheduled = scheduledCount(event, prize.id);
    if (quantity < scheduled) {
      fail(409, `已安排 ${scheduled} 份进入轮次，数量不能低于 ${scheduled}`);
    }
    if (quantity < awardedCount(event, prize.id)) {
      fail(409, '奖品数量不能低于已中奖人数');
    }
    prize.quantity = quantity;
  }
  event.updatedAt = nowISO();
  saveDB();
  broadcast(event.code, 'prize', {});
  res.json({ ok: true, prize: publicPrize(event, prize), event: adminEvent(event, req) });
});

app.delete('/api/admin/events/:id/prizes/:prizeId', (req, res) => {
  const event = requireEventById(req.params.id);
  const prize = event.prizes.find((item) => item.id === req.params.prizeId);
  if (!prize) fail(404, '奖品不存在');
  if (event.rounds.some((round) => round.prizeId === prize.id)) {
    fail(409, '这个奖品已被轮次使用，请先删除相关轮次');
  }
  event.prizes = event.prizes.filter((item) => item.id !== prize.id);
  event.updatedAt = nowISO();
  saveDB();
  broadcast(event.code, 'prize', {});
  res.json({ ok: true, event: adminEvent(event, req) });
});

app.post('/api/admin/events/:id/rounds', (req, res) => {
  const event = requireEventById(req.params.id);
  const body = req.body || {};
  const prize = event.prizes.find((item) => item.id === body.prizeId);
  if (!prize) fail(400, '请选择本轮奖品');
  const count = Number(body.count);
  if (!Number.isInteger(count) || count < 1 || count > 999) {
    fail(400, '每轮抽取人数需为 1–999 的整数');
  }
  const scheduled = scheduledCount(event, prize.id);
  if (scheduled + count > prize.quantity) {
    const available = Math.max(0, Number(prize.quantity) - scheduled);
    fail(409, `「${prize.name}」还剩 ${available} 份未安排，本轮最多抽 ${available} 人`);
  }
  const roundNumber = event.rounds.filter((round) => round.prizeId === prize.id).length + 1;
  const mode = body.mode === 'one-by-one' ? 'one-by-one' : 'all';
  if (body.mode && !['all', 'one-by-one'].includes(body.mode)) {
    fail(400, '本轮抽取方式不正确');
  }
  const round = {
    id: makeId('round'),
    title: cleanText(body.title, 50) || `${prize.name} · 第 ${roundNumber} 轮`,
    prizeId: prize.id,
    count,
    mode,
    order: event.rounds.reduce((max, item) => Math.max(max, item.order || 0), 0) + 1,
    status: 'pending',
    winners: [],
    createdAt: nowISO(),
  };
  event.rounds.push(round);
  event.updatedAt = nowISO();
  saveDB();
  broadcast(event.code, 'round', {});
  res.status(201).json({ ok: true, round: adminRound(event, round), event: adminEvent(event, req) });
});

app.patch('/api/admin/events/:id/rounds/:roundId', (req, res) => {
  const event = requireEventById(req.params.id);
  const round = event.rounds.find((item) => item.id === req.params.roundId);
  if (!round) fail(404, '轮次不存在');
  const body = req.body || {};
  const hasWinners = (round.winners || []).length > 0;

  if (Object.prototype.hasOwnProperty.call(body, 'title')) {
    const title = cleanText(body.title, 50);
    if (!title) fail(400, '请填写轮次名称');
    round.title = title;
  }

  if (Object.prototype.hasOwnProperty.call(body, 'mode') && body.mode !== round.mode) {
    if (hasWinners) fail(409, '本轮已经有中奖结果，请先撤销结果再修改抽取方式');
    if (!['all', 'one-by-one'].includes(body.mode)) fail(400, '抽取方式不正确');
    round.mode = body.mode;
  }

  if (Object.prototype.hasOwnProperty.call(body, 'prizeId') && body.prizeId !== round.prizeId) {
    if (hasWinners) fail(409, '本轮已经抽奖，请先撤销结果再更换奖品');
    const prize = event.prizes.find((item) => item.id === body.prizeId);
    if (!prize) fail(400, '奖品不存在');
    const scheduledWithout = scheduledCount(event, prize.id);
    if (scheduledWithout + round.count > prize.quantity) {
      fail(409, `「${prize.name}」剩余可安排数量不足`);
    }
    round.prizeId = prize.id;
  }

  if (Object.prototype.hasOwnProperty.call(body, 'count') && Number(body.count) !== round.count) {
    if (hasWinners) fail(409, '本轮已经抽奖，请先撤销结果再修改人数');
    const count = Number(body.count);
    if (!Number.isInteger(count) || count < 1 || count > 999) {
      fail(400, '抽取人数需为 1–999 的整数');
    }
    const prize = event.prizes.find((item) => item.id === round.prizeId);
    const others = event.rounds
      .filter((item) => item.prizeId === round.prizeId && item.id !== round.id)
      .reduce((sum, item) => sum + Number(item.count || 0), 0);
    if (!prize || others + count > prize.quantity) {
      fail(409, '修改后超出了该奖品的总数量');
    }
    round.count = count;
  }

  event.updatedAt = nowISO();
  saveDB();
  broadcast(event.code, 'round', {});
  res.json({ ok: true, round: adminRound(event, round), event: adminEvent(event, req) });
});

app.delete('/api/admin/events/:id/rounds/:roundId', (req, res) => {
  const event = requireEventById(req.params.id);
  const round = event.rounds.find((item) => item.id === req.params.roundId);
  if (!round) fail(404, '轮次不存在');
  if ((round.winners || []).length) fail(409, '本轮已有中奖结果，请先撤销后再删除');
  event.rounds = event.rounds.filter((item) => item.id !== round.id);
  event.updatedAt = nowISO();
  saveDB();
  broadcast(event.code, 'round', {});
  res.json({ ok: true, event: adminEvent(event, req) });
});

app.post('/api/admin/events/:id/rounds/:roundId/draw', (req, res) => {
  const event = requireEventById(req.params.id);
  const round = event.rounds.find((item) => item.id === req.params.roundId);
  if (!round) fail(404, '轮次不存在');
  if (isRoundComplete(round)) fail(409, '本轮已经抽满，请先撤销结果');
  const prize = event.prizes.find((item) => item.id === round.prizeId);
  if (!prize) fail(409, '本轮关联的奖品已被删除');

  const remaining = Math.max(0, Number(round.count || 0) - (round.winners || []).length);
  if (remaining <= 0) fail(409, '本轮已经抽满，请先撤销结果');
  const drawCount = round.mode === 'one-by-one' ? 1 : remaining;

  const won = winnerIds(event);
  const pool = event.participants.filter((participant) => !won.has(participant.id));
  if (pool.length < drawCount) {
    fail(
      409,
      `当前可参与的未中奖来宾只有 ${pool.length} 人，${
        drawCount === 1 ? '无法继续抽取' : `少于本轮待抽的 ${drawCount} 人`
      }`
    );
  }
  const totalAwarded = awardedCount(event, prize.id);
  if (totalAwarded + drawCount > Number(prize.quantity)) {
    fail(409, `「${prize.name}」剩余数量不足`);
  }

  const shuffled = [...pool];
  for (let i = shuffled.length - 1; i > 0; i -= 1) {
    const j = crypto.randomInt(i + 1);
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  const selected = shuffled.slice(0, drawCount);
  const drawnAt = nowISO();
  const newWinners = selected.map((participant) => ({
    participantId: participant.id,
    ticketNo: participant.ticketNo,
    name: participant.name,
    department: participant.department,
    wonAt: drawnAt,
  }));
  round.winners = [...(round.winners || []), ...newWinners];
  round.status = isRoundComplete(round) ? 'completed' : 'drawing';
  round.drawnAt = drawnAt;
  if (event.status === 'checkin') event.status = 'live';
  event.updatedAt = drawnAt;
  saveDB();

  const responseRound = adminRound(event, round);
  const justDrawn = responseRound.winners.slice(-drawCount);
  const complete = isRoundComplete(round);
  broadcast(event.code, 'draw', {
    roundId: round.id,
    winners: justDrawn,
    complete,
    remaining: Math.max(0, Number(round.count) - round.winners.length),
    prizeName: prize.name,
  });

  res.json({
    ok: true,
    round: responseRound,
    winners: justDrawn,
    allWinners: responseRound.winners,
    complete,
    remaining: Math.max(0, Number(round.count) - round.winners.length),
    event: adminEvent(event, req),
  });
});

app.post('/api/admin/events/:id/rounds/:roundId/draw/start', (req, res) => {
  const event = requireEventById(req.params.id);
  const round = event.rounds.find((item) => item.id === req.params.roundId);
  if (!round) fail(404, '轮次不存在');
  if (isRoundComplete(round)) fail(409, '本轮已经抽满，请先撤销结果');
  const prize = event.prizes.find((item) => item.id === round.prizeId);
  const won = winnerIds(event);
  const pool = event.participants.filter((participant) => !won.has(participant.id));
  if (!pool.length) fail(409, '当前没有可参与抽奖的来宾');

  const shuffled = [...pool];
  for (let i = shuffled.length - 1; i > 0; i -= 1) {
    const j = crypto.randomInt(i + 1);
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  const names = shuffled.slice(0, 240).map((participant) => participant.name);
  const remaining = Math.max(0, Number(round.count || 0) - (round.winners || []).length);

  broadcast(event.code, 'draw-start', {
    roundId: round.id,
    title: round.title,
    prizeName: prize ? prize.name : '神秘奖品',
    prizeIcon: prize ? prize.icon : '✦',
    mode: round.mode === 'one-by-one' ? 'one-by-one' : 'all',
    count: round.count,
    remaining,
    names,
  });

  res.json({ ok: true, names });
});

app.post('/api/admin/events/:id/rounds/:roundId/draw/cancel', (req, res) => {
  const event = requireEventById(req.params.id);
  const round = event.rounds.find((item) => item.id === req.params.roundId);
  if (!round) fail(404, '轮次不存在');
  broadcast(event.code, 'draw-cancel', { roundId: round.id });
  res.json({ ok: true });
});

app.post('/api/admin/events/:id/rounds/:roundId/reset', (req, res) => {
  const event = requireEventById(req.params.id);
  const round = event.rounds.find((item) => item.id === req.params.roundId);
  if (!round) fail(404, '轮次不存在');
  if (!(req.body || {}).confirm) fail(400, '请确认撤销操作');
  if (!(round.winners || []).length) fail(409, '本轮还没有中奖结果');
  round.winners = [];
  round.status = 'pending';
  delete round.drawnAt;
  event.updatedAt = nowISO();
  saveDB();
  broadcast(event.code, 'reset', { roundId: round.id });
  res.json({ ok: true, event: adminEvent(event, req) });
});

/* ------------------------------------------------------------------ */
/* Pages & errors                                                      */
/* ------------------------------------------------------------------ */

app.get('/', (req, res) => res.sendFile(path.join(PUBLIC_DIR, 'index.html')));
app.get('/admin', (req, res) => res.sendFile(path.join(PUBLIC_DIR, 'admin.html')));
app.get('/e/:code', (req, res) => res.sendFile(path.join(PUBLIC_DIR, 'checkin.html')));
app.get('/ticket/:code', (req, res) => res.sendFile(path.join(PUBLIC_DIR, 'ticket.html')));
app.get('/screen/:code', (req, res) => res.sendFile(path.join(PUBLIC_DIR, 'screen.html')));
app.use(express.static(PUBLIC_DIR, { index: false, maxAge: 0 }));

app.use((req, res) => {
  if (req.path.startsWith('/api/')) {
    return res.status(404).json({ ok: false, error: '接口不存在' });
  }
  return res.status(404).sendFile(path.join(PUBLIC_DIR, '404.html'));
});

app.use((error, req, res, next) => {
  if (res.headersSent) return next(error);
  let status = error.status || (error.type === 'entity.parse.failed' ? 400 : 500);
  let message = error.message;
  if (error.type === 'entity.too.large') {
    status = 413;
    message = '上传内容超过 25 MB 限制，请选择更小的音频文件';
  }
  if (status >= 500) {
    console.error('[server]', error);
  }
  return res.status(status).json({
    ok: false,
    error: status >= 500 ? '服务器开小差了，请稍后重试' : message,
  });
});

app.listen(PORT, HOST, () => {
  console.log('');
  console.log('  咖啡行业年会抽奖系统已启动');
  console.log('  ───────────────────────────────────────');
  console.log(`  本机访问  http://localhost:${PORT}`);
  for (const url of getLanUrls()) console.log(`  局域网    ${url}`);
  console.log(`  后台入口  http://localhost:${PORT}/admin`);
  console.log('  ───────────────────────────────────────');
  console.log('');
});

process.on('SIGINT', () => {
  try {
    saveDB();
  } catch (error) {
    console.error(error);
  }
  process.exit(0);
});