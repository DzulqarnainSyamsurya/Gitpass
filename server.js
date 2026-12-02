// GetPass — Sistem registrasi event (Node.js 18+)
// Jalankan: node server.js   |   Admin: /admin/dashboard/
const express = require('express');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const QRCode = require('qrcode');

const PORT = process.env.PORT || 3000;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD;
if (!ADMIN_PASSWORD) throw new Error('ADMIN_PASSWORD wajib diatur sebelum menjalankan GetPass.');
const IS_VERCEL = process.env.VERCEL === '1';
const TZ = process.env.EVENT_TZ || 'Asia/Makassar';
const DATA_DIR = path.join(__dirname, 'data');
const DB_FILE = path.join(DATA_DIR, 'db.json');
const PUB = path.join(__dirname, 'public');
const GOOGLE_SHEET_WEBHOOK_URL = process.env.GOOGLE_SHEET_WEBHOOK_URL || '';
const SHEET_QUEUE_FILE = path.join(DATA_DIR, 'google-sheet.queue.json');
const READ_ONLY_FS_ERRORS = new Set(['EACCES', 'EROFS', 'EPERM', 'ENOSPC']);
let filePersistenceAvailable = !IS_VERCEL;
let persistenceWarningShown = false;
let memorySheetQueue = [];

function disableFilePersistence(error) {
  filePersistenceAvailable = false;
  if (!persistenceWarningShown) {
    console.warn(
      'Penyimpanan file lokal tidak tersedia; data hanya sementara di memori. ' +
      'Atur GOOGLE_SHEET_WEBHOOK_URL untuk penyimpanan permanen.',
      error && error.code ? `(${error.code})` : '',
    );
    persistenceWarningShown = true;
  }
}

function isReadOnlyFileError(error) {
  return Boolean(error && (READ_ONLY_FS_ERRORS.has(error.code) || (IS_VERCEL && error.code === 'ENOENT')));
}

// ---------- Database (file JSON) ----------
const DEFAULT_DB = {
  secret: process.env.GETPASS_SECRET || crypto.createHash('sha256').update(ADMIN_PASSWORD).digest('hex'),
  eventName: 'IDR FEST 2026',
  souvenirStock: 500,
  communities: [
    { nama: 'Makassar Runners', kategori: 'Olahraga', kuota: 60 },
    { nama: 'Pedal Daeng', kategori: 'Olahraga', kuota: 50 },
    { nama: 'Anak Motor Sulsel', kategori: 'Otomotif', kuota: 80 },
    { nama: 'Klub Mobil Klasik', kategori: 'Otomotif', kuota: 40 },
    { nama: 'Fotografer Makassar', kategori: 'Kreatif', kuota: 50 },
    { nama: 'Desainer Muda', kategori: 'Kreatif', kuota: 40 },
    { nama: 'Pegiat Kuliner', kategori: 'Kreatif', kuota: 40 },
    { nama: 'Umum / Tanpa Komunitas', kategori: 'Umum', kuota: 140 },
  ],
  participants: [],
};

function loadDB() {
  let d;
  try {
    d = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT' && !IS_VERCEL) {
      d = JSON.parse(JSON.stringify(DEFAULT_DB));
    } else if (isReadOnlyFileError(error)) {
      disableFilePersistence(error);
      d = JSON.parse(JSON.stringify(DEFAULT_DB));
    } else {
      throw error;
    }
  }
  d.eventName ||= DEFAULT_DB.eventName;
  d.souvenirStock = Number.isFinite(d.souvenirStock) ? d.souvenirStock : DEFAULT_DB.souvenirStock;
  d.communities = Array.isArray(d.communities) ? d.communities : DEFAULT_DB.communities;
  d.participants = Array.isArray(d.participants) ? d.participants : [];
  d.secret ||= crypto.randomBytes(32).toString('hex');
  saveDB(d);
  return d;
}
function saveDB(d) {
  if (!filePersistenceAvailable) return;
  const tmp = DB_FILE + '.tmp';
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(tmp, JSON.stringify(d, null, 2));
    fs.renameSync(tmp, DB_FILE);
  } catch (error) {
    if (!isReadOnlyFileError(error)) throw error;
    disableFilePersistence(error);
  }
}
let db = loadDB();

