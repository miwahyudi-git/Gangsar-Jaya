import {
  collection,
  deleteDoc,
  doc,
  getDocFromServer,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  type Timestamp,
  where,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';

export interface UjiSambunganRecord {
  id: string;
  ownerId: string;
  ownerEmail: string;
  catatan: string;
  status: 'terhubung';
  createdAtMs: number | null;
  createdAtLabel: string;
}

const COLLECTION_NAME = 'uji_sambungan';
export const MAX_CATATAN_LENGTH = 200;

function formatTimestamp(ts: unknown): { ms: number | null; label: string } {
  if (ts && typeof ts === 'object' && 'toMillis' in ts) {
    const millis = (ts as Timestamp).toMillis();
    const formatted = new Intl.DateTimeFormat('id-ID', {
      dateStyle: 'medium',
      timeStyle: 'medium',
    }).format(new Date(millis));
    return { ms: millis, label: formatted };
  }
  return { ms: null, label: 'Baru saja' };
}

export async function writeAndReadBackConnectionTest(
  ownerId: string,
  ownerEmail: string,
  rawCatatan: string,
): Promise<UjiSambunganRecord> {
  const catatan = rawCatatan.trim().slice(0, MAX_CATATAN_LENGTH);
  if (!catatan) {
    throw new Error('Catatan uji sambungan tidak boleh kosong.');
  }
  if (!/^[a-zA-Z0-9_\-]+$/.test(ownerId)) {
    throw new Error('ID akun pengguna tidak valid.');
  }

  const docId = `uji_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const docPath = `${COLLECTION_NAME}/${docId}`;
  const docRef = doc(db, COLLECTION_NAME, docId);

  try {
    await setDoc(docRef, {
      ownerId,
      ownerEmail,
      catatan,
      status: 'terhubung',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, docPath);
  }

  try {
    const snap = await getDocFromServer(docRef);
    if (!snap.exists()) {
      throw new Error('Dokumen berhasil ditulis namun tidak ditemukan saat dibaca ulang.');
    }
    const data = snap.data();
    const { ms, label } = formatTimestamp(data.createdAt);
    return {
      id: snap.id,
      ownerId: String(data.ownerId ?? ''),
      ownerEmail: String(data.ownerEmail ?? ''),
      catatan: String(data.catatan ?? ''),
      status: 'terhubung',
      createdAtMs: ms,
      createdAtLabel: label,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, docPath);
  }
}

export async function listUserConnectionTests(
  ownerId: string,
  maxItems = 5,
): Promise<UjiSambunganRecord[]> {
  try {
    // Query terikat limit tanpa composite index, diurutkan di klien untuk daftar ringkas
    const q = query(
      collection(db, COLLECTION_NAME),
      where('ownerId', '==', ownerId),
      limit(Math.min(Math.max(maxItems, 1), 10)),
    );
    const snap = await getDocs(q);
    const records: UjiSambunganRecord[] = snap.docs.map((item) => {
      const data = item.data();
      const { ms, label } = formatTimestamp(data.createdAt);
      return {
        id: item.id,
        ownerId: String(data.ownerId ?? ''),
        ownerEmail: String(data.ownerEmail ?? ''),
        catatan: String(data.catatan ?? ''),
        status: 'terhubung',
        createdAtMs: ms,
        createdAtLabel: label,
      };
    });

    return records.sort((a, b) => (b.createdAtMs ?? 0) - (a.createdAtMs ?? 0));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, COLLECTION_NAME);
  }
}

export async function deleteUserConnectionTest(docId: string): Promise<void> {
  const docPath = `${COLLECTION_NAME}/${docId}`;
  try {
    await deleteDoc(doc(db, COLLECTION_NAME, docId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, docPath);
  }
}
