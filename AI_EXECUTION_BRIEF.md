# AI EXECUTION BRIEF — Sales Assistant Marketplace

Baca dulu `PRD.md` dan `RULES.md`. Bangun aplikasi sesuai tahap di bawah, berurutan. Berhenti dan lapor setelah tiap tahap lolos checklist.

## 0. Konteks singkat
Aplikasi lokal Node.js untuk jualan WiFi di Facebook Marketplace. Aplikasi menyiapkan brosur, deskripsi, antrean, dan draf komentar/DM. Posting, komen, dan DM dikerjakan pengguna sendiri. **Pengecualian (Tahap 10):** bot upload Marketplace opsional lewat Puppeteer, hanya untuk posting listing dari antrean kartu, dengan akun milik pengguna dan login manual. Otomasi komentar, DM, dan pencarian prospek di Facebook tetap dilarang (RULES bagian A).

## 1. Struktur folder
```
sales-assistant/
├─ MULAI.bat
├─ package.json
├─ .env.example
├─ .gitignore
├─ README.md
├─ supabase/
│  └─ schema.sql
├─ server/
│  ├─ index.js
│  ├─ config.js
│  ├─ db.js
│  ├─ scheduler.js
│  ├─ events.js              # SSE
│  ├─ routes/
│  │  ├─ settings.js
│  │  ├─ packages.js
│  │  ├─ areas.js
│  │  ├─ promos.js
│  │  ├─ cards.js
│  │  ├─ prospects.js
│  │  ├─ templates.js
│  │  └─ stats.js
│  └─ services/
│     ├─ llm.js
│     ├─ brochure.js         # Puppeteer render lokal
│     ├─ uniqueness.js
│     └─ similarity.js
├─ templates/
│  └─ brochure/
│     ├─ layout-1.html … layout-6.html
│     └─ palettes.json
├─ public/
│  ├─ index.html
│  ├─ app.js
│  └─ sounds/notify.mp3
└─ output/                   # PNG sementara (gitignore)
```

## 2. Skema database (`supabase/schema.sql`)
```sql
create table settings (
  id int primary key default 1,
  seller_name text not null default '',
  whatsapp text not null default '',
  tone text not null default 'santai',
  interval_minutes int not null default 10,
  active_from time not null default '08:00',
  active_to time not null default '21:00',
  daily_cap int not null default 12,
  uniqueness_window_days int not null default 7,
  paused boolean not null default true,
  check (id = 1)
);
insert into settings (id) values (1) on conflict do nothing;

create table packages (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  speed_mbps int not null,
  price_monthly int not null,
  install_fee int,
  target text not null check (target in ('rumah','kos')),
  notes text,
  active boolean not null default true
);

create table areas (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  notes text,
  active boolean not null default true
);

create table promos (
  id uuid primary key default gen_random_uuid(),
  text text not null,
  valid_from date,
  valid_to date,
  active boolean not null default true
);

create table cards (
  id uuid primary key default gen_random_uuid(),
  package_id uuid references packages(id),
  area_id uuid references areas(id),
  promo_id uuid references promos(id),
  target text not null,
  uniq_key text not null,
  layout text,
  palette text,
  headline text,
  title text,
  description text,
  image_path text,
  status text not null default 'menunggu'
    check (status in ('menunggu','diposting','dilewati','gagal')),
  fail_reason text,
  created_at timestamptz not null default now(),
  posted_at timestamptz
);
create index on cards (uniq_key, created_at desc);

create table prospects (
  id uuid primary key default gen_random_uuid(),
  label text,                 -- nama/tautan diketik manual
  source_text text not null,  -- teks postingan yang ditempel
  draft_comments jsonb,
  draft_dms jsonb,
  status text not null default 'baru'
    check (status in ('baru','dihubungi','follow-up','closing','tidak minat')),
  note text,
  followup_at timestamptz,
  created_at timestamptz not null default now()
);

create table templates (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  body text not null,
  sort int not null default 0
);

create table reference_images (
  id uuid primary key default gen_random_uuid(),
  image_path text not null,
  note text,
  created_at timestamptz not null default now()
);
```

## 3. Tahap pengerjaan

### Tahap 1 — Fondasi
- `package.json` (ESM), dependensi: `express`, `@supabase/supabase-js`, `dotenv`, `puppeteer`, `node-cron` (atau `setInterval`), `zod`.
- `config.js` (muat `.env`), `db.js` (klien Supabase), `index.js` (Express di `127.0.0.1:PORT`, sajikan `public/`).
- `MULAI.bat`: cek `node -v`; bila belum ada `node_modules`, jalankan `npm install`; jalankan `node server/index.js`; buka `http://127.0.0.1:3000`.
- **Checklist:** server hidup, halaman kosong tampil, `.env.example` lengkap.

