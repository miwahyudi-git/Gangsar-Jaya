import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import type { User } from 'firebase/auth';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ImagePlus,
  Loader2,
  Save,
  Store,
  Trash2,
  Upload,
} from 'lucide-react';
import { formatReadableError, resizeLogoToDataUrl } from '../lib/format';
import { type ProfilUsahaInput, saveProfilUsaha } from '../lib/masterData';
import type { DriveFolderConfig, ProfilUsaha } from '../types/gangsar';
import { DriveSyncPanel } from './DriveSyncPanel';
import { StageZeroConsole } from './StageZeroConsole';

interface PengaturanViewProps {
  user: User;
  driveToken: string | null;
  driveConfig: DriveFolderConfig | null;
  onDriveConfigUpdated: (updated: DriveFolderConfig | null) => void;
  profilUsaha: ProfilUsaha;
  onProfilUpdated: (updated: ProfilUsaha) => void;
  onSwitchAccount: () => Promise<void>;
  isSwitchingAccount: boolean;
}

export function PengaturanView({
  user,
  driveToken,
  driveConfig,
  onDriveConfigUpdated,
  profilUsaha,
  onProfilUpdated,
  onSwitchAccount,
  isSwitchingAccount,
}: PengaturanViewProps) {
  const [form, setForm] = useState<ProfilUsahaInput>({
    namaUsaha: profilUsaha.namaUsaha,
    alamat: profilUsaha.alamat,
    noHp: profilUsaha.noHp,
    namaPenandatangan: profilUsaha.namaPenandatangan,
    jabatanPenandatangan: profilUsaha.jabatanPenandatangan,
    logoDataUrl: profilUsaha.logoDataUrl ?? '',
  });
  const [isSaving, setIsSaving] = useState(false);
  const [isProcessingLogo, setIsProcessingLogo] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [showStageZero, setShowStageZero] = useState(false);
  const logoInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setForm({
      namaUsaha: profilUsaha.namaUsaha,
      alamat: profilUsaha.alamat,
      noHp: profilUsaha.noHp,
      namaPenandatangan: profilUsaha.namaPenandatangan,
      jabatanPenandatangan: profilUsaha.jabatanPenandatangan,
      logoDataUrl: profilUsaha.logoDataUrl ?? '',
    });
  }, [profilUsaha]);

  const handleLogoFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setIsProcessingLogo(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const dataUrl = await resizeLogoToDataUrl(file);
      setForm((prev) => ({ ...prev, logoDataUrl: dataUrl }));
      setSuccessMsg(
        'Logo siap digunakan. Klik "Simpan Profil Usaha" untuk menyimpan perubahan.',
      );
    } catch (err) {
      setErrorMsg(formatReadableError(err));
    } finally {
      setIsProcessingLogo(false);
    }
  };

  const handleRemoveLogo = () => {
    setForm((prev) => ({ ...prev, logoDataUrl: '' }));
    setSuccessMsg(
      'Logo dihapus dari pratinjau. Klik "Simpan Profil Usaha" untuk menerapkan.',
    );
  };

  const handleSaveProfil = async (e: FormEvent) => {
    e.preventDefault();
    setIsSaving(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const updated = await saveProfilUsaha(user.uid, form);
      onProfilUpdated(updated);
      setSuccessMsg('Profil usaha dan logo berhasil disimpan ke Firestore.');
    } catch (err) {
      setErrorMsg(formatReadableError(err));
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl sm:text-2xl font-bold text-slate-900">
          Pengaturan Usaha &amp; Sambungan
        </h1>
        <p className="text-sm text-slate-600 mt-0.5">
          Identitas usaha dan logo digunakan pada kop dokumen serta tanda tangan
          BAST, Nota, dan Surat Jalan.
        </p>
      </div>

      {/* Form Profil Usaha */}
      <section className="surface-panel p-5 sm:p-7 space-y-5">
        <div className="flex items-center gap-2.5 pb-3 border-b border-slate-100">
          <Store className="w-5 h-5 text-teal-700 shrink-0" aria-hidden="true" />
          <h2 className="text-lg font-semibold text-slate-900">
            Profil Usaha Gangsar Jaya
          </h2>
        </div>

        {errorMsg && (
          <div
            role="alert"
            className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-sm text-red-800 flex items-start gap-2.5"
          >
            <AlertCircle
              className="w-4 h-4 text-red-700 shrink-0 mt-0.5"
              aria-hidden="true"
            />
            <span>{errorMsg}</span>
          </div>
        )}

        {successMsg && (
          <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-sm text-emerald-900 flex items-start gap-2.5">
            <CheckCircle2
              className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5"
              aria-hidden="true"
            />
            <span>{successMsg}</span>
          </div>
        )}

        <form onSubmit={handleSaveProfil} className="space-y-5">
          {/* Unggah Logo Usaha */}
          <div className="p-4 sm:p-5 rounded-2xl bg-[#F7FAF9] border border-slate-200/80 flex flex-col sm:flex-row sm:items-center gap-4">
            <button
              type="button"
              onClick={() => logoInputRef.current?.click()}
              disabled={isProcessingLogo}
              aria-label="Pilih file logo usaha"
              className="w-24 h-24 rounded-2xl border border-dashed border-slate-300 bg-logo-checker flex items-center justify-center overflow-hidden shrink-0 hover:border-teal-700 transition-colors cursor-pointer"
            >
              {isProcessingLogo ? (
                <Loader2
                  className="w-6 h-6 animate-spin text-teal-700"
                  aria-hidden="true"
                />
              ) : form.logoDataUrl ? (
                <img
                  src={form.logoDataUrl}
                  alt="Logo Usaha"
                  className="w-full h-full object-contain p-1.5"
                />
              ) : (
                <div className="flex flex-col items-center gap-1 text-slate-400">
                  <ImagePlus className="w-6 h-6" aria-hidden="true" />
                  <span className="text-[10px] font-medium">Logo</span>
                </div>
              )}
            </button>

            <div className="flex-1 min-w-0 space-y-2">
              <div>
                <p className="text-sm font-semibold text-slate-900">
                  Logo Usaha (Kop Surat Jalan, Nota &amp; BAST)
                </p>
                <p className="text-xs text-slate-500">
                  Format PNG, JPG, atau WebP. Gambar otomatis diperkecil agar
                  tajam dan ringan saat dicetak ke PDF.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  ref={logoInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={(e) => void handleLogoFileChange(e)}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => logoInputRef.current?.click()}
                  disabled={isProcessingLogo}
                  className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-4 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-800 hover:bg-slate-100 cursor-pointer disabled:opacity-60"
                >
                  <Upload className="w-4 h-4 text-teal-700" aria-hidden="true" />
                  <span>{form.logoDataUrl ? 'Ganti Logo' : 'Unggah Logo'}</span>
                </button>
                {form.logoDataUrl && (
                  <button
                    type="button"
                    onClick={handleRemoveLogo}
                    className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-3.5 py-2 rounded-xl border border-red-200 bg-white text-xs font-medium text-red-700 hover:bg-red-50 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Hapus Logo</span>
                  </button>
                )}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label
                htmlFor="prof-nama"
                className="block text-xs font-medium text-slate-700"
              >
                Nama Usaha *
              </label>
              <input
                id="prof-nama"
                type="text"
                required
                maxLength={120}
                value={form.namaUsaha}
                onChange={(e) =>
                  setForm({ ...form, namaUsaha: e.target.value })
                }
                className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-700"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="prof-hp"
                className="block text-xs font-medium text-slate-700"
              >
                Nomor HP / Kontak Usaha
              </label>
              <input
                id="prof-hp"
                type="tel"
                maxLength={40}
                value={form.noHp}
                onChange={(e) => setForm({ ...form, noHp: e.target.value })}
                placeholder="Contoh: 0812..."
                className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-700"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="prof-ttd"
                className="block text-xs font-medium text-slate-700"
              >
                Nama Penandatangan Dokumen
              </label>
              <input
                id="prof-ttd"
                type="text"
                maxLength={100}
                value={form.namaPenandatangan}
                onChange={(e) =>
                  setForm({ ...form, namaPenandatangan: e.target.value })
                }
                placeholder="Nama pemilik / pengirim"
                className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-700"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="prof-jabatan"
                className="block text-xs font-medium text-slate-700"
              >
                Jabatan Penandatangan
              </label>
              <input
                id="prof-jabatan"
                type="text"
                maxLength={100}
                value={form.jabatanPenandatangan}
                onChange={(e) =>
                  setForm({ ...form, jabatanPenandatangan: e.target.value })
                }
                placeholder="Contoh: Pemilik"
                className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-700"
              />
            </div>

            <div className="space-y-1.5 sm:col-span-2">
              <label
                htmlFor="prof-alamat"
                className="block text-xs font-medium text-slate-700"
              >
                Alamat Usaha
              </label>
              <textarea
                id="prof-alamat"
                rows={2}
                maxLength={300}
                value={form.alamat}
                onChange={(e) => setForm({ ...form, alamat: e.target.value })}
                placeholder="Alamat lengkap usaha untuk kop dokumen"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-700"
              />
            </div>
          </div>

          <div className="flex justify-end pt-1">
            <button
              type="submit"
              disabled={isSaving || isProcessingLogo}
              className="inline-flex items-center justify-center gap-2 min-h-[44px] px-5 py-2.5 rounded-xl bg-teal-700 text-white text-sm font-medium hover:bg-teal-800 cursor-pointer disabled:opacity-60"
            >
              {isSaving ? (
                <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
              ) : (
                <Save className="w-4 h-4" aria-hidden="true" />
              )}
              <span>Simpan Profil Usaha</span>
            </button>
          </div>
        </form>
      </section>

      {/* Panel Pengaturan Folder & Sinkronisasi Google Drive */}
      <DriveSyncPanel
        user={user}
        driveToken={driveToken}
        driveConfig={driveConfig}
        onDriveConfigUpdated={onDriveConfigUpdated}
        onSwitchAccount={onSwitchAccount}
        isSwitchingAccount={isSwitchingAccount}
      />

      {/* Panel Uji Sambungan Tahap 0 (Opsional / Diagnostik) */}
      <div className="surface-panel p-5 sm:p-7 space-y-4">
        <button
          type="button"
          onClick={() => setShowStageZero((v) => !v)}
          className="w-full flex items-center justify-between gap-3 text-left cursor-pointer"
        >
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Akun Google, Drive &amp; Uji Sambungan (Tahap 0)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Akun aktif: {user.email} · Ketuk untuk mengganti akun Google /
              Drive atau menguji sambungan server.
            </p>
          </div>
          {showStageZero ? (
            <ChevronUp className="w-5 h-5 text-slate-500 shrink-0" />
          ) : (
            <ChevronDown className="w-5 h-5 text-slate-500 shrink-0" />
          )}
        </button>

        {showStageZero && (
          <div className="pt-4 border-t border-slate-100">
            <StageZeroConsole
              user={user}
              driveToken={driveToken}
              onSwitchAccount={onSwitchAccount}
              isSwitchingAccount={isSwitchingAccount}
            />
          </div>
        )}
      </div>
    </div>
  );
}
