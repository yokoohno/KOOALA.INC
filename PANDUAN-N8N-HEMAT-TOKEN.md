# Panduan hemat token & biaya — Bhola di n8n

Prinsip: **LLM hanya menerima baris yang cocok (≤ 24 baris), bukan seluruh CSV.** Angka dicari oleh kode, LLM hanya merangkai kalimat.

> Aplikasi Kooala Office (v40) sudah melakukan langkah 1–3 di sisi aplikasi: baris tarif yang cocok dikirim lewat field `instructions`, riwayat chat dipangkas ke 6 pesan terakhir (maks 600 karakter per pesan). Bagian A di bawah dipakai bila CSV Anda disimpan di sisi n8n (Drive / Data Table) dan filter ingin dilakukan di n8n.

## A. Arsitektur: filter sebelum LLM

Urutan node:

```
Webhook → Code "Ekstrak parameter" → Code "Filter baris" → IF (ada baris?)
   ├─ ya  → AI Agent / Gemini (konteks = baris cocok saja) → Respond to Webhook
   └─ tidak → Respond to Webhook (pesan tetap, TANPA panggilan LLM)
```

### A1. Code node "Ekstrak parameter" (tanpa LLM, gratis)

```js
const q = String($json.input || $json.chatInput || '').toLowerCase();
const num = (q.match(/(?<!\d)\d{1,3}(?!\d)/) || [])[0];          // "27thn" → 27
const gender = /\b(wanita|perempuan|female|cewek)\b/.test(q) ? 'wanita'
             : /\b(pria|laki|male|cowok)\b/.test(q) ? 'pria' : null;
const plan = (q.match(/\b(bronze|silver|gold|platinum|diamond)\s*([a-z])?\b/) || []);
const ownrisk = /(tanpa|tidak)\s*own\s*risk/.test(q) ? false : /own\s*risk/.test(q) ? true : null;
const merokok = /(perokok|merokok|rokok)/.test(q);               // faktor di luar tabel?
const bed = (q.match(/bed\s*(\d)/) || [])[1] || null;
return [{ json: { q, usia: num ? +num : null, gender, plan: plan[1] || null, tier: plan[2] || null, bed, ownrisk, merokok } }];
```

Sesuaikan daftar plan/kata kunci dengan header CSV Anda (lihat bagian "Yang perlu Anda lampirkan").

### A2. Code node "Filter baris"

Ambil CSV sekali (node Google Drive / Read File → Extract From File → CSV), lalu:

```js
const p = $('Ekstrak parameter').first().json;
const rows = $input.all().map(i => i.json);                 // satu item = satu baris CSV
const hit = rows.filter(r =>
  (p.usia == null || +r.usia === p.usia) &&
  (!p.gender || String(r.gender).toLowerCase() === p.gender) &&
  (!p.plan || String(r.plan).toLowerCase().includes(p.plan)) &&
  (!p.tier || String(r.plan).toLowerCase().endsWith(p.tier)) &&
  (!p.bed || String(r.area).toLowerCase().includes('bed ' + p.bed)) &&
  (p.ownrisk == null || String(r.ownrisk).toLowerCase() === String(p.ownrisk))
).slice(0, 24);                                             // batas keras
const cols = ['plan','area','limit_tahunan','limit_cadangan','ownrisk','usia','gender','premi_tahunan_ribu','premi_bulanan_ribu'];   // kolom perlu saja
const ctx = hit.map(r => cols.map(c => r[c]).join(',')).join('\n');
return [{ json: { ...p, n: hit.length, ctx, cols: cols.join(',') } }];
```

Nama kolom di atas sudah sesuai header CSV Anda (produk, periode, plan, area, limit_tahunan, limit_cadangan, ownrisk, usia, gender, premi_tahunan_ribu, premi_bulanan_ribu).

### A3. Data tidak ditemukan / kolom tidak ada (tanpa buang token)

| Kasus | Penanganan | Panggil LLM? |
|---|---|---|
| `n = 0` (usia/plan tidak cocok) | Respond langsung: *"Baris untuk [plan, usia, gender] tidak ada di tabel. Mohon sebutkan plan, usia, dan gender."* | **Tidak** |
| Parameter wajib kosong (usia/plan) | Respond langsung meminta parameter itu | **Tidak** |
| Faktor di luar kolom (mis. merokok) | Tetap hitung baris yang ada, tambahkan kalimat tetap: *"Tabel tidak memuat faktor merokok; angka ini tidak membedakan perokok. Verifikasi ke pemasar/ketentuan resmi."* | Ya (ringan) atau bahkan tidak |
| Usia di luar rentang tabel | Respond: rentang usia yang tersedia (hitung dari data) | **Tidak** |

Pesan tetap di atas ditulis di node IF/Set, bukan oleh LLM — nol token dan tidak bisa mengarang.

