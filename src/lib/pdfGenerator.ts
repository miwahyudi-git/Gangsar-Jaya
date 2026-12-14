import { jsPDF } from 'jspdf';
import {
  formatRibuan,
  formatRupiah,
  formatTanggalIdLengkap,
  formatTanggalSlashShort,
} from './format';
import type { ProfilUsaha, Transaksi } from '../types/gangsar';

export interface GenerateSuratJalanOptions {
  nomorSuratJalan: string;
  tanggalSuratJalan: string;
  keteranganByRow?: Record<number, string>;
}

export interface GenerateNotaOptions {
  tanggalNota: string;
  includeTaxNote?: boolean;
}

function detectImageFormat(dataUrl: string): 'PNG' | 'JPEG' | 'WEBP' {
  if (dataUrl.startsWith('data:image/jpeg')) return 'JPEG';
  if (dataUrl.startsWith('data:image/webp')) return 'WEBP';
  return 'PNG';
}

function drawCompanyAndCustomerHeader(
  doc: jsPDF,
  profil: ProfilUsaha,
  tx: Transaksi,
): number {
  const marginX = 14;
  const topY = 14;

  // 1. Kop Usaha (kiri): Logo opsional + Nama Usaha + Alamat + No HP
  let textStartX = marginX;
  let logoBottomY = topY;

  if (profil.logoDataUrl) {
    try {
      const fmt = detectImageFormat(profil.logoDataUrl);
      doc.addImage(profil.logoDataUrl, fmt, marginX, topY, 18, 18, undefined, 'FAST');
      textStartX = marginX + 21;
      logoBottomY = topY + 18;
    } catch {
      // Abaikan jika logo gagal dirender
      textStartX = marginX;
    }
  }

  const companyName = (profil.namaUsaha || 'GANGSAR JAYA').toUpperCase();
  const maxLeftTextW = 98 - textStartX;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.setTextColor(15, 23, 42);
  const companyLines = doc.splitTextToSize(companyName, maxLeftTextW) as string[];
  let leftY = topY + 4.5;
  for (const line of companyLines) {
    doc.text(line, textStartX, leftY);
    leftY += 5;
  }

  doc.setFont('helvetica', 'italic');
  doc.setFontSize(8.5);
  doc.setTextColor(30, 41, 59);
  if (profil.alamat.trim()) {
    const addrLines = doc.splitTextToSize(
      profil.alamat.trim(),
      maxLeftTextW,
    ) as string[];
    for (const line of addrLines) {
      doc.text(line, textStartX, leftY);
      leftY += 3.7;
    }
  }
  if (profil.noHp.trim()) {
    doc.text(profil.noHp.trim(), textStartX, leftY);
    leftY += 4;
  }

  // 2. Tujuan / Kepada (kanan)
  const rightX = 104;
  const colonX = 119;
  const valX = 122;
  const maxValW = 196 - valX;

  let rightY = topY + 3.5;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(15, 23, 42);
  doc.text('Kepada', rightX, rightY);
  rightY += 5;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.text('YTH', rightX, rightY);
  doc.text(':', colonX, rightY);
  const namaLembagaLines = doc.splitTextToSize(
    tx.snapshotLembaga.nama || '-',
    maxValW,
  ) as string[];
  for (let i = 0; i < namaLembagaLines.length; i += 1) {
    doc.text(namaLembagaLines[i], valX, rightY + i * 4);
  }
  rightY += Math.max(1, namaLembagaLines.length) * 4 + 1.5;

  doc.setFont('helvetica', 'bold');
  doc.text('Alamat', rightX, rightY);
  doc.text(':', colonX, rightY);
  doc.setFont('helvetica', 'normal');
  const alamatLembagaLines = doc.splitTextToSize(
    tx.snapshotLembaga.alamat || '-',
    maxValW,
  ) as string[];
  for (let i = 0; i < alamatLembagaLines.length; i += 1) {
    doc.text(alamatLembagaLines[i], valX, rightY + i * 4);
  }
  rightY += Math.max(1, alamatLembagaLines.length) * 4;

  return Math.max(logoBottomY, leftY, rightY) + 6;
}

function drawCenteredUnderlinedHeading(
  doc: jsPDF,
  title: string,
  y: number,
): void {
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(15, 23, 42);
  doc.text(title, 105, y, { align: 'center' });
  const textWidth = doc.getTextWidth(title);
  doc.setLineWidth(0.45);
  doc.setDrawColor(15, 23, 42);
  doc.line(105 - textWidth / 2, y + 1.2, 105 + textWidth / 2, y + 1.2);
}

