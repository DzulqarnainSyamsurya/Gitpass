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

## Deploy ke Vercel

Impor repository GitHub ke Vercel. `vercel.json` mengarahkan semua rute ke Express app di `server.js`. Atur environment variables berikut di **Project Settings > Environment Variables**:

- `ADMIN_PASSWORD` — wajib, password admin.
- `GOOGLE_SHEET_WEBHOOK_URL` — wajib untuk memuat dan menyimpan data secara permanen.
- `GOOGLE_SHEET_WEBHOOK_TOKEN` — wajib, token yang sama dengan Script Property `GETPASS_WEBHOOK_TOKEN`.
- `GETPASS_SECRET` — direkomendasikan sebagai secret stabil untuk QR dan session. Jika tidak diatur, secret diturunkan dari `ADMIN_PASSWORD`.

Filesystem function Vercel tidak digunakan untuk menyimpan perubahan. Aplikasi memuat daftar instansi dan peserta dari Google Sheets, lalu menyimpan perubahan ke Sheet sebelum menyatakan berhasil. Jika webhook gagal atau belum dikonfigurasi, API mengembalikan error. Memori serverless hanya cache sementara. Perubahan Apps Script harus di-deploy ulang sebagai versi Web App terbaru.

## Sinkronisasi Google Sheets

1. Buka spreadsheet yang ditautkan.
2. Buka **Ekstensi > Apps Script**.
3. Hapus isi editor lalu tempel isi file `apps-script/Code.gs`.
4. Di **Project Settings > Script Properties**, tambahkan `GETPASS_WEBHOOK_TOKEN` dengan token acak panjang.
5. Klik **Deploy > New deployment**.
6. Pilih **Web app**:
   - Execute as: **Me**
   - Who has access: **Anyone**
7. Salin URL Web app lalu atur kedua environment variables berikut dengan token yang sama:

```powershell
$env:GOOGLE_SHEET_WEBHOOK_URL="URL_WEB_APP_ANDA"
$env:GOOGLE_SHEET_WEBHOOK_TOKEN="TOKEN_YANG_SAMA_DENGAN_SCRIPT_PROPERTY"
$env:ADMIN_PASSWORD="buat-sandi-kuat"
npm start
```

Atur `GOOGLE_SHEET_WEBHOOK_URL` dan `GOOGLE_SHEET_WEBHOOK_TOKEN` di Vercel juga, lalu redeploy. Endpoint Apps Script memerlukan token dan tidak mengembalikan data peserta tanpa token.

Sheet `Peserta` dan `Komunitas` dibuat otomatis. `Peserta` menyimpan tiket, status check-in/souvenir, dan kolom formulir tambahan; `Komunitas` menyimpan ID, kuota, status aktif, dan konfigurasi formulir. Di server lokal, perubahan yang gagal dikirim disimpan pada `data/google-sheet.queue.json` lalu dicoba ulang setiap 60 detik. Di Vercel antrean hanya di memori sementara, jadi pastikan webhook aktif.

## Mengatur event

Saat pertama dijalankan, file `data/db.json` dibuat otomatis. Edit file itu (saat server mati) untuk:

- `eventName` — nama event
- `souvenirStock` — total stok souvenir

Kelola komunitas, kuota, status aktif, dan formulir dari menu admin **Instansi & Form**. Tanpa Google Sheets, data lokal tersimpan di `data/db.json`; buat backup file tersebut secara berkala.

## Alur penggunaan

1. Panitia membuka `/admin/login/`, memilih komunitas / instansi, lalu membuat dan mengunduh QR khusus untuk pilihan tersebut.
2. Peserta membuka `/`, memindai QR komunitas / instansi, mengisi form yang terkunci ke pilihan QR tersebut, lalu mendapat kode dan QR tiket (`IDR-XXXXX`).
3. Panitia memindai QR tiket di **Check-in** dan mengonfirmasi data peserta.
4. Setelah check-in, peserta bisa menukar souvenir lewat QR (sekali per peserta, selama stok ada).
5. **Dashboard** menampilkan rekap pendaftar, check-in, voucher, stok, aktivitas, dan kuota komunitas.
6. Untuk roster rombongan, tambahkan instansi dengan kategori `Sekolah` di **Instansi & Form**. Pesertanya akan muncul pada tab **Sekolah**, dengan opsi edit nama, email, WhatsApp, dan check-in massal.
7. Admin mengelola komunitas, status aktif, kuota, urutan kolom, tipe, label, dan kolom wajib/opsional di **Instansi & Form**. Setiap instansi memiliki ID tetap dan QR resmi sendiri. Peserta dapat difilter per instansi dan diekspor sebagai CSV yang kompatibel dengan Excel.

Akses kamera memerlukan izin browser dan HTTPS (localhost diizinkan). Input kode tiket manual tetap tersedia pada halaman admin.

## Catatan produksi

Pasang di belakang HTTPS (mis. Nginx/Caddy + domain) dan jalankan dengan process manager seperti `pm2` atau `systemd`.
