import { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  CloudUpload,
  Download,
  FileText,
  Loader2,
  Printer,
  X,
} from 'lucide-react';
import { uploadPdfToDriveFolder } from '../lib/drive';
import {
  formatReadableError,
  formatRupiah,
  formatTanggalId,
  sanitizePoKeyPart,
} from '../lib/format';
import {
  downloadPdfBlob,
  generateBastPdfBlob,
  generateNotaAndSuratJalanBundlePdfBlob,
  generateNotaPdfBlob,
  generateSuratJalanPdfBlob,
} from '../lib/pdfGenerator';
import {
  ensureSuratJalanDokumen,
  getDokumenForTransaksi,
  updateDokumenArchiveAndTanggal,
} from '../lib/transaksiManual';
import type { DokumenRecord, ProfilUsaha, Transaksi } from '../types/gangsar';

interface CetakDokumenModalProps {
  ownerId: string;
  driveToken: string | null;
  profilUsaha: ProfilUsaha;
  transaksi: Transaksi;
  onClose: () => void;
  onDocumentUpdated: () => Promise<void>;
  onSwitchAccount: () => Promise<void>;
  isSwitchingAccount: boolean;
}

type BusyActionKey =
  | 'bundle_download'
  | 'sj_download'
  | 'sj_drive'
  | 'nota_download'
  | 'nota_drive'
  | 'bast_download'
  | 'bast_drive'
  | null;