function drawFooterSignatures(
  doc: jsPDF,
  startY: number,
  leftRole: string,
  rightRole: string,
  rightName: string,
  leftName = '',
): void {
  doc.setFont('helvetica', 'bolditalic');
  doc.setFontSize(8.8);
  doc.setTextColor(15, 23, 42);
  doc.text('BARANG DITERIMA DENGAN BAIK DAN CUKUP OLEH :', 18, startY);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.text('(Tandatangan dan cap stempel perusahaan)', 18, startY + 4.5);

  const roleY = startY + 13;
  const sigY = roleY + 21;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text(leftRole, 58, roleY, { align: 'center' });
  doc.text(rightRole, 152, roleY, { align: 'center' });

  doc.text(
    leftName.trim() ? `(${leftName.trim()})` : '(                              )',
    58,
    sigY,
    { align: 'center' },
  );
  doc.text(
    rightName.trim()
      ? `(${rightName.trim()})`
      : '(                              )',
    152,
    sigY,
    { align: 'center' },
  );
}

function drawSuratJalanOnCurrentPage(
  doc: jsPDF,
  tx: Transaksi,
  profil: ProfilUsaha,
  opts: GenerateSuratJalanOptions,
): void {
  const afterHeaderY = drawCompanyAndCustomerHeader(doc, profil, tx);
  drawCenteredUnderlinedHeading(doc, 'SURAT JALAN', afterHeaderY);

  const metaY = afterHeaderY + 7;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(15, 23, 42);
  doc.text('Nomor Resi', 18, metaY);
  doc.text(`: ${opts.nomorSuratJalan}`, 44, metaY);

  doc.text('Tanggal', 108, metaY);
  doc.text(`: ${formatTanggalSlashShort(opts.tanggalSuratJalan)}`, 132, metaY);

  doc.text('Order Nomor', 18, metaY + 5);
  doc.text(`: ${tx.nomorPO || '-'}`, 44, metaY + 5);

  // Kolom tabel Surat Jalan (total lebar 182mm, x: 14..196)
  const x0 = 14;
  const cols = [14, 78, 26, 22, 42]; // No, Macam/Jenis Barang, Jumlah Barang, Satuan, Keterangan
  const colEdges = [
    x0,
    x0 + cols[0],
    x0 + cols[0] + cols[1],
    x0 + cols[0] + cols[1] + cols[2],
    x0 + cols[0] + cols[1] + cols[2] + cols[3],
    x0 + 182,
  ];

  const drawTableHeader = (y: number): number => {
    doc.setDrawColor(15, 23, 42);
    doc.setLineWidth(0.75);
    doc.line(x0, y, x0 + 182, y);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    const midY = y + 5.3;
    doc.text('No', (colEdges[0] + colEdges[1]) / 2, midY, { align: 'center' });
    doc.text('Macam/Jenis Barang', (colEdges[1] + colEdges[2]) / 2, midY, {
      align: 'center',
    });
    doc.text('Jumlah Barang', (colEdges[2] + colEdges[3]) / 2, midY, {
      align: 'center',
    });
    doc.text('Satuan', (colEdges[3] + colEdges[4]) / 2, midY, {
      align: 'center',
    });
    doc.text('Keterangan', (colEdges[4] + colEdges[5]) / 2, midY, {
      align: 'center',
    });

    doc.setLineWidth(0.3);
    doc.line(x0, y + 8, x0 + 182, y + 8);
    return y + 8;
  };

  let tableTopY = metaY + 10;
  let bodyStartY = drawTableHeader(tableTopY);
  let curY = bodyStartY;

  const drawVerticalDividers = (yStart: number, yEnd: number) => {
    doc.setLineWidth(0.28);
    doc.setDrawColor(15, 23, 42);
    for (let c = 1; c < colEdges.length - 1; c += 1) {
      doc.line(colEdges[c], yStart, colEdges[c], yEnd);
    }
  };

  const maxPageBodyBottom = 224;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);

  for (let i = 0; i < tx.items.length; i += 1) {
    const item = tx.items[i];
    const namaLines = doc.splitTextToSize(
      item.namaBarang,
      cols[1] - 4,
    ) as string[];
    const ketText = (opts.keteranganByRow?.[i] ?? '').trim();
    const ketLines = ketText
      ? (doc.splitTextToSize(ketText, cols[4] - 4) as string[])
      : [];
    const lineCount = Math.max(1, namaLines.length, ketLines.length);
    const rowH = Math.max(6.2, lineCount * 4.1 + 2.4);

    if (curY + rowH > maxPageBodyBottom) {
      drawVerticalDividers(bodyStartY, curY);
      doc.setLineWidth(0.75);
      doc.line(x0, curY, x0 + 182, curY);

      doc.addPage();
      const nextAfterHeader = drawCompanyAndCustomerHeader(doc, profil, tx);
      drawCenteredUnderlinedHeading(doc, 'SURAT JALAN (Lanjutan)', nextAfterHeader);
      tableTopY = nextAfterHeader + 8;
      bodyStartY = drawTableHeader(tableTopY);
      curY = bodyStartY;
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(9);
    }

    const baselineY = curY + 4.4;
    doc.text(String(i + 1), (colEdges[0] + colEdges[1]) / 2, baselineY, {
      align: 'center',
    });
    for (let l = 0; l < namaLines.length; l += 1) {
      doc.text(namaLines[l], colEdges[1] + 2, baselineY + l * 4.1);
    }
    doc.text(
      String(item.qtyDiterima),
      (colEdges[2] + colEdges[3]) / 2,
      baselineY,
      { align: 'center' },
    );
    doc.text(
      item.satuan || '-',
      (colEdges[3] + colEdges[4]) / 2,
      baselineY,
      { align: 'center' },
    );
    for (let l = 0; l < ketLines.length; l += 1) {
      doc.text(ketLines[l], colEdges[4] + 2, baselineY + l * 4.1);
    }

    curY += rowH;
  }

  // Pertahankan tinggi kotak tabel proporsional seperti contoh formulir
  const minBodyHeight = 104;
  const bodyBottomY = Math.max(curY, bodyStartY + minBodyHeight);
  drawVerticalDividers(bodyStartY, bodyBottomY);
  doc.setLineWidth(0.75);
  doc.line(x0, bodyBottomY, x0 + 182, bodyBottomY);

  drawFooterSignatures(
    doc,
    bodyBottomY + 6,
    'Penerima',
    'Pengirim',
    profil.namaPenandatangan,
  );
}

