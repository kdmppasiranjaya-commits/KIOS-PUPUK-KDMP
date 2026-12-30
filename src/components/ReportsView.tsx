import { useMemo, useState } from 'react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
} from 'recharts';
import { Download, Printer, FileSpreadsheet, Eye } from 'lucide-react';
import {
  AppSettings,
  DistributionRecord,
  FarmerQuota,
  FERTILIZER_COLORS,
  FERTILIZER_LABELS,
  FertilizerType,
  StockInRecord,
} from '../types/fertilizer';
import {
  downloadCsv,
  formatKg,
  formatMonthLabel,
  formatNumber,
  formatPct,
  formatRp,
  formatShortMonth,
  getFarmerTotalQuota,
} from '../utils/format';
import { downloadExcelWorkbook } from '../utils/exportExcel';
import { ReportPreviewModal } from './ReportPreviewModal';

interface ReportsViewProps {
  settings: AppSettings;
  farmers: FarmerQuota[];
  distributions: DistributionRecord[];
  stockIns: StockInRecord[];
}

const FERTILIZER_TYPES: FertilizerType[] = ['urea', 'npk', 'npk_formula', 'organik'];

export function ReportsView({
  settings,
  farmers,
  distributions,
  stockIns,
}: ReportsViewProps) {
  const [selectedMonth, setSelectedMonth] = useState('all');
  const [selectedWilayah, setSelectedWilayah] = useState('all');
  const [showPreviewModal, setShowPreviewModal] = useState(false);

  const monthOptions = useMemo(() => {
    const s = new Set<string>();
    distributions.forEach((d) => s.add(d.bulan));
    stockIns.forEach((st) => s.add(st.bulan));
    return Array.from(s).sort().reverse();
  }, [distributions, stockIns]);

  const wilayahOptions = useMemo(() => {
    const s = new Set<string>();
    farmers.forEach((f) => s.add(f.wilayah));
    distributions.forEach((d) => s.add(d.wilayah));
    return Array.from(s).sort();
  }, [farmers, distributions]);

  const filteredDist = useMemo(
    () =>
      distributions.filter((d) => {
        if (selectedMonth !== 'all' && d.bulan !== selectedMonth) return false;
        if (selectedWilayah !== 'all' && d.wilayah !== selectedWilayah) return false;
        return true;
      }),
    [distributions, selectedMonth, selectedWilayah]
  );

  const filteredStockIns = useMemo(
    () =>
      stockIns.filter((s) =>
        selectedMonth === 'all' ? true : s.bulan === selectedMonth
      ),
    [stockIns, selectedMonth]
  );

  const filteredFarmers = useMemo(
    () =>
      farmers.filter((f) =>
        selectedWilayah === 'all' ? true : f.wilayah === selectedWilayah
      ),
    [farmers, selectedWilayah]
  );

  // Weighted-average purchase price per kg from distributor Surat Jalan
  const avgPurchaseCostMap = useMemo(() => {
    const qty: Record<FertilizerType, number> = { urea: 0, npk: 0, npk_formula: 0, organik: 0 };
    const val: Record<FertilizerType, number> = { urea: 0, npk: 0, npk_formula: 0, organik: 0 };
    const source = filteredStockIns.length > 0 ? filteredStockIns : stockIns;
    for (const s of source) {
      for (const item of s.items) {
        qty[item.jenisPupuk] += item.jumlahKg;
        val[item.jenisPupuk] += item.subtotalBeli;
      }
    }
    // Fallback to all-time stock-in if selected month had no incoming SJ for a specific type
    if (filteredStockIns.length > 0) {
      for (const t of FERTILIZER_TYPES) {
        if (qty[t] === 0) {
          for (const s of stockIns) {
            for (const item of s.items) {
              if (item.jenisPupuk === t) {
                qty[t] += item.jumlahKg;
                val[t] += item.subtotalBeli;
              }
            }
          }
        }
      }
    }

    return FERTILIZER_TYPES.reduce(
      (acc, t) => {
        acc[t] = qty[t] > 0 ? val[t] / qty[t] : 0;
        return acc;
      },
      { urea: 0, npk: 0, npk_formula: 0, organik: 0 }
    );
  }, [filteredStockIns, stockIns]);

  const profitLoss = useMemo(() => {
    const byType = FERTILIZER_TYPES.map((jenis) => {
      const distRows = filteredDist.filter((d) => d.jenisPupuk === jenis);
      const terjualKg = distRows.reduce((s, d) => s + d.jumlahKg, 0);
      const pendapatanPupuk = distRows.reduce(
        (s, d) => s + Math.round(d.jumlahKg * d.hargaJualDasarPerKg),
        0
      );
      const pendapatanOps = distRows.reduce((s, d) => s + d.totalOperasional, 0);
      const avgBeliPerKg = avgPurchaseCostMap[jenis];
      const hpp = Math.round(terjualKg * avgBeliPerKg);
      const labaKotorPupuk = avgBeliPerKg > 0 ? pendapatanPupuk - hpp : 0;

      const masukKg = filteredStockIns.reduce(
        (s, st) =>
          s + st.items.filter((i) => i.jenisPupuk === jenis).reduce((x, i) => x + i.jumlahKg, 0),
        0
      );
      const nilaiBeliMasuk = filteredStockIns.reduce(
        (s, st) =>
          s +
          st.items
            .filter((i) => i.jenisPupuk === jenis)
            .reduce((x, i) => x + i.subtotalBeli, 0),
        0
      );

      return {
        jenis,
        masukKg,
        nilaiBeliMasuk,
        terjualKg,
        avgBeliPerKg: Math.round(avgBeliPerKg),
        pendapatanPupuk,
        pendapatanOps,
        hpp,
        hasHpp: avgBeliPerKg > 0,
        labaKotorPupuk,
      };
    });

    const totalPendapatanPupuk = byType.reduce((s, r) => s + r.pendapatanPupuk, 0);
    const totalPendapatanOps = byType.reduce((s, r) => s + r.pendapatanOps, 0);
    const totalPendapatan = totalPendapatanPupuk + totalPendapatanOps;
    const totalHpp = byType.reduce((s, r) => s + r.hpp, 0);
    const totalBiayaAngkutMasuk =
      selectedWilayah === 'all'
        ? filteredStockIns.reduce((s, st) => s + st.biayaAngkutBongkarMasuk, 0)
        : 0;
    const totalBelanjaStokMasuk = filteredStockIns.reduce((s, st) => s + st.totalBiayaMasuk, 0);
    const labaKotorPupuk = totalPendapatanPupuk - totalHpp;
    const labaRugiBersih = totalPendapatan - (totalHpp + totalBiayaAngkutMasuk);
    const hasAnyPurchaseData = stockIns.length > 0;

    return {
      byType,
      totalPendapatanPupuk,
      totalPendapatanOps,
      totalPendapatan,
      totalHpp,
      totalBiayaAngkutMasuk,
      totalBelanjaStokMasuk,
      labaKotorPupuk,
      labaRugiBersih,
      hasAnyPurchaseData,
    };
  }, [filteredDist, filteredStockIns, avgPurchaseCostMap, stockIns.length, selectedWilayah]);

  const summary = useMemo(() => {
    const totalKuota = filteredFarmers.reduce((s, f) => s + getFarmerTotalQuota(f), 0);
    const ureaKg = filteredDist
      .filter((d) => d.jenisPupuk === 'urea')
      .reduce((s, d) => s + d.jumlahKg, 0);
    const npkKg = filteredDist
      .filter((d) => d.jenisPupuk === 'npk')
      .reduce((s, d) => s + d.jumlahKg, 0);
    const npkFormulaKg = filteredDist
      .filter((d) => d.jenisPupuk === 'npk_formula')
      .reduce((s, d) => s + d.jumlahKg, 0);
    const organikKg = filteredDist
      .filter((d) => d.jenisPupuk === 'organik')
      .reduce((s, d) => s + d.jumlahKg, 0);
    const totalSalur = ureaKg + npkKg + npkFormulaKg + organikKg;
    const totalHet = filteredDist.reduce((s, d) => s + d.totalHet, 0);
    const totalOps = filteredDist.reduce((s, d) => s + d.totalOperasional, 0);
    const totalBayar = filteredDist.reduce((s, d) => s + d.totalBayar, 0);
    const totalHemat = filteredDist.reduce((s, d) => s + d.selisihVsNonSubsidi, 0);
    return {
      totalKuota,
      ureaKg,
      npkKg,
      npkFormulaKg,
      organikKg,
      totalSalur,
      totalHet,
      totalOps,
      totalBayar,
      totalHemat,
    };
  }, [filteredFarmers, filteredDist]);

  const monthlySeries = useMemo(() => {
    const map = new Map<
      string,
      { bulan: string; label: string; urea: number; npk: number; npk_formula: number; organik: number }
    >();
    const source =
      selectedWilayah === 'all'
        ? distributions
        : distributions.filter((d) => d.wilayah === selectedWilayah);
    for (const d of source) {
      const curr = map.get(d.bulan) || {
        bulan: d.bulan,
        label: formatShortMonth(d.bulan),
        urea: 0,
        npk: 0,
        npk_formula: 0,
        organik: 0,
      };
      curr[d.jenisPupuk] += d.jumlahKg;
      map.set(d.bulan, curr);
    }
    return Array.from(map.values()).sort((a, b) => a.bulan.localeCompare(b.bulan));
  }, [distributions, selectedWilayah]);

  const regionRows = useMemo(() => {
    const map = new Map<
      string,
      {
        wilayah: string;
        petani: number;
        kuotaKg: number;
        salurKg: number;
        totalHet: number;
        totalOps: number;
        totalBayar: number;
      }
    >();
    for (const f of filteredFarmers) {
      const curr = map.get(f.wilayah) || {
        wilayah: f.wilayah,
        petani: 0,
        kuotaKg: 0,
        salurKg: 0,
        totalHet: 0,
        totalOps: 0,
        totalBayar: 0,
      };
      curr.petani += 1;
      curr.kuotaKg += getFarmerTotalQuota(f);
      map.set(f.wilayah, curr);
    }
    for (const d of filteredDist) {
      const curr = map.get(d.wilayah) || {
        wilayah: d.wilayah,
        petani: 0,
        kuotaKg: 0,
        salurKg: 0,
        totalHet: 0,
        totalOps: 0,
        totalBayar: 0,
      };
      curr.salurKg += d.jumlahKg;
      curr.totalHet += d.totalHet;
      curr.totalOps += d.totalOperasional;
      curr.totalBayar += d.totalBayar;
      map.set(d.wilayah, curr);
    }
    return Array.from(map.values()).sort((a, b) => b.kuotaKg - a.kuotaKg);
  }, [filteredFarmers, filteredDist]);

  const poktanRows = useMemo(() => {
    const map = new Map<
      string,
      {
        poktan: string;
        wilayah: string;
        petani: number;
        kuotaKg: number;
        salurKg: number;
        totalBayar: number;
        totalOps: number;
      }
    >();
    for (const f of filteredFarmers) {
      const key = `${f.poktan}__${f.wilayah}`;
      const curr = map.get(key) || {
        poktan: f.poktan,
        wilayah: f.wilayah,
        petani: 0,
        kuotaKg: 0,
        salurKg: 0,
        totalBayar: 0,
        totalOps: 0,
      };
      curr.petani += 1;
      curr.kuotaKg += getFarmerTotalQuota(f);
      map.set(key, curr);
    }
    for (const d of filteredDist) {
      const key = `${d.poktan}__${d.wilayah}`;
      const curr = map.get(key) || {
        poktan: d.poktan,
        wilayah: d.wilayah,
        petani: 0,
        kuotaKg: 0,
        salurKg: 0,
        totalBayar: 0,
        totalOps: 0,
      };
      curr.salurKg += d.jumlahKg;
      curr.totalBayar += d.totalBayar;
      curr.totalOps += d.totalOperasional;
      map.set(key, curr);
    }
    return Array.from(map.values()).sort((a, b) => b.kuotaKg - a.kuotaKg);
  }, [filteredFarmers, filteredDist]);

  const totalsWilayah = useMemo(
    () =>
      regionRows.reduce(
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
    [regionRows]
  );

  const totalsPoktan = useMemo(
    () =>
      poktanRows.reduce(
        (acc, p) => ({
          petani: acc.petani + p.petani,
          kuotaKg: acc.kuotaKg + p.kuotaKg,
          salurKg: acc.salurKg + p.salurKg,
          totalOps: acc.totalOps + p.totalOps,
          totalBayar: acc.totalBayar + p.totalBayar,
        }),
        { petani: 0, kuotaKg: 0, salurKg: 0, totalOps: 0, totalBayar: 0 }
      ),
    [poktanRows]
  );

  const handleExportCsv = () => {
    const rows = regionRows.map((r) => [
      r.wilayah,
      r.petani,
      r.kuotaKg,
      r.salurKg,
      Math.max(0, r.kuotaKg - r.salurKg),
      r.kuotaKg > 0 ? Number(((r.salurKg / r.kuotaKg) * 100).toFixed(1)) : 0,
      r.totalHet,
      r.totalOps,
      r.totalBayar,
    ]);
    if (rows.length > 0) {
      rows.push([
        'TOTAL',
        totalsWilayah.petani,
        totalsWilayah.kuotaKg,
        totalsWilayah.salurKg,
        Math.max(0, totalsWilayah.kuotaKg - totalsWilayah.salurKg),
        totalsWilayah.kuotaKg > 0
          ? Number(((totalsWilayah.salurKg / totalsWilayah.kuotaKg) * 100).toFixed(1))
          : 0,
        totalsWilayah.totalHet,
        totalsWilayah.totalOps,
        totalsWilayah.totalBayar,
      ]);
    }
    downloadCsv(
      `laporan-bulanan-kdmp-${selectedMonth}-${selectedWilayah}.csv`,
      [
        'Wilayah',
        'Jumlah Petani',
        'Kuota Total (kg)',
        'Tersalur (kg)',
        'Sisa Kuota (kg)',
        'Realisasi (%)',
        'Nilai HET (Rp)',
        'Biaya Ops & Transport (Rp)',
        'Total Bayar Petani (Rp)',
      ],
      rows
    );
  };

  const handleExportExcel = () => {
    const periodLabel =
      selectedMonth === 'all' ? 'Seluruh Periode' : formatMonthLabel(selectedMonth);
    const wilayahLabel =
      selectedWilayah === 'all' ? 'Seluruh Wilayah' : selectedWilayah;
    const subtitle = `${settings.namaKios} · Desa ${settings.desa || '-'} · Periode: ${periodLabel} · Wilayah: ${wilayahLabel}`;

    downloadExcelWorkbook(
      `laporan-bulanan-kdmp-${selectedMonth}-${selectedWilayah}.xlsx`,
      [
        {
          name: 'Laba Rugi',
          title: 'LAPORAN LABA RUGI KIOS PUPUK SUBSIDI',
          subtitle,
          headers: [
            'Jenis Pupuk',
            'Stok Masuk (kg)',
            'Terjual (kg)',
            'HPP Rata-rata / kg',
            'Total HPP',
            'Penjualan Pupuk',
            'Pendapatan Ops. & Transport',
            'Laba Kotor Pupuk',
          ],
          rows: profitLoss.byType.map((r) => [
            FERTILIZER_LABELS[r.jenis],
            r.masukKg,
            r.terjualKg,
            r.hasHpp ? r.avgBeliPerKg : 0,
            r.hasHpp ? r.hpp : 0,
            r.pendapatanPupuk,
            r.pendapatanOps,
            r.hasHpp ? r.labaKotorPupuk : 0,
          ]),
          summaryRow: [
            'TOTAL / LABA BERSIH',
            profitLoss.byType.reduce((s, r) => s + r.masukKg, 0),
            profitLoss.byType.reduce((s, r) => s + r.terjualKg, 0),
            '',
            profitLoss.totalHpp,
            profitLoss.totalPendapatanPupuk,
            profitLoss.totalPendapatanOps,
            profitLoss.labaRugiBersih,
          ],
          columnFormats: [
            'text',
            'int',
            'int',
            'currency',
            'currency',
            'currency',
            'currency',
            'currency',
          ],
        },
        {
          name: 'Rekap Wilayah',
          title: 'REKAPITULASI PENYALURAN PER WILAYAH / DUSUN',
          subtitle,
          headers: [
            'Wilayah / Dusun',
            'Jumlah Petani',
            'Kuota Total (kg)',
            'Tersalur (kg)',
            'Sisa Kuota (kg)',
            'Realisasi (%)',
            'Nilai HET (Rp)',
            'Biaya Ops. & Transport (Rp)',
            'Total Bayar Petani (Rp)',
          ],
          rows: regionRows.map((r) => [
            r.wilayah,
            r.petani,
            r.kuotaKg,
            r.salurKg,
            Math.max(0, r.kuotaKg - r.salurKg),
            r.kuotaKg > 0 ? Number(((r.salurKg / r.kuotaKg) * 100).toFixed(1)) : 0,
            r.totalHet,
            r.totalOps,
            r.totalBayar,
          ]),
          summaryRow:
            regionRows.length > 0
              ? [
                  'TOTAL',
                  totalsWilayah.petani,
                  totalsWilayah.kuotaKg,
                  totalsWilayah.salurKg,
                  Math.max(0, totalsWilayah.kuotaKg - totalsWilayah.salurKg),
                  totalsWilayah.kuotaKg > 0
                    ? Number(((totalsWilayah.salurKg / totalsWilayah.kuotaKg) * 100).toFixed(1))
                    : 0,
                  totalsWilayah.totalHet,
                  totalsWilayah.totalOps,
                  totalsWilayah.totalBayar,
                ]
              : undefined,
          columnFormats: [
            'text',
            'int',
            'int',
            'int',
            'int',
            'percent',
            'currency',
            'currency',
            'currency',
          ],
        },
        {
          name: 'Rekap Poktan',
          title: 'REKAPITULASI PENYALURAN PER KELOMPOK TANI (POKTAN)',
          subtitle,
          headers: [
            'Kelompok Tani',
            'Wilayah / Dusun',
            'Jumlah Petani',
            'Kuota Total (kg)',
            'Tersalur (kg)',
            'Sisa Kuota (kg)',
            'Biaya Ops. & Transport (Rp)',
            'Total Bayar Petani (Rp)',
          ],
          rows: poktanRows.map((p) => [
            p.poktan,
            p.wilayah,
            p.petani,
            p.kuotaKg,
            p.salurKg,
            Math.max(0, p.kuotaKg - p.salurKg),
            p.totalOps,
            p.totalBayar,
          ]),
          summaryRow:
            poktanRows.length > 0
              ? [
                  'TOTAL',
                  '',
                  totalsPoktan.petani,
                  totalsPoktan.kuotaKg,
                  totalsPoktan.salurKg,
                  Math.max(0, totalsPoktan.kuotaKg - totalsPoktan.salurKg),
                  totalsPoktan.totalOps,
                  totalsPoktan.totalBayar,
                ]
              : undefined,
          columnFormats: ['text', 'text', 'int', 'int', 'int', 'int', 'currency', 'currency'],
        },
        {
          name: 'Detail Penyaluran',
          title: 'RINCIAN TRANSAKSI PENYALURAN PUPUK SUBSIDI',
          subtitle,
          headers: [
            'No. Nota',
            'Tanggal',
            'Nama Petani',
            'NIK',
            'Poktan',
            'Wilayah',
            'Jenis Pupuk',
            'Jumlah (kg)',
            'HET / kg',
            'Harga Dasar / kg',
            'Biaya Ops. / kg',
            'Total HET',
            'Total Ops.',
            'Total Bayar',
            'Metode Bayar',
            'Catatan',
          ],
          rows: filteredDist.map((d) => [
            d.nomorNota,
            d.tanggal,
            d.farmerNama,
            d.farmerNik,
            d.poktan,
            d.wilayah,
            FERTILIZER_LABELS[d.jenisPupuk],
            d.jumlahKg,
            d.hetPerKg,
            d.hargaJualDasarPerKg,
            d.biayaOperasionalPerKg,
            d.totalHet,
            d.totalOperasional,
            d.totalBayar,
            d.metodeBayar,
            d.catatan,
          ]),
          columnFormats: [
            'text',
            'text',
            'text',
            'text',
            'text',
            'text',
            'text',
            'int',
            'currency',
            'currency',
            'currency',
            'currency',
            'currency',
            'currency',
            'text',
            'text',
          ],
        },
      ]
    );
  };

  return (
    <div className="print-full space-y-6">
      {/* Filter & Actions Bar */}
      <section className="no-print flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white px-6 py-4">
        <div className="flex flex-wrap items-center gap-3">
          <div>
            <label className="sr-only" htmlFor="rep-month">
              Periode Bulan
            </label>
            <select
              id="rep-month"
              value={selectedMonth}
              onChange={(e) => setSelectedMonth(e.target.value)}
              className="rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 focus:border-emerald-600 focus:outline-none"
            >
              <option value="all">Semua Bulan</option>
              {monthOptions.map((m) => (
                <option key={m} value={m}>
                  {formatMonthLabel(m)}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="sr-only" htmlFor="rep-wilayah">
              Wilayah
            </label>
            <select
              id="rep-wilayah"
              value={selectedWilayah}
              onChange={(e) => setSelectedWilayah(e.target.value)}
              className="rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 focus:border-emerald-600 focus:outline-none"
            >
              <option value="all">Semua Wilayah</option>
              {wilayahOptions.map((w) => (
                <option key={w} value={w}>
                  {w}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={regionRows.length === 0 && filteredDist.length === 0}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5" />
            Unduh CSV
          </button>
          <button
            type="button"
            onClick={handleExportExcel}
            disabled={regionRows.length === 0 && filteredDist.length === 0 && !profitLoss.hasAnyPurchaseData}
            className="inline-flex items-center gap-1.5 rounded-md border border-emerald-600 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-50 whitespace-nowrap"
          >
            <FileSpreadsheet className="h-3.5 w-3.5" />
            Unduh Excel
          </button>
          <button
            type="button"
            onClick={() => setShowPreviewModal(true)}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap"
          >
            <Eye className="h-3.5 w-3.5" />
            Cek Laporan &amp; Kertas
          </button>
          <button
            type="button"
            onClick={() => setShowPreviewModal(true)}
            className="inline-flex items-center gap-1.5 rounded-md bg-emerald-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-800 whitespace-nowrap"
          >
            <Printer className="h-3.5 w-3.5" />
            Cetak Laporan
          </button>
        </div>
      </section>

      {/* Print Header */}
      <div className="hidden print:block border-b-2 border-slate-900 pb-3">
        <h1 className="font-display text-xl font-bold text-slate-900">
          Laporan Penyaluran &amp; Laba Rugi — {settings.namaKios}
        </h1>
        <p className="text-xs text-slate-600">
          Desa {settings.desa || '-'} · Periode:{' '}
          {selectedMonth === 'all' ? 'Seluruh Periode' : formatMonthLabel(selectedMonth)} · Wilayah:{' '}
          {selectedWilayah === 'all' ? 'Seluruh Wilayah' : selectedWilayah}
        </p>
      </div>

      {/* Period Summary KPI Strip */}
      <section className="glass-kpi-strip overflow-hidden rounded-lg border border-slate-200 bg-white">
        <div className="kpi-hairline-grid grid grid-cols-1 gap-px sm:grid-cols-2 xl:grid-cols-4">
          <div className="p-4 sm:p-5">
            <p className="text-xs font-medium text-slate-500">Volume Disalurkan</p>
            <p className="mt-1.5 font-mono text-xl font-semibold tabular-nums text-emerald-700 whitespace-nowrap xl:text-2xl">
              {formatKg(summary.totalSalur)}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              {formatPct(summary.totalSalur, summary.totalKuota)} dari {formatKg(summary.totalKuota)}
            </p>
          </div>
          <div className="p-4 sm:p-5">
            <p className="text-xs font-medium text-slate-500">Total Pendapatan Penjualan</p>
            <p className="mt-1.5 font-mono text-xl font-semibold tabular-nums text-slate-900 whitespace-nowrap xl:text-2xl">
              {formatRp(profitLoss.totalPendapatan)}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Pupuk {formatRp(profitLoss.totalPendapatanPupuk)} · Ops {formatRp(profitLoss.totalPendapatanOps)}
            </p>
          </div>
          <div className="p-4 sm:p-5">
            <p className="text-xs font-medium text-slate-500">HPP Pembelian Distributor</p>
            <p className="mt-1.5 font-mono text-xl font-semibold tabular-nums text-slate-900 whitespace-nowrap xl:text-2xl">
              {profitLoss.hasAnyPurchaseData ? formatRp(profitLoss.totalHpp) : '—'}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              {profitLoss.hasAnyPurchaseData
                ? `Angkut masuk ${formatRp(profitLoss.totalBiayaAngkutMasuk)}`
                : 'Catat Barang Masuk terlebih dahulu'}
            </p>
          </div>
          <div className="p-4 sm:p-5">
            <p className="text-xs font-medium text-slate-500">Estimasi Laba / Rugi Bersih</p>
            <p
              className={`mt-1.5 font-mono text-xl font-semibold tabular-nums whitespace-nowrap xl:text-2xl ${
                !profitLoss.hasAnyPurchaseData
                  ? 'text-slate-400'
                  : profitLoss.labaRugiBersih >= 0
                    ? 'text-emerald-700'
                    : 'text-red-700'
              }`}
            >
              {profitLoss.hasAnyPurchaseData ? formatRp(profitLoss.labaRugiBersih) : '—'}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              {profitLoss.hasAnyPurchaseData
                ? `Margin kotor pupuk: ${formatRp(profitLoss.labaKotorPupuk)}`
                : 'Menunggu harga beli distributor'}
            </p>
          </div>
        </div>
      </section>

      {/* Profit & Loss Statement Section */}
      <section className="rounded-lg border border-slate-200 bg-white">
        <div className="border-b border-slate-200 px-6 py-4">
          <h2 className="font-display text-base font-bold text-slate-900">
            Perhitungan Laba Rugi Kios (Acuan Harga Beli Distributor)
          </h2>
          <p className="text-xs text-slate-500">
            Dihitung dari harga beli rata-rata tertimbang pada dokumen Surat Jalan di menu <strong>Barang Masuk</strong> dibandingkan realisasi penjualan di menu <strong>Penyaluran</strong>.
          </p>
        </div>

        {!profitLoss.hasAnyPurchaseData ? (
          <div className="px-6 py-8 text-center text-sm text-slate-500">
            Belum ada catatan <strong>Barang Masuk / Surat Jalan</strong> dari distributor. Masukkan harga pembelian distributor pada menu Barang Masuk agar perhitungan HPP dan Laba Rugi tampil otomatis di sini.
          </div>
        ) : (
          <div className="grid grid-cols-1 items-start gap-5 p-5 sm:p-6 xl:grid-cols-12 xl:gap-6">
            {/* Itemized Margin Table */}
            <div className="overflow-x-auto rounded-md border border-slate-200 xl:col-span-8">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 font-semibold text-slate-600">
                  <tr>
                    <th className="px-4 py-2.5">Jenis Pupuk</th>
                    <th className="px-3 py-2.5 text-right">Masuk (kg)</th>
                    <th className="px-3 py-2.5 text-right">Terjual (kg)</th>
                    <th className="px-3 py-2.5 text-right">HPP / kg</th>
                    <th className="px-3 py-2.5 text-right">Total HPP</th>
                    <th className="px-3 py-2.5 text-right">Penjualan Pupuk</th>
                    <th className="px-4 py-2.5 text-right">Laba Kotor</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {profitLoss.byType.map((r) => (
                    <tr key={r.jenis} className="hover:bg-slate-50">
                      <td className="px-4 py-2.5 font-semibold text-slate-900">
                        {FERTILIZER_LABELS[r.jenis]}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-700">
                        {formatNumber(r.masukKg)}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-700">
                        {formatNumber(r.terjualKg)}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-600">
                        {r.hasHpp ? formatRp(r.avgBeliPerKg) : '—'}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-700">
                        {r.hasHpp ? formatRp(r.hpp) : '—'}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-900">
                        {formatRp(r.pendapatanPupuk)}
                      </td>
                      <td
                        className={`px-4 py-2.5 text-right font-mono font-semibold tabular-nums ${
                          !r.hasHpp
                            ? 'text-slate-400'
                            : r.labaKotorPupuk >= 0
                              ? 'text-emerald-700'
                              : 'text-red-700'
                        }`}
                      >
                        {r.hasHpp ? formatRp(r.labaKotorPupuk) : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot className="border-t-2 border-slate-200 bg-slate-50 font-semibold text-slate-900">
                  <tr>
                    <td className="px-4 py-2.5">TOTAL</td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                      {formatNumber(profitLoss.byType.reduce((s, r) => s + r.masukKg, 0))}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                      {formatNumber(profitLoss.byType.reduce((s, r) => s + r.terjualKg, 0))}
                    </td>
                    <td className="px-3 py-2.5 text-right text-slate-400">—</td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                      {formatRp(profitLoss.totalHpp)}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                      {formatRp(profitLoss.totalPendapatanPupuk)}
                    </td>
                    <td
                      className={`px-4 py-2.5 text-right font-mono tabular-nums ${
                        profitLoss.labaKotorPupuk >= 0 ? 'text-emerald-700' : 'text-red-700'
                      }`}
                    >
                      {formatRp(profitLoss.labaKotorPupuk)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>

            {/* Summary Laba Rugi Statement */}
            <dl className="space-y-2 rounded-md border border-slate-200 bg-slate-50 p-4 text-xs xl:col-span-4">
              <div className="flex justify-between">
                <dt className="text-slate-600">Pendapatan Penjualan Pupuk</dt>
                <dd className="font-mono tabular-nums text-slate-900">
                  {formatRp(profitLoss.totalPendapatanPupuk)}
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-600">Pendapatan Ops. &amp; Transport</dt>
                <dd className="font-mono tabular-nums text-slate-900">
                  {formatRp(profitLoss.totalPendapatanOps)}
                </dd>
              </div>
              <div className="flex justify-between border-t border-slate-200 pt-2 font-semibold text-slate-900">
                <dt>Total Pendapatan</dt>
                <dd className="font-mono tabular-nums">{formatRp(profitLoss.totalPendapatan)}</dd>
              </div>
              <div className="flex justify-between pt-1">
                <dt className="text-slate-600">(-) HPP Barang Terjual</dt>
                <dd className="font-mono tabular-nums text-red-700">
                  -{formatRp(profitLoss.totalHpp)}
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-600">(-) Biaya Angkut / Bongkar Masuk</dt>
                <dd className="font-mono tabular-nums text-red-700">
                  -{formatRp(profitLoss.totalBiayaAngkutMasuk)}
                </dd>
              </div>
              <div className="flex justify-between border-t border-slate-300 pt-2 text-sm font-bold">
                <dt className="text-slate-900">Laba / (Rugi) Bersih</dt>
                <dd
                  className={`font-mono tabular-nums ${
                    profitLoss.labaRugiBersih >= 0 ? 'text-emerald-800' : 'text-red-700'
                  }`}
                >
                  {formatRp(profitLoss.labaRugiBersih)}
                </dd>
              </div>
              <div className="border-t border-slate-200 pt-2 text-[11px] text-slate-500">
                Total belanja stok masuk periode ini: <span className="font-mono">{formatRp(profitLoss.totalBelanjaStokMasuk)}</span>.
                {selectedWilayah !== 'all' && ' (Biaya angkut masuk distributor hanya dihitung pada filter Semua Wilayah.)'}
              </div>
            </dl>
          </div>
        )}
      </section>

      {/* Monthly Distribution Chart */}
      <section className="rounded-lg border border-slate-200 bg-white p-6">
        <h2 className="font-display text-base font-bold text-slate-900">
          Tren Distribusi Bulanan per Jenis Pupuk
        </h2>
        <p className="text-xs text-slate-500">
          Akumulasi kilogram tersalur setiap bulan pada filter wilayah terpilih
        </p>
        <div className="mt-5 h-[280px] w-full">
          {monthlySeries.length === 0 ? (
            <div className="flex h-full items-center justify-center rounded-md border border-dashed border-slate-200 text-sm text-slate-500">
              Belum ada data transaksi bulanan untuk digambarkan.
            </div>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={monthlySeries} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                <XAxis dataKey="label" tick={{ fontSize: 12, fill: '#475569' }} axisLine={{ stroke: '#cbd5e1' }} tickLine={false} />
                <YAxis tick={{ fontSize: 12, fill: '#475569' }} axisLine={false} tickLine={false} tickFormatter={(v) => formatNumber(v)} />
                <Tooltip
                  formatter={(value: unknown, name: unknown) => [
                    `${formatNumber(Number(value) || 0)} kg`,
                    FERTILIZER_LABELS[name as FertilizerType] || String(name),
                  ]}
                  contentStyle={{
                    backgroundColor: '#ffffff',
                    borderColor: '#cbd5e1',
                    borderRadius: '6px',
                    fontSize: '12px',
                  }}
                />
                <Legend formatter={(v) => FERTILIZER_LABELS[v as FertilizerType] || v} wrapperStyle={{ fontSize: '12px' }} />
                <Bar dataKey="urea" fill={FERTILIZER_COLORS.urea} radius={[2, 2, 0, 0]} />
                <Bar dataKey="npk" fill={FERTILIZER_COLORS.npk} radius={[2, 2, 0, 0]} />
                <Bar dataKey="npk_formula" fill={FERTILIZER_COLORS.npk_formula} radius={[2, 2, 0, 0]} />
                <Bar dataKey="organik" fill={FERTILIZER_COLORS.organik} radius={[2, 2, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          )}
        </div>
      </section>

      {/* Regional Recap */}
      <section className="rounded-lg border border-slate-200 bg-white">
        <div className="border-b border-slate-200 px-6 py-4">
          <h2 className="font-display text-base font-bold text-slate-900">
            Rekapitulasi per Wilayah / Dusun
          </h2>
        </div>
        <div className="overflow-x-auto">
          {regionRows.length === 0 ? (
            <div className="px-6 py-8 text-center text-sm text-slate-500">
              Belum ada data wilayah untuk ditampilkan.
            </div>
          ) : (
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <tr>
                  <th className="px-6 py-3">Wilayah / Dusun</th>
                  <th className="px-3 py-3 text-right">Petani</th>
                  <th className="px-3 py-3 text-right">Kuota Total</th>
                  <th className="px-3 py-3 text-right">Tersalur</th>
                  <th className="px-3 py-3 text-right">Sisa Kuota</th>
                  <th className="px-3 py-3 text-right">%</th>
                  <th className="px-3 py-3 text-right">Ops. Transport</th>
                  <th className="px-6 py-3 text-right">Total Bayar</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {regionRows.map((r) => (
                  <tr key={r.wilayah} className="hover:bg-slate-50">
                    <td className="px-6 py-3 font-semibold text-slate-900">{r.wilayah}</td>
                    <td className="px-3 py-3 text-right font-mono tabular-nums text-slate-700">
                      {r.petani}
                    </td>
                    <td className="px-3 py-3 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                      {formatKg(r.kuotaKg)}
                    </td>
                    <td className="px-3 py-3 text-right font-mono font-medium tabular-nums text-emerald-700 whitespace-nowrap">
                      {formatKg(r.salurKg)}
                    </td>
                    <td className="px-3 py-3 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                      {formatKg(Math.max(0, r.kuotaKg - r.salurKg))}
                    </td>
                    <td className="px-3 py-3 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                      {formatPct(r.salurKg, r.kuotaKg)}
                    </td>
                    <td className="px-3 py-3 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                      {formatRp(r.totalOps)}
                    </td>
                    <td className="px-6 py-3 text-right font-mono font-semibold tabular-nums text-slate-900 whitespace-nowrap">
                      {formatRp(r.totalBayar)}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="border-t-2 border-slate-200 bg-slate-50 text-xs font-bold text-slate-900">
                <tr>
                  <td className="px-6 py-3">TOTAL</td>
                  <td className="px-3 py-3 text-right font-mono tabular-nums">
                    {formatNumber(totalsWilayah.petani)}
                  </td>
                  <td className="px-3 py-3 text-right font-mono tabular-nums whitespace-nowrap">
                    {formatKg(totalsWilayah.kuotaKg)}
                  </td>
                  <td className="px-3 py-3 text-right font-mono tabular-nums text-emerald-800 whitespace-nowrap">
                    {formatKg(totalsWilayah.salurKg)}
                  </td>
                  <td className="px-3 py-3 text-right font-mono tabular-nums whitespace-nowrap">
                    {formatKg(Math.max(0, totalsWilayah.kuotaKg - totalsWilayah.salurKg))}
                  </td>
                  <td className="px-3 py-3 text-right font-mono tabular-nums whitespace-nowrap">
                    {formatPct(totalsWilayah.salurKg, totalsWilayah.kuotaKg)}
                  </td>
                  <td className="px-3 py-3 text-right font-mono tabular-nums whitespace-nowrap">
                    {formatRp(totalsWilayah.totalOps)}
                  </td>
                  <td className="px-6 py-3 text-right font-mono tabular-nums whitespace-nowrap">
                    {formatRp(totalsWilayah.totalBayar)}
                  </td>
                </tr>
              </tfoot>
            </table>
          )}
        </div>
      </section>

      {/* Poktan Recap */}
      <section className="rounded-lg border border-slate-200 bg-white">
        <div className="border-b border-slate-200 px-6 py-4">
          <h2 className="font-display text-base font-bold text-slate-900">
            Rekapitulasi per Kelompok Tani (Poktan)
          </h2>
        </div>
        <div className="overflow-x-auto">
          {poktanRows.length === 0 ? (
            <div className="px-6 py-8 text-center text-sm text-slate-500">
              Belum ada data kelompok tani untuk ditampilkan.
            </div>
          ) : (
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <tr>
                  <th className="px-6 py-3">Kelompok Tani</th>
                  <th className="px-4 py-3">Wilayah</th>
                  <th className="px-3 py-3 text-right">Petani</th>
                  <th className="px-3 py-3 text-right">Kuota Total</th>
                  <th className="px-3 py-3 text-right">Tersalur</th>
                  <th className="px-3 py-3 text-right">Ops. Transport</th>
                  <th className="px-6 py-3 text-right">Total Bayar</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {poktanRows.map((p) => (
                  <tr key={`${p.poktan}_${p.wilayah}`} className="hover:bg-slate-50">
                    <td className="px-6 py-3 font-semibold text-slate-900">{p.poktan}</td>
                    <td className="px-4 py-3 text-slate-600">{p.wilayah}</td>
                    <td className="px-3 py-3 text-right font-mono tabular-nums text-slate-700">
                      {p.petani}
                    </td>
                    <td className="px-3 py-3 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                      {formatKg(p.kuotaKg)}
                    </td>
                    <td className="px-3 py-3 text-right font-mono font-medium tabular-nums text-emerald-700 whitespace-nowrap">
                      {formatKg(p.salurKg)}
                    </td>
                    <td className="px-3 py-3 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                      {formatRp(p.totalOps)}
                    </td>
                    <td className="px-6 py-3 text-right font-mono font-semibold tabular-nums text-slate-900 whitespace-nowrap">
                      {formatRp(p.totalBayar)}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="border-t-2 border-slate-200 bg-slate-50 text-xs font-bold text-slate-900">
                <tr>
                  <td colSpan={2} className="px-6 py-3">TOTAL</td>
                  <td className="px-3 py-3 text-right font-mono tabular-nums">
                    {formatNumber(totalsPoktan.petani)}
                  </td>
                  <td className="px-3 py-3 text-right font-mono tabular-nums whitespace-nowrap">
                    {formatKg(totalsPoktan.kuotaKg)}
                  </td>
                  <td className="px-3 py-3 text-right font-mono tabular-nums text-emerald-800 whitespace-nowrap">
                    {formatKg(totalsPoktan.salurKg)}
                  </td>
                  <td className="px-3 py-3 text-right font-mono tabular-nums whitespace-nowrap">
                    {formatRp(totalsPoktan.totalOps)}
                  </td>
                  <td className="px-6 py-3 text-right font-mono tabular-nums whitespace-nowrap">
                    {formatRp(totalsPoktan.totalBayar)}
                  </td>
                </tr>
              </tfoot>
            </table>
          )}
        </div>
      </section>

      <ReportPreviewModal
        open={showPreviewModal}
        onClose={() => setShowPreviewModal(false)}
        onExportExcel={handleExportExcel}
        data={{
          settings,
          selectedMonth,
          selectedWilayah,
          summary,
          profitLoss,
          regionRows,
          poktanRows,
          distributions: filteredDist,
        }}
      />
    </div>
  );
}
