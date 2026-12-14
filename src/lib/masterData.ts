import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';
import { makeOrderedId, normalizeNpsn, normalizeTextKey } from './format';
import type { Barang, Lembaga, ProfilUsaha } from '../types/gangsar';

export interface LembagaInput {
  nama: string;
  penanggungJawab: string;
  alamat: string;
  noHp: string;
  npsn: string;
  npwp: string;
}

export interface BarangInput {
  nama: string;
  satuan: string;
  kategori: string;
  hargaDefault: number;
}

export interface ProfilUsahaInput {
  namaUsaha: string;
  alamat: string;
  noHp: string;
  namaPenandatangan: string;
  jabatanPenandatangan: string;
  logoDataUrl: string;
}

const DEFAULT_PROFIL: Omit<ProfilUsaha, 'id' | 'ownerId'> = {
  namaUsaha: 'Gangsar Jaya',
  alamat: '',
  noHp: '',
  namaPenandatangan: '',
  jabatanPenandatangan: 'Pemilik',
  logoDataUrl: '',
};

const LOGO_DATA_URL_REGEX = /^(|data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+)$/;

export async function getProfilUsaha(ownerId: string): Promise<ProfilUsaha> {
  const profileId = `profil_${ownerId}`;
  const path = `profil_usaha/${profileId}`;
  try {
    const snap = await getDoc(doc(db, 'profil_usaha', profileId));
    if (!snap.exists()) {
      return {
        id: profileId,
        ownerId,
        ...DEFAULT_PROFIL,
      };
    }
    const d = snap.data();
    return {
      id: snap.id,
      ownerId: String(d.ownerId ?? ownerId),
      namaUsaha: String(d.namaUsaha ?? 'Gangsar Jaya'),
      alamat: String(d.alamat ?? ''),
      noHp: String(d.noHp ?? ''),
      namaPenandatangan: String(d.namaPenandatangan ?? ''),
      jabatanPenandatangan: String(d.jabatanPenandatangan ?? ''),
      logoDataUrl: String(d.logoDataUrl ?? ''),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function saveProfilUsaha(
  ownerId: string,
  input: ProfilUsahaInput,
): Promise<ProfilUsaha> {
  const namaUsaha = input.namaUsaha.trim().slice(0, 120);
  const alamat = input.alamat.trim().slice(0, 300);
  const noHp = input.noHp.trim().slice(0, 40);
  const namaPenandatangan = input.namaPenandatangan.trim().slice(0, 100);
  const jabatanPenandatangan = input.jabatanPenandatangan.trim().slice(0, 100);
  const logoDataUrl = (input.logoDataUrl ?? '').trim();

  if (!namaUsaha) {
    throw new Error('Nama usaha wajib diisi.');
  }
  if (
    logoDataUrl.length > 150000 ||
    !LOGO_DATA_URL_REGEX.test(logoDataUrl)
  ) {
    throw new Error(
      'Format atau ukuran logo usaha tidak valid. Unggah ulang gambar PNG, JPG, atau WebP.',
    );
  }

  const profileId = `profil_${ownerId}`;
  const ref = doc(db, 'profil_usaha', profileId);
  const path = `profil_usaha/${profileId}`;

  try {
    const existingSnap = await getDoc(ref);
    if (existingSnap.exists()) {
      await updateDoc(ref, {
        namaUsaha,
        alamat,
        noHp,
        namaPenandatangan,
        jabatanPenandatangan,
        logoDataUrl,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        ownerId,
        namaUsaha,
        alamat,
        noHp,
        namaPenandatangan,
        jabatanPenandatangan,
        logoDataUrl,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    return {
      id: profileId,
      ownerId,
      namaUsaha,
      alamat,
      noHp,
      namaPenandatangan,
      jabatanPenandatangan,
      logoDataUrl,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function listAllLembaga(ownerId: string): Promise<Lembaga[]> {
  try {
    const q = query(
      collection(db, 'lembaga'),
      where('ownerId', '==', ownerId),
      limit(200),
    );
    const snap = await getDocs(q);
    const list: Lembaga[] = snap.docs.map((item) => {
      const d = item.data();
      return {
        id: item.id,
        ownerId: String(d.ownerId ?? ''),
        nama: String(d.nama ?? ''),
        penanggungJawab: String(d.penanggungJawab ?? ''),
        alamat: String(d.alamat ?? ''),
        noHp: String(d.noHp ?? ''),
        npsn: String(d.npsn ?? ''),
        npwp: String(d.npwp ?? ''),
        aktif: Boolean(d.aktif ?? true),
      };
    });
    return list.sort((a, b) => a.nama.localeCompare(b.nama, 'id'));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'lembaga');
  }
}

function validateLembagaInput(input: LembagaInput): LembagaInput {
  const nama = input.nama.trim().slice(0, 160);
  const penanggungJawab = input.penanggungJawab.trim().slice(0, 120);
  const alamat = input.alamat.trim().slice(0, 300);
  const noHp = input.noHp.trim().slice(0, 40);
  const npsn = input.npsn.trim().slice(0, 30);
  const npwp = (input.npwp ?? '').trim().slice(0, 30);

  if (!nama) throw new Error('Nama lembaga wajib diisi.');
  if (!penanggungJawab) {
    throw new Error('Nama penanggung jawab / customer wajib diisi.');
  }
  if (!alamat) throw new Error('Alamat lembaga wajib diisi.');
  if (!noHp) throw new Error('Nomor HP lembaga/penanggung jawab wajib diisi.');

  return { nama, penanggungJawab, alamat, noHp, npsn, npwp };
}

export function findDuplicateLembaga(
  existingList: Lembaga[],
  candidate: LembagaInput,
  excludeId?: string,
): Lembaga | undefined {
  const candNpsn = normalizeNpsn(candidate.npsn);
  const candNameAddr = `${normalizeTextKey(candidate.nama)}|${normalizeTextKey(
    candidate.alamat,
  )}`;

  return existingList.find((item) => {
    if (excludeId && item.id === excludeId) return false;
    if (candNpsn && normalizeNpsn(item.npsn) === candNpsn) {
      return true;
    }
    const itemNameAddr = `${normalizeTextKey(item.nama)}|${normalizeTextKey(
      item.alamat,
    )}`;
    return itemNameAddr === candNameAddr;
  });
}

export async function createLembaga(
  ownerId: string,
  rawInput: LembagaInput,
  cachedList?: Lembaga[],
): Promise<Lembaga> {
  const cleaned = validateLembagaInput(rawInput);
  const current = cachedList ?? (await listAllLembaga(ownerId));
  const duplicate = findDuplicateLembaga(current, cleaned);
  if (duplicate) {
    throw new Error(
      `Lembaga sudah terdaftar (${duplicate.nama}${
        duplicate.npsn ? ` · NPSN ${duplicate.npsn}` : ''
      }). Gunakan data yang sudah ada atau ubah NPSN/nama+alamat.`,
    );
  }

  const lembagaId = makeOrderedId('lmb');
  const auditId = makeOrderedId('aud');

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'lembaga', lembagaId), {
      ownerId,
      ...cleaned,
      aktif: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'audit', auditId), {
      ownerId,
      waktu: serverTimestamp(),
      aksi: 'TAMBAH_LEMBAGA',
      entitasId: lembagaId,
      ringkasan: `Tambah lembaga: ${cleaned.nama}`.slice(0, 200),
    });
    await batch.commit();

    return {
      id: lembagaId,
      ownerId,
      ...cleaned,
      aktif: true,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `lembaga/${lembagaId}`);
  }
}

export async function updateLembaga(
  ownerId: string,
  lembagaId: string,
  rawInput: LembagaInput,
  currentAktif: boolean,
  cachedList?: Lembaga[],
): Promise<Lembaga> {
  const cleaned = validateLembagaInput(rawInput);
  const current = cachedList ?? (await listAllLembaga(ownerId));
  const duplicate = findDuplicateLembaga(current, cleaned, lembagaId);
  if (duplicate) {
    throw new Error(
      `Duplikat terdeteksi dengan lembaga lain (${duplicate.nama}).`,
    );
  }

  const auditId = makeOrderedId('aud');
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'lembaga', lembagaId), {
      ...cleaned,
      aktif: currentAktif,
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'audit', auditId), {
      ownerId,
      waktu: serverTimestamp(),
      aksi: 'UBAH_LEMBAGA',
      entitasId: lembagaId,
      ringkasan: `Ubah data lembaga: ${cleaned.nama}`.slice(0, 200),
    });
    await batch.commit();

    return {
      id: lembagaId,
      ownerId,
      ...cleaned,
      aktif: currentAktif,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `lembaga/${lembagaId}`);
  }
}

/**
 * Mencocokkan data lembaga hasil upload dokumen PO/BAST dengan Master Lembaga.
 * Jika belum ada, otomatis mendaftarkan ke Master Lembaga.
 * Jika sudah ada namun NPSN/NPWP masih kosong, melengkapi field tersebut.
 */
export async function upsertLembagaFromDocument(
  ownerId: string,
  rawInput: LembagaInput,
  cachedList: Lembaga[],
): Promise<Lembaga> {
  const cleaned = validateLembagaInput(rawInput);
  const match = findDuplicateLembaga(cachedList, cleaned);
  if (!match) {
    return createLembaga(ownerId, cleaned, cachedList);
  }
  if (!match.aktif) {
    throw new Error(
      `Lembaga "${match.nama}" ditemukan di Master Lembaga namun berstatus Nonaktif. Aktifkan terlebih dahulu atau ubah data lembaga.`,
    );
  }

  const needsBackfill =
    (!match.npsn && cleaned.npsn) ||
    (!match.npwp && cleaned.npwp);
  if (needsBackfill) {
    return updateLembaga(
      ownerId,
      match.id,
      {
        nama: match.nama,
        penanggungJawab: match.penanggungJawab,
        alamat: match.alamat,
        noHp: match.noHp,
        npsn: match.npsn || cleaned.npsn,
        npwp: match.npwp || cleaned.npwp,
      },
      match.aktif,
      cachedList,
    );
  }

  return match;
}

export async function toggleLembagaAktif(
  ownerId: string,
  lembaga: Lembaga,
): Promise<boolean> {
  const nextAktif = !lembaga.aktif;
  const auditId = makeOrderedId('aud');
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'lembaga', lembaga.id), {
      aktif: nextAktif,
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'audit', auditId), {
      ownerId,
      waktu: serverTimestamp(),
      aksi: nextAktif ? 'AKTIFKAN_LEMBAGA' : 'NONAKTIF_LEMBAGA',
      entitasId: lembaga.id,
      ringkasan: `${nextAktif ? 'Aktifkan' : 'Nonaktifkan'} lembaga: ${
        lembaga.nama
      }`.slice(0, 200),
    });
    await batch.commit();
    return nextAktif;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `lembaga/${lembaga.id}`);
  }
}

