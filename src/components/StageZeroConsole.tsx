import { useCallback, useEffect, useState, type FormEvent } from 'react';
import type { User } from 'firebase/auth';
import {
  AlertCircle,
  CheckCircle2,
  CloudUpload,
  Database,
  ExternalLink,
  FolderCheck,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Trash2,
  UserCheck,
} from 'lucide-react';
import {
  clearDriveFolderCache,
  uploadTestFileToDrive,
  type DriveUploadResult,
} from '../lib/drive';
import {
  type ConnectionProbeResult,
  getDriveAccessToken,
  testFirestoreServerConnection,
} from '../lib/firebase';
import {
  deleteUserConnectionTest,
  listUserConnectionTests,
  MAX_CATATAN_LENGTH,
  type UjiSambunganRecord,
  writeAndReadBackConnectionTest,
} from '../lib/ujiSambungan';

interface StageZeroConsoleProps {
  user: User;
  driveToken: string | null;
  onSwitchAccount: () => Promise<void>;
  isSwitchingAccount: boolean;
}

function formatReadableClientError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  if (raw.includes('Quota exceeded')) {
    return 'Kuota harian gratis Firestore tercapai. Silakan coba lagi setelah reset harian.';
  }
  try {
    const parsed = JSON.parse(raw) as { error?: string; operationType?: string };
    if (parsed?.error) {
      return `Operasi ${parsed.operationType || 'Firestore'} ditolak atau gagal: ${parsed.error}`;
    }
  } catch {
    // Abaikan jika bukan JSON
  }
  return raw;
}