function drawCurrencyCell(
  doc: jsPDF,
  leftX: number,
  rightX: number,
  y: number,
  amount: number,
  bold = false,
): void {
  doc.setFont('helvetica', bold ? 'bold' : 'normal');
  doc.setFontSize(9);
  doc.text('Rp.', leftX + 2, y);
  doc.text(formatRibuan(amount), rightX - 2, y, { align: 'right' });
}

function drawNotaOnCurrentPage(
  doc: jsPDF,
  tx: Transaksi,
  profil: ProfilUsaha,
  opts: GenerateNotaOptions,
): void {
  const afterHeaderY = drawCompanyAndCustomerHeader(doc, profil, tx);
  drawCenteredUnderlinedHeading(doc, 'NOTA', afterHeaderY);

  const metaY = afterHeaderY + 7;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(15, 23, 42);
  doc.text('Nomor', 22, metaY);
  doc.text(`: ${tx.nomorNota}`, 50, metaY);

  doc.text('Tanggal', 108, metaY);
  doc.text(`: ${formatTanggalSlashShort(opts.tanggalNota)}`, 132, metaY);

  // Kolom tabel Nota (total lebar 182mm, x: 14..196)
  const x0 = 14;
  const cols = [14, 78, 26, 32, 32]; // No, Macam/Jenis Barang, Jumlah Barang, Harga, Total
  const colEdges = [
    x0,
    x0 + cols[0],
    x0 + cols[0] + cols[1],
    x0 + cols[0] + cols[1] + cols[2],
    x0 + cols[0] + cols[1] + cols[2] + cols[3],
    x0 + 182,
  ];

  const drawTableHeader = (y: number): number => {
    doc.setDrawColor(15, 23, 42);
    doc.setLineWidth(0.75);
    doc.line(x0, y, x0 + 182, y);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    const midY = y + 5.3;
    doc.text('No', (colEdges[0] + colEdges[1]) / 2, midY, { align: 'center' });
    doc.text('Macam/Jenis Barang', (colEdges[1] + colEdges[2]) / 2, midY, {
      align: 'center',
    });
    doc.text('Jumlah Barang', (colEdges[2] + colEdges[3]) / 2, midY, {
      align: 'center',
    });
    doc.text('Harga', (colEdges[3] + colEdges[4]) / 2, midY, {
      align: 'center',
    });
    doc.text('Total', (colEdges[4] + colEdges[5]) / 2, midY, {
      align: 'center',
    });

    doc.setLineWidth(0.3);
    doc.line(x0, y + 8, x0 + 182, y + 8);
    return y + 8;
  };

  let tableTopY = metaY + 6;
  let bodyStartY = drawTableHeader(tableTopY);
  let curY = bodyStartY;

  const drawVerticalDividers = (yStart: number, yEnd: number) => {
    doc.setLineWidth(0.28);
    doc.setDrawColor(15, 23, 42);
    for (let c = 1; c < colEdges.length - 1; c += 1) {
      doc.line(colEdges[c], yStart, colEdges[c], yEnd);
    }
  };

  const maxPageBodyBottom = 216;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);

  for (let i = 0; i < tx.items.length; i += 1) {
    const item = tx.items[i];
    const namaLines = doc.splitTextToSize(
      item.namaBarang,
      cols[1] - 4,
    ) as string[];
    const rowH = Math.max(6.2, namaLines.length * 4.1 + 2.4);

    if (curY + rowH > maxPageBodyBottom) {
      drawVerticalDividers(bodyStartY, curY);
      doc.setLineWidth(0.75);
      doc.line(x0, curY, x0 + 182, curY);

      doc.addPage();
      const nextAfterHeader = drawCompanyAndCustomerHeader(doc, profil, tx);
      drawCenteredUnderlinedHeading(doc, 'NOTA (Lanjutan)', nextAfterHeader);
      tableTopY = nextAfterHeader + 8;
      bodyStartY = drawTableHeader(tableTopY);
      curY = bodyStartY;
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(9);
    }

    const baselineY = curY + 4.4;
    doc.text(String(i + 1), (colEdges[0] + colEdges[1]) / 2, baselineY, {
      align: 'center',
    });
    for (let l = 0; l < namaLines.length; l += 1) {
      doc.text(namaLines[l], colEdges[1] + 2, baselineY + l * 4.1);
    }
    doc.text(
      String(item.qtyDitagih),
      (colEdges[2] + colEdges[3]) / 2,
      baselineY,
      { align: 'center' },
    );
    drawCurrencyCell(doc, colEdges[3], colEdges[4], baselineY, item.hargaSatuan);
    drawCurrencyCell(
      doc,
      colEdges[4],
      colEdges[5],
      baselineY,
      item.subtotalTagih,
    );

    curY += rowH;
  }

  const minBodyHeight = 104;
  const bodyBottomY = Math.max(curY, bodyStartY + minBodyHeight);
  drawVerticalDividers(bodyStartY, bodyBottomY);

  // Garis atas baris JUMLAH TOTAL
  doc.setLineWidth(0.45);
  doc.line(x0, bodyBottomY, x0 + 182, bodyBottomY);

  const totalRowH = 7.5;
  const totalBaselineY = bodyBottomY + 5.1;
  doc.setLineWidth(0.28);
  doc.line(colEdges[4], bodyBottomY, colEdges[4], bodyBottomY + totalRowH);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.text('JUMLAH TOTAL', (x0 + colEdges[4]) / 2, totalBaselineY, {
    align: 'center',
  });
  drawCurrencyCell(
    doc,
    colEdges[4],
    colEdges[5],
    totalBaselineY,
    tx.bruto,
    true,
  );

  // Garis tebal penutup tabel
  const tableEndY = bodyBottomY + totalRowH;
  doc.setLineWidth(0.75);
  doc.line(x0, tableEndY, x0 + 182, tableEndY);

  let nextFooterY = tableEndY + 6;
  if (opts.includeTaxNote && tx.sumber === 'PO' && (tx.ppn > 0 || tx.pph22 > 0)) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(71, 85, 105);
    doc.text(
      `Info Pajak PO ${tx.nomorPO}: PPN ${formatRupiah(tx.ppn)} · PPh 22 ${formatRupiah(
        tx.pph22,
      )} · Nilai Bersih Diterima ${formatRupiah(tx.nilaiBersih)}`,
      18,
      nextFooterY,
    );
    nextFooterY += 5.5;
  }

  drawFooterSignatures(
    doc,
    nextFooterY,
    'Tanda Terima',
    'Pengirim',
    profil.namaPenandatangan,
  );
}

