# Kooala.inc — Virtual Agent Office

Kantor virtual 3D bergaya Roblox untuk 4 agen AI: **Lennon** (Ideator), **Ringo** (Scriptwriter), **Paul** (Producer), **George** (QC).

## Isi paket
- `index.html`, `css/style.css`, `js/*.js` — aplikasi (tanpa build step)
- `manifest.json`, `sw.js`, `icons/` — PWA (bisa di-install)
- Three.js dimuat dari CDN (cdnjs) saat pertama dibuka; setelah itu di-cache service worker.

## Cara pasang di iPad / iPhone
1. Upload seluruh folder ini ke hosting statis **HTTPS** (mis. Netlify Drop, Cloudflare Pages, GitHub Pages). Service worker & install butuh HTTPS.
2. Buka alamatnya di **Safari**.
3. Ketuk **Share ⎋ → Add to Home Screen**. Aplikasi terbuka layar penuh seperti app.

## Cara pakai
- Ketuk karakter → panel **Chat / Task / Hasil**. Label nama + titik status (hijau = bekerja, merah = istirahat/tutup) + ikon aktivitas selalu tampil di atas kepala.
- **Task**: pilih jenis hasil, (opsional) lampirkan hasil sebelumnya, tekan *Beri Task*. Hasil masuk ke tab **Hasil**. Tombol *Teruskan* memindahkan hasil ke rekan berikutnya (Lennon → Ringo → Paul → George).
- **Grup** (💬): tag dengan `@lennon`, `@ringo`, `@paul`, `@george`, atau `@all`. Yang di-tag membalas berurutan.
- **Jam**: pojok kiri atas. Jam kerja 05:00–00:00, istirahat 30 menit pada 12:30 dan 18:00 (jam perangkat). Ketuk jam untuk *Simulasi Jam Kerja / Istirahat / Kantor Tutup*.
- Semua data (chat, task, hasil, pengaturan) disimpan di `localStorage` perangkat itu saja, tidak tersinkron antar perangkat.

## API Settings (⚙)
- Preset: Anthropic, OpenAI, OpenRouter, Groq, atau Custom (endpoint kompatibel *chat completions*). Isi URL, model, API key lalu **Test Connection**.
- Wajib mencentang izin API berbayar (aturan CLAUDE.md: jangan pakai kredit berbayar tanpa izin). Default aplikasi = Mode Simulasi.
- API key disimpan lokal di perangkat. Jangan dipakai di perangkat bersama.
- Panggilan dilakukan langsung dari browser, jadi penyedia harus mengizinkan CORS. Bila gagal, aplikasi menampilkan alasan dan (jika fallback aktif) balasan **SIMULASI** yang diberi label.
- Nama model pada preset hanyalah nilai awal; ganti sesuai akun kamu.

## Isi kantor
- Logo resmi kooala.inc di dinding belakang (`icons/logo-kooala.png` = PNG transparan, `logo-kooala-original.jpg` = file asli; versi embed ada di `js/logo.js`).
- Tata letak mengikuti denah (ruangan 40×25, `js/scene.js` bagian "konstanta tata letak"): 4 meja karyawan 2×2 berhadapan (QC/Producer di baris belakang, Scriptwriter/Ideator di baris depan), meja Art Director terpisah, area diskusi (meja bundar + 4 kursi) kanan-belakang, pantry kopi di dinding belakang, biliar kiri-depan, lounge (sofa, karpet, rak buku, lampu) kiri-belakang. Dua sekat kaca (meeting|kopi dan Art Director|lounge) + dinding rendah lounge. Semua kursi abu-abu slate `CHAIR_COLOR`.
- Perintah chat "meeting": kirim pesan berisi kata `meeting` (group chat: `@all` / tanpa mention = semua agen, `@nama` = hanya yang di-tag; chat individu = karakter itu saja) → agen berjalan ke ruang meeting (4 kursi meja bundar + 1 titik berdiri) dan membalas singkat. `selesai meeting` / `bubar` / `kembali kerja` mengembalikan mereka ke meja. Logika di `js/actions.js` (deteksi + konfirmasi) dan `KO.scene.meeting(ids|'all', on)` di `js/scene.js`.
- Lennon = Trend Researcher & Ideator (SOP: `ideator-agent.md`). Request ke webhook n8n kini membawa `currentDate`, `currentDateTime`, `currentWeek`, `weekStart`, `weekEnd`, `timezone: "Asia/Jakarta"`, dan `researchInstruction` (di `js/ai.js`, fungsi `jakartaNow` + `callN8n`). Bila n8n gagal, Lennon otomatis memakai API standar yang terpasang (dengan catatan "bukan tren real-time").
- Roster tim (`KO.rosterText()` di `js/config.js`) diinjeksikan ke system prompt semua agen. Perintah chat yang benar-benar dieksekusi: "masukin task / simpan ke task / jadikan task / buat task" dan "kirim/lempar ke [agen]" (`js/actions.js`); konfirmasi hanya muncul setelah task terverifikasi tersimpan. Tombol cepat ada di bubble chat dan kartu Hasil.
- Mili (Owner / Founder, SOP: `owner-agent.md`) duduk di meja Founder (kiri-belakang, antara sekat kaca dan pantry), punya chat/task (jenis **Briefing**)/hasil sendiri, ikut `@all meeting` dan `@mili`. Karakter voxel: kacamata cat-eye, blazer kuning, rok polkadot (`makeChar`/`faceCanvas` di `js/scene.js`).
- Jam istirahat: tiap karyawan memilih acak ngopi / biliar / sofa dan bertahan beberapa menit (atur lewat `KO.scene.setDwell(min, maks)` dalam detik, bawaan 200–420).
- Jam kerja: sesekali satu karakter berjalan ke meja rekan untuk berdiskusi singkat lalu kembali.
- Biliar memakai fisika sederhana (`js/billiards.js`), jalur jalan di `js/nav.js`.

