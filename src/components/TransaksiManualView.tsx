import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type FormEvent,
} from 'react';
import type { DocumentData, QueryDocumentSnapshot } from 'firebase/firestore';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  FileText,
  Loader2,
  Plus,
  Printer,
  Receipt,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  formatReadableError,
  formatRupiah,
  formatTanggalId,
  getTodayIsoDate,
  makeTxRequestId,
  parseIntegerInput,
} from '../lib/format';
import {
  type BarangInput,
  createBarang,
  createLembaga,
  type LembagaInput,
} from '../lib/masterData';
import {
  createManualTransaction,
  type DeleteTransaksiResult,
  deleteTransaksiAndResequence,
  getDokumenForTransaksi,
  listTransaksiPaginated,
} from '../lib/transaksiManual';
import type {
  Barang,
  DokumenRecord,
  DriveFolderConfig,
  Lembaga,
  ProfilUsaha,
  Transaksi,
} from '../types/gangsar';
import { CetakDokumenModal } from './CetakDokumenModal';
import { UploadDokumenView } from './UploadDokumenView';

interface TransaksiManualViewProps {
  ownerId: string;
  driveToken: string | null;
  driveConfig?: DriveFolderConfig | null;
  profilUsaha: ProfilUsaha;
  lembagaList: Lembaga[];
  barangList: Barang[];
  onMasterChanged: () => Promise<void>;
  onSwitchAccount: () => Promise<void>;
  isSwitchingAccount: boolean;
}

interface LineItemState {
  rowKey: string;
  barangId: string;
  qtyDiterima: number;
  qtyDitagih: number;
  hargaSatuan: number;
}

