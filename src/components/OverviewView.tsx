import { useMemo } from 'react';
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
import { ArrowRight, FileUp, PlusCircle, FileSpreadsheet, Database } from 'lucide-react';
import {
  ActiveView,
  AppDataState,
  FERTILIZER_COLORS,
  FERTILIZER_LABELS,
  FertilizerType,
} from '../types/fertilizer';
import {
  formatDateId,
  formatKg,
  formatNumber,
  formatPct,
  formatRp,
  formatShortMonth,
  formatTon,
  getEffectivePriceBreakdown,
  getFarmerTotalQuota,
} from '../utils/format';

interface OverviewViewProps {
  state: AppDataState;
  onNavigate: (view: ActiveView) => void;
  onLoadSimulation: () => void;
}

export function OverviewView({
  state,
  onNavigate,
  onLoadSimulation,
}: OverviewViewProps) {
  const { farmers, distributions, prices, operationalCosts, stockIns } = state;

  const totals = useMemo(() => {
    const kuotaUrea = farmers.reduce((s, f) => s + f.kuotaUreaKg, 0);
    const kuotaNpk = farmers.reduce((s, f) => s + f.kuotaNpkKg, 0);
    const kuotaFormula = farmers.reduce((s, f) => s + f.kuotaNpkFormulaKg, 0);
    const kuotaOrganik = farmers.reduce((s, f) => s + f.kuotaOrganikKg, 0);
    const totalKuota = kuotaUrea + kuotaNpk + kuotaFormula + kuotaOrganik;

    const totalSalur = distributions.reduce((s, d) => s + d.jumlahKg, 0);
    const totalBayar = distributions.reduce((s, d) => s + d.totalBayar, 0);
    const totalHet = distributions.reduce((s, d) => s + d.totalHet, 0);
    const totalOps = distributions.reduce((s, d) => s + d.totalOperasional, 0);
    const totalHemat = distributions.reduce((s, d) => s + d.selisihVsNonSubsidi, 0);
    const sisaKuota = Math.max(0, totalKuota - totalSalur);

    const uniqueRegions = new Set(farmers.map((f) => f.wilayah)).size;

    return {
      totalKuota,
      totalSalur,
      sisaKuota,
      totalBayar,
      totalHet,
      totalOps,
      totalHemat,
      uniqueRegions,
      pctRealisasi: totalKuota > 0 ? (totalSalur / totalKuota) * 100 : 0,
    };
  }, [farmers, distributions]);

  const stockSummary = useMemo(() => {
    const types: FertilizerType[] = ['urea', 'npk', 'npk_formula', 'organik'];
    const masukMap: Record<FertilizerType, number> = {
      urea: 0,
      npk: 0,
      npk_formula: 0,
      organik: 0,
    };
    const keluarMap: Record<FertilizerType, number> = {
      urea: 0,
      npk: 0,
      npk_formula: 0,
      organik: 0,
    };
    let totalBelanjaMasuk = 0;

    for (const sj of stockIns) {
      totalBelanjaMasuk += sj.totalBiayaMasuk;
      for (const item of sj.items) {
        masukMap[item.jenisPupuk] += item.jumlahKg;
      }
    }

    for (const d of distributions) {
      keluarMap[d.jenisPupuk] += d.jumlahKg;
    }

    const byType = types.map((jenis) => ({
      jenis,
      masukKg: masukMap[jenis],
      keluarKg: keluarMap[jenis],
      sisaKg: masukMap[jenis] - keluarMap[jenis],
    }));

    const totalMasuk = byType.reduce((s, r) => s + r.masukKg, 0);
    const totalKeluar = byType.reduce((s, r) => s + r.keluarKg, 0);
    const totalSisa = totalMasuk - totalKeluar;

    return {
      totalMasuk,
      totalKeluar,
      totalSisa,
      totalBelanjaMasuk,
      jumlahSuratJalan: stockIns.length,
      byType,
    };
  }, [stockIns, distributions]);

  const monthlyChartData = useMemo(() => {
    const map = new Map<
      string,
      { bulan: string; label: string; urea: number; npk: number; npk_formula: number; organik: number }
    >();
    for (const d of distributions) {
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
  }, [distributions]);

  const regionChartData = useMemo(() => {
    const map = new Map<string, { wilayah: string; kuota: number; tersalur: number; sisa: number }>();
    for (const f of farmers) {
      const curr = map.get(f.wilayah) || { wilayah: f.wilayah, kuota: 0, tersalur: 0, sisa: 0 };
      curr.kuota += getFarmerTotalQuota(f);
      map.set(f.wilayah, curr);
    }
    for (const d of distributions) {
      const curr = map.get(d.wilayah) || { wilayah: d.wilayah, kuota: 0, tersalur: 0, sisa: 0 };
      curr.tersalur += d.jumlahKg;
      map.set(d.wilayah, curr);
    }
    return Array.from(map.values())
      .map((r) => ({ ...r, sisa: Math.max(0, r.kuota - r.tersalur) }))
      .sort((a, b) => b.kuota - a.kuota)
      .slice(0, 8);
  }, [farmers, distributions]);

  const recentDistributions = useMemo(
    () =>
      [...distributions]
        .sort((a, b) => b.tanggal.localeCompare(a.tanggal) || b.createdAt.localeCompare(a.createdAt))
        .slice(0, 6),
    [distributions]
  );

  const fertilizerTypes: FertilizerType[] = ['urea', 'npk', 'npk_formula', 'organik'];

  const isEmpty = farmers.length === 0 && distributions.length === 0 && stockIns.length === 0;

  if (isEmpty) {
    return (
      <div className="space-y-6">
        <section className="rounded-lg border border-slate-200 bg-white p-8 sm:p-10">
          <div className="max-w-2xl">
            <p className="text-xs font-semibold tracking-wide text-emerald-800">
              Mulai Pencatatan
            </p>
            <h2 className="mt-2 font-display text-2xl font-bold text-slate-900">
              Belum ada data master e-RDKK maupun riwayat penyaluran.
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-slate-600">
              Unggah file PDF e-RDKK untuk membaca kuota petani secara otomatis, impor dari Google Sheets yang sudah ada, atau muat data contoh simulasi untuk mencoba seluruh grafik, perhitungan HET, dan laporan bulanan.
            </p>

            <div className="mt-6 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => onNavigate('erdkk')}
                className="inline-flex items-center gap-2 rounded-md bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-emerald-800 whitespace-nowrap"
              >
                <FileUp className="h-4 w-4" />
                Pilih PDF dari Google Drive
              </button>
              <button
                type="button"
                onClick={() => onNavigate('sheets')}
                className="inline-flex items-center gap-2 rounded-md border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-800 transition-colors hover:bg-slate-50 whitespace-nowrap"
              >
                <FileSpreadsheet className="h-4 w-4 text-emerald-700" />
                Buka Google Sheets
              </button>
              <button
                type="button"
                onClick={onLoadSimulation}
                className="inline-flex items-center gap-2 rounded-md border border-slate-200 bg-slate-50 px-4 py-2.5 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-100 whitespace-nowrap"
              >
                <Database className="h-4 w-4 text-slate-500" />
                Muat Data Contoh Simulasi
              </button>
            </div>
          </div>
        </section>

        {/* Quick Transparent HET Reference */}
        <section className="rounded-lg border border-slate-200 bg-white">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 px-6 py-4">
            <div>
              <h3 className="font-display text-base font-bold text-slate-900">
                Acuan Harga HET &amp; Biaya Operasional Transparan
              </h3>
              <p className="text-xs text-slate-500">
                Nilai referensi pemerintah aktif saat ini — dapat disesuaikan sesuai ketentuan terbaru di menu Harga HET.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('pricing')}
              className="inline-flex items-center gap-1.5 text-sm font-semibold text-emerald-700 hover:text-emerald-800 whitespace-nowrap"
            >
              Atur Harga &amp; Ongkos
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <tr>
                  <th className="px-6 py-3">Jenis Pupuk</th>
                  <th className="px-4 py-3 text-right">HET / kg</th>
                  <th className="px-4 py-3 text-right">Harga Dasar Kios / kg</th>
                  <th className="px-4 py-3 text-right">Ops. Transport (opsional) / zak</th>
                  <th className="px-6 py-3 text-right">Pasar Non-Subsidi / kg</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {fertilizerTypes.map((jenis) => {
                  const bp = getEffectivePriceBreakdown(jenis, prices, operationalCosts);
                  const activeOpPerZak = operationalCosts.reduce(
                    (s, i) => s + (i.aktif ? i.biayaPerZak : 0),
                    0
                  );
                  return (
                    <tr key={jenis} className="hover:bg-slate-50">
                      <td className="px-6 py-3 font-medium text-slate-900">
                        {FERTILIZER_LABELS[jenis]}
                        <span className="ml-2 text-xs text-slate-500">({bp.unitKg} kg/zak)</span>
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-800">
                        {formatRp(bp.hetPerKg)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-800">
                        {formatRp(bp.hargaJualDasarPerKg)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-600">
                        {formatRp(activeOpPerZak)}
                      </td>
                      <td className="px-6 py-3 text-right font-mono tabular-nums text-slate-600">
                        {formatRp(bp.hargaNonSubsidiPerKg)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* KPI Strip — clean responsive hairline dividers for laptop & wide PC */}
      <section className="glass-kpi-strip overflow-hidden rounded-lg border border-slate-200 bg-white">
        <div className="kpi-hairline-grid grid grid-cols-1 gap-px sm:grid-cols-2 xl:grid-cols-4">
          <div className="p-4 sm:p-5">
            <p className="text-xs font-medium text-slate-500">Total Kuota e-RDKK</p>
            <p className="mt-1.5 font-mono text-xl font-semibold tracking-tight text-slate-900 tabular-nums whitespace-nowrap xl:text-2xl">
              {formatKg(totals.totalKuota)}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              {formatTon(totals.totalKuota)} · {farmers.length} petani · {totals.uniqueRegions} wilayah
            </p>
          </div>

          <div className="p-4 sm:p-5">
            <p className="text-xs font-medium text-slate-500">Realisasi Penyaluran</p>
            <p className="mt-1.5 font-mono text-xl font-semibold tracking-tight text-emerald-700 tabular-nums whitespace-nowrap xl:text-2xl">
              {formatKg(totals.totalSalur)}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              {formatPct(totals.totalSalur, totals.totalKuota)} dari kuota · {distributions.length} transaksi
            </p>
          </div>

          <div className="p-4 sm:p-5">
            <p className="text-xs font-medium text-slate-500">Sisa Kuota Tersedia</p>
            <p className="mt-1.5 font-mono text-xl font-semibold tracking-tight text-slate-900 tabular-nums whitespace-nowrap xl:text-2xl">
              {formatKg(totals.sisaKuota)}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              {formatTon(totals.sisaKuota)} siap disalurkan
            </p>
          </div>

          <div className="p-4 sm:p-5">
            <p className="text-xs font-medium text-slate-500">Total Nilai Penyaluran</p>
            <p className="mt-1.5 font-mono text-xl font-semibold tracking-tight text-slate-900 tabular-nums whitespace-nowrap xl:text-2xl">
              {formatRp(totals.totalBayar)}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Ops. angkut {formatRp(totals.totalOps)} · Hemat {formatRp(totals.totalHemat)}
            </p>
          </div>
        </div>
      </section>

      {/* Warehouse Stock Summary from Surat Jalan */}
      <section className="overflow-hidden rounded-lg border border-slate-200 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-3.5 sm:px-6">
          <div>
            <h2 className="font-display text-sm font-bold text-slate-900 sm:text-base">
              Total Barang Masuk &amp; Sisa Stok Gudang (Surat Jalan)
            </h2>
            <p className="text-xs text-slate-500">
              Dihitung dari {stockSummary.jumlahSuratJalan} dokumen Surat Jalan distributor dikurangi realisasi penyaluran
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('stock_in')}
            className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 hover:text-emerald-800 whitespace-nowrap"
          >
            Kelola Barang Masuk
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="kpi-hairline-grid grid grid-cols-1 gap-px sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
          <div className="p-4">
            <p className="text-[11px] font-medium text-slate-500">Total Barang Masuk</p>
            <p className="mt-1 font-mono text-lg font-semibold tabular-nums text-slate-900 whitespace-nowrap">
              {formatKg(stockSummary.totalMasuk)}
            </p>
            <p className="mt-0.5 text-[11px] text-slate-500">
              {formatTon(stockSummary.totalMasuk)}
            </p>
          </div>

          <div className="p-4">
            <p className="text-[11px] font-medium text-slate-500">Total Sisa Barang</p>
            <p
              className={`mt-1 font-mono text-lg font-semibold tabular-nums whitespace-nowrap ${
                stockSummary.totalSisa < 0 ? 'text-red-700' : 'text-emerald-700'
              }`}
            >
              {formatKg(stockSummary.totalSisa)}
            </p>
            <p className="mt-0.5 text-[11px] text-slate-500">
              {stockSummary.totalSisa < 0
                ? 'Defisit (cek Surat Jalan)'
                : `${formatTon(stockSummary.totalSisa)} di gudang`}
            </p>
          </div>

          {stockSummary.byType.map((item) => {
            const pctLeft =
              item.masukKg > 0
                ? Math.max(0, Math.min(100, Math.round((item.sisaKg / item.masukKg) * 100)))
                : 0;
            const barColor =
              item.sisaKg < 0 ? '#dc2626' : FERTILIZER_COLORS[item.jenis] || '#059669';
            return (
              <div key={item.jenis} className="p-4">
                <div className="flex items-center justify-between gap-2">
                  <p className="truncate text-[11px] font-medium text-slate-600">
                    Sisa {FERTILIZER_LABELS[item.jenis]}
                  </p>
                  {item.masukKg > 0 && (
                    <span className="shrink-0 font-mono text-[10px] text-slate-500 tabular-nums">
                      {item.sisaKg < 0 ? 'Defisit' : `${pctLeft}%`}
                    </span>
                  )}
                </div>
                <p
                  className={`mt-1 font-mono text-base font-semibold tabular-nums whitespace-nowrap ${
                    item.sisaKg < 0 ? 'text-red-700' : 'text-slate-900'
                  }`}
                >
                  {formatKg(item.sisaKg)}
                </p>
                <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-200/75">
                  <div
                    className="h-full rounded-full transition-all duration-300"
                    style={{
                      width: `${item.sisaKg < 0 ? 100 : pctLeft}%`,
                      backgroundColor: barColor,
                    }}
                  />
                </div>
                <p className="mt-1.5 truncate font-mono text-[10px] text-slate-500 tabular-nums">
                  Masuk {formatNumber(item.masukKg)} · Keluar {formatNumber(item.keluarKg)}
                </p>
              </div>
            );
          })}
        </div>
      </section>

      {/* Distribution Charts */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 xl:gap-6">
        <section className="rounded-lg border border-slate-200 bg-white p-5 sm:p-6 lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-base font-bold text-slate-900">
                Grafik Distribusi Bulanan
              </h2>
              <p className="text-xs text-slate-500">
                Volume penyaluran pupuk per bulan berdasarkan jenis pupuk (kg)
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('reports')}
              className="text-xs font-semibold text-emerald-700 hover:text-emerald-800 whitespace-nowrap"
            >
              Lihat Laporan Lengkap
            </button>
          </div>
          <div className="mt-4 h-[260px] w-full xl:h-[300px]">
            {monthlyChartData.length === 0 ? (
              <div className="flex h-full items-center justify-center rounded-md border border-dashed border-slate-200 text-sm text-slate-500">
                Belum ada transaksi penyaluran untuk ditampilkan pada grafik bulanan.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={monthlyChartData} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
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
                  <Legend
                    formatter={(v) => FERTILIZER_LABELS[v as FertilizerType] || v}
                    wrapperStyle={{ fontSize: '12px', paddingTop: '8px' }}
                  />
                  <Bar dataKey="urea" stackId="a" fill={FERTILIZER_COLORS.urea} radius={[0, 0, 0, 0]} />
                  <Bar dataKey="npk" stackId="a" fill={FERTILIZER_COLORS.npk} />
                  <Bar dataKey="npk_formula" stackId="a" fill={FERTILIZER_COLORS.npk_formula} />
                  <Bar dataKey="organik" stackId="a" fill={FERTILIZER_COLORS.organik} radius={[3, 3, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </section>

        <section className="rounded-lg border border-slate-200 bg-white p-5 sm:p-6 lg:col-span-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-base font-bold text-slate-900">
                Realisasi per Wilayah
              </h2>
              <p className="text-xs text-slate-500">
                Perbandingan kuota e-RDKK dengan realisasi penyaluran (kg)
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('erdkk')}
              className="text-xs font-semibold text-emerald-700 hover:text-emerald-800 whitespace-nowrap"
            >
              Data e-RDKK
            </button>
          </div>
          <div className="mt-4 h-[260px] w-full xl:h-[300px]">
            {regionChartData.length === 0 ? (
              <div className="flex h-full items-center justify-center rounded-md border border-dashed border-slate-200 text-sm text-slate-500">
                Belum ada data wilayah petani.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={regionChartData}
                  layout="vertical"
                  margin={{ top: 4, right: 16, left: 8, bottom: 0 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" horizontal={false} />
                  <XAxis type="number" tick={{ fontSize: 11, fill: '#475569' }} axisLine={{ stroke: '#cbd5e1' }} tickLine={false} />
                  <YAxis
                    type="category"
                    dataKey="wilayah"
                    width={108}
                    tick={{ fontSize: 11, fill: '#334155' }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    formatter={(value: unknown, name: unknown) => [
                      `${formatNumber(Number(value) || 0)} kg`,
                      name === 'tersalur' ? 'Tersalur' : 'Sisa Kuota',
                    ]}
                    contentStyle={{
                      backgroundColor: '#ffffff',
                      borderColor: '#cbd5e1',
                      borderRadius: '6px',
                      fontSize: '12px',
                    }}
                  />
                  <Legend
                    formatter={(v) => (v === 'tersalur' ? 'Tersalur' : 'Sisa Kuota')}
                    wrapperStyle={{ fontSize: '12px', paddingTop: '8px' }}
                  />
                  <Bar dataKey="tersalur" stackId="r" fill="#15803d" />
                  <Bar dataKey="sisa" stackId="r" fill="#cbd5e1" radius={[0, 3, 3, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </section>
      </div>

      {/* Recent Distributions */}
      <section className="rounded-lg border border-slate-200 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 px-6 py-4">
          <div>
            <h2 className="font-display text-base font-bold text-slate-900">
              Penyaluran Terbaru
            </h2>
            <p className="text-xs text-slate-500">
              Catatan transaksi terakhir beserta selisih transparan terhadap HET
            </p>
          </div>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => onNavigate('distribution')}
              className="inline-flex items-center gap-1.5 rounded-md bg-emerald-700 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-emerald-800 whitespace-nowrap"
            >
              <PlusCircle className="h-3.5 w-3.5" />
              Catat Penyaluran
            </button>
          </div>
        </div>
        <div className="overflow-x-auto">
          {recentDistributions.length === 0 ? (
            <div className="px-6 py-10 text-center text-sm text-slate-500">
              Belum ada penyaluran yang dicatat. Klik &ldquo;Catat Penyaluran&rdquo; untuk memulai transaksi pertama.
            </div>
          ) : (
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <tr>
                  <th className="px-6 py-3">Tanggal / Nota</th>
                  <th className="px-4 py-3">Petani &amp; Wilayah</th>
                  <th className="px-4 py-3">Jenis</th>
                  <th className="px-4 py-3 text-right">Jumlah</th>
                  <th className="px-4 py-3 text-right">Total HET</th>
                  <th className="px-4 py-3 text-right">Ops. Transport</th>
                  <th className="px-6 py-3 text-right">Total Bayar</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {recentDistributions.map((d) => (
                  <tr key={d.id} className="hover:bg-slate-50">
                    <td className="px-6 py-3 whitespace-nowrap">
                      <div className="font-medium text-slate-900">{formatDateId(d.tanggal)}</div>
                      <div className="font-mono text-xs text-slate-500">{d.nomorNota}</div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-medium text-slate-900">{d.farmerNama}</div>
                      <div className="text-xs text-slate-500">
                        {d.poktan} · {d.wilayah}
                      </div>
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap text-slate-700">
                      {FERTILIZER_LABELS[d.jenisPupuk]}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-800 whitespace-nowrap">
                      {formatKg(d.jumlahKg)}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-600 whitespace-nowrap">
                      {formatRp(d.totalHet)}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-600 whitespace-nowrap">
                      {formatRp(d.totalOperasional)}
                    </td>
                    <td className="px-6 py-3 text-right font-mono font-semibold tabular-nums text-slate-900 whitespace-nowrap">
                      {formatRp(d.totalBayar)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </section>
    </div>
  );
}