## Lennon → n8n AI Agent
- Chat privat, group chat, dan Task Lennon dikirim ke `https://kooala.app.n8n.cloud/agent-webhook/QH8z9n5UqjIHf0Cm/responses` (ubah/matikan di ⚙ API → n8n). Agen lain tetap memakai provider biasa.
- Payload JSON (POST): `input`, `chatInput`, `message` (isi pesan), `instructions` (aturan peran + TRAINING.md), `history`, `sessionId`, `stream:false`, `metadata`. Balasan dibaca fleksibel: `output_text`, `output[].content[].text`, `output`, `text`, `message`, bentuk chat-completions, NDJSON/SSE, atau teks biasa.
- Bila gagal (CORS, timeout 150 dtk, workflow belum aktif, 401/404/5xx, balasan kosong) Lennon menjawab **SIMULASI** berlabel + alasan jelas (bila Fallback aktif).
- Agar browser boleh memanggil n8n: node Webhook → Options → **Allowed Origins (CORS)** isi domain tempat app di-host (atau `*`). Pratinjau di claude.ai memblokir domain luar, jadi uji dari paket ZIP yang di-host sendiri.

## Catatan
- Agen tidak punya akses web: ide/naskah tidak boleh berisi statistik tanpa sumber; hal yang perlu diverifikasi ditandai.
- Tidak ada fitur posting ke media sosial. Tidak ada yang dipublikasikan tanpa izin kamu.
- Data awal (tab Hasil) adalah contoh alur 4 tahap: *Dana darurat vs asuransi kesehatan saat masuk RS*.

## Satu API Key Google AI Studio (Gemini) untuk semua agen
- ⚙ API → preset **Google AI Studio (Gemini + Gambar + Search)** → isi API key → centang izin berbayar → Simpan. `KO.N8N.agents` kini `[]` (n8n tidak dipakai; isi `['lennon']` untuk mengaktifkannya lagi).
- **Lennon** (task): memakai Google Search; daftar "Sumber Referensi Google Search" (judul + URL) ditambahkan di akhir hasil.
- **Paul** (komik): setelah teks 4–5 panel selesai, tiap panel dibuat gambarnya (kini FLUX.1 schnell via Cloudflare Workers AI, lihat v46; foto referensi tidak dipakai di ⚙ API, dikompres 512px). Di Hasil: galeri panel + **⬇ Download** + **↻ Ulang** per panel.
- Gambar membutuhkan kredit Gemini (diizinkan lewat centang izin berbayar). Resolusi download = resolusi asli keluaran Gemini (±1024px), tidak di-upscale palsu.
- Bila penyimpanan lokal penuh, gambar hasil lama dibuang otomatis (tekan ↻ Ulang untuk membuat ulang).
- Pratinjau claude.ai memblokir panggilan keluar; fitur ini hanya jalan di salinan yang di-host sendiri/terpasang.

## Pembaruan scene (v9)
- **Dispenser galon** (badan putih, keran merah & biru, galon biru transparan) di kiri mesin kopi; **lampu berdiri** hangat menggantikan pohon di dinding kanan (z −1).
- **4 meja kerja rapat** jadi satu cluster (baris depan `zc` = baris belakang + 2.4, tanpa celah).
- **Jalan-jalan santai** (`scheduleRoams`/`planRoam`/`recallToDesk`): saat work & break, tiap orang (Mili + 4 agen) sesekali ke kopi, dispenser, sofa, papan task meeting, atau meja rekan. Maks 60 dtk per jalan-jalan, jeda acak 5–10 menit per orang, maks 2 orang bersamaan. Task baru / membalas chat / kantor tutup membatalkan seketika (putar balik); `meeting` membatalkan dan menuju ruang meeting. Atur lewat `KO.scene.setRoam({gapMin,gapMax,maxTotal,maxParallel})`.
- **Biliar 2 pemain**: bergiliran (bola masuk = tembak lagi, meleset/foul = giliran lawan), papan skor melayang di atas meja saat dua orang bermain; pemain yang menunggu berdiri di ujung meja.

## Pembaruan karakter (v10)
- Pakaian: Lennon jaket kulit hitam (lapel, resleting miring perak), Ringo cardigan merah + kancing, George jaket denim biru, Paul jaket denim hitam (kerah + saku dada + kaus putih). Mili tidak berubah. Warna di `js/config.js` (`shirt`, `tee`, `pants`, `shoe`), detail di `outfit()` pada `js/scene.js`.
- Klik karakter → berhenti mengetik, menoleh ke kamera, tersenyum, melambai (Paul kidal: tangan kiri). Batal pilih → kembali normal.