// ---------- Util ----------
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
function newCode() {
  for (;;) {
    let c = 'IDR-';
    for (let i = 0; i < 5; i++) c += ALPHABET[crypto.randomInt(ALPHABET.length)];
    if (!db.participants.some((p) => p.kode === c)) return c;
  }
}
const clean = (s, n = 120) => String(s ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n);
const normWA = (s) => {
  let d = String(s || '').replace(/\D/g, '');
  if (d.startsWith('62')) d = '0' + d.slice(2);
  else if (d.startsWith('8')) d = '0' + d;
  return d;
};
const send = (res, code, body, headers = {}) => {
  const isObj = typeof body === 'object' && !Buffer.isBuffer(body);
  res.writeHead(code, {
    'Content-Type': isObj ? 'application/json; charset=utf-8' : 'text/plain; charset=utf-8',
    'Cache-Control': 'no-store',
    ...headers,
  });
  res.end(isObj ? JSON.stringify(body) : body);
};
function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > 100_000) { reject(new Error('too large')); req.destroy(); }
      else chunks.push(c);
    });
    req.on('end', () => {
      try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString()) : {}); }
      catch { reject(new Error('bad json')); }
    });
  });
}

// ---------- Auth admin ----------
const sign = (v) => crypto.createHmac('sha256', db.secret).update(v).digest('hex');
function safeEqual(a, b) {
  const left = Buffer.from(String(a || ''));
  const right = Buffer.from(String(b || ''));
  return left.length > 0 && left.length === right.length && crypto.timingSafeEqual(left, right);
}
function registrationQrPayload(community) {
  return `GETPASS-REG:${encodeURIComponent(community)}:${sign(`registration:${community}`)}`;
}
function communityFromRegistrationQr(payload) {
  const match = /^GETPASS-REG:([^:]+):([a-f0-9]{64})$/.exec(String(payload || '').trim());
  if (!match) return null;
  let name;
  try { name = decodeURIComponent(match[1]); }
  catch { return null; }
  const community = db.communities.find((item) => item.nama === name);
  return community && safeEqual(match[2], sign(`registration:${name}`)) ? community : null;
}
function makeToken() {
  const exp = Date.now() + 12 * 3600 * 1000;
  return `${exp}.${sign(String(exp))}`;
}
function isAdmin(req) {
  const m = /(?:^|;\s*)idr_admin=([^;]+)/.exec(req.headers.cookie || '');
  if (!m) return false;
  const [exp, sig] = m[1].split('.');
  if (!exp || !sig || Number(exp) < Date.now()) return false;
  const good = sign(exp);
  return sig.length === good.length && crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(good));
}
const attempts = new Map();
function tooManyAttempts(ip) {
  const now = Date.now();
  const arr = (attempts.get(ip) || []).filter((t) => now - t < 10 * 60 * 1000);
  attempts.set(ip, arr);
  return arr.length >= 10;
}

