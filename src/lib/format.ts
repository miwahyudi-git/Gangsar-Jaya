export function formatRupiah(amount: number): string {
  const safeInt = Math.round(Number.isFinite(amount) ? amount : 0);
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(safeInt);
}

export function formatTanggalId(isoDate: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) {
    return isoDate;
  }
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  return new Intl.DateTimeFormat('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(dt);
}

export function formatTanggalIdLengkap(isoDate: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) {
    return isoDate;
  }
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  return new Intl.DateTimeFormat('id-ID', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(dt);
}

export function formatTanggalSlashShort(isoDate: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) {
    return isoDate;
  }
  const [y, m, d] = isoDate.split('-');
  return `${d}/${m}/${y.slice(-2)}`;
}

export function formatRibuan(amount: number): string {
  const safeInt = Math.round(Number.isFinite(amount) ? amount : 0);
  return new Intl.NumberFormat('id-ID', {
    maximumFractionDigits: 0,
  }).format(safeInt);
}

const MAX_LOGO_DATA_URL_LENGTH = 145000;

export async function resizeLogoToDataUrl(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Berkas harus berupa gambar (PNG, JPG, atau WebP).');
  }
  if (file.size > 5 * 1024 * 1024) {
    throw new Error('Ukuran berkas gambar maksimal 5 MB.');
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () =>
        reject(new Error('Gagal membaca gambar logo. Coba pilih file PNG atau JPG lain.'));
      el.src = objectUrl;
    });

    const maxSide = 220;
    const ratio = Math.min(1, maxSide / Math.max(img.width || 1, img.height || 1));
    const targetW = Math.max(1, Math.round(img.width * ratio));
    const targetH = Math.max(1, Math.round(img.height * ratio));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Browser tidak mendukung pemrosesan gambar kanvas.');
    }
    ctx.clearRect(0, 0, targetW, targetH);
    ctx.drawImage(img, 0, 0, targetW, targetH);

    // Coba PNG terlebih dahulu (menjaga transparansi logo)
    const pngUrl = canvas.toDataURL('image/png');
    if (pngUrl.length <= MAX_LOGO_DATA_URL_LENGTH) {
      return pngUrl;
    }

    // Jika PNG terlalu besar, kompres dengan JPEG berlatar putih
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, targetW, targetH);
    ctx.drawImage(img, 0, 0, targetW, targetH);

    for (const quality of [0.88, 0.76, 0.62, 0.48]) {
      const jpegUrl = canvas.toDataURL('image/jpeg', quality);
      if (jpegUrl.length <= MAX_LOGO_DATA_URL_LENGTH) {
        return jpegUrl;
      }
    }

    throw new Error(
      'Logo masih terlalu besar setelah dikompresi. Gunakan gambar logo yang lebih sederhana.',
    );
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export function getTodayIsoDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function normalizeTextKey(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, ' ');
}

export function normalizeNpsn(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, '');
}

export function sanitizePoKeyPart(nomorPO: string): string {
  return nomorPO
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_\-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 70);
}

/**
 * Menghasilkan ID berurutan terbalik berdasarkan timestamp agar pengurutan
 * default __name__ ASC di Firestore otomatis menampilkan data terbaru lebih dulu
 * tanpa memerlukan composite index tambahan.
 */
export function makeOrderedId(prefix: string): string {
  const inverted = String(9999999999999 - Date.now()).padStart(13, '0');
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${inverted}_${rand}`;
}

/**
 * Menghasilkan requestId transaksi dengan awalan tx_<uid>_ agar aturan get
 * pada dokumen yang belum ada tetap aman dan terikat ke pemiliknya.
 */
export function makeTxRequestId(ownerId: string): string {
  const inverted = String(9999999999999 - Date.now()).padStart(13, '0');
  const rand = Math.random().toString(36).slice(2, 8);
  return `tx_${ownerId}_${inverted}_${rand}`;
}

export function parseIntegerInput(raw: string): number {
  const digits = raw.replace(/[^\d]/g, '');
  if (!digits) return 0;
  const parsed = Number.parseInt(digits, 10);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
}

export function parseRupiahText(raw: string): number {
  const cleaned = raw.replace(/rp\.?/gi, '').trim();
  // Ambil angka integer (hapus pemisah ribuan koma atau titik)
  const noDecimals = cleaned.replace(/[.,]\d{2}$/, '');
  const digits = noDecimals.replace(/[^\d]/g, '');
  if (!digits) return 0;
  const n = Number.parseInt(digits, 10);
  return Number.isFinite(n) ? n : 0;
}

export function parseDdmmyyyyToIso(raw: string): string {
  const m = raw.trim().match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
  if (!m) return '';
  const day = m[1].padStart(2, '0');
  const month = m[2].padStart(2, '0');
  const year = m[3];
  return `${year}-${month}-${day}`;
}

export function formatReadableError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  if (raw.includes('Quota exceeded')) {
    return 'Kuota harian gratis Firestore tercapai. Silakan coba lagi setelah reset harian.';
  }
  try {
    const parsed = JSON.parse(raw) as { error?: string; operationType?: string };
    if (parsed?.error) {
      if (
        parsed.error.includes('Missing or insufficient permissions') ||
        parsed.error.includes('PERMISSION_DENIED')
      ) {
        return `Akses ${parsed.operationType || 'database'} ditolak oleh aturan keamanan Firestore.`;
      }
      return parsed.error;
    }
  } catch {
    // Bukan JSON
  }
  return raw;
}
