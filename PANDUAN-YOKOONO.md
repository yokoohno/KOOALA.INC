# Panduan: YokoOno (Social Media Specialist) — Draft → Approve → Publish Threads

Tab **📣 Threads** di panel YokoOno kini bekerja 2 tahap, jadi **tidak ada yang terposting sebelum kamu menyetujui naskahnya**:

1. **✨ Generate Draft Threads** → n8n meracik naskah (belum diposting) → naskah muncul di kotak **Preview Draft** yang bisa diedit. Ada penghitung `340 / 500 karakter` (merah bila lebih dari 500) dan cek kata **“asuransi”**.
2. **🔄 Regenerate** (minta draft baru) atau **✅ Approve & Publish ke Threads** (dua ketukan). Yang diposting adalah isi kotak, termasuk hasil editmu. Setelah sukses, draft direset. Bila gagal, naskahmu tetap di kotak supaya bisa dicoba lagi.

## Alurnya
Aplikasi → Worker `POST /api/agents/yokoono/publish` (cek PIN) → n8n.

| Tahap | Dikirim Worker ke n8n | Yang harus dibalas n8n |
|---|---|---|
| Generate / Regenerate | `{ "action":"preview", "agent":"yokoono", "role":"Social Media Specialist", "platform":"threads", "topic":"..." }` (topik kosong = `""`) | JSON, lihat di bawah |
| Approve & Publish | `{ "action":"publish", "draft":"naskah final", "topic":"...", ... }` ke `resumeUrl` bila ada; kalau tidak ada, ke webhook utama | status 2xx (isi bebas) |

## Format JSON dari node **Respond to Webhook** (tahap preview)
```json
{
  "draft": "Naskah Threads lengkap, maks 500 karakter, mengandung kata asuransi.",
  "resumeUrl": "https://kooala.app.n8n.cloud/webhook-waiting/xxxx"
}
```
- **`draft`** wajib (teks). Worker juga menerima kunci `text`, `output`, atau `content`, dan balasan berupa array `[{...}]`, tapi `draft` yang paling aman.
- **`resumeUrl`** opsional: alamat Wait node untuk melanjutkan eksekusi yang sama. Di node Respond to Webhook isi dengan ekspresi `{{ $execution.resumeUrl }}` (cek di editor n8n kamu bahwa ekspresi ini tersedia). Harus `https` dan satu host dengan webhook utama, kalau tidak Worker menolaknya.
- Pada node Webhook pemicu, set **Respond: Using 'Respond to Webhook' Node**.

## Dua cara menyusun workflow n8n
**A. Pakai Wait node (resumeUrl):**
Webhook → (IF `{{$json.body.action}}` = preview) → node AI menulis draft → **Respond to Webhook** (JSON di atas) → **Wait** (Resume: *On Webhook Call*, method POST) → node **Threads** dengan teks `{{ $json.body.draft }}`.

**B. Tanpa Wait (lebih sederhana):** balas hanya `{ "draft": "..." }`. Saat Approve, Worker mengirim `action: "publish"` ke webhook yang sama. Di Switch/IF: cabang `preview` → AI → Respond; cabang `publish` → node **Threads** dengan `{{ $json.body.draft }}`.

Prompt AI di node n8n sebaiknya: "Tulis postingan Threads kooala.inc, maksimal 450 karakter, wajib memuat kata 'asuransi', hook di kalimat pertama, 3-5 hashtag. Topik: {{ $json.body.topic || 'pilih topik edukasi asuransi' }}".

## Pasang & deploy
1. Ganti `worker.js` dan `wrangler.toml` dengan versi baru (isi lagi `ALLOWED_ORIGIN`, `database_id` milikmu).
2. Secret (hanya sekali, bila belum): `npx wrangler secret put N8N_YOKOONO_WEBHOOK_URL` lalu tempel `https://kooala.app.n8n.cloud/webhook/yokoono`. Opsional `npx wrangler secret put N8N_WEBHOOK_SECRET` (dikirim sebagai header `x-kooala-key`; pasang pengecekan yang sama di n8n).
3. `npx wrangler deploy`, lalu tutup dan buka ulang aplikasi.

## Tes
⚙ API → preset "Gemini via Cloudflare Worker", URL Worker dan 🔑 PIN terisi → YokoOno → **📣 Threads** → isi topik atau kosongkan → **Generate Draft** → edit → **Approve** dua kali.

## Bila gagal
| Pesan | Solusi |
|---|---|
| "Worker belum punya rute YokoOno" | `npx wrangler deploy` ulang |
| "N8N_YOKOONO_WEBHOOK_URL belum diisi" | langkah 2 |
| "n8n tidak mengembalikan draft" | node Respond to Webhook harus membalas JSON dengan kunci `draft` |
| "n8n membalas 404 … resumeUrl sudah dipakai/kedaluwarsa" | workflow belum **Activate**, atau tekan **Regenerate** untuk resumeUrl baru |
| "n8n membalas 401/403" | `N8N_WEBHOOK_SECRET` tidak cocok dengan pengecekan di n8n |
| "n8n tidak merespons … (timeout)" | Generate menunggu maks 80 detik; percepat node AI di n8n |
| "Batas Generate Draft / Auto-Post harian" | naikkan `YOKOONO_PREVIEW_LIMIT` / `YOKOONO_DAILY_LIMIT` |
