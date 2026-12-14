import {
  collection,
  doc,
  type DocumentData,
  getDoc,
  getDocs,
  limit,
  type QueryDocumentSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  startAfter,
  where,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';
import {
  formatRupiah,
  makeOrderedId,
  sanitizePoKeyPart,
} from './format';
import type {
  DokumenRecord,
  SnapshotLembaga,
  Transaksi,
  TransaksiItem,
} from '../types/gangsar';

export interface ManualItemDraft {
  barangId: string;
  namaBarang: string;
  satuan: string;
  kategori: string;
  qtyDiterima: number;
  qtyDitagih: number;
  hargaSatuan: number;
}

export interface CreateManualTransactionInput {
  requestId: string;
  lembagaId: string;
  tanggalBast: string;
  items: ManualItemDraft[];
}

export interface PoItemDraft {
  barangId: string;
  namaBarang: string;
  satuan: string;
  kategori: string;
  qtyPo: number;
  qtyDiterima: number;
  qtyDitagih: number;
  hargaSatuan: number;
}

export interface CreatePoTransactionInput {
  requestId: string;
  lembagaId: string;
  nomorPO: string;
  nomorBastAsli: string;
  tanggalPO: string;
  tanggalBast: string;
  sumberDana: string;
  items: PoItemDraft[];
  bruto: number;
  ppn: number;
  pph22: number;
  dppNilaiLain: number;
  dppPph: number;
  biayaPengiriman: number;
  poFileId: string;
  bastFileId: string;
}

export interface PaginatedTransaksiResult {
  items: Transaksi[];
  lastDoc: QueryDocumentSnapshot<DocumentData> | null;
  hasMore: boolean;
}

function mapTransaksiDoc(id: string, d: DocumentData): Transaksi {
  return {
    id,
    ownerId: String(d.ownerId ?? ''),
    requestId: String(d.requestId ?? id),
    sumber: d.sumber === 'PO' ? 'PO' : 'MANUAL',
    lembagaId: String(d.lembagaId ?? ''),
    snapshotLembaga: {
      nama: String(d.snapshotLembaga?.nama ?? ''),
      penanggungJawab: String(d.snapshotLembaga?.penanggungJawab ?? ''),
      alamat: String(d.snapshotLembaga?.alamat ?? ''),
      noHp: String(d.snapshotLembaga?.noHp ?? ''),
      npsn: String(d.snapshotLembaga?.npsn ?? ''),
      npwp: String(d.snapshotLembaga?.npwp ?? ''),
    },
    items: Array.isArray(d.items) ? (d.items as TransaksiItem[]) : [],
    itemCount: Number(d.itemCount ?? 0),
    tanggalBast: String(d.tanggalBast ?? ''),
    tanggalPosting: String(d.tanggalPosting ?? ''),
    tanggalPO: String(d.tanggalPO ?? ''),
    sumberDana: String(d.sumberDana ?? ''),
    status: d.status === 'BATAL' ? 'BATAL' : 'POSTED',
    bruto: Math.round(Number(d.bruto ?? 0)),
    ppn: Math.round(Number(d.ppn ?? 0)),
    pph22: Math.round(Number(d.pph22 ?? 0)),
    dppNilaiLain: Math.round(Number(d.dppNilaiLain ?? 0)),
    dppPph: Math.round(Number(d.dppPph ?? 0)),
    biayaPengiriman: Math.round(Number(d.biayaPengiriman ?? 0)),
    nilaiBersih: Math.round(Number(d.nilaiBersih ?? 0)),
    nomorPO: String(d.nomorPO ?? ''),
    nomorBastAsli: String(d.nomorBastAsli ?? ''),
    nomorBAST: String(d.nomorBAST ?? ''),
    nomorNota: String(d.nomorNota ?? ''),
    fileIds: {
      po: String(d.fileIds?.po ?? ''),
      bast: String(d.fileIds?.bast ?? ''),
      nota: String(d.fileIds?.nota ?? ''),
      suratJalan: String(d.fileIds?.suratJalan ?? ''),
    },
  };
}

function formatDocNumber(
  jenis: 'BAST' | 'INV' | 'SJ',
  periode: string,
  seq: number,
): string {
  return `GJ/${jenis}/${periode}/${String(seq).padStart(4, '0')}`;
}

export async function checkPoNumberAlreadyUsed(
  ownerId: string,
  nomorPO: string,
): Promise<boolean> {
  const sanitized = sanitizePoKeyPart(nomorPO);
  if (!sanitized) return false;
  const poKey = `${ownerId}_${sanitized}`;
  try {
    const snap = await getDoc(doc(db, 'po_numbers', poKey));
    return snap.exists() && snap.data()?.status !== 'BATAL';
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `po_numbers/${poKey}`);
  }
}

export async function checkBastNumberAlreadyUsed(
  ownerId: string,
  nomorBastAsli: string,
): Promise<boolean> {
  const sanitized = sanitizePoKeyPart(nomorBastAsli);
  if (!sanitized) return false;
  const bastKey = `${ownerId}_${sanitized}`;
  try {
    const snap = await getDoc(doc(db, 'bast_numbers', bastKey));
    return snap.exists() && snap.data()?.status !== 'BATAL';
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `bast_numbers/${bastKey}`);
  }
}