export async function listAllBarang(ownerId: string): Promise<Barang[]> {
  try {
    const q = query(
      collection(db, 'barang'),
      where('ownerId', '==', ownerId),
      limit(200),
    );
    const snap = await getDocs(q);
    const list: Barang[] = snap.docs.map((item) => {
      const d = item.data();
      return {
        id: item.id,
        ownerId: String(d.ownerId ?? ''),
        nama: String(d.nama ?? ''),
        satuan: String(d.satuan ?? ''),
        kategori: String(d.kategori ?? ''),
        hargaDefault: Math.max(0, Math.round(Number(d.hargaDefault ?? 0))),
        aktif: Boolean(d.aktif ?? true),
      };
    });
    return list.sort((a, b) => a.nama.localeCompare(b.nama, 'id'));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'barang');
  }
}

function validateBarangInput(input: BarangInput): BarangInput {
  const nama = input.nama.trim().slice(0, 160);
  const satuan = input.satuan.trim().slice(0, 40);
  const kategori = input.kategori.trim().slice(0, 80);
  const hargaDefault = Math.max(
    0,
    Math.round(Number.isFinite(input.hargaDefault) ? input.hargaDefault : 0),
  );

  if (!nama) throw new Error('Nama barang wajib diisi.');
  if (!satuan) throw new Error('Satuan barang wajib diisi.');

  return { nama, satuan, kategori, hargaDefault };
}