function drawBastOnCurrentPage(
  doc: jsPDF,
  tx: Transaksi,
  profil: ProfilUsaha,
): void {
  const afterHeaderY = drawCompanyAndCustomerHeader(doc, profil, tx);
  drawCenteredUnderlinedHeading(doc, 'BERITA ACARA SERAH TERIMA', afterHeaderY);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(15, 23, 42);
  doc.text(`NO: ${tx.nomorBAST}`, 105, afterHeaderY + 6, { align: 'center' });

  let y = afterHeaderY + 14;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);

  const introText = `Pada tanggal ${formatTanggalIdLengkap(
    tx.tanggalBast,
  )}, kami yang bertanda tangan di bawah ini melaksanakan serah terima barang/jasa${
    tx.nomorPO ? ` sesuai Nomor Pesanan ${tx.nomorPO}` : ''
  }:`;
  const introLines = doc.splitTextToSize(introText, 182) as string[];
  for (const line of introLines) {
    doc.text(line, 14, y);
    y += 4.3;
  }

  y += 2;
  // Pihak Pertama
  doc.setFont('helvetica', 'bold');
  doc.text('1. PIHAK PERTAMA (Yang Menyerahkan)', 14, y);
  y += 4.5;
  doc.setFont('helvetica', 'normal');
  const p1Rows: Array<[string, string]> = [
    ['Nama / Jabatan', `${profil.namaPenandatangan || '-'} (${profil.jabatanPenandatangan || 'Pemilik'})`],
    ['Nama Usaha', profil.namaUsaha || 'Gangsar Jaya'],
    ['Alamat / Telp', `${profil.alamat || '-'}${profil.noHp ? ` · ${profil.noHp}` : ''}`],
  ];
  for (const [label, val] of p1Rows) {
    doc.text(label, 18, y);
    doc.text(':', 52, y);
    const vLines = doc.splitTextToSize(val, 140) as string[];
    for (let i = 0; i < vLines.length; i += 1) {
      doc.text(vLines[i], 55, y + i * 4);
    }
    y += Math.max(1, vLines.length) * 4 + 0.8;
  }

  y += 2;
  // Pihak Kedua
  doc.setFont('helvetica', 'bold');
  doc.text('2. PIHAK KEDUA (Yang Menerima)', 14, y);
  y += 4.5;
  doc.setFont('helvetica', 'normal');
  const p2Rows: Array<[string, string]> = [
    ['Nama / Penanggung Jawab', tx.snapshotLembaga.penanggungJawab || '-'],
    ['Nama Lembaga', tx.snapshotLembaga.nama || '-'],
    [
      'Alamat / Telp',
      `${tx.snapshotLembaga.alamat || '-'}${
        tx.snapshotLembaga.noHp ? ` · ${tx.snapshotLembaga.noHp}` : ''
      }`,
    ],
  ];
  if (tx.snapshotLembaga.npsn) {
    p2Rows.push(['NPSN', tx.snapshotLembaga.npsn]);
  }
  for (const [label, val] of p2Rows) {
    doc.text(label, 18, y);
    doc.text(':', 58, y);
    const vLines = doc.splitTextToSize(val, 134) as string[];
    for (let i = 0; i < vLines.length; i += 1) {
      doc.text(vLines[i], 61, y + i * 4);
    }
    y += Math.max(1, vLines.length) * 4 + 0.8;
  }

  y += 3;
  const statement =
    'PIHAK PERTAMA telah menyerahkan barang kepada PIHAK KEDUA dalam jumlah yang lengkap dan kondisi baik sesuai rincian berikut:';
  const stmtLines = doc.splitTextToSize(statement, 182) as string[];
  for (const line of stmtLines) {
    doc.text(line, 14, y);
    y += 4.3;
  }

  // Tabel rincian BAST (qtyDiterima)
  y += 2;
  const x0 = 14;
  const cols = [12, 84, 24, 20, 42]; // No, Nama Barang, Qty Diterima, Satuan, Nilai
  const colEdges = [
    x0,
    x0 + cols[0],
    x0 + cols[0] + cols[1],
    x0 + cols[0] + cols[1] + cols[2],
    x0 + cols[0] + cols[1] + cols[2] + cols[3],
    x0 + 182,
  ];

  const drawBastHeader = (hy: number): number => {
    doc.setDrawColor(15, 23, 42);
    doc.setLineWidth(0.6);
    doc.line(x0, hy, x0 + 182, hy);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.8);
    const mid = hy + 5;
    doc.text('No', (colEdges[0] + colEdges[1]) / 2, mid, { align: 'center' });
    doc.text('Nama Barang / Jasa', (colEdges[1] + colEdges[2]) / 2, mid, {
      align: 'center',
    });
    doc.text('Jml Diterima', (colEdges[2] + colEdges[3]) / 2, mid, {
      align: 'center',
    });
    doc.text('Satuan', (colEdges[3] + colEdges[4]) / 2, mid, {
      align: 'center',
    });
    doc.text('Subtotal Nilai', (colEdges[4] + colEdges[5]) / 2, mid, {
      align: 'center',
    });
    doc.setLineWidth(0.3);
    doc.line(x0, hy + 7.5, x0 + 182, hy + 7.5);
    return hy + 7.5;
  };

  let bodyStart = drawBastHeader(y);
  let curY = bodyStart;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.8);

  const drawDivs = (ys: number, ye: number) => {
    doc.setLineWidth(0.25);
    for (let c = 1; c < colEdges.length - 1; c += 1) {
      doc.line(colEdges[c], ys, colEdges[c], ye);
    }
  };

  let totalBastNilai = 0;
  for (let i = 0; i < tx.items.length; i += 1) {
    const item = tx.items[i];
    totalBastNilai += item.subtotalBast;
    const namaLines = doc.splitTextToSize(
      item.namaBarang,
      cols[1] - 4,
    ) as string[];
    const rowH = Math.max(6, namaLines.length * 4 + 2.2);

    if (curY + rowH > 235) {
      drawDivs(bodyStart, curY);
      doc.setLineWidth(0.6);
      doc.line(x0, curY, x0 + 182, curY);
      doc.addPage();
      bodyStart = drawBastHeader(20);
      curY = bodyStart;
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.8);
    }

    const base = curY + 4.3;
    doc.text(String(i + 1), (colEdges[0] + colEdges[1]) / 2, base, {
      align: 'center',
    });
    for (let l = 0; l < namaLines.length; l += 1) {
      doc.text(namaLines[l], colEdges[1] + 2, base + l * 4);
    }
    doc.text(String(item.qtyDiterima), (colEdges[2] + colEdges[3]) / 2, base, {
      align: 'center',
    });
    doc.text(item.satuan || '-', (colEdges[3] + colEdges[4]) / 2, base, {
      align: 'center',
    });
    drawCurrencyCell(doc, colEdges[4], colEdges[5], base, item.subtotalBast);
    curY += rowH;
  }

  drawDivs(bodyStart, curY);
  doc.setLineWidth(0.35);
  doc.line(x0, curY, x0 + 182, curY);
  doc.setLineWidth(0.25);
  doc.line(colEdges[4], curY, colEdges[4], curY + 7);
  doc.setFont('helvetica', 'bold');
  doc.text('TOTAL NILAI BARANG DITERIMA', (x0 + colEdges[4]) / 2, curY + 4.8, {
    align: 'center',
  });
  drawCurrencyCell(doc, colEdges[4], colEdges[5], curY + 4.8, totalBastNilai, true);
  doc.setLineWidth(0.6);
  doc.line(x0, curY + 7, x0 + 182, curY + 7);

  // Tanda tangan PIHAK PERTAMA & PIHAK KEDUA
  const sigStartY = curY + 15;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text('PIHAK PERTAMA', 55, sigStartY, { align: 'center' });
  doc.text(
    `${formatTanggalIdLengkap(tx.tanggalBast)}`,
    152,
    sigStartY - 4.5,
    { align: 'center' },
  );
  doc.text('PIHAK KEDUA', 152, sigStartY, { align: 'center' });

  doc.setFont('helvetica', 'bold');
  doc.text(
    profil.namaPenandatangan || '_______________________',
    55,
    sigStartY + 23,
    { align: 'center' },
  );
  doc.text(
    tx.snapshotLembaga.penanggungJawab || '_______________________',
    152,
    sigStartY + 23,
    { align: 'center' },
  );
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.text(profil.jabatanPenandatangan || 'Pemilik', 55, sigStartY + 27.5, {
    align: 'center',
  });
  doc.text(tx.snapshotLembaga.nama, 152, sigStartY + 27.5, {
    align: 'center',
    maxWidth: 70,
  });
}