export async function createManualTransaction(
  ownerId: string,
  input: CreateManualTransactionInput,
): Promise<Transaksi> {
  const { requestId, lembagaId, tanggalBast, items } = input;

  if (!/^[a-zA-Z0-9_\-]+$/.test(requestId)) {
    throw new Error('ID permintaan transaksi tidak valid.');
  }
  if (!lembagaId) {
    throw new Error('Pilih atau tambahkan lembaga terlebih dahulu.');
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(tanggalBast)) {
    throw new Error('Tanggal BAST harus berformat YYYY-MM-DD.');
  }
  if (items.length === 0 || items.length > 50) {
    throw new Error('Transaksi harus memiliki antara 1 sampai 50 baris barang.');
  }

  const normalizedItems: TransaksiItem[] = items.map((row, idx) => {
    const qtyDiterima = Math.round(row.qtyDiterima);
    const qtyDitagih = Math.round(row.qtyDitagih);
    const hargaSatuan = Math.round(row.hargaSatuan);

    if (!row.barangId || !row.namaBarang.trim()) {
      throw new Error(`Baris barang ke-${idx + 1} belum dipilih.`);
    }
    if (!Number.isInteger(qtyDiterima) || qtyDiterima < 1) {
      throw new Error(
        `Qty diterima baik pada "${row.namaBarang}" minimal 1.`,
      );
    }
    if (!Number.isInteger(qtyDitagih) || qtyDitagih < 0) {
      throw new Error(
        `Qty ditagih pada "${row.namaBarang}" tidak boleh negatif.`,
      );
    }
    if (qtyDitagih > qtyDiterima) {
      throw new Error(
        `Qty ditagih (${qtyDitagih}) pada "${row.namaBarang}" tidak boleh lebih besar dari qty diterima baik (${qtyDiterima}).`,
      );
    }
    if (!Number.isInteger(hargaSatuan) || hargaSatuan < 0) {
      throw new Error(
        `Harga satuan pada "${row.namaBarang}" tidak boleh negatif.`,
      );
    }

    return {
      barangId: row.barangId,
      namaBarang: row.namaBarang.trim().slice(0, 160),
      satuan: row.satuan.trim().slice(0, 40),
      kategori: row.kategori.trim().slice(0, 80),
      qtyPo: 0,
      qtyDiterima,
      qtyDitagih,
      hargaSatuan,
      subtotalBast: qtyDiterima * hargaSatuan,
      subtotalTagih: qtyDitagih * hargaSatuan,
    };
  });

  const bruto = normalizedItems.reduce(
    (sum, item) => sum + item.subtotalTagih,
    0,
  );
  const adaBedaQty = normalizedItems.some(
    (item) => item.qtyDitagih < item.qtyDiterima,
  );
  const periode = tanggalBast.slice(0, 7).replace('-', '');

  const txRef = doc(db, 'transaksi', requestId);
  const lembagaRef = doc(db, 'lembaga', lembagaId);
  const bastCounterRef = doc(db, 'counters', `${ownerId}_BAST_${periode}`);
  const invCounterRef = doc(db, 'counters', `${ownerId}_INV_${periode}`);
  const bastDocRef = doc(db, 'dokumen', `${requestId}_BAST`);
  const invDocRef = doc(db, 'dokumen', `${requestId}_INV`);
  const auditRef = doc(db, 'audit', makeOrderedId('aud'));

  try {
    return await runTransaction(db, async (tx) => {
      const existingTxSnap = await tx.get(txRef);
      if (existingTxSnap.exists()) {
        return mapTransaksiDoc(existingTxSnap.id, existingTxSnap.data());
      }

      const lembagaSnap = await tx.get(lembagaRef);
      if (!lembagaSnap.exists()) {
        throw new Error('Data lembaga yang dipilih tidak ditemukan.');
      }
      const lData = lembagaSnap.data();
      if (lData.ownerId !== ownerId) {
        throw new Error('Anda tidak memiliki akses ke data lembaga tersebut.');
      }
      if (!lData.aktif) {
        throw new Error(
          `Lembaga "${String(lData.nama)}" sedang nonaktif dan tidak dapat dipakai transaksi baru.`,
        );
      }

      const [bastCounterSnap, invCounterSnap] = await Promise.all([
        tx.get(bastCounterRef),
        tx.get(invCounterRef),
      ]);

      const nextBastSeq =
        (bastCounterSnap.exists()
          ? Number(bastCounterSnap.data().lastNumber ?? 0)
          : 0) + 1;
      const nextInvSeq =
        (invCounterSnap.exists()
          ? Number(invCounterSnap.data().lastNumber ?? 0)
          : 0) + 1;

      const nomorBAST = formatDocNumber('BAST', periode, nextBastSeq);
      const nomorNota = formatDocNumber('INV', periode, nextInvSeq);

      const snapshotLembaga: SnapshotLembaga = {
        nama: String(lData.nama ?? ''),
        penanggungJawab: String(lData.penanggungJawab ?? ''),
        alamat: String(lData.alamat ?? ''),
        noHp: String(lData.noHp ?? ''),
        npsn: String(lData.npsn ?? ''),
        npwp: String(lData.npwp ?? ''),
      };

      const fileIds = { po: '', bast: '', nota: '', suratJalan: '' };

      if (bastCounterSnap.exists()) {
        tx.update(bastCounterRef, {
          lastNumber: nextBastSeq,
          updatedAt: serverTimestamp(),
        });
      } else {
        tx.set(bastCounterRef, {
          ownerId,
          jenis: 'BAST',
          periode,
          lastNumber: 1,
          updatedAt: serverTimestamp(),
        });
      }

      if (invCounterSnap.exists()) {
        tx.update(invCounterRef, {
          lastNumber: nextInvSeq,
          updatedAt: serverTimestamp(),
        });
      } else {
        tx.set(invCounterRef, {
          ownerId,
          jenis: 'INV',
          periode,
          lastNumber: 1,
          updatedAt: serverTimestamp(),
        });
      }

      tx.set(txRef, {
        ownerId,
        requestId,
        sumber: 'MANUAL',
        lembagaId,
        snapshotLembaga,
        items: normalizedItems,
        itemCount: normalizedItems.length,
        tanggalBast,
        tanggalPosting: tanggalBast,
        tanggalPO: '',
        sumberDana: '',
        status: 'POSTED',
        bruto,
        ppn: 0,
        pph22: 0,
        dppNilaiLain: 0,
        dppPph: 0,
        biayaPengiriman: 0,
        nilaiBersih: bruto,
        nomorPO: '',
        nomorBastAsli: '',
        nomorBAST,
        nomorNota,
        fileIds,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      const docSnapshotSummary = {
        lembagaNama: snapshotLembaga.nama,
        penanggungJawab: snapshotLembaga.penanggungJawab,
        itemsCount: normalizedItems.length,
        bruto,
        ppn: 0,
        pph22: 0,
        nilaiBersih: bruto,
        adaBedaQty,
      };

      tx.set(bastDocRef, {
        ownerId,
        transaksiId: requestId,
        jenis: 'BAST',
        nomor: nomorBAST,
        tanggal: tanggalBast,
        snapshot: docSnapshotSummary,
        fileId: '',
        status: 'TERBIT',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      tx.set(invDocRef, {
        ownerId,
        transaksiId: requestId,
        jenis: 'INV',
        nomor: nomorNota,
        tanggal: tanggalBast,
        snapshot: docSnapshotSummary,
        fileId: '',
        status: 'TERBIT',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      tx.set(auditRef, {
        ownerId,
        waktu: serverTimestamp(),
        aksi: 'TRANSAKSI_MANUAL',
        entitasId: requestId,
        ringkasan: `${nomorNota} · ${snapshotLembaga.nama} · ${formatRupiah(
          bruto,
        )}`.slice(0, 200),
      });

      return {
        id: requestId,
        ownerId,
        requestId,
        sumber: 'MANUAL',
        lembagaId,
        snapshotLembaga,
        items: normalizedItems,
        itemCount: normalizedItems.length,
        tanggalBast,
        tanggalPosting: tanggalBast,
        tanggalPO: '',
        sumberDana: '',
        status: 'POSTED',
        bruto,
        ppn: 0,
        pph22: 0,
        dppNilaiLain: 0,
        dppPph: 0,
        biayaPengiriman: 0,
        nilaiBersih: bruto,
        nomorPO: '',
        nomorBastAsli: '',
        nomorBAST,
        nomorNota,
        fileIds,
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `transaksi/${requestId}`);
  }
}

export async function createPoTransaction(
  ownerId: string,
  input: CreatePoTransactionInput,
): Promise<Transaksi> {
  const {
    requestId,
    lembagaId,
    nomorPO,
    nomorBastAsli,
    tanggalPO,
    tanggalBast,
    sumberDana,
    items,
    bruto,
    ppn,
    pph22,
    dppNilaiLain,
    dppPph,
    biayaPengiriman,
    poFileId,
    bastFileId,
  } = input;

  const trimmedPO = nomorPO.trim().slice(0, 80);
  if (!trimmedPO) {
    throw new Error('Nomor PO wajib diisi.');
  }
  const poKeyPart = sanitizePoKeyPart(trimmedPO);
  if (!poKeyPart) {
    throw new Error('Format Nomor PO tidak valid.');
  }
  if (!/^[a-zA-Z0-9_\-]+$/.test(requestId)) {
    throw new Error('ID permintaan transaksi tidak valid.');
  }
  if (!lembagaId) {
    throw new Error('Data lembaga belum tersedia.');
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(tanggalBast)) {
    throw new Error('Tanggal BAST wajib diisi dengan format YYYY-MM-DD.');
  }
  if (tanggalPO && !/^\d{4}-\d{2}-\d{2}$/.test(tanggalPO)) {
    throw new Error('Tanggal PO harus berformat YYYY-MM-DD.');
  }
  if (items.length === 0 || items.length > 50) {
    throw new Error('Transaksi PO harus memiliki 1 sampai 50 baris barang.');
  }

  const normalizedItems: TransaksiItem[] = items.map((row, idx) => {
    const qtyPo = Math.round(row.qtyPo);
    const qtyDiterima = Math.round(row.qtyDiterima);
    const qtyDitagih = Math.round(row.qtyDitagih);
    const hargaSatuan = Math.round(row.hargaSatuan);

    if (!row.barangId || !row.namaBarang.trim()) {
      throw new Error(`Baris barang PO ke-${idx + 1} belum lengkap.`);
    }
    if (!Number.isInteger(qtyPo) || qtyPo < 1) {
      throw new Error(`Qty PO pada "${row.namaBarang}" minimal 1.`);
    }
    if (!Number.isInteger(qtyDiterima) || qtyDiterima < 1) {
      throw new Error(`Qty diterima baik pada "${row.namaBarang}" minimal 1.`);
    }
    if (
      !Number.isInteger(qtyDitagih) ||
      qtyDitagih < 0 ||
      qtyDitagih > qtyPo ||
      qtyDitagih > qtyDiterima
    ) {
      throw new Error(
        `Qty ditagih (${qtyDitagih}) pada "${row.namaBarang}" tidak boleh melebihi Qty PO (${qtyPo}) maupun Qty diterima (${qtyDiterima}).`,
      );
    }

    return {
      barangId: row.barangId,
      namaBarang: row.namaBarang.trim().slice(0, 160),
      satuan: row.satuan.trim().slice(0, 40),
      kategori: row.kategori.trim().slice(0, 80),
      qtyPo,
      qtyDiterima,
      qtyDitagih,
      hargaSatuan,
      subtotalBast: qtyDiterima * hargaSatuan,
      subtotalTagih: qtyDitagih * hargaSatuan,
    };
  });

  const safeBruto = Math.max(0, Math.round(bruto));
  const safePpn = Math.max(0, Math.round(ppn));
  const safePph22 = Math.max(0, Math.round(pph22));
  const nilaiBersih = safeBruto - safePpn - safePph22;
  if (nilaiBersih < 0) {
    throw new Error(
      'Nilai bersih (Bruto - PPN - PPh 22) tidak boleh negatif.',
    );
  }

  const adaBedaQty = normalizedItems.some(
    (item) => item.qtyDitagih !== item.qtyDiterima || item.qtyDiterima !== item.qtyPo,
  );
  const periode = tanggalBast.slice(0, 7).replace('-', '');

  const trimmedBastAsli = nomorBastAsli.trim().slice(0, 100);
  const bastKeyPart = trimmedBastAsli ? sanitizePoKeyPart(trimmedBastAsli) : '';

  const txRef = doc(db, 'transaksi', requestId);
  const poNumRef = doc(db, 'po_numbers', `${ownerId}_${poKeyPart}`);
  const bastNumRef = bastKeyPart
    ? doc(db, 'bast_numbers', `${ownerId}_${bastKeyPart}`)
    : null;
  const lembagaRef = doc(db, 'lembaga', lembagaId);
  const bastCounterRef = doc(db, 'counters', `${ownerId}_BAST_${periode}`);
  const invCounterRef = doc(db, 'counters', `${ownerId}_INV_${periode}`);
  const bastDocRef = doc(db, 'dokumen', `${requestId}_BAST`);
  const invDocRef = doc(db, 'dokumen', `${requestId}_INV`);
  const auditRef = doc(db, 'audit', makeOrderedId('aud'));

  try {
    return await runTransaction(db, async (tx) => {
      const existingTxSnap = await tx.get(txRef);
      if (existingTxSnap.exists()) {
        return mapTransaksiDoc(existingTxSnap.id, existingTxSnap.data());
      }

      const poNumSnap = await tx.get(poNumRef);
      if (poNumSnap.exists() && poNumSnap.data()?.status !== 'BATAL') {
        throw new Error(
          `Nomor PO "${trimmedPO}" sudah pernah terdaftar dan tidak diperbolehkan ganda.`,
        );
      }

      if (bastNumRef) {
        const bastNumSnap = await tx.get(bastNumRef);
        if (bastNumSnap.exists() && bastNumSnap.data()?.status !== 'BATAL') {
          throw new Error(
            `Nomor BAST "${trimmedBastAsli}" sudah pernah diunggah dan tidak diperbolehkan ganda.`,
          );
        }
      }

      const lembagaSnap = await tx.get(lembagaRef);
      if (!lembagaSnap.exists()) {
        throw new Error('Data lembaga tidak ditemukan di Master Lembaga.');
      }
      const lData = lembagaSnap.data();
      if (lData.ownerId !== ownerId) {
        throw new Error('Anda tidak memiliki akses ke data lembaga tersebut.');
      }

      const [bastCounterSnap, invCounterSnap] = await Promise.all([
        tx.get(bastCounterRef),
        tx.get(invCounterRef),
      ]);

      const nextBastSeq =
        (bastCounterSnap.exists()
          ? Number(bastCounterSnap.data().lastNumber ?? 0)
          : 0) + 1;
      const nextInvSeq =
        (invCounterSnap.exists()
          ? Number(invCounterSnap.data().lastNumber ?? 0)
          : 0) + 1;

      const nomorBAST = formatDocNumber('BAST', periode, nextBastSeq);
      const nomorNota = formatDocNumber('INV', periode, nextInvSeq);

      const snapshotLembaga: SnapshotLembaga = {
        nama: String(lData.nama ?? ''),
        penanggungJawab: String(lData.penanggungJawab ?? ''),
        alamat: String(lData.alamat ?? ''),
        noHp: String(lData.noHp ?? ''),
        npsn: String(lData.npsn ?? ''),
        npwp: String(lData.npwp ?? ''),
      };

      const fileIds = {
        po: poFileId.slice(0, 200),
        bast: bastFileId.slice(0, 200),
        nota: '',
        suratJalan: '',
      };

      if (bastCounterSnap.exists()) {
        tx.update(bastCounterRef, {
          lastNumber: nextBastSeq,
          updatedAt: serverTimestamp(),
        });
      } else {
        tx.set(bastCounterRef, {
          ownerId,
          jenis: 'BAST',
          periode,
          lastNumber: 1,
          updatedAt: serverTimestamp(),
        });
      }

      if (invCounterSnap.exists()) {
        tx.update(invCounterRef, {
          lastNumber: nextInvSeq,
          updatedAt: serverTimestamp(),
        });
      } else {
        tx.set(invCounterRef, {
          ownerId,
          jenis: 'INV',
          periode,
          lastNumber: 1,
          updatedAt: serverTimestamp(),
        });
      }

      tx.set(poNumRef, {
        ownerId,
        nomorPO: trimmedPO,
        transaksiId: requestId,
        status: 'POSTED',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      if (bastNumRef) {
        tx.set(bastNumRef, {
          ownerId,
          nomorBastAsli: trimmedBastAsli,
          transaksiId: requestId,
          status: 'POSTED',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      tx.set(txRef, {
        ownerId,
        requestId,
        sumber: 'PO',
        lembagaId,
        snapshotLembaga,
        items: normalizedItems,
        itemCount: normalizedItems.length,
        tanggalBast,
        tanggalPosting: tanggalBast,
        tanggalPO,
        sumberDana: sumberDana.trim().slice(0, 100),
        status: 'POSTED',
        bruto: safeBruto,
        ppn: safePpn,
        pph22: safePph22,
        dppNilaiLain: Math.max(0, Math.round(dppNilaiLain)),
        dppPph: Math.max(0, Math.round(dppPph)),
        biayaPengiriman: Math.max(0, Math.round(biayaPengiriman)),
        nilaiBersih,
        nomorPO: trimmedPO,
        nomorBastAsli: nomorBastAsli.trim().slice(0, 100),
        nomorBAST,
        nomorNota,
        fileIds,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      const docSnapshotSummary = {
        lembagaNama: snapshotLembaga.nama,
        penanggungJawab: snapshotLembaga.penanggungJawab,
        itemsCount: normalizedItems.length,
        bruto: safeBruto,
        ppn: safePpn,
        pph22: safePph22,
        nilaiBersih,
        adaBedaQty,
      };

      tx.set(bastDocRef, {
        ownerId,
        transaksiId: requestId,
        jenis: 'BAST',
        nomor: nomorBAST,
        tanggal: tanggalBast,
        snapshot: docSnapshotSummary,
        fileId: fileIds.bast,
        status: 'TERBIT',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      tx.set(invDocRef, {
        ownerId,
        transaksiId: requestId,
        jenis: 'INV',
        nomor: nomorNota,
        tanggal: tanggalBast,
        snapshot: docSnapshotSummary,
        fileId: '',
        status: 'TERBIT',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      tx.set(auditRef, {
        ownerId,
        waktu: serverTimestamp(),
        aksi: 'TRANSAKSI_PO',
        entitasId: requestId,
        ringkasan: `${trimmedPO} · ${snapshotLembaga.nama} · Bersih ${formatRupiah(
          nilaiBersih,
        )}`.slice(0, 200),
      });

      return {
        id: requestId,
        ownerId,
        requestId,
        sumber: 'PO',
        lembagaId,
        snapshotLembaga,
        items: normalizedItems,
        itemCount: normalizedItems.length,
        tanggalBast,
        tanggalPosting: tanggalBast,
        tanggalPO,
        sumberDana: sumberDana.trim().slice(0, 100),
        status: 'POSTED',
        bruto: safeBruto,
        ppn: safePpn,
        pph22: safePph22,
        dppNilaiLain: Math.max(0, Math.round(dppNilaiLain)),
        dppPph: Math.max(0, Math.round(dppPph)),
        biayaPengiriman: Math.max(0, Math.round(biayaPengiriman)),
        nilaiBersih,
        nomorPO: trimmedPO,
        nomorBastAsli: nomorBastAsli.trim().slice(0, 100),
        nomorBAST,
        nomorNota,
        fileIds,
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `transaksi/${requestId}`);
  }
}

export async function listTransaksiPaginated(
  ownerId: string,
  pageSize = 12,
  cursor?: QueryDocumentSnapshot<DocumentData> | null,
): Promise<PaginatedTransaksiResult> {
  try {
    const fetchLimit = pageSize + 1;
    const q = cursor
      ? query(
          collection(db, 'transaksi'),
          where('ownerId', '==', ownerId),
          startAfter(cursor),
          limit(fetchLimit),
        )
      : query(
          collection(db, 'transaksi'),
          where('ownerId', '==', ownerId),
          limit(fetchLimit),
        );

    const snap = await getDocs(q);
    const hasMore = snap.docs.length > pageSize;
    const sliceDocs = hasMore ? snap.docs.slice(0, pageSize) : snap.docs;
    const items = sliceDocs.map((docSnap) =>
      mapTransaksiDoc(docSnap.id, docSnap.data()),
    );
    const lastDoc =
      sliceDocs.length > 0 ? sliceDocs[sliceDocs.length - 1] : null;

    return { items, lastDoc, hasMore };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'transaksi');
  }
}

export async function listTransaksiForReport(
  ownerId: string,
  batchSize = 150,
  cursor?: QueryDocumentSnapshot<DocumentData> | null,
): Promise<PaginatedTransaksiResult> {
  return listTransaksiPaginated(ownerId, batchSize, cursor);
}

export interface DeleteTransaksiResult {
  deletedId: string;
  deletedNomorNota: string;
  deletedNomorBast: string;
  periode: string;
  remainingCount: number;
  resequencedCount: number;
}

function extractTrailingSequence(docNumber: string): number {
  const m = docNumber.trim().match(/\/(\d+)$/);
  if (!m) return Number.MAX_SAFE_INTEGER;
  const parsed = Number.parseInt(m[1], 10);
  return Number.isFinite(parsed) ? parsed : Number.MAX_SAFE_INTEGER;
}

/**
 * Menghapus transaksi yang salah (misalnya salah pilih barang atau salah upload PO/BAST)
 * beserta dokumen & penjaga nomor PO/BAST terkait, lalu menyesuaikan kembali urutan
 * nomor Nota & BAST pada periode YYYYMM yang sama secara berurutan.
 */
export async function deleteTransaksiAndResequence(
  ownerId: string,
  transaksiId: string,
): Promise<DeleteTransaksiResult> {
  const targetRef = doc(db, 'transaksi', transaksiId);
  let periode = '';
  let candidateIds: string[] = [];

  try {
    const targetSnap = await getDoc(targetRef);
    if (!targetSnap.exists()) {
      throw new Error('Transaksi tidak ditemukan atau sudah dihapus.');
    }
    const targetData = targetSnap.data();
    if (targetData.ownerId !== ownerId) {
      throw new Error('Anda tidak memiliki izin menghapus transaksi ini.');
    }
    const tanggalBast = String(targetData.tanggalBast ?? '');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(tanggalBast)) {
      throw new Error('Format tanggal transaksi tidak valid.');
    }
    periode = tanggalBast.slice(0, 7).replace('-', '');

    // Ambil semua transaksi di periode yang sama untuk penyesuaian nomor urut
    const allOwnerSnap = await getDocs(
      query(
        collection(db, 'transaksi'),
        where('ownerId', '==', ownerId),
        limit(500),
      ),
    );
    candidateIds = allOwnerSnap.docs
      .filter((d) => {
        const tgl = String(d.data().tanggalBast ?? '');
        return (
          /^\d{4}-\d{2}-\d{2}$/.test(tgl) &&
          tgl.slice(0, 7).replace('-', '') === periode
        );
      })
      .map((d) => d.id);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `transaksi/${transaksiId}`);
  }

  const otherIds = candidateIds.filter((id) => id !== transaksiId);
  const bastCounterRef = doc(db, 'counters', `${ownerId}_BAST_${periode}`);
  const invCounterRef = doc(db, 'counters', `${ownerId}_INV_${periode}`);
  const sjCounterRef = doc(db, 'counters', `${ownerId}_SJ_${periode}`);
  const auditRef = doc(db, 'audit', makeOrderedId('aud'));

  try {
    return await runTransaction(db, async (tx) => {
      // 1. Baca semua dokumen sebelum melakukan penulisan apa pun
      const targetSnap = await tx.get(targetRef);
      if (!targetSnap.exists()) {
        throw new Error('Transaksi sudah dihapus sebelumnya.');
      }
      const tData = targetSnap.data();
      if (tData.ownerId !== ownerId) {
        throw new Error('Akses ditolak untuk menghapus transaksi ini.');
      }

      const deletedNomorNota = String(tData.nomorNota ?? '');
      const deletedNomorBast = String(tData.nomorBAST ?? '');
      const nomorPO = String(tData.nomorPO ?? '');
      const nomorBastAsli = String(tData.nomorBastAsli ?? '');

      const targetBastDocRef = doc(db, 'dokumen', `${transaksiId}_BAST`);
      const targetInvDocRef = doc(db, 'dokumen', `${transaksiId}_INV`);
      const targetSjDocRef = doc(db, 'dokumen', `${transaksiId}_SJ`);

      const poKeyPart = nomorPO ? sanitizePoKeyPart(nomorPO) : '';
      const bastKeyPart = nomorBastAsli ? sanitizePoKeyPart(nomorBastAsli) : '';
      const poNumRef = poKeyPart
        ? doc(db, 'po_numbers', `${ownerId}_${poKeyPart}`)
        : null;
      const bastNumRef = bastKeyPart
        ? doc(db, 'bast_numbers', `${ownerId}_${bastKeyPart}`)
        : null;

      const [
        targetBastDocSnap,
        targetInvDocSnap,
        targetSjDocSnap,
        poNumSnap,
        bastNumSnap,
        bastCounterSnap,
        invCounterSnap,
        sjCounterSnap,
      ] = await Promise.all([
        tx.get(targetBastDocRef),
        tx.get(targetInvDocRef),
        tx.get(targetSjDocRef),
        poNumRef ? tx.get(poNumRef) : Promise.resolve(null),
        bastNumRef ? tx.get(bastNumRef) : Promise.resolve(null),
        tx.get(bastCounterRef),
        tx.get(invCounterRef),
        tx.get(sjCounterRef),
      ]);

      const otherBundles = await Promise.all(
        otherIds.map(async (id) => {
          const txDocRef = doc(db, 'transaksi', id);
          const bDocRef = doc(db, 'dokumen', `${id}_BAST`);
          const iDocRef = doc(db, 'dokumen', `${id}_INV`);
          const sDocRef = doc(db, 'dokumen', `${id}_SJ`);
          const [txDocSnap, bDocSnap, iDocSnap, sDocSnap] = await Promise.all([
            tx.get(txDocRef),
            tx.get(bDocRef),
            tx.get(iDocRef),
            tx.get(sDocRef),
          ]);
          return { txDocRef, txDocSnap, bDocSnap, iDocSnap, sDocSnap };
        }),
      );

      // 2. Urutkan transaksi tersisa di periode yang sama berdasarkan urutan nomor Nota awal
      const remaining = otherBundles
        .flatMap((b) => {
          if (!b.txDocSnap.exists()) return [];
          const data = b.txDocSnap.data();
          if (!data || data.ownerId !== ownerId) return [];
          return [{ ...b, data }];
        })
        .sort((a, b) => {
          const seqA = extractTrailingSequence(
            String(a.data.nomorNota ?? ''),
          );
          const seqB = extractTrailingSequence(
            String(b.data.nomorNota ?? ''),
          );
          if (seqA !== seqB) return seqA - seqB;
          return b.txDocSnap.id.localeCompare(a.txDocSnap.id);
        });

      // 3. Hapus transaksi target beserta dokumen & penjaga nomor PO/BAST
      tx.delete(targetRef);
      if (targetBastDocSnap.exists()) tx.delete(targetBastDocRef);
      if (targetInvDocSnap.exists()) tx.delete(targetInvDocRef);
      if (targetSjDocSnap.exists()) tx.delete(targetSjDocRef);
      if (
        poNumRef &&
        poNumSnap?.exists() &&
        poNumSnap.data()?.transaksiId === transaksiId
      ) {
        tx.delete(poNumRef);
      }
      if (
        bastNumRef &&
        bastNumSnap?.exists() &&
        bastNumSnap.data()?.transaksiId === transaksiId
      ) {
        tx.delete(bastNumRef);
      }

      // 4. Sesuaikan kembali urutan nomor Nota, BAST, dan Surat Jalan pada transaksi tersisa
      let resequencedCount = 0;
      let sjCount = 0;
      for (let idx = 0; idx < remaining.length; idx += 1) {
        const entry = remaining[idx];
        const d = entry.data;
        if (d.status === 'BATAL') continue;

        const seq = idx + 1;
        const nextNota = formatDocNumber('INV', periode, seq);
        const nextBast = formatDocNumber('BAST', periode, seq);
        const curNota = String(d.nomorNota ?? '');
        const curBast = String(d.nomorBAST ?? '');

        if (curNota !== nextNota || curBast !== nextBast) {
          tx.update(entry.txDocRef, {
            nomorNota: nextNota,
            nomorBAST: nextBast,
            updatedAt: serverTimestamp(),
          });
          if (
            entry.iDocSnap.exists() &&
            entry.iDocSnap.data()?.status !== 'BATAL' &&
            entry.iDocSnap.data()?.nomor !== nextNota
          ) {
            tx.update(entry.iDocSnap.ref, {
              nomor: nextNota,
              updatedAt: serverTimestamp(),
            });
          }
          if (
            entry.bDocSnap.exists() &&
            entry.bDocSnap.data()?.status !== 'BATAL' &&
            entry.bDocSnap.data()?.nomor !== nextBast
          ) {
            tx.update(entry.bDocSnap.ref, {
              nomor: nextBast,
              updatedAt: serverTimestamp(),
            });
          }
          resequencedCount += 1;
        }

        if (entry.sDocSnap.exists() && entry.sDocSnap.data()?.status !== 'BATAL') {
          sjCount += 1;
          const nextSj = formatDocNumber('SJ', periode, sjCount);
          if (entry.sDocSnap.data()?.nomor !== nextSj) {
            tx.update(entry.sDocSnap.ref, {
              nomor: nextSj,
              updatedAt: serverTimestamp(),
            });
          }
        }
      }

      // 5. Sesuaikan counter periode YYYYMM
      const remainingCount = remaining.length;
      if (remainingCount === 0) {
        if (invCounterSnap.exists()) tx.delete(invCounterRef);
        if (bastCounterSnap.exists()) tx.delete(bastCounterRef);
      } else {
        if (
          invCounterSnap.exists() &&
          Number(invCounterSnap.data()?.lastNumber ?? 0) !== remainingCount
        ) {
          tx.update(invCounterRef, {
            lastNumber: remainingCount,
            updatedAt: serverTimestamp(),
          });
        }
        if (
          bastCounterSnap.exists() &&
          Number(bastCounterSnap.data()?.lastNumber ?? 0) !== remainingCount
        ) {
          tx.update(bastCounterRef, {
            lastNumber: remainingCount,
            updatedAt: serverTimestamp(),
          });
        }
      }

      if (sjCount === 0) {
        if (sjCounterSnap.exists()) tx.delete(sjCounterRef);
      } else if (
        sjCounterSnap.exists() &&
        Number(sjCounterSnap.data()?.lastNumber ?? 0) !== sjCount
      ) {
        tx.update(sjCounterRef, {
          lastNumber: sjCount,
          updatedAt: serverTimestamp(),
        });
      }

      tx.set(auditRef, {
        ownerId,
        waktu: serverTimestamp(),
        aksi: 'HAPUS_TRANSAKSI',
        entitasId: transaksiId,
        ringkasan: `Hapus ${deletedNomorNota} (${
          nomorPO || 'MANUAL'
        }) · ${resequencedCount} nomor disesuaikan`.slice(0, 200),
      });

      return {
        deletedId: transaksiId,
        deletedNomorNota,
        deletedNomorBast,
        periode,
        remainingCount,
        resequencedCount,
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `transaksi/${transaksiId}`);
  }
}

export async function getDokumenForTransaksi(
  transaksiId: string,
): Promise<DokumenRecord[]> {
  try {
    const ids = [`${transaksiId}_BAST`, `${transaksiId}_INV`, `${transaksiId}_SJ`];
    const snaps = await Promise.all(
      ids.map((id) => getDoc(doc(db, 'dokumen', id))),
    );
    return snaps
      .filter((s) => s.exists())
      .map((s) => {
        const d = s.data()!;
        return {
          id: s.id,
          ownerId: String(d.ownerId ?? ''),
          transaksiId: String(d.transaksiId ?? transaksiId),
          jenis: (d.jenis as 'BAST' | 'INV' | 'SJ') ?? 'BAST',
          nomor: String(d.nomor ?? ''),
          tanggal: String(d.tanggal ?? ''),
          fileId: String(d.fileId ?? ''),
          status: d.status === 'BATAL' ? 'BATAL' : 'TERBIT',
        };
      });
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `dokumen/${transaksiId}`);
  }
}

export async function ensureSuratJalanDokumen(
  ownerId: string,
  txItem: Transaksi,
  tanggalSuratJalan: string,
): Promise<DokumenRecord> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(tanggalSuratJalan)) {
    throw new Error('Tanggal Surat Jalan harus berformat YYYY-MM-DD.');
  }

  const periode = txItem.tanggalBast.slice(0, 7).replace('-', '');
  const sjDocRef = doc(db, 'dokumen', `${txItem.id}_SJ`);
  const sjCounterRef = doc(db, 'counters', `${ownerId}_SJ_${periode}`);

  try {
    return await runTransaction(db, async (tx) => {
      const existingSj = await tx.get(sjDocRef);
      if (existingSj.exists()) {
        const d = existingSj.data();
        const currentTanggal = String(d.tanggal ?? txItem.tanggalBast);
        const currentFileId = String(d.fileId ?? '');
        if (currentTanggal !== tanggalSuratJalan && d.status !== 'BATAL') {
          tx.update(sjDocRef, {
            tanggal: tanggalSuratJalan,
            fileId: currentFileId,
            updatedAt: serverTimestamp(),
          });
        }
        return {
          id: existingSj.id,
          ownerId: String(d.ownerId ?? ownerId),
          transaksiId: String(d.transaksiId ?? txItem.id),
          jenis: 'SJ',
          nomor: String(d.nomor ?? ''),
          tanggal: tanggalSuratJalan,
          fileId: currentFileId,
          status: d.status === 'BATAL' ? 'BATAL' : 'TERBIT',
        };
      }

      const counterSnap = await tx.get(sjCounterRef);
      const nextSeq =
        (counterSnap.exists() ? Number(counterSnap.data().lastNumber ?? 0) : 0) +
        1;
      const nomorSJ = formatDocNumber('SJ', periode, nextSeq);

      if (counterSnap.exists()) {
        tx.update(sjCounterRef, {
          lastNumber: nextSeq,
          updatedAt: serverTimestamp(),
        });
      } else {
        tx.set(sjCounterRef, {
          ownerId,
          jenis: 'SJ',
          periode,
          lastNumber: 1,
          updatedAt: serverTimestamp(),
        });
      }

      const snapshotSummary = {
        lembagaNama: txItem.snapshotLembaga.nama,
        penanggungJawab: txItem.snapshotLembaga.penanggungJawab,
        itemsCount: txItem.itemCount,
        bruto: txItem.bruto,
        ppn: txItem.ppn,
        pph22: txItem.pph22,
        nilaiBersih: txItem.nilaiBersih,
      };

      tx.set(sjDocRef, {
        ownerId,
        transaksiId: txItem.id,
        jenis: 'SJ',
        nomor: nomorSJ,
        tanggal: tanggalSuratJalan,
        snapshot: snapshotSummary,
        fileId: '',
        status: 'TERBIT',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      return {
        id: sjDocRef.id,
        ownerId,
        transaksiId: txItem.id,
        jenis: 'SJ',
        nomor: nomorSJ,
        tanggal: tanggalSuratJalan,
        fileId: '',
        status: 'TERBIT',
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `dokumen/${txItem.id}_SJ`);
  }
}

export async function updateDokumenArchiveAndTanggal(
  txItem: Transaksi,
  jenis: 'BAST' | 'INV' | 'SJ',
  fileId: string,
  tanggalDokumen: string,
): Promise<void> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(tanggalDokumen)) {
    throw new Error('Format tanggal dokumen tidak valid.');
  }

  const docRef = doc(db, 'dokumen', `${txItem.id}_${jenis}`);
  const txRef = doc(db, 'transaksi', txItem.id);
  const safeFileId = fileId.slice(0, 200);

  try {
    await runTransaction(db, async (tx) => {
      const [docSnap, txSnap] = await Promise.all([
        tx.get(docRef),
        tx.get(txRef),
      ]);

      if (docSnap.exists() && docSnap.data()?.status !== 'BATAL') {
        tx.update(docRef, {
          fileId: safeFileId,
          tanggal: tanggalDokumen,
          updatedAt: serverTimestamp(),
        });
      }

      if (txSnap.exists() && txSnap.data()?.status !== 'BATAL') {
        const cur = txSnap.data()?.fileIds ?? {};
        const nextFileIds = {
          po: String(cur.po ?? txItem.fileIds.po ?? ''),
          bast: jenis === 'BAST' ? safeFileId : String(cur.bast ?? txItem.fileIds.bast ?? ''),
          nota: jenis === 'INV' ? safeFileId : String(cur.nota ?? txItem.fileIds.nota ?? ''),
          suratJalan:
            jenis === 'SJ'
              ? safeFileId
              : String(cur.suratJalan ?? txItem.fileIds.suratJalan ?? ''),
        };
        tx.update(txRef, {
          fileIds: nextFileIds,
          updatedAt: serverTimestamp(),
        });
      }
    });
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.UPDATE,
      `dokumen/${txItem.id}_${jenis}`,
    );
  }
}
