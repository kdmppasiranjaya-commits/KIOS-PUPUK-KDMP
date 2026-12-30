import { useMemo, useState } from 'react';
import {
  Plus,
  Trash2,
  Download,
  Search,
  FileText,
  X,
  AlertTriangle,
  Printer,
  FileSpreadsheet,
} from 'lucide-react';
import {
  AppSettings,
  DistributionRecord,
  FERTILIZER_LABELS,
  FERTILIZER_UNITS_KG_PER_ZAK,
  FertilizerType,
  StockInItem,
  StockInRecord,
} from '../types/fertilizer';
import {
  downloadCsv,
  formatDateId,
  formatKg,
  formatNumber,
  formatRp,
  generateId,
} from '../utils/format';
import { ConfirmModal } from './ConfirmModal';
import { NumericInput } from './NumericInput';
import { downloadExcelWorkbook } from '../utils/exportExcel';

interface StockInViewProps {
  settings: AppSettings;
  stockIns: StockInRecord[];
  distributions: DistributionRecord[];
  onAddStockIn: (record: StockInRecord) => void;
  onDeleteStockIn: (id: string) => void;
}

interface DraftItem {
  id: string;
  jenisPupuk: FertilizerType;
  jumlahKg: string;
  hargaBeliPerZak: string; // Harga beli distributor per zak setara 50 kg
}

const DISTRIBUTOR_ZAK_KG = 50;
const DEFAULT_DISTRIBUTOR_PRICE_PER_ZAK: Record<FertilizerType, string> = {
  urea: '107500',
  npk: '110000',
  npk_formula: '157500',
  organik: '36000',
};

const FERTILIZER_TYPES: FertilizerType[] = ['urea', 'npk', 'npk_formula', 'organik'];

function formatZak50(kg: number): string {
  const zak = kg / DISTRIBUTOR_ZAK_KG;
  return `${zak.toLocaleString('id-ID', {
    minimumFractionDigits: Number.isInteger(zak) ? 0 : 1,
    maximumFractionDigits: 1,
  })} zak`;
}