export function StageZeroConsole({
  user,
  driveToken,
  onSwitchAccount,
  isSwitchingAccount,
}: StageZeroConsoleProps) {
  const [serverProbe, setServerProbe] = useState<ConnectionProbeResult | null>(
    null,
  );
  const [isProbingServer, setIsProbingServer] = useState(true);

  const [catatan, setCatatan] = useState('Uji tulis dan baca Tahap 0');
  const [records, setRecords] = useState<UjiSambunganRecord[]>([]);
  const [lastWritten, setLastWritten] = useState<UjiSambunganRecord | null>(
    null,
  );
  const [isLoadingRecords, setIsLoadingRecords] = useState(false);
  const [isWritingFirestore, setIsWritingFirestore] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [firestoreError, setFirestoreError] = useState<string | null>(null);

  const [isUploadingDrive, setIsUploadingDrive] = useState(false);
  const [driveResult, setDriveResult] = useState<DriveUploadResult | null>(null);
  const [driveError, setDriveError] = useState<string | null>(null);

  const runServerProbe = useCallback(async () => {
    setIsProbingServer(true);
    const res = await testFirestoreServerConnection();
    setServerProbe(res);
    setIsProbingServer(false);
  }, []);

  const loadRecords = useCallback(async () => {
    setIsLoadingRecords(true);
    setFirestoreError(null);
    try {
      const items = await listUserConnectionTests(user.uid, 5);
      setRecords(items);
    } catch (err) {
      setFirestoreError(formatReadableClientError(err));
    } finally {
      setIsLoadingRecords(false);
    }
  }, [user.uid]);

  useEffect(() => {
    void runServerProbe();
    void loadRecords();
    setLastWritten(null);
    setDriveResult(null);
    setDriveError(null);
    clearDriveFolderCache();
  }, [runServerProbe, loadRecords]);

  const handleFirestoreTest = async (e: FormEvent) => {
    e.preventDefault();
    if (!user.email) {
      setFirestoreError('Email akun Google tidak tersedia.');
      return;
    }
    setIsWritingFirestore(true);
    setFirestoreError(null);
    try {
      const created = await writeAndReadBackConnectionTest(
        user.uid,
        user.email,
        catatan,
      );
      setLastWritten(created);
      await loadRecords();
    } catch (err) {
      setFirestoreError(formatReadableClientError(err));
    } finally {
      setIsWritingFirestore(false);
    }
  };

  const handleDeleteRecord = async (docId: string) => {
    setDeletingId(docId);
    setFirestoreError(null);
    try {
      await deleteUserConnectionTest(docId);
      if (lastWritten?.id === docId) {
        setLastWritten(null);
      }
      setRecords((prev) => prev.filter((item) => item.id !== docId));
    } catch (err) {
      setFirestoreError(formatReadableClientError(err));
    } finally {
      setDeletingId(null);
    }
  };

  const handleDriveUploadTest = async () => {
    const activeToken = driveToken || getDriveAccessToken();
    if (!activeToken) {
      setDriveError(
        'Token akses Google Drive belum aktif di sesi ini. Tekan "Sambungkan Akun Google / Drive" terlebih dahulu.',
      );
      return;
    }
    setIsUploadingDrive(true);
    setDriveError(null);
    try {
      const result = await uploadTestFileToDrive(
        activeToken,
        user.uid,
        user.email || 'pengguna@google.com',
      );
      setDriveResult(result);
    } catch (err) {
      setDriveError(formatReadableClientError(err));
    } finally {
      setIsUploadingDrive(false);
    }
  };

  const hasDriveToken = Boolean(driveToken);

  return (
    <div className="space-y-6">
      {/* Ringkasan Akun Aktif & Pemilihan Penyimpanan Drive */}
      <section className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-6">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="space-y-1 min-w-0">
            <p className="text-xs font-medium text-slate-500">
              Akun Google &amp; Penyimpanan Drive Aktif
            </p>
            <h1 className="text-xl sm:text-2xl font-bold text-slate-900 truncate">
              {user.displayName || 'Pemilik Usaha'}
            </h1>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-slate-600">
              <span className="font-mono text-xs sm:text-sm break-all">
                {user.email}
              </span>
              <span aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1.5 text-xs font-medium">
                {hasDriveToken ? (
                  <>
                    <CheckCircle2
                      className="w-4 h-4 text-emerald-600 shrink-0"
                      aria-hidden="true"
                    />
                    <span className="text-emerald-700">
                      Drive siap di memori
                    </span>
                  </>
                ) : (
                  <>
                    <AlertCircle
                      className="w-4 h-4 text-amber-600 shrink-0"
                      aria-hidden="true"
                    />
                    <span className="text-amber-700">
                      Perlu sambung ulang Drive
                    </span>
                  </>
                )}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={onSwitchAccount}
              disabled={isSwitchingAccount}
              className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2.5 rounded-xl border border-slate-300 bg-white text-slate-900 text-sm font-medium hover:bg-slate-50 transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap shrink-0"
            >
              {isSwitchingAccount ? (
                <Loader2
                  className="w-4 h-4 animate-spin shrink-0"
                  aria-hidden="true"
                />
              ) : (
                <RefreshCw className="w-4 h-4 shrink-0" aria-hidden="true" />
              )}
              <span>
                {hasDriveToken
                  ? 'Ganti Akun Google / Drive'
                  : 'Sambungkan Google Drive'}
              </span>
            </button>
          </div>
        </div>
      </section>

      {/* Grid Panel Uji Sambungan Tahap 0 */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
        {/* Uji 1: Autentikasi Google & Sambungan Server */}
        <section className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-1">
              <p className="text-xs font-medium text-slate-500">
                Uji 1 · Autentikasi &amp; Server
              </p>
              <h2 className="text-lg font-semibold text-slate-900">
                Login Google &amp; Koneksi Firestore
              </h2>
            </div>
            <UserCheck
              className="w-5 h-5 text-teal-700 shrink-0 mt-0.5"
              aria-hidden="true"
            />
          </div>

          <div className="divide-y divide-slate-100 text-sm">
            <div className="py-2.5 flex items-center justify-between gap-3">
              <span className="text-slate-600">Verifikasi Email Google</span>
              <span className="inline-flex items-center gap-1.5 font-medium text-emerald-700 whitespace-nowrap">
                <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>{user.emailVerified ? 'Terverifikasi' : 'Belum'}</span>
              </span>
            </div>

            <div className="py-2.5 flex items-center justify-between gap-3">
              <span className="text-slate-600">UID Akun Terisolasi</span>
              <span className="font-mono text-xs text-slate-800 truncate max-w-[180px]">
                {user.uid}
              </span>
            </div>

            <div className="py-2.5 flex items-center justify-between gap-3">
              <span className="text-slate-600">Status Server Firestore</span>
              {isProbingServer ? (
                <span className="inline-flex items-center gap-1.5 text-slate-600">
                  <Loader2
                    className="w-4 h-4 animate-spin shrink-0"
                    aria-hidden="true"
                  />
                  <span>Memeriksa...</span>
                </span>
              ) : serverProbe?.reachable ? (
                <span className="inline-flex items-center gap-1.5 font-medium text-emerald-700 whitespace-nowrap">
                  <CheckCircle2
                    className="w-4 h-4 shrink-0"
                    aria-hidden="true"
                  />
                  <span>Terhubung</span>
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 font-medium text-red-700 whitespace-nowrap">
                  <AlertCircle
                    className="w-4 h-4 shrink-0"
                    aria-hidden="true"
                  />
                  <span>Offline</span>
                </span>
              )}
            </div>

            <div className="py-2.5 flex items-center justify-between gap-3">
              <span className="text-slate-600">Token Akses Google Drive</span>
              {hasDriveToken ? (
                <span className="inline-flex items-center gap-1.5 font-medium text-emerald-700 whitespace-nowrap">
                  <CheckCircle2
                    className="w-4 h-4 shrink-0"
                    aria-hidden="true"
                  />
                  <span>Aktif di Memori</span>
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 font-medium text-amber-700 whitespace-nowrap">
                  <AlertCircle
                    className="w-4 h-4 shrink-0"
                    aria-hidden="true"
                  />
                  <span>Perlu Sambung Ulang</span>
                </span>
              )}
            </div>
          </div>

          {serverProbe && (
            <p className="text-xs text-slate-500 leading-relaxed">
              {serverProbe.detail}
            </p>
          )}
        </section>

        {/* Uji 2: Tulis & Baca Cloud Firestore */}
        <section className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-1">
              <p className="text-xs font-medium text-slate-500">
                Uji 2 · Database Cloud Firestore
              </p>
              <h2 className="text-lg font-semibold text-slate-900">
                Tulis &amp; Baca Ulang Data
              </h2>
            </div>
            <Database
              className="w-5 h-5 text-teal-700 shrink-0 mt-0.5"
              aria-hidden="true"
            />
          </div>

          <form onSubmit={handleFirestoreTest} className="space-y-3">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <label
                  htmlFor="catatan-uji"
                  className="font-medium text-slate-700"
                >
                  Catatan Uji Sambungan
                </label>
                <span className="font-mono tabular-nums text-slate-500">
                  {catatan.length}/{MAX_CATATAN_LENGTH}
                </span>
              </div>
              <input
                id="catatan-uji"
                type="text"
                value={catatan}
                maxLength={MAX_CATATAN_LENGTH}
                onChange={(e) => setCatatan(e.target.value)}
                placeholder="Contoh: Uji tulis dan baca dari HP"
                className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-700 focus:border-teal-700"
              />
            </div>

            <button
              type="submit"
              disabled={isWritingFirestore || !catatan.trim()}
              className="w-full inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2.5 rounded-xl bg-teal-700 text-white text-sm font-medium hover:bg-teal-800 transition-colors cursor-pointer disabled:opacity-60"
            >
              {isWritingFirestore ? (
                <>
                  <Loader2
                    className="w-4 h-4 animate-spin shrink-0"
                    aria-hidden="true"
                  />
                  <span>Menyimpan &amp; membaca dari server...</span>
                </>
              ) : (
                <span>Simpan &amp; Baca Ulang Firestore</span>
              )}
            </button>
          </form>

          {firestoreError && (
            <div
              role="alert"
              className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800 flex items-start gap-2.5"
            >
              <AlertCircle
                className="w-4 h-4 text-red-700 shrink-0 mt-0.5"
                aria-hidden="true"
              />
              <span>{firestoreError}</span>
            </div>
          )}

          {lastWritten && (
            <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 space-y-1">
              <div className="flex items-center gap-1.5 font-semibold">
                <CheckCircle2
                  className="w-4 h-4 text-emerald-700 shrink-0"
                  aria-hidden="true"
                />
                <span>Berhasil ditulis &amp; dibaca dari server Firestore</span>
              </div>
              <p className="font-mono text-emerald-800 break-all">
                ID: {lastWritten.id} · {lastWritten.createdAtLabel}
              </p>
            </div>
          )}

          <div className="pt-2 border-t border-slate-100 space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold text-slate-700">
                Riwayat Uji Terbaru (Maks. 5)
              </h3>
              <button
                type="button"
                onClick={() => void loadRecords()}
                disabled={isLoadingRecords}
                className="text-xs font-medium text-teal-700 hover:text-teal-800 min-h-[32px] px-2 cursor-pointer"
              >
                {isLoadingRecords ? 'Memuat...' : 'Muat Ulang'}
              </button>
            </div>

            {isLoadingRecords && records.length === 0 ? (
              <p className="text-xs text-slate-500 py-2">
                Mengambil data uji milik {user.email}...
              </p>
            ) : records.length === 0 ? (
              <p className="text-xs text-slate-500 py-2">
                Belum ada catatan uji tersimpan untuk akun ini.
              </p>
            ) : (
              <ul className="divide-y divide-slate-100">
                {records.map((item) => (
                  <li
                    key={item.id}
                    className="py-2.5 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <p className="text-sm text-slate-900 truncate">
                        {item.catatan}
                      </p>
                      <p className="text-xs text-slate-500 font-mono truncate">
                        {item.createdAtLabel} · {item.id}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleDeleteRecord(item.id)}
                      disabled={deletingId === item.id}
                      aria-label={`Hapus catatan ${item.catatan}`}
                      className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl text-slate-500 hover:text-red-700 hover:bg-red-50 transition-colors cursor-pointer shrink-0"
                    >
                      {deletingId === item.id ? (
                        <Loader2
                          className="w-4 h-4 animate-spin"
                          aria-hidden="true"
                        />
                      ) : (
                        <Trash2 className="w-4 h-4" aria-hidden="true" />
                      )}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>

        {/* Uji 3: Unggah Berkas ke Google Drive */}
        <section className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-1">
              <p className="text-xs font-medium text-slate-500">
                Uji 3 · Penyimpanan Google Drive
              </p>
              <h2 className="text-lg font-semibold text-slate-900">
                Folder Gangsar Jaya &amp; Unggah Berkas
              </h2>
            </div>
            <CloudUpload
              className="w-5 h-5 text-teal-700 shrink-0 mt-0.5"
              aria-hidden="true"
            />
          </div>

          <p className="text-sm text-slate-600 leading-relaxed">
            Menguji akses Google Drive milik{' '}
            <span className="font-medium text-slate-900">{user.email}</span>{' '}
            menggunakan folder tersinkron di Pengaturan (atau{' '}
            <span className="font-mono text-xs">
              Gangsar Jaya/{'{PO, BAST, Nota, SuratJalan}'}
            </span>
            ) dan mengunggah 1 berkas teks uji.
          </p>

          {!hasDriveToken ? (
            <button
              type="button"
              onClick={onSwitchAccount}
              disabled={isSwitchingAccount}
              className="w-full inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2.5 rounded-xl bg-amber-600 text-white text-sm font-medium hover:bg-amber-700 transition-colors cursor-pointer disabled:opacity-60"
            >
              {isSwitchingAccount ? (
                <Loader2
                  className="w-4 h-4 animate-spin shrink-0"
                  aria-hidden="true"
                />
              ) : (
                <RefreshCw className="w-4 h-4 shrink-0" aria-hidden="true" />
              )}
              <span>Sambungkan Ulang Google Drive untuk Unggah</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void handleDriveUploadTest()}
              disabled={isUploadingDrive}
              className="w-full inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2.5 rounded-xl bg-teal-700 text-white text-sm font-medium hover:bg-teal-800 transition-colors cursor-pointer disabled:opacity-60"
            >
              {isUploadingDrive ? (
                <>
                  <Loader2
                    className="w-4 h-4 animate-spin shrink-0"
                    aria-hidden="true"
                  />
                  <span>Memeriksa folder &amp; mengunggah...</span>
                </>
              ) : (
                <>
                  <FolderCheck
                    className="w-4 h-4 shrink-0"
                    aria-hidden="true"
                  />
                  <span>Uji Unggah File ke Folder Drive</span>
                </>
              )}
            </button>
          )}

          {driveError && (
            <div
              role="alert"
              className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800 flex items-start gap-2.5"
            >
              <AlertCircle
                className="w-4 h-4 text-red-700 shrink-0 mt-0.5"
                aria-hidden="true"
              />
              <span>{driveError}</span>
            </div>
          )}

          {driveResult && (
            <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 space-y-2.5 text-xs">
              <div className="flex items-center gap-1.5 font-semibold text-emerald-900">
                <CheckCircle2
                  className="w-4 h-4 text-emerald-700 shrink-0"
                  aria-hidden="true"
                />
                <span>Berkas uji berhasil diunggah ke Google Drive</span>
              </div>
              <div className="space-y-1 font-mono text-emerald-900 break-all">
                <p>Nama Berkas: {driveResult.fileName}</p>
                <p>ID Berkas: {driveResult.fileId}</p>
                <p>
                  Folder Utama: {driveResult.folders.rootName} (
                  {driveResult.folders.rootId})
                </p>
              </div>
              <a
                href={driveResult.webViewLink}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 min-h-[40px] px-3 py-2 rounded-lg bg-white border border-emerald-300 text-emerald-900 font-medium hover:bg-emerald-100 transition-colors"
              >
                <span>Buka Berkas di Google Drive</span>
                <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
              </a>
            </div>
          )}
        </section>

        {/* Uji 4: Publikasi Cloud Run Starter Tier */}
        <section className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-1">
              <p className="text-xs font-medium text-slate-500">
                Uji 4 · Publikasi &amp; Efisiensi Kuota
              </p>
              <h2 className="text-lg font-semibold text-slate-900">
                Kesiapan Cloud Run Starter Tier
              </h2>
            </div>
            <ShieldCheck
              className="w-5 h-5 text-teal-700 shrink-0 mt-0.5"
              aria-hidden="true"
            />
          </div>

          <ul className="divide-y divide-slate-100 text-sm text-slate-700">
            <li className="py-2.5 flex items-start gap-2.5">
              <CheckCircle2
                className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5"
                aria-hidden="true"
              />
              <span>
                Aplikasi berjalan murni sebagai SPA statis di browser tanpa
                layanan berbayar, Gemini API, Cloud SQL, atau Cloud Storage.
              </span>
            </li>
            <li className="py-2.5 flex items-start gap-2.5">
              <CheckCircle2
                className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5"
                aria-hidden="true"
              />
              <span>
                Firestore Security Rules mengisolasi data per akun Google
                terverifikasi (<span className="font-mono text-xs">ownerId</span>)
                dengan batas pembacaan terpaginasi.
              </span>
            </li>
            <li className="py-2.5 flex items-start gap-2.5">
              <CheckCircle2
                className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5"
                aria-hidden="true"
              />
              <span>
                Siap dipublikasikan melalui Cloud Run{' '}
                <strong className="font-semibold text-slate-900">
                  Starter Tier (tanpa aktivasi billing)
                </strong>
                . Jika proyek tidak memenuhi syarat Starter Tier, jangan
                aktifkan billing dan beri tahu pengembang.
              </span>
            </li>
          </ul>
        </section>
      </div>
    </div>
  );
}
