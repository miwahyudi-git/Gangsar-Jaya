# Master Prompt: Gangsar Jaya (Google AI Studio, mode Build)

Versi 14 Desember 2026. Aplikasi administrasi penjualan untuk **skala kecil, mudah, dan murah**. Satu pengguna (pemilik).

## Cara kerja yang diminta
- Antarmuka dan pesan dalam Bahasa Indonesia, sederhana, nyaman di HP.
- Bangun **per tahap**. Setelah satu tahap, berhenti dan minta saya mengujinya.
- Jangan menambah fitur di luar dokumen ini. Tanyakan jika aturan belum jelas.

## Teknologi (wajib)
- Web app bawaan AI Studio: React + TypeScript, server Node hanya bila perlu.
- Database: **Cloud Firestore**. Login: **Firebase Authentication (Google)**.
- Berkas: **Google Drive** (integrasi Workspace, izin `drive.file`), folder `Gangsar Jaya/{PO,BAST,Nota,SuratJalan}`. Firestore hanya menyimpan ID file.
- Baca teks PDF PO/BAST di browser dengan **pdf.js**. Buat PDF dokumen di browser.
- **Dilarang:** Gemini API di dalam aplikasi, Cloud SQL, Firebase/Cloud Storage, layanan berbayar, aktivasi billing.
- Publikasi: Cloud Run **Starter Tier** (tanpa billing). Jika tidak memenuhi syarat, beri tahu saya, jangan aktifkan billing.
- Firestore hanya boleh dibaca/ditulis oleh email pemilik (Security Rules).
- Hemat kuota: paginasi, tanpa listener untuk seluruh koleksi.

## Data (Firestore)
| Koleksi | Isi utama |
|---|---|
| lembaga | nama, npsn, alamat, penerima, kontak, aktif |
| barang | nama, satuan, kategori, aktif |
| transaksi | requestId, sumber (MANUAL/PO), snapshotLembaga, items[], tanggalBast, tanggalPosting, status, bruto, ppn, pph22, nilaiBersih, nomorPO, nomorBAST, fileIds |
| dokumen | transaksiId, jenis, nomor, tanggal, snapshot, fileId, status |
| counters | nomor urut per jenis dan bulan |
| audit | waktu, aksi, entitasId |

Nilai uang disimpan sebagai bilangan bulat rupiah. Simpan transaksi dan nomor dokumen dengan **Firestore transaction**; requestId dipakai sebagai ID agar tidak tersimpan ganda.

## Aturan bisnis
- Manual: pilih atau **tambah langsung** lembaga/barang (otomatis terpilih), tanggal BAST, qty diterima baik, qty ditagih (tidak boleh lebih), harga. Tanpa pajak. **BAST dan Nota terbit bersamaan.**
- PO: unggah PDF PO dan BAST, isi otomatis, pengguna wajib memeriksa. Qty ditagih ≤ qty PO dan qty diterima. Beda qty ditampilkan. Nomor PO ganda ditolak.
- Pajak PO: nilai bersih = bruto − PPN − PPh 22, angka diambil dari PO.
- Duplikat: lembaga (NPSN, atau nama+alamat); barang (nama+satuan). Tidak ada hapus, hanya nonaktif. Transaksi menyimpan snapshot.
- Nomor: GJ/BAST/YYYYMM/NNNN, GJ/INV/YYYYMM/NNNN, GJ/SJ/YYYYMM/NNNN; tidak dipakai ulang.
- Tanggal Nota dan Surat Jalan default = tanggal BAST, bisa diubah. Surat Jalan A4, dua tanda tangan.
- Laporan menurut periode, lembaga, status, sumber; ekspor PDF. Posting: tanggalPosting = tanggalBast.
- Batal = pencatatan balik, data asli tetap. Backup manual: ekspor JSON bertimestamp ke Drive.

## Tahapan
0. Uji sambungan: login, tulis/baca Firestore, unggah satu file ke Drive, publikasi Starter Tier.
1. Data lembaga, barang, transaksi manual.
2. Upload PO dan BAST.
3. Cetak BAST, Nota, Surat Jalan.
4. Laporan dan arsip.
5. Pembatalan, backup, dan uji pulih.

## Uji contoh PO
Bruto 103000, PPN 10208, PPh 22 463, nilai bersih **92329**.

**Mulai sekarang dari Tahap 0.**
