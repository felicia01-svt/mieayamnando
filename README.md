# NANDO Pintar: Penjualan & Stok

Aplikasi web (PWA) untuk **Mie Ayam Pangsit Bangka "NANDO"**, Plaju, Palembang. Bisa dibuka di HP, tablet, dan komputer. Tampilan menyesuaikan ukuran layar secara otomatis.

## Fitur (sesuai gambaran aplikasi v2)

| Tab | Isi |
|---|---|
| **1. Transaksi Penjualan** | Menu Terlaris (peringkat dari penjualan 30 hari + menu unggulan pemilik), mode *Pilih menu* dan *Tempel chat WA*, AI membaca chat jadi pesanan, tanda **Perlu dicek**, Tunai/QRIS dinamis, kalkulator kembalian, tombol **Konfirmasi & simpan**, struk cetak / kirim WhatsApp |
| **2. Stok Bahan Baku** | Sisa stok mie basah, bihun, mie lebar, ayam kecap, sawi, kulit pangsit, bakso, es teh, jeruk. Status Aman/Menipis/Habis. Pesanan **ditolak dengan alasan spesifik** jika stok kurang, mis. "Stok kulit pangsit kurang 12 lembar". Pemilik: catat belanja, koreksi stok |
| **3. Laporan Penjualan** (pemilik) | Harian/bulanan/tahunan, **filter metode bayar (Tunai/QRIS) dan per menu**: total omzet, Tunai vs QRIS, rata-rata waktu catat pesanan, estimasi HPP, laba kotor, grafik, menu terlaris, **rekomendasi belanja bahan untuk besok**, riwayat transaksi, ekspor CSV, cetak |
| **4. Kelola Menu & Resep** (pemilik) | Ubah harga, kamus singkatan (alias) untuk AI, tandai menu unggulan, takaran bahan per porsi (resep) dengan HPP & margin otomatis |

**Riwayat Hari Ini** (kasir): kasir hanya melihat transaksi hari ini untuk cetak ulang struk. Omzet, laba, grafik, dan ekspor hanya untuk pemilik.

**Pembacaan chat:** chat dibaca langsung di perangkat (hasil instan, tahan salah ketik seperti "mie agam" → Mie Ayam). AI Gemini hanya dipanggil bila chat kurang jelas, sambil hasil sementara sudah tampil. Item yang tidak dikenali bisa dipilihkan menunya oleh kasir, dan setelah dimasukkan katalog menu terbuka untuk tambahan.

**Koreksi stok:** hanya angka bulat (format Indonesia, titik = ribuan, mis. 1.250). Ada pratinjau sebelum/sesudah sebelum disimpan.

**Kontrol & keamanan:** stok dan laporan baru berubah setelah kasir menekan Konfirmasi. Pembatalan hanya oleh pemilik dengan alasan (tetap tercatat). Peran Kasir (PIN 1111) dan Pemilik (PIN 9999), ganti di Pengaturan. Data minimum (UU PDP No. 27/2022): hanya nama pemesan & rincian menu, tanpa nomor HP. Cadangan data harian (JSON) + pengingat.

## Cara deploy ke Vercel (±5 menit)

1. Buat repository baru di GitHub, lalu **upload seluruh isi folder ini** (folder `api`, `css`, `js`, dst. harus berada di akar repository).
2. Buka https://vercel.com → **Add New → Project** → pilih repository tadi.
3. **Framework Preset: Other**. Biarkan Build Command dan Output Directory kosong. Klik **Deploy**.
4. Aplikasi sudah bisa dipakai. Tanpa langkah 5, chat WA dibaca oleh **parser lokal** (tetap berfungsi, juga saat offline).

### 5. Aktifkan AI Gemini (gratis)

1. Buat API key di https://aistudio.google.com/apikey
2. Di Vercel: **Project → Settings → Environment Variables** → tambah
   - `GEMINI_API_KEY` = *(API key tadi)*
   - (opsional) `GEMINI_MODEL` = nama model lain jika ingin mengganti
3. Buka tab **Deployments** → titik tiga pada deployment terakhir → **Redeploy**.
4. Cek di aplikasi: login Pemilik → **Atur** → **Cek koneksi AI**.

> API key hanya disimpan di server Vercel (`api/parse.js`), tidak pernah dikirim ke browser.

## Coba cepat untuk presentasi

1. Login **Pemilik** (9999) → **Atur** → **Isi data contoh 30 hari** agar Menu Terlaris dan laporan terisi.
2. Tab **Kasir** → **Tempel chat WA** → klik salah satu contoh chat → **Baca pesanan**.
3. Untuk menguji penolakan stok: tab **Stok** → **Koreksi** kulit pangsit menjadi 10, lalu pesan Mie Ayam Komplit 3 porsi.

## Skenario uji (sudah lulus)

1. Ekstraksi chat normal, tanda hubung, dan singkatan (`mie-ayam`, `esteh`, `eko`, `tdk pake sawi`, `bks`). Jalankan `node tests/parser.test.js` → 6/6 lulus.
2. Akurasi total & kembalian (Rp42.000, bayar Rp50.000 → kembali Rp8.000) dan Menu Terlaris diperbarui.
3. Stok berkurang otomatis setelah disimpan (2 porsi bihun → bihun −300 gram, jeruk 80 → 78).
4. Penolakan saat stok kurang: "Stok kulit pangsit kurang 12 lembar", tidak ada transaksi/stok yang berubah.

## Struktur

```
index.html            halaman utama (4 tab)
css/app.css           tampilan responsif (PC, tablet, HP)
js/app.js             logika aplikasi
js/data.js            menu, alias, bahan, resep awal (ubah via Kelola Menu)
js/parser.js          parser chat lokal (cadangan AI)
js/qris.js            QRIS dinamis (EMVCo + CRC16)
api/parse.js          fungsi Vercel: chat → JSON pakai Gemini
sw.js, manifest       PWA (bisa di-install, jalan offline)
```

Catatan: takaran resep dan harga bahan adalah **estimasi awal**, sesuaikan dengan takaran asli NANDO di menu Kelola Menu & Resep. QRIS bawaan adalah demo; tempel kode QRIS asli toko di Pengaturan.

Lisensi pihak ketiga: Plus Jakarta Sans (SIL OFL, `fonts/OFL.txt`), qrcode-generator (MIT, `js/qrcode-LICENSE.txt`).
