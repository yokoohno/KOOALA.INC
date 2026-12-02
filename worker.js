/**
 * worker.js — Cloudflare Worker untuk Kooala.inc Virtual Office (frontend tetap di GitHub Pages).
 *
 * Satu Worker, paket GRATIS, melayani:
 *  1. Proxy Gemini  : POST /gemini/<model>:generateContent  (API key Gemini hanya ada di secret Worker)
 *  2. Data nasabah  : GET/PUT /api/clients                  (D1)
 *  3. Reminder Mili : GET /api/reminders, POST /api/reminders/ack, POST /api/cron/run (D1)
 *  4. Web Push      : POST/DELETE /api/push/subscribe, POST /api/push/test  + Cron harian (notifikasi saat aplikasi tertutup)
 *  5. Google Sheets : POST /api/sheets/read                 (service account read-only; Sheet TIDAK perlu dipublikasikan)
 *  5b. Diagnosa     : POST /api/gemini-diagnose           (tes kecil per model + klasifikasi error Google asli)
 *  6. Bhola         : _office.agent = "bhola" → Google Search dipaksa site:prudentialsyariah.co.id + penyaring sumber resmi
 *
 * Semua endpoint (kecuali GET / dan OPTIONS) wajib header X-Office-Pin yang cocok dengan secret OFFICE_PIN.
 *
 * Secret / variabel (lihat PANDUAN-CLOUDFLARE.md):
 *   GEMINI_API_KEY (secret)      OFFICE_PIN (secret)
 *   ALLOWED_ORIGIN (var)         contoh: https://username.github.io  (boleh beberapa, dipisah koma)
 *   DB (binding D1)
 *   VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY (secret) + VAPID_SUBJECT (var, mis. mailto:anda@email.com)   → push
 *   GOOGLE_SERVICE_ACCOUNT (secret, isi file JSON service account)                                    → Google Sheets
 *   Opsional: RATE_PER_MIN (default 30), DAILY_LIMIT (default 800), REMIND_DAYS (default 2), VIDEO_DAILY_LIMIT (default 4 klip Veo/hari)
 */

const GEMINI_BASE = 'https://generativelanguage.googleapis.com/v1beta/models';
const OFFICIAL_DOMAIN = 'prudentialsyariah.co.id';
const OFFICIAL_RE = /(^|\.)prudentialsyariah\.co\.id$/i;
const TZ = 'Asia/Jakarta';
const MAX_BODY = 1.5 * 1024 * 1024;     // gambar referensi (base64) ikut masuk
const MAX_OUT_TOKENS = 8192;
const DEFAULT_OUT_TOKENS = 1024;      // bila klien tak mengirim batas output → hemat token
const LIM = { contents: 8, part: 12000, total: 60000, system: 20000 };   // pertahanan kedua terhadap 413/pembengkakan konteks

/* ---------- util umum ---------- */
function cors(request, env) {
  const allow = String(env.ALLOWED_ORIGIN || '*').trim();
  const list = allow.split(',').map((s) => s.trim().replace(/\/+$/, '')).filter(Boolean);
  const origin = request.headers.get('Origin') || '';
  const value = allow === '*' ? '*' : list.includes(origin) ? origin : list[0] || '*';
  return {
    'Access-Control-Allow-Origin': value,
    'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, X-Office-Pin, X-Request-Id',
    'Access-Control-Expose-Headers': 'Retry-After',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin'
  };
}
function reply(request, env, body, status) {
  return new Response(JSON.stringify(body), { status: status || 200, headers: Object.assign({ 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }, cors(request, env)) });
}
const err = (request, env, msg, status) => reply(request, env, { error: msg }, status || 400);

async function sha256(s) { return new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(s)))); }
async function pinMatches(given, expected) {            // perbandingan waktu-konstan
  if (!given || !expected) return false;
  const [a, b] = await Promise.all([sha256(given), sha256(expected)]);
  let d = 0; for (let i = 0; i < a.length; i++) d |= a[i] ^ b[i];
  return d === 0;
}
const b64u = (buf) => { let s = ''; new Uint8Array(buf).forEach((c) => { s += String.fromCharCode(c); }); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
const b64uToBytes = (s) => { s = s.replace(/-/g, '+').replace(/_/g, '/'); while (s.length % 4) s += '='; const r = atob(s), u = new Uint8Array(r.length); for (let i = 0; i < r.length; i++) u[i] = r.charCodeAt(i); return u; };
const b64uStr = (s) => b64u(new TextEncoder().encode(s));

/* ---------- tanggal Asia/Jakarta ---------- */
function todayISO(d) {
  const p = {}; new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(d || new Date()).forEach((x) => { p[x.type] = x.value; });
  return p.year + '-' + p.month + '-' + p.day;
}
const dayNum = (iso) => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || ''); return m ? Math.round(Date.UTC(+m[1], +m[2] - 1, +m[3]) / 86400000) : null; };
const isoFromDay = (n) => new Date(n * 86400000).toISOString().slice(0, 10);
const rkey = (nama, no_polis, due) => [nama, no_polis, due].map((s) => String(s || '').trim().toLowerCase().replace(/\s+/g, ' ')).join('|');

/* ---------- pembatasan request (D1 bila ada, jika tidak memori isolate) ---------- */
const mem = new Map();
async function bump(env, key, windowSec) {
  const now = Math.floor(Date.now() / 1000);
  if (env.DB) {
    try {
      const r = await env.DB.prepare('INSERT INTO rate(k,n,exp) VALUES(?1,1,?2) ON CONFLICT(k) DO UPDATE SET n = CASE WHEN exp < ?3 THEN 1 ELSE n+1 END, exp = CASE WHEN exp < ?3 THEN ?2 ELSE exp END RETURNING n')
        .bind(key, now + windowSec, now).first();
      return r ? r.n : 1;
    } catch (e) { /* tabel belum dibuat → pakai memori */ }
  }
  const m = mem.get(key);
  if (!m || m.exp < now) { mem.set(key, { n: 1, exp: now + windowSec }); return 1; }
  m.n++; return m.n;
}
async function peek(env, key) {
  const now = Math.floor(Date.now() / 1000);
  if (env.DB) { try { const r = await env.DB.prepare('SELECT n FROM rate WHERE k=?1 AND exp>=?2').bind(key, now).first(); return r ? r.n : 0; } catch (e) { /* noop */ } }
  const m = mem.get(key); return m && m.exp >= now ? m.n : 0;
}

/* ---------- Gemini ---------- */
const ALLOWED_TOOLS = ['googleSearch', 'urlContext'];
function hostOf(u) { try { return new URL(u).hostname; } catch (e) { return ''; } }