export function generateSuratJalanPdfBlob(
  tx: Transaksi,
  profil: ProfilUsaha,
  opts: GenerateSuratJalanOptions,
): Blob {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  drawSuratJalanOnCurrentPage(doc, tx, profil, opts);
  return doc.output('blob');
}

export function generateNotaPdfBlob(
  tx: Transaksi,
  profil: ProfilUsaha,
  opts: GenerateNotaOptions,
): Blob {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  drawNotaOnCurrentPage(doc, tx, profil, opts);
  return doc.output('blob');
}

export function generateNotaAndSuratJalanBundlePdfBlob(
  tx: Transaksi,
  profil: ProfilUsaha,
  sjOpts: GenerateSuratJalanOptions,
  notaOpts: GenerateNotaOptions,
): Blob {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  drawSuratJalanOnCurrentPage(doc, tx, profil, sjOpts);
  doc.addPage();
  drawNotaOnCurrentPage(doc, tx, profil, notaOpts);
  return doc.output('blob');
}

export function generateBastPdfBlob(
  tx: Transaksi,
  profil: ProfilUsaha,
): Blob {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  drawBastOnCurrentPage(doc, tx, profil);
  return doc.output('blob');
}

export interface GenerateLaporanOptions {
  periodeLabel: string;
  lembagaLabel: string;
  statusLabel: string;
  sumberLabel: string;
  items: Transaksi[];
  tanggalCetakIso: string;
}

