import { useCallback, useEffect, useMemo, useState } from 'react';
import type { DocumentData, QueryDocumentSnapshot } from 'firebase/firestore';
import {
  AlertCircle,
  BarChart3,
  CheckCircle2,
  CloudUpload,
  Download,
  ExternalLink,
  FilterX,
  Loader2,
  Printer,
  RefreshCw,
} from 'lucide-react';
import { uploadPdfToDriveFolder } from '../lib/drive';
import {
  formatReadableError,
  formatRupiah,
  formatTanggalId,
  getTodayIsoDate,
  sanitizePoKeyPart,
} from '../lib/format';
import {
  downloadPdfBlob,
  generateLaporanPenjualanPdfBlob,
} from '../lib/pdfGenerator';
import { listTransaksiForReport } from '../lib/transaksiManual';
import type { Lembaga, ProfilUsaha, Transaksi } from '../types/gangsar';
import { CetakDokumenModal } from './CetakDokumenModal';

interface LaporanViewProps {
  ownerId: string;
  driveToken: string | null;
  profilUsaha: ProfilUsaha;
  lembagaList: Lembaga[];
  onSwitchAccount: () => Promise<void>;
  isSwitchingAccount: boolean;
}

type PeriodePreset = 'all' | 'this_month' | 'last_month' | 'this_year' | 'custom';
type ViewMode = 'transaksi' | 'lembaga';

function getMonthRange(offsetMonths: number): { start: string; end: string } {
  const now = new Date();
  const y = now.getFullYear();
  const m = now.getMonth() + offsetMonths;
  const first = new Date(y, m, 1);
  const last = new Date(y, m + 1, 0);
  const toIso = (dt: Date) =>
    `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(
      dt.getDate(),
    ).padStart(2, '0')}`;
  return { start: toIso(first), end: toIso(last) };
}

function getYearRange(): { start: string; end: string } {
  const y = new Date().getFullYear();
  return { start: `${y}-01-01`, end: `${y}-12-31` };
}

function makeDriveLink(fileId: string): string {
  return `https://drive.google.com/file/d/${encodeURIComponent(fileId)}/view`;
}

