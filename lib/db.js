'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { createSeedEvent } = require('./seed');

const DATA_DIR = path.join(__dirname, '..', 'data');
const DB_FILE = path.join(DATA_DIR, 'db.json');
const DEFAULT_PASSWORD = 'nianhui2026';

function hashPassword(password, salt) {
  return crypto.scryptSync(String(password), salt, 64).toString('hex');
}

function createPasswordRecord(password, isDefault = false) {
  const salt = crypto.randomBytes(16).toString('hex');
  return {
    salt,
    hash: hashPassword(password, salt),
    isDefault,
    updatedAt: new Date().toISOString(),
  };
}

function verifyPassword(password, record) {
  if (!record || !record.salt || !record.hash) return false;
  try {
    const expected = Buffer.from(record.hash, 'hex');
    const actual = Buffer.from(hashPassword(password, record.salt), 'hex');
    return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
  } catch {
    return false;
  }
}

function freshDB() {
  const initialPassword = process.env.ADMIN_PASSWORD || DEFAULT_PASSWORD;
  return {
    version: 1,
    settings: {
      publicBaseUrl: '',
      admin: createPasswordRecord(initialPassword, !process.env.ADMIN_PASSWORD),
    },
    events: [createSeedEvent()],
  };
}

function ensureShape(db) {
  if (!db || typeof db !== 'object') throw new Error('数据库格式无效');
  if (!db.settings || typeof db.settings !== 'object') db.settings = {};
  if (!db.settings.admin) {
    db.settings.admin = createPasswordRecord(
      process.env.ADMIN_PASSWORD || DEFAULT_PASSWORD,
      !process.env.ADMIN_PASSWORD
    );
  }
  if (typeof db.settings.publicBaseUrl !== 'string') db.settings.publicBaseUrl = '';
  if (!Array.isArray(db.events)) db.events = [];
  for (const event of db.events) {
    if (!Array.isArray(event.participants)) event.participants = [];
    if (!Array.isArray(event.prizes)) event.prizes = [];
    if (!Array.isArray(event.rounds)) event.rounds = [];
    if (typeof event.showScreenQr !== 'boolean') event.showScreenQr = true;
    if (!['classic', 'crimson', 'jade', 'midnight'].includes(event.theme)) {
      event.theme = 'classic';
    }
    if (!event.audio || typeof event.audio !== 'object') {
      event.audio = {
        backgroundMusicUrl: '',
        drawSoundUrl: '',
        winSoundUrl: '',
        backgroundEnabled: true,
        drawEnabled: true,
        winEnabled: true,
        updatedAt: null,
      };
    }
    for (const key of ['backgroundMusicUrl', 'drawSoundUrl', 'winSoundUrl']) {
      if (typeof event.audio[key] !== 'string') event.audio[key] = '';
    }
    for (const key of ['backgroundEnabled', 'drawEnabled', 'winEnabled']) {
      if (typeof event.audio[key] !== 'boolean') event.audio[key] = true;
    }
    for (const round of event.rounds) {
      if (!Array.isArray(round.winners)) round.winners = [];
      if (!['all', 'one-by-one'].includes(round.mode)) round.mode = 'all';
    }
  }
  return db;
}

function loadDB() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(DB_FILE)) {
    const db = freshDB();
    fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2), 'utf8');
    console.log('[data] 已创建初始数据，默认管理密码：' + (process.env.ADMIN_PASSWORD ? '（来自环境变量）' : DEFAULT_PASSWORD));
    return db;
  }

  const raw = fs.readFileSync(DB_FILE, 'utf8');
  try {
    return ensureShape(JSON.parse(raw));
  } catch (error) {
    const backup = `${DB_FILE}.corrupt-${Date.now()}`;
    fs.writeFileSync(backup, raw, 'utf8');
    console.error(`[data] 数据文件无法解析，已备份至 ${backup}，将创建新数据。`);
    const db = freshDB();
    fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2), 'utf8');
    return db;
  }
}

const db = loadDB();

function saveDB() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const temp = `${DB_FILE}.${process.pid}.tmp`;
  fs.writeFileSync(temp, JSON.stringify(db, null, 2), 'utf8');
  fs.renameSync(temp, DB_FILE);
}

function makeId(prefix = 'id') {
  return `${prefix}_${crypto.randomBytes(8).toString('hex')}`;
}

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function randomFromAlphabet(length) {
  let result = '';
  for (let i = 0; i < length; i += 1) {
    result += CODE_ALPHABET[crypto.randomInt(0, CODE_ALPHABET.length)];
  }
  return result;
}

function makeEventCode() {
  for (let attempt = 0; attempt < 40; attempt += 1) {
    const code = `CG${randomFromAlphabet(5)}`;
    if (!db.events.some((event) => event.code === code)) return code;
  }
  return `CG${Date.now().toString(36).toUpperCase().slice(-7)}`;
}

function makeTicketCode(event) {
  for (let attempt = 0; attempt < 60; attempt += 1) {
    const code = `${randomFromAlphabet(4)}${randomFromAlphabet(6)}`;
    if (!db.events.some((ev) => ev.participants.some((p) => p.code === code))) return code;
  }
  return `${Date.now().toString(36).toUpperCase()}${randomFromAlphabet(4)}`;
}

module.exports = {
  db,
  saveDB,
  makeId,
  makeEventCode,
  makeTicketCode,
  randomFromAlphabet,
  hashPassword,
  verifyPassword,
  createPasswordRecord,
  DEFAULT_PASSWORD,
  DB_FILE,
};