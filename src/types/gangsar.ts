export interface ProfilUsaha {
  id: string;
  ownerId: string;
  namaUsaha: string;
  alamat: string;
  noHp: string;
  namaPenandatangan: string;
  jabatanPenandatangan: string;
  logoDataUrl: string;
}

export interface Lembaga {
  id: string;
  ownerId: string;
  nama: string;
  penanggungJawab: string;
  alamat: string;
  noHp: string;
  npsn: string;
  npwp: string;
  aktif: boolean;
}

export interface Barang {
  id: string;
  ownerId: string;
  nama: string;
  satuan: string;
  kategori: string;
  hargaDefault: number;
  aktif: boolean;
}

export interface SnapshotLembaga {
  nama: string;
  penanggungJawab: string;
  alamat: string;
  noHp: string;
  npsn: string;
  npwp: string;
}

export interface TransaksiItem {
  barangId: string;
  namaBarang: string;
  satuan: string;
  kategori: string;
  qtyPo: number;
  qtyDiterima: number;
  qtyDitagih: number;
  hargaSatuan: number;
  subtotalBast: number;
  subtotalTagih: number;
}

export interface FileIdsMap {
  po: string;
  bast: string;
  nota: string;
  suratJalan: string;
}

export interface Transaksi {
  id: string;
  ownerId: string;
  requestId: string;
  sumber: 'MANUAL' | 'PO';
  lembagaId: string;
  snapshotLembaga: SnapshotLembaga;
  items: TransaksiItem[];
  itemCount: number;
  tanggalBast: string;
  tanggalPosting: string;
  tanggalPO: string;
  sumberDana: string;
  status: 'POSTED' | 'BATAL';
  bruto: number;
  ppn: number;
  pph22: number;
  dppNilaiLain: number;
  dppPph: number;
  biayaPengiriman: number;
  nilaiBersih: number;
  nomorPO: string;
  nomorBastAsli: string;
  nomorBAST: string;
  nomorNota: string;
  fileIds: FileIdsMap;
}

export interface DokumenRecord {
  id: string;
  ownerId: string;
  transaksiId: string;
  jenis: 'BAST' | 'INV' | 'SJ';
  nomor: string;
  tanggal: string;
  fileId: string;
  status: 'TERBIT' | 'BATAL';
}

export interface DriveFolderConfig {
  id: string;
  ownerId: string;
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
  lastSyncedAt: string;
}
