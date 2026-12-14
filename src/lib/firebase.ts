import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import { doc, getDocFromServer, getFirestore } from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);
const configuredDatabaseId = (
  firebaseConfig as { firestoreDatabaseId?: string }
).firestoreDatabaseId;
export const db = configuredDatabaseId
  ? getFirestore(app, configuredDatabaseId)
  : getFirestore(app);
export const auth = getAuth(app);

export const DRIVE_SCOPES = [
  'https://www.googleapis.com/auth/drive.file',
  'https://www.googleapis.com/auth/drive',
] as const;
export const DRIVE_SCOPE = DRIVE_SCOPES[1];

// Token akses Google Drive disimpan ketat hanya di memori (bukan localStorage/sessionStorage)
let cachedDriveAccessToken: string | null = null;
let cachedDriveTokenEmail: string | null = null;

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error:', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export interface ConnectionProbeResult {
  reachable: boolean;
  detail: string;
}

export async function testFirestoreServerConnection(): Promise<ConnectionProbeResult> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return {
      reachable: true,
      detail: 'Server Firestore merespons normal.',
    };
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    if (msg.includes('the client is offline')) {
      return {
        reachable: false,
        detail: 'Klien sedang offline atau konfigurasi Firebase belum terjangkau.',
      };
    }
    // Penolakan izin pada dokumen probe 'test/connection' tetap membuktikan server Firestore merespons
    return {
      reachable: true,
      detail: 'Server Firestore aktif dan aturan keamanan merespons.',
    };
  }
}

export function subscribeAuthState(
  callback: (user: User | null) => void,
): () => void {
  return onAuthStateChanged(auth, (user) => {
    if (!user || (cachedDriveTokenEmail && user.email !== cachedDriveTokenEmail)) {
      cachedDriveAccessToken = null;
      cachedDriveTokenEmail = null;
    }
    callback(user);
  });
}

export async function signInWithGoogleDrive(): Promise<{
  user: User;
  accessToken: string;
}> {
  const provider = new GoogleAuthProvider();
  for (const scope of DRIVE_SCOPES) {
    provider.addScope(scope);
  }
  // Selalu tampilkan pemilih akun Google agar pengguna bebas memilih akun & Drive penyimpanan
  provider.setCustomParameters({
    prompt: 'select_account',
  });

  const result = await signInWithPopup(auth, provider);
  if (!result.user.emailVerified) {
    await signOut(auth);
    cachedDriveAccessToken = null;
    cachedDriveTokenEmail = null;
    throw new Error(
      'Email akun Google ini belum terverifikasi. Silakan pilih akun Google yang sudah terverifikasi.',
    );
  }

  const credential = GoogleAuthProvider.credentialFromResult(result);
  if (!credential?.accessToken) {
    throw new Error(
      'Token akses Google Drive tidak diterima. Pastikan Anda menyetujui izin akses Google Drive.',
    );
  }

  cachedDriveAccessToken = credential.accessToken;
  cachedDriveTokenEmail = result.user.email ?? null;
  return {
    user: result.user,
    accessToken: cachedDriveAccessToken,
  };
}

export function getDriveAccessToken(): string | null {
  if (!auth.currentUser) {
    cachedDriveAccessToken = null;
    cachedDriveTokenEmail = null;
    return null;
  }
  if (
    cachedDriveTokenEmail &&
    auth.currentUser.email &&
    cachedDriveTokenEmail !== auth.currentUser.email
  ) {
    cachedDriveAccessToken = null;
    cachedDriveTokenEmail = null;
    return null;
  }
  return cachedDriveAccessToken;
}

export function clearDriveAccessToken(): void {
  cachedDriveAccessToken = null;
  cachedDriveTokenEmail = null;
}

export async function logoutGoogle(): Promise<void> {
  clearDriveAccessToken();
  await signOut(auth);
}