## Antar-karakter tidak saling tembus (v12)
`avoidOthers()` di `js/scene.js`: saat berjalan, karakter menjaga jarak ≥1,4 dari karakter lain (menyingkir dari yang diam, saling geser ke sisi kanan saat berpapasan), tidak terdorong menembus meja/sekat kaca, dan ada pengaman anti-macet (bila buntu >2,5 dtk boleh lewat sebentar). Dua orang tidak lagi mengunjungi meja rekan yang sama bersamaan.

## Akses web agen (v16)
Lewat preset Gemini (Google Search): **Lennon** meriset tren/viral/berita/sosmed untuk brainstorming ide; **Paul** mencari referensi desain/visual yang sedang hype (bagian "Referensi Desain" di hasilnya). Task selalu memakai pencarian; chat hanya bila pesan meminta riset/referensi (mis. "lagi viral apa", "cari referensi desain"). Sumber ditulis di akhir jawaban. Batasan: Google Search hanya menjangkau halaman publik yang terindeks (portal berita, postingan publik, halaman Behance/Pinterest, dll); aplikasi tidak login ke akun medsos atau membuka feed pribadi. Agen lain tidak punya akses web.

## Tim baru: Bhola & Adit (v17)
- **Bhola** (Librarian & Financial Planner) dan **Adit** (Client & Reminder Specialist) bergabung. Jenis hasil baru: `plan` (📊) dan `client` (🔔).
- Meja tim kini blok 3×2: belakang Lennon · Ringo · Bhola, depan Paul · George · Adit, dipisah sekat kaca bening dari zona Bhola & Adit. Papan nama meja dihapus.
- Ruang meeting memuat 7 titik (4 kursi + 3 berdiri).

## Gemini aman + Data Tim + Reminder Mili (v18)
Lihat **PANDUAN-CLOUDFLARE.md** (pemasangan Worker, D1, Cron, Push, Google Sheets, pengujian). File baru: `worker.js`, `wrangler.toml`, `schema.sql`, `scripts/gen-vapid.mjs`, `js/proxy.js`, `js/data.js`, `js/reminders.js`.

## Gaming Room (ekstensi di luar dinding depan, sejajar meja biliar)
- Ukuran sama dengan lounge (11,6 × 11,5). Dinding pembatas dengan meja biliar dibuat setengah tinggi + bukaan pintu (x −18,4…−14,0) supaya tetap terlihat dari kamera "dollhouse".
- Meja TV menempel dinding luar: TV 60" (menghadap ke dalam), PlayStation 5 vertikal (lampu biru) + 2 controller DualSense di atas meja. Sofa 2-seater menghadap TV.
- Aktivitas istirahat baru `gaming`: 1–2 agent masuk lewat pintu, duduk, dan memegang controller. Layar TV menyala (wallpaper sunset neon orisinal "NEON COAST VI" + loading bar) selama ≥1 agent bermain; kosong → layar hitam, controller kembali ke meja.
- Kode: `js/scene.js` (cari `GAMING ROOM`, `buildGamingRoom`, `updateGaming`, `SLOT.gaming`, node nav `G_*`).

## n8n per agen (Lennon & Bhola)
Lennon dan Bhola punya webhook + token n8n masing-masing (⚙ API). n8n dipakai apa pun preset providernya; bila n8n gagal → balasan SIMULASI berlabel (tanpa memanggil Gemini). Bhola: lihat `PANDUAN-N8N-DRIVE.md`.

## Data nasabah (tab Adit) — 5 field
`nama, no_polis, jatuh_tempo (YYYY-MM-DD, Asia/Jakarta), produk, premi` (mis. `Rp 450.000 / bulan`). Impor CSV/TXT/XLS/XLSX/Google Sheets mengenali alias header ("No. Polis", "Tgl Jatuh Tempo", "Nama Produk", "Premium"…); file lama berkolom `polis/jenis_reminder/catatan` tetap terbaca (polis→no_polis, dua kolom lain diabaikan). Angka premi polos otomatis jadi "Rp 450.000". Tombol "📋 Contoh" memuat 3 baris dummy. Worker: kolom D1 `polis` dipakai sebagai no_polis, kolom `produk` & `premi` ditambahkan otomatis saat sinkron pertama.

## Update scene (v28)
Tanaman hias warna-warni pindah ke sudut lounge; sekat lounge setinggi sekat Gaming Room (3.2); 5 lampu tambahan + cahaya pengisi malam; 2 poster game orisinal bergaya pixel-art di dinding Gaming Room ("PIXEL QUEST", "NEON DRIVE"); semua kursi (meja kerja & meeting) memakai model kursi gaming dengan aksen warna agen; label nama & scoreboard biliar berlatar putih 50% transparan.

## Update scene (v29)
Semua kursi hitam/abu-abu; meja kecil di lounge dihapus; dua poster Gaming Room kini saling berhadapan (dinding TV ↔ sekat rendah di seberangnya).

(v30) Poster Gaming Room dipindah ke dinding samping kiri & kanan (saling berhadapan, z=15.6, tengah tinggi); abu-abu kursi sedikit lebih gelap.

(v31) Poster di tengah dinding; puncak kursi gaming setinggi tengah kepala agen (y≈2.8).

