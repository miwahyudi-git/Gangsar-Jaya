import { getDriveFolderConfig, saveDriveFolderConfig } from './driveConfig';
import type { DriveFolderConfig } from '../types/gangsar';

export interface GangsarDriveFolders {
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
}

export type DriveFolderType = 'Root' | 'PO' | 'BAST' | 'Nota' | 'SuratJalan';
export type SubfolderSlotKey = 'po' | 'bast' | 'nota' | 'suratJalan';

export interface DriveFolderItem {
  id: string;
  name: string;
  webViewLink: string;
  parents?: string[];
  modifiedTime?: string;
}

export interface DriveSyncInspectionResult {
  folders: GangsarDriveFolders;
  missingSubfolders: Array<'PO' | 'BAST' | 'Nota' | 'SuratJalan'>;
  matchedSubfolders: Array<'PO' | 'BAST' | 'Nota' | 'SuratJalan'>;
  childFolders: DriveFolderItem[];
  verifiedAt: string;
}

export interface DriveUploadResult {
  fileId: string;
  fileName: string;
  webViewLink: string;
  folders: GangsarDriveFolders;
}

interface DriveFileListResponse {
  files?: Array<{
    id: string;
    name: string;
    webViewLink?: string;
    parents?: string[];
    modifiedTime?: string;
  }>;
}

interface DriveFileMetaResponse {
  id?: string;
  name?: string;
  mimeType?: string;
  trashed?: boolean;
  webViewLink?: string;
  parents?: string[];
}

const folderCacheByUser = new Map<string, GangsarDriveFolders>();

export function clearDriveFolderCache(): void {
  folderCacheByUser.clear();
}

export function hydrateDriveFolderCache(
  userUid: string,
  config: DriveFolderConfig | null,
): void {
  if (!config || !config.rootId) {
    folderCacheByUser.delete(userUid);
    return;
  }
  folderCacheByUser.set(userUid, {
    rootId: config.rootId,
    rootName: config.rootName || 'Gangsar Jaya',
    poId: config.poId || '',
    poName: config.poName || '',
    bastId: config.bastId || '',
    bastName: config.bastName || '',
    notaId: config.notaId || '',
    notaName: config.notaName || '',
    suratJalanId: config.suratJalanId || '',
    suratJalanName: config.suratJalanName || '',
  });
}

export function extractDriveFolderId(rawInput: string): string {
  const trimmed = rawInput.trim();
  if (!trimmed) return '';
  const foldersMatch = trimmed.match(/\/folders\/([a-zA-Z0-9_-]+)/);
  if (foldersMatch?.[1]) {
    return foldersMatch[1];
  }
  const openIdMatch = trimmed.match(/[?&]id=([a-zA-Z0-9_-]+)/);
  if (openIdMatch?.[1]) {
    return openIdMatch[1];
  }
  return trimmed.replace(/[^a-zA-Z0-9_-]/g, '');
}