export function LaporanView({
  ownerId,
  driveToken,
  profilUsaha,
  lembagaList,
  onSwitchAccount,
  isSwitchingAccount,
}: LaporanViewProps) {
  const [items, setItems] = useState<Transaksi[]>([]);
  const [cursor, setCursor] =
    useState<QueryDocumentSnapshot<DocumentData> | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Filter controls
  const [periodePreset, setPeriodePreset] = useState<PeriodePreset>('all');
  const [dateFrom, setDateFrom] = useState<string>('');
  const [dateTo, setDateTo] = useState<string>('');
  const [selectedLembagaKey, setSelectedLembagaKey] = useState<string>('ALL');
  const [selectedStatus, setSelectedStatus] = useState<'ALL' | 'POSTED' | 'BATAL'>('ALL');
  const [selectedSumber, setSelectedSumber] = useState<'ALL' | 'PO' | 'MANUAL'>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [viewMode, setViewMode] = useState<ViewMode>('transaksi');

  // Export PDF / Drive state
  const [isUploadingDrive, setIsUploadingDrive] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<{
    message: string;
    link?: string;
  } | null>(null);

  // Modal cetak per baris
  const [printCandidate, setPrintCandidate] = useState<Transaksi | null>(null);

  const fetchInitial = useCallback(async () => {
    setIsLoading(true);
    setLoadError(null);
    try {
      const res = await listTransaksiForReport(ownerId, 150);
      setItems(res.items);
      setCursor(res.lastDoc);
      setHasMore(res.hasMore);
    } catch (err) {
      setLoadError(formatReadableError(err));
    } finally {
      setIsLoading(false);
    }
  }, [ownerId]);

  useEffect(() => {
    void fetchInitial();
  }, [fetchInitial]);

  const handleLoadMore = async () => {
    if (!cursor || isLoading) return;
    setIsLoading(true);
    setLoadError(null);
    try {
      const res = await listTransaksiForReport(ownerId, 150, cursor);
      setItems((prev) => [...prev, ...res.items]);
      setCursor(res.lastDoc);
      setHasMore(res.hasMore);
    } catch (err) {
      setLoadError(formatReadableError(err));
    } finally {
      setIsLoading(false);
    }
  };

  const applyPeriodePreset = (preset: PeriodePreset) => {
    setPeriodePreset(preset);
    if (preset === 'all') {
      setDateFrom('');
      setDateTo('');
    } else if (preset === 'this_month') {
      const r = getMonthRange(0);
      setDateFrom(r.start);
      setDateTo(r.end);
    } else if (preset === 'last_month') {
      const r = getMonthRange(-1);
      setDateFrom(r.start);
      setDateTo(r.end);
    } else if (preset === 'this_year') {
      const r = getYearRange();
      setDateFrom(r.start);
      setDateTo(r.end);
    }
  };

  // Opsi lembaga gabungan dari Master + riwayat transaksi
  const lembagaFilterOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const l of lembagaList) {
      map.set(l.id, l.nama);
    }
    for (const tx of items) {
      if (tx.lembagaId && !map.has(tx.lembagaId)) {
        map.set(tx.lembagaId, tx.snapshotLembaga.nama || tx.lembagaId);
      }
    }
    return Array.from(map.entries())
      .map(([id, nama]) => ({ id, nama }))
      .sort((a, b) => a.nama.localeCompare(b.nama, 'id'));
  }, [lembagaList, items]);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return items
      .filter((tx) => {
        if (dateFrom && tx.tanggalPosting < dateFrom) return false;
        if (dateTo && tx.tanggalPosting > dateTo) return false;
        if (selectedLembagaKey !== 'ALL' && tx.lembagaId !== selectedLembagaKey) {
          return false;
        }
        if (selectedStatus !== 'ALL' && tx.status !== selectedStatus) {
          return false;
        }
        if (selectedSumber !== 'ALL' && tx.sumber !== selectedSumber) {
          return false;
        }
        if (q) {
          const hay = [
            tx.nomorNota,
            tx.nomorBAST,
            tx.nomorPO,
            tx.snapshotLembaga.nama,
            tx.snapshotLembaga.penanggungJawab,
          ]
            .join(' ')
            .toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (a.tanggalPosting !== b.tanggalPosting) {
          return b.tanggalPosting.localeCompare(a.tanggalPosting);
        }
        return b.nomorNota.localeCompare(a.nomorNota);
      });
  }, [
    items,
    dateFrom,
    dateTo,
    selectedLembagaKey,
    selectedStatus,
    selectedSumber,
    searchQuery,
  ]);

  const summary = useMemo(() => {
    let postedCount = 0;
    let batalCount = 0;
    let bruto = 0;
    let ppn = 0;
    let pph22 = 0;
    let nilaiBersih = 0;

    for (const tx of filteredItems) {
      if (tx.status === 'BATAL') {
        batalCount += 1;
        continue;
      }
      postedCount += 1;
      bruto += tx.bruto;
      ppn += tx.ppn;
      pph22 += tx.pph22;
      nilaiBersih += tx.nilaiBersih;
    }

    return { postedCount, batalCount, bruto, ppn, pph22, nilaiBersih };
  }, [filteredItems]);

  const rekapPerLembaga = useMemo(() => {
    const map = new Map<
      string,
      {
        lembagaId: string;
        nama: string;
        npsn: string;
        jumlahTx: number;
        poCount: number;
        manualCount: number;
        bruto: number;
        pajak: number;
        nilaiBersih: number;
      }
    >();

    for (const tx of filteredItems) {
      if (tx.status === 'BATAL') continue;
      const key = tx.lembagaId || tx.snapshotLembaga.nama;
      const existing = map.get(key) ?? {
        lembagaId: key,
        nama: tx.snapshotLembaga.nama || '-',
        npsn: tx.snapshotLembaga.npsn || '',
        jumlahTx: 0,
        poCount: 0,
        manualCount: 0,
        bruto: 0,
        pajak: 0,
        nilaiBersih: 0,
      };
      existing.jumlahTx += 1;
      if (tx.sumber === 'PO') existing.poCount += 1;
      else existing.manualCount += 1;
      existing.bruto += tx.bruto;
      existing.pajak += tx.ppn + tx.pph22;
      existing.nilaiBersih += tx.nilaiBersih;
      map.set(key, existing);
    }

    return Array.from(map.values()).sort(
      (a, b) => b.nilaiBersih - a.nilaiBersih,
    );
  }, [filteredItems]);

  const periodeLabel = useMemo(() => {
    if (!dateFrom && !dateTo) return 'Semua Periode';
    if (dateFrom && dateTo) {
      return `${formatTanggalId(dateFrom)} - ${formatTanggalId(dateTo)}`;
    }
    if (dateFrom) return `Mulai ${formatTanggalId(dateFrom)}`;
    return `Sampai ${formatTanggalId(dateTo)}`;
  }, [dateFrom, dateTo]);

  const lembagaLabel = useMemo(() => {
    if (selectedLembagaKey === 'ALL') return 'Semua Lembaga';
    return (
      lembagaFilterOptions.find((l) => l.id === selectedLembagaKey)?.nama ||
      'Lembaga Terpilih'
    );
  }, [selectedLembagaKey, lembagaFilterOptions]);

  const hasActiveFilter =
    periodePreset !== 'all' ||
    dateFrom !== '' ||
    dateTo !== '' ||
    selectedLembagaKey !== 'ALL' ||
    selectedStatus !== 'ALL' ||
    selectedSumber !== 'ALL' ||
    searchQuery.trim() !== '';

  const handleResetFilters = () => {
    setPeriodePreset('all');
    setDateFrom('');
    setDateTo('');
    setSelectedLembagaKey('ALL');
    setSelectedStatus('ALL');
    setSelectedSumber('ALL');
    setSearchQuery('');
  };

  const buildReportBlob = () => {
    const todayIso = getTodayIsoDate();
    return {
      todayIso,
      blob: generateLaporanPenjualanPdfBlob(profilUsaha, {
        periodeLabel,
        lembagaLabel,
        statusLabel: selectedStatus === 'ALL' ? 'Semua Status' : selectedStatus,
        sumberLabel: selectedSumber === 'ALL' ? 'Semua Sumber' : selectedSumber,
        items: filteredItems,
        tanggalCetakIso: todayIso,
      }),
    };
  };

  const handleDownloadPdf = () => {
    setActionError(null);
    setActionSuccess(null);
    const { todayIso, blob } = buildReportBlob();
    const periodSlug =
      dateFrom || dateTo
        ? sanitizePoKeyPart(`${dateFrom || 'awal'}_${dateTo || 'akhir'}`)
        : todayIso.replace(/-/g, '');
    downloadPdfBlob(blob, `Laporan_Penjualan_${periodSlug}.pdf`);
    setActionSuccess({
      message: `PDF Laporan Penjualan (${filteredItems.length} data) berhasil diunduh.`,
    });
  };

  const handleSaveReportToDrive = async () => {
    setActionError(null);
    setActionSuccess(null);
    if (!driveToken) {
      setActionError(
        'Token Google Drive belum aktif. Sambungkan Google Drive terlebih dahulu untuk menyimpan laporan.',
      );
      return;
    }

    setIsUploadingDrive(true);
    try {
      const { todayIso, blob } = buildReportBlob();
      const periodSlug =
        dateFrom || dateTo
          ? sanitizePoKeyPart(`${dateFrom || 'awal'}_${dateTo || 'akhir'}`)
          : todayIso.replace(/-/g, '');
      const fileName = `Laporan_Penjualan_${periodSlug}_${Date.now()
        .toString()
        .slice(-4)}.pdf`;
      const res = await uploadPdfToDriveFolder(
        driveToken,
        ownerId,
        'Root',
        blob,
        fileName,
      );
      setActionSuccess({
        message: `Laporan tersimpan di folder Google Drive "${res.folders.rootName || 'Gangsar Jaya'}" (${res.fileName}).`,
        link: res.webViewLink,
      });
    } catch (err) {
      setActionError(formatReadableError(err));
    } finally {
      setIsUploadingDrive(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Tajuk & Aksi Ekspor PDF */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900">
            Laporan Penjualan &amp; Arsip
          </h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Rekapitulasi berdasarkan tanggal posting (tanggal BAST), lembaga,
            status, dan sumber transaksi menggunakan nilai bersih setelah
            potongan pajak (PPN &amp; PPh 22).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => void fetchInitial()}
            disabled={isLoading}
            className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer disabled:opacity-60 whitespace-nowrap"
          >
            <RefreshCw
              className={`w-4 h-4 ${isLoading ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            <span>Muat Ulang</span>
          </button>

          <button
            type="button"
            onClick={handleDownloadPdf}
            disabled={isLoading}
            className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-4 py-2 rounded-xl bg-teal-700 text-white text-xs font-semibold hover:bg-teal-800 cursor-pointer disabled:opacity-60 whitespace-nowrap"
          >
            <Download className="w-4 h-4" aria-hidden="true" />
            <span>Ekspor PDF</span>
          </button>

          <button
            type="button"
            onClick={() => void handleSaveReportToDrive()}
            disabled={isLoading || isUploadingDrive}
            className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 cursor-pointer disabled:opacity-60 whitespace-nowrap"
          >
            {isUploadingDrive ? (
              <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
            ) : (
              <CloudUpload className="w-4 h-4" aria-hidden="true" />
            )}
            <span>Simpan ke Drive</span>
          </button>
        </div>
      </div>

      {actionError && (
        <div
          role="alert"
          className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800 flex items-start gap-2.5"
        >
          <AlertCircle
            className="w-4 h-4 text-red-700 shrink-0 mt-0.5"
            aria-hidden="true"
          />
          <div className="flex-1 space-y-2">
            <p>{actionError}</p>
            {!driveToken && (
              <button
                type="button"
                onClick={() => void onSwitchAccount()}
                disabled={isSwitchingAccount}
                className="inline-flex items-center gap-1.5 min-h-[36px] px-3 py-1.5 rounded-lg bg-white border border-red-300 text-xs font-semibold text-red-800 hover:bg-red-50 cursor-pointer"
              >
                {isSwitchingAccount && (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                )}
                <span>Sambungkan Google Drive</span>
              </button>
            )}
          </div>
        </div>
      )}

      {actionSuccess && (
        <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CheckCircle2
              className="w-4 h-4 text-emerald-700 shrink-0"
              aria-hidden="true"
            />
            <span>{actionSuccess.message}</span>
          </div>
          {actionSuccess.link && (
            <a
              href={actionSuccess.link}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 font-semibold text-emerald-800 underline hover:text-emerald-950"
            >
              <span>Buka di Drive</span>
              <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
            </a>
          )}
        </div>
      )}

      {loadError && (
        <div
          role="alert"
          className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800"
        >
          {loadError}
        </div>
      )}

      {/* Panel Filter */}
      <section className="surface-panel p-4 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1 p-1 bg-[#EEF3F2] rounded-xl">
            {(
              [
                { id: 'all', label: 'Semua' },
                { id: 'this_month', label: 'Bulan Ini' },
                { id: 'last_month', label: 'Bulan Lalu' },
                { id: 'this_year', label: 'Tahun Ini' },
                { id: 'custom', label: 'Rentang Tanggal' },
              ] as const
            ).map((btn) => (
              <button
                key={btn.id}
                type="button"
                onClick={() => applyPeriodePreset(btn.id)}
                className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-medium transition-all duration-150 cursor-pointer whitespace-nowrap ${
                  periodePreset === btn.id
                    ? 'bg-white text-slate-900 shadow-xs font-semibold'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {btn.label}
              </button>
            ))}
          </div>

          {hasActiveFilter && (
            <button
              type="button"
              onClick={handleResetFilters}
              className="inline-flex items-center gap-1.5 min-h-[36px] px-2.5 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
            >
              <FilterX className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Reset Filter</span>
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          <div className="space-y-1">
            <label
              htmlFor="lap-from"
              className="block text-xs font-medium text-slate-600"
            >
              Dari Tanggal
            </label>
            <input
              id="lap-from"
              type="date"
              value={dateFrom}
              onChange={(e) => {
                setPeriodePreset('custom');
                setDateFrom(e.target.value);
              }}
              className="w-full min-h-[42px] px-3 py-1.5 rounded-xl border border-slate-300 bg-white font-mono text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-700"
            />
          </div>

          <div className="space-y-1">
            <label
              htmlFor="lap-to"
              className="block text-xs font-medium text-slate-600"
            >
              Sampai Tanggal
            </label>
            <input
              id="lap-to"
              type="date"
              value={dateTo}
              onChange={(e) => {
                setPeriodePreset('custom');
                setDateTo(e.target.value);
              }}
              className="w-full min-h-[42px] px-3 py-1.5 rounded-xl border border-slate-300 bg-white font-mono text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-700"
            />
          </div>

          <div className="space-y-1">
            <label
              htmlFor="lap-lembaga"
              className="block text-xs font-medium text-slate-600"
            >
              Lembaga / Customer
            </label>
            <select
              id="lap-lembaga"
              value={selectedLembagaKey}
              onChange={(e) => setSelectedLembagaKey(e.target.value)}
              className="w-full min-h-[42px] px-3 py-1.5 rounded-xl border border-slate-300 bg-white text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-700"
            >
              <option value="ALL">Semua Lembaga</option>
              {lembagaFilterOptions.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.nama}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1">
            <label
              htmlFor="lap-sumber"
              className="block text-xs font-medium text-slate-600"
            >
              Sumber
            </label>
            <select
              id="lap-sumber"
              value={selectedSumber}
              onChange={(e) =>
                setSelectedSumber(e.target.value as 'ALL' | 'PO' | 'MANUAL')
              }
              className="w-full min-h-[42px] px-3 py-1.5 rounded-xl border border-slate-300 bg-white text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-700"
            >
              <option value="ALL">Semua Sumber</option>
              <option value="PO">Upload PO &amp; BAST</option>
              <option value="MANUAL">Transaksi Manual</option>
            </select>
          </div>

          <div className="space-y-1">
            <label
              htmlFor="lap-status"
              className="block text-xs font-medium text-slate-600"
            >
              Status
            </label>
            <select
              id="lap-status"
              value={selectedStatus}
              onChange={(e) =>
                setSelectedStatus(e.target.value as 'ALL' | 'POSTED' | 'BATAL')
              }
              className="w-full min-h-[42px] px-3 py-1.5 rounded-xl border border-slate-300 bg-white text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-700"
            >
              <option value="ALL">Semua Status</option>
              <option value="POSTED">POSTED (Aktif)</option>
              <option value="BATAL">BATAL</option>
            </select>
          </div>
        </div>

        <input
          type="search"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Cari nomor Nota, BAST, PO, atau nama lembaga..."
          className="w-full min-h-[42px] px-3.5 py-2 rounded-xl border border-slate-200 bg-[#F7FAF9] text-xs sm:text-sm text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-teal-700"
        />
      </section>

      {/* Ringkasan KPI 4 Kolom */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="surface-panel p-4 sm:p-5 space-y-1.5">
          <p className="text-xs font-medium text-slate-500">Transaksi Aktif</p>
          <p className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-slate-900">
            {summary.postedCount}
          </p>
          <p className="text-xs text-slate-500">
            {summary.batalCount > 0
              ? `${summary.batalCount} dibatalkan`
              : `${filteredItems.length} total tampil`}
          </p>
        </div>

        <div className="surface-panel p-4 sm:p-5 space-y-1.5">
          <p className="text-xs font-medium text-slate-500">Total Bruto</p>
          <p className="text-lg sm:text-xl font-bold font-mono tabular-nums text-slate-900">
            {formatRupiah(summary.bruto)}
          </p>
          <p className="text-xs text-slate-500 truncate">{periodeLabel}</p>
        </div>

        <div className="surface-panel p-4 sm:p-5 space-y-1.5">
          <p className="text-xs font-medium text-slate-500">
            Pajak PO (PPN + PPh 22)
          </p>
          <p className="text-lg sm:text-xl font-bold font-mono tabular-nums text-slate-900">
            {formatRupiah(summary.ppn + summary.pph22)}
          </p>
          <p className="text-xs font-mono tabular-nums text-slate-500 truncate">
            PPN {formatRupiah(summary.ppn)} · PPh {formatRupiah(summary.pph22)}
          </p>
        </div>

        <div className="hero-teal-band rounded-2xl p-4 sm:p-5 space-y-1.5">
          <p className="text-xs font-medium text-teal-100/90">
            Total Nilai Bersih
          </p>
          <p className="text-lg sm:text-xl font-bold font-mono tabular-nums text-white">
            {formatRupiah(summary.nilaiBersih)}
          </p>
          <p className="text-xs text-teal-100/80">Bruto − PPN − PPh 22</p>
        </div>
      </section>

      {/* Switcher Tampilan: Daftar Transaksi & Arsip vs Rekap Per Lembaga */}
      <section className="surface-panel p-4 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="inline-flex items-center gap-1 p-1 bg-[#EEF3F2] rounded-xl self-start">
            <button
              type="button"
              onClick={() => setViewMode('transaksi')}
              className={`min-h-[38px] px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all duration-150 cursor-pointer whitespace-nowrap ${
                viewMode === 'transaksi'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Daftar Transaksi &amp; Arsip ({filteredItems.length})
            </button>
            <button
              type="button"
              onClick={() => setViewMode('lembaga')}
              className={`min-h-[38px] px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all duration-150 cursor-pointer whitespace-nowrap ${
                viewMode === 'lembaga'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Rekap Per Lembaga ({rekapPerLembaga.length})
            </button>
          </div>

          <p className="text-xs text-slate-500">
            Menampilkan {items.length} data tersimpan
            {hasMore ? ' (masih ada data lebih lama)' : ''}
          </p>
        </div>

        {isLoading && items.length === 0 ? (
          <div className="py-12 flex items-center justify-center gap-2 text-sm text-slate-500">
            <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
            <span>Memuat data laporan penjualan...</span>
          </div>
        ) : filteredItems.length === 0 ? (
          <div className="py-12 text-center space-y-2">
            <BarChart3
              className="w-8 h-8 text-slate-300 mx-auto"
              aria-hidden="true"
            />
            <p className="text-sm font-medium text-slate-700">
              Tidak ada transaksi pada filter ini
            </p>
            <p className="text-xs text-slate-500">
              {hasActiveFilter
                ? 'Coba ubah rentang tanggal atau reset filter untuk melihat data lain.'
                : 'Transaksi PO maupun manual yang tersimpan akan muncul otomatis di sini.'}
            </p>
          </div>
        ) : viewMode === 'transaksi' ? (
          <>
            {/* Tabel Desktop */}
            <div className="hidden md:block overflow-x-auto rounded-xl border border-slate-200/80">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-[#F6F9F8] border-b border-slate-200 text-slate-600">
                    <th className="py-2.5 px-3 font-semibold">Tanggal Posting</th>
                    <th className="py-2.5 px-3 font-semibold">Dokumen / PO</th>
                    <th className="py-2.5 px-3 font-semibold">Lembaga</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Bruto</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Pajak</th>
                    <th className="py-2.5 px-3 font-semibold text-right">
                      Nilai Bersih
                    </th>
                    <th className="py-2.5 px-3 font-semibold text-right">
                      Arsip Drive &amp; PDF
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 bg-white">
                  {filteredItems.map((tx) => {
                    const driveLinks: Array<{ label: string; id: string }> = [
                      ...(tx.fileIds.po ? [{ label: 'PO', id: tx.fileIds.po }] : []),
                      ...(tx.fileIds.bast
                        ? [{ label: 'BAST', id: tx.fileIds.bast }]
                        : []),
                      ...(tx.fileIds.nota
                        ? [{ label: 'Nota', id: tx.fileIds.nota }]
                        : []),
                      ...(tx.fileIds.suratJalan
                        ? [{ label: 'SJ', id: tx.fileIds.suratJalan }]
                        : []),
                    ];

                    return (
                      <tr key={tx.id} className="hover:bg-[#F7FAF9] transition-colors">
                        <td className="py-3 px-3 font-mono tabular-nums text-slate-700 whitespace-nowrap align-top">
                          <div>{formatTanggalId(tx.tanggalPosting)}</div>
                          <div className="text-[11px] text-slate-500 mt-0.5">
                            {tx.sumber} ·{' '}
                            <span
                              className={
                                tx.status === 'BATAL'
                                  ? 'text-red-700 font-semibold'
                                  : 'text-emerald-700'
                              }
                            >
                              {tx.status}
                            </span>
                          </div>
                        </td>
                        <td className="py-3 px-3 font-mono text-slate-700 align-top">
                          <div className="font-semibold text-slate-900">
                            {tx.nomorNota}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            {tx.nomorBAST}
                          </div>
                          {tx.nomorPO && (
                            <div className="text-[11px] text-slate-500">
                              PO: {tx.nomorPO}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-3 text-slate-900 align-top">
                          <div className="font-medium">
                            {tx.snapshotLembaga.nama}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            PJ: {tx.snapshotLembaga.penanggungJawab}
                            {tx.snapshotLembaga.npsn
                              ? ` · NPSN ${tx.snapshotLembaga.npsn}`
                              : ''}
                          </div>
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap align-top">
                          {formatRupiah(tx.bruto)}
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-600 whitespace-nowrap align-top">
                          {formatRupiah(tx.ppn + tx.pph22)}
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums font-semibold text-slate-900 whitespace-nowrap align-top">
                          {formatRupiah(tx.nilaiBersih)}
                        </td>
                        <td className="py-3 px-3 text-right align-top">
                          <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                            {driveLinks.map((d) => (
                              <a
                                key={`${tx.id}_${d.label}`}
                                href={makeDriveLink(d.id)}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-0.5 px-2 py-1 rounded-lg border border-slate-200 bg-white text-[11px] font-medium text-slate-700 hover:border-teal-700 hover:text-teal-800 transition-colors"
                              >
                                <span>{d.label}</span>
                                <ExternalLink
                                  className="w-2.5 h-2.5"
                                  aria-hidden="true"
                                />
                              </a>
                            ))}
                            <button
                              type="button"
                              onClick={() => setPrintCandidate(tx)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-teal-200 bg-teal-50/70 text-[11px] font-semibold text-teal-800 hover:bg-teal-100 transition-colors cursor-pointer whitespace-nowrap"
                            >
                              <Printer className="w-3 h-3" aria-hidden="true" />
                              <span>PDF</span>
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Daftar Mobile */}
            <ul className="md:hidden divide-y divide-slate-100">
              {filteredItems.map((tx) => {
                const driveLinks: Array<{ label: string; id: string }> = [
                  ...(tx.fileIds.po ? [{ label: 'PO', id: tx.fileIds.po }] : []),
                  ...(tx.fileIds.bast
                    ? [{ label: 'BAST', id: tx.fileIds.bast }]
                    : []),
                  ...(tx.fileIds.nota
                    ? [{ label: 'Nota', id: tx.fileIds.nota }]
                    : []),
                  ...(tx.fileIds.suratJalan
                    ? [{ label: 'SJ', id: tx.fileIds.suratJalan }]
                    : []),
                ];

                return (
                  <li key={tx.id} className="py-3.5 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-slate-900">
                          {tx.snapshotLembaga.nama}
                        </p>
                        <p className="text-xs text-slate-500 font-mono">
                          {formatTanggalId(tx.tanggalPosting)} · {tx.sumber} ·{' '}
                          <span
                            className={
                              tx.status === 'BATAL'
                                ? 'text-red-700 font-semibold'
                                : 'text-emerald-700'
                            }
                          >
                            {tx.status}
                          </span>
                        </p>
                      </div>
                      <span className="text-sm font-bold font-mono tabular-nums text-slate-900 shrink-0">
                        {formatRupiah(tx.nilaiBersih)}
                      </span>
                    </div>

                    <p className="text-xs font-mono text-slate-600">
                      {tx.nomorNota} · {tx.nomorBAST}
                      {tx.nomorPO ? ` · PO ${tx.nomorPO}` : ''}
                    </p>

                    {(tx.ppn > 0 || tx.pph22 > 0) && (
                      <p className="text-xs font-mono tabular-nums text-slate-500">
                        Bruto {formatRupiah(tx.bruto)} · Pajak{' '}
                        {formatRupiah(tx.ppn + tx.pph22)}
                      </p>
                    )}

                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      {driveLinks.map((d) => (
                        <a
                          key={`${tx.id}_mob_${d.label}`}
                          href={makeDriveLink(d.id)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 min-h-[36px] px-2.5 py-1 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700"
                        >
                          <span>Drive {d.label}</span>
                          <ExternalLink
                            className="w-3 h-3"
                            aria-hidden="true"
                          />
                        </a>
                      ))}
                      <button
                        type="button"
                        onClick={() => setPrintCandidate(tx)}
                        className="inline-flex items-center gap-1.5 min-h-[36px] px-3 py-1 rounded-lg border border-teal-200 bg-teal-50/70 text-xs font-semibold text-teal-800 cursor-pointer"
                      >
                        <Printer className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Cetak / Arsip PDF</span>
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          </>
        ) : (
          /* Rekap Per Lembaga */
          <div className="overflow-x-auto rounded-xl border border-slate-200/80">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-[#F6F9F8] border-b border-slate-200 text-slate-600">
                  <th className="py-2.5 px-3 font-semibold">Lembaga</th>
                  <th className="py-2.5 px-3 font-semibold text-right">
                    Transaksi
                  </th>
                  <th className="py-2.5 px-3 font-semibold text-right">Bruto</th>
                  <th className="py-2.5 px-3 font-semibold text-right">
                    Pajak PO
                  </th>
                  <th className="py-2.5 px-3 font-semibold text-right">
                    Nilai Bersih
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {rekapPerLembaga.map((row) => (
                  <tr key={row.lembagaId} className="hover:bg-[#F7FAF9] transition-colors">
                    <td className="py-3 px-3">
                      <div className="font-semibold text-slate-900">
                        {row.nama}
                      </div>
                      <div className="text-[11px] text-slate-500 font-mono">
                        {row.npsn ? `NPSN ${row.npsn} · ` : ''}
                        PO: {row.poCount} · Manual: {row.manualCount}
                      </div>
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-800">
                      {row.jumlahTx}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                      {formatRupiah(row.bruto)}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-600 whitespace-nowrap">
                      {formatRupiah(row.pajak)}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums font-semibold text-teal-800 whitespace-nowrap">
                      {formatRupiah(row.nilaiBersih)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {hasMore && (
          <div className="pt-2 flex justify-center">
            <button
              type="button"
              onClick={() => void handleLoadMore()}
              disabled={isLoading}
              className="min-h-[44px] px-5 py-2 rounded-xl border border-slate-300 text-sm font-medium text-slate-800 hover:bg-slate-50 cursor-pointer disabled:opacity-60"
            >
              {isLoading ? 'Memuat...' : 'Muat Transaksi Lebih Lama'}
            </button>
          </div>
        )}
      </section>

      {printCandidate && (
        <CetakDokumenModal
          ownerId={ownerId}
          driveToken={driveToken}
          profilUsaha={profilUsaha}
          transaksi={printCandidate}
          onClose={() => setPrintCandidate(null)}
          onDocumentUpdated={async () => {
            await fetchInitial();
          }}
          onSwitchAccount={onSwitchAccount}
          isSwitchingAccount={isSwitchingAccount}
        />
      )}
    </div>
  );
}