export function CetakDokumenModal({
  ownerId,
  driveToken,
  profilUsaha,
  transaksi,
  onClose,
  onDocumentUpdated,
  onSwitchAccount,
  isSwitchingAccount,
}: CetakDokumenModalProps) {
  const [tanggalSj, setTanggalSj] = useState(transaksi.tanggalBast);
  const [tanggalNota, setTanggalNota] = useState(transaksi.tanggalBast);
  const [includeTaxNote, setIncludeTaxNote] = useState(false);
  const [showKeterangan, setShowKeterangan] = useState(false);
  const [keteranganByRow, setKeteranganByRow] = useState<Record<number, string>>({});

  const [docs, setDocs] = useState<DokumenRecord[]>([]);
  const [isLoadingDocs, setIsLoadingDocs] = useState(true);
  const [busyAction, setBusyAction] = useState<BusyActionKey>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const load = async () => {
      setIsLoadingDocs(true);
      try {
        const list = await getDokumenForTransaksi(transaksi.id);
        if (!active) return;
        setDocs(list);
        const sjDoc = list.find((d) => d.jenis === 'SJ');
        const invDoc = list.find((d) => d.jenis === 'INV');
        if (sjDoc?.tanggal) setTanggalSj(sjDoc.tanggal);
        if (invDoc?.tanggal) setTanggalNota(invDoc.tanggal);
      } catch (err) {
        if (active) setErrorMsg(formatReadableError(err));
      } finally {
        if (active) setIsLoadingDocs(false);
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, [transaksi.id]);

  const sjDoc = docs.find((d) => d.jenis === 'SJ');
  const invDoc = docs.find((d) => d.jenis === 'INV');
  const bastDoc = docs.find((d) => d.jenis === 'BAST');

  const safeSlug =
    sanitizePoKeyPart(
      `${transaksi.nomorNota}_${transaksi.snapshotLembaga.nama}`,
    ).slice(0, 48) || transaksi.id;

  const refreshDocs = async () => {
    const list = await getDokumenForTransaksi(transaksi.id);
    setDocs(list);
    await onDocumentUpdated();
  };

  const handleDownloadBundle = async () => {
    setBusyAction('bundle_download');
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const sj = await ensureSuratJalanDokumen(ownerId, transaksi, tanggalSj);
      const blob = generateNotaAndSuratJalanBundlePdfBlob(
        transaksi,
        profilUsaha,
        {
          nomorSuratJalan: sj.nomor,
          tanggalSuratJalan: tanggalSj,
          keteranganByRow,
        },
        {
          tanggalNota,
          includeTaxNote,
        },
      );
      downloadPdfBlob(blob, `SuratJalan_Nota_${safeSlug}.pdf`);
      await refreshDocs();
      setSuccessMsg(
        `PDF 2 halaman (Surat Jalan ${sj.nomor} & Nota ${transaksi.nomorNota}) berhasil diunduh.`,
      );
    } catch (err) {
      setErrorMsg(formatReadableError(err));
    } finally {
      setBusyAction(null);
    }
  };

  const handleDownloadSingle = async (jenis: 'SJ' | 'INV' | 'BAST') => {
    const key: BusyActionKey =
      jenis === 'SJ'
        ? 'sj_download'
        : jenis === 'INV'
          ? 'nota_download'
          : 'bast_download';
    setBusyAction(key);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      if (jenis === 'SJ') {
        const sj = await ensureSuratJalanDokumen(ownerId, transaksi, tanggalSj);
        const blob = generateSuratJalanPdfBlob(transaksi, profilUsaha, {
          nomorSuratJalan: sj.nomor,
          tanggalSuratJalan: tanggalSj,
          keteranganByRow,
        });
        downloadPdfBlob(blob, `SuratJalan_${sanitizePoKeyPart(sj.nomor)}.pdf`);
        await refreshDocs();
        setSuccessMsg(`Surat Jalan ${sj.nomor} berhasil diunduh.`);
      } else if (jenis === 'INV') {
        const blob = generateNotaPdfBlob(transaksi, profilUsaha, {
          tanggalNota,
          includeTaxNote,
        });
        downloadPdfBlob(
          blob,
          `Nota_${sanitizePoKeyPart(transaksi.nomorNota)}.pdf`,
        );
        setSuccessMsg(`Nota ${transaksi.nomorNota} berhasil diunduh.`);
      } else {
        const blob = generateBastPdfBlob(transaksi, profilUsaha);
        downloadPdfBlob(
          blob,
          `BAST_${sanitizePoKeyPart(transaksi.nomorBAST)}.pdf`,
        );
        setSuccessMsg(`BAST ${transaksi.nomorBAST} berhasil diunduh.`);
      }
    } catch (err) {
      setErrorMsg(formatReadableError(err));
    } finally {
      setBusyAction(null);
    }
  };

  const handleSaveToDrive = async (jenis: 'SJ' | 'INV' | 'BAST') => {
    if (!driveToken) {
      setErrorMsg(
        'Token Google Drive belum aktif. Gunakan tombol "Sambungkan Google Drive" di bawah lalu coba kembali.',
      );
      return;
    }

    const key: BusyActionKey =
      jenis === 'SJ'
        ? 'sj_drive'
        : jenis === 'INV'
          ? 'nota_drive'
          : 'bast_drive';
    setBusyAction(key);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      if (jenis === 'SJ') {
        const sj = await ensureSuratJalanDokumen(ownerId, transaksi, tanggalSj);
        const blob = generateSuratJalanPdfBlob(transaksi, profilUsaha, {
          nomorSuratJalan: sj.nomor,
          tanggalSuratJalan: tanggalSj,
          keteranganByRow,
        });
        const res = await uploadPdfToDriveFolder(
          driveToken,
          ownerId,
          'SuratJalan',
          blob,
          `SuratJalan_${sanitizePoKeyPart(sj.nomor)}_${sanitizePoKeyPart(
            transaksi.snapshotLembaga.nama,
          ).slice(0, 24)}.pdf`,
        );
        await updateDokumenArchiveAndTanggal(
          transaksi,
          'SJ',
          res.fileId,
          tanggalSj,
        );
        await refreshDocs();
        setSuccessMsg(
          `Surat Jalan ${sj.nomor} tersimpan di Google Drive (folder ${res.folders.rootName}/${res.folders.suratJalanName || 'SuratJalan'}).`,
        );
      } else if (jenis === 'INV') {
        const blob = generateNotaPdfBlob(transaksi, profilUsaha, {
          tanggalNota,
          includeTaxNote,
        });
        const res = await uploadPdfToDriveFolder(
          driveToken,
          ownerId,
          'Nota',
          blob,
          `Nota_${sanitizePoKeyPart(transaksi.nomorNota)}_${sanitizePoKeyPart(
            transaksi.snapshotLembaga.nama,
          ).slice(0, 24)}.pdf`,
        );
        await updateDokumenArchiveAndTanggal(
          transaksi,
          'INV',
          res.fileId,
          tanggalNota,
        );
        await refreshDocs();
        setSuccessMsg(
          `Nota ${transaksi.nomorNota} tersimpan di Google Drive (folder ${res.folders.rootName}/${res.folders.notaName || 'Nota'}).`,
        );
      } else {
        const blob = generateBastPdfBlob(transaksi, profilUsaha);
        const res = await uploadPdfToDriveFolder(
          driveToken,
          ownerId,
          'BAST',
          blob,
          `BAST_${sanitizePoKeyPart(transaksi.nomorBAST)}_${sanitizePoKeyPart(
            transaksi.snapshotLembaga.nama,
          ).slice(0, 24)}.pdf`,
        );
        await updateDokumenArchiveAndTanggal(
          transaksi,
          'BAST',
          res.fileId,
          transaksi.tanggalBast,
        );
        await refreshDocs();
        setSuccessMsg(
          `BAST ${transaksi.nomorBAST} tersimpan di Google Drive (folder ${res.folders.rootName}/${res.folders.bastName || 'BAST'}).`,
        );
      }
    } catch (err) {
      setErrorMsg(formatReadableError(err));
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="cetak-dokumen-title"
      className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
    >
      <div className="w-full max-w-2xl surface-panel shadow-2xl p-5 sm:p-6 space-y-5 my-auto max-h-[92vh] overflow-y-auto">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-teal-50 border border-teal-200 flex items-center justify-center shrink-0">
              <Printer className="w-5 h-5 text-teal-700" aria-hidden="true" />
            </div>
            <div>
              <h3
                id="cetak-dokumen-title"
                className="text-base sm:text-lg font-bold text-slate-900"
              >
                Cetak &amp; Arsip PDF Dokumen
              </h3>
              <p className="text-xs text-slate-600 mt-0.5">
                {transaksi.snapshotLembaga.nama} ·{' '}
                <span className="font-mono">{transaksi.nomorNota}</span> ·{' '}
                <span className="font-mono font-semibold text-slate-900">
                  {formatRupiah(transaksi.bruto)}
                </span>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={busyAction !== null}
            aria-label="Tutup dialog cetak"
            className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {!profilUsaha.logoDataUrl && (
          <div className="p-3 rounded-xl bg-[#F7FAF9] border border-slate-200 text-xs text-slate-600">
            Logo usaha belum diunggah. Anda dapat menambahkan logo kop dokumen
            melalui menu <span className="font-semibold">Pengaturan</span>.
          </div>
        )}

        {errorMsg && (
          <div
            role="alert"
            className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800 flex items-start gap-2"
          >
            <AlertCircle
              className="w-4 h-4 text-red-700 shrink-0 mt-0.5"
              aria-hidden="true"
            />
            <div className="space-y-2 flex-1">
              <p>{errorMsg}</p>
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

        {successMsg && (
          <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 flex items-start gap-2">
            <CheckCircle2
              className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5"
              aria-hidden="true"
            />
            <span>{successMsg}</span>
          </div>
        )}

        {/* Pengaturan Tanggal Dokumen */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-4 rounded-xl bg-[#F7FAF9] border border-slate-200/80">
          <div className="space-y-1">
            <label
              htmlFor="cetak-tgl-sj"
              className="block text-xs font-semibold text-slate-700"
            >
              Tanggal Surat Jalan
            </label>
            <input
              id="cetak-tgl-sj"
              type="date"
              value={tanggalSj}
              onChange={(e) => setTanggalSj(e.target.value)}
              className="w-full min-h-[42px] px-3 py-1.5 rounded-xl border border-slate-300 bg-white font-mono text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-700"
            />
          </div>
          <div className="space-y-1">
            <label
              htmlFor="cetak-tgl-nota"
              className="block text-xs font-semibold text-slate-700"
            >
              Tanggal Nota
            </label>
            <input
              id="cetak-tgl-nota"
              type="date"
              value={tanggalNota}
              onChange={(e) => setTanggalNota(e.target.value)}
              className="w-full min-h-[42px] px-3 py-1.5 rounded-xl border border-slate-300 bg-white font-mono text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-700"
            />
          </div>

          <div className="sm:col-span-2 flex flex-wrap items-center justify-between gap-2 pt-1">
            <button
              type="button"
              onClick={() => setShowKeterangan((v) => !v)}
              className="text-xs font-semibold text-teal-700 hover:text-teal-800 cursor-pointer"
            >
              {showKeterangan
                ? 'Tutup Kolom Keterangan Surat Jalan'
                : '+ Isi Keterangan Barang Surat Jalan (Opsional)'}
            </button>

            {transaksi.sumber === 'PO' &&
              (transaksi.ppn > 0 || transaksi.pph22 > 0) && (
                <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includeTaxNote}
                    onChange={(e) => setIncludeTaxNote(e.target.checked)}
                    className="w-4 h-4 accent-teal-700"
                  />
                  <span>Tampilkan catatan PPN/PPh22 di Nota</span>
                </label>
              )}
          </div>

          {showKeterangan && (
            <div className="sm:col-span-2 pt-2 border-t border-slate-200 space-y-2">
              {transaksi.items.map((item, idx) => (
                <div
                  key={`${transaksi.id}_ket_${idx}`}
                  className="grid grid-cols-1 sm:grid-cols-2 gap-2 items-center"
                >
                  <span className="text-xs text-slate-700 truncate">
                    {idx + 1}. {item.namaBarang} ({item.qtyDiterima}{' '}
                    {item.satuan})
                  </span>
                  <input
                    type="text"
                    maxLength={80}
                    value={keteranganByRow[idx] ?? ''}
                    onChange={(e) =>
                      setKeteranganByRow((prev) => ({
                        ...prev,
                        [idx]: e.target.value,
                      }))
                    }
                    placeholder="Keterangan opsional..."
                    className="min-h-[36px] px-2.5 py-1 rounded-lg border border-slate-300 bg-white text-xs text-slate-900"
                  />
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Tombol Paket 2 Halaman: Surat Jalan + Nota */}
        <div className="hero-teal-band rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <p className="text-sm font-bold text-white">
              Paket Surat Jalan + Nota (2 Halaman A4)
            </p>
            <p className="text-xs text-teal-100/90 mt-0.5">
              Halaman 1: Surat Jalan · Halaman 2: Nota (sesuai format formulir)
            </p>
          </div>
          <button
            type="button"
            onClick={() => void handleDownloadBundle()}
            disabled={busyAction !== null || isLoadingDocs}
            className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2 rounded-xl bg-white text-teal-950 text-xs font-semibold hover:bg-teal-50 shadow-sm cursor-pointer disabled:opacity-60 whitespace-nowrap"
          >
            {busyAction === 'bundle_download' ? (
              <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
            ) : (
              <Download className="w-4 h-4" aria-hidden="true" />
            )}
            <span>Unduh Paket SJ + Nota</span>
          </button>
        </div>

        {/* Kartu Per Dokumen */}
        <div className="space-y-3">
          {/* 1. Surat Jalan */}
          <div className="p-4 rounded-xl border border-slate-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="space-y-0.5">
              <div className="flex items-center gap-2">
                <FileText className="w-4 h-4 text-teal-700" aria-hidden="true" />
                <span className="text-sm font-semibold text-slate-900">
                  Surat Jalan (A4)
                </span>
              </div>
              <p className="text-xs font-mono text-slate-600">
                {sjDoc
                  ? `Nomor: ${sjDoc.nomor}`
                  : 'Nomor Resi diterbitkan otomatis saat cetak/arsip'}
                {sjDoc?.fileId ? ' · Tersimpan di Drive' : ''}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void handleDownloadSingle('SJ')}
                disabled={busyAction !== null || isLoadingDocs}
                className="inline-flex items-center justify-center gap-1.5 min-h-[40px] px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-800 hover:bg-slate-50 cursor-pointer disabled:opacity-60"
              >
                {busyAction === 'sj_download' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Download className="w-3.5 h-3.5" />
                )}
                <span>Unduh PDF</span>
              </button>
              <button
                type="button"
                onClick={() => void handleSaveToDrive('SJ')}
                disabled={busyAction !== null || isLoadingDocs}
                className="inline-flex items-center justify-center gap-1.5 min-h-[40px] px-3.5 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 cursor-pointer disabled:opacity-60"
              >
                {busyAction === 'sj_drive' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <CloudUpload className="w-3.5 h-3.5" />
                )}
                <span>Simpan ke Drive</span>
              </button>
            </div>
          </div>

          {/* 2. Nota */}
          <div className="p-4 rounded-xl border border-slate-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="space-y-0.5">
              <div className="flex items-center gap-2">
                <FileText className="w-4 h-4 text-teal-700" aria-hidden="true" />
                <span className="text-sm font-semibold text-slate-900">
                  Nota Penjualan (A4)
                </span>
              </div>
              <p className="text-xs font-mono text-slate-600">
                Nomor: {transaksi.nomorNota}
                {invDoc?.fileId || transaksi.fileIds.nota
                  ? ' · Tersimpan di Drive'
                  : ''}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void handleDownloadSingle('INV')}
                disabled={busyAction !== null || isLoadingDocs}
                className="inline-flex items-center justify-center gap-1.5 min-h-[40px] px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-800 hover:bg-slate-50 cursor-pointer disabled:opacity-60"
              >
                {busyAction === 'nota_download' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Download className="w-3.5 h-3.5" />
                )}
                <span>Unduh PDF</span>
              </button>
              <button
                type="button"
                onClick={() => void handleSaveToDrive('INV')}
                disabled={busyAction !== null || isLoadingDocs}
                className="inline-flex items-center justify-center gap-1.5 min-h-[40px] px-3.5 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 cursor-pointer disabled:opacity-60"
              >
                {busyAction === 'nota_drive' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <CloudUpload className="w-3.5 h-3.5" />
                )}
                <span>Simpan ke Drive</span>
              </button>
            </div>
          </div>

          {/* 3. BAST */}
          <div className="p-4 rounded-xl border border-slate-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="space-y-0.5">
              <div className="flex items-center gap-2">
                <FileText className="w-4 h-4 text-teal-700" aria-hidden="true" />
                <span className="text-sm font-semibold text-slate-900">
                  BAST (A4)
                </span>
              </div>
              <p className="text-xs font-mono text-slate-600">
                Nomor: {transaksi.nomorBAST} ·{' '}
                {formatTanggalId(transaksi.tanggalBast)}
                {bastDoc?.fileId || transaksi.fileIds.bast
                  ? ' · Tersimpan di Drive'
                  : ''}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void handleDownloadSingle('BAST')}
                disabled={busyAction !== null || isLoadingDocs}
                className="inline-flex items-center justify-center gap-1.5 min-h-[40px] px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-800 hover:bg-slate-50 cursor-pointer disabled:opacity-60"
              >
                {busyAction === 'bast_download' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Download className="w-3.5 h-3.5" />
                )}
                <span>Unduh PDF</span>
              </button>
              <button
                type="button"
                onClick={() => void handleSaveToDrive('BAST')}
                disabled={busyAction !== null || isLoadingDocs}
                className="inline-flex items-center justify-center gap-1.5 min-h-[40px] px-3.5 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 cursor-pointer disabled:opacity-60"
              >
                {busyAction === 'bast_drive' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <CloudUpload className="w-3.5 h-3.5" />
                )}
                <span>Simpan ke Drive</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