function escapeDriveQueryValue(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

async function parseDriveError(res: Response, fallback: string): Promise<string> {
  if (res.status === 401) {
    return 'Sesi akses Google Drive kedaluwarsa. Silakan sambungkan ulang Google Drive.';
  }
  if (res.status === 403) {
    return `${fallback}: Izin Google Drive belum mencukupi. Klik "Ganti / Sambung Ulang Akun Google" untuk menyetujui akses Google Drive.`;
  }
  try {
    const body = (await res.json()) as { error?: { message?: string } };
    if (body?.error?.message) {
      return `${fallback}: ${body.error.message}`;
    }
  } catch {
    // Abaikan error parsing JSON
  }
  return `${fallback} (HTTP ${res.status})`;
}

export async function listUserDriveFolders(
  accessToken: string,
  options?: {
    parentId?: string;
    searchQuery?: string;
    pageSize?: number;
  },
): Promise<DriveFolderItem[]> {
  const conditions = [
    `mimeType = 'application/vnd.google-apps.folder'`,
    `trashed = false`,
  ];
  if (options?.parentId) {
    conditions.push(`'${escapeDriveQueryValue(options.parentId)}' in parents`);
  }
  if (options?.searchQuery?.trim()) {
    conditions.push(
      `name contains '${escapeDriveQueryValue(options.searchQuery.trim())}'`,
    );
  }

  const url = new URL('https://www.googleapis.com/drive/v3/files');
  url.searchParams.set('q', conditions.join(' and '));
  url.searchParams.set(
    'fields',
    'files(id,name,webViewLink,parents,modifiedTime)',
  );
  url.searchParams.set('orderBy', 'folder,modifiedTime desc,name');
  url.searchParams.set('pageSize', String(options?.pageSize ?? 50));
  url.searchParams.set('supportsAllDrives', 'true');
  url.searchParams.set('includeItemsFromAllDrives', 'true');

  const res = await fetch(url.toString(), {
    headers: { Authorization: `Bearer ${accessToken}` },
  });

  if (!res.ok) {
    throw new Error(
      await parseDriveError(res, 'Gagal mengambil daftar folder Google Drive'),
    );
  }

  const data = (await res.json()) as DriveFileListResponse;
  return (data.files ?? []).map((f) => ({
    id: f.id,
    name: f.name,
    webViewLink:
      f.webViewLink || `https://drive.google.com/drive/folders/${f.id}`,
    parents: f.parents,
    modifiedTime: f.modifiedTime,
  }));
}

export async function verifyDriveFolder(
  accessToken: string,
  rawFolderIdOrUrl: string,
): Promise<DriveFolderItem> {
  const folderId = extractDriveFolderId(rawFolderIdOrUrl);
  if (!folderId) {
    throw new Error('ID atau tautan folder Google Drive tidak valid.');
  }

  const res = await fetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(
      folderId,
    )}?fields=id,name,mimeType,trashed,webViewLink,parents&supportsAllDrives=true`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
    },
  );

  if (res.status === 404) {
    throw new Error(
      `Folder Google Drive dengan ID "${folderId}" tidak ditemukan atau bukan milik akun ini.`,
    );
  }
  if (!res.ok) {
    throw new Error(
      await parseDriveError(
        res,
        `Gagal memeriksa folder Google Drive "${folderId}"`,
      ),
    );
  }

  const meta = (await res.json()) as DriveFileMetaResponse;
  if (!meta.id) {
    throw new Error('Respons folder Google Drive tidak lengkap.');
  }
  if (meta.trashed) {
    throw new Error(
      `Folder "${meta.name || folderId}" berada di Sampah (Trash) Google Drive.`,
    );
  }
  if (meta.mimeType !== 'application/vnd.google-apps.folder') {
    throw new Error(
      `Item "${meta.name || folderId}" bukan sebuah folder Google Drive.`,
    );
  }

  return {
    id: meta.id,
    name: meta.name || folderId,
    webViewLink:
      meta.webViewLink || `https://drive.google.com/drive/folders/${meta.id}`,
    parents: meta.parents,
  };
}

export async function createDriveFolderManual(
  accessToken: string,
  folderName: string,
  parentId?: string,
): Promise<DriveFolderItem> {
  const cleanName = folderName.trim();
  if (!cleanName) {
    throw new Error('Nama folder tidak boleh kosong.');
  }

  const res = await fetch(
    'https://www.googleapis.com/drive/v3/files?fields=id,name,webViewLink,parents&supportsAllDrives=true',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        name: cleanName,
        mimeType: 'application/vnd.google-apps.folder',
        ...(parentId ? { parents: [parentId] } : {}),
      }),
    },
  );

  if (!res.ok) {
    throw new Error(
      await parseDriveError(res, `Gagal membuat folder "${cleanName}"`),
    );
  }

  const created = (await res.json()) as DriveFileMetaResponse;
  if (!created.id) {
    throw new Error(`Folder "${cleanName}" dibuat tetapi ID tidak diterima.`);
  }

  return {
    id: created.id,
    name: created.name || cleanName,
    webViewLink:
      created.webViewLink ||
      `https://drive.google.com/drive/folders/${created.id}`,
    parents: created.parents,
  };
}

