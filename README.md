# GetPass — Sistem Registrasi IDR Fest

Web registrasi + panel admin (dashboard rekap, check-in, tukar souvenir, data peserta).
Memerlukan **Node.js 18+**.

## Menjalankan

```bash
npm install
ADMIN_PASSWORD="buat-sandi-kuat" npm start
```

Di PowerShell Windows:

```powershell
$env:ADMIN_PASSWORD="buat-sandi-kuat"
npm start
```

- Form pendaftaran peserta: http://localhost:3000/
- Panel admin: http://localhost:3000/admin/dashboard/
- Tidak ada sandi admin bawaan. `ADMIN_PASSWORD` wajib ditetapkan sebelum server berjalan.

Variabel opsional: `PORT` (default 3000), `EVENT_TZ` (default `Asia/Makassar`).

## Sinkronisasi Google Sheets

1. Buka spreadsheet yang ditautkan.
2. Buka **Ekstensi > Apps Script**.
3. Hapus isi editor lalu tempel isi file `apps-script/Code.gs`.
4. Klik **Deploy > New deployment**.
5. Pilih **Web app**:
   - Execute as: **Me**
   - Who has access: **Anyone**
6. Salin URL Web app lalu jalankan server:

```powershell
$env:GOOGLE_SHEET_WEBHOOK_URL="URL_WEB_APP_ANDA"
$env:ADMIN_PASSWORD="buat-sandi-kuat"
npm start
```

Sheet bernama `Peserta` akan dibuat otomatis dengan kolom data peserta, check-in, dan souvenir. Perubahan yang gagal dikirim disimpan pada `data/google-sheet.queue.json` lalu dicoba ulang setiap 60 detik.

## Mengatur event

Saat pertama dijalankan, file `data/db.json` dibuat otomatis. Edit file itu (saat server mati) untuk:

- `eventName` — nama event
- `souvenirStock` — total stok souvenir
- `communities` — daftar komunitas: `nama`, `kategori`, `kuota`

Data peserta tersimpan di file yang sama, jadi **backup `data/db.json`** secara berkala.

## Alur penggunaan

1. Panitia membuka `/admin/login/`, memilih komunitas / instansi, lalu membuat dan mengunduh QR khusus untuk pilihan tersebut.
2. Peserta membuka `/`, memindai QR komunitas / instansi, mengisi form yang terkunci ke pilihan QR tersebut, lalu mendapat kode dan QR tiket (`IDR-XXXXX`).
3. Panitia memindai QR tiket di **Check-in** dan mengonfirmasi data peserta.
4. Setelah check-in, peserta bisa menukar souvenir lewat QR (sekali per peserta, selama stok ada).
5. **Dashboard** menampilkan rekap pendaftar, check-in, voucher, stok, aktivitas, dan kuota komunitas.
6. Untuk roster rombongan, tambahkan setiap sekolah sebagai entri `communities` di `data/db.json` dengan `kategori: "Sekolah"`. Peserta yang mendaftar ke entri itu akan muncul pada tab **Sekolah**, dengan opsi edit nama, email, WhatsApp, dan check-in massal.

Akses kamera memerlukan izin browser dan HTTPS (localhost diizinkan). Input kode tiket manual tetap tersedia pada halaman admin.

## Catatan produksi

Pasang di belakang HTTPS (mis. Nginx/Caddy + domain) dan jalankan dengan process manager seperti `pm2` atau `systemd`.
