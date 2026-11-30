/* data.js — "📂 Data Tim": pustaka produk Bhola (teks) + data nasabah Adit (tabel), disimpan di localStorage perangkat ini.
   Pembaca file: TXT/MD/CSV (bawaan), XLS/XLSX (SheetJS dimuat saat dibutuhkan), PDF (pdf.js dimuat saat dibutuhkan). Semua dibaca DI BROWSER. */
(function () {
  'use strict';
  const KO = (window.KO = window.KO || {});
  const K = 'kooala.office.data.v2';
  const LIM = { bholaStore: 400000, bholaPrompt: 30000, rows: 5000, promptRows: 80 };
  const TZ = 'Asia/Jakarta';
  /* 5 field utama nasabah: nama · no_polis · jatuh_tempo (YYYY-MM-DD, Asia/Jakarta) · produk · premi (nominal + mata uang/frekuensi bila perlu) */
  const FIELDS = ['nama', 'no_polis', 'jatuh_tempo', 'produk', 'premi'];
  const LABELS = { nama: 'Nama', no_polis: 'No. Polis', jatuh_tempo: 'Jatuh Tempo', produk: 'Produk', premi: 'Premi' };

  /* pecah teks pustaka jadi potongan ≤ ~900 karakter, beri skor kecocokan kata dengan pertanyaan, ambil yang terbaik sampai batas budget (urutan asli dipertahankan) */
  const STOP = /^(yang|dan|atau|dengan|untuk|dari|pada|dalam|ini|itu|apa|apakah|bagaimana|gimana|berapa|kapan|saya|aku|kamu|bos|kak|tolong|bisa|ada|tidak|nggak|adalah|akan|jadi|buat|sama|juga|kalau|karena|lebih|bhola)$/;
  function pickChunks(text, query, budget) {
    const chunks = [];
    String(text).split(/\n{2,}/).forEach((p) => {
      p = p.trim(); if (!p) return;
      while (p.length > 900) { let cut = p.lastIndexOf('\n', 900); if (cut < 300) cut = p.lastIndexOf('. ', 900); if (cut < 300) cut = 900; chunks.push(p.slice(0, cut + 1).trim()); p = p.slice(cut + 1).trim(); }
      if (p) chunks.push(p);
    });
    const words = Array.from(new Set(String(query).toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length >= 4 && !STOP.test(w))));
    if (!words.length) return { text: '', n: 0, total: chunks.length };
    const scored = chunks.map((c, i) => { const lc = c.toLowerCase(); return { i, c, s: words.reduce((n, w) => n + (lc.indexOf(w) >= 0 ? 1 : 0), 0) }; }).filter((x) => x.s > 0).sort((a, b) => b.s - a.s || a.i - b.i);
    const keep = []; let used = 0;
    for (const x of scored) { if (used + x.c.length > budget) { if (keep.length) continue; keep.push({ i: x.i, c: x.c.slice(0, budget) }); used = budget; break; } keep.push(x); used += x.c.length + 2; }
    keep.sort((a, b) => a.i - b.i);
    return { text: keep.map((x) => x.c).join('\n\n'), n: keep.length, total: chunks.length };
  }
  /* ---------- pustaka berbentuk TABEL (CSV tarif/premi): cari BARIS yang cocok per kolom, bukan per kemiripan kata ----------
     Kasus: "premi pria 27 tahun Bronze B PWM" → baris dengan plan=Bronze B, usia=27, gender=Pria. Pencarian kata-per-potongan membuat
     potongan awal tabel (Bronze A usia 1–21) selalu menang karena semua potongan tampak mirip. */
  function parseTable(text) {
    const lines = String(text).split('\n'); let best = null, run = null;
    const commas = (l) => (l.match(/,/g) || []).length;
    lines.forEach((l, i) => {
      const n = commas(l);
      if (n >= 3 && l.trim()) { if (run && run.n === n) run.end = i; else { if (run && (!best || run.end - run.start > best.end - best.start)) best = run; run = { n, start: i, end: i }; } }
      else if (l.trim()) { if (run && (!best || run.end - run.start > best.end - best.start)) best = run; run = null; }
    });
    if (run && (!best || run.end - run.start > best.end - best.start)) best = run;
    if (!best || best.end - best.start < 30) return null;
    const split = (l) => l.split(',').map((c) => c.trim().replace(/^"|"$/g, ''));
    const cols = split(lines[best.start]);
    if (cols.some((c) => /^[\d.]+$/.test(c))) return null;                                         // baris pertama harus header (bukan angka)
    const rows = lines.slice(best.start + 1, best.end + 1).map(split);
    const rest = lines.slice(0, best.start).concat(lines.slice(best.end + 1)).join('\n');
    return { cols, rows, rest, headLine: lines[best.start] };
  }
  const initials = (v) => (String(v).match(/[A-Z]{2,}(?=[A-Z][a-z])|[A-Z][a-z]+|[A-Z]+|\d+/g) || []).map((w) => w[0]).join('').toLowerCase();   // "PRUWell Medical" → "pwm"
  function pickRows(tb, query, maxRows) {
    const q = ' ' + String(query).toLowerCase().replace(/[^a-z0-9]+/g, ' ') + ' ';
    const has = (w) => q.indexOf(' ' + w + ' ') >= 0;
    const ownYes = /own ?-?risk|ownrisk/.test(String(query).toLowerCase()), ownNo = /(tanpa|tidak|non|no|without) +own ?-?risk/.test(String(query).toLowerCase());
    const GEN = { pria: ['pria', 'laki', 'lelaki', 'cowok', 'male'], wanita: ['wanita', 'perempuan', 'cewek', 'female'] };
    const nums = (String(query).match(/(?<!\d)\d{1,3}(?!\d)/g) || []);                                // juga "27thn", "27tahun"
    const scored = tb.rows.map((r, i) => {
      let sc = 0;
      r.forEach((v0, ci) => {
        const v = String(v0).toLowerCase().trim(); if (!v) return;
        const col = String(tb.cols[ci] || '').toLowerCase();
        if (v === 'true' || v === 'false') { if (/own/.test(col) && (ownYes || ownNo)) sc += (v === 'true') === (ownYes && !ownNo) ? 1 : -2; return; }
        if (/^\d{1,3}$/.test(v)) { if (/usia|umur|age/.test(col) && nums.indexOf(v) >= 0) sc += 2; return; }          // usia cocok = bobot tinggi
        if (/^[\d.,\-]+$/.test(v)) return;                                                                          // nominal/periode tidak dicocokkan
        if (GEN[v]) { if (GEN[v].some(has)) sc += 1; return; }
        if (v.length >= 3 && q.indexOf(' ' + v.replace(/[^a-z0-9]+/g, ' ').trim() + ' ') >= 0) { sc += 1; return; }
        const ab = initials(v0); if (ab.length >= 2 && ab.length <= 5 && has(ab)) sc += 1;                         // singkatan, mis. "pwm"
      });
      return { i, r, sc };
    }).filter((x) => x.sc >= 3).sort((a, b) => b.sc - a.sc || a.i - b.i);
    if (!scored.length) return null;
    const top = scored[0].sc, hit = scored.filter((x) => x.sc === top);
    return { rows: hit.slice(0, maxRows).sort((a, b) => a.i - b.i).map((x) => x.r), matched: hit.length, total: tb.rows.length };
  }
  const read = () => { try { const o = JSON.parse(localStorage.getItem(K) || '{}'); return o && typeof o === 'object' ? o : {}; } catch (e) { return {}; } };
  let data = read();
  const persist = () => { try { localStorage.setItem(K, JSON.stringify(data)); return true; } catch (e) { return false; } };

  /* ---------- tanggal (Asia/Jakarta) ---------- */
  function todayISO(d) {
    const p = {}; new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(d || new Date()).forEach((x) => { p[x.type] = x.value; });
    return p.year + '-' + p.month + '-' + p.day;
  }
  const dayNum = (iso) => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || ''); return m ? Math.round(Date.UTC(+m[1], +m[2] - 1, +m[3]) / 86400000) : null; };
  const isoFromDay = (n) => new Date(n * 86400000).toISOString().slice(0, 10);
  const MON = { jan: 1, feb: 2, mar: 3, apr: 4, mei: 5, may: 5, jun: 6, jul: 7, agu: 8, agt: 8, aug: 8, sep: 9, okt: 10, oct: 10, nov: 11, des: 12, dec: 12 };
  const BULAN = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
  const longDate = (iso) => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || ''); return m ? (+m[3]) + ' ' + BULAN[+m[2] - 1] + ' ' + m[1] : iso || ''; };
  /* terima 2026-12-15, 15/12/2026, 15-12-2026, 15 Des 2026, 15 December 2026, serial Excel (mis. 46371) → 'YYYY-MM-DD' atau null */
  function parseDate(v) {
    if (v instanceof Date && !isNaN(v)) { const t = new Date(v.getTime() + 12 * 3600e3); return t.getUTCFullYear() + '-' + String(t.getUTCMonth() + 1).padStart(2, '0') + '-' + String(t.getUTCDate()).padStart(2, '0'); }
    let s = String(v == null ? '' : v).trim(); if (!s) return null;
    if (/^\d{5}(\.\d+)?$/.test(s) && +s > 30000 && +s < 80000) return isoFromDay(Math.floor(+s) - 25569);    // serial Excel
    let y, m, d, a;
    if ((a = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/.exec(s))) { y = +a[1]; m = +a[2]; d = +a[3]; }
    else if ((a = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})/.exec(s))) { d = +a[1]; m = +a[2]; y = +a[3]; if (y < 100) y += 2000; }
    else if ((a = /^(\d{1,2})\s+([A-Za-z]{3,})\.?,?\s+(\d{4})/.exec(s))) { d = +a[1]; m = MON[a[2].slice(0, 3).toLowerCase()]; y = +a[3]; }
    else return null;
    if (!m || m > 12 || d < 1 || d > 31) return null;
    const dt = new Date(Date.UTC(y, m - 1, d)); if (dt.getUTCMonth() !== m - 1) return null;
    return y + '-' + String(m).padStart(2, '0') + '-' + String(d).padStart(2, '0');
  }
  /* kunci unik reminder — HARUS sama dengan rkey() di worker.js */
  const rkey = (nama, no_polis, due) => [nama, no_polis, due].map((s) => String(s || '').trim().toLowerCase().replace(/\s+/g, ' ')).join('|');

  /* ---------- CSV ---------- */
  function parseCsv(text) {
    text = String(text || '').replace(/^﻿/, '');
    const first = text.split(/\r?\n/, 1)[0] || '';
    const cnt = (c) => first.split(c).length - 1;
    const delim = [',', ';', '\t'].sort((a, b) => cnt(b) - cnt(a))[0];
    const rows = []; let row = [], cur = '', q = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (q) { if (c === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; }
      else if (c === '"') q = true;
      else if (c === delim) { row.push(cur); cur = ''; }
      else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cur); cur = ''; if (row.some((x) => x.trim() !== '')) rows.push(row); row = []; }
      else cur += c;
    }
    row.push(cur); if (row.some((x) => x.trim() !== '')) rows.push(row);
    return rows;
  }
  const csvCell = (v) => { v = String(v == null ? '' : v); return /[",\n\r;]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
  const toCsv = (rows) => [FIELDS.join(',')].concat(rows.map((r) => FIELDS.map((f) => csvCell(r[f])).join(','))).join('\n');

  const HEAD = {
    nama: ['nama', 'name', 'nasabah', 'klien', 'client', 'nama_nasabah'],
    no_polis: ['no_polis', 'nopolis', 'nomor_polis', 'no_polis_', 'polis', 'policy', 'policy_no', 'policy_number'],   // 'polis' = nama kolom versi lama
    jatuh_tempo: ['jatuh_tempo', 'jatuhtempo', 'tempo', 'due', 'due_date', 'tanggal', 'tgl_jatuh_tempo', 'tanggal_jatuh_tempo'],
    produk: ['produk', 'product', 'nama_produk', 'plan', 'jenis_produk'],
    premi: ['premi', 'premium', 'kontribusi', 'nominal', 'nominal_premi', 'besar_premi']
  };
  const norm = (s) => String(s == null ? '' : s).trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');   // "No. Polis" → no_polis
  /* premi: angka polos → "Rp 450.000"; teks seperti "Rp 450.000 / bulan" atau "USD 1,200 / tahun" dibiarkan apa adanya */
  function cleanPremi(v) {
    if (typeof v === 'number' && isFinite(v)) return 'Rp ' + Math.round(v).toLocaleString('id-ID');
    const t = String(v == null ? '' : v).trim();
    return /^\d{4,}$/.test(t) ? 'Rp ' + Number(t).toLocaleString('id-ID') : t;
  }
  /* baris versi lama (polis/jenis_reminder/catatan) → 5 field baru; jenis_reminder & catatan tidak dipakai lagi */
  const migrate = (r) => ({ nama: String(r.nama == null ? '' : r.nama).trim(), no_polis: String(r.no_polis != null ? r.no_polis : (r.polis == null ? '' : r.polis)).trim(), jatuh_tempo: String(r.jatuh_tempo == null ? '' : r.jatuh_tempo).trim(), produk: String(r.produk == null ? '' : r.produk).trim(), premi: cleanPremi(r.premi) });
  /* matriks (array of array, baris pertama biasanya header) → { rows:[{nama,no_polis,jatuh_tempo(ISO atau teks asli),produk,premi}], bad, noHeader } */
  function rowsFromMatrix(mx) {
    mx = (mx || []).filter((r) => r && r.some((x) => String(x == null ? '' : x).trim() !== ''));
    if (!mx.length) return { rows: [], bad: 0, noHeader: false };
    const hd = mx[0].map(norm), idx = {}; let found = 0;
    FIELDS.forEach((k) => { const i = hd.findIndex((h) => HEAD[k].includes(h)); idx[k] = i; if (i >= 0) found++; });
    const noHeader = found < 3;
    if (noHeader) FIELDS.forEach((k, i) => { idx[k] = i; });
    let bad = 0;
    const rows = mx.slice(noHeader ? 0 : 1).map((r) => {
      const g = (k) => (idx[k] >= 0 && r[idx[k]] != null ? r[idx[k]] : '');
      const raw = g('jatuh_tempo'), iso = parseDate(raw);
      if (String(raw).trim() && !iso) bad++;
      return { nama: String(g('nama')).trim(), no_polis: String(g('no_polis')).trim(), jatuh_tempo: iso || String(raw).trim(), produk: String(g('produk')).trim(), premi: cleanPremi(g('premi')) };
    }).filter((r) => r.nama || r.no_polis).slice(0, LIM.rows);
    return { rows, bad, noHeader };
  }
  const rowsFromCsv = (text) => rowsFromMatrix(parseCsv(text));

  const daysLeft = (r) => { const n = dayNum(r && r.jatuh_tempo); return n == null ? null : n - dayNum(todayISO()); };
  const validRow = (r) => dayNum(r.jatuh_tempo) != null;

  /* ---------- pembaca file ---------- */
  function loadScript(src) {
    return new Promise((res, rej) => {
      if ([].some.call(document.scripts, (s) => s.src === src)) return res();
      const s = document.createElement('script'); s.src = src; s.onload = () => res(); s.onerror = () => rej(new Error('Gagal memuat pustaka dari CDN (butuh internet): ' + src.split('/').pop())); document.head.appendChild(s);
    });
  }
  const XLSX_URL = 'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js';
  const PDFJS_URL = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js';
  const PDFJS_WORKER = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
  const ext = (f) => ((f && f.name) || '').toLowerCase().split('.').pop();
  const readText = (f) => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result || '')); r.onerror = () => rej(new Error('Gagal membaca file.')); r.readAsText(f); });
  const readBuf = (f) => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(new Error('Gagal membaca file.')); r.readAsArrayBuffer(f); });

  async function sheetMatrix(file) {
    await loadScript(XLSX_URL);
    const wb = window.XLSX.read(await readBuf(file), { type: 'array', cellDates: true });
    const ws = wb.Sheets[wb.SheetNames[0]];
    return window.XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: '' });
  }
  /* file → baris nasabah (csv/txt/xls/xlsx) */
  async function importClientsFile(file) {
    const e = ext(file);
    if (e === 'xlsx' || e === 'xls') return rowsFromMatrix(await sheetMatrix(file));
    if (e === 'csv' || e === 'txt' || e === 'tsv' || !e) return rowsFromCsv(await readText(file));
    throw new Error('Format .' + e + ' belum didukung untuk data nasabah. Pakai CSV, TXT, XLS, atau XLSX.');
  }
  /* file → teks pustaka produk (txt/md/csv/xls/xlsx/pdf) */
  async function importLibraryFile(file) {
    const e = ext(file);
    if (['txt', 'md', 'csv', 'tsv', 'json', 'html', 'htm'].includes(e) || !e) return await readText(file);
    if (e === 'xlsx' || e === 'xls') {
      await loadScript(XLSX_URL);
      const wb = window.XLSX.read(await readBuf(file), { type: 'array', cellDates: true });
      return wb.SheetNames.map((n) => '## Sheet: ' + n + '\n' + window.XLSX.utils.sheet_to_csv(wb.Sheets[n])).join('\n\n');
    }
    if (e === 'pdf') {
      await loadScript(PDFJS_URL);
      window.pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS_WORKER;
      const pdf = await window.pdfjsLib.getDocument({ data: new Uint8Array(await readBuf(file)) }).promise;
      let out = '';
      for (let i = 1; i <= pdf.numPages && out.length < LIM.bholaStore; i++) {
        const tc = await (await pdf.getPage(i)).getTextContent();
        out += '\n[Halaman ' + i + ']\n' + tc.items.map((it) => it.str).join(' ');
      }
      if (out.replace(/\s|\[Halaman \d+\]/g, '').length < 20) throw new Error('PDF ini berisi gambar hasil scan (tanpa teks). Ketik/salin teksnya, atau gunakan PDF yang bisa diseleksi teksnya.');
      return out.trim();
    }
    throw new Error('Format .' + e + ' belum didukung. Pakai TXT, MD, CSV, XLS, XLSX, atau PDF.');
  }

  /* contoh data dummy (tanggal relatif terhadap hari ini supaya filter ≤30 hari & H-2 langsung terlihat) */
  function sample() {
    const t = dayNum(todayISO()), d = (n) => isoFromDay(t + n);
    return [
      { nama: 'Budi Santoso', no_polis: 'PSY-2026-00123', jatuh_tempo: d(2), produk: 'Proteksi Jiwa Syariah', premi: 'Rp 450.000 / bulan' },
      { nama: 'Siti Aminah', no_polis: 'PSY-2025-04567', jatuh_tempo: d(14), produk: 'Proteksi Syariah Plus', premi: 'Rp 6.000.000 / tahun' },
      { nama: 'Rizky Pratama', no_polis: 'PSY-2024-08910', jatuh_tempo: d(45), produk: 'Kesehatan Syariah Prima', premi: 'Rp 1.250.000 / 3 bulan' }
    ];
  }

  /* ---------- pemilihan baris nasabah untuk Adit: nama (parsial) + produk (sama persis); lanjutan singkat memakai pesan sebelumnya ---------- */
  const CSTOP = new Set('atas nama namanya tolong cari carikan tampilkan tunjukkan lihat cek kasih berikan produk polis nasabah klien jatuh tempo tanggal premi yang dan dengan untuk bos berapa siapa kapan apa ada adalah dari milik punya semua data hari ini minggu bulan nya dong ya aja saja sudah belum mau minta coba lagi juga atau di ke itu mana kah sisa nomor no'.split(' '));
  const esc = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  function pickClients(rows, query, prev) {
    const norm = (x) => String(x || '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
    const prods = [...new Set(rows.map((r) => norm(r.produk)).filter(Boolean))].sort((a, b) => b.length - a.length);
    const parse = (text) => {
      let t = ' ' + norm(text) + ' '; const pm = [];
      prods.forEach((pr) => { const re = new RegExp(' ' + esc(pr) + ' '); if (re.test(t)) { pm.push(pr); t = t.replace(re, ' '); } });   // terpanjang dulu: "prulink gen" tidak dihitung "prulink"
      const cue = /\b(?:atas nama|a n|an|nama(?:nya)?)\s+([a-z0-9 ]+)$/.exec(t.trim());
      const words = (cue ? cue[1] : t).split(' ').filter((w) => w.length >= 3 && !CSTOP.has(w));
      return { pm, words, cue: !!cue, n: norm(text).split(' ').filter(Boolean).length, text: t };
    };
    const hasName = (w) => rows.some((r) => norm(r.nama).includes(w));
    let q = parse(query), words = q.cue ? q.words : q.words.filter(hasName);
    let usedPrev = false;
    const short = q.n <= 3 || /\bnya\b/.test(norm(query));
    if (!words.length && !q.cue && short && prev) {                               // lanjutan singkat: ambil nama dari pesan Bos sebelumnya
      const pv = parse(prev), pw = (pv.cue ? pv.words : pv.words.filter(hasName)); if (pw.length) { words = pw; usedPrev = true; }
    }
    if (!q.pm.length && !words.length) return null;                               // tidak ada kriteria → perilaku umum (terdekat dulu)
    const hit = rows.filter((r) => (!q.pm.length || q.pm.includes(norm(r.produk))) && words.every((w) => norm(r.nama).includes(w)));
    return { rows: hit, products: q.pm, words, usedPrev };
  }

  /* ---------- penyimpanan ---------- */
  const D = {
    LIM, FIELDS, LABELS, cleanPremi, migrate, sample, todayISO, dayNum, isoFromDay, longDate, parseDate, parseCsv, toCsv, rowsFromMatrix, rowsFromCsv, rkey, daysLeft, validRow,
    importClientsFile, importLibraryFile,
    bhola() { return (data.bhola && data.bhola.text) || ''; },
    /* ---- daftar file pustaka Bhola: teks disimpan satu blok dengan penanda "=== nama ===" per file; di sini diurai/dirakit ulang ---- */
    libFiles() {
      const t = D.bhola(), re = /^=== (.+\.(?:txt|md|csv|tsv|xlsx|xls|pdf)) ===[ \t]*$/gim, out = [];
      let m, last = 0, name = null, idx = [];
      while ((m = re.exec(t))) idx.push({ name: m[1].trim(), s: m.index, b: m.index + m[0].length });
      const lead = (idx.length ? t.slice(0, idx[0].s) : t).trim();
      if (lead) out.push({ name: '(teks manual)', folder: '', base: '(teks manual)', text: lead, manual: true });
      idx.forEach((x, i) => {
        const txt = t.slice(x.b, i + 1 < idx.length ? idx[i + 1].s : t.length).trim();
        const k = x.name.lastIndexOf('/');
        out.push({ name: x.name, folder: k > 0 ? x.name.slice(0, k) : '', base: k > 0 ? x.name.slice(k + 1) : x.name, text: txt });
      });
      return out;
    },
    setLibFiles(list) {
      const txt = list.map((f) => f.manual ? f.text : '=== ' + f.name + ' ===\n' + f.text).join('\n\n');
      return D.setBhola(txt, 'files');
    },
    bholaMeta() { return data.bhola || null; },
    setBhola(text, name) {
      text = String(text || '').slice(0, LIM.bholaStore);
      if (!text.trim()) delete data.bhola; else data.bhola = { text, name: name || '', t: Date.now() };
      const ok = persist(); KO.bus && KO.bus.emit('data', 'bhola'); return ok;
    },
    clients() { return Array.isArray(data.clients) ? data.clients.map(migrate) : []; },
    /* baris + penanda file asal (_f) untuk daftar file di Data Tim → Adit; data lama tanpa penanda dikelompokkan ke nama file terakhir */
    clientsRaw() { return Array.isArray(data.clients) ? data.clients.map((r) => Object.assign(migrate(r), { _f: r._f || data.clientsName || '(data lama)' })) : []; },
    clientsMeta() { return { name: data.clientsName || '', t: data.clientsT || 0, syncedT: data.syncedT || 0 }; },
    setClients(rows, name) {
      data.clients = (rows || []).slice(0, LIM.rows).map((r) => { const o = migrate(r); if (parseDate(o.jatuh_tempo)) o.jatuh_tempo = parseDate(o.jatuh_tempo); o._f = r._f || name || '(input manual)'; return o; });
      if (name != null) data.clientsName = name; data.clientsT = Date.now();
      if (!data.clients.length) { delete data.clients; delete data.clientsName; }
      const ok = persist(); KO.bus && KO.bus.emit('data', 'clients'); return ok;
    },
    markSynced() { data.syncedT = Date.now(); persist(); },
    /* teks yang disisipkan ke system prompt per agen ('' bila tidak ada data) */
    /* opts: { query: teks pertanyaan/task (untuk memilih potongan pustaka yang relevan), budget: batas karakter blok pustaka, rows: batas baris klien } */
    contextFor(id, opts) {
      opts = opts || {};
      if (id === 'bhola') {
        const t = D.bhola().trim(); if (!t) return '';
        const budget = Math.min(opts.budget || LIM.bholaPrompt, LIM.bholaPrompt);
        const tb = parseTable(t);
        let tblTxt = '';
        if (tb) {
          const pr = pickRows(tb, opts.query || '', 24) || (opts.prev ? pickRows(tb, (opts.query || '') + ' ' + opts.prev, 24) : null);
          const note = tb.cols.some((c) => /_ribu$/i.test(c)) ? ' Kolom berakhiran _ribu dalam RIBUAN rupiah (mis. 8976 = Rp 8.976.000).' : '';
          tblTxt = 'TABEL TARIF (' + tb.rows.length + ' baris; kolom: ' + tb.cols.join(' | ') + '). Hanya kolom ini yang ada di tabel — bila Bos menanyakan faktor di luar kolom (mis. merokok/perokok, pekerjaan), katakan terus terang tabel tidak memuatnya; jangan mengarang.' + note +
            (pr ? '\nBARIS YANG COCOK dengan pertanyaan (' + pr.rows.length + (pr.matched > pr.rows.length ? ' dari ' + pr.matched + ' baris yang sama-sama cocok' : '') + ') — ' + tb.cols.join(',') + ':\n' + pr.rows.map((r) => r.join(',')).join('\n')
                : '\n(Tidak ada baris yang cocok persis dengan pertanyaan; minta Bos menyebut plan, usia, dan gender.)');
        }
        const sel = pickChunks(tb ? tb.rest : t, opts.query || '', budget);
        const head = 'PUSTAKA PRODUK INTERNAL (dari "Data Tim"; rujukan utama bersama situs resmi prudentialsyariah.co.id — bila ada selisih, sebutkan & tandai perlu verifikasi; jangan mengarang di luar data ini; sebut "menurut pustaka internal" saat memakainya)';
        if (tblTxt && !sel.text) return head + ':\n<<<\n' + tblTxt + '\n>>>';
        if (tblTxt) return head + ' — tabel + ' + sel.n + ' dari ' + sel.total + ' bagian teks yang relevan:\n<<<\n' + tblTxt + '\n\n' + sel.text + '\n>>>';
        if (!sel.text) return head + ': ada ' + t.length + ' karakter, tetapi tidak ada bagian yang cocok dengan pertanyaan ini. Jangan mengarang; bila perlu, minta Bos menyebut nama produk/istilahnya.';
        return head + ' — ' + sel.n + ' dari ' + sel.total + ' bagian yang relevan:\n<<<\n' + sel.text + '\n>>>';
      }
      if (id === 'adit') {
        const rows = D.clients(), today = todayISO();
        if (!rows.length) return 'DATA KLIEN: belum ada data nasabah di "Data Tim" (hari ini ' + longDate(today) + ' WIB). Bila diminta jadwal/reminder klien, katakan datanya belum diunggah; jangan mengarang nama, nomor polis, atau tanggal.';
        const pk = pickClients(rows, opts.query || '', opts.prev || '');
        const base = pk ? pk.rows : rows;
        const sorted = base.map((r) => ({ r, d: daysLeft(r) })).sort((a, b) => (a.d == null) - (b.d == null) || a.d - b.d);
        const shown = sorted.slice(0, Math.min(opts.rows || LIM.promptRows, LIM.promptRows));
        const crit = pk ? 'FILTER PENCARIAN YANG SUDAH DITERAPKAN: ' + [pk.words.length ? 'nama mengandung "' + pk.words.join(' ') + '"' + (pk.usedPrev ? ' (diambil dari pesan Bos sebelumnya — pertanyaan lanjutan)' : '') : null, pk.products.length ? 'produk = ' + pk.products.map((x) => x.toUpperCase()).join(' / ') + ' (sama persis)' : null].filter(Boolean).join(' DAN ') + ' → ' + pk.rows.length + ' baris cocok dari ' + rows.length + '. ' + (pk.rows.length ? 'Tampilkan SEMUA baris cocok ini, sebut jumlahnya di awal.' : 'Tidak ada baris cocok: jawab "Tidak ada data ' + (pk.products.length ? pk.products.map((x) => x.toUpperCase()).join('/') + ' ' : '') + (pk.words.length ? 'atas nama ' + pk.words.join(' ') + ' ' : '') + 'di spreadsheet." dan JANGAN menampilkan nasabah lain.') + '\n' : '';
        const dueTxt = (r, d) => d != null ? 'jatuh_tempo ' + r.jatuh_tempo + ' (' + (d < 0 ? 'LEWAT ' + (-d) + ' hari' : d === 0 ? 'HARI INI' : d + ' hari lagi') + ')' : (r.jatuh_tempo ? 'jatuh_tempo tak terbaca: "' + r.jatuh_tempo + '"' : 'jatuh_tempo kosong');
        const line = ({ r, d }) => '- nama: ' + (r.nama || '(kosong)') + ' | no_polis: ' + (r.no_polis || '(kosong)') + ' | ' + dueTxt(r, d) + ' | produk: ' + (r.produk || '(kosong)') + ' | premi: ' + (r.premi || '(kosong)');
        return crit + 'DATA KLIEN (dari "Data Tim"; 5 field: nama, no_polis, jatuh_tempo, produk, premi; hari ini ' + longDate(today) + ' = ' + today + ' WIB, zona Asia/Jakarta; ' + rows.length + ' baris, terurut dari jatuh tempo terdekat/lewat' + (rows.length > shown.length ? ', ' + shown.length + ' pertama ditampilkan' : '') + '). Gunakan HANYA data ini untuk memfilter jatuh tempo, menyusun daftar nasabah yang perlu dihubungi, dan menulis draf pesan reminder. Kutip nama, no_polis, produk, dan premi PERSIS seperti tertulis (jangan mengubah nominal/frekuensi/mata uang); bila sebuah field "(kosong)", pakai placeholder seperti [Nominal premi] dan jangan mengarang. Jangan mengarang klien/tanggal. Semua pesan hanya DRAF yang belum dikirim:\n' + shown.map(line).join('\n');
      }
      return '';
    }
  };
  KO.data = D;
})();