// ---------- Stats ----------
function hourKey(ts) {
  const p = new Intl.DateTimeFormat('en-GB', {
    timeZone: TZ, day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', hour12: false,
  }).formatToParts(new Date(ts)).reduce((a, x) => ((a[x.type] = x.value), a), {});
  const h = p.hour === '24' ? '00' : p.hour;
  return { key: `${p.year}-${p.month}-${p.day} ${h}`, label: `${p.day}/${p.month} ${h}:00` };
}
function stats() {
  const P = db.participants;
  const buckets = new Map();
  const bump = (ts, field) => {
    if (!ts) return;
    const { key, label } = hourKey(ts);
    if (!buckets.has(key)) buckets.set(key, { key, label, pendaftar: 0, checkin: 0, souvenir: 0 });
    buckets.get(key)[field]++;
  };
  P.forEach((p) => { bump(p.createdAt, 'pendaftar'); bump(p.checkinAt, 'checkin'); bump(p.voucherAt, 'souvenir'); });
  const hourly = [...buckets.values()].sort((a, b) => a.key.localeCompare(b.key)).slice(-24);
  const redeemed = P.filter((p) => p.voucherAt).length;
  return {
    eventName: db.eventName,
    total: P.length,
    checkedIn: P.filter((p) => p.checkinAt).length,
    redeemed,
    stockTotal: db.souvenirStock,
    stockLeft: Math.max(0, db.souvenirStock - redeemed),
    hourly,
    communities: db.communities.map((c) => {
      const n = P.filter((p) => p.komunitas === c.nama).length;
      return { ...c, terdaftar: n, persen: c.kuota ? Math.round((n / c.kuota) * 1000) / 10 : 0 };
    }),
  };
}
const publicParticipant = (p) => ({
  kode: p.kode, nama: p.nama, komunitas: p.komunitas, checkinAt: p.checkinAt, voucherAt: p.voucherAt,
});
const findByCode = (k) => db.participants.find((p) => p.kode === String(k || '').trim().toUpperCase());
const isSchoolCommunity = (name) => {
  const community = db.communities.find((item) => item.nama === name);
  return Boolean(community && String(community.kategori).trim().toLowerCase() === 'sekolah');
};
const schoolParticipant = (p) => ({
  id: p.id,
  kode: p.kode,
  nama: p.nama,
  email: p.email,
  wa: p.wa,
  checkinAt: p.checkinAt,
  voucherAt: p.voucherAt,
});

// ---------- Google Sheets sink ----------
function readSheetQueue() {
  if (!filePersistenceAvailable) return memorySheetQueue;
  try {
    memorySheetQueue = JSON.parse(fs.readFileSync(SHEET_QUEUE_FILE, 'utf8'));
    if (!Array.isArray(memorySheetQueue)) throw new Error('Antrean Google Sheets bukan array.');
  } catch (error) {
    if (error.code === 'ENOENT') return memorySheetQueue;
    if (isReadOnlyFileError(error)) {
      disableFilePersistence(error);
      return memorySheetQueue;
    }
    throw error;
  }
  return memorySheetQueue;
}
function saveSheetQueue(queue) {
  memorySheetQueue = queue;
  if (!filePersistenceAvailable) return;
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(SHEET_QUEUE_FILE, JSON.stringify(queue, null, 2));
  } catch (error) {
    if (!isReadOnlyFileError(error)) throw error;
    disableFilePersistence(error);
  }
}
async function postToGoogleSheet(payload) {
  if (!GOOGLE_SHEET_WEBHOOK_URL) {
    if (IS_VERCEL) {
      const error = new Error('GOOGLE_SHEET_WEBHOOK_URL wajib diatur di Vercel.');
      error.statusCode = 503;
      throw error;
    }
    return;
  }
  const queue = readSheetQueue();
  queue.push({ ...payload, queuedAt: Date.now() });
  saveSheetQueue(queue);
  await flushSheetQueue();
}
async function flushSheetQueue() {
  if (!GOOGLE_SHEET_WEBHOOK_URL) return;
  const queue = readSheetQueue();
  if (!queue.length) return;
  const remaining = [];
  for (const item of queue) {
    try {
      const r = await fetch(GOOGLE_SHEET_WEBHOOK_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(item),
        signal: AbortSignal.timeout(10000),
      });
      if (!r.ok) throw new Error(`Google Sheets mengembalikan HTTP ${r.status}`);
      const result = await r.json();
      if (result && result.ok === false) throw new Error(result.error || 'Google Sheets menolak perubahan.');
    } catch (error) {
      console.error('Sinkronisasi Google Sheets gagal:', error.message);
      remaining.push(item);
    }
  }
  saveSheetQueue(remaining);
  if (remaining.length) {
    const error = new Error('Sebagian perubahan gagal disimpan ke Google Sheets.');
    error.statusCode = 503;
    throw error;
  }
}
const isoSheet = (value) => value ? new Date(value).toISOString() : '';
const sheetParticipant = (action, p) => ({
  action,
  kode: p.kode,
  nama: p.nama,
  email: p.email,
  wa: p.wa,
  komunitas: p.komunitas,
  createdAt: isoSheet(p.createdAt),
  checkinAt: isoSheet(p.checkinAt),
  voucherAt: isoSheet(p.voucherAt),
});

