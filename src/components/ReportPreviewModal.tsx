import { useEffect, useMemo, useState } from 'react';
import {
  X,
  Printer,
  FileSpreadsheet,
  RotateCcw,
  Check,
  AlertCircle,
} from 'lucide-react';
import {
  AppSettings,
  DistributionRecord,
  FERTILIZER_LABELS,
  FertilizerType,
} from '../types/fertilizer';
import {
  formatDateId,
  formatKg,
  formatMonthLabel,
  formatNumber,
  formatPct,
  formatRp,
} from '../utils/format';
import { NumericInput } from './NumericInput';

export type PaperPresetId = 'A4' | 'F4' | 'Letter' | 'Legal' | 'A5' | 'A3' | 'custom';

export interface PaperSettings {
  preset: PaperPresetId;
  widthMm: number;
  heightMm: number;
  orientation: 'portrait' | 'landscape';
  marginTopMm: number;
  marginRightMm: number;
  marginBottomMm: number;
  marginLeftMm: number;
}

const PAPER_STORAGE_KEY = 'kdmp_paper_settings_v1';

export const PAPER_PRESETS: Array<{
  id: Exclude<PaperPresetId, 'custom'>;
  label: string;
  widthMm: number;
  heightMm: number;
  note: string;
}> = [
  { id: 'A4', label: 'A4', widthMm: 210, heightMm: 297, note: 'Standar kantor' },
  { id: 'F4', label: 'F4 / Folio', widthMm: 215, heightMm: 330, note: 'Standar instansi ID' },
  { id: 'Letter', label: 'Letter', widthMm: 216, heightMm: 279, note: 'Kertas kuarto' },
  { id: 'Legal', label: 'Legal', widthMm: 216, heightMm: 356, note: 'Dokumen panjang' },
  { id: 'A5', label: 'A5', widthMm: 148, heightMm: 210, note: 'Setengah A4' },
  { id: 'A3', label: 'A3', widthMm: 297, heightMm: 420, note: 'Tabel besar' },
];

const DEFAULT_PAPER_SETTINGS: PaperSettings = {
  preset: 'A4',
  widthMm: 210,
  heightMm: 297,
  orientation: 'portrait',
  marginTopMm: 12,
  marginRightMm: 12,
  marginBottomMm: 12,
  marginLeftMm: 12,
};

function loadPaperSettings(): PaperSettings {
  try {
    const raw = localStorage.getItem(PAPER_STORAGE_KEY);
    if (!raw) return DEFAULT_PAPER_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<PaperSettings>;
    return {
      preset: parsed.preset || 'A4',
      widthMm: Math.max(80, Math.min(600, Number(parsed.widthMm) || 210)),
      heightMm: Math.max(80, Math.min(600, Number(parsed.heightMm) || 297)),
      orientation: parsed.orientation === 'landscape' ? 'landscape' : 'portrait',
      marginTopMm: Math.max(0, Math.min(50, Number(parsed.marginTopMm) ?? 12)),
      marginRightMm: Math.max(0, Math.min(50, Number(parsed.marginRightMm) ?? 12)),
      marginBottomMm: Math.max(0, Math.min(50, Number(parsed.marginBottomMm) ?? 12)),
      marginLeftMm: Math.max(0, Math.min(50, Number(parsed.marginLeftMm) ?? 12)),
    };
  } catch {
    return DEFAULT_PAPER_SETTINGS;
  }
}

export interface ProfitLossByTypeRow {
  jenis: FertilizerType;
  masukKg: number;
  nilaiBeliMasuk: number;
  terjualKg: number;
  avgBeliPerKg: number;
  pendapatanPupuk: number;
  pendapatanOps: number;
  hpp: number;
  hasHpp: boolean;
  labaKotorPupuk: number;
}

export interface ReportPreviewData {
  settings: AppSettings;
  selectedMonth: string;
  selectedWilayah: string;
  summary: {
    totalKuota: number;
    totalSalur: number;
    totalHet: number;
    totalOps: number;
    totalBayar: number;
    totalHemat: number;
  };
  profitLoss: {
    byType: ProfitLossByTypeRow[];
    totalPendapatanPupuk: number;
    totalPendapatanOps: number;
    totalPendapatan: number;
    totalHpp: number;
    totalBiayaAngkutMasuk: number;
    totalBelanjaStokMasuk: number;
    labaKotorPupuk: number;
    labaRugiBersih: number;
    hasAnyPurchaseData: boolean;
  };
  regionRows: Array<{
    wilayah: string;
    petani: number;
    kuotaKg: number;
    salurKg: number;
    totalHet: number;
    totalOps: number;
    totalBayar: number;
  }>;
  poktanRows: Array<{
    poktan: string;
    wilayah: string;
    petani: number;
    kuotaKg: number;
    salurKg: number;
    totalBayar: number;
    totalOps: number;
  }>;
  distributions: DistributionRecord[];
}

interface ReportPreviewModalProps {
  open: boolean;
  onClose: () => void;
  onExportExcel: () => void;
  data: ReportPreviewData;
}

