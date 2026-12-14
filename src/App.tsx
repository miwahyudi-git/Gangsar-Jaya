import { useCallback, useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  AlertCircle,
  BarChart3,
  Building2,
  Loader2,
  LogOut,
  Package,
  Receipt,
  Settings,
} from 'lucide-react';
import { ErrorBoundary } from './components/ErrorBoundary';
import { GoogleSignInButton } from './components/GoogleSignInButton';
import { LaporanView } from './components/LaporanView';
import { MasterBarangView } from './components/MasterBarangView';
import { MasterLembagaView } from './components/MasterLembagaView';
import { PengaturanView } from './components/PengaturanView';
import { TransaksiManualView } from './components/TransaksiManualView';
import { clearDriveFolderCache, hydrateDriveFolderCache } from './lib/drive';
import { getDriveFolderConfig } from './lib/driveConfig';
import { formatReadableError } from './lib/format';
import {
  getDriveAccessToken,
  logoutGoogle,
  signInWithGoogleDrive,
  subscribeAuthState,
} from './lib/firebase';
import {
  getProfilUsaha,
  listAllBarang,
  listAllLembaga,
} from './lib/masterData';
import type {
  Barang,
  DriveFolderConfig,
  Lembaga,
  ProfilUsaha,
} from './types/gangsar';

type NavTab = 'transaksi' | 'laporan' | 'lembaga' | 'barang' | 'pengaturan';

function formatAuthError(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  if (msg.includes('popup-closed-by-user')) {
    return 'Jendela pemilihan akun Google ditutup sebelum selesai.';
  }
  if (msg.includes('popup-blocked')) {
    return 'Popup login diblokir oleh browser. Mohon izinkan popup lalu coba lagi.';
  }
  if (msg.includes('cancelled-popup-request')) {
    return 'Permintaan login sebelumnya dibatalkan. Silakan coba kembali.';
  }
  if (msg.includes('access_denied') || msg.includes('403')) {
    return 'Akun Gmail ini belum diizinkan pada mode pengujian Google. Tambahkan email tersebut ke daftar Test Users di Google Cloud Console proyek avian-cedar-pbcxw atau ubah status OAuth ke In Production.';
  }
  return msg;
}

const NAV_ITEMS: Array<{
  id: NavTab;
  label: string;
  icon: typeof Receipt;
}> = [
  { id: 'transaksi', label: 'Transaksi', icon: Receipt },
  { id: 'laporan', label: 'Laporan', icon: BarChart3 },
  { id: 'lembaga', label: 'Lembaga', icon: Building2 },
  { id: 'barang', label: 'Barang', icon: Package },
  { id: 'pengaturan', label: 'Pengaturan', icon: Settings },
];