## Paul: output gambar & video (v32)
- **Gambar komik**: task Paul (jenis komik) otomatis membuat gambar tiap panel (FLUX.1 schnell via Workers AI, lihat v46). Kini jalan juga lewat preset **Gemini via Cloudflare Worker** (batas output gambar dinaikkan; sebelumnya bisa gagal karena batas token default Worker).
- **Video**: di hasil Paul jenis video, tiap *Shot* punya tombol **🎬 Buat video** → klip 8 detik vertikal 9:16 memakai Veo 3.1 (`veo-3.1-generate-preview`) lewat Worker. **Berbayar**: wajib centang izin API berbayar di ⚙ API + konfirmasi setiap klik. Batas Worker `VIDEO_DAILY_LIMIT` (default 4 klip/hari).
- Video di-download dari Worker sebagai mp4 (tombol ⬇). Berkas Veo di sisi Google hanya tersimpan sementara; bila aplikasi dibuka ulang, tekan **▶ Muat video** (selama masih tersedia).
- **Worker wajib di-deploy ulang** (endpoint baru `/api/video/start|status|file`). Tidak ada perubahan secret.

## Paul: satu task = satu output (v33)
Aturan STRICT SINGLE-OUTPUT: komik → hanya panel/gambar (`outputType: comic_image`), video → hanya shot list/klip (`outputType: video`); tidak pernah keduanya untuk cerita yang sama. Instruksi Bos menentukan format (kata komik/comic/panel/strip vs video/reels/klip/animasi/shot); jika tak jelas atau kedua kata muncul tanpa instruksi, task dikerjakan sebagai **komik saja** dan ditandai "CATATAN FORMAT … 1 format saja". Format lain hanya lewat task baru. Prompt Paul juga melarang menyertakan format lain.

## Meeting bertimer, badge Mili, Hasil per agen (v34)
- **Meeting + durasi**: ketik mis. `meeting 2 menit`, `meeting 30 detik`, `meeting 2` (tanpa satuan = menit), `5 menit meeting` (maks 4 jam; "meeting jam 3" dianggap jadwal, bukan durasi). `meetingEndTime = Date.now() + durasi`; pengecekan tiap 1 detik membandingkan `Date.now() >= meetingEndTime` (jam perangkat), lalu agen otomatis kembali ke meja & status kembali "Bekerja". Selama meeting status agen "Meeting". Tanpa durasi: tetap sampai "bubar". "bubar"/"selesai meeting" membatalkan timer.
- **Badge Mili**: `⚠️ Ada N orang yang jatuh tempo` (N dinamis; 0 → badge nama biasa). Saat N>0 badge blink pelan (periode 2 dtk, opacity 1↔0.35) + glow oranye di garis tepi.
- **Hasil**: kategori (chip) kini hanya jenis milik agen itu (Adit → Client; Paul → Comic & Video; dst). Mode "Semua tim" hanya menampilkan jenis yang ada hasilnya.

## Meja Paul (v35)
Kedua PC Paul diganti gaya **iMac**: bodi aluminium tipis perak, bezel putih tipis, dagu perak, kamera kecil, kaki datar + leher. Sengaja tanpa logo/merek.

## iMac berlogo + MacBook Mili (v36)
- iMac Paul: logo lingkaran "pacman" kecil di dagu dan lebih besar di punggung bodi.
- PC Mili diganti **MacBook Pro** (bodi space-gray, keyboard + trackpad menyatu, layar condong, logo pacman besar di punggung layar). Keyboard/mouse terpisah dihilangkan untuk Mili.
- Logo = bentuk generik buatan sendiri, bukan logo merek.

## Bhola: pustaka tabel (CSV tarif) dibaca per baris (v37)
- Masalah: pustaka dipilih per kemiripan kata → untuk CSV tarif, potongan awal tabel (Bronze A usia 1–21) selalu menang, jadi "Bronze B usia 27" tak pernah terkirim ke Bhola. Selain itu batas simpan 150.000 karakter memotong file besar (PWM_PREMI_2026.csv ±170.000 karakter; bagian akhir hilang).
- Perbaikan: CSV dengan header + ≥30 baris dikenali sebagai **tabel**. Pertanyaan dicocokkan per kolom (plan, usia — termasuk "27thn" —, gender, own risk, produk/singkatan "pwm") dan hanya baris yang cocok dikirim, plus daftar kolom. Faktor yang tak ada di kolom (mis. merokok) dilaporkan apa adanya, tidak dikarang. Pertanyaan lanjutan pendek ("kalau wanita?") memakai 2 pesan Bos sebelumnya.
- Batas simpan pustaka dinaikkan ke 400.000 karakter. **Unggah ulang file CSV** di 📂 Data Tim → Bhola agar versi lengkap tersimpan.

## v38
- **Data Tim → Bhola** kini berupa daftar file (bukan isi teks). Tiap file punya kotak centang; folder bisa dicentang sekaligus; tombol "Pilih semua" dan "Hapus terpilih" (dengan konfirmasi). Tap nama file untuk melihat cuplikan isi.
- Unggah **banyak file** sekaligus atau satu **folder** (📁 Unggah folder; file TXT/MD/CSV/TSV/XLS/XLSX/PDF di dalamnya dibaca, lainnya dilewati). Perubahan langsung tersimpan.
- Teks lama otomatis terbaca sebagai daftar file lewat penanda `=== nama ===`; teks tanpa penanda tampil sebagai "(teks manual)".
- PC Lennon diganti MacBook Pro (sama seperti Mili).