function escapeHtml(raw: string | number): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function ReportPreviewModal({
  open,
  onClose,
  onExportExcel,
  data,
}: ReportPreviewModalProps) {
  const [paper, setPaper] = useState<PaperSettings>(() => loadPaperSettings());
  const [zoom, setZoom] = useState<'fit' | '75' | '100'>('fit');
  const [showLabaRugi, setShowLabaRugi] = useState(true);
  const [showWilayah, setShowWilayah] = useState(true);
  const [showPoktan, setShowPoktan] = useState(true);
  const [showDetailTx, setShowDetailTx] = useState(false);
  const [showSignature, setShowSignature] = useState(true);
  const [printFeedback, setPrintFeedback] = useState<string | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(PAPER_STORAGE_KEY, JSON.stringify(paper));
    } catch {
      // Ignore storage quota errors
    }
  }, [paper]);

  const effectiveSize = useMemo(() => {
    const shortSide = Math.min(paper.widthMm, paper.heightMm);
    const longSide = Math.max(paper.widthMm, paper.heightMm);
    const isManualCustom = paper.preset === 'custom';
    if (isManualCustom) {
      return {
        widthMm: paper.widthMm,
        heightMm: paper.heightMm,
      };
    }
    return paper.orientation === 'landscape'
      ? { widthMm: longSide, heightMm: shortSide }
      : { widthMm: shortSide, heightMm: longSide };
  }, [paper]);

  const activePresetLabel = useMemo(() => {
    if (paper.preset === 'custom') return 'Kustom';
    return PAPER_PRESETS.find((p) => p.id === paper.preset)?.label || paper.preset;
  }, [paper.preset]);

  const periodLabel =
    data.selectedMonth === 'all' ? 'Seluruh Periode' : formatMonthLabel(data.selectedMonth);
  const wilayahLabel =
    data.selectedWilayah === 'all' ? 'Seluruh Wilayah' : data.selectedWilayah;

  const totalsWilayah = useMemo(
    () =>
      data.regionRows.reduce(
        (acc, r) => ({
          petani: acc.petani + r.petani,
          kuotaKg: acc.kuotaKg + r.kuotaKg,
          salurKg: acc.salurKg + r.salurKg,
          totalHet: acc.totalHet + r.totalHet,
          totalOps: acc.totalOps + r.totalOps,
          totalBayar: acc.totalBayar + r.totalBayar,
        }),
        { petani: 0, kuotaKg: 0, salurKg: 0, totalHet: 0, totalOps: 0, totalBayar: 0 }
      ),
    [data.regionRows]
  );

  const totalsPoktan = useMemo(
    () =>
      data.poktanRows.reduce(
        (acc, p) => ({
          petani: acc.petani + p.petani,
          kuotaKg: acc.kuotaKg + p.kuotaKg,
          salurKg: acc.salurKg + p.salurKg,
          totalOps: acc.totalOps + p.totalOps,
          totalBayar: acc.totalBayar + p.totalBayar,
        }),
        { petani: 0, kuotaKg: 0, salurKg: 0, totalOps: 0, totalBayar: 0 }
      ),
    [data.poktanRows]
  );

  const handleSelectPreset = (id: PaperPresetId) => {
    if (id === 'custom') {
      setPaper((prev) => ({ ...prev, preset: 'custom' }));
      return;
    }
    const found = PAPER_PRESETS.find((p) => p.id === id);
    if (!found) return;
    setPaper((prev) => ({
      ...prev,
      preset: found.id,
      widthMm: prev.orientation === 'landscape' ? found.heightMm : found.widthMm,
      heightMm: prev.orientation === 'landscape' ? found.widthMm : found.heightMm,
    }));
  };

  const handleOrientationChange = (next: 'portrait' | 'landscape') => {
    setPaper((prev) => {
      if (prev.orientation === next) return prev;
      return {
        ...prev,
        orientation: next,
        widthMm: prev.heightMm,
        heightMm: prev.widthMm,
      };
    });
  };

  const handleManualSize = (field: 'widthMm' | 'heightMm', raw: string) => {
    const val = Number(raw);
    setPaper((prev) => ({
      ...prev,
      preset: 'custom',
      [field]: Number.isFinite(val) ? Math.min(600, Math.max(0, val)) : prev[field],
    }));
  };

  const handleMarginChange = (
    field: 'marginTopMm' | 'marginRightMm' | 'marginBottomMm' | 'marginLeftMm',
    raw: string
  ) => {
    const val = Number(raw);
    setPaper((prev) => ({
      ...prev,
      [field]: Number.isFinite(val) ? Math.min(50, Math.max(0, val)) : 0,
    }));
  };

  const handlePrint = () => {
    setPrintFeedback(null);
    const w = Math.max(80, effectiveSize.widthMm);
    const h = Math.max(80, effectiveSize.heightMm);
    const { marginTopMm, marginRightMm, marginBottomMm, marginLeftMm } = paper;

    const labaRugiHtml = showLabaRugi
      ? `
        <section class="block">
          <h2>I. Perhitungan Laba Rugi Kios</h2>
          ${
            !data.profitLoss.hasAnyPurchaseData
              ? `<p class="muted">Belum ada catatan Barang Masuk / Surat Jalan dari distributor.</p>`
              : `
                <table>
                  <thead>
                    <tr>
                      <th>Jenis Pupuk</th>
                      <th class="r">Masuk (kg)</th>
                      <th class="r">Terjual (kg)</th>
                      <th class="r">HPP / kg</th>
                      <th class="r">Total HPP</th>
                      <th class="r">Penjualan Pupuk</th>
                      <th class="r">Laba Kotor</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${data.profitLoss.byType
                      .map(
                        (r) => `
                          <tr>
                            <td>${escapeHtml(FERTILIZER_LABELS[r.jenis])}</td>
                            <td class="r num">${escapeHtml(formatNumber(r.masukKg))}</td>
                            <td class="r num">${escapeHtml(formatNumber(r.terjualKg))}</td>
                            <td class="r num">${r.hasHpp ? escapeHtml(formatRp(r.avgBeliPerKg)) : '—'}</td>
                            <td class="r num">${r.hasHpp ? escapeHtml(formatRp(r.hpp)) : '—'}</td>
                            <td class="r num">${escapeHtml(formatRp(r.pendapatanPupuk))}</td>
                            <td class="r num bold ${r.hasHpp && r.labaKotorPupuk < 0 ? 'neg' : ''}">${
                              r.hasHpp ? escapeHtml(formatRp(r.labaKotorPupuk)) : '—'
                            }</td>
                          </tr>
                        `
                      )
                      .join('')}
                  </tbody>
                  <tfoot>
                    <tr>
                      <td colspan="4">Total Penjualan + Biaya Ops.</td>
                      <td class="r num">${escapeHtml(formatRp(data.profitLoss.totalHpp))}</td>
                      <td class="r num">${escapeHtml(formatRp(data.profitLoss.totalPendapatanPupuk))}</td>
                      <td class="r num">${escapeHtml(formatRp(data.profitLoss.labaKotorPupuk))}</td>
                    </tr>
                  </tfoot>
                </table>
                <div class="pl-box">
                  <div><span>Pendapatan Penjualan Pupuk</span><span class="num">${escapeHtml(formatRp(data.profitLoss.totalPendapatanPupuk))}</span></div>
                  <div><span>Pendapatan Ops. &amp; Transport</span><span class="num">${escapeHtml(formatRp(data.profitLoss.totalPendapatanOps))}</span></div>
                  <div><span>(-) HPP Barang Terjual</span><span class="num">-${escapeHtml(formatRp(data.profitLoss.totalHpp))}</span></div>
                  <div><span>(-) Biaya Angkut / Bongkar Masuk</span><span class="num">-${escapeHtml(formatRp(data.profitLoss.totalBiayaAngkutMasuk))}</span></div>
                  <div class="pl-total"><span>Laba / (Rugi) Bersih</span><span class="num">${escapeHtml(formatRp(data.profitLoss.labaRugiBersih))}</span></div>
                </div>
              `
          }
        </section>
      `
      : '';

    const wilayahHtml = showWilayah
      ? `
        <section class="block">
          <h2>${showLabaRugi ? 'II' : 'I'}. Rekapitulasi per Wilayah / Dusun</h2>
          <table>
            <thead>
              <tr>
                <th>Wilayah / Dusun</th>
                <th class="r">Petani</th>
                <th class="r">Kuota (kg)</th>
                <th class="r">Tersalur (kg)</th>
                <th class="r">Sisa (kg)</th>
                <th class="r">%</th>
                <th class="r">Ops. Transport</th>
                <th class="r">Total Bayar</th>
              </tr>
            </thead>
            <tbody>
              ${
                data.regionRows.length === 0
                  ? `<tr><td colspan="8" class="c muted">Belum ada data wilayah.</td></tr>`
                  : data.regionRows
                      .map(
                        (r) => `
                          <tr>
                            <td>${escapeHtml(r.wilayah)}</td>
                            <td class="r num">${r.petani}</td>
                            <td class="r num">${escapeHtml(formatNumber(r.kuotaKg))}</td>
                            <td class="r num">${escapeHtml(formatNumber(r.salurKg))}</td>
                            <td class="r num">${escapeHtml(formatNumber(Math.max(0, r.kuotaKg - r.salurKg)))}</td>
                            <td class="r num">${escapeHtml(formatPct(r.salurKg, r.kuotaKg))}</td>
                            <td class="r num">${escapeHtml(formatRp(r.totalOps))}</td>
                            <td class="r num bold">${escapeHtml(formatRp(r.totalBayar))}</td>
                          </tr>
                        `
                      )
                      .join('')
              }
            </tbody>
            ${
              data.regionRows.length > 0
                ? `
                  <tfoot>
                    <tr>
                      <td>TOTAL</td>
                      <td class="r num">${totalsWilayah.petani}</td>
                      <td class="r num">${escapeHtml(formatNumber(totalsWilayah.kuotaKg))}</td>
                      <td class="r num">${escapeHtml(formatNumber(totalsWilayah.salurKg))}</td>
                      <td class="r num">${escapeHtml(formatNumber(Math.max(0, totalsWilayah.kuotaKg - totalsWilayah.salurKg)))}</td>
                      <td class="r num">${escapeHtml(formatPct(totalsWilayah.salurKg, totalsWilayah.kuotaKg))}</td>
                      <td class="r num">${escapeHtml(formatRp(totalsWilayah.totalOps))}</td>
                      <td class="r num">${escapeHtml(formatRp(totalsWilayah.totalBayar))}</td>
                    </tr>
                  </tfoot>
                `
                : ''
            }
          </table>
        </section>
      `
      : '';

    const poktanHtml = showPoktan
      ? `
        <section class="block">
          <h2>Rekapitulasi per Kelompok Tani (Poktan)</h2>
          <table>
            <thead>
              <tr>
                <th>Kelompok Tani</th>
                <th>Wilayah</th>
                <th class="r">Petani</th>
                <th class="r">Kuota (kg)</th>
                <th class="r">Tersalur (kg)</th>
                <th class="r">Ops. Transport</th>
                <th class="r">Total Bayar</th>
              </tr>
            </thead>
            <tbody>
              ${
                data.poktanRows.length === 0
                  ? `<tr><td colspan="7" class="c muted">Belum ada data poktan.</td></tr>`
                  : data.poktanRows
                      .map(
                        (p) => `
                          <tr>
                            <td>${escapeHtml(p.poktan)}</td>
                            <td>${escapeHtml(p.wilayah)}</td>
                            <td class="r num">${p.petani}</td>
                            <td class="r num">${escapeHtml(formatNumber(p.kuotaKg))}</td>
                            <td class="r num">${escapeHtml(formatNumber(p.salurKg))}</td>
                            <td class="r num">${escapeHtml(formatRp(p.totalOps))}</td>
                            <td class="r num bold">${escapeHtml(formatRp(p.totalBayar))}</td>
                          </tr>
                        `
                      )
                      .join('')
              }
            </tbody>
            ${
              data.poktanRows.length > 0
                ? `
                  <tfoot>
                    <tr>
                      <td colspan="2">TOTAL</td>
                      <td class="r num">${totalsPoktan.petani}</td>
                      <td class="r num">${escapeHtml(formatNumber(totalsPoktan.kuotaKg))}</td>
                      <td class="r num">${escapeHtml(formatNumber(totalsPoktan.salurKg))}</td>
                      <td class="r num">${escapeHtml(formatRp(totalsPoktan.totalOps))}</td>
                      <td class="r num">${escapeHtml(formatRp(totalsPoktan.totalBayar))}</td>
                    </tr>
                  </tfoot>
                `
                : ''
            }
          </table>
        </section>
      `
      : '';

    const detailHtml = showDetailTx
      ? `
        <section class="block">
          <h2>Rincian Transaksi Penyaluran (${data.distributions.length} baris)</h2>
          <table>
            <thead>
              <tr>
                <th>Tanggal</th>
                <th>No. Nota</th>
                <th>Petani / NIK</th>
                <th>Pupuk</th>
                <th class="r">Kg</th>
                <th class="r">Total Bayar</th>
              </tr>
            </thead>
            <tbody>
              ${
                data.distributions.length === 0
                  ? `<tr><td colspan="6" class="c muted">Belum ada transaksi penyaluran.</td></tr>`
                  : data.distributions
                      .slice()
                      .sort((a, b) => a.tanggal.localeCompare(b.tanggal))
                      .map(
                        (d) => `
                          <tr>
                            <td>${escapeHtml(formatDateId(d.tanggal))}</td>
                            <td class="num">${escapeHtml(d.nomorNota)}</td>
                            <td>${escapeHtml(d.farmerNama)}<div class="sub">${escapeHtml(d.farmerNik || '-')}</div></td>
                            <td>${escapeHtml(FERTILIZER_LABELS[d.jenisPupuk])}</td>
                            <td class="r num">${escapeHtml(formatNumber(d.jumlahKg))}</td>
                            <td class="r num bold">${escapeHtml(formatRp(d.totalBayar))}</td>
                          </tr>
                        `
                      )
                      .join('')
              }
            </tbody>
          </table>
        </section>
      `
      : '';

    const signHtml = showSignature
      ? `
        <section class="sig-row">
          <div class="sig-col">
            <p>Mengetahui,</p>
            <p>PPL / Ketua Gapoktan</p>
            <div class="sig-space"></div>
            <p class="sig-line">( ________________________ )</p>
          </div>
          <div class="sig-col">
            <p>${escapeHtml(data.settings.desa || '.............')}, ${escapeHtml(formatDateId(new Date().toISOString().slice(0, 10)))}</p>
            <p>Pengelola ${escapeHtml(data.settings.namaKios)}</p>
            <div class="sig-space"></div>
            <p class="sig-line">( ________________________ )</p>
          </div>
        </section>
      `
      : '';

    const html = `<!doctype html>
<html lang="id">
<head>
  <meta charset="utf-8" />
  <title>Laporan ${escapeHtml(data.settings.namaKios)} - ${escapeHtml(periodLabel)}</title>
  <style>
    @page {
      size: ${w}mm ${h}mm;
      margin: ${marginTopMm}mm ${marginRightMm}mm ${marginBottomMm}mm ${marginLeftMm}mm;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 0;
      font-family: "Segoe UI", Arial, sans-serif;
      color: #0f172a;
      font-size: 9.5pt;
      line-height: 1.35;
    }
    .kop {
      border-bottom: 2px solid #0f172a;
      padding-bottom: 8px;
      margin-bottom: 12px;
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 12px;
    }
    .kop h1 { margin: 0; font-size: 13pt; font-weight: 700; }
    .kop p { margin: 2px 0 0; font-size: 8.5pt; color: #475569; }
    .kop-meta { text-align: right; font-size: 8.2pt; color: #334155; }
    .kpi-grid {
      display: grid;
      grid-template-columns: repeat(4, 1fr);
      border: 1px solid #cbd5e1;
      border-radius: 4px;
      margin-bottom: 12px;
    }
    .kpi-cell { padding: 7px 9px; border-right: 1px solid #e2e8f0; }
    .kpi-cell:last-child { border-right: none; }
    .kpi-label { font-size: 7.5pt; color: #64748b; }
    .kpi-val { font-size: 10.5pt; font-weight: 700; margin-top: 2px; font-variant-numeric: tabular-nums; }
    .block { margin-bottom: 14px; break-inside: avoid; }
    h2 { font-size: 9.5pt; margin: 0 0 6px; padding-bottom: 3px; border-bottom: 1px solid #cbd5e1; color: #0f172a; }
    table { width: 100%; border-collapse: collapse; font-size: 8pt; }
    th, td { border: 1px solid #cbd5e1; padding: 4px 6px; text-align: left; vertical-align: top; }
    th { background: #f1f5f9; font-weight: 600; color: #334155; }
    tfoot td { background: #f8fafc; font-weight: 700; border-top: 1.5px solid #94a3b8; }
    .r { text-align: right; }
    .c { text-align: center; }
    .num { font-family: "Consolas", "Courier New", monospace; font-variant-numeric: tabular-nums; white-space: nowrap; }
    .bold { font-weight: 700; }
    .neg { color: #b91c1c; }
    .muted { color: #64748b; font-size: 8pt; }
    .sub { font-size: 7pt; color: #64748b; font-family: "Consolas", monospace; }
    .pl-box { margin-top: 6px; border: 1px solid #cbd5e1; background: #f8fafc; padding: 6px 8px; width: 60%; margin-left: auto; font-size: 8pt; }
    .pl-box > div { display: flex; justify-content: space-between; padding: 1.5px 0; }
    .pl-total { border-top: 1.5px solid #64748b; margin-top: 3px; padding-top: 3px; font-weight: 700; font-size: 8.8pt; }
    .sig-row { margin-top: 22px; display: flex; justify-content: space-between; gap: 24px; break-inside: avoid; font-size: 8.5pt; }
    .sig-col { width: 42%; text-align: center; }
    .sig-col p { margin: 2px 0; }
    .sig-space { height: 48px; }
    .sig-line { font-weight: 600; }
  </style>
</head>
<body>
  <div class="kop">
    <div>
      <h1>Laporan Penyaluran &amp; Laba Rugi</h1>
      <p><strong>${escapeHtml(data.settings.namaKios)}</strong> · Desa ${escapeHtml(data.settings.desa || '-')}${data.settings.kecamatan ? `, Kec. ${escapeHtml(data.settings.kecamatan)}` : ''}${data.settings.kabupaten ? `, ${escapeHtml(data.settings.kabupaten)}` : ''}</p>
    </div>
    <div class="kop-meta">
      <div>Periode: <strong>${escapeHtml(periodLabel)}</strong></div>
      <div>Wilayah: <strong>${escapeHtml(wilayahLabel)}</strong></div>
      <div>Kertas: ${escapeHtml(activePresetLabel)} (${w} × ${h} mm)</div>
    </div>
  </div>
  <div class="kpi-grid">
    <div class="kpi-cell"><div class="kpi-label">Volume Disalurkan</div><div class="kpi-val">${escapeHtml(formatKg(data.summary.totalSalur))}</div></div>
    <div class="kpi-cell"><div class="kpi-label">Total Pendapatan</div><div class="kpi-val">${escapeHtml(formatRp(data.profitLoss.totalPendapatan))}</div></div>
    <div class="kpi-cell"><div class="kpi-label">HPP Distributor</div><div class="kpi-val">${data.profitLoss.hasAnyPurchaseData ? escapeHtml(formatRp(data.profitLoss.totalHpp)) : '—'}</div></div>
    <div class="kpi-cell"><div class="kpi-label">Estimasi Laba / Rugi</div><div class="kpi-val">${data.profitLoss.hasAnyPurchaseData ? escapeHtml(formatRp(data.profitLoss.labaRugiBersih)) : '—'}</div></div>
  </div>
  ${labaRugiHtml}
  ${wilayahHtml}
  ${poktanHtml}
  ${detailHtml}
  ${signHtml}
</body>
</html>`;

    try {
      const existing = document.getElementById('kdmp-print-frame');
      if (existing) existing.remove();

      const iframe = document.createElement('iframe');
      iframe.id = 'kdmp-print-frame';
      iframe.style.position = 'fixed';
      iframe.style.right = '0';
      iframe.style.bottom = '0';
      iframe.style.width = '0';
      iframe.style.height = '0';
      iframe.style.border = '0';
      document.body.appendChild(iframe);

      const doc = iframe.contentWindow?.document;
      if (!doc || !iframe.contentWindow) {
        setPrintFeedback('Tidak dapat menyiapkan lembar cetak di browser ini.');
        return;
      }
      doc.open();
      doc.write(html);
      doc.close();

      setTimeout(() => {
        try {
          iframe.contentWindow?.focus();
          iframe.contentWindow?.print();
        } catch {
          setPrintFeedback(
            'Dialog cetak diblokir oleh jendela pratinjau. Anda tetap bisa mengunduh versi Excel (.xlsx) untuk dicetak langsung.'
          );
        }
      }, 200);
    } catch {
      setPrintFeedback(
        'Gagal membuka dialog cetak. Gunakan tombol Unduh Excel untuk mencetak langsung dari Microsoft Excel.'
      );
    }
  };

  if (!open) return null;

  const isPortrait = effectiveSize.heightMm >= effectiveSize.widthMm;
  const previewScalePxPerMm =
    zoom === '100' ? 3.2 : zoom === '75' ? 2.4 : effectiveSize.widthMm > 250 ? 2.35 : 2.85;
  const previewW = Math.round(effectiveSize.widthMm * previewScalePxPerMm);
  const previewH = Math.round(effectiveSize.heightMm * previewScalePxPerMm);

  // Mini paper shape diagram ratio for the control sidebar
  const miniMaxPx = 56;
  const ratio = effectiveSize.widthMm / Math.max(1, effectiveSize.heightMm);
  const miniW = ratio >= 1 ? miniMaxPx : Math.max(24, Math.round(miniMaxPx * ratio));
  const miniH = ratio >= 1 ? Math.max(24, Math.round(miniMaxPx / ratio)) : miniMaxPx;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-3 backdrop-blur-[1px] sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-label="Cek & Pratinjau Laporan"
    >
      <div className="flex max-h-[94vh] w-full max-w-6xl flex-col overflow-hidden rounded-lg border border-slate-200 bg-white shadow-2xl">
        {/* Top Modal Header */}
        <div className="flex shrink-0 items-center justify-between border-b border-slate-200 bg-slate-50 px-5 py-3">
          <div>
            <h2 className="font-display text-sm font-bold text-slate-900 sm:text-base">
              Cek &amp; Pratinjau Laporan Siap Cetak
            </h2>
            <p className="text-xs text-slate-500">
              Atur ukuran kertas manual, lihat contoh tata letak kertas, lalu cetak atau unduh Excel
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1.5 text-slate-500 hover:bg-slate-200/70 hover:text-slate-900"
            aria-label="Tutup pratinjau laporan"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Main Split Body */}
        <div className="grid min-h-0 flex-1 grid-cols-1 overflow-hidden lg:grid-cols-12">
          {/* Left Paper Controls */}
          <div className="overflow-y-auto border-b border-slate-200 bg-white p-4 space-y-4 lg:col-span-4 lg:border-r lg:border-b-0">
            {/* Visual Mini Example of Paper Size */}
            <div className="flex items-center gap-3 rounded-md border border-slate-200 bg-slate-50 p-3">
              <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded border border-dashed border-slate-300 bg-white/60">
                <div
                  className="flex flex-col items-center justify-center rounded-[2px] border border-slate-400 bg-white shadow-sm"
                  style={{ width: miniW, height: miniH }}
                >
                  <div className="h-[72%] w-[72%] border border-dashed border-emerald-400/80" />
                </div>
              </div>
              <div className="min-w-0 text-xs">
                <p className="font-semibold text-slate-900">
                  Contoh Kertas: {activePresetLabel}
                </p>
                <p className="mt-0.5 font-mono text-[11px] text-emerald-700 tabular-nums">
                  {effectiveSize.widthMm} × {effectiveSize.heightMm} mm
                </p>
                <p className="mt-0.5 text-[11px] text-slate-500">
                  {isPortrait ? 'Potret (Tegak)' : 'Lanskap (Mendatar)'} · Margin{' '}
                  {paper.marginTopMm}/{paper.marginRightMm}/{paper.marginBottomMm}/{paper.marginLeftMm} mm
                </p>
              </div>
            </div>

            {/* Paper Presets */}
            <div>
              <div className="flex items-center justify-between">
                <p className="text-xs font-semibold text-slate-800">Pilih Ukuran Kertas</p>
                <button
                  type="button"
                  onClick={() => setPaper(DEFAULT_PAPER_SETTINGS)}
                  className="inline-flex items-center gap-1 text-[11px] text-slate-500 hover:text-slate-800"
                >
                  <RotateCcw className="h-3 w-3" />
                  Reset A4
                </button>
              </div>
              <div className="mt-2 grid grid-cols-2 gap-1.5">
                {PAPER_PRESETS.map((p) => {
                  const active = paper.preset === p.id;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => handleSelectPreset(p.id)}
                      className={`rounded-md border px-2.5 py-2 text-left text-xs transition-colors ${
                        active
                          ? 'border-emerald-600 bg-emerald-50 text-emerald-900'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex items-center justify-between font-semibold">
                        <span>{p.label}</span>
                        {active && <Check className="h-3.5 w-3.5 text-emerald-700" />}
                      </div>
                      <div className="font-mono text-[10px] text-slate-500">
                        {p.widthMm}×{p.heightMm} mm · {p.note}
                      </div>
                    </button>
                  );
                })}
                <button
                  type="button"
                  onClick={() => handleSelectPreset('custom')}
                  className={`col-span-2 rounded-md border px-2.5 py-2 text-left text-xs transition-colors ${
                    paper.preset === 'custom'
                      ? 'border-emerald-600 bg-emerald-50 text-emerald-900'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center justify-between font-semibold">
                    <span>Ukuran Kustom / Manual</span>
                    {paper.preset === 'custom' && (
                      <Check className="h-3.5 w-3.5 text-emerald-700" />
                    )}
                  </div>
                  <div className="text-[10px] text-slate-500">
                    Ketik sendiri lebar &amp; tinggi kertas dalam satuan milimeter (mm)
                  </div>
                </button>
              </div>
            </div>

            {/* Manual Width / Height Inputs */}
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] font-semibold text-slate-700">
                  Lebar Kertas (mm)
                </label>
                <NumericInput
                  value={paper.widthMm}
                  onValueChange={(val) => handleManualSize('widthMm', val)}
                  placeholder="210"
                  className="mt-1 w-full rounded-md border border-slate-300 px-2.5 py-1.5 font-mono text-xs tabular-nums focus:border-emerald-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-700">
                  Tinggi Kertas (mm)
                </label>
                <NumericInput
                  value={paper.heightMm}
                  onValueChange={(val) => handleManualSize('heightMm', val)}
                  placeholder="297"
                  className="mt-1 w-full rounded-md border border-slate-300 px-2.5 py-1.5 font-mono text-xs tabular-nums focus:border-emerald-600 focus:outline-none"
                />
              </div>
            </div>

            {/* Orientation Toggle */}
            <div>
              <p className="text-[11px] font-semibold text-slate-700">Orientasi Kertas</p>
              <div className="mt-1.5 grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => handleOrientationChange('portrait')}
                  className={`rounded-md border px-2.5 py-1.5 text-xs font-medium ${
                    paper.orientation === 'portrait'
                      ? 'border-emerald-600 bg-emerald-50 text-emerald-800'
                      : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  Potret (Tegak)
                </button>
                <button
                  type="button"
                  onClick={() => handleOrientationChange('landscape')}
                  className={`rounded-md border px-2.5 py-1.5 text-xs font-medium ${
                    paper.orientation === 'landscape'
                      ? 'border-emerald-600 bg-emerald-50 text-emerald-800'
                      : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  Lanskap (Mendatar)
                </button>
              </div>
            </div>

            {/* Margins */}
            <div>
              <p className="text-[11px] font-semibold text-slate-700">Margin Tepi (mm)</p>
              <div className="mt-1.5 grid grid-cols-4 gap-2">
                <div>
                  <label className="block text-[10px] text-slate-500">Atas</label>
                  <NumericInput
                    value={paper.marginTopMm}
                    onValueChange={(val) => handleMarginChange('marginTopMm', val)}
                    className="mt-0.5 w-full rounded border border-slate-300 px-1.5 py-1 text-center font-mono text-xs tabular-nums focus:border-emerald-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[10px] text-slate-500">Bawah</label>
                  <NumericInput
                    value={paper.marginBottomMm}
                    onValueChange={(val) => handleMarginChange('marginBottomMm', val)}
                    className="mt-0.5 w-full rounded border border-slate-300 px-1.5 py-1 text-center font-mono text-xs tabular-nums focus:border-emerald-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[10px] text-slate-500">Kiri</label>
                  <NumericInput
                    value={paper.marginLeftMm}
                    onValueChange={(val) => handleMarginChange('marginLeftMm', val)}
                    className="mt-0.5 w-full rounded border border-slate-300 px-1.5 py-1 text-center font-mono text-xs tabular-nums focus:border-emerald-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[10px] text-slate-500">Kanan</label>
                  <NumericInput
                    value={paper.marginRightMm}
                    onValueChange={(val) => handleMarginChange('marginRightMm', val)}
                    className="mt-0.5 w-full rounded border border-slate-300 px-1.5 py-1 text-center font-mono text-xs tabular-nums focus:border-emerald-600 focus:outline-none"
                  />
                </div>
              </div>
            </div>

            {/* Sections Toggle */}
            <div className="border-t border-slate-200 pt-3">
              <p className="text-[11px] font-semibold text-slate-700">
                Bagian Laporan yang Dicetak
              </p>
              <div className="mt-2 space-y-1.5 text-xs text-slate-700">
                <label className="flex cursor-pointer items-center gap-2">
                  <input
                    type="checkbox"
                    checked={showLabaRugi}
                    onChange={(e) => setShowLabaRugi(e.target.checked)}
                    className="h-3.5 w-3.5 accent-emerald-700"
                  />
                  Perhitungan Laba Rugi Kios
                </label>
                <label className="flex cursor-pointer items-center gap-2">
                  <input
                    type="checkbox"
                    checked={showWilayah}
                    onChange={(e) => setShowWilayah(e.target.checked)}
                    className="h-3.5 w-3.5 accent-emerald-700"
                  />
                  Rekapitulasi per Wilayah / Dusun
                </label>
                <label className="flex cursor-pointer items-center gap-2">
                  <input
                    type="checkbox"
                    checked={showPoktan}
                    onChange={(e) => setShowPoktan(e.target.checked)}
                    className="h-3.5 w-3.5 accent-emerald-700"
                  />
                  Rekapitulasi per Kelompok Tani (Poktan)
                </label>
                <label className="flex cursor-pointer items-center gap-2">
                  <input
                    type="checkbox"
                    checked={showDetailTx}
                    onChange={(e) => setShowDetailTx(e.target.checked)}
                    className="h-3.5 w-3.5 accent-emerald-700"
                  />
                  Rincian Transaksi Penyaluran
                </label>
                <label className="flex cursor-pointer items-center gap-2">
                  <input
                    type="checkbox"
                    checked={showSignature}
                    onChange={(e) => setShowSignature(e.target.checked)}
                    className="h-3.5 w-3.5 accent-emerald-700"
                  />
                  Kolom Tanda Tangan
                </label>
              </div>
            </div>
          </div>

          {/* Right Live Scaled Paper Preview */}
          <div className="flex min-h-0 flex-col bg-slate-200/80 lg:col-span-8">
            <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-slate-300 bg-slate-100 px-4 py-2 text-[11px] text-slate-600">
              <span className="font-mono font-medium text-slate-800">
                {activePresetLabel} · {effectiveSize.widthMm} × {effectiveSize.heightMm} mm ·{' '}
                {isPortrait ? 'Potret' : 'Lanskap'}
              </span>
              <div className="flex items-center gap-1">
                {(['fit', '75', '100'] as const).map((z) => (
                  <button
                    key={z}
                    type="button"
                    onClick={() => setZoom(z)}
                    className={`rounded border px-2 py-0.5 text-[10px] font-medium ${
                      zoom === z
                        ? 'border-emerald-600 bg-emerald-50 text-emerald-800'
                        : 'border-slate-300 bg-white text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    {z === 'fit' ? 'Sesuaikan' : `${z}%`}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex-1 overflow-auto p-5">
              {/* Top width ruler label */}
              <div className="mx-auto flex flex-col items-center">
                <div
                  className="mb-1 flex items-center justify-center font-mono text-[10px] text-slate-600"
                  style={{ width: previewW }}
                >
                  ← Lebar {effectiveSize.widthMm} mm →
                </div>

                {/* Actual Paper Sheet */}
                <div
                  className="relative bg-white shadow-lg ring-1 ring-slate-300"
                  style={{
                    width: previewW,
                    minHeight: previewH,
                    paddingTop: Math.max(6, Math.round(paper.marginTopMm * previewScalePxPerMm)),
                    paddingRight: Math.max(
                      6,
                      Math.round(paper.marginRightMm * previewScalePxPerMm)
                    ),
                    paddingBottom: Math.max(
                      6,
                      Math.round(paper.marginBottomMm * previewScalePxPerMm)
                    ),
                    paddingLeft: Math.max(6, Math.round(paper.marginLeftMm * previewScalePxPerMm)),
                  }}
                >
                  {/* Margin Guide Border */}
                  <div className="border border-dashed border-emerald-300/70 p-2 text-[9.5px] leading-snug text-slate-900">
                    {/* Kop Surat */}
                    <div className="flex items-start justify-between gap-3 border-b-2 border-slate-900 pb-2">
                      <div>
                        <h3 className="font-display text-xs font-bold text-slate-900">
                          Laporan Penyaluran &amp; Laba Rugi
                        </h3>
                        <p className="text-[9px] text-slate-600">
                          <strong>{data.settings.namaKios}</strong> · Desa{' '}
                          {data.settings.desa || '-'}
                          {data.settings.kecamatan ? `, Kec. ${data.settings.kecamatan}` : ''}
                        </p>
                      </div>
                      <div className="text-right text-[8.5px] text-slate-600">
                        <div>
                          Periode: <strong>{periodLabel}</strong>
                        </div>
                        <div>
                          Wilayah: <strong>{wilayahLabel}</strong>
                        </div>
                      </div>
                    </div>

                    {/* KPI Summary Strip */}
                    <div className="mt-2.5 grid grid-cols-4 divide-x divide-slate-200 rounded border border-slate-200 bg-slate-50/70">
                      <div className="p-1.5">
                        <div className="text-[7.5px] text-slate-500">Tersalur</div>
                        <div className="font-mono text-[9.5px] font-bold text-emerald-800">
                          {formatKg(data.summary.totalSalur)}
                        </div>
                      </div>
                      <div className="p-1.5">
                        <div className="text-[7.5px] text-slate-500">Pendapatan</div>
                        <div className="font-mono text-[9.5px] font-bold text-slate-900">
                          {formatRp(data.profitLoss.totalPendapatan)}
                        </div>
                      </div>
                      <div className="p-1.5">
                        <div className="text-[7.5px] text-slate-500">HPP</div>
                        <div className="font-mono text-[9.5px] font-bold text-slate-900">
                          {data.profitLoss.hasAnyPurchaseData
                            ? formatRp(data.profitLoss.totalHpp)
                            : '—'}
                        </div>
                      </div>
                      <div className="p-1.5">
                        <div className="text-[7.5px] text-slate-500">Laba / Rugi</div>
                        <div
                          className={`font-mono text-[9.5px] font-bold ${
                            data.profitLoss.hasAnyPurchaseData &&
                            data.profitLoss.labaRugiBersih < 0
                              ? 'text-red-700'
                              : 'text-emerald-800'
                          }`}
                        >
                          {data.profitLoss.hasAnyPurchaseData
                            ? formatRp(data.profitLoss.labaRugiBersih)
                            : '—'}
                        </div>
                      </div>
                    </div>

                    {/* Laba Rugi Preview */}
                    {showLabaRugi && (
                      <div className="mt-3">
                        <h4 className="mb-1 border-b border-slate-300 pb-0.5 text-[9px] font-bold text-slate-800">
                          Perhitungan Laba Rugi Kios
                        </h4>
                        {!data.profitLoss.hasAnyPurchaseData ? (
                          <p className="text-[8.5px] text-slate-500">
                            Belum ada data Barang Masuk / Surat Jalan distributor.
                          </p>
                        ) : (
                          <>
                            <table className="w-full border-collapse text-[8px]">
                              <thead>
                                <tr className="bg-slate-100">
                                  <th className="border border-slate-300 px-1.5 py-1 text-left">
                                    Pupuk
                                  </th>
                                  <th className="border border-slate-300 px-1.5 py-1 text-right">
                                    Masuk
                                  </th>
                                  <th className="border border-slate-300 px-1.5 py-1 text-right">
                                    Terjual
                                  </th>
                                  <th className="border border-slate-300 px-1.5 py-1 text-right">
                                    HPP
                                  </th>
                                  <th className="border border-slate-300 px-1.5 py-1 text-right">
                                    Penjualan
                                  </th>
                                  <th className="border border-slate-300 px-1.5 py-1 text-right">
                                    Laba Kotor
                                  </th>
                                </tr>
                              </thead>
                              <tbody>
                                {data.profitLoss.byType.map((r) => (
                                  <tr key={r.jenis}>
                                    <td className="border border-slate-300 px-1.5 py-0.5">
                                      {FERTILIZER_LABELS[r.jenis]}
                                    </td>
                                    <td className="border border-slate-300 px-1.5 py-0.5 text-right font-mono">
                                      {formatNumber(r.masukKg)}
                                    </td>
                                    <td className="border border-slate-300 px-1.5 py-0.5 text-right font-mono">
                                      {formatNumber(r.terjualKg)}
                                    </td>
                                    <td className="border border-slate-300 px-1.5 py-0.5 text-right font-mono">
                                      {r.hasHpp ? formatRp(r.hpp) : '—'}
                                    </td>
                                    <td className="border border-slate-300 px-1.5 py-0.5 text-right font-mono">
                                      {formatRp(r.pendapatanPupuk)}
                                    </td>
                                    <td className="border border-slate-300 px-1.5 py-0.5 text-right font-mono font-semibold">
                                      {r.hasHpp ? formatRp(r.labaKotorPupuk) : '—'}
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                              <tfoot>
                                <tr className="bg-slate-50 font-bold">
                                  <td
                                    colSpan={3}
                                    className="border border-slate-300 px-1.5 py-0.5"
                                  >
                                    Total
                                  </td>
                                  <td className="border border-slate-300 px-1.5 py-0.5 text-right font-mono">
                                    {formatRp(data.profitLoss.totalHpp)}
                                  </td>
                                  <td className="border border-slate-300 px-1.5 py-0.5 text-right font-mono">
                                    {formatRp(data.profitLoss.totalPendapatanPupuk)}
                                  </td>
                                  <td className="border border-slate-300 px-1.5 py-0.5 text-right font-mono">
                                    {formatRp(data.profitLoss.labaKotorPupuk)}
                                  </td>
                                </tr>
                              </tfoot>
                            </table>
                            <div className="mt-1.5 ml-auto w-[62%] rounded border border-slate-300 bg-slate-50 px-2 py-1 text-[8px]">
                              <div className="flex justify-between">
                                <span>Pendapatan Ops. &amp; Transport</span>
                                <span className="font-mono">
                                  {formatRp(data.profitLoss.totalPendapatanOps)}
                                </span>
                              </div>
                              <div className="flex justify-between">
                                <span>(-) Biaya Angkut Masuk</span>
                                <span className="font-mono">
                                  -{formatRp(data.profitLoss.totalBiayaAngkutMasuk)}
                                </span>
                              </div>
                              <div className="mt-0.5 flex justify-between border-t border-slate-400 pt-0.5 font-bold">
                                <span>Laba / (Rugi) Bersih</span>
                                <span className="font-mono">
                                  {formatRp(data.profitLoss.labaRugiBersih)}
                                </span>
                              </div>
                            </div>
                          </>
                        )}
                      </div>
                    )}

                    {/* Wilayah Preview */}
                    {showWilayah && (
                      <div className="mt-3">
                        <h4 className="mb-1 border-b border-slate-300 pb-0.5 text-[9px] font-bold text-slate-800">
                          Rekapitulasi per Wilayah / Dusun
                        </h4>
                        <table className="w-full border-collapse text-[8px]">
                          <thead>
                            <tr className="bg-slate-100">
                              <th className="border border-slate-300 px-1.5 py-1 text-left">
                                Wilayah
                              </th>
                              <th className="border border-slate-300 px-1 py-1 text-right">
                                Petani
                              </th>
                              <th className="border border-slate-300 px-1.5 py-1 text-right">
                                Kuota
                              </th>
                              <th className="border border-slate-300 px-1.5 py-1 text-right">
                                Salur
                              </th>
                              <th className="border border-slate-300 px-1.5 py-1 text-right">
                                Sisa
                              </th>
                              <th className="border border-slate-300 px-1 py-1 text-right">%</th>
                              <th className="border border-slate-300 px-1.5 py-1 text-right">
                                Total Bayar
                              </th>
                            </tr>
                          </thead>
                          <tbody>
                            {data.regionRows.length === 0 ? (
                              <tr>
                                <td
                                  colSpan={7}
                                  className="border border-slate-300 px-1.5 py-2 text-center text-slate-400"
                                >
                                  Belum ada data wilayah.
                                </td>
                              </tr>
                            ) : (
                              data.regionRows.map((r) => (
                                <tr key={r.wilayah}>
                                  <td className="border border-slate-300 px-1.5 py-0.5">
                                    {r.wilayah}
                                  </td>
                                  <td className="border border-slate-300 px-1 py-0.5 text-right font-mono">
                                    {r.petani}
                                  </td>
                                  <td className="border border-slate-300 px-1.5 py-0.5 text-right font-mono">
                                    {formatNumber(r.kuotaKg)}
                                  </td>
                                  <td className="border border-slate-300 px-1.5 py-0.5 text-right font-mono">
                                    {formatNumber(r.salurKg)}
                                  </td>
                                  <td className="border border-slate-300 px-1.5 py-0.5 text-right font-mono">
                                    {formatNumber(Math.max(0, r.kuotaKg - r.salurKg))}
                                  </td>
                                  <td className="border border-slate-300 px-1 py-0.5 text-right font-mono">
                                    {formatPct(r.salurKg, r.kuotaKg)}
                                  </td>
                                  <td className="border border-slate-300 px-1.5 py-0.5 text-right font-mono font-semibold">
                                    {formatRp(r.totalBayar)}
                                  </td>
                                </tr>
                              ))
                            )}
                          </tbody>
                          {data.regionRows.length > 0 && (
                            <tfoot>
                              <tr className="bg-slate-50 font-bold">
                                <td className="border border-slate-300 px-1.5 py-0.5">TOTAL</td>
                                <td className="border border-slate-300 px-1 py-0.5 text-right font-mono">
                                  {totalsWilayah.petani}
                                </td>
                                <td className="border border-slate-300 px-1.5 py-0.5 text-right font-mono">
                                  {formatNumber(totalsWilayah.kuotaKg)}
                                </td>
                                <td className="border border-slate-300 px-1.5 py-0.5 text-right font-mono">
                                  {formatNumber(totalsWilayah.salurKg)}
                                </td>
                                <td className="border border-slate-300 px-1.5 py-0.5 text-right font-mono">
                                  {formatNumber(
                                    Math.max(0, totalsWilayah.kuotaKg - totalsWilayah.salurKg)
                                  )}
                                </td>
                                <td className="border border-slate-300 px-1 py-0.5 text-right font-mono">
                                  {formatPct(totalsWilayah.salurKg, totalsWilayah.kuotaKg)}
                                </td>
                                <td className="border border-slate-300 px-1.5 py-0.5 text-right font-mono">
                                  {formatRp(totalsWilayah.totalBayar)}
                                </td>
                              </tr>
                            </tfoot>
                          )}
                        </table>
                      </div>
                    )}

                    {/* Poktan Preview */}
                    {showPoktan && (
                      <div className="mt-3">
                        <h4 className="mb-1 border-b border-slate-300 pb-0.5 text-[9px] font-bold text-slate-800">
                          Rekapitulasi per Kelompok Tani (Poktan)
                        </h4>
                        <table className="w-full border-collapse text-[8px]">
                          <thead>
                            <tr className="bg-slate-100">
                              <th className="border border-slate-300 px-1.5 py-1 text-left">
                                Poktan
                              </th>
                              <th className="border border-slate-300 px-1.5 py-1 text-left">
                                Wilayah
                              </th>
                              <th className="border border-slate-300 px-1 py-1 text-right">
                                Petani
                              </th>
                              <th className="border border-slate-300 px-1.5 py-1 text-right">
                                Kuota
                              </th>
                              <th className="border border-slate-300 px-1.5 py-1 text-right">
                                Salur
                              </th>
                              <th className="border border-slate-300 px-1.5 py-1 text-right">
                                Total Bayar
                              </th>
                            </tr>
                          </thead>
                          <tbody>
                            {data.poktanRows.length === 0 ? (
                              <tr>
                                <td
                                  colSpan={6}
                                  className="border border-slate-300 px-1.5 py-2 text-center text-slate-400"
                                >
                                  Belum ada data poktan.
                                </td>
                              </tr>
                            ) : (
                              data.poktanRows.map((p) => (
                                <tr key={`${p.poktan}_${p.wilayah}`}>
                                  <td className="border border-slate-300 px-1.5 py-0.5">
                                    {p.poktan}
                                  </td>
                                  <td className="border border-slate-300 px-1.5 py-0.5">
                                    {p.wilayah}
                                  </td>
                                  <td className="border border-slate-300 px-1 py-0.5 text-right font-mono">
                                    {p.petani}
                                  </td>
                                  <td className="border border-slate-300 px-1.5 py-0.5 text-right font-mono">
                                    {formatNumber(p.kuotaKg)}
                                  </td>
                                  <td className="border border-slate-300 px-1.5 py-0.5 text-right font-mono">
                                    {formatNumber(p.salurKg)}
                                  </td>
                                  <td className="border border-slate-300 px-1.5 py-0.5 text-right font-mono font-semibold">
                                    {formatRp(p.totalBayar)}
                                  </td>
                                </tr>
                              ))
                            )}
                          </tbody>
                        </table>
                      </div>
                    )}

                    {/* Detail Tx Preview */}
                    {showDetailTx && (
                      <div className="mt-3">
                        <h4 className="mb-1 border-b border-slate-300 pb-0.5 text-[9px] font-bold text-slate-800">
                          Rincian Transaksi Penyaluran ({data.distributions.length} baris)
                        </h4>
                        <table className="w-full border-collapse text-[7.5px]">
                          <thead>
                            <tr className="bg-slate-100">
                              <th className="border border-slate-300 px-1 py-0.5 text-left">
                                Tgl / Nota
                              </th>
                              <th className="border border-slate-300 px-1 py-0.5 text-left">
                                Petani
                              </th>
                              <th className="border border-slate-300 px-1 py-0.5 text-left">
                                Pupuk
                              </th>
                              <th className="border border-slate-300 px-1 py-0.5 text-right">
                                Kg
                              </th>
                              <th className="border border-slate-300 px-1 py-0.5 text-right">
                                Total Bayar
                              </th>
                            </tr>
                          </thead>
                          <tbody>
                            {data.distributions.slice(0, 15).map((d) => (
                              <tr key={d.id}>
                                <td className="border border-slate-300 px-1 py-0.5 font-mono">
                                  {formatDateId(d.tanggal)}
                                </td>
                                <td className="border border-slate-300 px-1 py-0.5">
                                  {d.farmerNama}
                                </td>
                                <td className="border border-slate-300 px-1 py-0.5">
                                  {FERTILIZER_LABELS[d.jenisPupuk]}
                                </td>
                                <td className="border border-slate-300 px-1 py-0.5 text-right font-mono">
                                  {formatNumber(d.jumlahKg)}
                                </td>
                                <td className="border border-slate-300 px-1 py-0.5 text-right font-mono">
                                  {formatRp(d.totalBayar)}
                                </td>
                              </tr>
                            ))}
                            {data.distributions.length > 15 && (
                              <tr>
                                <td
                                  colSpan={5}
                                  className="border border-slate-300 px-1 py-1 text-center text-slate-500"
                                >
                                  + {data.distributions.length - 15} baris transaksi lainnya akan ikut tercetak penuh
                                </td>
                              </tr>
                            )}
                          </tbody>
                        </table>
                      </div>
                    )}

                    {/* Signature Block */}
                    {showSignature && (
                      <div className="mt-5 flex justify-between gap-6 px-4 text-center text-[8px]">
                        <div className="w-[40%]">
                          <p>Mengetahui,</p>
                          <p>PPL / Ketua Gapoktan</p>
                          <div className="h-9" />
                          <p className="font-semibold">( ______________________ )</p>
                        </div>
                        <div className="w-[40%]">
                          <p>
                            {data.settings.desa || '.............'},{' '}
                            {formatDateId(new Date().toISOString().slice(0, 10))}
                          </p>
                          <p>Pengelola {data.settings.namaKios}</p>
                          <div className="h-9" />
                          <p className="font-semibold">( ______________________ )</p>
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                <div className="mt-1 font-mono text-[10px] text-slate-500">
                  Tinggi kertas {effectiveSize.heightMm} mm · Garis hijau putus-putus menandakan batas margin cetak
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Footer Actions */}
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3">
          <div className="text-xs text-slate-600">
            {printFeedback ? (
              <span className="inline-flex items-center gap-1.5 text-amber-800">
                <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                {printFeedback}
              </span>
            ) : (
              <span>
                Siap dicetak pada ukuran{' '}
                <strong>
                  {activePresetLabel} ({effectiveSize.widthMm} × {effectiveSize.heightMm} mm)
                </strong>
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-md border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100"
            >
              Tutup
            </button>
            <button
              type="button"
              onClick={onExportExcel}
              className="inline-flex items-center gap-1.5 rounded-md border border-emerald-600 bg-emerald-50 px-3.5 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
            >
              <FileSpreadsheet className="h-3.5 w-3.5" />
              Unduh Excel (.xlsx)
            </button>
            <button
              type="button"
              onClick={handlePrint}
              className="inline-flex items-center gap-1.5 rounded-md bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800"
            >
              <Printer className="h-3.5 w-3.5" />
              Cetak Sekarang
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
