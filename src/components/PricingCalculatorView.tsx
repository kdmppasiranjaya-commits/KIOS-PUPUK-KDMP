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
import { Plus, Trash2, Calculator, RotateCcw } from 'lucide-react';
import {
  CommodityDosageNorm,
  FarmerQuota,
  FERTILIZER_LABELS,
  FERTILIZER_UNITS_KG_PER_ZAK,
  FertilizerType,
  OperationalCostItem,
  PriceConfigMap,
} from '../types/fertilizer';
import { DEFAULT_PRICES } from '../data/defaults';
import {
  formatNumber,
  formatRp,
  generateId,
  getActiveOperationalPerZak,
  getEffectivePriceBreakdown,
} from '../utils/format';
import { NumericInput } from './NumericInput';

interface PricingCalculatorViewProps {
  farmers: FarmerQuota[];
  prices: PriceConfigMap;
  operationalCosts: OperationalCostItem[];
  dosageNorms: CommodityDosageNorm[];
  onUpdatePrices: (prices: PriceConfigMap) => void;
  onUpdateOperationalCosts: (items: OperationalCostItem[]) => void;
}

export function PricingCalculatorView({
  farmers,
  prices,
  operationalCosts,
  dosageNorms,
  onUpdatePrices,
  onUpdateOperationalCosts,
}: PricingCalculatorViewProps) {
  // Operational Cost Add Form
  const [newCostName, setNewCostName] = useState('');
  const [newCostCategory, setNewCostCategory] = useState<OperationalCostItem['kategori']>('transportasi');
  const [newCostAmount, setNewCostAmount] = useState('2500');
  const [newCostDesc, setNewCostDesc] = useState('');

  // Real Fertilizer Need Calculator State
  const [selectedFarmerId, setSelectedFarmerId] = useState('');
  const [selectedNormId, setSelectedNormId] = useState(dosageNorms[0]?.id || 'norm_padi');
  const [luasHa, setLuasHa] = useState('1');
  const [musimTanam, setMusimTanam] = useState('2');
  const [manualSubsidyUrea, setManualSubsidyUrea] = useState('250');
  const [manualSubsidyNpk, setManualSubsidyNpk] = useState('300');
  const [manualSubsidyFormula, setManualSubsidyFormula] = useState('0');
  const [manualSubsidyOrganik, setManualSubsidyOrganik] = useState('500');
  const [includeOpsInCalc, setIncludeOpsInCalc] = useState(true);

  const types: FertilizerType[] = ['urea', 'npk', 'npk_formula', 'organik'];
  const activeOpPerZak = useMemo(
    () => getActiveOperationalPerZak(operationalCosts),
    [operationalCosts]
  );

  const selectedNorm = useMemo(
    () => dosageNorms.find((n) => n.id === selectedNormId) || dosageNorms[0],
    [dosageNorms, selectedNormId]
  );

  const linkedFarmer = useMemo(
    () => farmers.find((f) => f.id === selectedFarmerId) || null,
    [farmers, selectedFarmerId]
  );

  const handleSelectFarmer = (id: string) => {
    setSelectedFarmerId(id);
    const f = farmers.find((x) => x.id === id);
    if (!f) return;
    setLuasHa(String(f.luasHa || 1));
    setManualSubsidyUrea(String(f.kuotaUreaKg));
    setManualSubsidyNpk(String(f.kuotaNpkKg));
    setManualSubsidyFormula(String(f.kuotaNpkFormulaKg));
    setManualSubsidyOrganik(String(f.kuotaOrganikKg));
    const matchedNorm = dosageNorms.find(
      (n) => n.komoditas.toLowerCase() === f.komoditas.toLowerCase()
    );
    if (matchedNorm) setSelectedNormId(matchedNorm.id);
  };

  const realCalc = useMemo(() => {
    const ha = Math.max(0, Number(luasHa) || 0);
    const mt = Math.max(1, Number(musimTanam) || 1);

    const rows = types.map((jenis) => {
      const unitKg = FERTILIZER_UNITS_KG_PER_ZAK[jenis];
      const dosePerHa =
        jenis === 'urea'
          ? selectedNorm.ureaKgPerHa
          : jenis === 'npk'
            ? selectedNorm.npkKgPerHa
            : jenis === 'npk_formula'
              ? selectedNorm.npkFormulaKgPerHa
              : selectedNorm.organikKgPerHa;

      const kebutuhanRiilKg = Math.round(ha * dosePerHa * mt);
      const kuotaSubsidiKg = Math.max(
        0,
        Math.round(
          Number(
            jenis === 'urea'
              ? manualSubsidyUrea
              : jenis === 'npk'
                ? manualSubsidyNpk
                : jenis === 'npk_formula'
                  ? manualSubsidyFormula
                  : manualSubsidyOrganik
          ) || 0
        )
      );

      const tercukupiSubsidiKg = Math.min(kebutuhanRiilKg, kuotaSubsidiKg);
      const kurangNonSubsidiKg = Math.max(0, kebutuhanRiilKg - kuotaSubsidiKg);

      const bp = getEffectivePriceBreakdown(jenis, prices, operationalCosts);
      const opPerKg = includeOpsInCalc ? Math.round(activeOpPerZak / unitKg) : 0;
      const hargaKiosPerKg = bp.hargaJualDasarPerKg + opPerKg;

      const biayaFullHet = kebutuhanRiilKg * bp.hetPerKg;
      const biayaRealisasiCampuran =
        tercukupiSubsidiKg * hargaKiosPerKg + kurangNonSubsidiKg * bp.hargaNonSubsidiPerKg;
      const biayaFullNonSubsidi = kebutuhanRiilKg * bp.hargaNonSubsidiPerKg;
      const selisihVsFullHet = biayaRealisasiCampuran - biayaFullHet;
      const hematVsNonSubsidi = biayaFullNonSubsidi - biayaRealisasiCampuran;

      return {
        jenis,
        label: FERTILIZER_LABELS[jenis],
        unitKg,
        dosePerHa,
        kebutuhanRiilKg,
        kuotaSubsidiKg,
        tercukupiSubsidiKg,
        kurangNonSubsidiKg,
        biayaFullHet,
        biayaRealisasiCampuran,
        biayaFullNonSubsidi,
        selisihVsFullHet,
        hematVsNonSubsidi,
      };
    });

    const totals = rows.reduce(
      (acc, r) => ({
        kebutuhanRiilKg: acc.kebutuhanRiilKg + r.kebutuhanRiilKg,
        tercukupiSubsidiKg: acc.tercukupiSubsidiKg + r.tercukupiSubsidiKg,
        kurangNonSubsidiKg: acc.kurangNonSubsidiKg + r.kurangNonSubsidiKg,
        biayaFullHet: acc.biayaFullHet + r.biayaFullHet,
        biayaRealisasiCampuran: acc.biayaRealisasiCampuran + r.biayaRealisasiCampuran,
        biayaFullNonSubsidi: acc.biayaFullNonSubsidi + r.biayaFullNonSubsidi,
        selisihVsFullHet: acc.selisihVsFullHet + r.selisihVsFullHet,
        hematVsNonSubsidi: acc.hematVsNonSubsidi + r.hematVsNonSubsidi,
      }),
      {
        kebutuhanRiilKg: 0,
        tercukupiSubsidiKg: 0,
        kurangNonSubsidiKg: 0,
        biayaFullHet: 0,
        biayaRealisasiCampuran: 0,
        biayaFullNonSubsidi: 0,
        selisihVsFullHet: 0,
        hematVsNonSubsidi: 0,
      }
    );

    const chartData = [
      {
        skema: 'Full HET',
        biaya: Math.round(totals.biayaFullHet),
      },
      {
        skema: 'Realistis (Subsidi + Kurang)',
        biaya: Math.round(totals.biayaRealisasiCampuran),
      },
      {
        skema: 'Full Non-Subsidi',
        biaya: Math.round(totals.biayaFullNonSubsidi),
      },
    ];

    return { rows, totals, chartData };
  }, [
    selectedNorm,
    luasHa,
    musimTanam,
    manualSubsidyUrea,
    manualSubsidyNpk,
    manualSubsidyFormula,
    manualSubsidyOrganik,
    prices,
    operationalCosts,
    includeOpsInCalc,
    activeOpPerZak,
  ]);

  const handlePriceField = (
    jenis: FertilizerType,
    field: 'hetPerKg' | 'hargaJualDasarPerKg' | 'hargaNonSubsidiPerKg' | 'dasarHukum' | 'terapkanBiayaOperasional',
    value: number | string | boolean
  ) => {
    onUpdatePrices({
      ...prices,
      [jenis]: {
        ...prices[jenis],
        [field]: value,
      },
    });
  };

  const handleAddCostItem = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCostName.trim()) return;
    onUpdateOperationalCosts([
      ...operationalCosts,
      {
        id: generateId('op'),
        nama: newCostName.trim(),
        kategori: newCostCategory,
        biayaPerZak: Math.max(0, Math.round(Number(newCostAmount) || 0)),
        aktif: true,
        keterangan: newCostDesc.trim() || 'Komponen biaya operasional terbuka',
      },
    ]);
    setNewCostName('');
    setNewCostAmount('0');
    setNewCostDesc('');
  };

  const handleUpdateCostItem = (id: string, patch: Partial<OperationalCostItem>) => {
    onUpdateOperationalCosts(
      operationalCosts.map((item) => (item.id === id ? { ...item, ...patch } : item))
    );
  };

  const handleDeleteCostItem = (id: string) => {
    onUpdateOperationalCosts(operationalCosts.filter((item) => item.id !== id));
  };

  return (
    <div className="space-y-6">
      {/* 1. HET & Adjustable Selling Price */}
      <section className="rounded-lg border border-slate-200 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-6 py-4">
          <div>
            <h2 className="font-display text-base font-bold text-slate-900">
              Data Harga HET &amp; Penyesuaian Harga Jual Kios
            </h2>
            <p className="text-xs text-slate-500">
              Sesuaikan HET, harga jual dasar sesuai ketentuan terbaru pemerintah, serta harga pasar non-subsidi pembanding.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onUpdatePrices(DEFAULT_PRICES)}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset ke HET Referensi
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
              <tr>
                <th className="px-4 py-3 lg:px-5">Jenis Pupuk</th>
                <th className="px-2.5 py-3 text-right whitespace-nowrap">HET Resmi / kg</th>
                <th className="px-2.5 py-3 text-right whitespace-nowrap">Harga Dasar / kg</th>
                <th className="px-2.5 py-3 text-right whitespace-nowrap">Non-Subsidi / kg</th>
                <th className="px-2.5 py-3 text-center whitespace-nowrap">Otomatis +Ops</th>
                <th className="px-3 py-3 text-right whitespace-nowrap">Harga Akhir / zak</th>
                <th className="px-4 py-3 text-right whitespace-nowrap lg:px-5">Selisih vs HET / kg</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {types.map((jenis) => {
                const cfg = prices[jenis];
                const bp = getEffectivePriceBreakdown(jenis, prices, operationalCosts);
                return (
                  <tr key={jenis} className="hover:bg-slate-50">
                    <td className="px-4 py-3 lg:px-5">
                      <div className="font-semibold text-slate-900">{FERTILIZER_LABELS[jenis]}</div>
                      <input
                        type="text"
                        value={cfg.dasarHukum}
                        onChange={(e) => handlePriceField(jenis, 'dasarHukum', e.target.value)}
                        className="mt-1 w-full min-w-[140px] border-b border-transparent bg-transparent text-xs text-slate-500 focus:border-slate-300 focus:outline-none"
                        aria-label={`Dasar hukum ${FERTILIZER_LABELS[jenis]}`}
                      />
                    </td>
                    <td className="px-2.5 py-3 text-right">
                      <NumericInput
                        value={cfg.hetPerKg}
                        onValueChange={(val) =>
                          handlePriceField(jenis, 'hetPerKg', Math.max(0, Number(val) || 0))
                        }
                        className="w-24 rounded border border-slate-300 px-2 py-1 text-right font-mono text-xs tabular-nums focus:border-emerald-600 focus:outline-none"
                      />
                    </td>
                    <td className="px-2.5 py-3 text-right">
                      <NumericInput
                        value={cfg.hargaJualDasarPerKg}
                        onValueChange={(val) =>
                          handlePriceField(
                            jenis,
                            'hargaJualDasarPerKg',
                            Math.max(0, Number(val) || 0)
                          )
                        }
                        className="w-24 rounded border border-slate-300 px-2 py-1 text-right font-mono text-xs tabular-nums focus:border-emerald-600 focus:outline-none"
                      />
                    </td>
                    <td className="px-2.5 py-3 text-right">
                      <NumericInput
                        value={cfg.hargaNonSubsidiPerKg}
                        onValueChange={(val) =>
                          handlePriceField(
                            jenis,
                            'hargaNonSubsidiPerKg',
                            Math.max(0, Number(val) || 0)
                          )
                        }
                        className="w-24 rounded border border-slate-300 px-2 py-1 text-right font-mono text-xs tabular-nums focus:border-emerald-600 focus:outline-none"
                      />
                    </td>
                    <td className="px-2.5 py-3 text-center">
                      <input
                        type="checkbox"
                        checked={cfg.terapkanBiayaOperasional}
                        onChange={(e) =>
                          handlePriceField(jenis, 'terapkanBiayaOperasional', e.target.checked)
                        }
                        className="h-4 w-4 rounded border-slate-300 accent-emerald-700"
                        aria-label={`Terapkan biaya operasional untuk ${FERTILIZER_LABELS[jenis]}`}
                      />
                    </td>
                    <td className="px-3 py-3 text-right font-mono font-semibold tabular-nums text-slate-900 whitespace-nowrap">
                      {formatRp(bp.hargaBayarPerZak)}
                      <div className="text-[11px] font-normal text-slate-500">
                        {formatRp(bp.hargaBayarPerKg)}/kg · {bp.unitKg} kg/zak
                      </div>
                    </td>
                    <td
                      className={`px-4 py-3 text-right font-mono font-semibold tabular-nums whitespace-nowrap lg:px-5 ${
                        bp.selisihVsHetPerKg > 0
                          ? 'text-amber-700'
                          : bp.selisihVsHetPerKg < 0
                            ? 'text-emerald-700'
                            : 'text-slate-700'
                      }`}
                    >
                      {bp.selisihVsHetPerKg > 0 ? '+' : ''}
                      {formatRp(bp.selisihVsHetPerKg)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* 2. Transparent Operational & Transport Costs */}
      <section className="rounded-lg border border-slate-200 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-6 py-4">
          <div>
            <h2 className="font-display text-base font-bold text-slate-900">
              Rincian Biaya Operasional Tambahan &amp; Transportasi Transparan
            </h2>
            <p className="text-xs text-slate-500">
              Seluruh komponen biaya dapat dilihat secara terbuka oleh petani, Poktan, PPL, dan pihak terkait.
            </p>
          </div>
          <div className="text-right">
            <div className="text-[11px] text-slate-500">Total Komponen Aktif / zak</div>
            <div className="font-mono text-lg font-bold tabular-nums text-slate-900">
              {formatRp(activeOpPerZak)}
            </div>
            <div className="font-mono text-[11px] text-slate-500 tabular-nums">
              ≈ {formatRp(Math.round(activeOpPerZak / 50))}/kg (50 kg) · {formatRp(Math.round(activeOpPerZak / 40))}/kg (40 kg)
            </div>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
              <tr>
                <th className="px-6 py-2.5">Aktif</th>
                <th className="px-3 py-2.5">Komponen Biaya</th>
                <th className="px-3 py-2.5">Kategori</th>
                <th className="px-3 py-2.5 text-right">Biaya / Zak (Rp)</th>
                <th className="px-3 py-2.5">Keterangan Transparansi</th>
                <th className="px-6 py-2.5 text-right">Hapus</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {operationalCosts.map((item) => (
                <tr key={item.id} className="hover:bg-slate-50">
                  <td className="px-6 py-3">
                    <input
                      type="checkbox"
                      checked={item.aktif}
                      onChange={(e) => handleUpdateCostItem(item.id, { aktif: e.target.checked })}
                      className="h-4 w-4 rounded border-slate-300 accent-emerald-700"
                    />
                  </td>
                  <td className="px-3 py-3 font-medium text-slate-900">{item.nama}</td>
                  <td className="px-3 py-3 text-xs capitalize text-slate-600">
                    {item.kategori.replace('_', ' ')}
                  </td>
                  <td className="px-3 py-3 text-right">
                    <NumericInput
                      value={item.biayaPerZak}
                      onValueChange={(val) =>
                        handleUpdateCostItem(item.id, {
                          biayaPerZak: Math.max(0, Math.round(Number(val) || 0)),
                        })
                      }
                      className="w-28 rounded border border-slate-300 px-2 py-1 text-right font-mono text-xs tabular-nums focus:border-emerald-600 focus:outline-none"
                    />
                  </td>
                  <td className="px-3 py-3 text-xs text-slate-600">{item.keterangan}</td>
                  <td className="px-6 py-3 text-right">
                    <button
                      type="button"
                      onClick={() => handleDeleteCostItem(item.id)}
                      className="rounded p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-700"
                      aria-label={`Hapus ${item.nama}`}
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <form
          onSubmit={handleAddCostItem}
          className="grid grid-cols-1 gap-3 border-t border-slate-200 bg-slate-50 p-4 sm:grid-cols-2 sm:p-5 lg:grid-cols-12 lg:items-end"
        >
          <div className="sm:col-span-2 lg:col-span-4">
            <label className="block text-xs font-semibold text-slate-700">Tambah Komponen Biaya</label>
            <input
              type="text"
              value={newCostName}
              onChange={(e) => setNewCostName(e.target.value)}
              placeholder="mis. Sewa pickup wilayah selatan"
              className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs focus:border-emerald-600 focus:outline-none"
            />
          </div>
          <div className="lg:col-span-2">
            <label className="block text-xs font-semibold text-slate-700">Kategori</label>
            <select
              value={newCostCategory}
              onChange={(e) =>
                setNewCostCategory(e.target.value as OperationalCostItem['kategori'])
              }
              className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-2 text-xs focus:border-emerald-600 focus:outline-none"
            >
              <option value="transportasi">Transportasi</option>
              <option value="bongkar_muat">Bongkar Muat</option>
              <option value="operasional">Operasional</option>
              <option value="kemasan">Kemasan</option>
            </select>
          </div>
          <div className="lg:col-span-2">
            <label className="block text-xs font-semibold text-slate-700">Biaya / Zak (Rp)</label>
            <NumericInput
              value={newCostAmount}
              onValueChange={setNewCostAmount}
              placeholder="0"
              className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-xs tabular-nums focus:border-emerald-600 focus:outline-none"
            />
          </div>
          <div className="sm:col-span-2 lg:col-span-3">
            <label className="block text-xs font-semibold text-slate-700">Keterangan</label>
            <input
              type="text"
              value={newCostDesc}
              onChange={(e) => setNewCostDesc(e.target.value)}
              placeholder="Penjelasan singkat..."
              className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs focus:border-emerald-600 focus:outline-none"
            />
          </div>
          <div className="sm:col-span-2 lg:col-span-1">
            <button
              type="submit"
              className="inline-flex w-full items-center justify-center gap-1 rounded-md bg-emerald-700 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-800"
              aria-label="Tambah biaya operasional"
            >
              <Plus className="h-4 w-4" />
              <span className="lg:hidden">Tambah Biaya</span>
            </button>
          </div>
        </form>
      </section>

      {/* 3. Real Fertilizer Needs & Price Difference Calculator */}
      <section className="rounded-lg border border-slate-200 bg-white p-6">
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-4">
          <Calculator className="h-5 w-5 text-emerald-700" />
          <div>
            <h2 className="font-display text-base font-bold text-slate-900">
              Kalkulator Kebutuhan Riil Pupuk &amp; Selisih Harga Akurat
            </h2>
            <p className="text-xs text-slate-500">
              Bandingkan kebutuhan agronomis nyata di lapangan dengan kuota subsidi e-RDKK serta selisih biaya terhadap HET dan pasar non-subsidi.
            </p>
          </div>
        </div>

        <div className="mt-5 grid grid-cols-1 gap-5 lg:grid-cols-12 xl:gap-6">
          {/* Inputs */}
          <div className="space-y-4 lg:col-span-5">
            {farmers.length > 0 && (
              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  Tarik Kuota dari Data Petani e-RDKK (Opsional)
                </label>
                <select
                  value={selectedFarmerId}
                  onChange={(e) => handleSelectFarmer(e.target.value)}
                  className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
                >
                  <option value="">— Input Manual —</option>
                  {farmers.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.nama} ({f.luasHa} Ha · {f.komoditas})
                    </option>
                  ))}
                </select>
                {linkedFarmer && (
                  <p className="mt-1 text-xs text-slate-500">
                    Poktan {linkedFarmer.poktan} · {linkedFarmer.wilayah}
                  </p>
                )}
              </div>
            )}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="sm:col-span-1">
                <label className="block text-xs font-semibold text-slate-700">Komoditas</label>
                <select
                  value={selectedNormId}
                  onChange={(e) => setSelectedNormId(e.target.value)}
                  className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-2 text-sm focus:border-emerald-600 focus:outline-none"
                >
                  {dosageNorms.map((n) => (
                    <option key={n.id} value={n.id}>
                      {n.komoditas}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700">Luas Lahan (Ha)</label>
                <input
                  type="number"
                  step="0.05"
                  min="0"
                  value={luasHa}
                  onChange={(e) => setLuasHa(e.target.value)}
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 font-mono text-sm focus:border-emerald-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700">Jumlah Musim (MT)</label>
                <select
                  value={musimTanam}
                  onChange={(e) => setMusimTanam(e.target.value)}
                  className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-2 text-sm focus:border-emerald-600 focus:outline-none"
                >
                  <option value="1">1 Musim Tanam</option>
                  <option value="2">2 Musim Tanam</option>
                  <option value="3">3 Musim Tanam</option>
                </select>
              </div>
            </div>

            <div>
              <p className="text-xs font-semibold text-slate-700">
                Kuota Subsidi yang Dimiliki (kg)
              </p>
              <div className="mt-1.5 grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div>
                  <label className="block text-[11px] text-slate-600">Urea</label>
                  <NumericInput
                    value={manualSubsidyUrea}
                    onValueChange={setManualSubsidyUrea}
                    placeholder="0"
                    className="mt-0.5 w-full rounded-md border border-slate-300 px-2.5 py-1.5 font-mono text-xs tabular-nums focus:border-emerald-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-600">NPK</label>
                  <NumericInput
                    value={manualSubsidyNpk}
                    onValueChange={setManualSubsidyNpk}
                    placeholder="0"
                    className="mt-0.5 w-full rounded-md border border-slate-300 px-2.5 py-1.5 font-mono text-xs tabular-nums focus:border-emerald-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-600">Formula</label>
                  <NumericInput
                    value={manualSubsidyFormula}
                    onValueChange={setManualSubsidyFormula}
                    placeholder="0"
                    className="mt-0.5 w-full rounded-md border border-slate-300 px-2.5 py-1.5 font-mono text-xs tabular-nums focus:border-emerald-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-600">Organik</label>
                  <NumericInput
                    value={manualSubsidyOrganik}
                    onValueChange={setManualSubsidyOrganik}
                    placeholder="0"
                    className="mt-0.5 w-full rounded-md border border-slate-300 px-2.5 py-1.5 font-mono text-xs tabular-nums focus:border-emerald-600 focus:outline-none"
                  />
                </div>
              </div>
            </div>

            <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-700">
              <input
                type="checkbox"
                checked={includeOpsInCalc}
                onChange={(e) => setIncludeOpsInCalc(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 accent-emerald-700"
              />
              Sertakan biaya operasional &amp; transportasi aktif ({formatRp(activeOpPerZak)}/zak)
            </label>

            <div className="h-[220px] w-full border-t border-slate-200 pt-4">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={realCalc.chartData} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                  <XAxis dataKey="skema" tick={{ fontSize: 11, fill: '#475569' }} axisLine={{ stroke: '#cbd5e1' }} tickLine={false} />
                  <YAxis
                    tick={{ fontSize: 11, fill: '#475569' }}
                    axisLine={false}
                    tickLine={false}
                    tickFormatter={(v) => `${Math.round(v / 1000000)}jt`}
                  />
                  <Tooltip
                    formatter={(value: unknown) => [formatRp(Number(value) || 0), 'Total Biaya']}
                    contentStyle={{
                      backgroundColor: '#ffffff',
                      borderColor: '#cbd5e1',
                      borderRadius: '6px',
                      fontSize: '12px',
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: '11px' }} />
                  <Bar dataKey="biaya" name="Total Biaya Pupuk" fill="#15803d" radius={[3, 3, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Results Table & Summary */}
          <div className="space-y-4 lg:col-span-7">
            <div className="glass-kpi-strip overflow-hidden rounded-md border border-slate-200">
              <div className="kpi-hairline-grid grid grid-cols-1 gap-px sm:grid-cols-3">
                <div className="p-4">
                  <p className="text-[11px] font-medium text-slate-500">Biaya Jika Full HET</p>
                  <p className="mt-1 font-mono text-base font-bold tabular-nums text-slate-900 whitespace-nowrap xl:text-lg">
                    {formatRp(realCalc.totals.biayaFullHet)}
                  </p>
                  <p className="text-[11px] text-slate-500">
                    Untuk {formatNumber(realCalc.totals.kebutuhanRiilKg)} kg
                  </p>
                </div>
                <div className="p-4">
                  <p className="text-[11px] font-medium text-slate-500">Biaya Realistis (Subsidi + Kurang)</p>
                  <p className="mt-1 font-mono text-base font-bold tabular-nums text-emerald-800 whitespace-nowrap xl:text-lg">
                    {formatRp(realCalc.totals.biayaRealisasiCampuran)}
                  </p>
                  <p className="text-[11px] text-slate-500">
                    Selisih vs HET: {realCalc.totals.selisihVsFullHet > 0 ? '+' : ''}
                    {formatRp(realCalc.totals.selisihVsFullHet)}
                  </p>
                </div>
                <div className="p-4">
                  <p className="text-[11px] font-medium text-slate-500">Hemat vs Full Non-Subsidi</p>
                  <p className="mt-1 font-mono text-base font-bold tabular-nums text-slate-900 whitespace-nowrap xl:text-lg">
                    {formatRp(realCalc.totals.hematVsNonSubsidi)}
                  </p>
                  <p className="text-[11px] text-slate-500">
                    Full Non-Sub: {formatRp(realCalc.totals.biayaFullNonSubsidi)}
                  </p>
                </div>
              </div>
            </div>

            <div className="overflow-x-auto rounded-md border border-slate-200">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 font-semibold text-slate-600">
                  <tr>
                    <th className="px-4 py-2.5">Pupuk</th>
                    <th className="px-3 py-2.5 text-right">Kebutuhan Riil</th>
                    <th className="px-3 py-2.5 text-right">Tersubsidi</th>
                    <th className="px-3 py-2.5 text-right">Kurang (Non-Sub)</th>
                    <th className="px-3 py-2.5 text-right">Biaya Realistis</th>
                    <th className="px-4 py-2.5 text-right">Selisih vs HET</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {realCalc.rows.map((r) => (
                    <tr key={r.jenis} className="hover:bg-slate-50">
                      <td className="px-4 py-2.5">
                        <div className="font-semibold text-slate-900">{r.label}</div>
                        <div className="text-[11px] text-slate-500">{r.dosePerHa} kg/Ha/MT</div>
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-900">
                        {formatNumber(r.kebutuhanRiilKg)} kg
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums text-emerald-700">
                        {formatNumber(r.tercukupiSubsidiKg)} kg
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums text-amber-700">
                        {formatNumber(r.kurangNonSubsidiKg)} kg
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono font-semibold tabular-nums text-slate-900">
                        {formatRp(r.biayaRealisasiCampuran)}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-700">
                        {r.selisihVsFullHet > 0 ? '+' : ''}
                        {formatRp(r.selisihVsFullHet)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
