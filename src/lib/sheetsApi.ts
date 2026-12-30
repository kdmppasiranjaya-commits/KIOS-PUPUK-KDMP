import {
  AppDataState,
  FarmerQuota,
  FERTILIZER_LABELS,
  FERTILIZER_UNITS_KG_PER_ZAK,
  FertilizerType,
} from '../types/fertilizer';
import { getEffectivePriceBreakdown, getFarmerTotalQuota } from '../utils/format';

export class SheetsApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'SheetsApiError';
    this.status = status;
  }
}

export interface SpreadsheetMeta {
  spreadsheetId: string;
  title: string;
  url: string;
  sheets: Array<{ sheetId: number; title: string }>;
}

const SHEETS_BASE = 'https://sheets.googleapis.com/v4/spreadsheets';

export function parseSpreadsheetId(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;
  const urlMatch = trimmed.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  if (urlMatch?.[1]) return urlMatch[1];
  if (/^[a-zA-Z0-9-_]{20,}$/.test(trimmed)) return trimmed;
  return null;
}

async function sheetsFetch<T>(
  url: string,
  token: string,
  options: RequestInit = {}
): Promise<T> {
  const res = await fetch(url, {
    ...options,
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
  });

  if (!res.ok) {
    let errMsg = `Permintaan Google Sheets gagal (${res.status})`;
    try {
      const body = await res.json();
      if (body?.error?.message) {
        errMsg = body.error.message;
      }
    } catch {
      // ignore json parse error
    }
    throw new SheetsApiError(errMsg, res.status);
  }

  return res.json() as Promise<T>;
}

export async function getSpreadsheetMeta(
  token: string,
  spreadsheetId: string
): Promise<SpreadsheetMeta> {
  const data = await sheetsFetch<{
    spreadsheetId: string;
    properties?: { title?: string };
    spreadsheetUrl?: string;
    sheets?: Array<{ properties?: { sheetId?: number; title?: string } }>;
  }>(
    `${SHEETS_BASE}/${encodeURIComponent(spreadsheetId)}?fields=spreadsheetId,spreadsheetUrl,properties.title,sheets.properties(sheetId,title)`,
    token
  );

  return {
    spreadsheetId: data.spreadsheetId,
    title: data.properties?.title || 'Spreadsheet Tanpa Judul',
    url:
      data.spreadsheetUrl ||
      `https://docs.google.com/spreadsheets/d/${data.spreadsheetId}/edit`,
    sheets: (data.sheets || []).map((s) => ({
      sheetId: s.properties?.sheetId ?? 0,
      title: s.properties?.title || 'Sheet1',
    })),
  };
}

export const SYNC_TABS = [
  'Data e-RDKK',
  'Barang Masuk',
  'Penyaluran',
  'Harga & Transportasi',
  'Rekap Bulanan',
] as const;

export async function createTransparencySpreadsheet(
  token: string,
  title: string
): Promise<SpreadsheetMeta> {
  const created = await sheetsFetch<{
    spreadsheetId: string;
    spreadsheetUrl?: string;
    properties?: { title?: string };
    sheets?: Array<{ properties?: { sheetId?: number; title?: string } }>;
  }>(SHEETS_BASE, token, {
    method: 'POST',
    body: JSON.stringify({
      properties: { title },
      sheets: SYNC_TABS.map((tabName) => ({
        properties: {
          title: tabName,
          gridProperties: { frozenRowCount: 1 },
        },
      })),
    }),
  });

  return {
    spreadsheetId: created.spreadsheetId,
    title: created.properties?.title || title,
    url:
      created.spreadsheetUrl ||
      `https://docs.google.com/spreadsheets/d/${created.spreadsheetId}/edit`,
    sheets: (created.sheets || []).map((s) => ({
      sheetId: s.properties?.sheetId ?? 0,
      title: s.properties?.title || '',
    })),
  };
}

