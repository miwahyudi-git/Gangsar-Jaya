import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { parseDdmmyyyyToIso, parseRupiahText } from './format';

GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export interface ParsedPoItem {
  namaBarang: string;
  qtyPo: number;
  satuan: string;
  hargaSatuan: number;
}

export interface ParsedPoData {
  detectedType: 'PO' | 'BAST' | 'UNKNOWN';
  nomorPO: string;
  tanggalPO: string;
  sumberDana: string;
  lembaga: {
    nama: string;
    penanggungJawab: string;
    alamat: string;
    noHp: string;
    npsn: string;
    npwp: string;
  };
  items: ParsedPoItem[];
  bruto: number;
  ppn: number;
  pph22: number;
  dppNilaiLain: number;
  dppPph: number;
  biayaPengiriman: number;
  rawText: string;
}

export interface ParsedBastItem {
  namaBarang: string;
  qtyPo: number;
  qtyDiterima: number;
  qtyRusak: number;
}

export interface ParsedBastData {
  detectedType: 'PO' | 'BAST' | 'UNKNOWN';
  nomorBastAsli: string;
  nomorPO: string;
  tanggalPO: string;
  tanggalBast: string;
  lembaga: {
    nama: string;
    penanggungJawab: string;
    alamat: string;
    noHp: string;
  };
  items: ParsedBastItem[];
  rawText: string;
}

interface PositionedToken {
  str: string;
  x: number;
  y: number;
}

export async function extractLinesFromPdf(file: File): Promise<string[]> {
  const buffer = await file.arrayBuffer();
  const pdf = await getDocument({ data: buffer }).promise;
  const allLines: string[] = [];

  for (let pageNum = 1; pageNum <= pdf.numPages; pageNum += 1) {
    const page = await pdf.getPage(pageNum);
    const content = await page.getTextContent();

    const tokens: PositionedToken[] = [];
    for (const item of content.items) {
      if ('str' in item && item.str.trim()) {
        const transform = item.transform as number[];
        tokens.push({
          str: item.str.trim(),
          x: transform[4] ?? 0,
          y: transform[5] ?? 0,
        });
      }
    }

    // Kelompokkan token berdasarkan baris (toleransi koordinat Y <= 3pt)
    tokens.sort((a, b) => b.y - a.y || a.x - b.x);
    const rows: PositionedToken[][] = [];
    for (const token of tokens) {
      const lastRow = rows[rows.length - 1];
      if (!lastRow || Math.abs(lastRow[0].y - token.y) > 3.5) {
        rows.push([token]);
      } else {
        lastRow.push(token);
      }
    }

    for (const row of rows) {
      row.sort((a, b) => a.x - b.x);
      const lineText = row.map((t) => t.str).join(' ').replace(/\s+/g, ' ').trim();
      if (lineText) {
        allLines.push(lineText);
      }
    }
  }

  return allLines;
}

function findAfterLabel(lines: string[], regex: RegExp): string {
  for (const line of lines) {
    const m = line.match(regex);
    if (m && m[1]) {
      return m[1].trim();
    }
  }
  return '';
}

function findLastCurrencyAfterLabel(lines: string[], regex: RegExp): number {
  for (const line of lines) {
    const m = line.match(regex);
    if (m && m[1]) {
      return parseRupiahText(m[1]);
    }
  }
  return 0;
}