### A4. Workflow Bhola Anda (dari screenshot) — ubah jadi begini

Sekarang: `Webhook → Google Drive Search → Download → Extract from File (PDF) → Aggregate → AI Agent (+Chat Model, Window Buffer Memory) → Respond`. Setiap pertanyaan membaca file dari Drive dan menempelkan seluruh teksnya ke agent. Ubah menjadi dua jalur:

```
Webhook → Code "Ekstrak parameter" → IF  tarif? (usia & plan terisi)
 ├─ YA  → Google Drive Download (File ID TETAP = PWM_PREMI_2026.csv, tanpa Search)
 │        → Extract From File (operasi: CSV, bukan PDF) → Code "Filter baris"
 │        → IF n > 0 ─ ya  → AI Agent (data = ctx) → Respond to Webhook
 │                  └ tidak → Respond to Webhook (pesan tetap, tanpa LLM)
 └─ TIDAK (manfaat/brosur) → Drive Search (Limit 2) → Download → Extract (PDF)
          → Code "Potong teks" → AI Agent → Respond to Webhook
```

Code "Potong teks" (setelah Extract/Aggregate, jalur brosur):

```js
const txt = JSON.stringify($input.all().map(i => i.json.text || i.json.data || i.json)).slice(0, 6000);
return [{ json: { ctx: txt } }];
```

Isi pesan AI Agent (Prompt → *Define below*): `{{ $('Ekstrak parameter').item.json.q }}` dan di System Message tambahkan `DATA:\n{{ $json.ctx }}`.

Catatan: "Extract From PDF" pada screenshot hanya cocok untuk file PDF; untuk CSV pilih operasi **Extract From CSV**.

**Opsi paling hemat:** kirim baris tarif dari aplikasi Kooala Office saja (sudah difilter, ada di field `instructions`), sehingga jalur tarif di n8n tidak perlu Drive sama sekali — jalur Drive hanya dipakai untuk brosur/manfaat.

## B. Prompt & konteks

### B1. System prompt Bhola (ringkas, ±170 kata)

```
Kamu Bhola, Librarian & Financial Planner Kooala.inc (Prudential Syariah). Bahasa Indonesia, nada ramah-profesional.

ATURAN DATA
1. Jawab HANYA dari blok DATA di bawah. Jangan memakai ingatan/pengetahuan luar untuk angka.
2. Jika angka/faktor tidak ada di DATA, tulis "tidak tersedia di tabel" — jangan menebak, jangan memperkirakan.
3. Kolom berakhiran _ribu = ribuan rupiah (8976 → Rp 8.976.000). `limit_tahunan`/`limit_cadangan` (mis. 4M/8M) tulis apa adanya. Tulis Rp dengan titik ribuan.
4. Tahunan ÷ 12 = bulanan hanya bila tabel tidak punya kolom bulanan; sebutkan itu hitungan.

FORMAT (maks 90 kata)
- Baris 1: jawaban inti (plan, usia, gender, premi/tahun & /bulan).
- Bila ada dua varian (mis. dengan/tanpa own risk) tampilkan keduanya satu baris masing-masing.
- Baris akhir: 1 kalimat catatan/batasan, lalu "Sumber: pustaka internal PWM_PREMI_2026".
- Tanpa pembukaan, tanpa pengulangan pertanyaan, tanpa saran produk lain kecuali diminta.
```

### B2. Format konteks data yang dikirim

```
DATA PRUWell Medical periode 2026-04 (n baris; kolom: plan,area,limit_tahunan,limit_cadangan,ownrisk,usia,gender,premi_tahunan_ribu,premi_bulanan_ribu)
Bronze A,Indonesia - bed 2,4M,8M,false,1,Pria,6039,549
```

Aturan: (1) hanya baris cocok, maks 24; (2) hanya kolom yang diperlukan; (3) satu header di atas, bukan diulang per baris; (4) tanpa kata pengantar di dalam data.

### B3. Riwayat chat

- Kirim **6 pesan terakhir**, tiap pesan maks ±600 karakter (sudah dilakukan aplikasi). Di AI Agent n8n: **Window Buffer Memory → Context Window Length = 4** (di screenshot memory dipanggil 2 kali per eksekusi; itu normal: baca + tulis).
- Jangan sertakan balasan lama yang berisi tabel panjang; cukup ringkasan parameter (plan/usia/gender) yang sudah diekstrak.

### B4. Pengaturan model (Gemini)

- `temperature` 0–0.2 (angka tarif tidak butuh kreativitas).
- `maxOutputTokens` 300–400 untuk jawaban tarif.
- Jangan aktifkan Google Search grounding untuk pertanyaan tarif yang sudah terjawab dari tabel (grounding menambah input dan biaya); pakai hanya bila tabel tidak punya jawabannya.
- Di node Chat Model (screenshot memakai ikon OpenAI) isi **Options → Max Tokens ≈ 400** dan **Temperature 0–0.2**. Pilih model kecil/murah untuk tugas ini; cek harga terkini di ai.google.dev/pricing.

