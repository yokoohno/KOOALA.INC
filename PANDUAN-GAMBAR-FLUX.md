# Panduan: Gambar Komik Paul via Cloudflare Workers AI (FLUX)

Gambar panel komik kini dibuat oleh **FLUX.1 schnell** di Cloudflare (ada jatah gratis harian), bukan Gemini. Karena itu kuota gambar Gemini tidak terpakai.

**Yang perlu diketahui dulu**
- Gambar yang keluar = ilustrasi bersih **tanpa teks/balon dialog** (FLUX sering typo bila disuruh menulis). Tambahkan dialog belakangan saat menyusun komik.
- Foto referensi Mili **tidak dipakai** (FLUX schnell hanya teks→gambar). Mili digambarkan lewat kata: kacamata cat-eye hitam, rambut cokelat bergelombang.
- Jatah gratis Workers AI dihitung harian (reset 00:00 UTC = 07:00 WIB). Bila habis, aplikasi menampilkan pesan "Kuota gratis habis". Angka pasti jatah dan biayanya cek di dashboard Cloudflare → Workers AI → Pricing; saya tidak bisa memverifikasinya dari sini.

## Langkah 1 – Pasang kode
Ganti 3 berkas di folder proyek Anda dengan versi baru:
1. `worker.js` (ada rute `/api/image`)
2. `wrangler.toml` (ada blok `[ai]`). Pastikan `ALLOWED_ORIGIN`, `database_id`, dan nilai lain **tetap diisi punya Anda** (salin lagi bila terhapus).
3. Aplikasi (`js/ai.js`, `sw.js`): sudah ada di artifact; tutup lalu buka ulang aplikasi supaya versi v46 aktif.

## Langkah 2 – Aktifkan Workers AI
Biasanya tidak perlu apa-apa: binding `[ai]` di `wrangler.toml` sudah cukup. Bila saat deploy muncul error soal Workers AI/terms:
1. Buka dash.cloudflare.com → **Workers & Pages** → menu **AI → Workers AI**.
2. Setujui syarat/penggunaan bila diminta, lalu deploy ulang.

## Langkah 3 – Deploy
Di terminal, dalam folder yang berisi `worker.js` dan `wrangler.toml`:
```
npx wrangler deploy
```
Sukses bila muncul alamat `https://kooala-office....workers.dev`. Setelah itu di dashboard: Worker → **Settings → Bindings** harus ada `AI` (Workers AI).

## Langkah 4 – Tes
1. Di aplikasi buka **⚙ API** → preset **Gemini via Cloudflare Worker**; cek **URL Worker** benar dan **PIN Kantor** terisi (tombol 🔑).
2. Beri Paul tugas **Comic Design** sederhana, misalnya: "Komik 2 panel: Mili kaget melihat tagihan rumah sakit, lalu lega karena punya asuransi." Jangan pakai kata pemicu pencarian web (cari, terbaru, tren, viral).
3. Gambar tiap panel muncul beberapa detik kemudian.

## Bila gagal
| Pesan | Artinya | Solusi |
|---|---|---|
| "Worker belum punya /api/image" | worker.js lama masih jalan | `npx wrangler deploy` ulang |
| "Workers AI belum aktif: tambahkan [ai]..." | binding belum ada | cek blok `[ai]` di wrangler.toml, deploy ulang |
| "PIN ... salah" | PIN beda | isi ulang 🔑 PIN |
| "Kuota gratis Workers AI hari ini habis" | jatah harian habis | tunggu 07:00 WIB |
| "Batas gambar harian di Worker" | batas `IMAGE_DAILY_LIMIT` (default 100) | naikkan di `[vars]` bila perlu |
| "Tidak bisa menghubungi Worker" | URL/internet/CORS | cek URL Worker dan `ALLOWED_ORIGIN` |