function trimGemini(body) {                                          // klien sudah memangkas; ini jaring pengaman bila ada klien lama/bug
  const clip = (s, n) => (typeof s === 'string' && s.length > n ? s.slice(0, n - 1) + '…' : s);
  if (Array.isArray(body.contents) && body.contents.length > LIM.contents) body.contents = body.contents.slice(-LIM.contents);
  while (body.contents.length > 1 && body.contents[0].role !== 'user') body.contents.shift();
  body.contents.forEach((c) => (c.parts || []).forEach((p) => { if (typeof p.text === 'string') p.text = clip(p.text, LIM.part); }));
  const sp = body.systemInstruction && body.systemInstruction.parts && body.systemInstruction.parts[0];
  if (sp && typeof sp.text === 'string') sp.text = clip(sp.text, LIM.system);
}
function textSize(body) {
  let n = 0; [].concat(body.contents || []).forEach((c) => (c.parts || []).forEach((p) => { if (typeof p.text === 'string') n += p.text.length; }));
  const sp = body.systemInstruction && body.systemInstruction.parts && body.systemInstruction.parts[0]; if (sp && sp.text) n += sp.text.length;
  return n;
}
function prepareGemini(body) {
  const meta = body._office || {}; delete body._office;
  if (Array.isArray(body.tools)) body.tools = body.tools.filter((t) => t && ALLOWED_TOOLS.some((k) => k in t));
  body.generationConfig = Object.assign({}, body.generationConfig);
  body.generationConfig.maxOutputTokens = Math.min(Number(body.generationConfig.maxOutputTokens) || DEFAULT_OUT_TOKENS, MAX_OUT_TOKENS);
  if (meta.agent === 'bhola') {
    // Google Search grounding tidak bisa dibatasi ke satu domain lewat API → paksa lewat instruksi site: + saring sumber setelahnya
    const lastUser = [].concat(body.contents || []).reverse().find((c) => c.role === 'user');
    const lastText = lastUser ? (lastUser.parts || []).map((p) => p.text || '').join(' ') : '';
    body.tools = [{ googleSearch: {} }];
    if (new RegExp('https?://[^\\s]*' + OFFICIAL_DOMAIN.replace(/\./g, '\\.'), 'i').test(lastText)) body.tools.push({ urlContext: {} });
    const rule = 'ATURAN PENCARIAN RESMI (WAJIB): setiap pencarian web harus memakai operator "site:' + OFFICIAL_DOMAIN + '" (contoh: site:' + OFFICIAL_DOMAIN + ' manfaat produk kesehatan). ' +
      'Fakta produk (manfaat, premi/kontribusi, syarat, pengecualian, masa tunggu, batas manfaat) hanya boleh bersumber dari domain ' + OFFICIAL_DOMAIN + ' atau pustaka internal Bos. ' +
      'Jangan memakai blog, agen, forum, atau media lain sebagai dasar fakta produk. Jika tidak ada hasil dari domain resmi, katakan terus terang bahwa informasinya tidak ditemukan.';
    const sys = (body.systemInstruction && body.systemInstruction.parts && body.systemInstruction.parts[0] && body.systemInstruction.parts[0].text) || '';
    body.systemInstruction = { parts: [{ text: (sys ? sys + '\n\n' : '') + rule }] };
  }
  return meta;
}
function officialReport(j) {
  const c = j && j.candidates && j.candidates[0], official = [], other = [], seen = {};
  ((c && c.groundingMetadata && c.groundingMetadata.groundingChunks) || []).forEach((ch) => {
    const w = ch && ch.web; if (!w) return;
    const dom = String(w.title || '').trim() || hostOf(w.uri);       // untuk Google Search, "title" berisi nama domain sumber
    const k = dom + '|' + w.uri; if (seen[k]) return; seen[k] = 1;
    (OFFICIAL_RE.test(dom) || OFFICIAL_RE.test(hostOf(w.uri)) ? official : other).push({ title: dom, uri: w.uri });
  });
  ((c && c.urlContextMetadata && c.urlContextMetadata.urlMetadata) || []).forEach((u) => {
    if (u && u.retrievedUrl && OFFICIAL_RE.test(hostOf(u.retrievedUrl)) && !official.some((o) => o.uri === u.retrievedUrl)) official.push({ title: hostOf(u.retrievedUrl), uri: u.retrievedUrl });
  });
  return { official, other, verdict: official.length ? (other.length ? 'mixed' : 'official') : 'none', domain: OFFICIAL_DOMAIN };
}
/* ---------- Diagnosis error Gemini ----------
 * Membaca JSON error ASLI Google (error.code/status/message/details: QuotaFailure.violations[quotaMetric, quotaId, quotaDimensions], RetryInfo.retryDelay)
 * lalu mengelompokkan: rpm | tpm | ipm | rpd | tpd | grounding | no_quota (limit: 0 → model tidak punya jatah free tier) | billing | spend |
 * model_not_found | auth | geo | invalid | server | worker_limit | unknown_429.  Hanya rpm/tpm/ipm/server yang boleh dicoba ulang. */
