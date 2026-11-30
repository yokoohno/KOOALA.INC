# Panduan n8n AI Agent untuk Bhola (baca file Google Drive)

Bhola dan Lennon memakai **workflow n8n terpisah** (webhook + token sendiri), jadi kuota/model keduanya tidak saling ganggu.
Catatan jujur: panduan ini belum bisa diuji dari sini (n8n-mu private) — ikuti dan tekan **Test n8n Bhola** di ⚙ API.

## Alur workflow (5 node)
`Webhook` → `Google Drive (Search)` → `Google Drive (Download)` → `Extract from File` → `Aggregate` → `AI Agent` → `Respond to Webhook`

1. **Webhook**
   - HTTP Method `POST`, Path `bhola`, Respond = **Using 'Respond to Webhook' Node**
   - Authentication = **Header Auth** (credential: Name `Authorization`, Value `Bearer <teks-acak-panjang>`)
   - Options → **Allowed Origins (CORS)** = `https://yokoohno.github.io`
   - Pakai URL **Production** (bukan Test), lalu aktifkan workflow (Active).
2. **Google Drive → File/Folder → Search**
   - Search Method: *Search File/Folder Name*, Return All off, **Limit 5**
   - Query: `{{ $json.body.chatInput.split(' ').filter(w => w.length > 3)[0] || 'prudential' }}` (atau pilih folder tertentu lewat Filter → Folder → folder "Bhola" milikmu)
   - Credential: Google Drive OAuth2 (cukup izin baca).
3. **Google Drive → File → Download** — File ID `{{ $json.id }}`; aktifkan *Google File Conversion* (Docs → PDF/teks).
4. **Extract from File** — operasi sesuai tipe (PDF → *Extract From PDF*; TXT/CSV → *Extract From Text File*).
5. **Aggregate** — gabungkan semua item jadi satu (Aggregate All Item Data), lalu batasi isi ±12.000 karakter agar hemat token.
6. **AI Agent**
   - Source for Prompt: *Define below* → Text: `{{ $('Webhook').item.json.body.chatInput }}`
   - System Message: `{{ $('Webhook').item.json.body.instructions }}` + tambahkan baris: `Dokumen Drive: {{ JSON.stringify($json.data).slice(0, 12000) }}`
   - Chat Model: model pilihanmu (boleh bukan Gemini). Memory: *Window Buffer*, Session Key `{{ $('Webhook').item.json.body.sessionId }}`.
7. **Respond to Webhook** — Respond With `JSON`, body: `{{ { "output": $json.output } }}`

## Yang dikirim aplikasi ke webhook (body JSON)
`chatInput`, `instructions` (aturan Bhola + potongan Data Tim), `history`, `sessionId`, `currentDate`, `metadata.agent = "bhola"`, `metadata.kind = chat|task|test`.
Balasan yang dibaca aplikasi: field `output` (juga `text`/`message`).

## Pasang di aplikasi
⚙ API → kotak **Bhola → n8n** → isi Webhook URL (Production) + Token (teks acak tanpa kata "Bearer") → **Test n8n Bhola** → Simpan.
Kosongkan URL = Bhola kembali ke provider biasa. Jika n8n gagal, Bhola menjawab SIMULASI berlabel dan **tidak** memanggil Gemini.

## Upload dokumen
Taruh file di folder Google Drive yang dibaca workflow (PDF/Docs/TXT). Aplikasi tidak mengunggah file langsung ke n8n; "Data Tim" di aplikasi tetap bisa dipakai untuk catatan ringkas.