function AppContent() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [driveToken, setDriveToken] = useState<string | null>(null);
  const [isAuthenticating, setIsAuthenticating] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<NavTab>('transaksi');
  const [lembagaList, setLembagaList] = useState<Lembaga[]>([]);
  const [barangList, setBarangList] = useState<Barang[]>([]);
  const [profilUsaha, setProfilUsaha] = useState<ProfilUsaha | null>(null);
  const [driveConfig, setDriveConfig] = useState<DriveFolderConfig | null>(null);
  const [isLoadingMaster, setIsLoadingMaster] = useState(false);
  const [masterError, setMasterError] = useState<string | null>(null);

  useEffect(() => {
    const unsubscribe = subscribeAuthState((currentUser) => {
      setUser(currentUser);
      setDriveToken(getDriveAccessToken());
      setAuthReady(true);
    });
    return unsubscribe;
  }, []);

  const loadMasterData = useCallback(async (uid: string) => {
    setIsLoadingMaster(true);
    setMasterError(null);
    try {
      const [lembaga, barang, profil, driveCfg] = await Promise.all([
        listAllLembaga(uid),
        listAllBarang(uid),
        getProfilUsaha(uid),
        getDriveFolderConfig(uid),
      ]);
      setLembagaList(lembaga);
      setBarangList(barang);
      setProfilUsaha(profil);
      setDriveConfig(driveCfg);
      hydrateDriveFolderCache(uid, driveCfg);
    } catch (err) {
      setMasterError(formatReadableError(err));
    } finally {
      setIsLoadingMaster(false);
    }
  }, []);

  useEffect(() => {
    if (authReady && user) {
      void loadMasterData(user.uid);
    } else if (authReady && !user) {
      setLembagaList([]);
      setBarangList([]);
      setProfilUsaha(null);
      setDriveConfig(null);
      clearDriveFolderCache();
    }
  }, [authReady, user, loadMasterData]);

  const handleSignInOrSwitch = async () => {
    setIsAuthenticating(true);
    setAuthError(null);
    try {
      const res = await signInWithGoogleDrive();
      setUser(res.user);
      setDriveToken(res.accessToken);
    } catch (err) {
      setAuthError(formatAuthError(err));
    } finally {
      setIsAuthenticating(false);
    }
  };

  const handleLogout = async () => {
    setAuthError(null);
    await logoutGoogle();
    clearDriveFolderCache();
    setUser(null);
    setDriveToken(null);
    setDriveConfig(null);
  };

  return (
    <div className="min-h-screen text-slate-900 flex flex-col">
      {/* Bilah Atas 3 Zona */}
      <header className="sticky top-0 z-30 bg-white/90 backdrop-blur-md border-b border-slate-200/85">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-15 flex items-center justify-between gap-4 sm:gap-8">
          <span className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
            Gangsar Jaya
          </span>

          {user ? (
            <nav
              aria-label="Navigasi utama"
              className="hidden md:flex items-center gap-7 text-sm font-medium"
            >
              {NAV_ITEMS.map((item) => {
                const isActive = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setActiveTab(item.id)}
                    className={`relative py-2 whitespace-nowrap shrink-0 cursor-pointer transition-colors duration-150 ${
                      isActive
                        ? 'text-teal-800 font-semibold'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <span>{item.label}</span>
                    {isActive && (
                      <span
                        aria-hidden="true"
                        className="absolute left-0 right-0 -bottom-[1px] h-0.5 rounded-full bg-teal-700"
                      />
                    )}
                  </button>
                );
              })}
            </nav>
          ) : (
            <span className="hidden sm:inline-block text-sm text-slate-500 whitespace-nowrap truncate">
              Administrasi Penjualan &amp; Arsip Dokumen
            </span>
          )}

          <div className="flex items-center shrink-0">
            {user ? (
              <button
                type="button"
                onClick={() => void handleLogout()}
                className="inline-flex items-center justify-center gap-2 min-h-[40px] px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-slate-700 text-sm font-medium hover:bg-slate-50 hover:border-slate-300 hover:text-slate-900 transition-all duration-150 cursor-pointer whitespace-nowrap shrink-0"
              >
                <LogOut className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Keluar</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void handleSignInOrSwitch()}
                disabled={!authReady || isAuthenticating}
                className="inline-flex items-center justify-center min-h-[40px] px-4 py-2 rounded-xl bg-teal-700 text-white text-sm font-semibold hover:bg-teal-800 transition-colors duration-150 cursor-pointer disabled:opacity-60 whitespace-nowrap shrink-0"
              >
                Masuk
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Konten Utama (padding bawah tambahan di HP untuk bottom bar) */}
      <main
        className={`flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 py-6 sm:py-9 ${
          user ? 'pb-24 md:pb-12' : 'flex items-center'
        }`}
      >
        {!authReady ? (
          <div className="w-full min-h-[50vh] flex flex-col items-center justify-center gap-3 text-slate-600">
            <Loader2
              className="w-6 h-6 animate-spin text-teal-700"
              aria-hidden="true"
            />
            <p className="text-sm">Memeriksa sesi akun Google...</p>
          </div>
        ) : !user ? (
          <div className="w-full grid grid-cols-1 lg:grid-cols-12 items-stretch gap-6 py-2">
            {/* Panel Editorial Kiri */}
            <section className="lg:col-span-7 hero-teal-band rounded-2xl overflow-hidden relative p-7 sm:p-10 flex flex-col justify-between gap-8">
              <div
                aria-hidden="true"
                className="absolute inset-0 bg-ledger-grid pointer-events-none"
              />
              <div className="relative space-y-4">
                <p className="text-xs font-medium tracking-wide text-teal-200">
                  Pembukuan · Dokumen Penjualan · Arsip Google Drive
                </p>
                <h1 className="text-2xl sm:text-4xl font-bold text-white leading-[1.16] text-balance">
                  Administrasi Penjualan dan Dokumen Terbit dalam Satu Alur Rapi
                </h1>
                <p className="text-sm sm:text-base text-teal-50/90 leading-relaxed max-w-xl">
                  Kelola pesanan SIPLah maupun transaksi langsung, sinkronkan
                  data lembaga dan barang, terbitkan BAST, Nota, serta Surat
                  Jalan siap cetak, dan simpan arsip langsung ke Google Drive
                  Anda.
                </p>
              </div>

              <div className="relative grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-4 pt-6 border-t border-white/15">
                <div className="space-y-1">
                  <p className="text-xs font-mono text-teal-200">01.</p>
                  <p className="text-sm font-semibold text-white">
                    Baca PDF PO &amp; BAST Otomatis
                  </p>
                  <p className="text-xs text-teal-100/80 leading-relaxed">
                    Validasi dokumen pasangan dan cegah pencatatan nomor PO
                    ganda.
                  </p>
                </div>
                <div className="space-y-1">
                  <p className="text-xs font-mono text-teal-200">02.</p>
                  <p className="text-sm font-semibold text-white">
                    Nomor Nota &amp; BAST Berurutan
                  </p>
                  <p className="text-xs text-teal-100/80 leading-relaxed">
                    Penomoran otomatis per periode dan tersusun ulang saat ada
                    koreksi.
                  </p>
                </div>
                <div className="space-y-1">
                  <p className="text-xs font-mono text-teal-200">03.</p>
                  <p className="text-sm font-semibold text-white">
                    Cetak Nota, Surat Jalan &amp; BAST
                  </p>
                  <p className="text-xs text-teal-100/80 leading-relaxed">
                    Format A4 siap kirim lengkap dengan kop logo dan tanda
                    tangan usaha.
                  </p>
                </div>
                <div className="space-y-1">
                  <p className="text-xs font-mono text-teal-200">04.</p>
                  <p className="text-sm font-semibold text-white">
                    Laporan Penjualan Bersih Pajak
                  </p>
                  <p className="text-xs text-teal-100/80 leading-relaxed">
                    Rekap per periode dan lembaga setelah potongan PPN serta PPh
                    22.
                  </p>
                </div>
              </div>
            </section>

            {/* Panel Masuk Kanan */}
            <section className="lg:col-span-5 surface-panel p-7 sm:p-9 flex flex-col justify-between gap-6">
              <div className="space-y-5">
                <div className="w-12 h-12 rounded-xl bg-teal-900 text-white flex items-center justify-center font-bold text-base tracking-tight shadow-xs">
                  GJ
                </div>
                <div className="space-y-2">
                  <h2 className="text-xl sm:text-2xl font-bold text-slate-900">
                    Masuk ke Ruang Kerja
                  </h2>
                  <p className="text-sm text-slate-600 leading-relaxed">
                    Pilih akun Google yang digunakan untuk mengelola pembukuan
                    Gangsar Jaya dan folder arsip Google Drive.
                  </p>
                </div>

                {authError && (
                  <div
                    role="alert"
                    className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800 flex items-start gap-2.5"
                  >
                    <AlertCircle
                      className="w-4 h-4 text-red-700 shrink-0 mt-0.5"
                      aria-hidden="true"
                    />
                    <span>{authError}</span>
                  </div>
                )}

                <GoogleSignInButton
                  onClick={() => void handleSignInOrSwitch()}
                  loading={isAuthenticating}
                  label="Masuk & Pilih Akun Google"
                  className="w-full"
                />
              </div>

              <div className="pt-5 border-t border-slate-100 space-y-1.5 text-xs text-slate-500 leading-relaxed">
                <p className="font-medium text-slate-700">
                  Privasi &amp; Isolasi Penyimpanan
                </p>
                <p>
                  Seluruh data tersimpan terpisah per akun Google terverifikasi,
                  dengan akses penyimpanan ke folder Google Drive yang Anda
                  sinkronkan.
                </p>
              </div>
            </section>
          </div>
        ) : (
          <div className="space-y-6">
            {authError && (
              <div
                role="alert"
                className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800 flex items-start gap-2.5"
              >
                <AlertCircle
                  className="w-4 h-4 text-red-700 shrink-0 mt-0.5"
                  aria-hidden="true"
                />
                <span>{authError}</span>
              </div>
            )}

            {masterError && (
              <div
                role="alert"
                className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800 flex items-start gap-2.5"
              >
                <AlertCircle
                  className="w-4 h-4 text-red-700 shrink-0 mt-0.5"
                  aria-hidden="true"
                />
                <span>{masterError}</span>
              </div>
            )}

            {activeTab === 'transaksi' && (
              <TransaksiManualView
                ownerId={user.uid}
                driveToken={driveToken}
                driveConfig={driveConfig}
                profilUsaha={
                  profilUsaha ?? {
                    id: `profil_${user.uid}`,
                    ownerId: user.uid,
                    namaUsaha: 'Gangsar Jaya',
                    alamat: '',
                    noHp: '',
                    namaPenandatangan: '',
                    jabatanPenandatangan: 'Pemilik',
                    logoDataUrl: '',
                  }
                }
                lembagaList={lembagaList}
                barangList={barangList}
                onMasterChanged={() => loadMasterData(user.uid)}
                onSwitchAccount={handleSignInOrSwitch}
                isSwitchingAccount={isAuthenticating}
              />
            )}

            {activeTab === 'laporan' && (
              <LaporanView
                ownerId={user.uid}
                driveToken={driveToken}
                profilUsaha={
                  profilUsaha ?? {
                    id: `profil_${user.uid}`,
                    ownerId: user.uid,
                    namaUsaha: 'Gangsar Jaya',
                    alamat: '',
                    noHp: '',
                    namaPenandatangan: '',
                    jabatanPenandatangan: 'Pemilik',
                    logoDataUrl: '',
                  }
                }
                lembagaList={lembagaList}
                onSwitchAccount={handleSignInOrSwitch}
                isSwitchingAccount={isAuthenticating}
              />
            )}

            {activeTab === 'lembaga' && (
              <MasterLembagaView
                ownerId={user.uid}
                lembagaList={lembagaList}
                isLoading={isLoadingMaster}
                onRefresh={() => loadMasterData(user.uid)}
              />
            )}

            {activeTab === 'barang' && (
              <MasterBarangView
                ownerId={user.uid}
                barangList={barangList}
                isLoading={isLoadingMaster}
                onRefresh={() => loadMasterData(user.uid)}
              />
            )}

            {activeTab === 'pengaturan' && (
              <PengaturanView
                user={user}
                driveToken={driveToken}
                driveConfig={driveConfig}
                onDriveConfigUpdated={(updated) => setDriveConfig(updated)}
                profilUsaha={
                  profilUsaha ?? {
                    id: `profil_${user.uid}`,
                    ownerId: user.uid,
                    namaUsaha: 'Gangsar Jaya',
                    alamat: '',
                    noHp: '',
                    namaPenandatangan: '',
                    jabatanPenandatangan: 'Pemilik',
                    logoDataUrl: '',
                  }
                }
                onProfilUpdated={(updated) => setProfilUsaha(updated)}
                onSwitchAccount={handleSignInOrSwitch}
                isSwitchingAccount={isAuthenticating}
              />
            )}
          </div>
        )}
      </main>

      {/* Navigasi Bawah Khusus HP */}
      {user && (
        <nav
          aria-label="Navigasi bawah ponsel"
          className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-slate-200/90"
        >
          <div className="grid grid-cols-5 h-16">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`relative flex flex-col items-center justify-center gap-1 min-h-[44px] cursor-pointer transition-colors ${
                    isActive
                      ? 'text-teal-800 font-semibold'
                      : 'text-slate-500 hover:text-slate-900'
                  }`}
                >
                  {isActive && (
                    <span
                      aria-hidden="true"
                      className="absolute top-0 w-7 h-0.5 rounded-full bg-teal-700"
                    />
                  )}
                  <Icon className="w-5 h-5 shrink-0" aria-hidden="true" />
                  <span className="text-[11px] leading-none whitespace-nowrap">
                    {item.label}
                  </span>
                </button>
              );
            })}
          </div>
        </nav>
      )}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AppContent />
    </ErrorBoundary>
  );
}