async function findOrCreateFolder(
  accessToken: string,
  folderName: string,
  parentId?: string,
): Promise<DriveFolderItem> {
  const parentFilter = parentId
    ? `'${escapeDriveQueryValue(parentId)}' in parents`
    : `'root' in parents`;
  const q = `mimeType = 'application/vnd.google-apps.folder' and name = '${escapeDriveQueryValue(
    folderName,
  )}' and ${parentFilter} and trashed = false`;

  const searchUrl = new URL('https://www.googleapis.com/drive/v3/files');
  searchUrl.searchParams.set('q', q);
  searchUrl.searchParams.set('fields', 'files(id,name,webViewLink,parents)');
  searchUrl.searchParams.set('spaces', 'drive');
  searchUrl.searchParams.set('pageSize', '5');
  searchUrl.searchParams.set('supportsAllDrives', 'true');
  searchUrl.searchParams.set('includeItemsFromAllDrives', 'true');

  const searchRes = await fetch(searchUrl.toString(), {
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  });

  if (!searchRes.ok) {
    throw new Error(
      await parseDriveError(searchRes, `Gagal memeriksa folder "${folderName}"`),
    );
  }

  const searchData = (await searchRes.json()) as DriveFileListResponse;
  const existing = searchData.files?.[0];
  if (existing?.id) {
    return {
      id: existing.id,
      name: existing.name || folderName,
      webViewLink:
        existing.webViewLink ||
        `https://drive.google.com/drive/folders/${existing.id}`,
      parents: existing.parents,
    };
  }

  return createDriveFolderManual(accessToken, folderName, parentId);
}

function matchSubfolderName(
  children: DriveFolderItem[],
  aliases: string[],
): DriveFolderItem | undefined {
  const normalizedAliases = aliases.map((a) => a.toLowerCase());
  return children.find((c) =>
    normalizedAliases.includes(c.name.trim().toLowerCase()),
  );
}

export async function inspectAndSyncDriveFolders(
  accessToken: string,
  options: {
    rootFolderIdOrUrl?: string;
    customSlotIds?: Partial<Record<SubfolderSlotKey, string>>;
    createMissingSubfolders?: boolean;
  },
): Promise<DriveSyncInspectionResult> {
  let rootMeta: DriveFolderItem;
  if (options.rootFolderIdOrUrl?.trim()) {
    rootMeta = await verifyDriveFolder(accessToken, options.rootFolderIdOrUrl);
  } else {
    // Cari folder "Gangsar Jaya" di seluruh Drive pengguna (prioritas root / terbaru)
    const candidates = await listUserDriveFolders(accessToken, {
      searchQuery: 'Gangsar Jaya',
      pageSize: 15,
    });
    const exactMatch = candidates.find(
      (f) => f.name.trim().toLowerCase() === 'gangsar jaya',
    );
    if (!exactMatch) {
      throw new Error(
        'Folder "Gangsar Jaya" belum ditemukan di Google Drive Anda. Buat folder di Google Drive terlebih dahulu atau pilih folder yang sudah ada dari daftar.',
      );
    }
    rootMeta = exactMatch;
  }

  const childFolders = await listUserDriveFolders(accessToken, {
    parentId: rootMeta.id,
    pageSize: 100,
  });

  const slotDefs: Array<{
    key: SubfolderSlotKey;
    label: 'PO' | 'BAST' | 'Nota' | 'SuratJalan';
    aliases: string[];
  }> = [
    { key: 'po', label: 'PO', aliases: ['po', 'dokumen po', 'surat pesanan'] },
    { key: 'bast', label: 'BAST', aliases: ['bast', 'dokumen bast', 'berita acara'] },
    { key: 'nota', label: 'Nota', aliases: ['nota', 'invoice', 'inv'] },
    {
      key: 'suratJalan',
      label: 'SuratJalan',
      aliases: ['suratjalan', 'surat jalan', 'surat_jalan', 'sj'],
    },
  ];

  const resolvedSlots: Record<SubfolderSlotKey, { id: string; name: string }> = {
    po: { id: '', name: '' },
    bast: { id: '', name: '' },
    nota: { id: '', name: '' },
    suratJalan: { id: '', name: '' },
  };
  const missingSubfolders: Array<'PO' | 'BAST' | 'Nota' | 'SuratJalan'> = [];
  const matchedSubfolders: Array<'PO' | 'BAST' | 'Nota' | 'SuratJalan'> = [];

  for (const def of slotDefs) {
    const customRaw = options.customSlotIds?.[def.key]?.trim();
    if (customRaw && customRaw !== rootMeta.id) {
      const verified = await verifyDriveFolder(accessToken, customRaw);
      resolvedSlots[def.key] = { id: verified.id, name: verified.name };
      matchedSubfolders.push(def.label);
      continue;
    }

    const matchedChild = matchSubfolderName(childFolders, def.aliases);
    if (matchedChild) {
      resolvedSlots[def.key] = { id: matchedChild.id, name: matchedChild.name };
      matchedSubfolders.push(def.label);
      continue;
    }

    if (options.createMissingSubfolders) {
      const created = await createDriveFolderManual(
        accessToken,
        def.label,
        rootMeta.id,
      );
      childFolders.push(created);
      resolvedSlots[def.key] = { id: created.id, name: created.name };
      matchedSubfolders.push(def.label);
    } else {
      missingSubfolders.push(def.label);
    }
  }

  return {
    folders: {
      rootId: rootMeta.id,
      rootName: rootMeta.name,
      poId: resolvedSlots.po.id,
      poName: resolvedSlots.po.name,
      bastId: resolvedSlots.bast.id,
      bastName: resolvedSlots.bast.name,
      notaId: resolvedSlots.nota.id,
      notaName: resolvedSlots.nota.name,
      suratJalanId: resolvedSlots.suratJalan.id,
      suratJalanName: resolvedSlots.suratJalan.name,
    },
    missingSubfolders,
    matchedSubfolders,
    childFolders,
    verifiedAt: new Date().toISOString(),
  };
}

