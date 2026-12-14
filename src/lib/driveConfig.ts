import {
  deleteDoc,
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';
import type { DriveFolderConfig } from '../types/gangsar';

export interface SaveDriveFolderConfigInput {
  rootId: string;
  rootName: string;
  poId: string;
  poName: string;
  bastId: string;
  bastName: string;
  notaId: string;
  notaName: string;
  suratJalanId: string;
  suratJalanName: string;
  lastSyncedAt?: string;
}

export async function getDriveFolderConfig(
  ownerId: string,
): Promise<DriveFolderConfig | null> {
  const configId = `drive_${ownerId}`;
  const path = `drive_config/${configId}`;
  try {
    const snap = await getDoc(doc(db, 'drive_config', configId));
    if (!snap.exists()) {
      return null;
    }
    const d = snap.data();
    return {
      id: snap.id,
      ownerId: String(d.ownerId ?? ownerId),
      rootId: String(d.rootId ?? ''),
      rootName: String(d.rootName ?? 'Gangsar Jaya'),
      poId: String(d.poId ?? ''),
      poName: String(d.poName ?? ''),
      bastId: String(d.bastId ?? ''),
      bastName: String(d.bastName ?? ''),
      notaId: String(d.notaId ?? ''),
      notaName: String(d.notaName ?? ''),
      suratJalanId: String(d.suratJalanId ?? ''),
      suratJalanName: String(d.suratJalanName ?? ''),
      lastSyncedAt: String(d.lastSyncedAt ?? ''),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function saveDriveFolderConfig(
  ownerId: string,
  input: SaveDriveFolderConfigInput,
): Promise<DriveFolderConfig> {
  const rootId = input.rootId.trim().slice(0, 200);
  const rootName = (input.rootName.trim() || 'Gangsar Jaya').slice(0, 200);
  if (!rootId) {
    throw new Error('ID Folder Utama Google Drive wajib diisi.');
  }

  const payload = {
    rootId,
    rootName,
    poId: input.poId.trim().slice(0, 200),
    poName: input.poName.trim().slice(0, 200),
    bastId: input.bastId.trim().slice(0, 200),
    bastName: input.bastName.trim().slice(0, 200),
    notaId: input.notaId.trim().slice(0, 200),
    notaName: input.notaName.trim().slice(0, 200),
    suratJalanId: input.suratJalanId.trim().slice(0, 200),
    suratJalanName: input.suratJalanName.trim().slice(0, 200),
    lastSyncedAt: (input.lastSyncedAt || new Date().toISOString()).slice(0, 40),
  };

  const configId = `drive_${ownerId}`;
  const ref = doc(db, 'drive_config', configId);
  const path = `drive_config/${configId}`;

  try {
    const existingSnap = await getDoc(ref);
    if (existingSnap.exists()) {
      await updateDoc(ref, {
        ...payload,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        ownerId,
        ...payload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    return {
      id: configId,
      ownerId,
      ...payload,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteDriveFolderConfig(ownerId: string): Promise<void> {
  const configId = `drive_${ownerId}`;
  const path = `drive_config/${configId}`;
  try {
    await deleteDoc(doc(db, 'drive_config', configId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