## v39
- Perbaikan: tombol **Hapus terpilih** tidak bereaksi karena `confirm()` bawaan browser diblokir di dalam halaman aplikasi. Diganti konfirmasi dua ketukan di halaman (tap → "Yakin hapus N file? Tap lagi" → tap lagi dalam 6 detik). Tombol "🎬 Buat video" (Veo) memakai pola yang sama.

## v40
- **Data Tim → Adit** kini sama seperti Bhola: daftar file/folder (📄 Unggah file banyak sekaligus, 📁 Unggah folder), kotak centang file & folder, Pilih semua, 🗑 Hapus terpilih (dua ketukan), tap nama file untuk melihat 5 baris pertama. Tiap baris nasabah menyimpan file asalnya; menghapus file menghapus barisnya. Tabel edit, Google Sheets, dan tempel CSV dipindah ke bagian "✎ Edit tabel…". Batas baris 2000 → 5000.
- **Sumber/tautan** pada balasan (chat & Hasil) tampil miring, lebih kecil, abu-abu, dan bisa diketuk — termasuk `(https://…?utm_source=openai)` dan blok "Sumber …:".
- Webhook n8n: riwayat dipangkas ke 6 pesan terakhir × 600 karakter.
- Baru: `PANDUAN-N8N-HEMAT-TOKEN.md` (arsitektur filter-sebelum-LLM, system prompt hemat token, pengaturan n8n, checklist biaya).

## v41
- **Adit: pencarian nasabah sesuai aturan Bos.** Sebelum dikirim ke model, baris difilter di aplikasi: nama dicocokkan parsial (tak peka huruf besar/kecil), produk harus sama persis (PRULINK ≠ PRULINK GEN; PRUCERAH, PWM, PTC dst.), nama + produk dipakai bersamaan, semua polis atas satu nama ikut tampil, urut jatuh tempo terdekat. Pertanyaan lanjutan singkat ("prucerah nya?") memakai nama dari pesan Bos sebelumnya. Bila tidak ada yang cocok, Adit diperintah menjawab "Tidak ada data … di spreadsheet." tanpa menampilkan nasabah lain. Aturan + format jawaban (Nama/Nomor polis/Produk/Premi/Jatuh tempo, jumlah di awal, tawaran draf pesan) ditambahkan ke persona Adit.

## v42
- **Jam kantor baru:** kerja 05:00–00:00 (tutup pukul 00:00 tengah malam, buka lagi 05:00). Istirahat 30 menit pada 12:30–13:00 dan 18:00–18:30 (jam perangkat). Menu simulasi (Otomatis / Jam Kerja / Istirahat / Kantor Tutup) dan konteks waktu AI ikut diperbarui.
- **Panel chat:** keempat sudut panel membulat (kartu melayang dengan margin 8 px; input dan tombol kirim sama tinggi 46 px). Menu **⋯** di header chat: **🧹 Bersihkan Layar** (tampilan dikosongkan, memori AI tetap) dan **🔄 Reset Memori (Topik Baru)** (layar + memori kosong; sesi n8n diganti). Keduanya konfirmasi dua ketukan dan menampilkan empty state. Pesan tidak dihapus dari penyimpanan; hanya disembunyikan / dikeluarkan dari konteks AI.
- **Tautan:** `([teks](url))` kini jadi tautan rapi (miring, kecil, bisa diketuk); URL panjang dipersingkat tampilannya; blok "Sumber" punya garis pemisah. Jarak antar-bubble dan tombol aksi dilonggarkan.

## v44
- **Gemini 429: audit & perbaikan.** Worker kini mengklasifikasi error asli Google (RPM/TPM/RPD/grounding/limit 0/billing/model/auth), retry terbatas (maks 2×, backoff+jitter / `retryDelay` Google; tidak untuk kuota harian), blok kuota sementara, anti-duplikat `X-Request-Id`, endpoint `/api/gemini-diagnose`. Frontend: pesan error informatif, **Model Pencarian Web** terpisah (bawaan gemini-2.5-flash) untuk permintaan ber-Google Search, tombol **🩺 Diagnosa Gemini** di ⚙ API. Lihat `PANDUAN-DIAGNOSA-GEMINI.md`. **Worker harus di-deploy ulang.**

## v45
- **Jaket Lennon dirapikan:** lapel dibuat lebih ramping, kerah dan ban pinggang selaras dengan jaket agen lain, tepi depan jaket sedikit lebih terang agar terbaca, resleting miring perak, paku di lapel, dan dua saku pinggul miring (menggantikan lapel/kerah lebar dan aksen yang tumpang tindih).
- **List kantong semua agen** (flap saku dada George/Paul/Adit dan list zip saku Lennon) kini **putih transparan 50%** sehingga menyatu dengan kain.