// ---------- API ----------
async function api(req, res, url) {
  const route = `${req.method} ${url.pathname.replace(/\/+$/, '')}`;

  // publik
  if (route === 'GET /api/info') {
    const s = stats();
    return send(res, 200, {
      eventName: db.eventName,
      communities: s.communities.map((c) => ({
        nama: c.nama, kategori: c.kategori, sisa: Math.max(0, c.kuota - c.terdaftar), penuh: c.terdaftar >= c.kuota,
      })),
    });
  }
  if (route === 'GET /api/registration/qr') {
    const community = db.communities.find((item) => item.nama === url.searchParams.get('komunitas'));
    if (!community) return send(res, 404, { error: 'Komunitas/instansi tidak ditemukan.' });
    const image = await QRCode.toBuffer(registrationQrPayload(community.nama), {
      type: 'png',
      errorCorrectionLevel: 'H',
      margin: 3,
      width: 440,
    });
    const downloadHeader = url.searchParams.get('download') === '1'
      ? { 'Content-Disposition': 'attachment; filename="getpass-qr-pendaftaran.png"' }
      : {};
    return send(res, 200, image, { 'Content-Type': 'image/png', ...downloadHeader });
  }
  if (route === 'GET /api/registration/validate') {
    const community = communityFromRegistrationQr(url.searchParams.get('qr'));
    if (!community) return send(res, 403, { error: 'QR pendaftaran tidak valid. Pindai QR komunitas/instansi resmi.' });
    const registered = db.participants.filter((p) => p.komunitas === community.nama).length;
    return send(res, 200, {
      valid: true,
      komunitas: community.nama,
      kategori: community.kategori,
      penuh: registered >= community.kuota,
      sisa: Math.max(0, community.kuota - registered),
    });
  }
  if (route === 'GET /api/ticket/qr') {
    const kode = String(url.searchParams.get('kode') || '').trim().toUpperCase();
    if (!/^IDR-[A-HJ-NP-Z2-9]{5}$/.test(kode) || !findByCode(kode))
      return send(res, 404, { error: 'Kode tiket tidak ditemukan.' });
    const image = await QRCode.toBuffer(kode, {
      type: 'png',
      errorCorrectionLevel: 'M',
      margin: 2,
      width: 320,
    });
    return send(res, 200, image, { 'Content-Type': 'image/png' });
  }
  if (route === 'POST /api/register') {
    const b = await readBody(req);
    const qrCommunity = communityFromRegistrationQr(b.eventQr);
    if (!qrCommunity)
      return send(res, 403, { error: 'Pindai QR komunitas/instansi resmi terlebih dahulu.' });
    const nama = clean(b.nama, 80), email = clean(b.email, 120).toLowerCase(), wa = normWA(b.wa), kom = clean(b.komunitas);
    if (kom !== qrCommunity.nama)
      return send(res, 403, { error: 'Komunitas/instansi tidak sesuai dengan QR yang dipindai.' });
    if (nama.length < 2) return send(res, 400, { error: 'Nama lengkap wajib diisi.' });
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return send(res, 400, { error: 'Format email tidak valid.' });
    if (!/^0\d{9,13}$/.test(wa)) return send(res, 400, { error: 'Nomor WhatsApp tidak valid.' });
    const c = db.communities.find((x) => x.nama === kom);
    if (!c) return send(res, 400, { error: 'Pilih komunitas yang tersedia.' });
    if (db.participants.some((p) => p.email === email || p.wa === wa))
      return send(res, 409, { error: 'Email atau nomor WhatsApp ini sudah terdaftar.' });
    if (db.participants.filter((p) => p.komunitas === kom).length >= c.kuota)
      return send(res, 409, { error: `Kuota komunitas "${kom}" sudah penuh. Silakan pilih komunitas lain.` });
    const p = { id: crypto.randomUUID(), kode: newCode(), nama, email, wa, komunitas: kom, createdAt: Date.now(), checkinAt: null, voucherAt: null };
    db.participants.push(p);
    saveDB(db);
    await postToGoogleSheet(sheetParticipant('upsert', p));
    return send(res, 201, { kode: p.kode, nama: p.nama, komunitas: p.komunitas });
  }

  // login
  if (route === 'POST /api/admin/login') {
    const ip = req.socket.remoteAddress;
    if (tooManyAttempts(ip)) return send(res, 429, { error: 'Terlalu banyak percobaan. Coba lagi nanti.' });
    const b = await readBody(req);
    const h = (s) => crypto.createHash('sha256').update(String(s)).digest();
    if (!crypto.timingSafeEqual(h(b.password), h(ADMIN_PASSWORD))) {
      const arr = attempts.get(ip) || [];
      arr.push(Date.now());
      attempts.set(ip, arr);
      return send(res, 401, { error: 'Password salah.' });
    }
    attempts.delete(ip);
    const secure = process.env.HTTPS === '1' ? '; Secure' : '';
    return send(res, 200, { ok: true }, { 'Set-Cookie': `idr_admin=${makeToken()}; HttpOnly; SameSite=Lax; Path=/; Max-Age=43200${secure}` });
  }
  if (route === 'POST /api/admin/logout' && !isAdmin(req))
    return send(res, 401, { error: 'Unauthorized' });
  if (route === 'POST /api/admin/logout')
    return send(res, 200, { ok: true }, { 'Set-Cookie': 'idr_admin=; HttpOnly; Path=/; Max-Age=0' });

  // admin
  if (!url.pathname.startsWith('/api/admin/')) return send(res, 404, { error: 'Not found' });
  if (!isAdmin(req)) return send(res, 401, { error: 'Unauthorized' });

  if (route === 'GET /api/admin/stats') return send(res, 200, stats());

  if (route === 'GET /api/admin/sekolah') {
    const schools = db.communities
      .filter((community) => String(community.kategori).trim().toLowerCase() === 'sekolah')
      .map((community) => {
        const participants = db.participants.filter((p) => p.komunitas === community.nama);
        return {
          nama: community.nama,
          total: participants.length,
          checkedIn: participants.filter((p) => p.checkinAt).length,
        };
      });
    return send(res, 200, { schools });
  }

  if (route === 'GET /api/admin/sekolah/peserta') {
    const komunitas = url.searchParams.get('komunitas') || '';
    if (!isSchoolCommunity(komunitas))
      return send(res, 404, { error: 'Sekolah tidak ditemukan.' });
    const items = db.participants
      .filter((p) => p.komunitas === komunitas)
      .sort((a, b) => a.nama.localeCompare(b.nama, 'id'))
      .map(schoolParticipant);
    return send(res, 200, { komunitas, items });
  }

  if (route === 'PATCH /api/admin/sekolah/peserta') {
    const b = await readBody(req);
    const p = db.participants.find((participant) => participant.id === b.id);
    if (!p || !isSchoolCommunity(p.komunitas))
      return send(res, 404, { error: 'Peserta sekolah tidak ditemukan.' });
    const nama = clean(b.nama, 80);
    const email = clean(b.email, 120).toLowerCase();
    const wa = normWA(b.wa);
    if (nama.length < 2) return send(res, 400, { error: 'Nama minimal 2 karakter.' });
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email))
      return send(res, 400, { error: 'Format email tidak valid.' });
    if (!/^0\d{9,13}$/.test(wa))
      return send(res, 400, { error: 'Nomor WhatsApp tidak valid.' });
    if (db.participants.some((item) => item.id !== p.id && (item.email === email || item.wa === wa)))
      return send(res, 409, { error: 'Email atau nomor WhatsApp sudah digunakan peserta lain.' });
    p.nama = nama;
    p.email = email;
    p.wa = wa;
    saveDB(db);
    await postToGoogleSheet(sheetParticipant('upsert', p));
    return send(res, 200, { ok: true, peserta: schoolParticipant(p) });
  }

  if (route === 'POST /api/admin/sekolah/checkin') {
    const b = await readBody(req);
    if (!Array.isArray(b.ids) || !b.ids.length || b.ids.length > 500)
      return send(res, 400, { error: 'Pilih 1 sampai 500 peserta.' });
    const ids = [...new Set(b.ids.filter((id) => typeof id === 'string'))];
    if (!ids.length) return send(res, 400, { error: 'Daftar peserta tidak valid.' });
    const checkedIn = [];
    let alreadyCheckedIn = 0;
    let notEligible = 0;
    const now = Date.now();
    for (const id of ids) {
      const p = db.participants.find((participant) => participant.id === id);
      if (!p || !isSchoolCommunity(p.komunitas)) {
        notEligible++;
      } else if (p.checkinAt) {
        alreadyCheckedIn++;
      } else {
        p.checkinAt = now;
        checkedIn.push(p);
      }
    }
    if (checkedIn.length) {
      saveDB(db);
      for (const p of checkedIn) await postToGoogleSheet(sheetParticipant('upsert', p));
    }
    return send(res, 200, { checkedIn: checkedIn.length, alreadyCheckedIn, notEligible });
  }

  if (route === 'GET /api/admin/peserta') {
    const q = (url.searchParams.get('q') || '').toLowerCase();
    const list = db.participants
      .filter((p) => !q || [p.nama, p.kode, p.email, p.wa, p.komunitas].some((v) => v.toLowerCase().includes(q)))
      .sort((a, b) => b.createdAt - a.createdAt);
    return send(res, 200, { total: list.length, items: list });
  }
  if (route === 'GET /api/admin/peserta.csv') {
    const esc = (v) => {
      let value = String(v ?? '');
      if (/^[=+\-@]/.test(value)) value = "'" + value;
      return `"${value.replace(/"/g, '""')}"`;
    };
    const iso = (t) => (t ? new Date(t).toISOString() : '');
    const rows = [['Kode', 'Nama', 'Email', 'WhatsApp', 'Komunitas', 'Daftar', 'Check-in', 'Souvenir']];
    db.participants.forEach((p) => rows.push([p.kode, p.nama, p.email, "'" + p.wa, p.komunitas, iso(p.createdAt), iso(p.checkinAt), iso(p.voucherAt)]));
    return send(res, 200, '\ufeff' + rows.map((r) => r.map(esc).join(',')).join('\n'), {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': 'attachment; filename="peserta-idrfest.csv"',
    });
  }
  if (route === 'GET /api/admin/lookup') {
    const p = findByCode(url.searchParams.get('kode'));
    return p ? send(res, 200, publicParticipant(p)) : send(res, 404, { error: 'Kode tidak ditemukan.' });
  }
  if (route === 'POST /api/admin/checkin') {
    const b = await readBody(req);
    const p = findByCode(b.kode);
    if (!p) return send(res, 404, { error: 'Kode tidak ditemukan.' });
    if (p.checkinAt) return send(res, 409, { error: 'Peserta sudah check-in.', peserta: publicParticipant(p) });
    p.checkinAt = Date.now();
    saveDB(db);
    await postToGoogleSheet(sheetParticipant('upsert', p));
    return send(res, 200, { ok: true, peserta: publicParticipant(p) });
  }
  if (route === 'POST /api/admin/voucher') {
    const b = await readBody(req);
    const p = findByCode(b.kode);
    if (!p) return send(res, 404, { error: 'Kode tidak ditemukan.' });
    if (!p.checkinAt) return send(res, 409, { error: 'Peserta belum check-in.', peserta: publicParticipant(p) });
    if (p.voucherAt) return send(res, 409, { error: 'Voucher sudah ditukar.', peserta: publicParticipant(p) });
    if (stats().stockLeft <= 0) return send(res, 409, { error: 'Stok souvenir habis.' });
    p.voucherAt = Date.now();
    saveDB(db);
    await postToGoogleSheet(sheetParticipant('upsert', p));
    return send(res, 200, { ok: true, peserta: publicParticipant(p), stockLeft: stats().stockLeft });
  }
  if (route === 'DELETE /api/admin/peserta') {
    const id = url.searchParams.get('id');
    const i = db.participants.findIndex((p) => p.id === id);
    if (i < 0) return send(res, 404, { error: 'Peserta tidak ditemukan.' });
    const removed = db.participants[i];
    db.participants.splice(i, 1);
    saveDB(db);
    await postToGoogleSheet({ action: 'delete', kode: removed.kode });
    return send(res, 200, { ok: true });
  }
  return send(res, 404, { error: 'Not found' });
}