async function ensureTabsExist(
  token: string,
  spreadsheetId: string,
  requiredTabs: readonly string[]
): Promise<SpreadsheetMeta> {
  const meta = await getSpreadsheetMeta(token, spreadsheetId);
  const existing = new Set(meta.sheets.map((s) => s.title));
  const missing = requiredTabs.filter((t) => !existing.has(t));

  if (missing.length === 0) return meta;

  await sheetsFetch(`${SHEETS_BASE}/${encodeURIComponent(spreadsheetId)}:batchUpdate`, token, {
    method: 'POST',
    body: JSON.stringify({
      requests: missing.map((title) => ({
        addSheet: {
          properties: {
            title,
            gridProperties: { frozenRowCount: 1 },
          },
        },
      })),
    }),
  });

  return getSpreadsheetMeta(token, spreadsheetId);
}

export interface SyncSummaryResult {
  meta: SpreadsheetMeta;
  farmerRows: number;
  stockInRows: number;
  distributionRows: number;
  monthlyRows: number;
}

export async function syncAllToSpreadsheet(
  token: string,
  spreadsheetId: string,
  state: AppDataState
): Promise<SyncSummaryResult> {
  const meta = await ensureTabsExist(token, spreadsheetId, SYNC_TABS);

  // Usage map for live remaining quota column
  const usedByFarmer: Record<string, Record<FertilizerType, number>> = {};
  for (const d of state.distributions) {
    if (!usedByFarmer[d.farmerId]) {
      usedByFarmer[d.farmerId] = { urea: 0, npk: 0, npk_formula: 0, organik: 0 };
    }
    usedByFarmer[d.farmerId][d.jenisPupuk] += d.jumlahKg;
  }

  // 1. Tab Data e-RDKK
  const erdkkValues: Array<Array<string | number>> = [
    [
      'NIK',
      'Nama Petani',
      'Kelompok Tani (Poktan)',
      'Gapoktan',
      'Wilayah / Dusun',
      'Komoditas',
      'Luas Lahan (Ha)',
      'Kuota Urea (kg)',
      'Realisasi Urea (kg)',
      'Sisa Urea (kg)',
      'Kuota NPK (kg)',
      'Realisasi NPK (kg)',
      'Sisa NPK (kg)',
      'Kuota NPK Formula (kg)',
      'Kuota Organik (kg)',
      'Total Kuota (kg)',
      'Periode Tanam',
      'Sumber Data',
    ],
    ...state.farmers.map((f) => {
      const u = usedByFarmer[f.id] || { urea: 0, npk: 0, npk_formula: 0, organik: 0 };
      return [
        `'${f.nik}`,
        f.nama,
        f.poktan,
        f.gapoktan,
        f.wilayah,
        f.komoditas,
        f.luasHa,
        f.kuotaUreaKg,
        u.urea,
        Math.max(0, f.kuotaUreaKg - u.urea),
        f.kuotaNpkKg,
        u.npk,
        Math.max(0, f.kuotaNpkKg - u.npk),
        f.kuotaNpkFormulaKg,
        f.kuotaOrganikKg,
        getFarmerTotalQuota(f),
        f.periodeTanam,
        f.sumber,
      ];
    }),
  ];

  // 2. Tab Barang Masuk (Surat Jalan Distributor)
  const stockInValues: Array<Array<string | number>> = [
    [
      'No. Surat Jalan',
      'Tanggal',
      'Bulan',
      'Distributor',
      'No. Polisi',
      'Nama Sopir',
      'Jenis Pupuk',
      'Jumlah (kg)',
      'Harga Beli / Zak 50kg (Rp)',
      'Harga Beli / kg (Rp)',
      'Subtotal Pembelian (Rp)',
      'Biaya Angkut / Bongkar SJ (Rp)',
      'Total Biaya Masuk SJ (Rp)',
      'Catatan',
    ],
    ...state.stockIns.flatMap((sj) =>
      sj.items.map((item, idx) => [
        sj.nomorSuratJalan,
        sj.tanggal,
        sj.bulan,
        sj.distributor,
        sj.nomorPolisi,
        sj.namaSopir,
        FERTILIZER_LABELS[item.jenisPupuk],
        item.jumlahKg,
        item.hargaBeliPerKg * 50,
        item.hargaBeliPerKg,
        item.subtotalBeli,
        idx === 0 ? sj.biayaAngkutBongkarMasuk : 0,
        idx === 0 ? sj.totalBiayaMasuk : '',
        idx === 0 ? sj.catatan : '',
      ])
    ),
  ];

  // 3. Tab Penyaluran
  const distValues: Array<Array<string | number>> = [
    [
      'No. Nota',
      'Tanggal',
      'Bulan',
      'Nama Petani',
      'NIK',
      'Poktan',
      'Wilayah',
      'Jenis Pupuk',
      'Jumlah (kg)',
      'HET / kg (Rp)',
      'Harga Jual Dasar / kg (Rp)',
      'Biaya Operasional / kg (Rp)',
      'Harga Bayar / kg (Rp)',
      'Total HET (Rp)',
      'Total Operasional (Rp)',
      'Total Bayar (Rp)',
      'Selisih vs HET (Rp)',
      'Estimasi Hemat vs Non-Subsidi (Rp)',
      'Metode Bayar',
      'Catatan',
    ],
    ...state.distributions.map((d) => [
      d.nomorNota,
      d.tanggal,
      d.bulan,
      d.farmerNama,
      `'${d.farmerNik}`,
      d.poktan,
      d.wilayah,
      FERTILIZER_LABELS[d.jenisPupuk],
      d.jumlahKg,
      d.hetPerKg,
      d.hargaJualDasarPerKg,
      d.biayaOperasionalPerKg,
      d.hargaBayarPerKg,
      d.totalHet,
      d.totalOperasional,
      d.totalBayar,
      d.selisihVsHet,
      d.selisihVsNonSubsidi,
      d.metodeBayar,
      d.catatan,
    ]),
  ];

  // 3. Tab Harga & Transportasi (Transparansi)
  const priceTypes: FertilizerType[] = ['urea', 'npk', 'npk_formula', 'organik'];
  const priceValues: Array<Array<string | number>> = [
    [
      'Jenis Pupuk',
      'Berat / Zak (kg)',
      'HET Pemerintah / kg (Rp)',
      'Harga Jual Dasar Kios / kg (Rp)',
      'Biaya Operasional Aktif / kg (Rp)',
      'Harga Bayar Akhir / kg (Rp)',
      'Selisih vs HET / kg (Rp)',
      'Harga Pasar Non-Subsidi / kg (Rp)',
      'Selisih Hemat vs Non-Subsidi / kg (Rp)',
      'Terapkan Biaya Ops. Otomatis',
      'Dasar Hukum / Keterangan',
    ],
    ...priceTypes.map((jenis) => {
      const bp = getEffectivePriceBreakdown(jenis, state.prices, state.operationalCosts);
      const cfg = state.prices[jenis];
      return [
        FERTILIZER_LABELS[jenis],
        FERTILIZER_UNITS_KG_PER_ZAK[jenis],
        bp.hetPerKg,
        bp.hargaJualDasarPerKg,
        bp.biayaOperasionalPerKg,
        bp.hargaBayarPerKg,
        bp.selisihVsHetPerKg,
        bp.hargaNonSubsidiPerKg,
        bp.selisihVsNonSubsidiPerKg,
        cfg.terapkanBiayaOperasional ? 'Ya' : 'Tidak (Hanya bila disepakati pengiriman)',
        cfg.dasarHukum,
      ];
    }),
    [],
    ['RINCIAN KOMPONEN BIAYA OPERASIONAL & TRANSPORTASI TRANSPARAN'],
    ['Komponen Biaya', 'Kategori', 'Biaya / Zak (Rp)', 'Status', 'Keterangan'],
    ...state.operationalCosts.map((item) => [
      item.nama,
      item.kategori,
      item.biayaPerZak,
      item.aktif ? 'Aktif' : 'Nonaktif',
      item.keterangan,
    ]),
  ];

  // 4. Tab Rekap Bulanan
  const monthlyMap = new Map<
    string,
    {
      bulan: string;
      wilayah: string;
      transaksi: number;
      ureaKg: number;
      npkKg: number;
      npkFormulaKg: number;
      organikKg: number;
      totalKg: number;
      totalHet: number;
      totalOps: number;
      totalBayar: number;
      selisihVsHet: number;
    }
  >();

  for (const d of state.distributions) {
    const key = `${d.bulan}__${d.wilayah}`;
    const curr = monthlyMap.get(key) || {
      bulan: d.bulan,
      wilayah: d.wilayah,
      transaksi: 0,
      ureaKg: 0,
      npkKg: 0,
      npkFormulaKg: 0,
      organikKg: 0,
      totalKg: 0,
      totalHet: 0,
      totalOps: 0,
      totalBayar: 0,
      selisihVsHet: 0,
    };
    curr.transaksi += 1;
    if (d.jenisPupuk === 'urea') curr.ureaKg += d.jumlahKg;
    if (d.jenisPupuk === 'npk') curr.npkKg += d.jumlahKg;
    if (d.jenisPupuk === 'npk_formula') curr.npkFormulaKg += d.jumlahKg;
    if (d.jenisPupuk === 'organik') curr.organikKg += d.jumlahKg;
    curr.totalKg += d.jumlahKg;
    curr.totalHet += d.totalHet;
    curr.totalOps += d.totalOperasional;
    curr.totalBayar += d.totalBayar;
    curr.selisihVsHet += d.selisihVsHet;
    monthlyMap.set(key, curr);
  }

  const sortedMonthly = Array.from(monthlyMap.values()).sort((a, b) =>
    a.bulan === b.bulan ? a.wilayah.localeCompare(b.wilayah) : a.bulan.localeCompare(b.bulan)
  );

  // Weighted-average HPP helper for monthly Profit & Loss summary
  const allTimeHppTotals: Record<FertilizerType, { qty: number; cost: number }> = {
    urea: { qty: 0, cost: 0 },
    npk: { qty: 0, cost: 0 },
    npk_formula: { qty: 0, cost: 0 },
    organik: { qty: 0, cost: 0 },
  };
  const monthlyHppTotals = new Map<
    string,
    {
      byType: Record<FertilizerType, { qty: number; cost: number }>;
      biayaAngkutMasuk: number;
    }
  >();

  for (const sj of state.stockIns) {
    const entry = monthlyHppTotals.get(sj.bulan) || {
      byType: {
        urea: { qty: 0, cost: 0 },
        npk: { qty: 0, cost: 0 },
        npk_formula: { qty: 0, cost: 0 },
        organik: { qty: 0, cost: 0 },
      },
      biayaAngkutMasuk: 0,
    };
    entry.biayaAngkutMasuk += sj.biayaAngkutBongkarMasuk;
    for (const item of sj.items) {
      allTimeHppTotals[item.jenisPupuk].qty += item.jumlahKg;
      allTimeHppTotals[item.jenisPupuk].cost += item.subtotalBeli;
      entry.byType[item.jenisPupuk].qty += item.jumlahKg;
      entry.byType[item.jenisPupuk].cost += item.subtotalBeli;
    }
    monthlyHppTotals.set(sj.bulan, entry);
  }

  const pnlByMonth = new Map<
    string,
    {
      bulan: string;
      totalKg: number;
      omzetDasar: number;
      pendapatanOps: number;
      totalPendapatan: number;
      hppPupuk: number;
    }
  >();
  for (const d of state.distributions) {
    const curr = pnlByMonth.get(d.bulan) || {
      bulan: d.bulan,
      totalKg: 0,
      omzetDasar: 0,
      pendapatanOps: 0,
      totalPendapatan: 0,
      hppPupuk: 0,
    };
    const mHpp = monthlyHppTotals.get(d.bulan)?.byType[d.jenisPupuk];
    const allHpp = allTimeHppTotals[d.jenisPupuk];
    const avgCostPerKg =
      mHpp && mHpp.qty > 0
        ? mHpp.cost / mHpp.qty
        : allHpp.qty > 0
        ? allHpp.cost / allHpp.qty
        : 0;
    curr.totalKg += d.jumlahKg;
    curr.omzetDasar += Math.round(d.jumlahKg * d.hargaJualDasarPerKg);
    curr.pendapatanOps += d.totalOperasional;
    curr.totalPendapatan += d.totalBayar;
    curr.hppPupuk += Math.round(d.jumlahKg * avgCostPerKg);
    pnlByMonth.set(d.bulan, curr);
  }

  const pnlMonths = Array.from(
    new Set([...pnlByMonth.keys(), ...monthlyHppTotals.keys()])
  ).sort();

  const pnlSummaryRows: Array<Array<string | number>> =
    pnlMonths.length > 0
      ? [
          [],
          ['RINGKASAN LABA RUGI BULANAN (ACUAN HARGA BELI DISTRIBUTOR / HPP RATA-RATA)'],
          [
            'Bulan',
            'Total Penyaluran (kg)',
            'Omzet Penjualan Dasar (Rp)',
            'Biaya Ops & Transport Petani (Rp)',
            'Total Pendapatan Kios (Rp)',
            'HPP Pupuk Terjual (Rp)',
            'Biaya Angkut / Bongkar Masuk (Rp)',
            'Total Modal / HPP (Rp)',
            'Estimasi Laba / Rugi Bersih (Rp)',
          ],
          ...pnlMonths.map((bulan) => {
            const p = pnlByMonth.get(bulan) || {
              bulan,
              totalKg: 0,
              omzetDasar: 0,
              pendapatanOps: 0,
              totalPendapatan: 0,
              hppPupuk: 0,
            };
            const biayaMasuk = monthlyHppTotals.get(bulan)?.biayaAngkutMasuk || 0;
            const totalModal = p.hppPupuk + biayaMasuk;
            return [
              bulan,
              p.totalKg,
              p.omzetDasar,
              p.pendapatanOps,
              p.totalPendapatan,
              p.hppPupuk,
              biayaMasuk,
              totalModal,
              p.totalPendapatan - totalModal,
            ];
          }),
        ]
      : [];

  const monthlyValues: Array<Array<string | number>> = [
    [
      'Bulan',
      'Wilayah',
      'Jumlah Transaksi',
      'Urea (kg)',
      'NPK Phonska (kg)',
      'NPK Formula (kg)',
      'Organik (kg)',
      'Total Penyaluran (kg)',
      'Total Nilai HET (Rp)',
      'Total Biaya Ops & Transport (Rp)',
      'Total Bayar Petani (Rp)',
      'Selisih vs HET (Rp)',
    ],
    ...sortedMonthly.map((m) => [
      m.bulan,
      m.wilayah,
      m.transaksi,
      m.ureaKg,
      m.npkKg,
      m.npkFormulaKg,
      m.organikKg,
      m.totalKg,
      m.totalHet,
      m.totalOps,
      m.totalBayar,
      m.selisihVsHet,
    ]),
    ...pnlSummaryRows,
  ];

  // Clear existing ranges first so deleted rows don't linger
  await sheetsFetch(
    `${SHEETS_BASE}/${encodeURIComponent(spreadsheetId)}/values:batchClear`,
    token,
    {
      method: 'POST',
      body: JSON.stringify({
        ranges: SYNC_TABS.map((t) => `'${t}'!A1:Z5000`),
      }),
    }
  );

  await sheetsFetch(
    `${SHEETS_BASE}/${encodeURIComponent(spreadsheetId)}/values:batchUpdate`,
    token,
    {
      method: 'POST',
      body: JSON.stringify({
        valueInputOption: 'USER_ENTERED',
        data: [
          { range: `'Data e-RDKK'!A1`, values: erdkkValues },
          { range: `'Barang Masuk'!A1`, values: stockInValues },
          { range: `'Penyaluran'!A1`, values: distValues },
          { range: `'Harga & Transportasi'!A1`, values: priceValues },
          { range: `'Rekap Bulanan'!A1`, values: monthlyValues },
        ],
      }),
    }
  );

  return {
    meta,
    farmerRows: state.farmers.length,
    stockInRows: state.stockIns.length,
    distributionRows: state.distributions.length,
    monthlyRows: sortedMonthly.length,
  };
}