## v46
- **Gambar komik Paul pindah ke Cloudflare Workers AI** (`@cf/black-forest-labs/flux-1-schnell`, ada Free Tier) sehingga tidak lagi memakai kuota gambar Gemini. Worker punya rute baru `POST /api/image` (cek PIN, batas harian `IMAGE_DAILY_LIMIT` default 100, tipe gambar dideteksi dari isi: JPEG/PNG/WebP). `wrangler.toml` menambah `[ai] binding = "AI"`.
- `generatePanelImage` memakai URL Worker aktif, tetap lewat antrean/cooldown/`AIError`. Prompt dibuat bahasa Inggris, gaya flat pastel ceria, **tanpa teks/dialog di gambar**; kutipan dialog di brief Paul dibuang otomatis. Foto referensi Mili tidak dipakai (FLUX schnell hanya teks→gambar); Mili dideskripsikan lewat kata-kata.
- Panduan: `PANDUAN-GAMBAR-FLUX.md`. **Wajib deploy ulang worker.js + wrangler.toml.**

## v47
- **Semua tanaman dihapus** (tanaman hias di lounge dan tanaman hijau di dinding kanan). Lampu berdiri tetap.
- **Dua jendela tengah di dinding belakang dihapus**; papan logo kooala.inc dipindah ke sana (di tengah antara dua sekat kaca). Ukuran dan tinggi papan sama seperti sebelumnya; hanya posisinya yang berubah.

## v48
- **Hapus task** di tab 📝 Task tiap agen: tombol 🗑 Hapus di setiap kartu task, plus bar 🧹 Hapus selesai / 🧹 Hapus gagal / 🗑 Hapus semua (dua ketukan untuk konfirmasi). Task yang sedang dikerjakan tidak ikut terhapus. Hasil di tab 📂 Hasil tidak ikut terhapus.

