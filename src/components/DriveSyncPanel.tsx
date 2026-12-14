import { useCallback, useEffect, useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  AlertCircle,
  CheckCircle2,
  ExternalLink,
  FolderCheck,
  FolderPlus,
  FolderSync,
  HardDrive,
  Loader2,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import {
  clearDriveFolderCache,
  createDriveFolderManual,
  type DriveFolderItem,
  extractDriveFolderId,
  hydrateDriveFolderCache,
  inspectAndSyncDriveFolders,
  listUserDriveFolders,
  type SubfolderSlotKey,
} from '../lib/drive';
import {
  deleteDriveFolderConfig,
  saveDriveFolderConfig,
} from '../lib/driveConfig';
import { formatReadableError } from '../lib/format';
import type { DriveFolderConfig } from '../types/gangsar';

interface DriveSyncPanelProps {
  user: User;
  driveToken: string | null;
  driveConfig: DriveFolderConfig | null;
  onDriveConfigUpdated: (updated: DriveFolderConfig | null) => void;
  onSwitchAccount: () => Promise<void>;
  isSwitchingAccount: boolean;
}

const SLOT_LABELS: Array<{
  key: SubfolderSlotKey;
  idField: 'poId' | 'bastId' | 'notaId' | 'suratJalanId';
  nameField: 'poName' | 'bastName' | 'notaName' | 'suratJalanName';
  title: string;
  defaultFolderName: 'PO' | 'BAST' | 'Nota' | 'SuratJalan';
  description: string;
}> = [
  {
    key: 'po',
    idField: 'poId',
    nameField: 'poName',
    title: 'Folder Dokumen PO',
    defaultFolderName: 'PO',
    description: 'Menyimpan file PDF PO / Surat Pesanan hasil unggahan transaksi.',
  },
  {
    key: 'bast',
    idField: 'bastId',
    nameField: 'bastName',
    title: 'Folder Dokumen BAST',
    defaultFolderName: 'BAST',
    description: 'Menyimpan PDF BAST asli maupun BAST terbitan Gangsar Jaya.',
  },
  {
    key: 'nota',
    idField: 'notaId',
    nameField: 'notaName',
    title: 'Folder Nota Penjualan',
    defaultFolderName: 'Nota',
    description: 'Menyimpan PDF Nota Penjualan yang diarsipkan ke Drive.',
  },
  {
    key: 'suratJalan',
    idField: 'suratJalanId',
    nameField: 'suratJalanName',
    title: 'Folder Surat Jalan',
    defaultFolderName: 'SuratJalan',
    description: 'Menyimpan PDF Surat Jalan yang diarsipkan ke Drive.',
  },
];

function formatSyncedTimestamp(iso: string): string {
  if (!iso) return '-';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso;
  return dt.toLocaleString('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function DriveSyncPanel({
  user,
  driveToken,
  driveConfig,
  onDriveConfigUpdated,
  onSwitchAccount,
  isSwitchingAccount,
}: DriveSyncPanelProps) {
  const [driveFolders, setDriveFolders] = useState<DriveFolderItem[]>([]);
  const [childFolders, setChildFolders] = useState<DriveFolderItem[]>([]);
  const [folderSearch, setFolderSearch] = useState('');
  const [selectedRootInput, setSelectedRootInput] = useState(
    driveConfig?.rootId ?? '',
  );
  const [slotOverrides, setSlotOverrides] = useState<
    Record<SubfolderSlotKey, string>
  >({
    po: driveConfig?.poId ?? '',
    bast: driveConfig?.bastId ?? '',
    nota: driveConfig?.notaId ?? '',
    suratJalan: driveConfig?.suratJalanId ?? '',
  });

  const [showCreateFolder, setShowCreateFolder] = useState(false);
  const [newFolderName, setNewFolderName] = useState('Gangsar Jaya');
  const [isCreatingFolder, setIsCreatingFolder] = useState(false);

  const [isLoadingFolders, setIsLoadingFolders] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [isResetting, setIsResetting] = useState(false);
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);

  const [missingSubfolders, setMissingSubfolders] = useState<
    Array<'PO' | 'BAST' | 'Nota' | 'SuratJalan'>
  >([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  useEffect(() => {
    setSelectedRootInput(driveConfig?.rootId ?? '');
    setSlotOverrides({
      po: driveConfig?.poId ?? '',
      bast: driveConfig?.bastId ?? '',
      nota: driveConfig?.notaId ?? '',
      suratJalan: driveConfig?.suratJalanId ?? '',
    });
  }, [driveConfig]);

  const loadFoldersFromDrive = useCallback(async () => {
    if (!driveToken) return;
    setIsLoadingFolders(true);
    setErrorMsg(null);
    try {
      const list = await listUserDriveFolders(driveToken, { pageSize: 60 });
      setDriveFolders(list);
      if (driveConfig?.rootId) {
        const children = await listUserDriveFolders(driveToken, {
          parentId: driveConfig.rootId,
          pageSize: 60,
        });
        setChildFolders(children);
      }
    } catch (err) {
      setErrorMsg(formatReadableError(err));
    } finally {
      setIsLoadingFolders(false);
    }
  }, [driveToken, driveConfig?.rootId]);

  useEffect(() => {
    if (driveToken) {
      void loadFoldersFromDrive();
    }
  }, [driveToken, loadFoldersFromDrive]);

  const filteredRootFolders = useMemo(() => {
    const q = folderSearch.trim().toLowerCase();
    if (!q) return driveFolders;
    return driveFolders.filter(
      (f) =>
        f.name.toLowerCase().includes(q) || f.id.toLowerCase().includes(q),
    );
  }, [driveFolders, folderSearch]);

  const selectableSubfolderOptions = useMemo(() => {
    const map = new Map<string, DriveFolderItem>();
    for (const c of childFolders) {
      map.set(c.id, c);
    }
    for (const f of driveFolders) {
      if (!map.has(f.id)) {
        map.set(f.id, f);
      }
    }
    return Array.from(map.values());
  }, [childFolders, driveFolders]);

  const runSync = async (options: {
    rootIdOrUrl?: string;
    createMissingSubfolders?: boolean;
    useSlotOverrides?: boolean;
  }) => {
    if (!driveToken) {
      setErrorMsg(
        'Sambungkan Google Drive terlebih dahulu sebelum melakukan sinkronisasi folder.',
      );
      return;
    }

    setIsSyncing(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const targetRoot =
        options.rootIdOrUrl !== undefined
          ? options.rootIdOrUrl
          : selectedRootInput;
      const customSlotIds = options.useSlotOverrides
        ? {
            po: slotOverrides.po || undefined,
            bast: slotOverrides.bast || undefined,
            nota: slotOverrides.nota || undefined,
            suratJalan: slotOverrides.suratJalan || undefined,
          }
        : undefined;

      const inspection = await inspectAndSyncDriveFolders(driveToken, {
        rootFolderIdOrUrl: targetRoot,
        customSlotIds,
        createMissingSubfolders: options.createMissingSubfolders,
      });

      const saved = await saveDriveFolderConfig(user.uid, {
        ...inspection.folders,
        lastSyncedAt: inspection.verifiedAt,
      });

      clearDriveFolderCache();
      hydrateDriveFolderCache(user.uid, saved);
      onDriveConfigUpdated(saved);
      setChildFolders(inspection.childFolders);
      setMissingSubfolders(inspection.missingSubfolders);
      setSelectedRootInput(saved.rootId);
      setSlotOverrides({
        po: saved.poId,
        bast: saved.bastId,
        nota: saved.notaId,
        suratJalan: saved.suratJalanId,
      });

      // Muat ulang daftar folder jika ada folder baru dibuat
      const updatedList = await listUserDriveFolders(driveToken, {
        pageSize: 60,
      });
      setDriveFolders(updatedList);

      if (inspection.missingSubfolders.length > 0) {
        setSuccessMsg(
          `Folder utama "${saved.rootName}" berhasil disinkronkan. Subfolder berikut belum ditemukan di dalamnya: ${inspection.missingSubfolders.join(', ')}. Anda bisa membuatnya di Google Drive lalu sinkronkan ulang, pilih folder lain per jenis, atau klik "Buat Subfolder yang Belum Ada".`,
        );
      } else {
        setSuccessMsg(
          `Sinkronisasi berhasil! Folder "${saved.rootName}" beserta seluruh subfolder (PO, BAST, Nota, SuratJalan) siap digunakan untuk unggah transaksi.`,
        );
      }
    } catch (err) {
      setErrorMsg(formatReadableError(err));
    } finally {
      setIsSyncing(false);
    }
  };

  const handleCreateRootFolder = async () => {
    if (!driveToken) return;
    setIsCreatingFolder(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const created = await createDriveFolderManual(driveToken, newFolderName);
      setSelectedRootInput(created.id);
      setShowCreateFolder(false);
      await runSync({
        rootIdOrUrl: created.id,
        createMissingSubfolders: true,
        useSlotOverrides: false,
      });
    } catch (err) {
      setErrorMsg(formatReadableError(err));
    } finally {
      setIsCreatingFolder(false);
    }
  };

  const handleConfirmReset = async () => {
    setIsResetting(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      await deleteDriveFolderConfig(user.uid);
      clearDriveFolderCache();
      onDriveConfigUpdated(null);
      setSelectedRootInput('');
      setSlotOverrides({ po: '', bast: '', nota: '', suratJalan: '' });
      setMissingSubfolders([]);
      setChildFolders([]);
      setConfirmResetOpen(false);
      setSuccessMsg(
        'Pemetaan folder di aplikasi telah direset (folder di Google Drive Anda tetap aman dan tidak terhapus).',
      );
    } catch (err) {
      setErrorMsg(formatReadableError(err));
    } finally {
      setIsResetting(false);
    }
  };

  const parsedInputRootId = extractDriveFolderId(selectedRootInput);

  return (
    <section className="surface-panel p-5 sm:p-7 space-y-5">
      {/* Tajuk & Aksi Buka Google Drive */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-4 border-b border-slate-100">
        <div className="flex items-start gap-2.5">
          <FolderSync
            className="w-5 h-5 text-teal-700 shrink-0 mt-0.5"
            aria-hidden="true"
          />
          <div>
            <h2 className="text-lg font-semibold text-slate-900">
              Folder &amp; Sinkronisasi Google Drive
            </h2>
            <p className="text-xs text-slate-600 mt-0.5">
              Akun Google aktif:{' '}
              <span className="font-mono text-slate-800">{user.email}</span>
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <a
            href="https://drive.google.com/drive/my-drive"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center justify-center gap-1.5 min-h-[42px] px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-800 hover:bg-slate-50 transition-colors whitespace-nowrap"
          >
            <HardDrive className="w-4 h-4 text-teal-700" aria-hidden="true" />
            <span>Buka Google Drive</span>
            <ExternalLink className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
          </a>

          <button
            type="button"
            onClick={() => void onSwitchAccount()}
            disabled={isSwitchingAccount}
            className="inline-flex items-center justify-center gap-1.5 min-h-[42px] px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-800 hover:bg-slate-50 transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap"
          >
            {isSwitchingAccount ? (
              <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
            ) : (
              <RefreshCw className="w-4 h-4" aria-hidden="true" />
            )}
            <span>{driveToken ? 'Ganti Akun Drive' : 'Sambungkan Drive'}</span>
          </button>
        </div>
      </div>

      {/* Panduan 3 Langkah */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <div className="p-3.5 rounded-xl bg-[#F7FAF9] border border-slate-200/80 space-y-1">
          <p className="text-xs font-mono font-semibold text-teal-800">
            01 · Buat Folder di Drive
          </p>
          <p className="text-xs text-slate-600 leading-relaxed">
            Klik <strong>Buka Google Drive</strong> lalu buat folder sendiri
            secara manual (mis. <span className="font-mono">Gangsar Jaya</span>{' '}
            dan subfolder{' '}
            <span className="font-mono">PO, BAST, Nota, SuratJalan</span>).
          </p>
        </div>
        <div className="p-3.5 rounded-xl bg-[#F7FAF9] border border-slate-200/80 space-y-1">
          <p className="text-xs font-mono font-semibold text-teal-800">
            02 · Pilih &amp; Sinkronkan
          </p>
          <p className="text-xs text-slate-600 leading-relaxed">
            Pilih folder dari daftar Drive Anda atau tempel tautan folder, lalu
            tekan <strong>Sinkronkan Folder</strong>.
          </p>
        </div>
        <div className="p-3.5 rounded-xl bg-[#F7FAF9] border border-slate-200/80 space-y-1">
          <p className="text-xs font-mono font-semibold text-teal-800">
            03 · Siap Unggah Transaksi
          </p>
          <p className="text-xs text-slate-600 leading-relaxed">
            Unggahan PDF PO, BAST, Nota, Surat Jalan, dan Laporan Penjualan
            langsung masuk ke folder tersinkron tersebut.
          </p>
        </div>
      </div>

      {errorMsg && (
        <div
          role="alert"
          className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800 flex items-start gap-2.5"
        >
          <AlertCircle
            className="w-4 h-4 text-red-700 shrink-0 mt-0.5"
            aria-hidden="true"
          />
          <span>{errorMsg}</span>
        </div>
      )}

      {successMsg && (
        <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 flex items-start gap-2.5">
          <CheckCircle2
            className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5"
            aria-hidden="true"
          />
          <span>{successMsg}</span>
        </div>
      )}

      {!driveToken ? (
        <div className="p-5 rounded-2xl bg-amber-50/70 border border-amber-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="space-y-1">
            <p className="text-sm font-semibold text-amber-950">
              Sesi Google Drive belum aktif di browser ini
            </p>
            <p className="text-xs text-amber-900 leading-relaxed">
              Sambungkan Google Drive untuk membaca daftar folder yang sudah
              Anda buat secara manual di Drive dan menyinkronkannya.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void onSwitchAccount()}
            disabled={isSwitchingAccount}
            className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2 rounded-xl bg-amber-700 text-white text-xs font-semibold hover:bg-amber-800 cursor-pointer disabled:opacity-60 whitespace-nowrap shrink-0"
          >
            {isSwitchingAccount ? (
              <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
            ) : (
              <RefreshCw className="w-4 h-4" aria-hidden="true" />
            )}
            <span>Sambungkan Google Drive</span>
          </button>
        </div>
      ) : (
        <div className="space-y-5">
          {/* Pemilih Folder Utama + Input Link/ID Manual */}
          <div className="p-4 sm:p-5 rounded-2xl border border-slate-200 bg-white space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  Pilih Folder Utama dari Google Drive
                </h3>
                <p className="text-xs text-slate-500">
                  Buat folder secara manual di Drive lalu muat ulang daftar, atau
                  tempel tautan folder Drive di bawah.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowCreateFolder((v) => !v)}
                  className="inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-300 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer whitespace-nowrap"
                >
                  <FolderPlus className="w-3.5 h-3.5 text-teal-700" aria-hidden="true" />
                  <span>Buat Folder Baru</span>
                </button>
                <button
                  type="button"
                  onClick={() => void loadFoldersFromDrive()}
                  disabled={isLoadingFolders}
                  className="inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-800 hover:bg-slate-50 cursor-pointer disabled:opacity-60 whitespace-nowrap"
                >
                  <RefreshCw
                    className={`w-3.5 h-3.5 ${isLoadingFolders ? 'animate-spin' : ''}`}
                    aria-hidden="true"
                  />
                  <span>Muat Ulang Folder Drive</span>
                </button>
              </div>
            </div>

            {showCreateFolder && (
              <div className="p-3.5 rounded-xl bg-[#F7FAF9] border border-slate-200 flex flex-col sm:flex-row sm:items-center gap-2.5">
                <input
                  type="text"
                  maxLength={120}
                  value={newFolderName}
                  onChange={(e) => setNewFolderName(e.target.value)}
                  placeholder="Nama folder baru di Google Drive..."
                  className="flex-1 min-h-[42px] px-3 py-1.5 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-700"
                />
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleCreateRootFolder()}
                    disabled={isCreatingFolder || !newFolderName.trim()}
                    className="inline-flex items-center justify-center gap-1.5 min-h-[42px] px-4 py-2 rounded-xl bg-teal-700 text-white text-xs font-semibold hover:bg-teal-800 cursor-pointer disabled:opacity-60 whitespace-nowrap"
                  >
                    {isCreatingFolder && (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                    )}
                    <span>Buat &amp; Sinkronkan</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowCreateFolder(false)}
                    className="min-h-[42px] px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs text-slate-700 cursor-pointer"
                  >
                    Batal
                  </button>
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-end">
              <div className="lg:col-span-4 space-y-1">
                <label
                  htmlFor="drive-folder-search"
                  className="block text-xs font-medium text-slate-700"
                >
                  Cari Daftar Folder Drive
                </label>
                <input
                  id="drive-folder-search"
                  type="search"
                  value={folderSearch}
                  onChange={(e) => setFolderSearch(e.target.value)}
                  placeholder="Ketik nama folder..."
                  className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-700"
                />
              </div>

              <div className="lg:col-span-5 space-y-1">
                <label
                  htmlFor="drive-root-select"
                  className="block text-xs font-medium text-slate-700"
                >
                  Pilih dari Folder Google Drive Anda ({filteredRootFolders.length})
                </label>
                <select
                  id="drive-root-select"
                  value={
                    driveFolders.some((f) => f.id === parsedInputRootId)
                      ? parsedInputRootId
                      : ''
                  }
                  onChange={(e) => setSelectedRootInput(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-700"
                >
                  <option value="">
                    {isLoadingFolders
                      ? 'Memuat daftar folder Drive...'
                      : '-- Pilih folder dari Google Drive --'}
                  </option>
                  {filteredRootFolders.map((folder) => (
                    <option key={folder.id} value={folder.id}>
                      {folder.name} ({folder.id.slice(0, 10)}…)
                    </option>
                  ))}
                </select>
              </div>

              <div className="lg:col-span-3">
                <button
                  type="button"
                  onClick={() =>
                    void runSync({
                      rootIdOrUrl: selectedRootInput,
                      createMissingSubfolders: false,
                      useSlotOverrides: false,
                    })
                  }
                  disabled={isSyncing}
                  className="w-full inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2 rounded-xl bg-teal-700 text-white text-xs font-semibold hover:bg-teal-800 cursor-pointer disabled:opacity-60 whitespace-nowrap"
                >
                  {isSyncing ? (
                    <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <FolderCheck className="w-4 h-4" aria-hidden="true" />
                  )}
                  <span>
                    {selectedRootInput.trim()
                      ? 'Sinkronkan Folder'
                      : 'Cari & Sinkronkan "Gangsar Jaya"'}
                  </span>
                </button>
              </div>
            </div>

            <div className="space-y-1">
              <label
                htmlFor="drive-root-url"
                className="block text-xs font-medium text-slate-600"
              >
                Atau tempel URL / ID Folder Google Drive secara langsung
              </label>
              <input
                id="drive-root-url"
                type="text"
                value={selectedRootInput}
                onChange={(e) => setSelectedRootInput(e.target.value)}
                placeholder="https://drive.google.com/drive/folders/1AbCdEf... atau 1AbCdEf..."
                className="w-full min-h-[42px] px-3.5 py-2 rounded-xl border border-slate-200 bg-[#F7FAF9] font-mono text-xs text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-teal-700"
              />
            </div>
          </div>

          {/* Status Folder Tersinkron & Pemetaan Subfolder */}
          {driveConfig ? (
            <div className="p-4 sm:p-5 rounded-2xl bg-[#F7FAF9] border border-teal-200/80 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-3 border-b border-slate-200/80">
                <div className="space-y-0.5">
                  <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                    <CheckCircle2
                      className="w-4 h-4 text-emerald-700 shrink-0"
                      aria-hidden="true"
                    />
                    <span>Folder Utama Aktif: {driveConfig.rootName}</span>
                  </div>
                  <p className="text-xs font-mono text-slate-500 break-all">
                    ID: {driveConfig.rootId} · Sinkron terakhir:{' '}
                    {formatSyncedTimestamp(driveConfig.lastSyncedAt)}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <a
                    href={`https://drive.google.com/drive/folders/${encodeURIComponent(
                      driveConfig.rootId,
                    )}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-300 bg-white text-xs font-medium text-slate-800 hover:bg-slate-50 whitespace-nowrap"
                  >
                    <span>Buka Folder di Drive</span>
                    <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                  </a>

                  {missingSubfolders.length > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        void runSync({
                          rootIdOrUrl: driveConfig.rootId,
                          createMissingSubfolders: true,
                          useSlotOverrides: true,
                        })
                      }
                      disabled={isSyncing}
                      className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 py-1.5 rounded-xl bg-amber-700 text-white text-xs font-semibold hover:bg-amber-800 cursor-pointer disabled:opacity-60 whitespace-nowrap"
                    >
                      {isSyncing ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <FolderPlus className="w-3.5 h-3.5" />
                      )}
                      <span>Buat Subfolder yang Belum Ada</span>
                    </button>
                  )}
                </div>
              </div>

              {/* 4 Subfolder Mapping */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {SLOT_LABELS.map((slot) => {
                  const currentId = driveConfig[slot.idField];
                  const currentName = driveConfig[slot.nameField];
                  const overrideVal = slotOverrides[slot.key];

                  return (
                    <div
                      key={slot.key}
                      className="p-3.5 rounded-xl bg-white border border-slate-200 space-y-2"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="text-xs font-semibold text-slate-900">
                            {slot.title}
                          </p>
                          <p className="text-[11px] text-slate-500">
                            {slot.description}
                          </p>
                        </div>
                        {currentId ? (
                          <a
                            href={`https://drive.google.com/drive/folders/${encodeURIComponent(
                              currentId,
                            )}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-[11px] font-semibold text-teal-700 hover:text-teal-900 whitespace-nowrap shrink-0"
                          >
                            <span>{currentName || slot.defaultFolderName}</span>
                            <ExternalLink className="w-3 h-3" aria-hidden="true" />
                          </a>
                        ) : (
                          <span className="text-[11px] font-medium text-amber-700 whitespace-nowrap shrink-0">
                            Belum dipetakan
                          </span>
                        )}
                      </div>

                      <select
                        aria-label={`Pilih folder untuk ${slot.title}`}
                        value={overrideVal}
                        onChange={(e) =>
                          setSlotOverrides((prev) => ({
                            ...prev,
                            [slot.key]: e.target.value,
                          }))
                        }
                        className="w-full min-h-[40px] px-3 py-1.5 rounded-lg border border-slate-200 bg-[#F7FAF9] text-xs text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-teal-700"
                      >
                        <option value="">
                          -- Otomatis cari/buat "{slot.defaultFolderName}" --
                        </option>
                        {selectableSubfolderOptions.map((folder) => (
                          <option key={folder.id} value={folder.id}>
                            {folder.name} ({folder.id.slice(0, 8)}…)
                          </option>
                        ))}
                      </select>
                    </div>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <button
                  type="button"
                  onClick={() => setConfirmResetOpen(true)}
                  className="inline-flex items-center gap-1.5 min-h-[40px] px-3 py-1.5 rounded-xl border border-red-200 bg-white text-xs font-medium text-red-700 hover:bg-red-50 cursor-pointer whitespace-nowrap"
                >
                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Reset Pemetaan Folder</span>
                </button>

                <button
                  type="button"
                  onClick={() =>
                    void runSync({
                      rootIdOrUrl: driveConfig.rootId,
                      createMissingSubfolders: false,
                      useSlotOverrides: true,
                    })
                  }
                  disabled={isSyncing}
                  className="inline-flex items-center gap-1.5 min-h-[42px] px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 cursor-pointer disabled:opacity-60 whitespace-nowrap"
                >
                  {isSyncing ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <FolderSync className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                  <span>Simpan &amp; Sinkronkan Ulang</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="p-4 rounded-xl bg-[#F7FAF9] border border-slate-200 text-xs text-slate-600 leading-relaxed">
              Belum ada folder Google Drive yang disinkronkan secara manual.
              Pilih folder dari daftar di atas lalu tekan{' '}
              <strong>Sinkronkan Folder</strong>, atau aplikasi akan otomatis
              mencari/membuat folder <span className="font-mono">Gangsar Jaya</span>{' '}
              saat pertama kali Anda mengunggah dokumen.
            </div>
          )}
        </div>
      )}

      {/* Modal Konfirmasi Reset Pemetaan */}
      {confirmResetOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="reset-drive-title"
          className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div className="w-full max-w-md surface-panel shadow-2xl p-6 space-y-4">
            <h3
              id="reset-drive-title"
              className="text-base font-bold text-slate-900"
            >
              Reset Pemetaan Folder Drive?
            </h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              Tindakan ini hanya menghapus tautan folder tersimpan di pengaturan
              aplikasi agar Anda dapat memilih folder baru. Folder dan file di
              Google Drive Anda <strong>tidak akan terhapus</strong>.
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmResetOpen(false)}
                disabled={isResetting}
                className="min-h-[40px] px-4 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmReset()}
                disabled={isResetting}
                className="inline-flex items-center gap-1.5 min-h-[40px] px-4 py-2 rounded-xl bg-red-700 text-white text-xs font-semibold hover:bg-red-800 cursor-pointer disabled:opacity-60"
              >
                {isResetting && (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                )}
                <span>Ya, Reset Pemetaan</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