### Tahap 2 — Pengaturan (F1)
- Route CRUD: `settings` (GET/PUT), `packages`, `areas`, `promos`.
- Tab Pengaturan di dashboard dengan form dan tabel.
- **Checklist:** data tersimpan di Supabase dan tampil setelah refresh.

### Tahap 3 — Generator brosur (F2)
- `palettes.json`: 8 palet (nama, warna latar, aksen, teks).
- 6 layout HTML dengan placeholder: `{{headline}}`, `{{subheadline}}`, `{{package}}`, `{{speed}}`, `{{price}}`, `{{bullets}}`, `{{area}}`, `{{promo}}`, `{{whatsapp}}`, CSS variable untuk palet.
- `brochure.js`: pilih layout + palet (hindari kombinasi yang sama dengan 5 kartu terakhir), isi template, render PNG 1080×1080 lewat `page.setContent`, blok request eksternal (RULES A6), simpan ke `output/` dan Supabase Storage.
- Tombol uji "Buat contoh brosur" di tab Pengaturan.
- **Checklist:** 10 brosur contoh berbeda layout/palet, teks tidak terpotong.

### Tahap 4 — LLM dan deskripsi (F3)
- `llm.js`: fungsi `generateListing(input)` dan `generateProspectDrafts(input)`, provider dari `.env`, timeout 30 dtk, retry 1x, validasi `zod`.
- Prompt listing (sistem):
  ```
  Kamu penulis listing Facebook Marketplace untuk jasa internet WiFi di Bali.
  Gunakan HANYA fakta dari input (paket, kecepatan, harga, area, promo, kontak).
  Jangan menambah angka, klaim, atau testimoni. Bahasa Indonesia {tone}.
  Balas JSON saja: {"headline": "...", "subheadline": "...", "bullets": ["...","...","..."], "title": "... (maks 80 karakter)", "description": "... (4-8 baris)"}
  ```
- **Checklist:** keluaran selalu JSON valid; bila gagal, kartu `gagal` dengan alasan.

### Tahap 5 — Keunikan dan penjadwal (F5)
- `uniqueness.js`: bentuk `uniq_key`, cek kartu aktif dalam `uniqueness_window_days`, pilih kombinasi berikutnya (urut acak dari yang belum terpakai).
- `similarity.js`: hitung kemiripan deskripsi (mis. Jaccard kata); bila > 0,6 dengan kartu aktif lain, buat ulang deskripsi 1x.
- `scheduler.js`: tiap `interval_minutes`, bila tidak `paused`, dalam jam aktif, dan jumlah kartu hari ini < `daily_cap`: pilih kombinasi → render brosur → panggil LLM → simpan kartu → kirim event SSE `card:new`.
- Bila kombinasi unik habis: set `paused = true`, kirim event `combos:exhausted`.
- Tombol Mulai/Jeda di dashboard.
- **Checklist:** dengan interval 1 menit untuk uji, kartu muncul berurutan tanpa kunci ganda; berhenti saat kombinasi habis.

### Tahap 6 — Antrean kartu (F4)
- Route: `GET /api/cards`, `PATCH /api/cards/:id` (status), `POST /api/cards/:id/regenerate`.
- Tab Antrean: kartu dengan pratinjau, tombol Salin Gambar (`navigator.clipboard.write` dengan `ClipboardItem` PNG), Unduh PNG, Salin Judul, Salin Deskripsi, Sudah Diposting, Lewati, Buat Ulang.
- `events.js` (SSE) + `app.js`: banner, bunyi `notify.mp3`, `Notification` browser saat `card:new`.
- **Checklist:** salin gambar lalu tempel di editor pesan/Marketplace berhasil; kartu bertahan setelah restart.

### Tahap 7 — Prospek (F6)
- Route `prospects` (CRUD) dan `POST /api/prospects/draft` (tempel teks → 2 komentar + 2 DM).
- Prompt draf (sistem):
  ```
  Kamu membantu sales WiFi menulis balasan sopan untuk orang yang butuh internet.
  Tulis 2 variasi komentar (maks 2 kalimat) dan 2 variasi DM (3-5 kalimat).
  Relevan dengan isi postingan, tidak memaksa, tidak mengaku punya data pribadi mereka,
  minta izin sebelum mengirim detail paket. Bahasa Indonesia {tone}.
  Balas JSON saja: {"comments": ["...","..."], "dms": ["...","..."]}
  ```