## v49
- **Tema gelap kooala.inc:** seluruh UI (jam, tombol HUD, roster, panel chat, Task/Hasil, pengaturan API/PIN/Key, Data Tim, grup, menu, toast) memakai charcoal + kuning logo (#f9e82c) yang modern dan elegan; tombol utama kuning bertulisan gelap. Semua gaya tema ada di blok "v49" paling bawah css/style.css (hapus blok itu untuk kembali ke tema terang).

## v50
- Chip "Semua" diganti namanya jadi **View**. Outline/list kuning pada View dan tombol Data Tim dihapus (tetap bergaya gelap netral).

## v51
- **Agent baru YokoOno (Social Media Specialist):** karakter 3D (rambut hitam keriting (curly) tanpa kacamata, dress pendek hitam, boots tinggi merah) dengan meja sendiri; tab 📣 Threads berisi profil visual, kolom topik opsional, dan tombol **Auto-Post ke Threads** (dua ketukan, status mengirim/sukses/error). Worker: `POST /api/agents/yokoono/publish` → `N8N_YOKOONO_WEBHOOK_URL` (+ header `x-kooala-key` bila `N8N_WEBHOOK_SECRET` ada). Lihat `PANDUAN-YOKOONO.md`. Ruang meeting kini 8 tempat.
- Tombol **View** dipindah ke samping jam. Bubble nama/pengingat Mili melebar mengikuti teks (tidak terpotong). **Lampu mati saat kantor tutup** (00:00–05:00). Meja biliar di tengah antara sekat sofa dan sekat game. Ujung sekat sofa kini punya tiang menonjol seperti sekat game.

## v52
- **Meja dipendekkan:** meja Mili 7 → 4.6 dan meja YokoOno hanya muat 1 PC (4.2), jadi tidak ada ruang kosong berlebih.
- **Meja YokoOno diputar 90°** dan diletakkan di sisi barat blok tim: YokoOno kini duduk menghadap timur, ke arah Lennon (baris belakang) dan Paul (baris depan). Lorong barat dibelokkan sedikit ke x −4.7 agar lalu-lalang tidak menyenggol kursinya.

## v53
- **Meja YokoOno menempel** ke meja Lennon dan Paul (x −1.2…1.2) dan ujung atas/bawahnya rata dengan ujung meja kedua rekan itu (z 2.4…7.2).
- **YokoOno tanpa kacamata, rambut hitam curly** (ikal bertumpuk + ikal di ubun-ubun dan dahi); badge dan deskripsi profil diperbarui.

## v54
- **Tab 📣 Threads YokoOno jadi alur 2 tahap:** kartu biodata dihapus dan diganti panel **Preview Draft** (textarea bisa diedit, penghitung `n / 500 karakter` merah bila lebih, cek kata “asuransi”). **Generate Draft Threads** → `{action:"preview", topic}` ke n8n → `{draft, resumeUrl}`; lalu **Regenerate** atau **Approve & Publish ke Threads** (dua ketukan) mengirim isi textarea ke `resumeUrl`/webhook n8n. Draft direset setelah sukses, dipertahankan bila gagal. Worker memvalidasi `resumeUrl` (https, host sama dengan webhook), batas 500 karakter, batas harian preview/publish. Format balasan n8n di `PANDUAN-YOKOONO.md`.

## v55
- **YokoOno:** sepatu boot dipendekkan setinggi betis; dress jadi tanpa lengan (tangan polos + tali bahu tipis).
- **Semua meja agent digeser ±1.0 ke tembok kanan** (meja baris, meja Mili, meja Yoko, jalur, dan lampu ikut bergeser).
- **Adit:** jaket dan sepatu warna blue denim.
- **PC YokoOno = MacBook Neo warna citrus** dengan logo lingkaran beririsan (sama seperti laptop Mili & Lennon).

- Logo laptop Yoko diganti ke lingkaran irisan.
- **Meja Mili digeser ke kiri**, menempel dekat sekat kaca sofa (x −8.4); jalur keluar kursi ikut dipindah.

## v57
- Chat YokoOno: tab Task dan Hasil dihapus (tinggal Chat dan Threads).
- Lampu berdiri dekat ruang meeting dihapus.
- Lemari kecil di belakang Mili diganti meja kecil + printer mini, menempel sekat kaca.
- Sekat kaca kecil searah sekat Adit, memisahkan meja YokoOno dari meja Lennon & Paul.

## v59 — UI frosted glass (iOS/iPadOS)
- Hanya `css/style.css` (blok v59 di akhir) + `sw.js` (versi cache). Tidak ada perubahan JS/layout/z-index.
- Kaca: `backdrop-filter` + `-webkit-backdrop-filter` pada panel chat, modal, menu, toast, chip/jam/tombol HUD; border 1px semi-transparan + highlight atas.
- Bubble: tanpa blur (supaya scroll ringan), membulat 20px, agen = kaca terang + aksen warna agen di kiri, user = kuning gradien.
- Tab = segmented control iOS; input = pill kaca gelap; tombol kirim bulat.
- Variabel yang bisa di-tweak (blok `:root` v59): `--g-blur-panel`, `--g-blur-chip`, `--g-sat`, `--g-panel`, `--g-pop`, `--g-card`, `--g-card2`, `--g-field`, `--g-line`, `--g-hi`.
- Fallback otomatis solid bila browser tanpa backdrop-filter atau iOS "Reduce Transparency" aktif.

## v60
- **Adit:** sepatu denim blue tua (lebih gelap dari jaket), rambut mullet (sisi pendek, belakang panjang meruncing; topi New Era tetap), celana cargo dengan kantong tempel di sisi paha.
- **YokoOno:** kalung emas (rantai V + liontin permata) dan jam tangan di pergelangan kiri.

## v61
- Laptop YokoOno → warna blush; laptop Mili → warna citrus (logo lingkaran beririsan tetap).

## v62
- Mesin kopi pantry diganti mesin espresso modern generik: bodi hitam doff, panel dengan 2 knob + lampu, pressure gauge, group head + portafilter, steam wand, baki tetes baja.

## v63
- Mesin kopi: semua bagian putih/terang → abu stainless steel; cangkir kopi di bawah group head dihapus.

## v64
- Warna ciri ditukar: Ringo → merah (#e63946), YokoOno → pink (#ff9ec4); boot Yoko ikut pink.

## v65 — Pantry Room
- Ruang baru di kanan Gaming Room (x −8.4…−0.8, z 13…24.5), terhubung lewat bukaan pintu di dinding rendah depan kantor (x −6.8…−2.4). Dinding depan utama kini mulai x −0.8.
- Kitchen set di dinding selatan: kabinet bawah charcoal + pintu/laci, countertop & backsplash marmer terang, kabinet atas abu muda + 1 kabinet kaca berlampu, tiang tinggi charcoal, **LED strip hangat** di bawah kabinet atas (ikut mati saat kantor tutup).
- **Microwave** di atas countertop (menggantikan kompor), **dishwasher** stainless dengan panel/label, **sink + keran gooseneck hitam**.
- Meja makan panjang kayu terang di sisi timur + **3 bangku bulat**, karpet abu muda, lantai marmer abu-abu, lampu hangat.
- Bagian yang menempel dinding selatan (kabinet atas, tiang, backsplash, LED) otomatis menghilang saat dinding itu menghadap kamera (aturan dinding yang sama dengan ruangan lain) supaya tidak menutupi isi ruangan; terlihat saat kamera diputar ke sisi lain.
- Kode: `js/scene.js` (`PM`, `buildPantryRoom`, `marbleTex`, `ledMats`); `sw.js` v65.

## v66 — Makan siang di Pantry Room
- **Mesin kopi: kapasitas 1** (tidak lagi berbarengan). Jalan-jalan ke dispenser tetap terpisah.
- **Spot istirahat baru di Pantry Room:** `lunch` = 3 bangku bulat menghadap meja makan (duduk makan, piring muncul di meja saat dipakai), `micro` = berdiri di depan microwave (jendela microwave berkedip hangat saat dipakai). Bobot pemilihan `lunch` paling tinggi, jadi makan siang di pantry jadi pilihan utama saat jam istirahat.
- **Navigasi:** node `P_door → P_in → P_a/P_b/P_c → P_k` (lorong barat sisi bangku, tersambung ke `F_W`), `clampWorld` mengizinkan masuk Pantry lewat bukaan pintu (x −6.8…−2.4), area furnitur pantry masuk daftar `KEEP`. Ukuran ruangan (7.6 × 11.5) sudah cukup untuk 4 agen sekaligus (3 bangku + microwave), tidak perlu diperbesar.
- Meja makan dipendekkan (z 15…21) supaya ada jalur ke microwave. Daftar `KEEP` (anti-tembus furnitur) diperbarui untuk posisi meja terbaru.
- Sepatu/boot YokoOno → merah.

## v67 — batas waktu istirahat
- Lama duduk di **meja makan, sofa lounge, mesin kopi** (dan microwave) dibatasi **maks 5 menit (300 dtk)**; setelah itu agent pindah ke spot lain agar bisa gantian. Bila semua spot lain penuh, agent kembali ke kursi lalu mencoba lagi sebentar kemudian.
- **Gaming Room & biliar tidak berubah** (tetap mengikuti `DWELL` 200–420 dtk).
- Atur di `js/scene.js`: `DWELL_CAP` (300) dan daftar `CAPPED`.

## v68
- Bangku pantry jadi **2** (kapasitas makan siang 2 orang); jalur navigasi disesuaikan.
- **Microwave dibatasi 1 menit** (`DWELL_MICRO` = 60 dtk di `js/scene.js`); meja makan, sofa, dan kopi tetap maks 5 menit.

## v69 — layout sesuai sketsa
Semua di `js/scene.js` (konstanta di bagian atas file):
- `GLASS_X1` 11.4 → **9.0**: sekat meeting|kopi digeser 2.4 ke kiri (area meeting lebih luas; meja bundar & kursi tidak bergeser).
- `PANTRY.x` 8.2 → **5.8**: meja kopi + mesin kopi hitam digeser 2.4 mengikuti sekat; `WATER.x` (= `PANTRY.x − 3.7`) otomatis ikut, jadi posisi relatif mesin kopi/dispenser/aksesori tetap. Tepi kanan meja kopi (5.8 + 2.8 = 8.6) tetap di kiri sekat (9.0).
- `LOGO_X` (baru) = tengah antara `GLASS_X2` (sekat sofa, −8.4) dan tepi kiri dispenser (`WATER.x − 0.8`) → ≈ −3.55. Tinggi papan tidak berubah.
- Daftar `KEEP` (anti-tembus) untuk meja kopi & dispenser ikut digeser.
- **Jam dinding bulat** analog (`buildClock`) di dinding kanan, sejajar baris meja agent (z 4.8, tinggi 7.0). Jarum jam/menit mengikuti waktu aplikasi (diperbarui lewat `S.setTime`).

## v70
- Meja bundar + 4 kursi ruang meeting dipusatkan antara dinding kanan dan sekat kopi: `MEET.x` 15.8 → **14.5** (= (`GLASS_X1` 9.0 + `ROOM.x1` 20) / 2). Papan Kanban (`buildKanban`) dan semua jalur/slot meeting & papan tugas kini dihitung relatif terhadap `MEET.x` (tidak lagi angka tetap), jadi tinggal ubah `MEET.x` bila sekat digeser lagi.

## v71
- Perbaikan: dinding tinggi yang menempel Pantry di sisi Gaming Room tidak lagi menutupi Gaming Room saat kamera di-zoom/diputar. Penyebabnya dinding tambahan `pm_left` (dinding tinggi di sisi pantry); diganti **dinding rendah permanen** (tinggi 3.2, gaya sama dengan dinding rendah lain). Dinding tinggi asli Gaming Room (`gm_right`) tetap menghilang otomatis saat kamera di sisi pantry.

## v72
- Dinding pembatas Gaming Room | Pantry kini **hanya 1 dinding tinggi** (`gm_right`, sisi Gaming Room). Dinding rendah dari v71 dihapus. Dinding ini hilang otomatis saat kamera berada di sisi pantry (seperti dinding lain yang menghadap kamera).

## v73
- Pembatas Gaming Room | Pantry kembali **2 dinding tinggi** (`gm_right` sisi Gaming, `pm_left` sisi Pantry). Keduanya bertanda `userData.shared` dan **hilang otomatis saat kamera di-zoom out (view.dist ≥ `SHARED_NEAR` = 24) atau diputar ke luar ruangan**; tampil hanya bila kamera dekat dan di sisi dalam ruangannya. Ubah `SHARED_NEAR` untuk mengatur jarak.

## v74
- Keran gooseneck di pantry dipendekkan (tiang 1.6 → 1.0, total tinggi ±2.1 → ±1.5); lengan, spout, dan aerator ikut turun.

## v75
- Logika dinding bersama Gaming Room | Pantry dibalik: **zoom in (view.dist < `SHARED_NEAR` = 24) → hilang; zoom out → tampil** (selama kamera di sisi dalam ruangannya).

## v76
- Agent tidak lagi jalan-jalan ke Gaming Room di jam kerja: `planRoam` mengganti tujuan `gaming` dengan `lunch` (meja makan Pantry) kecuali `c.mode === 'break'`. Pilihan aktivitas istirahat (`startActivity`) memang hanya jalan saat jam istirahat, jadi Gaming Room tetap dipakai saat istirahat. Tambah `ROAM_STAY.lunch`.

## v77
- Bubble nama Mili saat berkedip (peringatan jatuh tempo): latar kuning kini **solid `#ffd43b`** (sebelumnya krem transparan 50%), teks cokelat tua `#6b2100`. Kedip lebih tegas: opacity 1 ↔ 0.56 (sebelumnya 1 ↔ 0.35).