export async function parsePoPdf(file: File): Promise<ParsedPoData> {
  const lines = await extractLinesFromPdf(file);
  const rawText = lines.join('\n');

  const looksLikeBast =
    /BERITA\s+ACARA\s+SERAH\s+TERIMA/i.test(rawText) ||
    (/PIHAK\s+PERTAMA/i.test(rawText) && /PIHAK\s+KEDUA/i.test(rawText));
  const looksLikePo =
    /SURAT\s+PESANAN/i.test(rawText) ||
    /RINCIAN\s+PEKERJAAN/i.test(rawText) ||
    /Nomor\s+SP\s*:/i.test(rawText);
  const detectedType: 'PO' | 'BAST' | 'UNKNOWN' =
    looksLikeBast && !looksLikePo ? 'BAST' : looksLikePo ? 'PO' : 'UNKNOWN';

  const nomorPO =
    findAfterLabel(lines, /Nomor\s+(?:SP|PO|Surat\s+Pesanan)\s*:\s*([A-Z0-9\-\/]+)/i) ||
    findAfterLabel(lines, /\b(PO[A-Z0-9]{6,})\b/);

  const tanggalPoRaw = findAfterLabel(
    lines,
    /Tanggal\s+(?:SP|PO|Pemesanan)\s*:\s*(\d{1,2}[\/\-]\d{1,2}[\/\-]\d{4})/i,
  );
  const tanggalPO = parseDdmmyyyyToIso(tanggalPoRaw);

  const sumberDana = findAfterLabel(lines, /Sumber\s+Dana\s*:\s*(.+)$/i);

  // Ekstraksi blok Pembeli (Satdik)
  const penanggungJawab =
    findAfterLabel(lines, /Nama\s+Perwakilan\s+Satdik\s*:\s*(.+)$/i) ||
    findAfterLabel(lines, /Nama\s+Pelaksana\s*:\s*(.+)$/i);

  const namaSatdik =
    findAfterLabel(lines, /Nama\s+Satdik\s*:\s*(.+)$/i) ||
    findAfterLabel(lines, /Nama\s+Satuan\s+Pendidikan\s*:\s*(.+)$/i);

  const npsn = findAfterLabel(lines, /NPSN\s+Satdik\s*:\s*([0-9]+)/i);
  const noHp = findAfterLabel(lines, /Kontak\s+Satdik\s*:\s*([0-9+\-\s]+)/i);
  const npwp = findAfterLabel(lines, /NPWP\s+Satdik\s*:\s*([0-9.\-]+)/i);

  // Alamat Satdik sering terpecah dua baris sebelum "NPSN Satdik"
  let alamat = '';
  const alamatStartIdx = lines.findIndex((l) => /Alamat\s+Satdik\s*:/i.test(l));
  if (alamatStartIdx >= 0) {
    const firstPart = lines[alamatStartIdx].replace(/^.*Alamat\s+Satdik\s*:\s*/i, '').trim();
    const parts = [firstPart];
    for (let i = alamatStartIdx + 1; i < Math.min(alamatStartIdx + 4, lines.length); i += 1) {
      const nextLine = lines[i];
      if (/^(NPSN|Kontak|NPWP)\s+Satdik/i.test(nextLine)) break;
      // Hindari teks kolom kiri "Penyedia" bila satu baris gabungan
      const cleanedNext = nextLine
        .replace(/Kontak\s+Penyedia\s*:\s*\S+/i, '')
        .replace(/NPWP\s+Penyedia\s*:\s*\S+/i, '')
        .trim();
      if (cleanedNext) parts.push(cleanedNext);
    }
    alamat = parts.join(' ').replace(/\s+/g, ' ').trim();
  }

  // Ekstraksi rincian item pekerjaan
  const items: ParsedPoItem[] = [];
  const rincianIdx = lines.findIndex((l) => /RINCIAN\s+PEKERJAAN/i.test(l));
  const summaryStartIdx = lines.findIndex(
    (l, idx) =>
      idx > rincianIdx &&
      (/^(Total\s+Harga|Total\s+Pembayaran|Terbilang)\b/i.test(l) ||
        /^Total\s+Harga\s+Rp/i.test(l)),
  );
  const tableLines =
    rincianIdx >= 0
      ? lines.slice(rincianIdx + 1, summaryStartIdx > rincianIdx ? summaryStartIdx : lines.length)
      : [];

  // Pola baris utama item SIPLah: "<No> <Nama Barang> ... <QTY> <SATUAN> Rp. <Harga> Rp. <Total>"
  let currentItem: ParsedPoItem | null = null;
  for (const line of tableLines) {
    if (/^(No|Uraian|Barang\/Jasa|Jumlah|Satuan|Harga)\b/i.test(line)) continue;
    const itemLineMatch = line.match(
      /^(\d+)\s+(.+?)\s+(\d+)\s+([A-Za-z]+)\s+Rp\.?\s*([\d.,]+)\s+Rp\.?\s*([\d.,]+)$/i,
    );
    if (itemLineMatch) {
      if (currentItem) items.push(currentItem);
      currentItem = {
        namaBarang: itemLineMatch[2].trim(),
        qtyPo: Number.parseInt(itemLineMatch[3], 10) || 1,
        satuan: itemLineMatch[4].trim().toUpperCase(),
        hargaSatuan: parseRupiahText(itemLineMatch[5]),
      };
      continue;
    }

    // Pola baris item tanpa total akhir atau baris pembuka sebelum sub-detail DPP
    const startItemOnly = line.match(/^(\d+)\s+([A-Za-z0-9].+)$/);
    if (
      startItemOnly &&
      !/^DPP\s+/i.test(startItemOnly[2]) &&
      !/^PPN/i.test(startItemOnly[2])
    ) {
      if (currentItem) items.push(currentItem);
      // Cek jika bagian belakang baris sudah mengandung QTY SATUAN Rp Harga Rp Total
      const inlineTail = startItemOnly[2].match(
        /^(.+?)\s+(\d+)\s+([A-Za-z]+)\s+Rp\.?\s*([\d.,]+)\s+Rp\.?\s*([\d.,]+)$/i,
      );
      if (inlineTail) {
        currentItem = {
          namaBarang: inlineTail[1].trim(),
          qtyPo: Number.parseInt(inlineTail[2], 10) || 1,
          satuan: inlineTail[3].trim().toUpperCase(),
          hargaSatuan: parseRupiahText(inlineTail[4]),
        };
      } else {
        currentItem = {
          namaBarang: startItemOnly[2].trim(),
          qtyPo: 1,
          satuan: 'PCS',
          hargaSatuan: 0,
        };
      }
      continue;
    }

    // Cek jika qty/satuan/harga muncul di baris terpisah atau sejajar dengan DPP/PPN
    const tailQtyPrice = line.match(
      /(?:^|\s)(\d+)\s+([A-Za-z]+)\s+Rp\.?\s*([\d.,]+)\s+Rp\.?\s*([\d.,]+)$/i,
    );
    if (tailQtyPrice && currentItem) {
      currentItem.qtyPo = Number.parseInt(tailQtyPrice[1], 10) || currentItem.qtyPo;
      currentItem.satuan = tailQtyPrice[2].trim().toUpperCase();
      currentItem.hargaSatuan = parseRupiahText(tailQtyPrice[3]);
    }
  }
  if (currentItem) items.push(currentItem);

  const summaryLines =
    summaryStartIdx >= 0 ? lines.slice(summaryStartIdx) : lines;

  const totalPembayaran = findLastCurrencyAfterLabel(
    summaryLines,
    /Total\s+Pembayaran\s+Rp\.?\s*([\d.,]+)/i,
  );
  const totalHarga = findLastCurrencyAfterLabel(
    summaryLines,
    /Total\s+Harga\s+Rp\.?\s*([\d.,]+)/i,
  );
  const bruto = totalPembayaran || totalHarga;

  const ppn =
    findLastCurrencyAfterLabel(
      summaryLines,
      /PPN(?:\s*\([^)]*\))?\s*:?\s*Rp\.?\s*([\d.,]+)/i,
    ) ||
    findLastCurrencyAfterLabel(
      lines,
      /^PPN(?:\s*\([^)]*\))?\s*:?\s*Rp\.?\s*([\d.,]+)/i,
    );
  const pph22 = findLastCurrencyAfterLabel(
    lines,
    /PPh(?:\s+Pasal)?\s*22\s*:?\s*Rp\.?\s*([\d.,]+)/i,
  );
  const dppNilaiLain =
    findLastCurrencyAfterLabel(
      summaryLines,
      /DPP\s+Nilai\s+Lain\s*:?\s*Rp\.?\s*([\d.,]+)/i,
    ) ||
    findLastCurrencyAfterLabel(
      lines,
      /^DPP\s+Nilai\s+Lain\s*:?\s*Rp\.?\s*([\d.,]+)/i,
    );
  const dppPph =
    findLastCurrencyAfterLabel(
      summaryLines,
      /DPP\s+PPH\s*:?\s*Rp\.?\s*([\d.,]+)/i,
    ) ||
    findLastCurrencyAfterLabel(
      lines,
      /^DPP\s+PPH\s*:?\s*Rp\.?\s*([\d.,]+)/i,
    );
  const biayaPengiriman = findLastCurrencyAfterLabel(
    summaryLines,
    /Biaya\s+Pengiriman\s*:?\s*Rp\.?\s*([\d.,]+)/i,
  );

  return {
    detectedType,
    nomorPO,
    tanggalPO,
    sumberDana,
    lembaga: {
      nama: namaSatdik,
      penanggungJawab,
      alamat,
      noHp,
      npsn,
      npwp,
    },
    items,
    bruto,
    ppn,
    pph22,
    dppNilaiLain,
    dppPph,
    biayaPengiriman,
    rawText,
  };
}

