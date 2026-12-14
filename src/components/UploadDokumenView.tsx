import { useEffect, useMemo, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  AlertCircle,
  Building2,
  CheckCircle2,
  CloudUpload,
  FileText,
  Loader2,
  Plus,
  Printer,
  Receipt,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { uploadPdfToDriveFolder } from '../lib/drive';
import {
  formatReadableError,
  formatRupiah,
  formatTanggalId,
  getTodayIsoDate,
  makeTxRequestId,
  normalizeTextKey,
  parseIntegerInput,
  sanitizePoKeyPart,
} from '../lib/format';
import {
  findDuplicateLembaga,
  findOrCreateBarangFromDocument,
  type LembagaInput,
  upsertLembagaFromDocument,
} from '../lib/masterData';
import {
  type ParsedBastData,
  type ParsedPoData,
  parseBastPdf,
  parsePoPdf,
} from '../lib/pdfParser';
import {
  checkBastNumberAlreadyUsed,
  checkPoNumberAlreadyUsed,
  createPoTransaction,
} from '../lib/transaksiManual';
import type {
  Barang,
  DriveFolderConfig,
  Lembaga,
  Transaksi,
} from '../types/gangsar';

interface UploadDokumenViewProps {
  ownerId: string;
  driveToken: string | null;
  driveConfig?: DriveFolderConfig | null;
  lembagaList: Lembaga[];
  barangList: Barang[];
  onMasterChanged: () => Promise<void>;
  onTransactionCreated: (tx: Transaksi) => Promise<void>;
  onOpenPrintModal?: (tx: Transaksi) => void;
  onSwitchAccount: () => Promise<void>;
  isSwitchingAccount: boolean;
}

interface PoReviewItem {
  rowKey: string;
  namaBarang: string;
  satuan: string;
  qtyPo: number;
  qtyDiterima: number;
  qtyDitagih: number;
  hargaSatuan: number;
}

interface ReviewFormState {
  nomorPO: string;
  nomorBastAsli: string;
  tanggalPO: string;
  tanggalBast: string;
  sumberDana: string;
  lembaga: LembagaInput;
  items: PoReviewItem[];
  bruto: number;
  ppn: number;
  pph22: number;
  dppNilaiLain: number;
  dppPph: number;
  biayaPengiriman: number;
}

function makeReviewRow(partial?: Partial<PoReviewItem>): PoReviewItem {
  return {
    rowKey: `po_row_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    namaBarang: partial?.namaBarang ?? '',
    satuan: partial?.satuan ?? 'PCS',
    qtyPo: partial?.qtyPo ?? 1,
    qtyDiterima: partial?.qtyDiterima ?? 1,
    qtyDitagih: partial?.qtyDitagih ?? 1,
    hargaSatuan: partial?.hargaSatuan ?? 0,
  };
}

function buildMergedReview(
  po: ParsedPoData | null,
  bast: ParsedBastData | null,
): ReviewFormState {
  const nomorPO = (po?.nomorPO || bast?.nomorPO || '').trim();
  const nomorBastAsli = (bast?.nomorBastAsli || '').trim();
  const tanggalPO = po?.tanggalPO || bast?.tanggalPO || '';
  const tanggalBast = bast?.tanggalBast || po?.tanggalPO || getTodayIsoDate();
  const sumberDana = po?.sumberDana || '';

  const lembaga: LembagaInput = {
    nama: (po?.lembaga.nama || bast?.lembaga.nama || '').trim(),
    penanggungJawab: (
      po?.lembaga.penanggungJawab ||
      bast?.lembaga.penanggungJawab ||
      ''
    ).trim(),
    alamat: (po?.lembaga.alamat || bast?.lembaga.alamat || '').trim(),
    noHp: (po?.lembaga.noHp || bast?.lembaga.noHp || '').trim(),
    npsn: (po?.lembaga.npsn || '').trim(),
    npwp: (po?.lembaga.npwp || '').trim(),
  };

  const items: PoReviewItem[] = [];
  if (po && po.items.length > 0) {
    po.items.forEach((poItem, idx) => {
      const matchedBast =
        bast?.items.find(
          (b) => normalizeTextKey(b.namaBarang) === normalizeTextKey(poItem.namaBarang),
        ) ?? bast?.items[idx];

      const qtyPo = Math.max(1, poItem.qtyPo);
      const qtyDiterima = matchedBast
        ? Math.max(1, matchedBast.qtyDiterima)
        : qtyPo;
      const qtyDitagih = Math.min(qtyPo, qtyDiterima);

      items.push(
        makeReviewRow({
          namaBarang: poItem.namaBarang,
          satuan: poItem.satuan || 'PCS',
          qtyPo,
          qtyDiterima,
          qtyDitagih,
          hargaSatuan: poItem.hargaSatuan,
        }),
      );
    });
  } else if (bast && bast.items.length > 0) {
    bast.items.forEach((bastItem) => {
      const qtyPo = Math.max(1, bastItem.qtyPo);
      const qtyDiterima = Math.max(1, bastItem.qtyDiterima);
      items.push(
        makeReviewRow({
          namaBarang: bastItem.namaBarang,
          satuan: 'PCS',
          qtyPo,
          qtyDiterima,
          qtyDitagih: Math.min(qtyPo, qtyDiterima),
          hargaSatuan: 0,
        }),
      );
    });
  } else {
    items.push(makeReviewRow());
  }

  const computedBruto = items.reduce(
    (sum, item) => sum + item.qtyDitagih * item.hargaSatuan,
    0,
  );

  return {
    nomorPO,
    nomorBastAsli,
    tanggalPO,
    tanggalBast,
    sumberDana,
    lembaga,
    items,
    bruto: po?.bruto && po.bruto > 0 ? po.bruto : computedBruto,
    ppn: po?.ppn ?? 0,
    pph22: po?.pph22 ?? 0,
    dppNilaiLain: po?.dppNilaiLain ?? 0,
    dppPph: po?.dppPph ?? 0,
    biayaPengiriman: po?.biayaPengiriman ?? 0,
  };
}

export function UploadDokumenView({
  ownerId,
  driveToken,
  driveConfig,
  lembagaList,
  barangList,
  onMasterChanged,
  onTransactionCreated,
  onOpenPrintModal,
  onSwitchAccount,
  isSwitchingAccount,
}: UploadDokumenViewProps) {
  const [poFile, setPoFile] = useState<File | null>(null);
  const [bastFile, setBastFile] = useState<File | null>(null);
  const [parsedPo, setParsedPo] = useState<ParsedPoData | null>(null);
  const [parsedBast, setParsedBast] = useState<ParsedBastData | null>(null);
  const [isParsingPo, setIsParsingPo] = useState(false);
  const [isParsingBast, setIsParsingBast] = useState(false);
  const [parseError, setParseError] = useState<string | null>(null);

  const [review, setReview] = useState<ReviewFormState | null>(null);
  const [requestId, setRequestId] = useState<string>(() =>
    makeTxRequestId(ownerId),
  );
  const [uploadToDrive, setUploadToDrive] = useState(true);

  const [isCheckingPo, setIsCheckingPo] = useState(false);
  const [isDuplicatePo, setIsDuplicatePo] = useState(false);
  const [isDuplicateBast, setIsDuplicateBast] = useState(false);
  const [poCheckError, setPoCheckError] = useState<string | null>(null);

  const [isSaving, setIsSaving] = useState(false);
  const [saveStepLabel, setSaveStepLabel] = useState('');
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [lastSuccessTx, setLastSuccessTx] = useState<Transaksi | null>(null);

  useEffect(() => {
    setRequestId(makeTxRequestId(ownerId));
  }, [ownerId]);

  const poMismatchError = useMemo(() => {
    if (!parsedPo?.nomorPO || !parsedBast?.nomorPO) return null;
    if (
      parsedPo.nomorPO.trim().toUpperCase() !==
      parsedBast.nomorPO.trim().toUpperCase()
    ) {
      return `Dokumen PO dan BAST tidak cocok: Nomor PO pada file PO (${parsedPo.nomorPO}) berbeda dengan file BAST (${parsedBast.nomorPO}). Unggah pasangan dokumen PO dan BAST yang sesuai.`;
    }
    return null;
  }, [parsedPo, parsedBast]);

  // Cek duplikat nomor PO dan nomor BAST asli setiap kali nilainya berubah pada form review
  useEffect(() => {
    const nomorPO = review?.nomorPO.trim() ?? '';
    const nomorBastAsli = review?.nomorBastAsli.trim() ?? '';
    if (!nomorPO && !nomorBastAsli) {
      setIsDuplicatePo(false);
      setIsDuplicateBast(false);
      setPoCheckError(null);
      return;
    }

    let cancelled = false;
    setIsCheckingPo(true);
    setPoCheckError(null);

    const timer = window.setTimeout(() => {
      void Promise.all([
        nomorPO ? checkPoNumberAlreadyUsed(ownerId, nomorPO) : Promise.resolve(false),
        nomorBastAsli
          ? checkBastNumberAlreadyUsed(ownerId, nomorBastAsli)
          : Promise.resolve(false),
      ])
        .then(([poUsed, bastUsed]) => {
          if (!cancelled) {
            setIsDuplicatePo(poUsed);
            setIsDuplicateBast(bastUsed);
          }
        })
        .catch((err) => {
          if (!cancelled) {
            setPoCheckError(formatReadableError(err));
          }
        })
        .finally(() => {
          if (!cancelled) {
            setIsCheckingPo(false);
          }
        });
    }, 250);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [ownerId, review?.nomorPO, review?.nomorBastAsli]);

  const matchedMasterLembaga = useMemo(() => {
    if (!review || !review.lembaga.nama.trim()) return undefined;
    return findDuplicateLembaga(lembagaList, review.lembaga);
  }, [lembagaList, review]);

  const computedStats = useMemo(() => {
    if (!review) {
      return {
        nilaiBersih: 0,
        itemsSum: 0,
        hasInvalidQty: false,
        hasQtyDiff: false,
      };
    }
    let itemsSum = 0;
    let hasInvalidQty = false;
    let hasQtyDiff = false;

    for (const item of review.items) {
      const maxAllowed = Math.min(item.qtyPo, item.qtyDiterima);
      if (item.qtyDitagih > maxAllowed || item.qtyPo < 1 || item.qtyDiterima < 1) {
        hasInvalidQty = true;
      }
      if (item.qtyDitagih !== item.qtyDiterima || item.qtyDiterima !== item.qtyPo) {
        hasQtyDiff = true;
      }
      itemsSum += Math.max(0, item.qtyDitagih) * Math.max(0, item.hargaSatuan);
    }

    const nilaiBersih = review.bruto - review.ppn - review.pph22;
    return { nilaiBersih, itemsSum, hasInvalidQty, hasQtyDiff };
  }, [review]);

  const handleSelectPoFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setParseError(null);
    setSubmitError(null);
    setIsParsingPo(true);
    try {
      const parsed = await parsePoPdf(file);
      if (parsed.detectedType === 'BAST') {
        setParseError(
          `File "${file.name}" terbaca sebagai dokumen BAST, bukan Surat Pesanan (PO). Unggah file PO yang benar pada kotak 1.`,
        );
        return;
      }
      setPoFile(file);
      setParsedPo(parsed);
      setReview(buildMergedReview(parsed, parsedBast));
    } catch (err) {
      setParseError(
        `Gagal membaca PDF PO "${file.name}": ${formatReadableError(err)}`,
      );
    } finally {
      setIsParsingPo(false);
    }
  };

  const handleSelectBastFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setParseError(null);
    setSubmitError(null);
    setIsParsingBast(true);
    try {
      const parsed = await parseBastPdf(file);
      if (parsed.detectedType === 'PO') {
        setParseError(
          `File "${file.name}" terbaca sebagai dokumen PO, bukan Berita Acara Serah Terima (BAST). Unggah file BAST yang benar pada kotak 2.`,
        );
        return;
      }
      setBastFile(file);
      setParsedBast(parsed);
      setReview(buildMergedReview(parsedPo, parsed));
    } catch (err) {
      setParseError(
        `Gagal membaca PDF BAST "${file.name}": ${formatReadableError(err)}`,
      );
    } finally {
      setIsParsingBast(false);
    }
  };

  const handleResetUpload = () => {
    setPoFile(null);
    setBastFile(null);
    setParsedPo(null);
    setParsedBast(null);
    setReview(null);
    setParseError(null);
    setSubmitError(null);
    setIsDuplicatePo(false);
    setIsDuplicateBast(false);
    setRequestId(makeTxRequestId(ownerId));
  };

  const updateItem = (rowKey: string, patch: Partial<PoReviewItem>) => {
    setReview((prev) =>
      prev
        ? {
            ...prev,
            items: prev.items.map((item) =>
              item.rowKey === rowKey ? { ...item, ...patch } : item,
            ),
          }
        : null,
    );
  };

  const handleSubmitPo = async (e: FormEvent) => {
    e.preventDefault();
    if (!review) return;
    setSubmitError(null);

    if (!poFile || !bastFile) {
      setSubmitError(
        'Unggah kedua dokumen PDF terlebih dahulu (PO PDF dan BAST PDF).',
      );
      return;
    }
    if (poMismatchError) {
      setSubmitError(poMismatchError);
      return;
    }
    if (!review.nomorPO.trim()) {
      setSubmitError('Nomor PO wajib diisi.');
      return;
    }
    if (isDuplicatePo) {
      setSubmitError(
        `Nomor PO "${review.nomorPO}" sudah terdaftar. Transaksi ganda ditolak.`,
      );
      return;
    }
    if (isDuplicateBast) {
      setSubmitError(
        `Nomor BAST "${review.nomorBastAsli}" sudah terdaftar. Transaksi ganda ditolak.`,
      );
      return;
    }
    if (computedStats.hasInvalidQty) {
      setSubmitError(
        'Periksa rincian barang: Qty Ditagih tidak boleh melebihi Qty PO maupun Qty Diterima Baik.',
      );
      return;
    }
    if (computedStats.nilaiBersih < 0) {
      setSubmitError(
        'Nilai bersih (Bruto - PPN - PPh 22) tidak boleh negatif.',
      );
      return;
    }

    setIsSaving(true);
    try {
      setSaveStepLabel('Memeriksa keunikan Nomor PO & BAST...');
      const [poUsedNow, bastUsedNow] = await Promise.all([
        checkPoNumberAlreadyUsed(ownerId, review.nomorPO),
        review.nomorBastAsli.trim()
          ? checkBastNumberAlreadyUsed(ownerId, review.nomorBastAsli)
          : Promise.resolve(false),
      ]);
      if (poUsedNow) {
        setIsDuplicatePo(true);
        throw new Error(
          `Nomor PO "${review.nomorPO}" sudah pernah tersimpan di database.`,
        );
      }
      if (bastUsedNow) {
        setIsDuplicateBast(true);
        throw new Error(
          `Nomor BAST "${review.nomorBastAsli}" sudah pernah tersimpan di database.`,
        );
      }

      let poFileId = '';
      let bastFileId = '';

      if (driveToken && uploadToDrive) {
        const safePoCode = sanitizePoKeyPart(review.nomorPO) || 'DOKUMEN';
        setSaveStepLabel('Mengunggah PDF PO ke Google Drive...');
        const poDrive = await uploadPdfToDriveFolder(
          driveToken,
          ownerId,
          'PO',
          poFile,
          `PO_${safePoCode}.pdf`,
        );
        poFileId = poDrive.fileId;

        setSaveStepLabel('Mengunggah PDF BAST ke Google Drive...');
        const bastDrive = await uploadPdfToDriveFolder(
          driveToken,
          ownerId,
          'BAST',
          bastFile,
          `BAST_${safePoCode}.pdf`,
        );
        bastFileId = bastDrive.fileId;
      }

      setSaveStepLabel('Menyelaraskan Master Lembaga & Master Barang...');
      const savedLembaga = await upsertLembagaFromDocument(
        ownerId,
        review.lembaga,
        lembagaList,
      );

      const barangCache = [...barangList];
      const preparedItems = [];
      for (const item of review.items) {
        const savedBarang = await findOrCreateBarangFromDocument(
          ownerId,
          {
            nama: item.namaBarang,
            satuan: item.satuan || 'PCS',
            kategori: review.sumberDana || 'SIPLah',
            hargaDefault: item.hargaSatuan,
          },
          barangCache,
        );
        preparedItems.push({
          barangId: savedBarang.id,
          namaBarang: savedBarang.nama,
          satuan: savedBarang.satuan,
          kategori: savedBarang.kategori,
          qtyPo: item.qtyPo,
          qtyDiterima: item.qtyDiterima,
          qtyDitagih: item.qtyDitagih,
          hargaSatuan: item.hargaSatuan,
        });
      }

      setSaveStepLabel('Menyimpan transaksi & menerbitkan nomor BAST + Nota...');
      const createdTx = await createPoTransaction(ownerId, {
        requestId,
        lembagaId: savedLembaga.id,
        nomorPO: review.nomorPO,
        nomorBastAsli: review.nomorBastAsli,
        tanggalPO: review.tanggalPO,
        tanggalBast: review.tanggalBast,
        sumberDana: review.sumberDana,
        items: preparedItems,
        bruto: review.bruto,
        ppn: review.ppn,
        pph22: review.pph22,
        dppNilaiLain: review.dppNilaiLain,
        dppPph: review.dppPph,
        biayaPengiriman: review.biayaPengiriman,
        poFileId,
        bastFileId,
      });

      await onMasterChanged();
      await onTransactionCreated(createdTx);

      setLastSuccessTx(createdTx);
      handleResetUpload();
    } catch (err) {
      setSubmitError(formatReadableError(err));
    } finally {
      setIsSaving(false);
      setSaveStepLabel('');
    }
  };

  return (
    <section className="surface-panel p-5 sm:p-7 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 pb-4 border-b border-slate-100">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900">
            Upload Dokumen PO &amp; BAST (PDF)
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            PDF dibaca langsung di browser. Data lembaga otomatis tersimpan ke
            Master Lembaga dan tidak menerima Nomor PO ganda.
          </p>
        </div>
        <span className="text-xs font-mono text-slate-500 whitespace-nowrap">
          ID: {requestId.slice(0, 18)}
        </span>
      </div>

      {lastSuccessTx && (
        <div className="p-4 rounded-xl bg-emerald-50/80 border border-emerald-200 space-y-2.5 text-sm">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2 font-semibold text-emerald-900">
              <CheckCircle2
                className="w-5 h-5 text-emerald-700 shrink-0"
                aria-hidden="true"
              />
              <span>
                Transaksi PO tersimpan &amp; Master Lembaga tersinkron
              </span>
            </div>
            <button
              type="button"
              onClick={() => setLastSuccessTx(null)}
              aria-label="Tutup notifikasi sukses"
              className="text-emerald-800 hover:text-emerald-950 cursor-pointer p-1"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs text-emerald-900 font-mono">
            <p>PO: {lastSuccessTx.nomorPO}</p>
            <p>BAST: {lastSuccessTx.nomorBAST}</p>
            <p>Nota: {lastSuccessTx.nomorNota}</p>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-emerald-800">
              Lembaga: {lastSuccessTx.snapshotLembaga.nama} · Total PO:{' '}
              <span className="font-mono font-semibold">
                {formatRupiah(lastSuccessTx.bruto)}
              </span>{' '}
              (Bersih:{' '}
              <span className="font-mono">
                {formatRupiah(lastSuccessTx.nilaiBersih)}
              </span>
              ) · Tanggal: {formatTanggalId(lastSuccessTx.tanggalBast)}
              {lastSuccessTx.fileIds.po && ' · PDF tersimpan ke Google Drive'}
            </p>
            {onOpenPrintModal && (
              <button
                type="button"
                onClick={() => onOpenPrintModal(lastSuccessTx)}
                className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 py-1.5 rounded-xl bg-teal-700 text-white text-xs font-semibold hover:bg-teal-800 transition-colors cursor-pointer whitespace-nowrap"
              >
                <Printer className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Cetak / PDF Nota &amp; Surat Jalan</span>
              </button>
            )}
          </div>
        </div>
      )}

      {parseError && (
        <div
          role="alert"
          className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-sm text-red-800 flex items-start gap-2.5"
        >
          <AlertCircle
            className="w-4 h-4 text-red-700 shrink-0 mt-0.5"
            aria-hidden="true"
          />
          <span>{parseError}</span>
        </div>
      )}

      {/* Pemilih File PDF PO dan BAST */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <label
          className={`group flex flex-col justify-between gap-4 p-5 rounded-2xl border transition-all duration-150 cursor-pointer ${
            poFile
              ? 'border-teal-600/50 bg-teal-50/45 shadow-xs'
              : 'border-dashed border-slate-300 bg-[#F7FAF9] hover:border-teal-600 hover:bg-teal-50/35'
          }`}
        >
          <div className="flex items-start gap-3.5">
            <div
              className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 transition-colors ${
                poFile
                  ? 'bg-teal-700 text-white'
                  : 'bg-white border border-slate-200 text-teal-700 group-hover:border-teal-300'
              }`}
            >
              {isParsingPo ? (
                <Loader2
                  className="w-5 h-5 animate-spin"
                  aria-hidden="true"
                />
              ) : (
                <Upload className="w-5 h-5" aria-hidden="true" />
              )}
            </div>
            <div className="min-w-0">
              <p className="text-sm font-semibold text-slate-900">
                1. Dokumen PO / Surat Pesanan (PDF) *
              </p>
              <p className="text-xs text-slate-600 truncate mt-0.5">
                {poFile
                  ? `${poFile.name} (${Math.round(poFile.size / 1024)} KB)`
                  : 'Pilih file PDF PO SIPLah atau PO lainnya'}
              </p>
            </div>
          </div>
          <input
            type="file"
            accept="application/pdf,.pdf"
            onChange={(e) => void handleSelectPoFile(e)}
            className="sr-only"
          />
          <div className="flex items-center justify-between text-xs font-semibold text-teal-800 pt-2 border-t border-slate-200/70">
            <span>{poFile ? 'Ganti PDF PO' : 'Pilih PDF PO...'}</span>
            {poFile && <span className="font-mono text-teal-700">Terbaca</span>}
          </div>
        </label>

        <label
          className={`group flex flex-col justify-between gap-4 p-5 rounded-2xl border transition-all duration-150 cursor-pointer ${
            bastFile
              ? 'border-teal-600/50 bg-teal-50/45 shadow-xs'
              : 'border-dashed border-slate-300 bg-[#F7FAF9] hover:border-teal-600 hover:bg-teal-50/35'
          }`}
        >
          <div className="flex items-start gap-3.5">
            <div
              className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 transition-colors ${
                bastFile
                  ? 'bg-teal-700 text-white'
                  : 'bg-white border border-slate-200 text-teal-700 group-hover:border-teal-300'
              }`}
            >
              {isParsingBast ? (
                <Loader2
                  className="w-5 h-5 animate-spin"
                  aria-hidden="true"
                />
              ) : (
                <FileText
                  className="w-5 h-5"
                  aria-hidden="true"
                />
              )}
            </div>
            <div className="min-w-0">
              <p className="text-sm font-semibold text-slate-900">
                2. Dokumen BAST (PDF) *
              </p>
              <p className="text-xs text-slate-600 truncate mt-0.5">
                {bastFile
                  ? `${bastFile.name} (${Math.round(bastFile.size / 1024)} KB)`
                  : 'Pilih file PDF Berita Acara Serah Terima'}
              </p>
            </div>
          </div>
          <input
            type="file"
            accept="application/pdf,.pdf"
            onChange={(e) => void handleSelectBastFile(e)}
            className="sr-only"
          />
          <div className="flex items-center justify-between text-xs font-semibold text-teal-800 pt-2 border-t border-slate-200/70">
            <span>{bastFile ? 'Ganti PDF BAST' : 'Pilih PDF BAST...'}</span>
            {bastFile && <span className="font-mono text-teal-700">Terbaca</span>}
          </div>
        </label>
      </div>

      {/* Formulir Review Wajib Sebelum Simpan */}
      {review && (
        <form onSubmit={handleSubmitPo} className="space-y-6 pt-4 border-t border-slate-200">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Review Hasil Pembacaan PDF
              </h2>
              <p className="text-xs text-slate-600">
                Periksa dan lengkapi seluruh kolom sebelum disimpan ke database.
              </p>
            </div>
            <button
              type="button"
              onClick={handleResetUpload}
              className="text-xs text-slate-600 hover:text-slate-900 underline cursor-pointer"
            >
              Reset Berkas
            </button>
          </div>

          {poMismatchError && (
            <div
              role="alert"
              className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800 flex items-start gap-2.5"
            >
              <AlertCircle
                className="w-4 h-4 text-red-700 shrink-0 mt-0.5"
                aria-hidden="true"
              />
              <span>{poMismatchError}</span>
            </div>
          )}

          {isDuplicatePo && (
            <div
              role="alert"
              className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800 flex items-start gap-2.5"
            >
              <AlertCircle
                className="w-4 h-4 text-red-700 shrink-0 mt-0.5"
                aria-hidden="true"
              />
              <span>
                Nomor PO <span className="font-mono font-semibold">{review.nomorPO}</span>{' '}
                sudah pernah disimpan dan tidak diperbolehkan ganda.
              </span>
            </div>
          )}

          {isDuplicateBast && (
            <div
              role="alert"
              className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800 flex items-start gap-2.5"
            >
              <AlertCircle
                className="w-4 h-4 text-red-700 shrink-0 mt-0.5"
                aria-hidden="true"
              />
              <span>
                Nomor BAST{' '}
                <span className="font-mono font-semibold">{review.nomorBastAsli}</span>{' '}
                sudah pernah diunggah dan tidak diperbolehkan ganda.
              </span>
            </div>
          )}

          {poCheckError && (
            <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800">
              {poCheckError}
            </div>
          )}

          {/* Blok Info Dokumen PO & BAST */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            <div className="space-y-1">
              <label className="block text-xs font-medium text-slate-700">
                Nomor PO / SP *
              </label>
              <input
                type="text"
                required
                maxLength={80}
                value={review.nomorPO}
                onChange={(e) =>
                  setReview({ ...review, nomorPO: e.target.value })
                }
                placeholder="PO6A8713986FF83"
                className={`w-full min-h-[44px] px-3 py-2 rounded-xl border font-mono text-sm focus:outline-none focus:ring-2 ${
                  isDuplicatePo
                    ? 'border-red-400 text-red-900 focus:ring-red-600'
                    : 'border-slate-300 text-slate-900 focus:ring-teal-700'
                }`}
              />
              {isCheckingPo && (
                <p className="text-[11px] text-slate-500">
                  Memeriksa nomor PO...
                </p>
              )}
            </div>

            <div className="space-y-1">
              <label className="block text-xs font-medium text-slate-700">
                Nomor BAST Asli (PDF)
              </label>
              <input
                type="text"
                maxLength={100}
                value={review.nomorBastAsli}
                onChange={(e) =>
                  setReview({ ...review, nomorBastAsli: e.target.value })
                }
                placeholder="11434737/BAST/..."
                className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-slate-300 font-mono text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-700"
              />
            </div>

            <div className="space-y-1">
              <label className="block text-xs font-medium text-slate-700">
                Tanggal PO
              </label>
              <input
                type="date"
                value={review.tanggalPO}
                onChange={(e) =>
                  setReview({ ...review, tanggalPO: e.target.value })
                }
                className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-slate-300 font-mono text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-700"
              />
            </div>

            <div className="space-y-1">
              <label className="block text-xs font-medium text-slate-700">
                Tanggal BAST / Terima *
              </label>
              <input
                type="date"
                required
                value={review.tanggalBast}
                onChange={(e) =>
                  setReview({ ...review, tanggalBast: e.target.value })
                }
                className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-slate-300 font-mono text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-700"
              />
            </div>

            <div className="sm:col-span-2 lg:col-span-4 space-y-1">
              <label className="block text-xs font-medium text-slate-700">
                Sumber Dana
              </label>
              <input
                type="text"
                maxLength={100}
                value={review.sumberDana}
                onChange={(e) =>
                  setReview({ ...review, sumberDana: e.target.value })
                }
                placeholder="Contoh: BOP PAUD Reguler / BOS Reguler"
                className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-700"
              />
            </div>
          </div>

          {/* Blok Identitas Lembaga (Sinkron ke Master Lembaga) */}
          <div className="pt-4 border-t border-slate-200 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Building2
                  className="w-4 h-4 text-teal-700 shrink-0"
                  aria-hidden="true"
                />
                <h3 className="text-sm font-semibold text-slate-900">
                  Data Lembaga / Satdik (Sinkron ke Master Lembaga)
                </h3>
              </div>
              <span className="text-xs text-slate-600">
                {matchedMasterLembaga
                  ? `Cocok dengan Master: ${matchedMasterLembaga.nama}`
                  : 'Lembaga baru · otomatis didaftarkan ke Master Lembaga'}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
              <div className="space-y-1">
                <label className="block text-xs font-medium text-slate-700">
                  Nama Lembaga *
                </label>
                <input
                  type="text"
                  required
                  maxLength={160}
                  value={review.lembaga.nama}
                  onChange={(e) =>
                    setReview({
                      ...review,
                      lembaga: { ...review.lembaga, nama: e.target.value },
                    })
                  }
                  className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-700"
                />
              </div>

              <div className="space-y-1">
                <label className="block text-xs font-medium text-slate-700">
                  Penanggung Jawab / Customer *
                </label>
                <input
                  type="text"
                  required
                  maxLength={120}
                  value={review.lembaga.penanggungJawab}
                  onChange={(e) =>
                    setReview({
                      ...review,
                      lembaga: {
                        ...review.lembaga,
                        penanggungJawab: e.target.value,
                      },
                    })
                  }
                  className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-700"
                />
              </div>

              <div className="space-y-1">
                <label className="block text-xs font-medium text-slate-700">
                  Nomor HP *
                </label>
                <input
                  type="tel"
                  required
                  maxLength={40}
                  value={review.lembaga.noHp}
                  onChange={(e) =>
                    setReview({
                      ...review,
                      lembaga: { ...review.lembaga, noHp: e.target.value },
                    })
                  }
                  className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-slate-300 font-mono text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-700"
                />
              </div>

              <div className="space-y-1">
                <label className="block text-xs font-medium text-slate-700">
                  NPSN
                </label>
                <input
                  type="text"
                  maxLength={30}
                  value={review.lembaga.npsn}
                  onChange={(e) =>
                    setReview({
                      ...review,
                      lembaga: { ...review.lembaga, npsn: e.target.value },
                    })
                  }
                  className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-slate-300 font-mono text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-700"
                />
              </div>

              <div className="space-y-1">
                <label className="block text-xs font-medium text-slate-700">
                  NPWP
                </label>
                <input
                  type="text"
                  maxLength={30}
                  value={review.lembaga.npwp}
                  onChange={(e) =>
                    setReview({
                      ...review,
                      lembaga: { ...review.lembaga, npwp: e.target.value },
                    })
                  }
                  className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-slate-300 font-mono text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-700"
                />
              </div>

              <div className="sm:col-span-2 lg:col-span-3 space-y-1">
                <label className="block text-xs font-medium text-slate-700">
                  Alamat Lengkap *
                </label>
                <input
                  type="text"
                  required
                  maxLength={300}
                  value={review.lembaga.alamat}
                  onChange={(e) =>
                    setReview({
                      ...review,
                      lembaga: { ...review.lembaga, alamat: e.target.value },
                    })
                  }
                  className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-700"
                />
              </div>
            </div>
          </div>

          {/* Blok Rincian Barang */}
          <div className="pt-4 border-t border-slate-200 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-900">
                Rincian Barang ({review.items.length} baris)
              </h3>
              <button
                type="button"
                onClick={() =>
                  setReview({
                    ...review,
                    items: [...review.items, makeReviewRow()],
                  })
                }
                className="inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-300 text-xs font-medium text-slate-800 hover:bg-slate-50 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Tambah Baris</span>
              </button>
            </div>

            <div className="divide-y divide-slate-200">
              {review.items.map((item, idx) => {
                const maxAllowed = Math.min(item.qtyPo, item.qtyDiterima);
                const invalidQty = item.qtyDitagih > maxAllowed;
                const diffQty =
                  item.qtyDitagih !== item.qtyDiterima ||
                  item.qtyDiterima !== item.qtyPo;

                return (
                  <div key={item.rowKey} className="py-3.5 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-500">
                        Item #{idx + 1}
                      </span>
                      {review.items.length > 1 && (
                        <button
                          type="button"
                          onClick={() =>
                            setReview({
                              ...review,
                              items: review.items.filter(
                                (r) => r.rowKey !== item.rowKey,
                              ),
                            })
                          }
                          className="text-xs text-red-600 hover:text-red-800 inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Hapus</span>
                        </button>
                      )}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                      <div className="sm:col-span-4 space-y-1">
                        <label className="block text-xs text-slate-600">
                          Nama Barang *
                        </label>
                        <input
                          type="text"
                          required
                          maxLength={160}
                          value={item.namaBarang}
                          onChange={(e) =>
                            updateItem(item.rowKey, {
                              namaBarang: e.target.value,
                            })
                          }
                          className="w-full min-h-[42px] px-3 py-1.5 rounded-xl border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-700"
                        />
                      </div>

                      <div className="sm:col-span-2 space-y-1">
                        <label className="block text-xs text-slate-600">
                          Satuan *
                        </label>
                        <input
                          type="text"
                          required
                          maxLength={40}
                          value={item.satuan}
                          onChange={(e) =>
                            updateItem(item.rowKey, { satuan: e.target.value })
                          }
                          className="w-full min-h-[42px] px-3 py-1.5 rounded-xl border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-700"
                        />
                      </div>

                      <div className="sm:col-span-1 space-y-1">
                        <label className="block text-xs text-slate-600">
                          Qty PO
                        </label>
                        <input
                          type="text"
                          inputMode="numeric"
                          value={String(item.qtyPo)}
                          onChange={(e) =>
                            updateItem(item.rowKey, {
                              qtyPo: parseIntegerInput(e.target.value),
                            })
                          }
                          className="w-full min-h-[42px] px-2.5 py-1.5 rounded-xl border border-slate-300 font-mono tabular-nums text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-700"
                        />
                      </div>

                      <div className="sm:col-span-1 space-y-1">
                        <label className="block text-xs text-slate-600">
                          Terima
                        </label>
                        <input
                          type="text"
                          inputMode="numeric"
                          value={String(item.qtyDiterima)}
                          onChange={(e) =>
                            updateItem(item.rowKey, {
                              qtyDiterima: parseIntegerInput(e.target.value),
                            })
                          }
                          className="w-full min-h-[42px] px-2.5 py-1.5 rounded-xl border border-slate-300 font-mono tabular-nums text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-700"
                        />
                      </div>

                      <div className="sm:col-span-1 space-y-1">
                        <label className="block text-xs text-slate-600">
                          Ditagih
                        </label>
                        <input
                          type="text"
                          inputMode="numeric"
                          value={String(item.qtyDitagih)}
                          onChange={(e) =>
                            updateItem(item.rowKey, {
                              qtyDitagih: parseIntegerInput(e.target.value),
                            })
                          }
                          className={`w-full min-h-[42px] px-2.5 py-1.5 rounded-xl border font-mono tabular-nums text-sm focus:outline-none focus:ring-2 ${
                            invalidQty
                              ? 'border-red-400 text-red-900 focus:ring-red-600'
                              : 'border-slate-300 text-slate-900 focus:ring-teal-700'
                          }`}
                        />
                      </div>

                      <div className="sm:col-span-3 space-y-1">
                        <label className="block text-xs text-slate-600">
                          Harga Satuan (Rp)
                        </label>
                        <input
                          type="text"
                          inputMode="numeric"
                          value={
                            item.hargaSatuan === 0 ? '' : String(item.hargaSatuan)
                          }
                          onChange={(e) =>
                            updateItem(item.rowKey, {
                              hargaSatuan: parseIntegerInput(e.target.value),
                            })
                          }
                          className="w-full min-h-[42px] px-3 py-1.5 rounded-xl border border-slate-300 font-mono tabular-nums text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-700"
                        />
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span>
                        {invalidQty ? (
                          <span className="text-red-700 font-medium">
                            Qty ditagih tidak boleh melebihi min(Qty PO{' '}
                            {item.qtyPo}, Qty Terima {item.qtyDiterima}).
                          </span>
                        ) : diffQty ? (
                          <span className="text-amber-700 font-medium">
                            Selisih qty: PO {item.qtyPo} · BAST mencatat{' '}
                            {item.qtyDiterima} · Nota menagih {item.qtyDitagih}.
                          </span>
                        ) : (
                          <span className="text-slate-500">
                            PO, BAST, dan Nota mencatat jumlah yang sama.
                          </span>
                        )}
                      </span>
                      <span className="font-mono tabular-nums text-slate-700 font-medium">
                        Subtotal Tagih:{' '}
                        {formatRupiah(item.qtyDitagih * item.hargaSatuan)}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Blok Pajak & Nilai Bersih */}
          <div className="pt-4 border-t border-slate-200 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-900">
                Rincian Pajak &amp; Nilai Transaksi
              </h3>
              <button
                type="button"
                onClick={() =>
                  setReview({ ...review, bruto: computedStats.itemsSum })
                }
                className="text-xs font-medium text-teal-700 hover:text-teal-800 cursor-pointer"
              >
                Gunakan Subtotal Item ({formatRupiah(computedStats.itemsSum)})
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
              <div className="space-y-1">
                <label className="block text-xs font-medium text-slate-700">
                  Total Bruto / Pembayaran (Rp) *
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  value={review.bruto === 0 ? '' : String(review.bruto)}
                  onChange={(e) =>
                    setReview({
                      ...review,
                      bruto: parseIntegerInput(e.target.value),
                    })
                  }
                  className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-slate-300 font-mono tabular-nums text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-700"
                />
              </div>

              <div className="space-y-1">
                <label className="block text-xs font-medium text-slate-700">
                  PPN (Rp)
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  value={review.ppn === 0 ? '' : String(review.ppn)}
                  onChange={(e) =>
                    setReview({
                      ...review,
                      ppn: parseIntegerInput(e.target.value),
                    })
                  }
                  className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-slate-300 font-mono tabular-nums text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-700"
                />
              </div>

              <div className="space-y-1">
                <label className="block text-xs font-medium text-slate-700">
                  PPh Pasal 22 (Rp)
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  value={review.pph22 === 0 ? '' : String(review.pph22)}
                  onChange={(e) =>
                    setReview({
                      ...review,
                      pph22: parseIntegerInput(e.target.value),
                    })
                  }
                  className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-slate-300 font-mono tabular-nums text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-700"
                />
              </div>

              <div className="space-y-1">
                <label className="block text-xs font-medium text-slate-600">
                  DPP Nilai Lain (Rp)
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  value={
                    review.dppNilaiLain === 0 ? '' : String(review.dppNilaiLain)
                  }
                  onChange={(e) =>
                    setReview({
                      ...review,
                      dppNilaiLain: parseIntegerInput(e.target.value),
                    })
                  }
                  className="w-full min-h-[42px] px-3 py-1.5 rounded-xl border border-slate-200 font-mono tabular-nums text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-teal-700"
                />
              </div>

              <div className="space-y-1">
                <label className="block text-xs font-medium text-slate-600">
                  DPP PPh (Rp)
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  value={review.dppPph === 0 ? '' : String(review.dppPph)}
                  onChange={(e) =>
                    setReview({
                      ...review,
                      dppPph: parseIntegerInput(e.target.value),
                    })
                  }
                  className="w-full min-h-[42px] px-3 py-1.5 rounded-xl border border-slate-200 font-mono tabular-nums text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-teal-700"
                />
              </div>

              <div className="space-y-1">
                <label className="block text-xs font-medium text-slate-600">
                  Biaya Pengiriman (Rp)
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  value={
                    review.biayaPengiriman === 0
                      ? ''
                      : String(review.biayaPengiriman)
                  }
                  onChange={(e) =>
                    setReview({
                      ...review,
                      biayaPengiriman: parseIntegerInput(e.target.value),
                    })
                  }
                  className="w-full min-h-[42px] px-3 py-1.5 rounded-xl border border-slate-200 font-mono tabular-nums text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-teal-700"
                />
              </div>
            </div>
          </div>

          {/* Opsi Upload Google Drive */}
          <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            {driveToken ? (
              <label className="flex items-start gap-2.5 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={uploadToDrive}
                  onChange={(e) => setUploadToDrive(e.target.checked)}
                  className="mt-0.5 w-4 h-4 accent-teal-700"
                />
                <span>
                  Simpan arsip PDF asli ke Google Drive (
                  <span className="font-mono">
                    {driveConfig?.rootName || 'Gangsar Jaya'}/
                    {driveConfig?.poName || 'PO'}
                  </span>{' '}
                  &amp;{' '}
                  <span className="font-mono">
                    {driveConfig?.rootName || 'Gangsar Jaya'}/
                    {driveConfig?.bastName || 'BAST'}
                  </span>
                  ).
                </span>
              </label>
            ) : (
              <>
                <div className="text-xs text-slate-700 space-y-0.5">
                  <p className="font-semibold text-slate-900">
                    Token Google Drive belum aktif di sesi ini
                  </p>
                  <p>
                    Sambungkan Google Drive agar PDF PO &amp; BAST ikut diunggah
                    ke folder{' '}
                    <span className="font-mono">
                      {driveConfig?.rootName || 'Gangsar Jaya'}
                    </span>{' '}
                    saat transaksi disimpan.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void onSwitchAccount()}
                  disabled={isSwitchingAccount}
                  className="inline-flex items-center justify-center gap-2 min-h-[40px] px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-xs font-medium text-slate-800 hover:bg-slate-100 cursor-pointer whitespace-nowrap shrink-0"
                >
                  <CloudUpload className="w-4 h-4 text-teal-700" aria-hidden="true" />
                  <span>
                    {isSwitchingAccount
                      ? 'Menyambungkan...'
                      : 'Sambungkan Google Drive'}
                  </span>
                </button>
              </>
            )}
          </div>

          {submitError && (
            <div
              role="alert"
              className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-sm text-red-800 flex items-start gap-2.5"
            >
              <AlertCircle
                className="w-4 h-4 text-red-700 shrink-0 mt-0.5"
                aria-hidden="true"
              />
              <span>{submitError}</span>
            </div>
          )}

          {/* Ringkasan Nilai Bersih & Tombol Simpan */}
          <div className="hero-teal-band rounded-2xl p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div className="space-y-1">
              <p className="text-xs text-teal-100/90">
                Nilai Bersih (Bruto {formatRupiah(review.bruto)} − PPN{' '}
                {formatRupiah(review.ppn)} − PPh 22{' '}
                {formatRupiah(review.pph22)})
              </p>
              <p
                className={`text-2xl sm:text-3xl font-bold font-mono tabular-nums ${
                  computedStats.nilaiBersih < 0
                    ? 'text-red-200'
                    : 'text-white'
                }`}
              >
                {formatRupiah(computedStats.nilaiBersih)}
              </p>
            </div>

            <button
              type="submit"
              disabled={
                isSaving ||
                isDuplicatePo ||
                isDuplicateBast ||
                Boolean(poMismatchError) ||
                computedStats.hasInvalidQty ||
                computedStats.nilaiBersih < 0 ||
                !poFile ||
                !bastFile
              }
              className="inline-flex items-center justify-center gap-2 min-h-[48px] px-6 py-3 rounded-xl bg-white text-teal-950 text-sm font-semibold hover:bg-teal-50 shadow-sm transition-all duration-150 cursor-pointer disabled:opacity-60 whitespace-nowrap"
            >
              {isSaving ? (
                <>
                  <Loader2
                    className="w-4 h-4 animate-spin shrink-0"
                    aria-hidden="true"
                  />
                  <span>{saveStepLabel || 'Menyimpan transaksi PO...'}</span>
                </>
              ) : (
                <>
                  <Receipt className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>Simpan Transaksi PO &amp; Sinkron Master</span>
                </>
              )}
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