async function resolveFolderSlot(
  accessToken: string,
  configuredId: string,
  configuredName: string,
  fallbackFolderName: string,
  rootId: string,
): Promise<{ id: string; name: string }> {
  if (configuredId) {
    try {
      const verified = await verifyDriveFolder(accessToken, configuredId);
      return { id: verified.id, name: verified.name || configuredName };
    } catch {
      // Jika folder slot lama terhapus/dipindah, buat atau cari ulang di dalam rootId
    }
  }
  const resolved = await findOrCreateFolder(
    accessToken,
    fallbackFolderName,
    rootId,
  );
  return { id: resolved.id, name: resolved.name };
}

export async function ensureGangsarJayaFolders(
  accessToken: string,
  userUid: string,
): Promise<GangsarDriveFolders> {
  const cached = folderCacheByUser.get(userUid);
  if (cached?.rootId) {
    try {
      await verifyDriveFolder(accessToken, cached.rootId);
      if (
        cached.poId &&
        cached.bastId &&
        cached.notaId &&
        cached.suratJalanId
      ) {
        return cached;
      }
    } catch {
      folderCacheByUser.delete(userUid);
    }
  }

  const savedConfig = await getDriveFolderConfig(userUid);
  if (savedConfig?.rootId) {
    try {
      const rootMeta = await verifyDriveFolder(accessToken, savedConfig.rootId);
      const [po, bast, nota, suratJalan] = await Promise.all([
        resolveFolderSlot(
          accessToken,
          savedConfig.poId,
          savedConfig.poName,
          'PO',
          rootMeta.id,
        ),
        resolveFolderSlot(
          accessToken,
          savedConfig.bastId,
          savedConfig.bastName,
          'BAST',
          rootMeta.id,
        ),
        resolveFolderSlot(
          accessToken,
          savedConfig.notaId,
          savedConfig.notaName,
          'Nota',
          rootMeta.id,
        ),
        resolveFolderSlot(
          accessToken,
          savedConfig.suratJalanId,
          savedConfig.suratJalanName,
          'SuratJalan',
          rootMeta.id,
        ),
      ]);

      const resolvedFolders: GangsarDriveFolders = {
        rootId: rootMeta.id,
        rootName: rootMeta.name,
        poId: po.id,
        poName: po.name,
        bastId: bast.id,
        bastName: bast.name,
        notaId: nota.id,
        notaName: nota.name,
        suratJalanId: suratJalan.id,
        suratJalanName: suratJalan.name,
      };

      const changed =
        savedConfig.rootName !== resolvedFolders.rootName ||
        savedConfig.poId !== resolvedFolders.poId ||
        savedConfig.bastId !== resolvedFolders.bastId ||
        savedConfig.notaId !== resolvedFolders.notaId ||
        savedConfig.suratJalanId !== resolvedFolders.suratJalanId;
      if (changed) {
        void saveDriveFolderConfig(userUid, resolvedFolders);
      }

      folderCacheByUser.set(userUid, resolvedFolders);
      return resolvedFolders;
    } catch {
      // Jika folder tersinkron sebelumnya tidak dapat diakses lagi, lanjut ke fallback
    }
  }

  const rootMeta = await findOrCreateFolder(accessToken, 'Gangsar Jaya');
  const [poMeta, bastMeta, notaMeta, suratJalanMeta] = await Promise.all([
    findOrCreateFolder(accessToken, 'PO', rootMeta.id),
    findOrCreateFolder(accessToken, 'BAST', rootMeta.id),
    findOrCreateFolder(accessToken, 'Nota', rootMeta.id),
    findOrCreateFolder(accessToken, 'SuratJalan', rootMeta.id),
  ]);

  const folders: GangsarDriveFolders = {
    rootId: rootMeta.id,
    rootName: rootMeta.name,
    poId: poMeta.id,
    poName: poMeta.name,
    bastId: bastMeta.id,
    bastName: bastMeta.name,
    notaId: notaMeta.id,
    notaName: notaMeta.name,
    suratJalanId: suratJalanMeta.id,
    suratJalanName: suratJalanMeta.name,
  };
  folderCacheByUser.set(userUid, folders);
  return folders;
}