export async function parseBastPdf(file: File): Promise<ParsedBastData> {
  const lines = await extractLinesFromPdf(file);
  const rawText = lines.join('\n');

  const looksLikeBast =
    /BERITA\s+ACARA\s+SERAH\s+TERIMA/i.test(rawText) ||
    (/PIHAK\s+PERTAMA/i.test(rawText) && /PIHAK\s+KEDUA/i.test(rawText));
  const looksLikePo =
    /SURAT\s+PESANAN/i.test(rawText) ||
    /Total\s+Pembayaran\s+Rp/i.test(rawText);
  const detectedType: 'PO' | 'BAST' | 'UNKNOWN' =
    looksLikePo && !looksLikeBast ? 'PO' : looksLikeBast ? 'BAST' : 'UNKNOWN';

  const nomorBastAsli = findAfterLabel(lines, /^NO\s*:\s*([^\s]+)$/i);
  const nomorPO =
    findAfterLabel(lines, /Nomor\s+Surat\s+Pesanan\s*:\s*([A-Z0-9\-\/]+)/i) ||
    findAfterLabel(lines, /Nomor\s+PO\s*:\s*([A-Z0-9\-\/]+)/i);

  const tanggalPoRaw = findAfterLabel(
    lines,
    /Tanggal\s+Pemesanan\s*:\s*(\d{1,2}[\/\-]\d{1,2}[\/\-]\d{4})/i,
  );
  const tanggalPO = parseDdmmyyyyToIso(tanggalPoRaw);

  const tanggalBastRaw =
    findAfterLabel(
      lines,
      /Tanggal\s+Barang\s+diterima\s*:\s*(\d{1,2}[\/\-]\d{1,2}[\/\-]\d{4})/i,
    ) ||
    findAfterLabel(
      lines,
      /Tanggal\s+BAST\s*:\s*(\d{1,2}[\/\-]\d{1,2}[\/\-]\d{4})/i,
    );
  const tanggalBast = parseDdmmyyyyToIso(tanggalBastRaw);

  // Blok PIHAK KEDUA (dimulai setelah "2. Nama :")
  const pihak2Idx = lines.findIndex((l) => /^2\.\s*Nama\s*:/i.test(l));
  const pihak2Lines = pihak2Idx >= 0 ? lines.slice(pihak2Idx, pihak2Idx + 8) : lines;

  const penanggungJawab = findAfterLabel(pihak2Lines, /^2\.\s*Nama\s*:\s*(.+)$/i);
  const namaSatdik = findAfterLabel(pihak2Lines, /Nama\s+Satdik\s*:\s*(.+)$/i);
  const alamat = findAfterLabel(pihak2Lines, /Alamat\s+Satdik\s*:\s*(.+)$/i);
  const noHp = findAfterLabel(pihak2Lines, /No\.?\s*Telepon\s*:\s*([0-9+\-\s]+)/i);

  // Ekstraksi Lampiran Rincian Pekerjaan (BAST)
  const items: ParsedBastItem[] = [];
  const lampiranIdx = lines.findIndex((l) => /Lampiran\s+Rincian\s+Pekerjaan/i.test(l));
  const tableLines = lampiranIdx >= 0 ? lines.slice(lampiranIdx + 1) : [];

  for (const line of tableLines) {
    if (/^(No|Barang\/jasa|Jumlah|Kondisi|https?:)/i.test(line)) continue;
    const m = line.match(/^(\d+)\s+(.+?)\s+(\d+)\s+(\d+)\s+(\d+)$/);
    if (m) {
      items.push({
        namaBarang: m[2].trim(),
        qtyPo: Number.parseInt(m[3], 10) || 0,
        qtyDiterima: Number.parseInt(m[4], 10) || 0,
        qtyRusak: Number.parseInt(m[5], 10) || 0,
      });
    }
  }

  return {
    detectedType,
    nomorBastAsli,
    nomorPO,
    tanggalPO,
    tanggalBast,
    lembaga: {
      nama: namaSatdik,
      penanggungJawab,
      alamat,
      noHp,
    },
    items,
    rawText,
  };
}