function createEmptyRow(): LineItemState {
  return {
    rowKey: `row_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    barangId: '',
    qtyDiterima: 1,
    qtyDitagih: 1,
    hargaSatuan: 0,
  };
}

const EMPTY_LEMBAGA_QUICK: LembagaInput = {
  nama: '',
  penanggungJawab: '',
  alamat: '',
  noHp: '',
  npsn: '',
  npwp: '',
};

const EMPTY_BARANG_QUICK: BarangInput = {
  nama: '',
  satuan: '',
  kategori: '',
  hargaDefault: 0,
};

export function TransaksiManualView({
  ownerId,
  driveToken,
  driveConfig,
  profilUsaha,
  lembagaList,
  barangList,
  onMasterChanged,
  onSwitchAccount,
  isSwitchingAccount,
}: TransaksiManualViewProps) {
  const [inputMode, setInputMode] = useState<'upload' | 'manual'>('upload');

  const activeLembaga = useMemo(
    () => lembagaList.filter((l) => l.aktif),
    [lembagaList],
  );
  const activeBarang = useMemo(
    () => barangList.filter((b) => b.aktif),
    [barangList],
  );

  const [requestId, setRequestId] = useState<string>(() =>
    makeTxRequestId(ownerId),
  );
  const [selectedLembagaId, setSelectedLembagaId] = useState<string>('');
  const [lembagaFilter, setLembagaFilter] = useState<string>('');
  const [tanggalBast, setTanggalBast] = useState<string>(getTodayIsoDate);
  const [rows, setRows] = useState<LineItemState[]>([createEmptyRow()]);

  // Quick-add Lembaga inline
  const [showQuickLembaga, setShowQuickLembaga] = useState(false);
  const [quickLembaga, setQuickLembaga] = useState<LembagaInput>(
    EMPTY_LEMBAGA_QUICK,
  );
  const [isSavingQuickLembaga, setIsSavingQuickLembaga] = useState(false);
  const [quickLembagaError, setQuickLembagaError] = useState<string | null>(
    null,
  );

  // Quick-add Barang inline (terikat ke baris yang memicu)
  const [quickBarangRowKey, setQuickBarangRowKey] = useState<string | null>(
    null,
  );
  const [quickBarang, setQuickBarang] =
    useState<BarangInput>(EMPTY_BARANG_QUICK);
  const [isSavingQuickBarang, setIsSavingQuickBarang] = useState(false);
  const [quickBarangError, setQuickBarangError] = useState<string | null>(null);

  // Submit state
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [lastCreatedTx, setLastCreatedTx] = useState<Transaksi | null>(null);

  // Paginated history
  const [txHistory, setTxHistory] = useState<Transaksi[]>([]);
  const [txCursor, setTxCursor] =
    useState<QueryDocumentSnapshot<DocumentData> | null>(null);
  const [hasMoreTx, setHasMoreTx] = useState(false);
  const [isLoadingHistory, setIsLoadingHistory] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);

  // Expanded transaction detail
  const [expandedTxId, setExpandedTxId] = useState<string | null>(null);
  const [docsByTxId, setDocsByTxId] = useState<Record<string, DokumenRecord[]>>(
    {},
  );
  const [loadingDocsId, setLoadingDocsId] = useState<string | null>(null);

  // Delete transaction & re-sequence Nota state
  const [deleteCandidate, setDeleteCandidate] = useState<Transaksi | null>(
    null,
  );
  const [deleteConfirmed, setDeleteConfirmed] = useState(false);
  const [isDeletingTx, setIsDeletingTx] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deleteSuccessInfo, setDeleteSuccessInfo] =
    useState<DeleteTransaksiResult | null>(null);

  // Print / PDF modal state
  const [printCandidate, setPrintCandidate] = useState<Transaksi | null>(null);

  const loadInitialHistory = useCallback(async () => {
    setIsLoadingHistory(true);
    setHistoryError(null);
    try {
      const res = await listTransaksiPaginated(ownerId, 12);
      setTxHistory(res.items);
      setTxCursor(res.lastDoc);
      setHasMoreTx(res.hasMore);
    } catch (err) {
      setHistoryError(formatReadableError(err));
    } finally {
      setIsLoadingHistory(false);
    }
  }, [ownerId]);

  useEffect(() => {
    setRequestId(makeTxRequestId(ownerId));
  }, [ownerId]);

  useEffect(() => {
    void loadInitialHistory();
  }, [loadInitialHistory]);

  const handleLoadMoreHistory = async () => {
    if (!txCursor || isLoadingHistory) return;
    setIsLoadingHistory(true);
    setHistoryError(null);
    try {
      const res = await listTransaksiPaginated(ownerId, 12, txCursor);
      setTxHistory((prev) => [...prev, ...res.items]);
      setTxCursor(res.lastDoc);
      setHasMoreTx(res.hasMore);
    } catch (err) {
      setHistoryError(formatReadableError(err));
    } finally {
      setIsLoadingHistory(false);
    }
  };

  const filteredLembagaOptions = useMemo(() => {
    const q = lembagaFilter.trim().toLowerCase();
    if (!q) return activeLembaga;
    return activeLembaga.filter(
      (l) =>
        l.nama.toLowerCase().includes(q) ||
        l.penanggungJawab.toLowerCase().includes(q) ||
        l.npsn.toLowerCase().includes(q),
    );
  }, [activeLembaga, lembagaFilter]);

  const selectedLembagaObj = useMemo(
    () => activeLembaga.find((l) => l.id === selectedLembagaId) ?? null,
    [activeLembaga, selectedLembagaId],
  );

  const barangById = useMemo(() => {
    const map = new Map<string, Barang>();
    for (const b of barangList) {
      map.set(b.id, b);
    }
    return map;
  }, [barangList]);

  const computedTotals = useMemo(() => {
    let bruto = 0;
    let totalBast = 0;
    let hasInvalidQty = false;
    let hasBedaQty = false;

    for (const row of rows) {
      if (row.qtyDitagih > row.qtyDiterima) {
        hasInvalidQty = true;
      }
      if (row.qtyDitagih < row.qtyDiterima) {
        hasBedaQty = true;
      }
      bruto += Math.max(0, row.qtyDitagih) * Math.max(0, row.hargaSatuan);
      totalBast += Math.max(0, row.qtyDiterima) * Math.max(0, row.hargaSatuan);
    }

    return { bruto, totalBast, hasInvalidQty, hasBedaQty };
  }, [rows]);

  const handleSaveQuickLembaga = async () => {
    setIsSavingQuickLembaga(true);
    setQuickLembagaError(null);
    try {
      const created = await createLembaga(ownerId, quickLembaga, lembagaList);
      await onMasterChanged();
      setSelectedLembagaId(created.id);
      setLembagaFilter('');
      setQuickLembaga(EMPTY_LEMBAGA_QUICK);
      setShowQuickLembaga(false);
    } catch (err) {
      setQuickLembagaError(formatReadableError(err));
    } finally {
      setIsSavingQuickLembaga(false);
    }
  };

  const handleSaveQuickBarang = async () => {
    if (!quickBarangRowKey) return;
    setIsSavingQuickBarang(true);
    setQuickBarangError(null);
    try {
      const created = await createBarang(ownerId, quickBarang, barangList);
      await onMasterChanged();
      setRows((prev) =>
        prev.map((row) =>
          row.rowKey === quickBarangRowKey
            ? {
                ...row,
                barangId: created.id,
                hargaSatuan:
                  created.hargaDefault > 0
                    ? created.hargaDefault
                    : row.hargaSatuan,
              }
            : row,
        ),
      );
      setQuickBarang(EMPTY_BARANG_QUICK);
      setQuickBarangRowKey(null);
    } catch (err) {
      setQuickBarangError(formatReadableError(err));
    } finally {
      setIsSavingQuickBarang(false);
    }
  };

  const handleSelectBarang = (rowKey: string, barangId: string) => {
    const found = barangById.get(barangId);
    setRows((prev) =>
      prev.map((row) =>
        row.rowKey === rowKey
          ? {
              ...row,
              barangId,
              hargaSatuan:
                found && found.hargaDefault > 0
                  ? found.hargaDefault
                  : row.hargaSatuan,
            }
          : row,
      ),
    );
  };

  const updateRowField = (
    rowKey: string,
    patch: Partial<Pick<LineItemState, 'qtyDiterima' | 'qtyDitagih' | 'hargaSatuan'>>,
  ) => {
    setRows((prev) =>
      prev.map((row) => (row.rowKey === rowKey ? { ...row, ...patch } : row)),
    );
  };

  const handleSubmitTransaksi = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (!selectedLembagaId) {
      setFormError(
        'Pilih lembaga terlebih dahulu atau gunakan tombol Input Lembaga Baru.',
      );
      return;
    }
    if (computedTotals.hasInvalidQty) {
      setFormError(
        'Periksa kembali baris barang: Qty ditagih tidak boleh melebihi Qty diterima baik.',
      );
      return;
    }

    const preparedItems = rows.map((row) => {
      const barang = barangById.get(row.barangId);
      return {
        barangId: row.barangId,
        namaBarang: barang?.nama ?? '',
        satuan: barang?.satuan ?? '',
        kategori: barang?.kategori ?? '',
        qtyDiterima: row.qtyDiterima,
        qtyDitagih: row.qtyDitagih,
        hargaSatuan: row.hargaSatuan,
      };
    });

    setIsSubmitting(true);
    try {
      const created = await createManualTransaction(ownerId, {
        requestId,
        lembagaId: selectedLembagaId,
        tanggalBast,
        items: preparedItems,
      });
      setLastCreatedTx(created);
      // Reset formulir & buat requestId baru hanya setelah simpan berhasil
      setRequestId(makeTxRequestId(ownerId));
      setRows([createEmptyRow()]);
      await loadInitialHistory();
    } catch (err) {
      setFormError(formatReadableError(err));
    } finally {
      setIsSubmitting(false);
    }
  };

  const openDeleteModal = (tx: Transaksi) => {
    setDeleteCandidate(tx);
    setDeleteConfirmed(false);
    setDeleteError(null);
  };

  const closeDeleteModal = () => {
    if (isDeletingTx) return;
    setDeleteCandidate(null);
    setDeleteConfirmed(false);
    setDeleteError(null);
  };

  const handleConfirmDeleteTx = async () => {
    if (!deleteCandidate || !deleteConfirmed || isDeletingTx) return;
    setIsDeletingTx(true);
    setDeleteError(null);
    try {
      const res = await deleteTransaksiAndResequence(
        ownerId,
        deleteCandidate.id,
      );
      if (lastCreatedTx?.id === deleteCandidate.id) {
        setLastCreatedTx(null);
      }
      if (expandedTxId === deleteCandidate.id) {
        setExpandedTxId(null);
      }
      setDocsByTxId({});
      setDeleteSuccessInfo(res);
      setDeleteCandidate(null);
      setDeleteConfirmed(false);
      await loadInitialHistory();
    } catch (err) {
      setDeleteError(formatReadableError(err));
    } finally {
      setIsDeletingTx(false);
    }
  };

  const handleToggleExpandTx = async (txId: string) => {
    if (expandedTxId === txId) {
      setExpandedTxId(null);
      return;
    }
    setExpandedTxId(txId);
    if (!docsByTxId[txId]) {
      setLoadingDocsId(txId);
      try {
        const docs = await getDokumenForTransaksi(txId);
        setDocsByTxId((prev) => ({ ...prev, [txId]: docs }));
      } catch (err) {
        setHistoryError(formatReadableError(err));
      } finally {
        setLoadingDocsId(null);
      }
    }
  };

  return (
    <div className="space-y-7">
      {/* Pilihan Jenis Input Transaksi */}
      <div className="surface-panel p-1.5 grid grid-cols-1 sm:grid-cols-2 gap-1.5">
        <button
          type="button"
          onClick={() => setInputMode('upload')}
          className={`flex items-center justify-center gap-2.5 min-h-[46px] px-4 py-2.5 rounded-xl text-sm font-semibold transition-all duration-150 cursor-pointer whitespace-nowrap ${
            inputMode === 'upload'
              ? 'bg-teal-800 text-white shadow-xs'
              : 'text-slate-700 hover:bg-[#F5F8F7] hover:text-slate-900'
          }`}
        >
          <Upload className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>1. Upload Dokumen (PO &amp; BAST PDF)</span>
        </button>
        <button
          type="button"
          onClick={() => setInputMode('manual')}
          className={`flex items-center justify-center gap-2.5 min-h-[46px] px-4 py-2.5 rounded-xl text-sm font-semibold transition-all duration-150 cursor-pointer whitespace-nowrap ${
            inputMode === 'manual'
              ? 'bg-teal-800 text-white shadow-xs'
              : 'text-slate-700 hover:bg-[#F5F8F7] hover:text-slate-900'
          }`}
        >
          <Receipt className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>2. Transaksi Manual</span>
        </button>
      </div>

      {/* Bagian 1: Upload Dokumen PO & BAST ATAU Form Input Transaksi Manual */}
      {inputMode === 'upload' ? (
        <UploadDokumenView
          ownerId={ownerId}
          driveToken={driveToken}
          driveConfig={driveConfig}
          lembagaList={lembagaList}
          barangList={barangList}
          onMasterChanged={onMasterChanged}
          onTransactionCreated={async () => {
            await loadInitialHistory();
          }}
          onOpenPrintModal={(tx) => setPrintCandidate(tx)}
          onSwitchAccount={onSwitchAccount}
          isSwitchingAccount={isSwitchingAccount}
        />
      ) : (
        <section className="surface-panel p-5 sm:p-7 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 pb-4 border-b border-slate-100">
            <div>
              <h1 className="text-xl sm:text-2xl font-bold text-slate-900">
                Transaksi Penjualan Manual
              </h1>
              <p className="text-sm text-slate-600 mt-1">
                Tanpa pajak. Nomor BAST dan Nota diterbitkan bersamaan dalam satu
                penyimpanan aman.
              </p>
            </div>
            <span className="text-xs font-mono text-slate-500 whitespace-nowrap">
              ID: {requestId.slice(0, 18)}
            </span>
          </div>

        {lastCreatedTx && (
          <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 space-y-2 text-sm">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2 font-semibold text-emerald-900">
                <CheckCircle2
                  className="w-5 h-5 text-emerald-700 shrink-0"
                  aria-hidden="true"
                />
                <span>Transaksi tersimpan &amp; BAST + Nota terbit bersamaan</span>
              </div>
              <button
                type="button"
                onClick={() => setLastCreatedTx(null)}
                aria-label="Tutup notifikasi sukses"
                className="text-emerald-800 hover:text-emerald-950 cursor-pointer p-1"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs text-emerald-900 font-mono">
              <p>BAST: {lastCreatedTx.nomorBAST}</p>
              <p>Nota: {lastCreatedTx.nomorNota}</p>
              <p>Total Tagih: {formatRupiah(lastCreatedTx.nilaiBersih)}</p>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs text-emerald-800">
                Lembaga: {lastCreatedTx.snapshotLembaga.nama} (PJ:{' '}
                {lastCreatedTx.snapshotLembaga.penanggungJawab}) · Tanggal:{' '}
                {formatTanggalId(lastCreatedTx.tanggalBast)}
              </p>
              <button
                type="button"
                onClick={() => setPrintCandidate(lastCreatedTx)}
                className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 py-1.5 rounded-xl bg-teal-700 text-white text-xs font-semibold hover:bg-teal-800 cursor-pointer whitespace-nowrap"
              >
                <Printer className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Cetak / PDF Dokumen</span>
              </button>
            </div>
          </div>
        )}

        {formError && (
          <div
            role="alert"
            className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-sm text-red-800 flex items-start gap-2.5"
          >
            <AlertCircle
              className="w-4 h-4 text-red-700 shrink-0 mt-0.5"
              aria-hidden="true"
            />
            <span>{formError}</span>
          </div>
        )}

        <form onSubmit={handleSubmitTransaksi} className="space-y-6">
          {/* Pemilihan Lembaga & Tanggal BAST */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-start">
            <div className="lg:col-span-2 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label
                  htmlFor="pilih-lembaga"
                  className="text-xs font-semibold text-slate-700"
                >
                  Lembaga / Customer *
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setQuickLembagaError(null);
                    setShowQuickLembaga((v) => !v);
                  }}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-teal-700 hover:text-teal-800 min-h-[32px] px-2 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>
                    {showQuickLembaga
                      ? 'Tutup Input Lembaga'
                      : 'Input Lembaga Baru'}
                  </span>
                </button>
              </div>

              {activeLembaga.length > 6 && (
                <input
                  type="search"
                  value={lembagaFilter}
                  onChange={(e) => setLembagaFilter(e.target.value)}
                  placeholder="Saring nama lembaga atau NPSN..."
                  className="w-full min-h-[40px] px-3 py-1.5 rounded-xl border border-slate-200 text-xs text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-700"
                />
              )}

              <select
                id="pilih-lembaga"
                value={selectedLembagaId}
                onChange={(e) => setSelectedLembagaId(e.target.value)}
                className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-700"
              >
                <option value="">
                  {activeLembaga.length === 0
                    ? '-- Belum ada lembaga, klik Input Lembaga Baru --'
                    : '-- Pilih lembaga terdaftar --'}
                </option>
                {filteredLembagaOptions.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.nama} — PJ: {l.penanggungJawab}
                    {l.npsn ? ` (NPSN ${l.npsn})` : ''}
                  </option>
                ))}
              </select>

              {selectedLembagaObj && (
                <p className="text-xs text-slate-600 leading-relaxed">
                  PJ: <span className="font-medium">{selectedLembagaObj.penanggungJawab}</span>
                  <span aria-hidden="true"> · </span>
                  HP: <span className="font-mono">{selectedLembagaObj.noHp}</span>
                  {selectedLembagaObj.npsn && (
                    <>
                      <span aria-hidden="true"> · </span>
                      NPSN:{' '}
                      <span className="font-mono">{selectedLembagaObj.npsn}</span>
                    </>
                  )}
                  <span aria-hidden="true"> · </span>
                  {selectedLembagaObj.alamat}
                </p>
              )}
            </div>

            <div className="space-y-2">
              <label
                htmlFor="tgl-bast"
                className="block text-xs font-semibold text-slate-700"
              >
                Tanggal BAST *
              </label>
              <input
                id="tgl-bast"
                type="date"
                required
                value={tanggalBast}
                onChange={(e) => setTanggalBast(e.target.value)}
                className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 bg-white font-mono text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-700"
              />
              <p className="text-xs text-slate-500">
                Tanggal Posting &amp; Nota otomatis sama dengan tanggal BAST.
              </p>
            </div>
          </div>

          {/* Panel Tambah Langsung Master Lembaga */}
          {showQuickLembaga && (
            <div className="pt-4 border-t border-slate-200 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-slate-900">
                  Input Manual Master Lembaga (Otomatis Terpilih &amp;
                  Tersimpan)
                </h2>
                <button
                  type="button"
                  onClick={() => setShowQuickLembaga(false)}
                  className="text-xs text-slate-500 hover:text-slate-800 cursor-pointer"
                >
                  Tutup
                </button>
              </div>

              {quickLembagaError && (
                <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-xl p-3">
                  {quickLembagaError}
                </p>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  type="text"
                  maxLength={160}
                  value={quickLembaga.nama}
                  onChange={(e) =>
                    setQuickLembaga({ ...quickLembaga, nama: e.target.value })
                  }
                  placeholder="Nama Lembaga *"
                  className="min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-700"
                />
                <input
                  type="text"
                  maxLength={120}
                  value={quickLembaga.penanggungJawab}
                  onChange={(e) =>
                    setQuickLembaga({
                      ...quickLembaga,
                      penanggungJawab: e.target.value,
                    })
                  }
                  placeholder="Nama Penanggung Jawab / Customer *"
                  className="min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-700"
                />
                <input
                  type="tel"
                  maxLength={40}
                  value={quickLembaga.noHp}
                  onChange={(e) =>
                    setQuickLembaga({ ...quickLembaga, noHp: e.target.value })
                  }
                  placeholder="Nomor HP *"
                  className="min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-700"
                />
                <input
                  type="text"
                  maxLength={30}
                  value={quickLembaga.npsn}
                  onChange={(e) =>
                    setQuickLembaga({ ...quickLembaga, npsn: e.target.value })
                  }
                  placeholder="NPSN (opsional)"
                  className="min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 font-mono text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-700"
                />
                <input
                  type="text"
                  maxLength={30}
                  value={quickLembaga.npwp}
                  onChange={(e) =>
                    setQuickLembaga({ ...quickLembaga, npwp: e.target.value })
                  }
                  placeholder="NPWP (opsional)"
                  className="min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 font-mono text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-700"
                />
                <input
                  type="text"
                  maxLength={300}
                  value={quickLembaga.alamat}
                  onChange={(e) =>
                    setQuickLembaga({ ...quickLembaga, alamat: e.target.value })
                  }
                  placeholder="Alamat Lengkap *"
                  className="min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-700"
                />
              </div>

              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => void handleSaveQuickLembaga()}
                  disabled={isSavingQuickLembaga}
                  className="inline-flex items-center gap-2 min-h-[44px] px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-medium hover:bg-slate-800 cursor-pointer disabled:opacity-60"
                >
                  {isSavingQuickLembaga && (
                    <Loader2
                      className="w-3.5 h-3.5 animate-spin"
                      aria-hidden="true"
                    />
                  )}
                  <span>Simpan ke Master &amp; Pilih Lembaga Ini</span>
                </button>
              </div>
            </div>
          )}

          {/* Daftar Baris Barang */}
          <div className="pt-4 border-t border-slate-200 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-slate-900">
                Rincian Barang ({rows.length} baris)
              </h2>
              <button
                type="button"
                onClick={() => setRows((prev) => [...prev, createEmptyRow()])}
                disabled={rows.length >= 50}
                className="inline-flex items-center gap-1.5 min-h-[40px] px-3 py-1.5 rounded-xl border border-slate-300 text-xs font-medium text-slate-800 hover:bg-slate-50 cursor-pointer disabled:opacity-50"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Tambah Baris</span>
              </button>
            </div>

            <div className="divide-y divide-slate-200">
              {rows.map((row, idx) => {
                const bedaQty = row.qtyDitagih < row.qtyDiterima;
                const invalidQty = row.qtyDitagih > row.qtyDiterima;
                const subtotalTagih = row.qtyDitagih * row.hargaSatuan;

                return (
                  <div key={row.rowKey} className="py-4 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-500">
                        Baris #{idx + 1}
                      </span>
                      <div className="flex items-center gap-3">
                        <button
                          type="button"
                          onClick={() => {
                            setQuickBarangError(null);
                            setQuickBarangRowKey(
                              quickBarangRowKey === row.rowKey
                                ? null
                                : row.rowKey,
                            );
                          }}
                          className="text-xs font-semibold text-teal-700 hover:text-teal-800 cursor-pointer"
                        >
                          {quickBarangRowKey === row.rowKey
                            ? 'Tutup Barang Baru'
                            : '+ Tambah Barang Baru'}
                        </button>
                        {rows.length > 1 && (
                          <button
                            type="button"
                            onClick={() =>
                              setRows((prev) =>
                                prev.filter((r) => r.rowKey !== row.rowKey),
                              )
                            }
                            aria-label={`Hapus baris ${idx + 1}`}
                            className="text-xs text-red-600 hover:text-red-800 inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Trash2
                              className="w-3.5 h-3.5"
                              aria-hidden="true"
                            />
                            <span>Hapus</span>
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Panel Tambah Langsung Barang */}
                    {quickBarangRowKey === row.rowKey && (
                      <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
                        <p className="text-xs font-semibold text-slate-800">
                          Tambah Barang Baru ke Master (Otomatis Terpilih)
                        </p>
                        {quickBarangError && (
                          <p className="text-xs text-red-700">
                            {quickBarangError}
                          </p>
                        )}
                        <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
                          <input
                            type="text"
                            maxLength={160}
                            value={quickBarang.nama}
                            onChange={(e) =>
                              setQuickBarang({
                                ...quickBarang,
                                nama: e.target.value,
                              })
                            }
                            placeholder="Nama Barang *"
                            className="sm:col-span-2 min-h-[42px] px-3 py-1.5 rounded-xl border border-slate-300 bg-white text-sm"
                          />
                          <input
                            type="text"
                            maxLength={40}
                            value={quickBarang.satuan}
                            onChange={(e) =>
                              setQuickBarang({
                                ...quickBarang,
                                satuan: e.target.value,
                              })
                            }
                            placeholder="Satuan (rim/pcs) *"
                            className="min-h-[42px] px-3 py-1.5 rounded-xl border border-slate-300 bg-white text-sm"
                          />
                          <input
                            type="text"
                            inputMode="numeric"
                            value={
                              quickBarang.hargaDefault === 0
                                ? ''
                                : String(quickBarang.hargaDefault)
                            }
                            onChange={(e) =>
                              setQuickBarang({
                                ...quickBarang,
                                hargaDefault: parseIntegerInput(e.target.value),
                              })
                            }
                            placeholder="Harga acuan Rp"
                            className="min-h-[42px] px-3 py-1.5 rounded-xl border border-slate-300 bg-white font-mono text-sm"
                          />
                        </div>
                        <div className="flex justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => setQuickBarangRowKey(null)}
                            className="min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-300 bg-white text-xs text-slate-700 cursor-pointer"
                          >
                            Batal
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleSaveQuickBarang()}
                            disabled={isSavingQuickBarang}
                            className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 py-1.5 rounded-xl bg-slate-900 text-white text-xs font-medium cursor-pointer disabled:opacity-60"
                          >
                            {isSavingQuickBarang && (
                              <Loader2
                                className="w-3.5 h-3.5 animate-spin"
                                aria-hidden="true"
                              />
                            )}
                            <span>Simpan &amp; Pilih</span>
                          </button>
                        </div>
                      </div>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                      <div className="sm:col-span-5 space-y-1">
                        <label className="block text-xs text-slate-600">
                          Barang *
                        </label>
                        <select
                          value={row.barangId}
                          onChange={(e) =>
                            handleSelectBarang(row.rowKey, e.target.value)
                          }
                          className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-700"
                        >
                          <option value="">
                            {activeBarang.length === 0
                              ? '-- Tambah barang dulu --'
                              : '-- Pilih barang --'}
                          </option>
                          {activeBarang.map((b) => (
                            <option key={b.id} value={b.id}>
                              {b.nama} ({b.satuan})
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="sm:col-span-2 space-y-1">
                        <label className="block text-xs text-slate-600">
                          Qty Diterima *
                        </label>
                        <input
                          type="text"
                          inputMode="numeric"
                          value={String(row.qtyDiterima)}
                          onChange={(e) =>
                            updateRowField(row.rowKey, {
                              qtyDiterima: parseIntegerInput(e.target.value),
                            })
                          }
                          className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-slate-300 font-mono tabular-nums text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-700"
                        />
                      </div>

                      <div className="sm:col-span-2 space-y-1">
                        <label className="block text-xs text-slate-600">
                          Qty Ditagih *
                        </label>
                        <input
                          type="text"
                          inputMode="numeric"
                          value={String(row.qtyDitagih)}
                          onChange={(e) =>
                            updateRowField(row.rowKey, {
                              qtyDitagih: parseIntegerInput(e.target.value),
                            })
                          }
                          className={`w-full min-h-[44px] px-3 py-2 rounded-xl border font-mono tabular-nums text-sm focus:outline-none focus:ring-2 ${
                            invalidQty
                              ? 'border-red-400 text-red-900 focus:ring-red-600'
                              : 'border-slate-300 text-slate-900 focus:ring-teal-700'
                          }`}
                        />
                      </div>

                      <div className="sm:col-span-3 space-y-1">
                        <label className="block text-xs text-slate-600">
                          Harga Satuan (Rp) *
                        </label>
                        <input
                          type="text"
                          inputMode="numeric"
                          value={
                            row.hargaSatuan === 0 ? '' : String(row.hargaSatuan)
                          }
                          onChange={(e) =>
                            updateRowField(row.rowKey, {
                              hargaSatuan: parseIntegerInput(e.target.value),
                            })
                          }
                          placeholder="0"
                          className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-slate-300 font-mono tabular-nums text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-700"
                        />
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div>
                        {invalidQty ? (
                          <span className="text-red-700 font-medium">
                            Qty ditagih tidak boleh lebih besar dari Qty
                            diterima baik.
                          </span>
                        ) : bedaQty ? (
                          <span className="text-amber-700 font-medium">
                            Selisih qty: BAST mencatat {row.qtyDiterima}, Nota
                            menagih {row.qtyDitagih}.
                          </span>
                        ) : (
                          <span className="text-slate-500">
                            BAST &amp; Nota mencatat jumlah yang sama.
                          </span>
                        )}
                      </div>
                      <span className="font-mono tabular-nums text-slate-700 font-medium">
                        Subtotal Tagih: {formatRupiah(subtotalTagih)}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Ringkasan & Tombol Simpan */}
          <div className="hero-teal-band rounded-2xl p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div className="space-y-1">
              <p className="text-xs text-teal-100/90">
                Total Tagihan Nota (Tanpa Pajak · PPN Rp 0 · PPh 22 Rp 0)
              </p>
              <p className="text-2xl sm:text-3xl font-bold font-mono tabular-nums text-white">
                {formatRupiah(computedTotals.bruto)}
              </p>
              {computedTotals.hasBedaQty && (
                <p className="text-xs text-amber-200">
                  Nilai BAST berdasarkan qty diterima:{' '}
                  <span className="font-mono tabular-nums">
                    {formatRupiah(computedTotals.totalBast)}
                  </span>
                </p>
              )}
            </div>

            <button
              type="submit"
              disabled={isSubmitting || computedTotals.hasInvalidQty}
              className="inline-flex items-center justify-center gap-2 min-h-[48px] px-6 py-3 rounded-xl bg-white text-teal-950 text-sm font-semibold hover:bg-teal-50 shadow-sm transition-all duration-150 cursor-pointer disabled:opacity-60 whitespace-nowrap"
            >
              {isSubmitting ? (
                <>
                  <Loader2
                    className="w-4 h-4 animate-spin shrink-0"
                    aria-hidden="true"
                  />
                  <span>Menyimpan transaksi...</span>
                </>
              ) : (
                <>
                  <Receipt className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>Simpan &amp; Terbitkan BAST + Nota</span>
                </>
              )}
            </button>
          </div>
        </form>
      </section>
      )}

      {/* Bagian 2: Daftar Transaksi Tersimpan (Paginasi) */}
      <section className="surface-panel p-5 sm:p-7 space-y-5">
        <div className="flex items-center justify-between gap-3 pb-3 border-b border-slate-100">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">
              Riwayat Transaksi Terbaru
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Menampilkan maksimal 12 transaksi per halaman · Nominal sesuai total
              pada PO (termasuk pajak).
            </p>
          </div>
          <button
            type="button"
            onClick={() => void loadInitialHistory()}
            disabled={isLoadingHistory}
            className="text-xs font-semibold text-teal-700 hover:text-teal-900 min-h-[36px] px-3 rounded-lg hover:bg-teal-50/70 transition-colors cursor-pointer whitespace-nowrap"
          >
            {isLoadingHistory ? 'Memuat...' : 'Muat Ulang'}
          </button>
        </div>

        {deleteSuccessInfo && (
          <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 flex items-start justify-between gap-2.5">
            <div className="flex items-start gap-2">
              <CheckCircle2
                className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5"
                aria-hidden="true"
              />
              <div>
                <p className="font-semibold">
                  Transaksi {deleteSuccessInfo.deletedNomorNota} berhasil dihapus
                </p>
                <p className="mt-0.5 text-emerald-800">
                  {deleteSuccessInfo.resequencedCount > 0
                    ? `${deleteSuccessInfo.resequencedCount} transaksi tersisa pada periode ${deleteSuccessInfo.periode} telah disesuaikan kembali urutan nomor Nota & BAST-nya.`
                    : `Urutan nomor Nota & BAST untuk periode ${deleteSuccessInfo.periode} telah diperbarui (${deleteSuccessInfo.remainingCount} transaksi tersisa).`}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setDeleteSuccessInfo(null)}
              aria-label="Tutup pemberitahuan hapus"
              className="text-emerald-800 hover:text-emerald-950 p-1 cursor-pointer"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        )}

        {historyError && (
          <div
            role="alert"
            className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800"
          >
            {historyError}
          </div>
        )}

        {isLoadingHistory && txHistory.length === 0 ? (
          <div className="py-10 flex items-center justify-center gap-2 text-sm text-slate-500">
            <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
            <span>Memuat riwayat transaksi...</span>
          </div>
        ) : txHistory.length === 0 ? (
          <div className="py-10 text-center space-y-2">
            <FileText
              className="w-8 h-8 text-slate-300 mx-auto"
              aria-hidden="true"
            />
            <p className="text-sm font-medium text-slate-700">
              Belum ada transaksi tersimpan
            </p>
            <p className="text-xs text-slate-500">
              Isi formulir di atas untuk menyimpan transaksi pertama dan
              menerbitkan BAST + Nota.
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-slate-100">
            {txHistory.map((tx) => {
              const isExpanded = expandedTxId === tx.id;
              const docs = docsByTxId[tx.id] ?? [];

              return (
                <li
                  key={tx.id}
                  className="py-4 px-2.5 -mx-2.5 rounded-xl hover:bg-[#F7FAF9] transition-colors space-y-3"
                >
                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                    <button
                      type="button"
                      onClick={() => void handleToggleExpandTx(tx.id)}
                      className="flex-1 text-left space-y-1 min-w-0 cursor-pointer"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-base font-semibold text-slate-900">
                          {tx.snapshotLembaga.nama}
                        </span>
                        <span
                          className={`text-xs font-medium ${
                            tx.status === 'BATAL'
                              ? 'text-red-700'
                              : 'text-emerald-700'
                          }`}
                        >
                          · {tx.status}
                        </span>
                        <span className="text-xs text-slate-500">
                          · {tx.sumber}
                        </span>
                      </div>
                      <p className="text-xs font-mono text-slate-600">
                        {tx.nomorPO ? `PO ${tx.nomorPO} · ` : ''}
                        {tx.nomorNota} · {tx.nomorBAST} ·{' '}
                        {formatTanggalId(tx.tanggalBast)}
                      </p>
                    </button>

                    <div className="flex flex-wrap items-center justify-between sm:justify-end gap-2 shrink-0">
                      <span className="text-base font-bold font-mono tabular-nums text-slate-900 mr-1.5">
                        {formatRupiah(tx.bruto)}
                      </span>
                      <button
                        type="button"
                        onClick={() => setPrintCandidate(tx)}
                        aria-label={`Cetak PDF transaksi ${tx.nomorNota}`}
                        className="inline-flex items-center justify-center gap-1.5 min-h-[40px] px-3 py-1.5 rounded-xl border border-teal-200 bg-teal-50/70 text-teal-800 hover:bg-teal-100 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
                      >
                        <Printer className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        <span>Cetak PDF</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => openDeleteModal(tx)}
                        aria-label={`Hapus transaksi ${tx.nomorNota}`}
                        className="inline-flex items-center justify-center gap-1.5 min-h-[40px] px-3 py-1.5 rounded-xl border border-red-200 bg-white text-red-700 hover:bg-red-50 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap"
                      >
                        <Trash2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        <span>Hapus</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleToggleExpandTx(tx.id)}
                        aria-label={
                          isExpanded
                            ? `Tutup detail ${tx.nomorNota}`
                            : `Lihat detail ${tx.nomorNota}`
                        }
                        className="inline-flex items-center justify-center min-h-[40px] min-w-[40px] rounded-xl border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 cursor-pointer"
                      >
                        {isExpanded ? (
                          <ChevronUp className="w-4 h-4" aria-hidden="true" />
                        ) : (
                          <ChevronDown className="w-4 h-4" aria-hidden="true" />
                        )}
                      </button>
                    </div>
                  </div>

                  {isExpanded && (
                    <div className="pt-3 border-t border-slate-200/70 space-y-3 text-xs text-slate-700">
                      <p>
                        Snapshot Lembaga: {tx.snapshotLembaga.nama} · PJ:{' '}
                        {tx.snapshotLembaga.penanggungJawab} · HP:{' '}
                        {tx.snapshotLembaga.noHp}
                        {tx.snapshotLembaga.npsn
                          ? ` · NPSN: ${tx.snapshotLembaga.npsn}`
                          : ''}
                        {tx.snapshotLembaga.npwp
                          ? ` · NPWP: ${tx.snapshotLembaga.npwp}`
                          : ''}
                        <br />
                        Alamat: {tx.snapshotLembaga.alamat}
                        {tx.sumber === 'PO' && (
                          <>
                            <br />
                            PO: <span className="font-mono">{tx.nomorPO}</span>
                            {tx.tanggalPO && ` (${formatTanggalId(tx.tanggalPO)})`}
                            {tx.sumberDana && ` · Sumber Dana: ${tx.sumberDana}`}
                            {tx.nomorBastAsli && ` · BAST Asli: ${tx.nomorBastAsli}`}
                          </>
                        )}
                      </p>

                      {tx.sumber === 'PO' && (
                        <div className="flex flex-wrap gap-4 py-2.5 px-3.5 rounded-xl bg-white border border-slate-200 font-mono tabular-nums">
                          <span>Bruto: {formatRupiah(tx.bruto)}</span>
                          <span>PPN: {formatRupiah(tx.ppn)}</span>
                          <span>PPh 22: {formatRupiah(tx.pph22)}</span>
                          <span className="font-semibold text-teal-800">
                            Bersih: {formatRupiah(tx.nilaiBersih)}
                          </span>
                        </div>
                      )}

                      <div className="overflow-x-auto rounded-xl border border-slate-200/80 bg-white">
                        <table className="w-full text-left border-collapse">
                          <thead>
                            <tr className="bg-[#F6F9F8] border-b border-slate-200 text-slate-600">
                              <th className="py-2 px-3 font-medium">Barang</th>
                              {tx.sumber === 'PO' && (
                                <th className="py-2 px-2 font-medium text-right">
                                  PO
                                </th>
                              )}
                              <th className="py-2 px-2 font-medium text-right">
                                Diterima
                              </th>
                              <th className="py-2 px-2 font-medium text-right">
                                Ditagih
                              </th>
                              <th className="py-2 px-2 font-medium text-right">
                                Harga
                              </th>
                              <th className="py-2 px-3 font-medium text-right">
                                Subtotal Tagih
                              </th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {tx.items.map((item, i) => (
                              <tr key={`${tx.id}_${i}`}>
                                <td className="py-2 px-3 text-slate-900">
                                  {item.namaBarang} ({item.satuan})
                                </td>
                                {tx.sumber === 'PO' && (
                                  <td className="py-2 px-2 text-right font-mono tabular-nums">
                                    {item.qtyPo}
                                  </td>
                                )}
                                <td className="py-2 px-2 text-right font-mono tabular-nums">
                                  {item.qtyDiterima}
                                </td>
                                <td className="py-2 px-2 text-right font-mono tabular-nums">
                                  {item.qtyDitagih}
                                </td>
                                <td className="py-2 px-2 text-right font-mono tabular-nums">
                                  {formatRupiah(item.hargaSatuan)}
                                </td>
                                <td className="py-2 px-3 text-right font-mono tabular-nums font-medium text-slate-900">
                                  {formatRupiah(item.subtotalTagih)}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>

                      <div className="space-y-1">
                        <p className="font-semibold text-slate-800">
                          Dokumen Terbit:
                        </p>
                        {loadingDocsId === tx.id ? (
                          <p className="text-slate-500">
                            Memuat daftar dokumen...
                          </p>
                        ) : docs.length === 0 ? (
                          <p className="text-slate-500">
                            Dokumen tercatat: {tx.nomorBAST}, {tx.nomorNota}.
                          </p>
                        ) : (
                          <ul className="space-y-1 font-mono text-slate-600">
                            {docs.map((d) => (
                              <li key={d.id}>
                                {d.jenis}: {d.nomor} · Tanggal:{' '}
                                {formatTanggalId(d.tanggal)} · {d.status}
                                {d.fileId ? ' · Arsip Drive tersimpan' : ''}
                              </li>
                            ))}
                          </ul>
                        )}
                        {tx.fileIds.po && (
                          <p className="font-mono text-slate-500">
                            Arsip PO Drive ID: {tx.fileIds.po}
                          </p>
                        )}
                      </div>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}

        {hasMoreTx && (
          <div className="pt-2 flex justify-center">
            <button
              type="button"
              onClick={() => void handleLoadMoreHistory()}
              disabled={isLoadingHistory}
              className="min-h-[44px] px-5 py-2 rounded-xl border border-slate-300 text-sm font-medium text-slate-800 hover:bg-slate-50 cursor-pointer disabled:opacity-60"
            >
              {isLoadingHistory ? 'Memuat...' : 'Muat Lebih Banyak'}
            </button>
          </div>
        )}
      </section>

      {/* Popup Peringatan Sebelum Menghapus Riwayat Transaksi */}
      {deleteCandidate && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="hapus-tx-title"
          className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div className="w-full max-w-lg surface-panel shadow-2xl p-5 sm:p-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-xl bg-red-50 border border-red-200 flex items-center justify-center shrink-0">
                  <AlertTriangle
                    className="w-5 h-5 text-red-700"
                    aria-hidden="true"
                  />
                </div>
                <div>
                  <h3
                    id="hapus-tx-title"
                    className="text-base sm:text-lg font-bold text-slate-900"
                  >
                    Peringatan Hapus Riwayat Transaksi
                  </h3>
                  <p className="text-xs text-slate-600 mt-0.5">
                    Pastikan Anda benar-benar ingin menghapus transaksi yang
                    salah ini.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={closeDeleteModal}
                disabled={isDeletingTx}
                aria-label="Tutup peringatan hapus"
                className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <div className="p-3.5 rounded-xl bg-[#F7FAF9] border border-slate-200 text-xs space-y-1">
              <p className="font-semibold text-slate-900">
                {deleteCandidate.snapshotLembaga.nama}
              </p>
              <p className="font-mono text-slate-700">
                {deleteCandidate.nomorNota} · {deleteCandidate.nomorBAST}
                {deleteCandidate.nomorPO
                  ? ` · PO ${deleteCandidate.nomorPO}`
                  : ''}
              </p>
              <p className="text-slate-600">
                Tanggal: {formatTanggalId(deleteCandidate.tanggalBast)} · Nominal:{' '}
                <span className="font-mono font-semibold text-slate-900">
                  {formatRupiah(deleteCandidate.bruto)}
                </span>
              </p>
            </div>

            <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-950 space-y-1.5">
              <p className="font-semibold">
                Aturan yang berlaku setelah transaksi dihapus:
              </p>
              <ul className="list-disc pl-4 space-y-1 text-amber-900">
                <li>
                  Transaksi serta dokumen Nota &amp; BAST terkait dihapus dari
                  riwayat database.
                </li>
                <li>
                  Urutan nomor Nota dan nomor BAST pada periode{' '}
                  <span className="font-mono font-semibold">
                    {deleteCandidate.tanggalBast.slice(0, 7).replace('-', '')}
                  </span>{' '}
                  akan otomatis disesuaikan kembali secara berurutan tanpa celah.
                </li>
                {deleteCandidate.nomorPO && (
                  <li>
                    Nomor PO{' '}
                    <span className="font-mono font-semibold">
                      {deleteCandidate.nomorPO}
                    </span>{' '}
                    dan BAST terkait dibuka kembali agar bisa diunggah ulang
                    bila sebelumnya salah berkas.
                  </li>
                )}
              </ul>
            </div>

            <label className="flex items-start gap-2.5 p-3 rounded-xl border border-slate-200 hover:bg-slate-50 cursor-pointer text-xs text-slate-800">
              <input
                type="checkbox"
                checked={deleteConfirmed}
                onChange={(e) => setDeleteConfirmed(e.target.checked)}
                disabled={isDeletingTx}
                className="mt-0.5 w-4 h-4 accent-red-700 shrink-0"
              />
              <span>
                Saya telah memeriksa data di atas, memahami transaksi akan
                dihapus permanen, dan menyetujui penyesuaian ulang urutan nomor
                Nota &amp; BAST.
              </span>
            </label>

            {deleteError && (
              <div
                role="alert"
                className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800"
              >
                {deleteError}
              </div>
            )}

            <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2.5 pt-1">
              <button
                type="button"
                onClick={closeDeleteModal}
                disabled={isDeletingTx}
                className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-300 text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer disabled:opacity-60"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmDeleteTx()}
                disabled={!deleteConfirmed || isDeletingTx}
                className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2 rounded-xl bg-red-700 text-white text-sm font-semibold hover:bg-red-800 cursor-pointer disabled:opacity-50 whitespace-nowrap"
              >
                {isDeletingTx ? (
                  <>
                    <Loader2
                      className="w-4 h-4 animate-spin shrink-0"
                      aria-hidden="true"
                    />
                    <span>Menghapus &amp; Menyesuaikan...</span>
                  </>
                ) : (
                  <>
                    <Trash2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>Ya, Hapus &amp; Sesuaikan Nomor</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Cetak & Arsip PDF Surat Jalan, Nota, BAST */}
      {printCandidate && (
        <CetakDokumenModal
          ownerId={ownerId}
          driveToken={driveToken}
          profilUsaha={profilUsaha}
          transaksi={printCandidate}
          onClose={() => setPrintCandidate(null)}
          onDocumentUpdated={async () => {
            setDocsByTxId({});
            await loadInitialHistory();
          }}
          onSwitchAccount={onSwitchAccount}
          isSwitchingAccount={isSwitchingAccount}
        />
      )}
    </div>
  );
}
