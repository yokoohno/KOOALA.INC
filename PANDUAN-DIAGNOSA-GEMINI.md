# Audit & perbaikan Gemini 429 (v44)

## 1. Akar masalah (dari source code + dokumentasi Google)
Pesan "You exceeded your current quota…" adalah teks **generik** Google untuk semua jenis kuota. Versi lama membuangnya jadi "429, tunggu 60 detik", sehingga penyebab sebenarnya tak terlihat. Temuan di kode:

| # | Temuan | File / fungsi |
|---|---|---|
| 1 | Permintaan **ber-Google Search** (Lennon, Paul, Bhola) memakai **model chat `gemini-3.5-flash-lite`**. Menurut halaman harga Google, grounding Google Search untuk model Gemini 3.x **tidak tersedia di Free Tier** (hanya di paket berbayar). Untuk model 2.5 Flash, free tier punya jatah grounding terpisah. | `js/ai.js` `callGemini` (model dipilih tanpa memperhatikan `tools`) |
| 2 | **Gambar komik** memakai `gemini-2.5-flash-image`; laporan komunitas Google: model ini **tanpa jatah free tier** (429 di permintaan pertama). **Veo** (video) memang berbayar. | `js/ai.js` `generatePanelImage`, `worker.js` `veoStart` |
| 3 | Worker **tidak membaca** `error.details` (QuotaFailure/RetryInfo), tidak membedakan RPM/TPM/RPD/grounding/billing; tidak ada backoff. | `worker.js` `handleGemini` (lama) |
| 4 | Batas **internal Worker** (`RATE_PER_MIN` 30/menit per IP dan `DAILY_LIMIT` 800/hari) juga membalas 429 sehingga tampak seperti error Google. | `worker.js` `route` |
| 5 | Kuota Google dihitung **per project, bukan per key**; membuat key baru di project yang sama tidak menambah jatah. RPD reset tengah malam **waktu Pasifik** (±14:00 WIB). | dokumentasi Google rate-limits |
| 6 | Duplikasi request: gerbang frontend sudah menjalankan **satu panggilan pada satu waktu** dan tanpa auto-retry; satu pesan = satu panggilan Google. Pesan grup `@all` = beberapa panggilan berurutan (masing-masing dihitung). Tidak ada ID anti-duplikat. | `js/ai.js` `gated`, `js/actions.js` |

> Penyebab **mana** yang menimpa project Anda hanya bisa dipastikan dari respons asli Google. Sandbox ini tidak bisa memanggil Google, jadi saya menambahkan tombol **🩺 Diagnosa Gemini** yang menjalankannya dari Worker Anda dan menampilkan hasilnya.

## 2. Yang diperbaiki
**worker.js**
- `classifyGemini()` membaca `error.code/status/message/details` → `quotaMetric`, `quotaId`, `quotaDimensions`, `retryDelay`, lalu mengelompokkan: `rpm`, `tpm`, `ipm`, `rpd`, `tpd`, `grounding`, `no_quota` (limit: 0), `billing`, `spend`, `model_not_found`, `auth`, `geo`, `invalid`, `server`, `worker_limit`, `unknown_429`. Hasil dikirim ke frontend di `_office.diag` (respons asli Google tetap ikut).
- Retry: hanya untuk `rpm/tpm/ipm/server` dan 429 generik yang punya `retryDelay` ≤ 30 dtk. **Maks 2 kali ulang** (3 percobaan), total tunggu ≤ 20 dtk, jeda = `retryDelay` Google (+jitter) atau exponential backoff + full jitter. **Tidak** diulang untuk kuota harian, grounding, tanpa jatah, billing, model tak ada, 400/401/403.
- "Blok kuota": setelah kuota harian/tanpa-jatah terdeteksi, model yang sama langsung ditolak di Worker (tanpa menembak Google) sampai reset (RPD → tengah malam Pasifik; tanpa-jatah → 10 menit; RPM → `retryDelay`). Blok dipisah untuk "dengan Google Search" dan "tanpa".
- `X-Request-Id`: ID yang sama dalam 2 menit ditolak 409 → tugas tidak diproses dua kali.
- `POST /api/gemini-diagnose`: daftar model milik key (tidak memakai kuota) + tes kecil (maks 8 token) per model, dengan dan tanpa Google Search. Maks 12×/hari, dilindungi PIN. API key **tidak pernah** ada di respons.
- CORS: `X-Request-Id` diizinkan, `Retry-After` diekspos.

**Frontend**
- Pesan error informatif: ⏳ sementara (RPM/TPM), 📅 harian habis, 🔎 grounding, 🚫 model tanpa jatah / tidak tersedia, 💳 billing, 🔑 key, 🧱 batas Worker, ⛔ diblokir sementara. Menampilkan model, `quotaId`, jumlah percobaan. Kuota sementara → jeda otomatis; kuota harian/tanpa-jatah → tidak ada jeda global (fitur lain tetap jalan) dan antrean berhenti.
- Permintaan ber-pencarian memakai **Model Pencarian Web** (⚙ API, bawaan `gemini-2.5-flash`), bukan model chat 3.x.
- Tombol **🩺 Diagnosa Gemini** di ⚙ API.
- Bila Worker belum di-deploy ulang, frontend otomatis kembali ke mode tanpa `X-Request-Id` (tidak rusak).

## 3. Deploy (urutan penting)
1. Ganti `worker.js` di Cloudflare dengan versi terbaru → `npx wrangler deploy`. Secret/binding tidak berubah (GEMINI_API_KEY, OFFICE_PIN, ALLOWED_ORIGIN, DB, VAPID, GOOGLE_SERVICE_ACCOUNT).
2. Tutup lalu buka lagi aplikasi (SW v44).
3. ⚙ API → **🩺 Diagnosa Gemini**. Baca hasilnya:
   - baris ✖ + "limit: 0" / "tidak punya jatah" → model itu tidak gratis di project Anda; ganti namanya dengan salah satu "Model Flash yang tersedia untuk key ini".
   - baris "+ Google Search" ✖ sedangkan tanpa Search ✔ → grounding yang habis/tidak tersedia; isi *Model Pencarian Web* dengan model yang lolos tes Search.
   - semua ✔ tetapi aplikasi tetap 429 → buka pesan error di chat; label & `quotaId`-nya menunjukkan sumbernya (mis. RPM karena @all).

## 4. Pengujian
- `curl -X POST https://WORKER/api/gemini-diagnose -H "X-Office-Pin: PIN" -H "content-type: application/json" -d '{"models":["gemini-2.5-flash"]}'`
- Kirim 1 pesan ke Ringo → harus sukses. Tanya Lennon "tren viral minggu ini" → memakai model pencarian.
- Simulasi RPM: kirim 6+ pesan beruntun → pesan "⏳ Kuota SEMENTARA".
- Kirim ulang request dengan `X-Request-Id` yang sama → 409.
- Cek browser DevTools → Network: tidak ada `key=`/API key pada request ke Worker.

## 5. Biaya & model (Free Tier dulu)
- Jangan aktifkan billing atau ganti provider tanpa persetujuan — tidak ada perubahan itu di v44.
- Untuk teks, model **Flash-Lite** paling hemat; **Flash** untuk Task. Nama persis & status free tier berubah-ubah: gunakan daftar "Model Flash yang tersedia" dari Diagnosa dan halaman harga Google (ai.google.dev/gemini-api/docs/pricing).
- Hindari boros kuota: `@all` memanggil beberapa agen berurutan; gambar komik & video tidak gratis.