export function generateLaporanPenjualanPdfBlob(
  profil: ProfilUsaha,
  opts: GenerateLaporanOptions,
): Blob {
  // A4 Landscape (297 x 210 mm) agar kolom keuangan & status muat lega dan rapi
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const pageW = 297;
  const marginX = 14;
  const usableW = pageW - marginX * 2; // 269 mm

  const drawReportHeader = (isContinuation: boolean): number => {
    const topY = 12;
    let textX = marginX;
    let logoEndY = topY;

    if (profil.logoDataUrl) {
      try {
        const fmt = detectImageFormat(profil.logoDataUrl);
        doc.addImage(
          profil.logoDataUrl,
          fmt,
          marginX,
          topY,
          15,
          15,
          undefined,
          'FAST',
        );
        textX = marginX + 18;
        logoEndY = topY + 15;
      } catch {
        textX = marginX;
      }
    }

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.setTextColor(15, 23, 42);
    doc.text((profil.namaUsaha || 'GANGSAR JAYA').toUpperCase(), textX, topY + 4.5);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.2);
    doc.setTextColor(71, 85, 105);
    const infoLine = [profil.alamat.trim(), profil.noHp.trim()]
      .filter(Boolean)
      .join(' · ');
    if (infoLine) {
      doc.text(infoLine, textX, topY + 9.2, { maxWidth: 140 });
    }

    // Judul di kanan atas
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13);
    doc.setTextColor(15, 23, 42);
    doc.text(
      isContinuation ? 'LAPORAN PENJUALAN (LANJUTAN)' : 'LAPORAN PENJUALAN',
      pageW - marginX,
      topY + 5,
      { align: 'right' },
    );
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(51, 65, 85);
    doc.text(
      `Periode: ${opts.periodeLabel} · Lembaga: ${opts.lembagaLabel}`,
      pageW - marginX,
      topY + 10,
      { align: 'right', maxWidth: 125 },
    );
    doc.text(
      `Status: ${opts.statusLabel} · Sumber: ${opts.sumberLabel} · Dicetak: ${formatTanggalIdLengkap(
        opts.tanggalCetakIso,
      )}`,
      pageW - marginX,
      topY + 14.5,
      { align: 'right', maxWidth: 125 },
    );

    const lineY = Math.max(logoEndY, topY + 16) + 2;
    doc.setDrawColor(15, 23, 42);
    doc.setLineWidth(0.5);
    doc.line(marginX, lineY, pageW - marginX, lineY);
    return lineY + 4;
  };

  let curY = drawReportHeader(false);

  // Hitung ringkasan transaksi POSTED (status BATAL tidak dihitung dalam omzet aktif)
  const activeItems = opts.items.filter((t) => t.status !== 'BATAL');
  const totalBruto = activeItems.reduce((s, t) => s + t.bruto, 0);
  const totalPpn = activeItems.reduce((s, t) => s + t.ppn, 0);
  const totalPph22 = activeItems.reduce((s, t) => s + t.pph22, 0);
  const totalBersih = activeItems.reduce((s, t) => s + t.nilaiBersih, 0);

  // Ringkasan 4 kotak KPI datar
  const boxGap = 3;
  const boxW = (usableW - boxGap * 3) / 4;
  const summaryBoxes: Array<{ label: string; value: string }> = [
    {
      label: 'Transaksi Aktif (Posted)',
      value: `${activeItems.length} dari ${opts.items.length} data`,
    },
    { label: 'Total Bruto', value: formatRupiah(totalBruto) },
    { label: 'Total PPN + PPh 22', value: formatRupiah(totalPpn + totalPph22) },
    { label: 'Total Nilai Bersih', value: formatRupiah(totalBersih) },
  ];

  for (let i = 0; i < summaryBoxes.length; i += 1) {
    const bx = marginX + i * (boxW + boxGap);
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.25);
    doc.rect(bx, curY, boxW, 13, 'FD');

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(71, 85, 105);
    doc.text(summaryBoxes[i].label, bx + 3, curY + 4.5);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(15, 23, 42);
    doc.text(summaryBoxes[i].value, bx + 3, curY + 10.2);
  }

  curY += 17;

  // Kolom tabel laporan (total 269 mm):
  // No(10), Tgl(21), Nota/BAST(38), PO(28), Lembaga(64), Sumber/Status(24), Bruto(28), PPN+PPh(26), Bersih(30)
  const cols = [10, 21, 38, 28, 64, 24, 28, 26, 30];
  const edges: number[] = [marginX];
  for (const w of cols) {
    edges.push(edges[edges.length - 1] + w);
  }

  const drawTableHeader = (y: number): number => {
    doc.setFillColor(241, 245, 249);
    doc.setDrawColor(15, 23, 42);
    doc.setLineWidth(0.45);
    doc.rect(marginX, y, usableW, 8, 'F');
    doc.line(marginX, y, marginX + usableW, y);
    doc.line(marginX, y + 8, marginX + usableW, y + 8);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(15, 23, 42);
    const mid = y + 5.2;
    doc.text('No', (edges[0] + edges[1]) / 2, mid, { align: 'center' });
    doc.text('Tgl Posting', edges[1] + 2, mid);
    doc.text('Nomor Nota / BAST', edges[2] + 2, mid);
    doc.text('Nomor PO', edges[3] + 2, mid);
    doc.text('Lembaga / Customer', edges[4] + 2, mid);
    doc.text('Sumber/Status', (edges[5] + edges[6]) / 2, mid, {
      align: 'center',
    });
    doc.text('Bruto', edges[7] - 2, mid, { align: 'right' });
    doc.text('PPN+PPh', edges[8] - 2, mid, { align: 'right' });
    doc.text('Nilai Bersih', edges[9] - 2, mid, { align: 'right' });
    return y + 8;
  };

  curY = drawTableHeader(curY);

  if (opts.items.length === 0) {
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(9);
    doc.setTextColor(100, 116, 139);
    doc.text(
      'Tidak ada transaksi yang sesuai dengan filter laporan.',
      pageW / 2,
      curY + 12,
      { align: 'center' },
    );
  } else {
    for (let i = 0; i < opts.items.length; i += 1) {
      const tx = opts.items[i];
      const lembagaLines = doc.splitTextToSize(
        tx.snapshotLembaga.nama || '-',
        cols[4] - 4,
      ) as string[];
      const docLines = [tx.nomorNota, tx.nomorBAST].filter(Boolean);
      const lineCount = Math.max(lembagaLines.length, docLines.length, 1);
      const rowH = Math.max(8, lineCount * 3.8 + 2.6);

      if (curY + rowH > 186) {
        doc.addPage();
        curY = drawReportHeader(true);
        curY = drawTableHeader(curY);
      }

      if (i % 2 === 1) {
        doc.setFillColor(248, 250, 252);
        doc.rect(marginX, curY, usableW, rowH, 'F');
      }

      const base = curY + 4.3;
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.8);
      doc.setTextColor(
        tx.status === 'BATAL' ? 153 : 15,
        tx.status === 'BATAL' ? 27 : 23,
        tx.status === 'BATAL' ? 27 : 42,
      );

      doc.text(String(i + 1), (edges[0] + edges[1]) / 2, base, {
        align: 'center',
      });
      doc.text(formatTanggalSlashShort(tx.tanggalPosting), edges[1] + 2, base);

      for (let d = 0; d < docLines.length; d += 1) {
        doc.text(docLines[d], edges[2] + 2, base + d * 3.7, {
          maxWidth: cols[2] - 3,
        });
      }

      doc.text(tx.nomorPO || '-', edges[3] + 2, base, {
        maxWidth: cols[3] - 3,
      });

      for (let l = 0; l < lembagaLines.length; l += 1) {
        doc.text(lembagaLines[l], edges[4] + 2, base + l * 3.7);
      }

      doc.text(
        `${tx.sumber} · ${tx.status}`,
        (edges[5] + edges[6]) / 2,
        base,
        { align: 'center' },
      );

      doc.text(formatRibuan(tx.bruto), edges[7] - 2, base, { align: 'right' });
      doc.text(formatRibuan(tx.ppn + tx.pph22), edges[8] - 2, base, {
        align: 'right',
      });
      doc.setFont('helvetica', 'bold');
      doc.text(formatRibuan(tx.nilaiBersih), edges[9] - 2, base, {
        align: 'right',
      });

      doc.setDrawColor(226, 232, 240);
      doc.setLineWidth(0.2);
      doc.line(marginX, curY + rowH, marginX + usableW, curY + rowH);
      curY += rowH;
    }

    // Baris Total Akhir
    if (curY + 12 > 192) {
      doc.addPage();
      curY = drawReportHeader(true);
    }
    doc.setFillColor(241, 245, 249);
    doc.rect(marginX, curY, usableW, 8.5, 'F');
    doc.setDrawColor(15, 23, 42);
    doc.setLineWidth(0.5);
    doc.line(marginX, curY, marginX + usableW, curY);
    doc.line(marginX, curY + 8.5, marginX + usableW, curY + 8.5);

    const totY = curY + 5.5;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(15, 23, 42);
    doc.text(
      `TOTAL (${activeItems.length} TRANSAKSI POSTED)`,
      edges[1] + 2,
      totY,
    );
    doc.text(formatRibuan(totalBruto), edges[7] - 2, totY, { align: 'right' });
    doc.text(formatRibuan(totalPpn + totalPph22), edges[8] - 2, totY, {
      align: 'right',
    });
    doc.text(formatRibuan(totalBersih), edges[9] - 2, totY, { align: 'right' });
    curY += 12;
  }

  // Tanda tangan pemilik di bagian bawah jika masih cukup ruang
  if (curY + 26 > 198) {
    doc.addPage();
    curY = 24;
  }
  const sigX = pageW - marginX - 35;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(15, 23, 42);
  doc.text(
    `${formatTanggalIdLengkap(opts.tanggalCetakIso)}`,
    sigX,
    curY + 2,
    { align: 'center' },
  );
  doc.text(profil.jabatanPenandatangan || 'Pemilik', sigX, curY + 6.5, {
    align: 'center',
  });
  doc.setFont('helvetica', 'bold');
  doc.text(
    profil.namaPenandatangan || profil.namaUsaha || 'Gangsar Jaya',
    sigX,
    curY + 22,
    { align: 'center' },
  );

  return doc.output('blob');
}

export function downloadPdfBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 15000);
}
