# Spesifikasi Keamanan Firestore — Gangsar Jaya (Tahap 0 & Tahap 1)

## 1. Invarian Data

1. **Verifikasi Identitas**: Seluruh koleksi (`uji_sambungan`, `profil_usaha`, `lembaga`, `barang`, `counters`, `transaksi`, `dokumen`, `audit`) hanya dapat diakses oleh pengguna Google dengan `email_verified == true`.
2. **Isolasi Kepemilikan (`ownerId`)**: Setiap dokumen dan setiap `allow list` wajib memeriksa `ownerId == request.auth.uid`.
3. **Anti-Hapus Master & Transaksi**: Koleksi `lembaga`, `barang`, `counters`, `transaksi`, `dokumen`, dan `audit` tidak memiliki `allow delete`. Master hanya dinonaktifkan (`aktif = false`), dan transaksi hanya bisa dibatalkan melalui pencatatan balik tanpa menghapus data asli.
4. **Atomisitas & Monotonic Counter**: `counters` hanya bisa bertambah `lastNumber == existing().lastNumber + 1` (nomor tidak dipakai ulang), `transaksi` harus menggunakan `requestId` sebagai ID dokumen dan mereferensikan `lembaga` yang sah milik `ownerId`, dan `dokumen` hanya dapat dibuat bila `transaksi` induk ada (`existsAfter`).
5. **Integritas Nilai Rupiah**: `bruto`, `ppn`, `pph22`, dan `nilaiBersih` harus bilangan bulat (`int`) dengan `nilaiBersih == bruto - ppn - pph22`.

## 2. Dirty Dozen Payloads (Harus Ditolak `PERMISSION_DENIED`)

1. **Anonim / Belum Login**: Akses ke salah satu koleksi dengan `auth = null`.
2. **Email Belum Terverifikasi**: Penulisan dengan `email_verified = false`.
3. **Spoofing `ownerId`**: Membuat `lembaga`, `barang`, atau `transaksi` dengan `ownerId` milik pengguna lain.
4. **Shadow Field**: Menyisipkan field tambahan (`isAdmin: true`) pada `lembaga` atau `transaksi`.
5. **Hapus Master / Transaksi**: Memanggil `deleteDoc` pada `lembaga`, `barang`, `transaksi`, `dokumen`, `counters`, atau `audit`.
6. **List Tanpa Filter `ownerId`**: `list` pada koleksi mana pun tanpa `where('ownerId', '==', auth.uid)`.
7. **Reuse / Lompat Nomor Counter**: Mengubah `counters.lastNumber` mundur atau meloncat lebih dari `+1`.
8. **Transaksi Tanpa `requestId` Sama dengan ID Dokumen**: `create` pada `/transaksi/id_lain` dengan `requestId != id_lain`.
9. **Transaksi ke Lembaga Milik Orang Lain / Fiktif**: `create` `transaksi` dengan `lembagaId` yang tidak ada atau milik `ownerId` lain.
10. **Manipulasi Perhitungan Pajak/Nilai Bersih**: `create` `transaksi` dengan `nilaiBersih != bruto - ppn - pph22` atau nilai float.
11. **Dokumen Yatim (`dokumen` tanpa `transaksi`)**: `create` `dokumen` dengan `transaksiId` fiktif.
12. **Mengubah Transaksi Berstatus `BATAL`**: `update` pada `transaksi` atau `dokumen` yang sudah berstatus `BATAL`.
