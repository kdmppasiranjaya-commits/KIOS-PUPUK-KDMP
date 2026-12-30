export type FertilizerType = 'urea' | 'npk' | 'npk_formula' | 'organik';

export const FERTILIZER_LABELS: Record<FertilizerType, string> = {
  urea: 'Urea',
  npk: 'NPK Phonska',
  npk_formula: 'NPK Formula',
  organik: 'Organik',
};

export const FERTILIZER_UNITS_KG_PER_ZAK: Record<FertilizerType, number> = {
  urea: 50,
  npk: 50,
  npk_formula: 50,
  organik: 40,
};

export const FERTILIZER_COLORS: Record<FertilizerType, string> = {
  urea: '#15803d',
  npk: '#0369a1',
  npk_formula: '#b45309',
  organik: '#475569',
};

export interface FarmerQuota {
  id: string;
  nik: string;
  nama: string;
  poktan: string;
  gapoktan: string;
  wilayah: string;
  komoditas: string;
  luasHa: number;
  kuotaUreaKg: number;
  kuotaNpkKg: number;
  kuotaNpkFormulaKg: number;
  kuotaOrganikKg: number;
  periodeTanam: string;
  sumber: 'manual' | 'pdf_erdkk' | 'google_sheets' | 'simulasi';
  updatedAt: string;
}

export interface OperationalCostItem {
  id: string;
  nama: string;
  kategori: 'transportasi' | 'bongkar_muat' | 'operasional' | 'kemasan';
  biayaPerZak: number;
  aktif: boolean;
  keterangan: string;
}

export interface PriceConfigItem {
  hetPerKg: number;
  hargaJualDasarPerKg: number; // Editable sesuai ketentuan berlaku
  hargaNonSubsidiPerKg: number; // Harga pasar pembanding untuk hitung selisih
  dasarHukum: string;
  terapkanBiayaOperasional: boolean;
}

export type PriceConfigMap = Record<FertilizerType, PriceConfigItem>;

export interface DistributionRecord {
  id: string;
  nomorNota: string;
  tanggal: string; // YYYY-MM-DD
  bulan: string; // YYYY-MM
  farmerId: string;
  farmerNama: string;
  farmerNik: string;
  poktan: string;
  wilayah: string;
  jenisPupuk: FertilizerType;
  jumlahKg: number;
  hetPerKg: number;
  hargaJualDasarPerKg: number;
  biayaOperasionalPerKg: number;
  hargaBayarPerKg: number;
  totalHet: number;
  totalOperasional: number;
  totalBayar: number;
  selisihVsHet: number; // totalBayar - totalHet
  selisihVsNonSubsidi: number; // totalNonSubsidi - totalBayar (penghematan petani)
  metodeBayar: 'Tunai' | 'Transfer' | 'Kolektif Poktan';
  catatan: string;
  createdAt: string;
}

export interface CommodityDosageNorm {
  id: string;
  komoditas: string;
  ureaKgPerHa: number;
  npkKgPerHa: number;
  npkFormulaKgPerHa: number;
  organikKgPerHa: number;
  sumber: string;
}

export interface SpreadsheetLink {
  spreadsheetId: string;
  title: string;
  url: string;
  lastSyncedAt: string | null;
}

export interface ErdkkMetadata {
  desa: string;
  kecamatan: string;
  kabupaten: string;
  tahun: number;
  sumberDokumen: string;
}

export interface ErdkkParseResult {
  metadata: ErdkkMetadata;
  farmers: Array<{
    sourceFile?: string;
    nik: string;
    nama: string;
    poktan: string;
    gapoktan: string;
    wilayah: string;
    komoditas: string;
    luasHa: number;
    kuotaUreaKg: number;
    kuotaNpkKg: number;
    kuotaNpkFormulaKg: number;
    kuotaOrganikKg: number;
    periodeTanam: string;
  }>;
  warnings: string[];
}

export interface AppSettings {
  namaKios: string;
  desa: string;
  kecamatan: string;
  kabupaten: string;
  tahunAlokasi: number;
  catatanTransparansi: string;
}

export interface StockInItem {
  id: string;
  jenisPupuk: FertilizerType;
  jumlahKg: number;
  hargaBeliPerKg: number; // Harga tebus/pembelian dari distributor per kg
  subtotalBeli: number; // jumlahKg * hargaBeliPerKg
}

export interface StockInRecord {
  id: string;
  nomorSuratJalan: string;
  tanggal: string; // YYYY-MM-DD
  bulan: string; // YYYY-MM
  distributor: string;
  nomorPolisi: string;
  namaSopir: string;
  items: StockInItem[];
  biayaAngkutBongkarMasuk: number; // Biaya tambahan di luar harga beli pupuk pada surat jalan
  totalKg: number;
  totalPembelian: number; // Jumlah subtotalBeli semua item
  totalBiayaMasuk: number; // totalPembelian + biayaAngkutBongkarMasuk
  catatan: string;
  createdAt: string;
}

export interface ProcessedErdkkFile {
  fileId: string;
  fileName: string;
  processedAt: string;
  farmerCount: number;
}

export interface AppDataState {
  settings: AppSettings;
  farmers: FarmerQuota[];
  distributions: DistributionRecord[];
  stockIns: StockInRecord[];
  processedErdkkFiles: ProcessedErdkkFile[];
  prices: PriceConfigMap;
  operationalCosts: OperationalCostItem[];
  dosageNorms: CommodityDosageNorm[];
  spreadsheetLink: SpreadsheetLink | null;
}

export type ActiveView =
  | 'overview'
  | 'erdkk'
  | 'stock_in'
  | 'distribution'
  | 'pricing'
  | 'reports'
  | 'sheets';