function parseDuration(v) { const m = /^(\d+(?:\.\d+)?)s$/.exec(String(v || '')); return m ? Number(m[1]) : 0; }
function secondsToPacificMidnight() {                                   // kuota harian Google (RPD) reset tengah malam waktu Pasifik
  const now = new Date(), p = {};
  new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(now).forEach((x) => { p[x.type] = x.value; });
  const used = (Number(p.hour) % 24) * 3600 + Number(p.minute) * 60 + Number(p.second);
  return Math.max(60, 86400 - used);
}
function classifyGemini(status, j, tools) {
  const e = (j && j.error) || {}, details = Array.isArray(e.details) ? e.details : [];
  const msg = String(e.message || ''), st = String(e.status || '');
  let retryInfo = 0, violations = [], reason = '';
  details.forEach((d) => {
    const t = String((d && d['@type']) || '');
    if (/RetryInfo/.test(t)) retryInfo = parseDuration(d.retryDelay);
    if (/QuotaFailure/.test(t)) violations = violations.concat(d.violations || []);
    if (/ErrorInfo/.test(t)) reason = String(d.reason || '');
  });
  const mRetry = /retry in ([\d.]+)s/i.exec(msg); if (!retryInfo && mRetry) retryInfo = Math.ceil(Number(mRetry[1]));
  const v = violations[0] || {};
  const quotaId = String(v.quotaId || ''), metric = String(v.quotaMetric || ''), dims = v.quotaDimensions || {};
  const allQ = violations.map((x) => String(x.quotaId || '') + ' ' + String(x.quotaMetric || '')).join(' ') + ' ' + msg;
  const base = { status, code: e.code || status, apiStatus: st, quotaMetric: metric, quotaId, quotaDimensions: dims, model: dims.model || '', retryDelay: retryInfo || 0, usedTools: !!tools, limitZero: false, message: msg.slice(0, 400) };
  const out = (kind, retryable, extra) => Object.assign(base, { kind, retryable: !!retryable }, extra || {});
  if (status === 429 || st === 'RESOURCE_EXHAUSTED') {
    const limitZero = /limit:\s*0\b/i.test(msg + ' ' + JSON.stringify(violations));
    base.limitZero = limitZero;
    if (/spend|spending cap|budget/i.test(msg)) return out('spend', false);
    if (/billing/i.test(reason) && !/plan and billing/i.test(msg)) return out('billing', false);
    if (/ground|google_search|search/i.test(allQ)) return out('grounding', false, { daily: !/minute/i.test(allQ) });
    if (limitZero) return out('no_quota', false);
    if (/PerDay|per day|RequestsPerDay/i.test(allQ) && /Tokens/i.test(allQ)) return out('tpd', false, { daily: true });
    if (/PerDay|per day/i.test(allQ)) return out('rpd', false, { daily: true });
    if (/image/i.test(allQ) && /PerMinute/i.test(allQ)) return out('ipm', true);
    if (/Token/i.test(allQ) && /PerMinute|per minute/i.test(allQ)) return out('tpm', true);
    if (/Request/i.test(allQ) && /PerMinute|per minute/i.test(allQ)) return out('rpm', true);
    return out('unknown_429', !!retryInfo && retryInfo <= 30);          // pesan generik tanpa rincian: hanya dicoba ulang bila Google memberi retryDelay pendek
  }
  if (status === 404 || st === 'NOT_FOUND') return out('model_not_found', false);
  if (status === 403 || status === 401 || st === 'PERMISSION_DENIED' || st === 'UNAUTHENTICATED') return out('auth', false);
  if (status === 400 && /location is not supported/i.test(msg)) return out('geo', false);
  if (status === 400 && (st === 'FAILED_PRECONDITION' || /billing|free tier is not available/i.test(msg))) return out('billing', false);
  if (status === 400) return out('invalid', false);
  if (status === 503 || status === 500 || status === 504 || st === 'UNAVAILABLE' || st === 'INTERNAL' || st === 'DEADLINE_EXCEEDED') return out('server', true);
  return out('unknown', false);
}
const delayMs = (ms) => new Promise((r) => setTimeout(r, ms));
/* retry: maks 2 kali ulang (3 percobaan), total tunggu ≤ 20 dtk. Jeda = retryDelay dari Google bila ada, jika tidak exponential backoff + full jitter. */
function backoffMs(attempt, diag) {
  if (diag.retryDelay > 0) return Math.min(diag.retryDelay * 1000 + Math.random() * 400, 15000);
  return Math.min(1500 * Math.pow(2, attempt) * (0.5 + Math.random() * 0.5), 8000);
}
const RETRY_MAX = 2, RETRY_BUDGET_MS = 20000;
/* "blok kuota": setelah kuota harian/tanpa-jatah terdeteksi, panggilan sama langsung ditolak di Worker (tanpa menembak Google lagi) sampai jendelanya lewat */
const blockKey = (model, tools) => 'qb:' + model + ':' + (tools ? 'g' : 'p');
async function googleCall(env, model, body, tools) {
  const url = GEMINI_BASE + '/' + model + ':generateContent', init = { method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': env.GEMINI_API_KEY }, body: JSON.stringify(body) };
  let attempt = 0, spent = 0, last;
  for (;;) {
    const res = await fetch(url, init); const text = await res.text();
    let j = null; try { j = JSON.parse(text); } catch (e) { /* bukan JSON */ }
    if (res.ok && j) return { res, j, attempts: attempt + 1 };
    const diag = j ? classifyGemini(res.status, j, tools) : { kind: 'unknown', retryable: res.status >= 500, status: res.status, retryDelay: 0, message: text.slice(0, 200) };
    last = { res, j: j || { error: { code: res.status, message: text.slice(0, 300), status: 'NON_JSON' } }, diag, attempts: attempt + 1 };
    if (!diag.retryable || attempt >= RETRY_MAX) return last;
    const wait = backoffMs(attempt, diag);
    if (spent + wait > RETRY_BUDGET_MS) return last;                     // jangan menahan pengguna terlalu lama
    spent += wait; attempt++; await delayMs(wait);
  }
}
function adviceFor(d) {
  const m = d.model ? ' (' + d.model + ')' : '';
  switch (d.kind) {
    case 'rpm': return 'Terlalu banyak permintaan per menit' + m + '. Sementara — tunggu sebentar.';
    case 'tpm': return 'Terlalu banyak token per menit' + m + '. Persingkat pesan/lampiran atau tunggu semenit.';
    case 'ipm': return 'Batas gambar per menit' + m + '. Tunggu sebentar.';
    case 'rpd': return 'Kuota HARIAN model' + m + ' habis. Reset tengah malam waktu Pasifik (±14:00 WIB). Tidak dicoba ulang.';
    case 'tpd': return 'Kuota token HARIAN model' + m + ' habis. Reset tengah malam waktu Pasifik. Tidak dicoba ulang.';
    case 'grounding': return 'Kuota Google Search (grounding)' + m + ' habis/tidak tersedia di paket ini. Pencarian web di free tier hanya untuk model tertentu (mis. 2.5 Flash); model Gemini 3.x membutuhkan billing.';
    case 'no_quota': return 'Model' + m + ' TIDAK punya jatah free tier di project ini (limit: 0). Ganti ke model yang tersedia gratis (mis. gemini-2.5-flash / gemini-2.5-flash-lite) atau aktifkan billing (atas persetujuan Bos).';
    case 'billing': return 'Masalah billing/akses free tier di project Google ini. Periksa AI Studio → Billing dan wilayah project.';
    case 'spend': return 'Batas pengeluaran project tercapai. Periksa AI Studio → Billing.';
    case 'model_not_found': return 'Model' + m + ' tidak ditemukan / tidak didukung oleh key ini. Periksa nama model.';
    case 'auth': return 'API key ditolak atau dibatasi (403/401). Pastikan key dari project AI Studio yang benar dan tidak dibatasi.';
    case 'geo': return 'Google menolak lokasi server Worker. Atur Placement wilayah di Cloudflare (lihat panduan).';
    case 'invalid': return 'Permintaan ditolak Google (400): ' + (d.message || '').slice(0, 160);
    case 'server': return 'Server Google sedang sibuk (5xx). Sementara.';
    case 'unknown_429': return 'Google membalas 429 tanpa rincian kuota. Jalankan 🩺 Diagnosa Gemini untuk melihat model/kuota mana yang habis.';
    default: return 'Kesalahan tidak dikenal dari Google (' + d.status + ').';
  }
}
async function setQuotaBlock(env, model, tools, diag) {
  let sec = 0;
  if (diag.kind === 'rpd' || diag.kind === 'tpd' || (diag.kind === 'grounding' && diag.daily)) sec = secondsToPacificMidnight();
  else if (diag.kind === 'no_quota' || diag.kind === 'grounding' || diag.kind === 'model_not_found') sec = 600;
  else if (diag.kind === 'rpm' || diag.kind === 'tpm' || diag.kind === 'ipm') sec = Math.max(20, Math.min(120, diag.retryDelay || 30));
  if (sec > 0) { try { await bump(env, blockKey(model, tools), Math.min(sec, 86400)); } catch (e) { /* noop */ } }
  return sec;
}
async function handleGemini(request, env, model) {
  if (!env.GEMINI_API_KEY) return err(request, env, 'Server belum dikonfigurasi: GEMINI_API_KEY belum diisi di Cloudflare.', 500);
  if (!/^gemini-[a-z0-9.\-]+$/i.test(model)) return err(request, env, 'Nama model tidak valid (harus diawali "gemini-").', 400);
  let body; try { body = await request.json(); } catch (e) { return err(request, env, 'Body harus JSON yang valid.', 400); }
  if (!body || !Array.isArray(body.contents) || !body.contents.length) return err(request, env, 'contents wajib berupa array yang tidak kosong.', 400);
  // anti-proses-ganda: satu X-Request-Id hanya boleh dipakai sekali dalam 2 menit (klien lama tanpa header tetap jalan)
  const rid = (request.headers.get('X-Request-Id') || '').slice(0, 64);
  if (rid && (await bump(env, 'rid:' + rid, 120)) > 1) return reply(request, env, { error: 'Permintaan duplikat diabaikan (X-Request-Id sudah diproses). Tidak dihitung ke kuota Google.', _office: { diag: { kind: 'duplicate', retryable: false, status: 409 } } }, 409);
  trimGemini(body);
  if (textSize(body) > LIM.total) return err(request, env, 'Permintaan terlalu besar (413). Persingkat pesan/lampiran lalu kirim ulang — tidak dicoba ulang otomatis.', 413);
  const meta = prepareGemini(body);
  const tools = Array.isArray(body.tools) && body.tools.length > 0;
  // kuota harian / tanpa-jatah sudah diketahui → jangan menembak Google lagi
  const blocked = await peek(env, blockKey(model, tools));
  if (blocked) {
    const d = { kind: 'blocked', retryable: false, status: 429, model, usedTools: tools, message: 'Pemblokiran sementara oleh Worker karena percobaan sebelumnya ditolak kuota.' };
    return reply(request, env, { error: { code: 429, status: 'RESOURCE_EXHAUSTED', message: 'Worker: model ' + model + (tools ? ' (dengan Google Search)' : '') + ' sedang diblokir sementara setelah penolakan kuota. Jalankan 🩺 Diagnosa Gemini atau ganti model.' }, _office: { diag: d } }, 429);
  }
  const r = await googleCall(env, model, body, tools);
  if (r.res.ok) { const j = r.j; if (meta.agent === 'bhola') j._office = Object.assign(officialReport(j), { attempts: r.attempts }); else j._office = { attempts: r.attempts }; return reply(request, env, j, 200); }
  const diag = r.diag; diag.model = diag.model || model; diag.attempts = r.attempts; diag.advice = adviceFor(diag);
  const blockSec = await setQuotaBlock(env, model, tools, diag); if (blockSec) diag.blockedForSec = blockSec;
  const out = reply(request, env, Object.assign({}, r.j, { _office: { diag } }), r.res.status);
  const ra = diag.retryDelay || (blockSec && diag.kind !== 'rpd' ? blockSec : 0); if (ra) out.headers.set('Retry-After', String(Math.ceil(ra)));
  return out;
}

/* ---------- Diagnosa Gemini: tes kecil per model (tanpa & dengan Google Search) + daftar model milik key ini ---------- */
async function geminiDiagnose(request, env) {
  if (!env.GEMINI_API_KEY) return err(request, env, 'GEMINI_API_KEY belum diisi di Cloudflare.', 500);
  let b = {}; try { b = await request.json(); } catch (e) { /* kosong */ }
  const names = [...new Set([].concat(b.models || []).map((x) => String(x || '').trim()).filter((x) => /^gemini-[a-z0-9.\-]+$/i.test(x)))].slice(0, 4);
  if ((await bump(env, 'diag:' + todayISO(), 90000)) > 12) return err(request, env, 'Diagnosa dibatasi 12 kali per hari agar tidak memakai kuota.', 429);
  const report = { time: new Date().toISOString(), listing: null, tests: [], note: 'Tiap tes memakai 1 permintaan kecil (maks 8 token). Daftar model tidak memakai kuota.' };
  try {   // daftar model gratis (tidak menghabiskan kuota generate)
    const lr = await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=200', { headers: { 'x-goog-api-key': env.GEMINI_API_KEY } });
    const lj = await lr.json().catch(() => null);
    if (lr.ok && lj && Array.isArray(lj.models)) {
      const have = new Set(lj.models.filter((m) => (m.supportedGenerationMethods || []).includes('generateContent')).map((m) => String(m.name || '').replace(/^models\//, '')));
      report.listing = { ok: true, count: have.size, present: names.map((n) => ({ model: n, available: have.has(n) })), similar: [...have].filter((n) => /flash/.test(n) && !/preview|exp|live|tts|image|audio/.test(n)).slice(0, 12) };
    } else report.listing = { ok: false, status: lr.status, diag: lj ? classifyGemini(lr.status, lj, false) : null };
  } catch (e) { report.listing = { ok: false, error: String(e && e.message || e) }; }
  const ping = (tools) => ({ contents: [{ role: 'user', parts: [{ text: 'Balas satu kata: ok' }] }], generationConfig: { maxOutputTokens: 8 }, tools: tools ? [{ googleSearch: {} }] : undefined });
  const plan = []; names.forEach((n, i) => { plan.push({ model: n, tools: false }); if (i === 0 || b.searchModel === n) plan.push({ model: n, tools: true }); });
  for (const t of plan) {
    const body = ping(t.tools); if (!t.tools) delete body.tools;
    const res = await fetch(GEMINI_BASE + '/' + t.model + ':generateContent', { method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': env.GEMINI_API_KEY }, body: JSON.stringify(body) });
    const j = await res.json().catch(() => null);
    const row = { model: t.model, googleSearch: t.tools, ok: res.ok, status: res.status };
    if (!res.ok) { row.diag = classifyGemini(res.status, j || {}, t.tools); row.diag.advice = adviceFor(row.diag); }
    report.tests.push(row); await delayMs(700);       // jeda agar tes sendiri tidak memicu RPM
  }
  return reply(request, env, report, 200);
}

/* ---------- Video Veo (Gemini API). Berbayar → dibatasi VIDEO_DAILY_LIMIT (default 4 klip/hari) ---------- */
const VEO_API = 'https://generativelanguage.googleapis.com/v1beta/';
const VEO_MODEL = 'veo-3.1-generate-preview';
function findVideoUri(o, depth) {                                    // cari video.uri di struktur respons (bentuk respons Veo bisa berbeda antar versi)
  if (!o || typeof o !== 'object' || (depth || 0) > 8) return '';
  if (o.video && typeof o.video.uri === 'string') return o.video.uri;
  for (const k of Object.keys(o)) { const r = findVideoUri(o[k], (depth || 0) + 1); if (r) return r; }
  return '';
}
async function veoStart(request, env) {
  if (!env.GEMINI_API_KEY) return err(request, env, 'Server belum dikonfigurasi: GEMINI_API_KEY belum diisi di Cloudflare.', 500);
  let b; try { b = await request.json(); } catch (e) { return err(request, env, 'Body harus JSON yang valid.', 400); }
  const prompt = String((b && b.prompt) || '').trim().slice(0, 2000);
  if (prompt.length < 10) return err(request, env, 'Prompt video terlalu pendek.', 400);
  const aspect = b.aspect === '16:9' ? '16:9' : '9:16';
  if ((await bump(env, 'veo:' + todayISO(), 90000)) > Number(env.VIDEO_DAILY_LIMIT || 4)) return err(request, env, 'Batas klip video harian tercapai (VIDEO_DAILY_LIMIT). Coba lagi besok.', 429);
  const res = await fetch(VEO_API + 'models/' + VEO_MODEL + ':predictLongRunning', { method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': env.GEMINI_API_KEY }, body: JSON.stringify({ instances: [{ prompt }], parameters: { aspectRatio: aspect } }) });
  const text = await res.text(); let j = null; try { j = JSON.parse(text); } catch (e) { /* noop */ }
  if (!res.ok || !j || !j.name) return err(request, env, 'Veo menolak permintaan (' + res.status + '): ' + ((j && j.error && j.error.message) || text.slice(0, 200) || 'tanpa pesan') + '. Veo umumnya butuh akun Google AI dengan billing aktif.', res.ok ? 502 : res.status);
  return reply(request, env, { name: j.name });
}
async function veoStatus(request, env) {
  let b; try { b = await request.json(); } catch (e) { return err(request, env, 'Body harus JSON yang valid.', 400); }
  const name = String((b && b.name) || '');
  if (!/^models\/[a-z0-9.\-]+\/operations\/[A-Za-z0-9_\-]+$/i.test(name)) return err(request, env, 'Nama operasi tidak valid.', 400);
  const res = await fetch(VEO_API + name, { headers: { 'x-goog-api-key': env.GEMINI_API_KEY } });
  const text = await res.text(); let j = null; try { j = JSON.parse(text); } catch (e) { /* noop */ }
  if (!res.ok || !j) return err(request, env, 'Gagal cek status video (' + res.status + ').', res.ok ? 502 : res.status);
  if (j.error) return reply(request, env, { done: true, error: j.error.message || 'Veo gagal membuat video.' });
  if (!j.done) return reply(request, env, { done: false });
  const uri = findVideoUri(j.response);
  if (!uri) { const why = ((j.response && j.response.generateVideoResponse && j.response.generateVideoResponse.raiMediaFilteredReasons) || []).join('; '); return reply(request, env, { done: true, error: 'Veo tidak mengembalikan video' + (why ? ' (disaring: ' + why + ')' : '') + '.' }); }
  return reply(request, env, { done: true, uri });
}
async function veoFile(request, env) {
  let b; try { b = await request.json(); } catch (e) { return err(request, env, 'Body harus JSON yang valid.', 400); }
  const uri = String((b && b.uri) || '');
  if (!/^https:\/\/generativelanguage\.googleapis\.com\//.test(uri)) return err(request, env, 'URI video tidak valid.', 400);
  const res = await fetch(uri, { headers: { 'x-goog-api-key': env.GEMINI_API_KEY }, redirect: 'follow' });
  if (!res.ok) return err(request, env, 'Gagal mengunduh video (' + res.status + '). Berkas Veo hanya tersimpan sementara di Google.', res.status);
  return new Response(res.body, { status: 200, headers: Object.assign({ 'content-type': 'video/mp4', 'cache-control': 'no-store' }, cors(request, env)) });
}

/* ---------- D1: klien & reminder ---------- */
/* 5 field nasabah: nama, no_polis, jatuh_tempo (YYYY-MM-DD), produk, premi.
   Kolom D1 lama `polis` dipakai ulang sebagai no_polis; kolom `produk` & `premi` ditambahkan otomatis (ALTER TABLE) pada instalasi lama. */
let clientsReady = false;
async function ensureClientsSchema(env) {
  if (clientsReady) return;
  for (const col of ['produk', 'premi']) {
    try { await env.DB.prepare("ALTER TABLE clients ADD COLUMN " + col + " TEXT NOT NULL DEFAULT ''").run(); } catch (e) { /* kolom sudah ada */ }
  }
  clientsReady = true;
}
async function loadClients(env) {
  if (!env.DB) throw new Error('D1 (binding DB) belum dipasang.');
  await ensureClientsSchema(env);
  const r = await env.DB.prepare('SELECT nama, polis AS no_polis, jatuh_tempo, produk, premi FROM clients ORDER BY jatuh_tempo').all();
  return r.results || [];
}
async function activeReminders(env, today) {
  const days = Number(env.REMIND_DAYS || 2), t = dayNum(today);
  const clients = await loadClients(env);
  const acks = {}; ((await env.DB.prepare('SELECT rkey FROM acks').all()).results || []).forEach((a) => { acks[a.rkey] = 1; });
  const items = [];
  clients.forEach((c) => {
    const due = dayNum(c.jatuh_tempo); if (due == null) return;
    const key = rkey(c.nama, c.no_polis, c.jatuh_tempo);
    if (acks[key]) return;
    if (t >= due - days && t <= due + 30) items.push({ key, nama: c.nama, no_polis: c.no_polis, jatuh_tempo: c.jatuh_tempo, produk: c.produk, premi: c.premi, days: due - t, remind_on: isoFromDay(due - days) });
  });
  items.sort((a, b) => a.days - b.days);
  return items;
}
async function putClients(env, list) {
  await ensureClientsSchema(env);
  const rows = (Array.isArray(list) ? list : []).slice(0, 2000).map((c) => [String(c.nama || '').slice(0, 120), String(c.no_polis != null ? c.no_polis : (c.polis || '')).slice(0, 60), /^\d{4}-\d{2}-\d{2}$/.test(c.jatuh_tempo || '') ? c.jatuh_tempo : '', String(c.produk || '').slice(0, 120), String(c.premi || '').slice(0, 80)]).filter((r) => r[0] || r[1]);
  await env.DB.prepare('DELETE FROM clients').run();
  for (let i = 0; i < rows.length; i += 50) {
    await env.DB.batch(rows.slice(i, i + 50).map((r) => env.DB.prepare('INSERT INTO clients(nama,polis,jatuh_tempo,produk,premi) VALUES(?1,?2,?3,?4,?5)').bind(...r)));
  }
  return rows.length;
}

/* ---------- Web Push (VAPID, tanpa payload) ---------- */
let vapidKeyCache = null;
async function vapidJwt(env, audience) {
  if (!vapidKeyCache) {
    const pub = b64uToBytes(env.VAPID_PUBLIC_KEY);
    vapidKeyCache = await crypto.subtle.importKey('jwk', { kty: 'EC', crv: 'P-256', x: b64u(pub.slice(1, 33)), y: b64u(pub.slice(33, 65)), d: env.VAPID_PRIVATE_KEY, ext: true }, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  }
  const head = b64uStr(JSON.stringify({ typ: 'JWT', alg: 'ES256' }));
  const claims = b64uStr(JSON.stringify({ aud: audience, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: env.VAPID_SUBJECT || 'mailto:admin@example.com' }));
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, vapidKeyCache, new TextEncoder().encode(head + '.' + claims));
  return head + '.' + claims + '.' + b64u(sig);
}
async function sendPushAll(env) {
  if (!env.DB || !env.VAPID_PUBLIC_KEY || !env.VAPID_PRIVATE_KEY) return { sent: 0, failed: 0, skipped: 'VAPID/D1 belum dikonfigurasi' };
  const subs = (await env.DB.prepare('SELECT endpoint FROM push_subs').all()).results || [];
  let sent = 0, failed = 0;
  for (const s of subs) {
    try {
      const jwt = await vapidJwt(env, new URL(s.endpoint).origin);
      const r = await fetch(s.endpoint, { method: 'POST', headers: { Authorization: 'vapid t=' + jwt + ', k=' + env.VAPID_PUBLIC_KEY, TTL: '86400', Urgency: 'high', 'Content-Length': '0' } });
      if (r.status === 404 || r.status === 410) { await env.DB.prepare('DELETE FROM push_subs WHERE endpoint=?1').bind(s.endpoint).run(); failed++; }
      else if (r.ok) sent++; else failed++;
    } catch (e) { failed++; }
  }
  return { sent, failed };
}

async function runDaily(env) {
  if (!env.DB) return { skipped: 'D1 belum dipasang' };
  const items = await activeReminders(env, todayISO());
  const push = items.length ? await sendPushAll(env) : { sent: 0, failed: 0 };
  return { today: todayISO(), active: items.length, push };
}

/* ---------- Google Sheets via service account (read-only) ---------- */
let gTok = null;
async function googleToken(env) {
  if (gTok && gTok.exp > Date.now() + 60000) return gTok.value;
  if (!env.GOOGLE_SERVICE_ACCOUNT) throw new Error('GOOGLE_SERVICE_ACCOUNT belum diisi di Cloudflare.');
  const sa = JSON.parse(env.GOOGLE_SERVICE_ACCOUNT);
  const pem = String(sa.private_key || '').replace(/-----[A-Z ]+-----/g, '').replace(/\s+/g, '');
  const key = await crypto.subtle.importKey('pkcs8', Uint8Array.from(atob(pem), (c) => c.charCodeAt(0)), { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  const now = Math.floor(Date.now() / 1000);
  const head = b64uStr(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claims = b64uStr(JSON.stringify({ iss: sa.client_email, scope: 'https://www.googleapis.com/auth/spreadsheets.readonly', aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600 }));
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(head + '.' + claims));
  const r = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: 'grant_type=' + encodeURIComponent('urn:ietf:params:oauth:grant-type:jwt-bearer') + '&assertion=' + head + '.' + claims + '.' + b64u(sig) });
  const j = await r.json();
  if (!j.access_token) throw new Error('Gagal mendapat token Google: ' + (j.error_description || j.error || r.status));
  gTok = { value: j.access_token, exp: Date.now() + (j.expires_in || 3600) * 1000 };
  return gTok.value;
}
async function readSheet(env, id, range) {
  const t = await googleToken(env);
  const r = await fetch('https://sheets.googleapis.com/v4/spreadsheets/' + encodeURIComponent(id) + '/values/' + encodeURIComponent(range || 'A1:E2000') + '?valueRenderOption=FORMATTED_VALUE&dateTimeRenderOption=FORMATTED_STRING', { headers: { Authorization: 'Bearer ' + t } });
  const j = await r.json();
  if (!r.ok) throw new Error((j.error && j.error.message) || 'Sheets error ' + r.status);
  return j.values || [];
}

/* ---------- Gambar komik: Cloudflare Workers AI (FLUX.1 schnell, ada Free Tier) ---------- */
const IMG_MODEL = '@cf/black-forest-labs/flux-1-schnell';
function sniffMime(b64) {                                   // jangan menebak PNG: FLUX schnell biasanya mengembalikan JPEG
  if (b64.startsWith('iVBOR')) return 'image/png';
  if (b64.startsWith('/9j/')) return 'image/jpeg';
  if (b64.startsWith('UklGR')) return 'image/webp';
  return 'image/jpeg';
}
function bytesToB64(u8) { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); }
async function imageGenerate(request, env) {
  if (!env.AI) return err(request, env, 'Workers AI belum aktif: tambahkan [ai] binding = "AI" di wrangler.toml lalu jalankan wrangler deploy ulang.', 500);
  let body; try { body = await request.json(); } catch (e) { return err(request, env, 'Body harus JSON.', 400); }
  const prompt = String((body && body.prompt) || '').trim().slice(0, 2048);
  if (!prompt) return err(request, env, 'prompt kosong.', 400);
  const steps = Math.min(8, Math.max(1, Math.round(Number(body.steps) || 4)));
  const lim = Number(env.IMAGE_DAILY_LIMIT || 100);
  if ((await bump(env, 'img:' + todayISO(), 90000)) > lim) return reply(request, env, { error: 'Batas gambar harian di Worker tercapai (IMAGE_DAILY_LIMIT ' + lim + '). Coba lagi besok.', code: 'worker_limit' }, 429);
  try {
    const out = await env.AI.run(IMG_MODEL, { prompt, steps });
    let b64 = out && typeof out === 'object' && typeof out.image === 'string' ? out.image : '';
    if (!b64 && out instanceof ReadableStream) b64 = bytesToB64(new Uint8Array(await new Response(out).arrayBuffer()));
    if (!b64 && out instanceof Uint8Array) b64 = bytesToB64(out);
    if (!b64) return err(request, env, 'Workers AI tidak mengembalikan gambar.', 502);
    return reply(request, env, { image: 'data:' + sniffMime(b64) + ';base64,' + b64, model: IMG_MODEL });
  } catch (e) {
    const m = String((e && e.message) || e);
    if (/limit|quota|neurons|capacity|3036|4006/i.test(m)) return reply(request, env, { error: 'Kuota gratis Workers AI hari ini habis (' + m.slice(0, 120) + '). Reset 00:00 UTC (07:00 WIB).', code: 'quota' }, 429);
    if (/NSFW|flagged|safety/i.test(m)) return err(request, env, 'Prompt ditolak filter keamanan model. Ubah deskripsi panel.', 422);
    return err(request, env, 'Workers AI gagal: ' + m.slice(0, 200), 502);
  }
}

/* ---------- YokoOno (Social Media Specialist): draft → approve → publish Threads lewat webhook n8n ----------
   action "preview": n8n meracik naskah, balas JSON { draft, resumeUrl? }.
   action "publish": kirim naskah final (boleh sudah diedit) ke resumeUrl n8n (node Wait) atau, bila tak ada, ke webhook utama.
   Tanpa action: perilaku lama (langsung kirim perintah publish). */
const YK_FIELDS = (b) => ({ agent: 'yokoono', role: 'Social Media Specialist', platform: 'threads', topic: String(b.topic == null ? '' : b.topic).replace(/\s+/g, ' ').trim().slice(0, 500) });
function pickDraft(j) {                                      // n8n bisa membalas objek/array dengan nama kunci berbeda
  if (Array.isArray(j)) j = j[0];
  if (!j || typeof j !== 'object') return typeof j === 'string' ? j : '';
  const v = j.draft || j.text || j.output || j.content || (j.data && (j.data.draft || j.data.text)) || (j.body && j.body.draft) || '';
  return typeof v === 'string' ? v : '';
}
function pickResume(j) {
  if (Array.isArray(j)) j = j[0];
  if (!j || typeof j !== 'object') return '';
  const v = j.resumeUrl || j.resume_url || j.resumeURL || (j.data && j.data.resumeUrl) || '';
  return typeof v === 'string' ? v : '';
}
async function yokoonoPublish(request, env) {
  const url = String(env.N8N_YOKOONO_WEBHOOK_URL || '').trim();
  if (!url) return err(request, env, 'N8N_YOKOONO_WEBHOOK_URL belum diisi di Worker. Jalankan: npx wrangler secret put N8N_YOKOONO_WEBHOOK_URL', 500);
  let target; try { target = new URL(url); } catch (e) { target = null; }
  if (!target || target.protocol !== 'https:') return err(request, env, 'N8N_YOKOONO_WEBHOOK_URL harus berupa alamat https yang valid.', 500);
  let b; try { b = await request.json(); } catch (e) { return err(request, env, 'Body harus JSON.', 400); }
  b = b && typeof b === 'object' ? b : {};
  if (String(b.agent || 'yokoono').toLowerCase() !== 'yokoono') return err(request, env, 'agent harus "yokoono".', 400);
  if (String(b.platform || 'threads').toLowerCase() !== 'threads') return err(request, env, 'Saat ini hanya platform "threads" yang didukung.', 400);
  const action = String(b.action || '').toLowerCase();
  if (action && action !== 'preview' && action !== 'publish') return err(request, env, 'action harus "preview" atau "publish".', 400);
  const base = YK_FIELDS(b);
  const rid = (request.headers.get('X-Request-Id') || '').slice(0, 64);
  if (rid && (await bump(env, 'yk:' + rid, 120)) > 1) return err(request, env, 'Permintaan ganda dengan ID yang sama diabaikan.', 409);

  let dest = url, payload, timeoutMs = 25000;
  if (action === 'preview') {
    const lim = Number(env.YOKOONO_PREVIEW_LIMIT || 40);
    if ((await bump(env, 'ykpv:' + todayISO(), 90000)) > lim) return reply(request, env, { ok: false, error: 'Batas Generate Draft harian tercapai (YOKOONO_PREVIEW_LIMIT ' + lim + ').' }, 429);
    payload = Object.assign({ action: 'preview' }, base); timeoutMs = 80000;
  } else {
    let draft = '';
    if (action === 'publish') {
      draft = String(b.draft == null ? '' : b.draft).replace(/\r\n/g, '\n').trim();
      if (!draft) return err(request, env, 'Naskah (draft) kosong. Generate Draft dulu atau isi naskahnya.', 400);
      if (draft.length > 500) return err(request, env, 'Naskah ' + draft.length + ' karakter; batas Threads 500.', 400);
      const ru = String(b.resumeUrl || '').trim();
      if (ru) {                                                // hanya boleh ke host n8n yang sama (cegah SSRF dari klien)
        let u; try { u = new URL(ru); } catch (e) { u = null; }
        if (!u || u.protocol !== 'https:' || u.hostname !== target.hostname) return err(request, env, 'resumeUrl harus https dan satu host dengan webhook n8n (' + target.hostname + ').', 400);
        dest = ru;
      }
    }
    const lim = Number(env.YOKOONO_DAILY_LIMIT || 10);
    if ((await bump(env, 'ykday:' + todayISO(), 90000)) > lim) return reply(request, env, { ok: false, error: 'Batas Auto-Post harian tercapai (YOKOONO_DAILY_LIMIT ' + lim + '). Coba lagi besok.' }, 429);
    payload = action === 'publish' ? Object.assign({ action: 'publish', draft }, base) : base;
  }
  const headers = { 'Content-Type': 'application/json' };
  if (env.N8N_WEBHOOK_SECRET) headers['x-kooala-key'] = env.N8N_WEBHOOK_SECRET;
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), timeoutMs);
  let res, text = '';
  try { res = await fetch(dest, { method: 'POST', headers, body: JSON.stringify(payload), signal: ctl.signal }); text = await res.text(); }
  catch (e) { clearTimeout(timer); return reply(request, env, { ok: false, error: e && e.name === 'AbortError' ? 'n8n tidak merespons dalam ' + Math.round(timeoutMs / 1000) + ' detik (timeout).' : 'Tidak bisa menghubungi n8n.' }, 504); }
  clearTimeout(timer);
  let detail = text.slice(0, 1500), parsed = null; try { parsed = JSON.parse(text); detail = parsed; } catch (e) { /* teks biasa */ }
  if (!res.ok) return reply(request, env, { ok: false, error: 'n8n membalas ' + res.status + (res.status === 404 ? ' (webhook/resumeUrl tidak ditemukan: workflow belum di-Activate, atau resumeUrl sudah dipakai/kedaluwarsa)' : res.status === 401 || res.status === 403 ? ' (x-kooala-key tidak cocok dengan N8N_WEBHOOK_SECRET?)' : '') + '.', n8n: detail }, 502);
  if (action === 'preview') {
    const draft = pickDraft(parsed != null ? parsed : text).trim();
    if (!draft) return reply(request, env, { ok: false, error: 'n8n tidak mengembalikan "draft". Node Respond to Webhook harus membalas JSON { "draft": "...", "resumeUrl": "..." }.', n8n: detail }, 502);
    return reply(request, env, { ok: true, action: 'preview', draft, resumeUrl: pickResume(parsed) || '', topic: base.topic });
  }
  return reply(request, env, { ok: true, action: action || 'publish', agent: 'yokoono', platform: 'threads', topic: base.topic, message: action === 'publish' ? 'Naskah disetujui dan dikirim ke n8n untuk diposting ke Threads (status ' + res.status + ').' : 'Perintah Auto-Post terkirim ke n8n (status ' + res.status + ').', n8n: detail });
}

/* ---------- router ---------- */
async function route(request, env) {
  const url = new URL(request.url), path = url.pathname.replace(/\/+$/, '') || '/', method = request.method;
  if (method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(request, env) });
  if (path === '/' && method === 'GET') return reply(request, env, { ok: true, service: 'kooala-office-worker' });

  // --- PIN + pembatasan ---
  if (!env.OFFICE_PIN) return err(request, env, 'Server belum dikonfigurasi: OFFICE_PIN belum diisi di Cloudflare.', 500);
  const ip = request.headers.get('CF-Connecting-IP') || 'x';
  if ((await peek(env, 'bad:' + ip)) >= 8) return err(request, env, 'Terlalu banyak PIN salah. Coba lagi 15 menit lagi.', 429);
  if (!(await pinMatches(request.headers.get('X-Office-Pin') || '', env.OFFICE_PIN))) { await bump(env, 'bad:' + ip, 900); return err(request, env, 'PIN kantor salah atau belum diisi.', 401); }
  if ((await bump(env, 'min:' + ip + ':' + Math.floor(Date.now() / 60000), 120)) > Number(env.RATE_PER_MIN || 30)) return reply(request, env, { error: 'Terlalu banyak permintaan ke Worker (batas ' + Number(env.RATE_PER_MIN || 30) + '/menit per IP — BUKAN dari Google). Tunggu sebentar.', _office: { diag: { kind: 'worker_limit', retryable: false, status: 429, retryDelay: 20 } } }, 429);
  if (Number(request.headers.get('Content-Length') || 0) > MAX_BODY) return err(request, env, 'Payload terlalu besar.', 413);

  if (path === '/api/ping') return reply(request, env, { ok: true, pin: 'valid', d1: !!env.DB, push: !!(env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY), sheets: !!env.GOOGLE_SERVICE_ACCOUNT, vapidPublicKey: env.VAPID_PUBLIC_KEY || '', today: todayISO() });

  const g = /^\/gemini\/([^/:]+):generateContent$/.exec(path);
  if (g && method === 'POST') {
    if ((await bump(env, 'day:' + todayISO(), 90000)) > Number(env.DAILY_LIMIT || 800)) return reply(request, env, { error: 'Batas panggilan AI harian di Worker tercapai (DAILY_LIMIT ' + Number(env.DAILY_LIMIT || 800) + ' — BUKAN dari Google). Naikkan DAILY_LIMIT atau coba lagi besok.', _office: { diag: { kind: 'worker_limit', retryable: false, status: 429, daily: true } } }, 429);
    return handleGemini(request, env, decodeURIComponent(g[1]));
  }

  if (method === 'POST' && path === '/api/gemini-diagnose') return geminiDiagnose(request, env);
  if (method === 'POST' && path === '/api/image') return imageGenerate(request, env);
  if (method === 'POST' && path === '/api/agents/yokoono/publish') return yokoonoPublish(request, env);
  if (method === 'POST' && path === '/api/video/start') return veoStart(request, env);
  if (method === 'POST' && path === '/api/video/status') return veoStatus(request, env);
  if (method === 'POST' && path === '/api/video/file') return veoFile(request, env);

  try {
    if (path === '/api/clients') {
      if (method === 'GET') return reply(request, env, { clients: await loadClients(env) });
      if (method === 'PUT') { const b = await request.json(); return reply(request, env, { ok: true, saved: await putClients(env, b.clients) }); }
    }
    if (path === '/api/reminders' && method === 'GET') { const today = todayISO(); return reply(request, env, { today, items: await activeReminders(env, today) }); }
    if (path === '/api/reminders/ack' && method === 'POST') {
      const b = await request.json(); let keys = Array.isArray(b.keys) ? b.keys : [];
      if (b.all) keys = (await activeReminders(env, todayISO())).map((x) => x.key);
      const now = Date.now();
      for (const k of keys.slice(0, 500)) await env.DB.prepare('INSERT OR IGNORE INTO acks(rkey, acked_at) VALUES(?1,?2)').bind(String(k).slice(0, 400), now).run();
      return reply(request, env, { ok: true, acked: keys.length });
    }
    if (path === '/api/cron/run' && method === 'POST') return reply(request, env, await runDaily(env));       // uji reminder manual
    if (path === '/api/push/subscribe') {
      if (method === 'POST') { const b = await request.json(); const ep = b && b.subscription && b.subscription.endpoint; if (!/^https:\/\//.test(ep || '')) return err(request, env, 'Subscription tidak valid.', 400); await env.DB.prepare('INSERT OR REPLACE INTO push_subs(endpoint, created) VALUES(?1,?2)').bind(ep, Date.now()).run(); return reply(request, env, { ok: true }); }
      if (method === 'DELETE') { const b = await request.json().catch(() => ({})); if (b.endpoint) await env.DB.prepare('DELETE FROM push_subs WHERE endpoint=?1').bind(b.endpoint).run(); return reply(request, env, { ok: true }); }
    }
    if (path === '/api/push/test' && method === 'POST') return reply(request, env, await sendPushAll(env));
    if (path === '/api/sheets/read' && method === 'POST') {
      const b = await request.json(); const id = String(b.spreadsheetId || '').trim();
      if (!/^[A-Za-z0-9_-]{20,}$/.test(id)) return err(request, env, 'spreadsheetId tidak valid (ambil dari URL Google Sheets).', 400);
      return reply(request, env, { values: await readSheet(env, id, String(b.range || 'A1:E2000').slice(0, 100)) });
    }
  } catch (e) { return err(request, env, (e && e.message) || 'Kesalahan server.', 500); }
  return err(request, env, 'Endpoint tidak ditemukan.', 404);
}

export default {
  async fetch(request, env) {
    try { return await route(request, env); }
    catch (e) { return err(request, env, 'Kesalahan server: ' + ((e && e.message) || 'tidak diketahui'), 500); }
  },
  async scheduled(event, env, ctx) { ctx.waitUntil(runDaily(env)); }
};