export function findDuplicateBarang(
  existingList: Barang[],
  candidate: BarangInput,
  excludeId?: string,
): Barang | undefined {
  const key = `${normalizeTextKey(candidate.nama)}|${normalizeTextKey(
    candidate.satuan,
  )}`;
  return existingList.find((item) => {
    if (excludeId && item.id === excludeId) return false;
    return `${normalizeTextKey(item.nama)}|${normalizeTextKey(item.satuan)}` === key;
  });
}

export async function createBarang(
  ownerId: string,
  rawInput: BarangInput,
  cachedList?: Barang[],
): Promise<Barang> {
  const cleaned = validateBarangInput(rawInput);
  const current = cachedList ?? (await listAllBarang(ownerId));
  const duplicate = findDuplicateBarang(current, cleaned);
  if (duplicate) {
    throw new Error(
      `Barang "${duplicate.nama}" (${duplicate.satuan}) sudah terdaftar di Master Barang.`,
    );
  }

  const barangId = makeOrderedId('brg');
  const auditId = makeOrderedId('aud');
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'barang', barangId), {
      ownerId,
      ...cleaned,
      aktif: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'audit', auditId), {
      ownerId,
      waktu: serverTimestamp(),
      aksi: 'TAMBAH_BARANG',
      entitasId: barangId,
      ringkasan: `Tambah barang: ${cleaned.nama} (${cleaned.satuan})`.slice(
        0,
        200,
      ),
    });
    await batch.commit();

    return {
      id: barangId,
      ownerId,
      ...cleaned,
      aktif: true,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `barang/${barangId}`);
  }
}