// ---------- Static ----------
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon' };
function serveStatic(req, res, url) {
  let p = decodeURIComponent(url.pathname);
  const isAdminPage = p.startsWith('/admin/') && !p.startsWith('/admin/login');
  if (isAdminPage && !isAdmin(req)) { res.writeHead(302, { Location: '/admin/login/' }); return res.end(); }
  if (p.endsWith('/')) p += 'index.html';
  else if (!path.extname(p)) { res.writeHead(301, { Location: p + '/' }); return res.end(); }
  const isQrLibrary = p === '/assets/html5-qrcode.min.js';
  const file = isQrLibrary
    ? path.join(__dirname, 'node_modules', 'html5-qrcode', 'html5-qrcode.min.js')
    : path.normalize(path.join(PUB, p));
  if (!isQrLibrary && !file.startsWith(PUB + path.sep)) return send(res, 403, 'Forbidden');
  fs.readFile(file, (err, buf) => {
    if (err) return send(res, 404, 'Halaman tidak ditemukan');
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(buf);
  });
}

const app = express();
app.disable('x-powered-by');
app.all('*', async (req, res) => {
  try {
    const url = new URL(req.url, 'http://x');
    if (url.pathname.startsWith('/api/')) return await api(req, res, url);
    return serveStatic(req, res, url);
  } catch (e) {
    console.error('Permintaan GetPass gagal:', e);
    const status = e.message === 'too large' ? 413 : (e.statusCode || 400);
    const message = status === 413 ? 'Data terlalu besar.' : (status === 503
      ? 'Penyimpanan permanen gagal. Silakan coba lagi.'
      : 'Permintaan tidak valid.');
    send(res, status, { error: message });
  }
});

if (GOOGLE_SHEET_WEBHOOK_URL && !IS_VERCEL) {
  flushSheetQueue().catch((error) => console.error('Sinkronisasi Google Sheets gagal:', error));
  setInterval(() => flushSheetQueue().catch((error) => console.error('Retry Google Sheets gagal:', error)), 60 * 1000);
}

if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`GetPass berjalan di http://localhost:${PORT}`);
    console.log(`Admin: http://localhost:${PORT}/admin/dashboard/  (password: dari ADMIN_PASSWORD)`);
    if (GOOGLE_SHEET_WEBHOOK_URL) console.log('Google Sheets sinkronisasi aktif');
  });
}

module.exports = app;