export async function readFarmersFromSheet(
  token: string,
  spreadsheetId: string,
  tabTitle: string
): Promise<FarmerQuota[]> {
  const safeRange = encodeURIComponent(`'${tabTitle}'!A1:R2000`);
  const res = await sheetsFetch<{ values?: string[][] }>(
    `${SHEETS_BASE}/${encodeURIComponent(spreadsheetId)}/values/${safeRange}`,
    token
  );
  const rows = res.values || [];
  if (rows.length < 2) return [];

  const header = rows[0].map((h) => String(h || '').toLowerCase().trim());
  const findCol = (keywords: string[], fallback = -1) => {
    const idx = header.findIndex((h) => keywords.some((k) => h.includes(k)));
    return idx >= 0 ? idx : fallback;
  };

  const cNik = findCol(['nik'], 0);
  const cNama = findCol(['nama'], 1);
  const cPoktan = findCol(['poktan', 'kelompok'], 2);
  const cGapoktan = findCol(['gapoktan'], -1);
  const cWilayah = findCol(['wilayah', 'dusun', 'desa'], 4);
  const cKomoditas = findCol(['komoditas'], 5);
  const cLuas = findCol(['luas'], 6);
  const cUrea = findCol(['kuota urea', 'urea'], 7);
  const cNpk = findCol(['kuota npk (', 'phonska', 'npk'], 10);
  const cFormula = findCol(['formula'], 13);
  const cOrganik = findCol(['organik'], 14);
  const cPeriode = findCol(['periode', 'musim'], -1);

  const parseNum = (v: unknown) => {
    const s = String(v ?? '').replace(/[^\d.,-]/g, '').replace(/\./g, '').replace(',', '.');
    const n = Number(s);
    return Number.isFinite(n) ? Math.max(0, n) : 0;
  };

  const now = new Date().toISOString();
  const parsed: FarmerQuota[] = [];

  for (let i = 1; i < rows.length; i++) {
    const row = rows[i];
    const nama = String(row[cNama] || '').trim();
    if (!nama) continue;
    const rawNik = String(row[cNik] || '').replace(/^'/, '').trim();
    parsed.push({
      id: `gs_${Date.now().toString(36)}_${i}`,
      nik: rawNik,
      nama,
      poktan: String(row[cPoktan] || '-').trim(),
      gapoktan: cGapoktan >= 0 ? String(row[cGapoktan] || '').trim() : '',
      wilayah: String(row[cWilayah] || 'Wilayah Umum').trim(),
      komoditas: String(row[cKomoditas] || 'Padi').trim(),
      luasHa: cLuas >= 0 ? parseNum(row[cLuas]) : 0,
      kuotaUreaKg: cUrea >= 0 ? Math.round(parseNum(row[cUrea])) : 0,
      kuotaNpkKg: cNpk >= 0 ? Math.round(parseNum(row[cNpk])) : 0,
      kuotaNpkFormulaKg: cFormula >= 0 ? Math.round(parseNum(row[cFormula])) : 0,
      kuotaOrganikKg: cOrganik >= 0 ? Math.round(parseNum(row[cOrganik])) : 0,
      periodeTanam: cPeriode >= 0 ? String(row[cPeriode] || 'Tahunan').trim() : 'Tahunan',
      sumber: 'google_sheets',
      updatedAt: now,
    });
  }

  return parsed;
}