export async function findOrCreateBarangFromDocument(
  ownerId: string,
  rawInput: BarangInput,
  cachedList: Barang[],
): Promise<Barang> {
  const cleaned = validateBarangInput(rawInput);
  const match = findDuplicateBarang(cachedList, cleaned);
  if (match) {
    return match;
  }
  const created = await createBarang(ownerId, cleaned, cachedList);
  cachedList.push(created);
  return created;
}

export async function updateBarang(
  ownerId: string,
  barangId: string,
  rawInput: BarangInput,
  currentAktif: boolean,
  cachedList?: Barang[],
): Promise<Barang> {
  const cleaned = validateBarangInput(rawInput);
  const current = cachedList ?? (await listAllBarang(ownerId));
  const duplicate = findDuplicateBarang(current, cleaned, barangId);
  if (duplicate) {
    throw new Error(
      `Duplikat barang "${duplicate.nama}" (${duplicate.satuan}) ditemukan.`,
    );
  }

  const auditId = makeOrderedId('aud');
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'barang', barangId), {
      ...cleaned,
      aktif: currentAktif,
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'audit', auditId), {
      ownerId,
      waktu: serverTimestamp(),
      aksi: 'UBAH_BARANG',
      entitasId: barangId,
      ringkasan: `Ubah barang: ${cleaned.nama} (${cleaned.satuan})`.slice(0, 200),
    });
    await batch.commit();

    return {
      id: barangId,
      ownerId,
      ...cleaned,
      aktif: currentAktif,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `barang/${barangId}`);
  }
}

export async function toggleBarangAktif(
  ownerId: string,
  barang: Barang,
): Promise<boolean> {
  const nextAktif = !barang.aktif;
  const auditId = makeOrderedId('aud');
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'barang', barang.id), {
      aktif: nextAktif,
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'audit', auditId), {
      ownerId,
      waktu: serverTimestamp(),
      aksi: nextAktif ? 'AKTIFKAN_BARANG' : 'NONAKTIF_BARANG',
      entitasId: barang.id,
      ringkasan: `${nextAktif ? 'Aktifkan' : 'Nonaktifkan'} barang: ${
        barang.nama
      }`.slice(0, 200),
    });
    await batch.commit();
    return nextAktif;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `barang/${barang.id}`);
  }
}
