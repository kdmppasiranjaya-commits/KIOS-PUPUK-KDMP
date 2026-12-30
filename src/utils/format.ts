import {
  DistributionRecord,
  FarmerQuota,
  FERTILIZER_UNITS_KG_PER_ZAK,
  FertilizerType,
  OperationalCostItem,
  PriceConfigMap,
} from '../types/fertilizer';

export const MONTH_NAMES_ID = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
];

export const MONTH_SHORT_ID = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'Mei',
  'Jun',
  'Jul',
  'Agu',
  'Sep',
  'Okt',
  'Nov',
  'Des',
];

export function formatRp(value: number): string {
  const safe = Number.isFinite(value) ? Math.round(value) : 0;
  const prefix = safe < 0 ? '-Rp ' : 'Rp ';
  return `${prefix}${Math.abs(safe).toLocaleString('id-ID')}`;
}

export function formatNumber(value: number, decimals = 0): string {
  const safe = Number.isFinite(value) ? value : 0;
  return safe.toLocaleString('id-ID', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

export function formatKg(value: number): string {
  return `${formatNumber(value, 0)} kg`;
}

export function formatTon(valueKg: number): string {
  return `${formatNumber(valueKg / 1000, 2)} ton`;
}

export function formatZak(valueKg: number, jenis: FertilizerType): string {
  const unit = FERTILIZER_UNITS_KG_PER_ZAK[jenis] || 50;
  return `${formatNumber(valueKg / unit, 1)} zak`;
}

export function formatPct(used: number, quota: number): string {
  if (!quota || quota <= 0) return '0%';
  return `${formatNumber(Math.min(999, (used / quota) * 100), 1)}%`;
}

export function formatMonthLabel(ym: string): string {
  if (!ym || !/^\d{4}-\d{2}$/.test(ym)) return ym;
  const [year, month] = ym.split('-');
  const idx = Number(month) - 1;
  return `${MONTH_NAMES_ID[idx] ?? month} ${year}`;
}

export function formatShortMonth(ym: string): string {
  if (!ym || !/^\d{4}-\d{2}$/.test(ym)) return ym;
  const [year, month] = ym.split('-');
  const idx = Number(month) - 1;
  return `${MONTH_SHORT_ID[idx] ?? month} ${year.slice(-2)}`;
}

export function formatDateId(isoDate: string): string {
  if (!isoDate) return '-';
  const parts = isoDate.slice(0, 10).split('-');
  if (parts.length !== 3) return isoDate;
  const [y, m, d] = parts;
  return `${Number(d)} ${MONTH_SHORT_ID[Number(m) - 1] ?? m} ${y}`;
}

export function generateId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export function generateReceiptNumber(existingCount: number, dateStr: string): string {
  const compact = dateStr.replace(/-/g, '').slice(0, 8) || '20260101';
  const seq = String(existingCount + 1).padStart(4, '0');
  return `KDMP/${compact}/${seq}`;
}

export function getActiveOperationalPerZak(items: OperationalCostItem[]): number {
  return items.reduce((sum, item) => sum + (item.aktif ? Math.max(0, Number(item.biayaPerZak) || 0) : 0), 0);
}

export function getOperationalPerKg(items: OperationalCostItem[], jenis: FertilizerType): number {
  const perZak = getActiveOperationalPerZak(items);
  const unitKg = FERTILIZER_UNITS_KG_PER_ZAK[jenis] || 50;
  return Math.round(perZak / unitKg);
}

export function getEffectivePriceBreakdown(
  jenis: FertilizerType,
  prices: PriceConfigMap,
  operationalCosts: OperationalCostItem[]
) {
  const cfg = prices[jenis];
  const hetPerKg = Math.max(0, Number(cfg.hetPerKg) || 0);
  const hargaJualDasarPerKg = Math.max(0, Number(cfg.hargaJualDasarPerKg) || 0);
  const hargaNonSubsidiPerKg = Math.max(0, Number(cfg.hargaNonSubsidiPerKg) || 0);
  const biayaOperasionalPerKg = cfg.terapkanBiayaOperasional
    ? getOperationalPerKg(operationalCosts, jenis)
    : 0;
  const hargaBayarPerKg = hargaJualDasarPerKg + biayaOperasionalPerKg;
  const selisihVsHetPerKg = hargaBayarPerKg - hetPerKg;
  const selisihVsNonSubsidiPerKg = hargaNonSubsidiPerKg - hargaBayarPerKg;
  const unitKg = FERTILIZER_UNITS_KG_PER_ZAK[jenis] || 50;

  return {
    unitKg,
    hetPerKg,
    hargaJualDasarPerKg,
    hargaNonSubsidiPerKg,
    biayaOperasionalPerKg,
    hargaBayarPerKg,
    selisihVsHetPerKg,
    selisihVsNonSubsidiPerKg,
    hetPerZak: hetPerKg * unitKg,
    biayaOperasionalPerZak: biayaOperasionalPerKg * unitKg,
    hargaBayarPerZak: hargaBayarPerKg * unitKg,
    selisihVsHetPerZak: selisihVsHetPerKg * unitKg,
  };
}

export function getFarmerQuotaByType(farmer: FarmerQuota, jenis: FertilizerType): number {
  switch (jenis) {
    case 'urea':
      return farmer.kuotaUreaKg;
    case 'npk':
      return farmer.kuotaNpkKg;
    case 'npk_formula':
      return farmer.kuotaNpkFormulaKg;
    case 'organik':
      return farmer.kuotaOrganikKg;
  }
}

export function getFarmerTotalQuota(farmer: FarmerQuota): number {
  return (
    farmer.kuotaUreaKg +
    farmer.kuotaNpkKg +
    farmer.kuotaNpkFormulaKg +
    farmer.kuotaOrganikKg
  );
}

export function calculateFarmerUsageMap(distributions: DistributionRecord[]) {
  const map: Record<string, Record<FertilizerType, number>> = {};
  for (const d of distributions) {
    if (!map[d.farmerId]) {
      map[d.farmerId] = { urea: 0, npk: 0, npk_formula: 0, organik: 0 };
    }
    map[d.farmerId][d.jenisPupuk] += d.jumlahKg;
  }
  return map;
}

function formatCsvCell(val: string | number | null | undefined): string {
  if (val === null || val === undefined) return '';
  if (typeof val === 'number') {
    if (!Number.isFinite(val)) return '';
    // Use comma decimal separator for Indonesian Excel compatibility
    return Number.isInteger(val) ? String(val) : String(val).replace('.', ',');
  }
  const str = String(val).trim();
  if (!str) return '';

  // Protect 12+ digit identifiers (e.g., 16-digit NIK) from Excel scientific notation
  if (/^\d{12,}$/.test(str)) {
    return `="${str}"`;
  }

  // Convert plain decimal numeric strings (e.g., "12.5") to Indonesian comma decimal
  if (/^-?\d+\.\d+$/.test(str)) {
    return str.replace('.', ',');
  }

  if (/[;"\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function downloadCsv(
  filename: string,
  headers: string[],
  rows: Array<Array<string | number | null | undefined>>
) {
  // Semicolon delimiter + UTF-8 BOM ensures Excel (ID/regional) splits cleanly into columns
  const csvContent =
    '\uFEFF' +
    [
      headers.map(formatCsvCell).join(';'),
      ...rows.map((r) => r.map(formatCsvCell).join(';')),
    ].join('\r\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
