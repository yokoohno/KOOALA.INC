# Patch diagnosis Kooala.inc — Gemini Free

File yang diubah:
- js/ai.js: menampilkan quotaId, quotaMetric, model, quotaValue dan RetryInfo dari error Google bila tersedia; kegagalan API/n8n tidak lagi disamarkan sebagai simulasi.
- js/store.js: fallback simulasi default dimatikan.
- js/config.js: preset proxy memakai gemini-2.5-flash untuk chat dan task. Verifikasi ketersediaan model di AI Studio.
- worker.js: menambah pembatas bersama per model 5 request/menit. Lintas perangkat hanya efektif bila D1 binding DB aktif dan tabel rate tersedia.

Langkah:
1. Backup project dan Worker aktif.
2. Deploy isi ZIP ini ke GitHub Pages dan Cloudflare Worker.
3. Pastikan D1 binding DB aktif dan schema.sql sudah dijalankan (tabel rate tersedia).
4. Atur Worker variable GEMINI_RPM_LIMIT=5 (opsional; default 5).
5. Di ⚙ API, cek model tersimpan. Bila masih gemini-3.5-flash-lite, ganti manual ke model yang tercantum di AI Studio.
6. Hard refresh / bersihkan cache service worker.
7. Tes satu agent sekali, lalu periksa detail error bila masih 429.

Catatan: 5 RPM adalah pagar konservatif awal, bukan kuota resmi Google. Bila quotaId menunjukkan kuota harian, menunggu 60 detik tidak menyelesaikannya; tunggu reset kuota atau gunakan tier/model dengan kuota yang sesuai. Tanpa D1, limiter Worker hanya memori per-isolate dan tidak global.
Privasi: konten pada Gemini API Free dapat digunakan untuk peningkatan produk. Jangan kirim data pribadi nasabah, polis, kesehatan, atau informasi rahasia ke Gemini Free.