- Tab Prospek: form tempel teks, hasil draf dengan tombol Salin, daftar prospek, status, catatan, tanggal follow-up; pengingat follow-up muncul sebagai banner pada tanggalnya.
- **Checklist:** draf muncul < 10 dtk; pengingat muncul tepat waktu.

### Tahap 8 — Template dan statistik (F7)
- CRUD `templates` + tab Template dengan tombol Salin.
- `GET /api/stats?date=` mengembalikan jumlah kartu dibuat/diposting, prospek baru/dihubungi/closing.
- Tab Statistik sederhana (angka + daftar 7 hari terakhir).
- **Checklist:** angka cocok dengan isi tabel.

### Tahap 9 — Poles dan dokumentasi
- `README.md` Bahasa Indonesia: syarat (Node.js LTS, Chrome), cara setup Supabase (jalankan `schema.sql`, buat bucket `brosur`), isi `.env`, cara memakai `MULAI.bat`, alur harian.
- Penanganan error tampil di UI (toast), tombol "Coba lagi" untuk kartu `gagal`.
- Tinjau RULES bagian A: pastikan tidak ada kode menuju domain Meta (`grep -ri "facebook\|instagram\|fb.com"` di `server/` hanya boleh muncul pada teks UI/komentar dan di `server/bot/`).
- **Checklist akhir:** satu sesi uji 30 menit (interval 5 menit) menghasilkan kartu unik, notifikasi bekerja, draf prospek dan pengingat bekerja, tidak ada error tak tertangani.

### Tahap 10 — Bot upload Marketplace (Puppeteer, opsional)
Tujuan: memposting kartu berstatus `menunggu` ke Facebook Marketplace memakai akun pengguna sendiri.
- `login-facebook.bat` → `server/bot/login.js`: buka Chrome (tidak headless) dengan `userDataDir` = `.bot-profile/` (gitignore). Pengguna login MANUAL. Deteksi cookie `c_user`, tunggu sebentar, tutup Chrome. Password tidak pernah disimpan di kode atau `.env`.
- `mulai-bot.bat` → `server/bot/poster.js`: pakai profil yang sama, ambil kartu `menunggu` tertua yang punya `image_path`, buka `marketplace/create/item`, unggah PNG, isi judul, harga (`packages.price_monthly`), kategori, kondisi, deskripsi.
- Mode `BOT_AUTO_PUBLISH=false` (default): bot berhenti setelah form terisi, pengguna klik Publikasikan sendiri lalu ketik `y`/`s`/`q` di terminal. Mode `true`: bot klik Berikutnya/Publikasikan dan memverifikasi halaman berpindah.
- Pengaman wajib: hanya dalam jam aktif (`settings.active_from/active_to`); batas harian = min(`settings.daily_cap`, `BOT_MAX_PER_DAY`); jeda acak `BOT_MIN_GAP_MINUTES`–`BOT_MAX_GAP_MINUTES` dengan hitung mundur di terminal (Enter melewati jeda, `q` berhenti); berhenti total bila diarahkan ke login/checkpoint; berhenti setelah 2 kegagalan berturut-turut; tangkapan layar ke `output/bot-debug/` saat gagal; kartu gagal diberi `fail_reason`.
- Selektor form dicari lewat teks label (Indonesia/Inggris), bukan class CSS, karena class Facebook acak dan sering berubah. Bila form berubah, perbaiki `server/bot/marketplaceForm.js`.
- **Checklist:** (1) login sekali, tutup, jalankan bot lagi tanpa login ulang; (2) mode semi: form terisi benar dan status kartu berubah sesuai jawaban; (3) bot berhenti rapi saat sesi habis; (4) `.bot-profile/` dan `.env` tidak ikut commit.
- **Risiko yang harus dibaca pengguna:** otomasi posting melanggar ketentuan Facebook. Akun dapat dibatasi atau diblokir. Pakai akun khusus jualan, volume rendah, dan mode semi.

## 4. Definisi selesai
- Semua checklist tahap lolos.
- Tidak ada kode otomasi ke Facebook/Instagram di luar `server/bot/` (RULES A); bot hanya memposting listing, tidak berkomentar atau DM.
- `README.md` memungkinkan setup dari nol dalam < 15 menit.
- `.env` tidak ada di repo.