## C. n8n: ringan & aman dari loop

**Per node (Settings tiap node)**
- **Retry On Fail**: hanya untuk HTTP/LLM; *Max Tries* 2, *Wait Between Tries* 2000–5000 ms. Jangan nyalakan di Code/IF/Set.
- **On Error**: pilih *Continue (using error output)* lalu arahkan ke Respond to Webhook berisi pesan error singkat — mencegah eksekusi mengulang.
- **AI Agent → Options → Max Iterations**: 3–5 (bawaan lebih tinggi; agent yang berputar memanggil tool/LLM berkali-kali). Untuk tarif sebenarnya cukup tanpa tool: pakai node *Basic LLM Chain* + data dari Code node.
- **HTTP Request → Timeout** 20–30 detik.

**Per workflow (Workflow Settings)**
- **Timeout Workflow** aktif (mis. 60–120 detik).
- **Error Workflow**: satu workflow penangkap error yang hanya mengirim notifikasi (jangan memanggil LLM di sana).
- Pastikan **tidak ada** node yang memanggil webhook workflow ini sendiri, dan tidak ada loop "Loop Over Items" tanpa batas; beri IF penjaga `$runIndex < 3`.
- Webhook publik: beri **Header Auth** (token) agar tidak dipanggil pihak lain.

**Payload & penyimpanan eksekusi**
- Workflow Settings: *Save Successful Production Executions* → **Do not save** (simpan hanya yang gagal); *Save Manual Executions* nonaktif bila tidak perlu debug.
- Variabel lingkungan (self-hosted): `EXECUTIONS_DATA_PRUNE=true`, `EXECUTIONS_DATA_MAX_AGE=72` (jam), `EXECUTIONS_DATA_MAX_COUNT=2000`. Di n8n Cloud, atur lewat batas retensi paket Anda.
- Baca CSV **sekali** lalu langsung filter di Code node; jangan meneruskan 1.000+ item ke node berikutnya. Setelah filter, tinggal ≤ 24 item.
- Jangan simpan seluruh CSV di memori chat/AI Agent. Pakai *Data Table* atau Google Sheets/Drive sebagai sumber, bukan prompt.
- Gunakan **Edit Fields (Set) → "Keep Only Set"** untuk membuang field yang tidak dipakai sebelum node LLM.

## D. Checklist evaluasi biaya & akurasi

**Siapkan dulu**: 10–15 pertanyaan uji (mis. Bronze B pria 27 tahun; wanita 40 tahun; usia 69 own risk = true; plan tidak ada; "perokok"; pertanyaan lanjutan "kalau wanita?"). Catat jawaban benar dari CSV.

**Ukur (sebelum vs sesudah)** — lihat tab *Executions* n8n dan *Usage* di Google AI Studio:
- [ ] Input token rata-rata per pertanyaan turun (target: > 80% lebih kecil dibanding mengirim seluruh tabel).
- [ ] Output token rata-rata turun (jawaban ≤ ±90 kata).
- [ ] Jumlah panggilan LLM per pertanyaan = 1 (0 untuk kasus "tidak ditemukan").
- [ ] Tidak ada eksekusi yang berulang untuk satu pertanyaan (cek Executions: 1 pesan = 1 eksekusi).
- [ ] Durasi eksekusi turun; ukuran data eksekusi kecil.

**Akurasi**
- [ ] 10/10 angka sama persis dengan CSV (perhatikan satuan ribuan).
- [ ] Kasus "tidak ada baris" → jawaban meminta parameter, bukan angka karangan.
- [ ] Faktor di luar tabel (merokok) → dinyatakan tidak tersedia.
- [ ] Pertanyaan lanjutan memakai parameter dari pesan sebelumnya dengan benar.
- [ ] Tidak ada sumber/URL yang tidak berasal dari data atau pencarian resmi.

Bila ada 1 saja angka salah: periksa A2 (filter) dulu — hampir selalu masalahnya di pencocokan, bukan di model.

## E. Yang perlu Anda lampirkan agar kode di atas disesuaikan persis

1. **Baris header + 3 contoh baris** `PWM_PREMI_2026.csv` (nama kolom persis).
2. **Ekspor JSON workflow Bhola** (n8n → ⋯ → Download) dengan kredensial dihapus.
3. Satu contoh **Executions** (screenshot) yang menunjukkan input token/durasi saat ini.
4. Apakah CSV disimpan di **Google Drive**, **Data Table**, atau hanya dikirim dari aplikasi Kooala Office.