export function StockInView({
  settings,
  stockIns,
  distributions,
  onAddStockIn,
  onDeleteStockIn,
}: StockInViewProps) {
  const [nomorSuratJalan, setNomorSuratJalan] = useState('');
  const [tanggal, setTanggal] = useState(() => new Date().toISOString().slice(0, 10));
  const [distributor, setDistributor] = useState('');
  const [nomorPolisi, setNomorPolisi] = useState('');
  const [namaSopir, setNamaSopir] = useState('');
  const [biayaAngkutMasuk, setBiayaAngkutMasuk] = useState('0');
  const [catatan, setCatatan] = useState('');
  const [items, setItems] = useState<DraftItem[]>([
    {
      id: generateId('si_row'),
      jenisPupuk: 'urea',
      jumlahKg: '1000',
      hargaBeliPerZak: DEFAULT_DISTRIBUTOR_PRICE_PER_ZAK.urea,
    },
  ]);
  const [formError, setFormError] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [filterMonth, setFilterMonth] = useState('all');
  const [detailTarget, setDetailTarget] = useState<StockInRecord | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<StockInRecord | null>(null);

  // Live stock summary & weighted-average purchase cost per fertilizer type
  const stockSummary = useMemo(() => {
    const masuk: Record<FertilizerType, number> = {
      urea: 0,
      npk: 0,
      npk_formula: 0,
      organik: 0,
    };
    const nilaiMasuk: Record<FertilizerType, number> = {
      urea: 0,
      npk: 0,
      npk_formula: 0,
      organik: 0,
    };
    const keluar: Record<FertilizerType, number> = {
      urea: 0,
      npk: 0,
      npk_formula: 0,
      organik: 0,
    };

    for (const s of stockIns) {
      for (const item of s.items) {
        masuk[item.jenisPupuk] += item.jumlahKg;
        nilaiMasuk[item.jenisPupuk] += item.subtotalBeli;
      }
    }
    for (const d of distributions) {
      keluar[d.jenisPupuk] += d.jumlahKg;
    }

    return FERTILIZER_TYPES.map((jenis) => {
      const totalMasuk = masuk[jenis];
      const totalKeluar = keluar[jenis];
      const avgBeliPerKg = totalMasuk > 0 ? Math.round(nilaiMasuk[jenis] / totalMasuk) : 0;
      return {
        jenis,
        totalMasuk,
        totalKeluar,
        stokSisa: totalMasuk - totalKeluar,
        avgBeliPerKg,
      };
    });
  }, [stockIns, distributions]);

  const draftTotals = useMemo(() => {
    let totalKg = 0;
    let totalPembelian = 0;
    for (const row of items) {
      const kg = Math.max(0, Number(row.jumlahKg) || 0);
      const hargaPerZak = Math.max(0, Number(row.hargaBeliPerZak) || 0);
      totalKg += kg;
      totalPembelian += Math.round((kg / DISTRIBUTOR_ZAK_KG) * hargaPerZak);
    }
    const biayaTambahan = Math.max(0, Math.round(Number(biayaAngkutMasuk) || 0));
    return {
      totalKg,
      totalPembelian,
      biayaTambahan,
      totalBiayaMasuk: totalPembelian + biayaTambahan,
    };
  }, [items, biayaAngkutMasuk]);

  const addDraftRow = () => {
    const used = new Set(items.map((r) => r.jenisPupuk));
    const nextType = FERTILIZER_TYPES.find((t) => !used.has(t)) || 'urea';
    setItems((prev) => [
      ...prev,
      {
        id: generateId('si_row'),
        jenisPupuk: nextType,
        jumlahKg: '500',
        hargaBeliPerZak: DEFAULT_DISTRIBUTOR_PRICE_PER_ZAK[nextType],
      },
    ]);
  };

  const updateDraftRow = (id: string, patch: Partial<DraftItem>) => {
    setItems((prev) =>
      prev.map((row) => {
        if (row.id !== id) return row;
        const nextType = patch.jenisPupuk;
        if (nextType && nextType !== row.jenisPupuk && patch.hargaBeliPerZak === undefined) {
          return {
            ...row,
            ...patch,
            hargaBeliPerZak: DEFAULT_DISTRIBUTOR_PRICE_PER_ZAK[nextType],
          };
        }
        return { ...row, ...patch };
      })
    );
  };

  const removeDraftRow = (id: string) => {
    if (items.length <= 1) return;
    setItems((prev) => prev.filter((row) => row.id !== id));
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (!nomorSuratJalan.trim()) {
      setFormError('Nomor surat jalan dari distributor wajib diisi.');
      return;
    }
    if (!distributor.trim()) {
      setFormError('Nama distributor / produsen wajib diisi.');
      return;
    }

    const validItems: StockInItem[] = items
      .map((r) => {
        const kg = Math.max(0, Number(r.jumlahKg) || 0);
        const hargaPerZak = Math.max(0, Math.round(Number(r.hargaBeliPerZak) || 0));
        const hargaPerKg = Math.round(hargaPerZak / DISTRIBUTOR_ZAK_KG);
        return {
          id: generateId('sii'),
          jenisPupuk: r.jenisPupuk,
          jumlahKg: kg,
          hargaBeliPerKg: hargaPerKg,
          subtotalBeli: Math.round((kg / DISTRIBUTOR_ZAK_KG) * hargaPerZak),
        };
      })
      .filter((r) => r.jumlahKg > 0);

    if (validItems.length === 0) {
      setFormError('Masukkan minimal 1 jenis pupuk dengan jumlah lebih dari 0 kg.');
      return;
    }

    const totalKg = validItems.reduce((s, r) => s + r.jumlahKg, 0);
    const totalPembelian = validItems.reduce((s, r) => s + r.subtotalBeli, 0);
    const biayaAngkut = Math.max(0, Math.round(Number(biayaAngkutMasuk) || 0));

    const record: StockInRecord = {
      id: generateId('sj'),
      nomorSuratJalan: nomorSuratJalan.trim(),
      tanggal,
      bulan: tanggal.slice(0, 7),
      distributor: distributor.trim(),
      nomorPolisi: nomorPolisi.trim(),
      namaSopir: namaSopir.trim(),
      items: validItems,
      biayaAngkutBongkarMasuk: biayaAngkut,
      totalKg,
      totalPembelian,
      totalBiayaMasuk: totalPembelian + biayaAngkut,
      catatan: catatan.trim(),
      createdAt: new Date().toISOString(),
    };

    onAddStockIn(record);
    setNomorSuratJalan('');
    setNomorPolisi('');
    setNamaSopir('');
    setBiayaAngkutMasuk('0');
    setCatatan('');
    setDetailTarget(record);
  };

  const monthOptions = useMemo(
    () => Array.from(new Set(stockIns.map((s) => s.bulan))).sort().reverse(),
    [stockIns]
  );

  const filteredStockIns = useMemo(() => {
    const q = search.trim().toLowerCase();
    return [...stockIns]
      .filter((s) => {
        if (filterMonth !== 'all' && s.bulan !== filterMonth) return false;
        if (!q) return true;
        return (
          s.nomorSuratJalan.toLowerCase().includes(q) ||
          s.distributor.toLowerCase().includes(q) ||
          s.namaSopir.toLowerCase().includes(q) ||
          s.nomorPolisi.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => b.tanggal.localeCompare(a.tanggal) || b.createdAt.localeCompare(a.createdAt));
  }, [stockIns, search, filterMonth]);

  const handleExportCsv = () => {
    const rows: Array<Array<string | number>> = [];
    for (const s of filteredStockIns) {
      for (const item of s.items) {
        rows.push([
          s.nomorSuratJalan,
          s.tanggal,
          s.distributor,
          s.nomorPolisi,
          s.namaSopir,
          FERTILIZER_LABELS[item.jenisPupuk],
          item.jumlahKg,
          item.hargaBeliPerKg * DISTRIBUTOR_ZAK_KG,
          item.hargaBeliPerKg,
          item.subtotalBeli,
          s.biayaAngkutBongkarMasuk,
          s.catatan,
        ]);
      }
    }
    const headers = [
      'No Surat Jalan',
      'Tanggal',
      'Distributor',
      'No Polisi',
      'Sopir',
      'Jenis Pupuk',
      'Jumlah (kg)',
      'Harga Beli / Zak 50kg (Rp)',
      'Harga Beli / kg (Rp)',
      'Subtotal Beli (Rp)',
      'Biaya Angkut/Bongkar SJ (Rp)',
      'Catatan',
    ];
    downloadCsv(
      `barang-masuk-surat-jalan-${filterMonth}-${new Date().toISOString().slice(0, 10)}.csv`,
      headers,
      rows
    );
  };

  const handleExportExcel = () => {
    const rows: Array<Array<string | number>> = [];
    for (const s of filteredStockIns) {
      for (const item of s.items) {
        rows.push([
          s.nomorSuratJalan,
          s.tanggal,
          s.distributor,
          s.nomorPolisi,
          s.namaSopir,
          FERTILIZER_LABELS[item.jenisPupuk],
          item.jumlahKg,
          item.hargaBeliPerKg * DISTRIBUTOR_ZAK_KG,
          item.hargaBeliPerKg,
          item.subtotalBeli,
          s.biayaAngkutBongkarMasuk,
          s.catatan,
        ]);
      }
    }
    const totalKg = rows.reduce((acc, r) => acc + (Number(r[6]) || 0), 0);
    const totalBeli = rows.reduce((acc, r) => acc + (Number(r[9]) || 0), 0);
    const totalAngkut = filteredStockIns.reduce((acc, s) => acc + s.biayaAngkutBongkarMasuk, 0);
    downloadExcelWorkbook(
      `barang-masuk-surat-jalan-${filterMonth}-${new Date().toISOString().slice(0, 10)}.xlsx`,
      [
        {
          name: 'Barang Masuk',
          title: `REKAP BARANG MASUK & SURAT JALAN — ${settings.namaKios}`,
          subtitle: `Filter bulan: ${filterMonth === 'all' ? 'Semua Bulan' : filterMonth} · ${filteredStockIns.length} surat jalan`,
          headers: [
            'No Surat Jalan',
            'Tanggal',
            'Distributor',
            'No Polisi',
            'Sopir',
            'Jenis Pupuk',
            'Jumlah (kg)',
            'Harga Beli / Zak 50kg (Rp)',
            'Harga Beli / kg (Rp)',
            'Subtotal Beli (Rp)',
            'Biaya Angkut/Bongkar SJ (Rp)',
            'Catatan',
          ],
          rows,
          summaryRow:
            rows.length > 0
              ? [
                  'TOTAL',
                  '',
                  '',
                  '',
                  '',
                  `${rows.length} item`,
                  totalKg,
                  '',
                  '',
                  totalBeli,
                  totalAngkut,
                  '',
                ]
              : undefined,
          columnFormats: [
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
            'text',
          ],
        },
      ]
    );
  };

  return (
    <div className="space-y-6">
      {/* Live Warehouse Stock Strip */}
      <section className="glass-kpi-strip overflow-hidden rounded-lg border border-slate-200 bg-white">
        <div className="kpi-hairline-grid grid grid-cols-1 gap-px sm:grid-cols-2 xl:grid-cols-4">
          {stockSummary.map((s) => (
            <div key={s.jenis} className="p-4 sm:p-5">
              <p className="text-xs font-medium text-slate-500">
                Stok {FERTILIZER_LABELS[s.jenis]}
              </p>
              <p
                className={`mt-1.5 font-mono text-xl font-semibold tabular-nums whitespace-nowrap xl:text-2xl ${
                  s.stokSisa < 0 ? 'text-red-700' : 'text-slate-900'
                }`}
              >
                {formatKg(s.stokSisa)}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Masuk {formatNumber(s.totalMasuk)} · Keluar {formatNumber(s.totalKeluar)} kg
              </p>
              <p className="mt-0.5 font-mono text-[11px] text-slate-600 tabular-nums">
                {s.avgBeliPerKg > 0
                  ? `HPP rata-rata: ${formatRp(s.avgBeliPerKg * DISTRIBUTOR_ZAK_KG)}/zak`
                  : 'HPP rata-rata: Belum ada data beli'}
              </p>
              {s.avgBeliPerKg > 0 && (
                <p className="font-mono text-[10px] text-slate-400 tabular-nums">
                  Setara {formatRp(s.avgBeliPerKg)}/kg (zak 50 kg)
                </p>
              )}
            </div>
          ))}
        </div>
      </section>

      {/* Form Input Barang Masuk + Surat Jalan */}
      <section className="rounded-lg border border-slate-200 bg-white p-6">
        <div className="border-b border-slate-200 pb-3">
          <h2 className="font-display text-base font-bold text-slate-900">
            Catat Barang Masuk &amp; Surat Jalan Distributor
          </h2>
          <p className="text-xs text-slate-500">
            Catat nomor surat jalan, data armada pengantar, daftar pupuk masuk (bisa beberapa jenis sekaligus), dan harga beli dari distributor sebagai acuan laba rugi bulanan.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-5">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
            <div className="lg:col-span-2">
              <label className="block text-xs font-semibold text-slate-700">
                Nomor Surat Jalan (SJ) *
              </label>
              <input
                type="text"
                required
                value={nomorSuratJalan}
                onChange={(e) => setNomorSuratJalan(e.target.value)}
                placeholder="mis. SJ/DIST/2026/12/0042"
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 font-mono text-sm focus:border-emerald-600 focus:outline-none"
              />
            </div>

            <div className="lg:col-span-2">
              <label className="block text-xs font-semibold text-slate-700">
                Nama Distributor / Produsen *
              </label>
              <input
                type="text"
                required
                value={distributor}
                onChange={(e) => setDistributor(e.target.value)}
                placeholder="mis. PT Pupuk Indonesia / CV Tani Jaya"
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700">Tanggal Terima *</label>
              <input
                type="date"
                required
                value={tanggal}
                onChange={(e) => setTanggal(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 font-mono text-sm focus:border-emerald-600 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700">No. Polisi Armada</label>
              <input
                type="text"
                value={nomorPolisi}
                onChange={(e) => setNomorPolisi(e.target.value)}
                placeholder="mis. F 8421 AB"
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 font-mono text-sm focus:border-emerald-600 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700">Nama Sopir / Pengantar</label>
              <input
                type="text"
                value={namaSopir}
                onChange={(e) => setNamaSopir(e.target.value)}
                placeholder="Nama pengantar"
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700">
                Biaya Angkut / Bongkar Masuk (Rp)
              </label>
              <NumericInput
                value={biayaAngkutMasuk}
                onValueChange={setBiayaAngkutMasuk}
                placeholder="0"
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 font-mono text-sm tabular-nums focus:border-emerald-600 focus:outline-none"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700">Catatan Penerimaan</label>
              <input
                type="text"
                value={catatan}
                onChange={(e) => setCatatan(e.target.value)}
                placeholder="Kondisi karung, selisih timbang, atau termin pembayaran..."
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
              />
            </div>
          </div>

          {/* Multi-item fertilizer lines */}
          <div className="border-t border-slate-200 pt-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-semibold text-slate-800">
                Daftar Pupuk Masuk pada Surat Jalan Ini
              </p>
              <button
                type="button"
                onClick={addDraftRow}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
              >
                <Plus className="h-3.5 w-3.5" />
                Tambah Jenis Pupuk
              </button>
            </div>

            <div className="mt-3 overflow-x-auto rounded-md border border-slate-200">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 font-semibold text-slate-600">
                  <tr>
                    <th className="px-3 py-2.5">Jenis Pupuk</th>
                    <th className="px-2.5 py-2.5 text-right whitespace-nowrap">Jumlah (kg)</th>
                    <th className="px-2.5 py-2.5 text-right whitespace-nowrap">Setara Zak</th>
                    <th className="px-2.5 py-2.5 text-right whitespace-nowrap">
                      Harga Distributor / Zak (50 kg)
                    </th>
                    <th className="px-3 py-2.5 text-right whitespace-nowrap">Subtotal Pembelian</th>
                    <th className="w-10 px-2 py-2.5 text-center">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {items.map((row) => {
                    const kg = Math.max(0, Number(row.jumlahKg) || 0);
                    const hargaPerZak = Math.max(0, Number(row.hargaBeliPerZak) || 0);
                    const hargaPerKg = Math.round(hargaPerZak / DISTRIBUTOR_ZAK_KG);
                    const subtotal = Math.round((kg / DISTRIBUTOR_ZAK_KG) * hargaPerZak);
                    return (
                      <tr key={row.id}>
                        <td className="px-3 py-2">
                          <select
                            value={row.jenisPupuk}
                            onChange={(e) =>
                              updateDraftRow(row.id, {
                                jenisPupuk: e.target.value as FertilizerType,
                              })
                            }
                            className="w-full min-w-[155px] rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs focus:border-emerald-600 focus:outline-none"
                          >
                            {FERTILIZER_TYPES.map((t) => (
                              <option key={t} value={t}>
                                {FERTILIZER_LABELS[t]} ({FERTILIZER_UNITS_KG_PER_ZAK[t]} kg/zak)
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="px-2.5 py-2 text-right">
                          <NumericInput
                            value={row.jumlahKg}
                            onValueChange={(val) =>
                              updateDraftRow(row.id, { jumlahKg: val })
                            }
                            placeholder="0"
                            className="w-full min-w-[84px] max-w-[116px] rounded border border-slate-300 px-2 py-1.5 text-right font-mono text-xs tabular-nums focus:border-emerald-600 focus:outline-none"
                          />
                        </td>
                        <td className="px-2.5 py-2 text-right font-mono tabular-nums text-slate-600 whitespace-nowrap">
                          <div>{formatZak50(kg)}</div>
                          <div className="text-[10px] text-slate-400">per 50 kg</div>
                        </td>
                        <td className="px-2.5 py-2 text-right">
                          <NumericInput
                            value={row.hargaBeliPerZak}
                            onValueChange={(val) =>
                              updateDraftRow(row.id, { hargaBeliPerZak: val })
                            }
                            placeholder="0"
                            className="w-full min-w-[96px] max-w-[132px] rounded border border-slate-300 px-2 py-1.5 text-right font-mono text-xs tabular-nums focus:border-emerald-600 focus:outline-none"
                          />
                          <div className="mt-0.5 font-mono text-[10px] text-slate-500 tabular-nums whitespace-nowrap">
                            ≈ {formatRp(hargaPerKg)}/kg
                          </div>
                        </td>
                        <td className="px-3 py-2 text-right font-mono font-semibold tabular-nums text-slate-900 whitespace-nowrap">
                          {formatRp(subtotal)}
                        </td>
                        <td className="px-2 py-2 text-center">
                          <button
                            type="button"
                            disabled={items.length <= 1}
                            onClick={() => removeDraftRow(row.id)}
                            className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-700 disabled:opacity-30"
                            aria-label="Hapus baris pupuk"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {formError && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800"
            >
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{formError}</span>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-4 border-t border-slate-200 pt-4">
            <div className="flex flex-wrap items-center gap-x-6 gap-y-1 text-sm">
              <span className="text-slate-600">
                Total Volume:{' '}
                <strong className="font-mono tabular-nums text-slate-900">
                  {formatKg(draftTotals.totalKg)}
                </strong>
              </span>
              <span className="text-slate-600">
                Pembelian Pupuk:{' '}
                <strong className="font-mono tabular-nums text-slate-900">
                  {formatRp(draftTotals.totalPembelian)}
                </strong>
              </span>
              <span className="text-slate-600">
                Total Modal Masuk:{' '}
                <strong className="font-mono tabular-nums text-emerald-800">
                  {formatRp(draftTotals.totalBiayaMasuk)}
                </strong>
              </span>
            </div>

            <button
              type="submit"
              className="rounded-md bg-emerald-700 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-emerald-800 whitespace-nowrap"
            >
              Simpan Surat Jalan
            </button>
          </div>
        </form>
      </section>

      {/* Riwayat Surat Jalan */}
      <section className="rounded-lg border border-slate-200 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-6 py-4">
          <div>
            <h2 className="font-display text-base font-bold text-slate-900">
              Riwayat Surat Jalan &amp; Barang Masuk
            </h2>
            <p className="text-xs text-slate-500">
              {filteredStockIns.length} dokumen penerimaan tercatat
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 sm:flex-none">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari no. SJ / distributor..."
                className="w-full rounded-md border border-slate-300 py-1.5 pr-2.5 pl-8 text-xs focus:border-emerald-600 focus:outline-none sm:w-52"
              />
            </div>
            <select
              value={filterMonth}
              onChange={(e) => setFilterMonth(e.target.value)}
              aria-label="Filter bulan surat jalan"
              className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-700 focus:border-emerald-600 focus:outline-none"
            >
              <option value="all">Semua Bulan</option>
              {monthOptions.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={handleExportCsv}
              disabled={filteredStockIns.length === 0}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5" />
              Unduh CSV
            </button>
            <button
              type="button"
              onClick={handleExportExcel}
              disabled={filteredStockIns.length === 0}
              className="inline-flex items-center gap-1.5 rounded-md border border-emerald-600 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-50 whitespace-nowrap"
            >
              <FileSpreadsheet className="h-3.5 w-3.5" />
              Excel
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          {filteredStockIns.length === 0 ? (
            <div className="px-6 py-10 text-center text-sm text-slate-500">
              Belum ada surat jalan barang masuk tercatat. Tambahkan penerimaan pertama di formulir atas agar perhitungan laba rugi bulanan aktif.
            </div>
          ) : (
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <tr>
                  <th className="px-6 py-3">Tanggal / No. SJ</th>
                  <th className="px-4 py-3">Distributor / Armada</th>
                  <th className="px-4 py-3">Rincian Pupuk</th>
                  <th className="px-4 py-3 text-right">Total Kg</th>
                  <th className="px-4 py-3 text-right">Harga Beli</th>
                  <th className="px-4 py-3 text-right">Biaya Angkut</th>
                  <th className="px-4 py-3 text-right">Total Modal</th>
                  <th className="px-6 py-3 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredStockIns.map((s) => (
                  <tr key={s.id} className="hover:bg-slate-50">
                    <td className="px-6 py-3 whitespace-nowrap">
                      <div className="font-medium text-slate-900">{formatDateId(s.tanggal)}</div>
                      <div className="font-mono text-xs text-slate-500">{s.nomorSuratJalan}</div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-medium text-slate-900">{s.distributor}</div>
                      <div className="text-xs text-slate-500">
                        {[s.nomorPolisi, s.namaSopir].filter(Boolean).join(' · ') || 'Armada distributor'}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-700">
                      {s.items
                        .map((i) => `${FERTILIZER_LABELS[i.jenisPupuk]} ${formatNumber(i.jumlahKg)} kg`)
                        .join(' · ')}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-800 whitespace-nowrap">
                      {formatKg(s.totalKg)}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                      {formatRp(s.totalPembelian)}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-600 whitespace-nowrap">
                      {formatRp(s.biayaAngkutBongkarMasuk)}
                    </td>
                    <td className="px-4 py-3 text-right font-mono font-semibold tabular-nums text-slate-900 whitespace-nowrap">
                      {formatRp(s.totalBiayaMasuk)}
                    </td>
                    <td className="px-6 py-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => setDetailTarget(s)}
                          className="rounded-md p-1.5 text-slate-500 hover:bg-emerald-50 hover:text-emerald-700"
                          aria-label="Lihat detail surat jalan"
                        >
                          <FileText className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(s)}
                          className="rounded-md p-1.5 text-slate-500 hover:bg-red-50 hover:text-red-700"
                          aria-label="Hapus surat jalan"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </section>

      {/* Detail / Printable Surat Jalan Modal (Desktop / Laptop Friendly) */}
      {detailTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-[1px]"
          role="dialog"
          aria-modal="true"
        >
          <div className="print-full flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-lg border border-slate-200 bg-white shadow-xl xl:max-w-4xl">
            <div className="no-print flex shrink-0 items-center justify-between border-b border-slate-200 bg-slate-50 px-6 py-3">
              <div>
                <span className="text-xs font-semibold text-slate-700">
                  Arsip Penerimaan Surat Jalan
                </span>
                <span className="ml-2 font-mono text-xs text-slate-500">
                  {detailTarget.nomorSuratJalan}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setDetailTarget(null)}
                className="rounded-md p-1.5 text-slate-500 hover:bg-slate-200/70 hover:text-slate-800"
                aria-label="Tutup"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="overflow-y-auto px-6 py-5 print:overflow-visible print:px-0 print:py-0">
              <div className="flex flex-wrap items-start justify-between gap-4 border-b-2 border-slate-900 pb-4">
                <div>
                  <h3 className="font-display text-xl font-bold text-slate-900">
                    Bukti Barang Masuk — {settings.namaKios}
                  </h3>
                  <p className="mt-0.5 text-xs text-slate-600">
                    Desa {settings.desa || '-'}
                    {settings.kecamatan ? ` · Kec. ${settings.kecamatan}` : ''}
                    {settings.kabupaten ? ` · ${settings.kabupaten}` : ''}
                  </p>
                </div>
                <div className="text-left sm:text-right">
                  <p className="text-xs font-bold tracking-wide text-emerald-800 uppercase">
                    Surat Jalan Distributor
                  </p>
                  <p className="mt-0.5 font-mono text-sm font-semibold text-slate-900">
                    {detailTarget.nomorSuratJalan}
                  </p>
                  <p className="text-xs text-slate-600">{formatDateId(detailTarget.tanggal)}</p>
                </div>
              </div>

              <dl className="mt-4 grid grid-cols-2 gap-x-6 gap-y-2.5 rounded-md border border-slate-200 bg-slate-50 px-4 py-3 text-xs sm:grid-cols-4">
                <div>
                  <dt className="text-slate-500">Tanggal Terima</dt>
                  <dd className="mt-0.5 font-semibold text-slate-900">
                    {formatDateId(detailTarget.tanggal)}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500">Distributor</dt>
                  <dd className="mt-0.5 font-semibold text-slate-900">
                    {detailTarget.distributor}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500">No. Polisi</dt>
                  <dd className="mt-0.5 font-mono text-slate-800">
                    {detailTarget.nomorPolisi || '-'}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500">Sopir / Pengantar</dt>
                  <dd className="mt-0.5 text-slate-800">{detailTarget.namaSopir || '-'}</dd>
                </div>
              </dl>

              <div className="mt-4 overflow-x-auto rounded-md border border-slate-200">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 font-semibold text-slate-600">
                    <tr>
                      <th className="px-3.5 py-2.5">Jenis Pupuk</th>
                      <th className="px-3 py-2.5 text-right">Volume</th>
                      <th className="px-3 py-2.5 text-right">Harga Beli / Zak (50 kg)</th>
                      <th className="px-3 py-2.5 text-right">Setara / kg</th>
                      <th className="px-3.5 py-2.5 text-right">Subtotal</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {detailTarget.items.map((i) => (
                      <tr key={i.id}>
                        <td className="px-3.5 py-2.5 font-semibold text-slate-900">
                          {FERTILIZER_LABELS[i.jenisPupuk]}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                          {formatKg(i.jumlahKg)}
                          <span className="ml-1 text-[10px] text-slate-500">
                            ({formatZak50(i.jumlahKg)})
                          </span>
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                          {formatRp(i.hargaBeliPerKg * DISTRIBUTOR_ZAK_KG)}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-500 whitespace-nowrap">
                          {formatRp(i.hargaBeliPerKg)}
                        </td>
                        <td className="px-3.5 py-2.5 text-right font-mono font-semibold tabular-nums whitespace-nowrap">
                          {formatRp(i.subtotalBeli)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="mt-4 grid grid-cols-1 gap-5 sm:grid-cols-12">
                <div className="sm:col-span-7">
                  {detailTarget.catatan && (
                    <p className="text-xs text-slate-700">
                      <span className="font-semibold text-slate-800">Catatan:</span>{' '}
                      {detailTarget.catatan}
                    </p>
                  )}
                  <p className="mt-1 text-[11px] leading-relaxed text-slate-500">
                    Harga beli distributor dicatat per zak setara 50 kg sebagai dasar perhitungan HPP rata-rata dan laporan laba rugi bulanan kios.
                  </p>
                </div>

                <dl className="space-y-1.5 rounded-md border border-slate-200 bg-slate-50 p-4 text-xs sm:col-span-5">
                  <div className="flex justify-between">
                    <dt className="text-slate-600">Total Pembelian Pupuk</dt>
                    <dd className="font-mono tabular-nums">
                      {formatRp(detailTarget.totalPembelian)}
                    </dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-slate-600">Biaya Angkut / Bongkar Masuk</dt>
                    <dd className="font-mono tabular-nums">
                      {formatRp(detailTarget.biayaAngkutBongkarMasuk)}
                    </dd>
                  </div>
                  <div className="flex justify-between border-t border-slate-300 pt-2 text-sm font-bold text-slate-900">
                    <dt>Total Modal Barang Masuk</dt>
                    <dd className="font-mono tabular-nums text-emerald-800">
                      {formatRp(detailTarget.totalBiayaMasuk)}
                    </dd>
                  </div>
                </dl>
              </div>
            </div>

            <div className="no-print flex shrink-0 items-center justify-end gap-2 border-t border-slate-200 bg-slate-50 px-6 py-3">
              <button
                type="button"
                onClick={() => setDetailTarget(null)}
                className="rounded-md border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100"
              >
                Tutup
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 rounded-md bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800"
              >
                <Printer className="h-3.5 w-3.5" />
                Cetak Arsip SJ
              </button>
            </div>
          </div>
        </div>
      )}

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Hapus Surat Jalan Barang Masuk?"
        description={
          deleteTarget
            ? `Surat jalan ${deleteTarget.nomorSuratJalan} dari ${deleteTarget.distributor} (${formatKg(deleteTarget.totalKg)}) akan dihapus dan mempengaruhi stok serta perhitungan HPP laba rugi.`
            : ''
        }
        confirmLabel="Hapus Surat Jalan"
        variant="danger"
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget) onDeleteStockIn(deleteTarget.id);
          setDeleteTarget(null);
        }}
      />
    </div>
  );
}
