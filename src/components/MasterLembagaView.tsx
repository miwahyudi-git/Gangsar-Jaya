import { useMemo, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  Building2,
  CheckCircle2,
  Loader2,
  Pencil,
  Plus,
  Power,
  Search,
  X,
} from 'lucide-react';
import { formatReadableError } from '../lib/format';
import {
  createLembaga,
  type LembagaInput,
  toggleLembagaAktif,
  updateLembaga,
} from '../lib/masterData';
import type { Lembaga } from '../types/gangsar';

interface MasterLembagaViewProps {
  ownerId: string;
  lembagaList: Lembaga[];
  isLoading: boolean;
  onRefresh: () => Promise<void>;
}

const EMPTY_FORM: LembagaInput = {
  nama: '',
  penanggungJawab: '',
  alamat: '',
  noHp: '',
  npsn: '',
  npwp: '',
};

export function MasterLembagaView({
  ownerId,
  lembagaList,
  isLoading,
  onRefresh,
}: MasterLembagaViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'aktif' | 'nonaktif' | 'semua'>(
    'aktif',
  );
  const [showForm, setShowForm] = useState(false);
  const [editingItem, setEditingItem] = useState<Lembaga | null>(null);
  const [form, setForm] = useState<LembagaInput>(EMPTY_FORM);
  const [isSaving, setIsSaving] = useState(false);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [confirmToggleId, setConfirmToggleId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return lembagaList.filter((item) => {
      if (statusFilter === 'aktif' && !item.aktif) return false;
      if (statusFilter === 'nonaktif' && item.aktif) return false;
      if (!q) return true;
      return (
        item.nama.toLowerCase().includes(q) ||
        item.penanggungJawab.toLowerCase().includes(q) ||
        item.alamat.toLowerCase().includes(q) ||
        item.noHp.toLowerCase().includes(q) ||
        item.npsn.toLowerCase().includes(q) ||
        item.npwp.toLowerCase().includes(q)
      );
    });
  }, [lembagaList, searchQuery, statusFilter]);

  const openCreateForm = () => {
    setEditingItem(null);
    setForm(EMPTY_FORM);
    setErrorMsg(null);
    setSuccessMsg(null);
    setShowForm(true);
  };

  const openEditForm = (item: Lembaga) => {
    setEditingItem(item);
    setForm({
      nama: item.nama,
      penanggungJawab: item.penanggungJawab,
      alamat: item.alamat,
      noHp: item.noHp,
      npsn: item.npsn,
      npwp: item.npwp,
    });
    setErrorMsg(null);
    setSuccessMsg(null);
    setShowForm(true);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setIsSaving(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      if (editingItem) {
        const updated = await updateLembaga(
          ownerId,
          editingItem.id,
          form,
          editingItem.aktif,
          lembagaList,
        );
        setSuccessMsg(`Data lembaga "${updated.nama}" berhasil diperbarui.`);
      } else {
        const created = await createLembaga(ownerId, form, lembagaList);
        setSuccessMsg(`Lembaga "${created.nama}" berhasil ditambahkan.`);
      }
      setShowForm(false);
      setEditingItem(null);
      setForm(EMPTY_FORM);
      await onRefresh();
    } catch (err) {
      setErrorMsg(formatReadableError(err));
    } finally {
      setIsSaving(false);
    }
  };

  const handleToggleAktif = async (item: Lembaga) => {
    setTogglingId(item.id);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const next = await toggleLembagaAktif(ownerId, item);
      setConfirmToggleId(null);
      setSuccessMsg(
        `Lembaga "${item.nama}" sekarang berstatus ${
          next ? 'Aktif' : 'Nonaktif'
        }.`,
      );
      await onRefresh();
    } catch (err) {
      setErrorMsg(formatReadableError(err));
    } finally {
      setTogglingId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header & Aksi Tambah */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900">
            Master Data Lembaga
          </h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Data tidak dihapus permanen; lembaga lama cukup dinonaktifkan agar
            riwayat transaksi tetap utuh.
          </p>
        </div>

        <button
          type="button"
          onClick={openCreateForm}
          className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2.5 rounded-xl bg-teal-700 text-white text-sm font-medium hover:bg-teal-800 transition-colors cursor-pointer whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>Tambah Lembaga</span>
        </button>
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

      {/* Form Tambah / Ubah Lembaga */}
      {showForm && (
        <section className="surface-panel p-5 sm:p-7 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-lg font-semibold text-slate-900">
              {editingItem ? 'Ubah Data Lembaga' : 'Tambah Lembaga Baru'}
            </h2>
            <button
              type="button"
              onClick={() => {
                setShowForm(false);
                setEditingItem(null);
              }}
              aria-label="Tutup formulir lembaga"
              className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 cursor-pointer"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label
                  htmlFor="lmb-nama"
                  className="block text-xs font-medium text-slate-700"
                >
                  Nama Lembaga *
                </label>
                <input
                  id="lmb-nama"
                  type="text"
                  required
                  maxLength={160}
                  value={form.nama}
                  onChange={(e) => setForm({ ...form, nama: e.target.value })}
                  placeholder="Contoh: SDN 01 Sukamaju"
                  className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-700"
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="lmb-pj"
                  className="block text-xs font-medium text-slate-700"
                >
                  Nama Penanggung Jawab / Customer *
                </label>
                <input
                  id="lmb-pj"
                  type="text"
                  required
                  maxLength={120}
                  value={form.penanggungJawab}
                  onChange={(e) =>
                    setForm({ ...form, penanggungJawab: e.target.value })
                  }
                  placeholder="Contoh: Budi Santoso"
                  className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-700"
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="lmb-hp"
                  className="block text-xs font-medium text-slate-700"
                >
                  Nomor HP *
                </label>
                <input
                  id="lmb-hp"
                  type="tel"
                  required
                  maxLength={40}
                  value={form.noHp}
                  onChange={(e) => setForm({ ...form, noHp: e.target.value })}
                  placeholder="Contoh: 081234567890"
                  className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-700"
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="lmb-npsn"
                  className="block text-xs font-medium text-slate-700"
                >
                  NPSN (Opsional, dicek anti-duplikat)
                </label>
                <input
                  id="lmb-npsn"
                  type="text"
                  maxLength={30}
                  value={form.npsn}
                  onChange={(e) => setForm({ ...form, npsn: e.target.value })}
                  placeholder="Contoh: 69813141"
                  className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 font-mono text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-700"
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="lmb-npwp"
                  className="block text-xs font-medium text-slate-700"
                >
                  NPWP Satdik / Lembaga (Opsional)
                </label>
                <input
                  id="lmb-npwp"
                  type="text"
                  maxLength={30}
                  value={form.npwp}
                  onChange={(e) => setForm({ ...form, npwp: e.target.value })}
                  placeholder="Contoh: 312993298543000"
                  className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 font-mono text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-700"
                />
              </div>

              <div className="space-y-1.5 sm:col-span-2">
                <label
                  htmlFor="lmb-alamat"
                  className="block text-xs font-medium text-slate-700"
                >
                  Alamat Lengkap *
                </label>
                <textarea
                  id="lmb-alamat"
                  required
                  rows={2}
                  maxLength={300}
                  value={form.alamat}
                  onChange={(e) => setForm({ ...form, alamat: e.target.value })}
                  placeholder="Jl. Merdeka No. 10, Kec. ..."
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-700"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setShowForm(false)}
                className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-300 text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={isSaving}
                className="inline-flex items-center justify-center gap-2 min-h-[44px] px-5 py-2.5 rounded-xl bg-teal-700 text-white text-sm font-medium hover:bg-teal-800 cursor-pointer disabled:opacity-60"
              >
                {isSaving && (
                  <Loader2
                    className="w-4 h-4 animate-spin"
                    aria-hidden="true"
                  />
                )}
                <span>{editingItem ? 'Simpan Perubahan' : 'Simpan Lembaga'}</span>
              </button>
            </div>
          </form>
        </section>
      )}

      {/* Filter & Pencarian */}
      <section className="surface-panel p-4 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center gap-3 justify-between">
          <div className="relative flex-1 max-w-md">
            <Search
              className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari nama lembaga, PJ, HP, NPSN, NPWP..."
              className="w-full min-h-[44px] pl-10 pr-3.5 py-2 rounded-xl border border-slate-300 bg-[#F7FAF9] text-sm text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-teal-700"
            />
          </div>

          <div className="flex items-center gap-1 p-1 bg-[#EEF3F2] rounded-xl self-start sm:self-auto">
            {(['aktif', 'nonaktif', 'semua'] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => setStatusFilter(mode)}
                className={`min-h-[36px] px-3 py-1.5 text-xs font-medium rounded-lg transition-all duration-150 cursor-pointer whitespace-nowrap ${
                  statusFilter === mode
                    ? 'bg-white text-slate-900 shadow-xs font-semibold'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {mode === 'aktif'
                  ? 'Aktif'
                  : mode === 'nonaktif'
                    ? 'Nonaktif'
                    : 'Semua'}
              </button>
            ))}
          </div>
        </div>

        {/* Daftar Lembaga */}
        {isLoading && lembagaList.length === 0 ? (
          <div className="py-10 flex items-center justify-center gap-2 text-sm text-slate-500">
            <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
            <span>Memuat data lembaga...</span>
          </div>
        ) : filtered.length === 0 ? (
          <div className="py-10 text-center space-y-2">
            <Building2
              className="w-8 h-8 text-slate-300 mx-auto"
              aria-hidden="true"
            />
            <p className="text-sm font-medium text-slate-700">
              {lembagaList.length === 0
                ? 'Belum ada data lembaga terdaftar'
                : 'Tidak ada lembaga yang cocok dengan filter'}
            </p>
            <p className="text-xs text-slate-500">
              Tambahkan lembaga baru di sini atau langsung saat membuat
              transaksi manual.
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-slate-100">
            {filtered.map((item) => (
              <li
                key={item.id}
                className="py-4 px-2.5 -mx-2.5 rounded-xl hover:bg-[#F7FAF9] transition-colors flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-base font-semibold text-slate-900">
                      {item.nama}
                    </h3>
                    <span
                      className={`text-xs font-medium ${
                        item.aktif ? 'text-emerald-700' : 'text-slate-500'
                      }`}
                    >
                      · {item.aktif ? 'Aktif' : 'Nonaktif'}
                    </span>
                  </div>
                  <p className="text-xs sm:text-sm text-slate-600">
                    PJ: <span className="text-slate-900">{item.penanggungJawab}</span>
                    <span aria-hidden="true"> · </span>
                    HP: <span className="font-mono">{item.noHp}</span>
                    {item.npsn && (
                      <>
                        <span aria-hidden="true"> · </span>
                        NPSN: <span className="font-mono">{item.npsn}</span>
                      </>
                    )}
                    {item.npwp && (
                      <>
                        <span aria-hidden="true"> · </span>
                        NPWP: <span className="font-mono">{item.npwp}</span>
                      </>
                    )}
                  </p>
                  <p className="text-xs text-slate-500">{item.alamat}</p>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => openEditForm(item)}
                    className="inline-flex items-center justify-center gap-1.5 min-h-[40px] px-3 py-2 rounded-xl border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer whitespace-nowrap"
                  >
                    <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Ubah</span>
                  </button>

                  {confirmToggleId === item.id ? (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => void handleToggleAktif(item)}
                        disabled={togglingId === item.id}
                        className="min-h-[40px] px-3 py-2 rounded-xl bg-amber-600 text-white text-xs font-medium hover:bg-amber-700 cursor-pointer whitespace-nowrap"
                      >
                        {togglingId === item.id
                          ? 'Memproses...'
                          : item.aktif
                            ? 'Ya, Nonaktifkan'
                            : 'Ya, Aktifkan'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmToggleId(null)}
                        className="min-h-[40px] px-2.5 py-2 rounded-xl border border-slate-200 text-xs text-slate-600 hover:bg-slate-50 cursor-pointer"
                      >
                        Batal
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmToggleId(item.id)}
                      className="inline-flex items-center justify-center gap-1.5 min-h-[40px] px-3 py-2 rounded-xl border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer whitespace-nowrap"
                    >
                      <Power className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>{item.aktif ? 'Nonaktifkan' : 'Aktifkan'}</span>
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