export async function uploadPdfToDriveFolder(
  accessToken: string,
  userUid: string,
  folderType: DriveFolderType,
  fileBlob: Blob,
  fileName: string,
): Promise<DriveUploadResult> {
  const folders = await ensureGangsarJayaFolders(accessToken, userUid);
  const targetFolderId =
    folderType === 'Root'
      ? folders.rootId
      : folderType === 'PO'
        ? folders.poId
        : folderType === 'BAST'
          ? folders.bastId
          : folderType === 'Nota'
            ? folders.notaId
            : folders.suratJalanId;

  const metadata = new Blob(
    [
      JSON.stringify({
        name: fileName,
        mimeType: 'application/pdf',
        parents: [targetFolderId],
      }),
    ],
    { type: 'application/json' },
  );

  const formData = new FormData();
  formData.append('metadata', metadata);
  formData.append('file', fileBlob, fileName);

  const uploadRes = await fetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,webViewLink&supportsAllDrives=true',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
      body: formData,
    },
  );

  if (!uploadRes.ok) {
    throw new Error(
      await parseDriveError(
        uploadRes,
        `Gagal mengunggah PDF ke folder ${folderType}`,
      ),
    );
  }

  const uploaded = (await uploadRes.json()) as DriveFileMetaResponse;
  if (!uploaded.id) {
    throw new Error('Berkas terkirim namun ID file Google Drive tidak diterima.');
  }

  return {
    fileId: uploaded.id,
    fileName: uploaded.name || fileName,
    webViewLink:
      uploaded.webViewLink || `https://drive.google.com/file/d/${uploaded.id}/view`,
    folders,
  };
}

export async function uploadTestFileToDrive(
  accessToken: string,
  userUid: string,
  userEmail: string,
): Promise<DriveUploadResult> {
  const folders = await ensureGangsarJayaFolders(accessToken, userUid);

  const nowIso = new Date().toISOString();
  const fileName = `uji-sambungan-${nowIso.slice(0, 19).replace(/[:T]/g, '-')}.txt`;
  const content = [
    'Uji Sambungan Google Drive — Gangsar Jaya',
    `Akun Google: ${userEmail}`,
    `Waktu Unggah: ${nowIso}`,
    `Folder Utama: ${folders.rootName} (${folders.rootId})`,
    `Subfolder: PO=${folders.poName}, BAST=${folders.bastName}, Nota=${folders.notaName}, SuratJalan=${folders.suratJalanName}`,
    'Status: Sambungan dan sinkronisasi folder Google Drive berhasil.',
  ].join('\n');

  const boundary = `gangsar_jaya_${Date.now()}`;
  const metadata = JSON.stringify({
    name: fileName,
    mimeType: 'text/plain',
    parents: [folders.rootId],
  });

  const multipartBody =
    `--${boundary}\r\n` +
    'Content-Type: application/json; charset=UTF-8\r\n\r\n' +
    `${metadata}\r\n` +
    `--${boundary}\r\n` +
    'Content-Type: text/plain; charset=UTF-8\r\n\r\n' +
    `${content}\r\n` +
    `--${boundary}--`;

  const uploadRes = await fetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,webViewLink&supportsAllDrives=true',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body: multipartBody,
    },
  );

  if (!uploadRes.ok) {
    throw new Error(
      await parseDriveError(uploadRes, 'Gagal mengunggah berkas uji ke Google Drive'),
    );
  }

  const uploaded = (await uploadRes.json()) as DriveFileMetaResponse;
  if (!uploaded.id) {
    throw new Error('Berkas berhasil dikirim namun ID berkas Drive tidak diterima.');
  }

  return {
    fileId: uploaded.id,
    fileName: uploaded.name || fileName,
    webViewLink:
      uploaded.webViewLink || `https://drive.google.com/file/d/${uploaded.id}/view`,
    folders,
  };
}
