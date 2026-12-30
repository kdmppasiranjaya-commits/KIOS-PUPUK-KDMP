import { useMemo, useState } from 'react';
import {
  Plus,
  Printer,
  Trash2,
  Download,
  AlertTriangle,
  Search,
  Receipt,
  X,
  Lock,
  FileSpreadsheet,
} from 'lucide-react';
import {
  AppSettings,
  DistributionRecord,
  FarmerQuota,
  FERTILIZER_LABELS,
  FERTILIZER_UNITS_KG_PER_ZAK,
  FertilizerType,
  OperationalCostItem,
  PriceConfigMap,
} from '../types/fertilizer';
import {
  calculateFarmerUsageMap,
  downloadCsv,
  formatDateId,
  formatKg,
  formatNumber,
  formatRp,
  formatZak,
  generateId,
  generateReceiptNumber,
  getEffectivePriceBreakdown,
  getFarmerQuotaByType,
} from '../utils/format';
import { ConfirmModal } from './ConfirmModal';
import { NumericInput } from './NumericInput';
import { downloadExcelWorkbook } from '../utils/exportExcel';

interface DistributionViewProps {
  settings: AppSettings;
  farmers: FarmerQuota[];
  distributions: DistributionRecord[];
  prices: PriceConfigMap;
  operationalCosts: OperationalCostItem[];
  onAddDistributions: (records: DistributionRecord[]) => void;
  onDeleteReceipt: (nomorNota: string) => void;
}

interface DraftDistItem {
  id: string;
  jenisPupuk: FertilizerType;
  jumlahKg: string;
}

interface ReceiptGroup {
  nomorNota: string;
  tanggal: string;
  bulan: string;
  farmerNama: string;
  farmerNik: string;
  poktan: string;
  wilayah: string;
  metodeBayar: 'Tunai' | 'Transfer' | 'Kolektif Poktan';
  catatan: string;
  createdAt: string;
  items: DistributionRecord[];
  totalKg: number;
  totalHet: number;
  totalOps: number;
  totalBayar: number;
  selisihVsHet: number;
  selisihVsNonSubsidi: number;
}

const FERTILIZER_TYPES: FertilizerType[] = ['urea', 'npk', 'npk_formula', 'organik'];

export function DistributionView({
  settings,
  farmers,
  distributions,
  prices,
  operationalCosts,
  onAddDistributions,
  onDeleteReceipt,
}: DistributionViewProps) {
  const [selectedFarmerId, setSelectedFarmerId] = useState(farmers[0]?.id || '');
  const [nikSearch, setNikSearch] = useState('');
  const [showNikSuggestions, setShowNikSuggestions] = useState(false);
  const [tanggal, setTanggal] = useState(() => new Date().toISOString().slice(0, 10));
  const [metodeBayar, setMetodeBayar] = useState<'Tunai' | 'Transfer' | 'Kolektif Poktan'>('Tunai');
  const [catatan, setCatatan] = useState('');
  const [draftItems, setDraftItems] = useState<DraftDistItem[]>(() => {
    const firstFarmer = farmers[0];
    if (!firstFarmer) {
      return [{ id: generateId('di'), jenisPupuk: 'urea', jumlahKg: '0' }];
    }
    const initialUsage = calculateFarmerUsageMap(distributions)[firstFarmer.id];
    const firstAvailable = FERTILIZER_TYPES.find((t) => {
      const quota = Math.max(0, Number(getFarmerQuotaByType(firstFarmer, t)) || 0);
      const used = initialUsage?.[t] || 0;
      return quota - used > 0;
    });
    if (!firstAvailable) {
      return [{ id: generateId('di'), jenisPupuk: 'urea', jumlahKg: '0' }];
    }
    const quota = Math.max(0, Number(getFarmerQuotaByType(firstFarmer, firstAvailable)) || 0);
    const remaining = Math.max(0, quota - (initialUsage?.[firstAvailable] || 0));
    const unitKg = FERTILIZER_UNITS_KG_PER_ZAK[firstAvailable] || 50;
    return [
      {
        id: generateId('di'),
        jenisPupuk: firstAvailable,
        jumlahKg: String(Math.min(unitKg, remaining)),
      },
    ];
  });
  const [formMessage, setFormMessage] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [filterMonth, setFilterMonth] = useState('all');
  const [receiptTarget, setReceiptTarget] = useState<ReceiptGroup | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ReceiptGroup | null>(null);

  const usageMap = useMemo(() => calculateFarmerUsageMap(distributions), [distributions]);

  const activeFarmer = useMemo(
    () => farmers.find((f) => f.id === selectedFarmerId) || farmers[0] || null,
    [farmers, selectedFarmerId]
  );

  const farmerQuotaStatus = useMemo(() => {
    const status: Record<
      FertilizerType,
      { quota: number; used: number; remaining: number; isLocked: boolean }
    > = {
      urea: { quota: 0, used: 0, remaining: 0, isLocked: true },
      npk: { quota: 0, used: 0, remaining: 0, isLocked: true },
      npk_formula: { quota: 0, used: 0, remaining: 0, isLocked: true },
      organik: { quota: 0, used: 0, remaining: 0, isLocked: true },
    };
    if (!activeFarmer) return status;
    for (const t of FERTILIZER_TYPES) {
      const quota = Math.max(0, Number(getFarmerQuotaByType(activeFarmer, t)) || 0);
      const used = Math.max(0, Number(usageMap[activeFarmer.id]?.[t]) || 0);
      const remaining = Math.max(0, quota - used);
      status[t] = {
        quota,
        used,
        remaining,
        isLocked: remaining <= 0,
      };
    }
    return status;
  }, [activeFarmer, usageMap]);

  const availableFertilizerTypes = useMemo(
    () => FERTILIZER_TYPES.filter((t) => !farmerQuotaStatus[t].isLocked),
    [farmerQuotaStatus]
  );

  const allQuotaExhausted = !!activeFarmer && availableFertilizerTypes.length === 0;

  const buildInitialDraftForFarmer = (
    farmer: FarmerQuota | null,
    extraUsed?: Partial<Record<FertilizerType, number>>
  ): DraftDistItem[] => {
    if (!farmer) {
      return [{ id: generateId('di'), jenisPupuk: 'urea', jumlahKg: '0' }];
    }
    const existingUsage = usageMap[farmer.id];
    const firstAvailable = FERTILIZER_TYPES.find((t) => {
      const quota = Math.max(0, Number(getFarmerQuotaByType(farmer, t)) || 0);
      const used = (existingUsage?.[t] || 0) + (extraUsed?.[t] || 0);
      return quota - used > 0;
    });
    if (!firstAvailable) {
      return [{ id: generateId('di'), jenisPupuk: 'urea', jumlahKg: '0' }];
    }
    const quota = Math.max(0, Number(getFarmerQuotaByType(farmer, firstAvailable)) || 0);
    const used = (existingUsage?.[firstAvailable] || 0) + (extraUsed?.[firstAvailable] || 0);
    const remaining = Math.max(0, quota - used);
    const unitKg = FERTILIZER_UNITS_KG_PER_ZAK[firstAvailable] || 50;
    return [
      {
        id: generateId('di'),
        jenisPupuk: firstAvailable,
        jumlahKg: String(Math.min(unitKg, remaining)),
      },
    ];
  };

  const syncDraftForFarmer = (farmer: FarmerQuota) => {
    setFormMessage(null);
    setDraftItems(buildInitialDraftForFarmer(farmer));
  };

  const nikMatches = useMemo(() => {
    const raw = nikSearch.trim().toLowerCase();
    if (!raw) return [];
    const digits = raw.replace(/\D/g, '');
    return farmers
      .filter((f) => {
        const fNik = (f.nik || '').toLowerCase();
        const fDigits = fNik.replace(/\D/g, '');
        if (digits && fDigits.includes(digits)) return true;
        return fNik.includes(raw);
      })
      .slice(0, 8);
  }, [farmers, nikSearch]);

  const handleNikInputChange = (value: string) => {
    setNikSearch(value);
    setShowNikSuggestions(true);
    const cleaned = value.replace(/\D/g, '').trim();
    if (!cleaned) return;

    const exact = farmers.find((f) => (f.nik || '').replace(/\D/g, '') === cleaned);
    if (exact) {
      if (exact.id !== selectedFarmerId) {
        setSelectedFarmerId(exact.id);
        syncDraftForFarmer(exact);
      }
      return;
    }

    const partials = farmers.filter((f) =>
      (f.nik || '').replace(/\D/g, '').includes(cleaned)
    );
    if (partials.length === 1 && partials[0].id !== selectedFarmerId) {
      setSelectedFarmerId(partials[0].id);
      syncDraftForFarmer(partials[0]);
    }
  };

  const handlePickFarmerByNik = (farmer: FarmerQuota) => {
    if (farmer.id !== selectedFarmerId) {
      setSelectedFarmerId(farmer.id);
      syncDraftForFarmer(farmer);
    }
    setNikSearch(farmer.nik || '');
    setShowNikSuggestions(false);
  };

  const handleSelectFarmerDropdown = (farmerId: string) => {
    setSelectedFarmerId(farmerId);
    const picked = farmers.find((f) => f.id === farmerId);
    if (picked) {
      setNikSearch(picked.nik || '');
      syncDraftForFarmer(picked);
    }
    setShowNikSuggestions(false);
  };

  const canAddMoreRows = useMemo(() => {
    if (!activeFarmer || allQuotaExhausted) return false;
    const usedTypes = new Set(draftItems.map((i) => i.jenisPupuk));
    return availableFertilizerTypes.some((t) => !usedTypes.has(t));
  }, [activeFarmer, allQuotaExhausted, draftItems, availableFertilizerTypes]);

  const addDraftItem = () => {
    const used = new Set(draftItems.map((i) => i.jenisPupuk));
    const nextType = availableFertilizerTypes.find((t) => !used.has(t));
    if (!nextType) return;
    const remaining = farmerQuotaStatus[nextType].remaining;
    const unitKg = FERTILIZER_UNITS_KG_PER_ZAK[nextType] || 50;
    const defaultKg = String(Math.min(unitKg, remaining));
    setDraftItems((prev) => [
      ...prev,
      { id: generateId('di'), jenisPupuk: nextType, jumlahKg: defaultKg },
    ]);
  };

  const updateDraftItem = (id: string, patch: Partial<DraftDistItem>) => {
    setFormMessage(null);
    setDraftItems((prev) =>
      prev.map((row) => {
        if (row.id !== id) return row;
        const nextType = patch.jenisPupuk ?? row.jenisPupuk;
        if (patch.jenisPupuk && patch.jenisPupuk !== row.jenisPupuk) {
          const remaining = farmerQuotaStatus[nextType].remaining;
          if (remaining <= 0) return row; // Keep locked types unselectable
          const unitKg = FERTILIZER_UNITS_KG_PER_ZAK[nextType] || 50;
          const prevQty = Math.max(0, Number(row.jumlahKg) || 0);
          const nextQty = prevQty > 0 ? Math.min(prevQty, remaining) : Math.min(unitKg, remaining);
          return {
            ...row,
            ...patch,
            jumlahKg: patch.jumlahKg !== undefined ? patch.jumlahKg : String(nextQty),
          };
        }
        return { ...row, ...patch };
      })
    );
  };

  const removeDraftItem = (id: string) => {
    if (draftItems.length <= 1) return;
    setDraftItems((prev) => prev.filter((row) => row.id !== id));
  };

  // Compute live quota check and price breakdown across all items in this single transaction
  const calc = useMemo(() => {
    const requestedByType: Record<FertilizerType, number> = {
      urea: 0,
      npk: 0,
      npk_formula: 0,
      organik: 0,
    };

    const rowDetails = draftItems.map((row) => {
      const qty = Math.max(0, Number(row.jumlahKg) || 0);
      requestedByType[row.jenisPupuk] += qty;

      const bp = getEffectivePriceBreakdown(row.jenisPupuk, prices, operationalCosts);
      const opPerKg = bp.biayaOperasionalPerKg;
      const hargaBayarPerKg = bp.hargaBayarPerKg;
      const totalHet = Math.round(qty * bp.hetPerKg);
      const totalOps = Math.round(qty * opPerKg);
      const totalBayar = Math.round(qty * hargaBayarPerKg);
      const totalNonSub = Math.round(qty * bp.hargaNonSubsidiPerKg);

      const status = farmerQuotaStatus[row.jenisPupuk];
      const quota = status.quota;
      const alreadyUsed = status.used;
      const remaining = status.remaining;

      return {
        ...row,
        qty,
        unitKg: bp.unitKg,
        hetPerKg: bp.hetPerKg,
        hargaJualDasarPerKg: bp.hargaJualDasarPerKg,
        opPerKg,
        hargaBayarPerKg,
        totalHet,
        totalOps,
        totalBayar,
        selisihVsHet: totalBayar - totalHet,
        selisihVsNonSubsidi: totalNonSub - totalBayar,
        quota,
        alreadyUsed,
        remaining,
        isLocked: status.isLocked,
      };
    });

    const overQuotaTypes = activeFarmer
      ? FERTILIZER_TYPES.filter((t) => {
          const req = requestedByType[t];
          if (req <= 0) return false;
          return req > farmerQuotaStatus[t].remaining;
        })
      : [];

    const hasLockedSelectedRow = rowDetails.some((r) => r.qty > 0 && r.isLocked);

    const totals = rowDetails.reduce(
      (acc, r) => ({
        totalKg: acc.totalKg + r.qty,
        totalHet: acc.totalHet + r.totalHet,
        totalOps: acc.totalOps + r.totalOps,
        totalBayar: acc.totalBayar + r.totalBayar,
        selisihVsHet: acc.selisihVsHet + r.selisihVsHet,
        selisihVsNonSubsidi: acc.selisihVsNonSubsidi + r.selisihVsNonSubsidi,
      }),
      {
        totalKg: 0,
        totalHet: 0,
        totalOps: 0,
        totalBayar: 0,
        selisihVsHet: 0,
        selisihVsNonSubsidi: 0,
      }
    );

    return { rowDetails, totals, overQuotaTypes, requestedByType, hasLockedSelectedRow };
  }, [
    draftItems,
    activeFarmer,
    prices,
    operationalCosts,
    farmerQuotaStatus,
  ]);

  // Group saved distribution rows by nomorNota for clean multi-item receipt display
  const receiptGroups = useMemo(() => {
    const map = new Map<string, ReceiptGroup>();
    for (const d of distributions) {
      const existing = map.get(d.nomorNota);
      if (existing) {
        existing.items.push(d);
        existing.totalKg += d.jumlahKg;
        existing.totalHet += d.totalHet;
        existing.totalOps += d.totalOperasional;
        existing.totalBayar += d.totalBayar;
        existing.selisihVsHet += d.selisihVsHet;
        existing.selisihVsNonSubsidi += d.selisihVsNonSubsidi;
      } else {
        map.set(d.nomorNota, {
          nomorNota: d.nomorNota,
          tanggal: d.tanggal,
          bulan: d.bulan,
          farmerNama: d.farmerNama,
          farmerNik: d.farmerNik,
          poktan: d.poktan,
          wilayah: d.wilayah,
          metodeBayar: d.metodeBayar,
          catatan: d.catatan,
          createdAt: d.createdAt,
          items: [d],
          totalKg: d.jumlahKg,
          totalHet: d.totalHet,
          totalOps: d.totalOperasional,
          totalBayar: d.totalBayar,
          selisihVsHet: d.selisihVsHet,
          selisihVsNonSubsidi: d.selisihVsNonSubsidi,
        });
      }
    }
    return Array.from(map.values()).sort(
      (a, b) => b.tanggal.localeCompare(a.tanggal) || b.createdAt.localeCompare(a.createdAt)
    );
  }, [distributions]);

  const monthOptions = useMemo(
    () => Array.from(new Set(receiptGroups.map((g) => g.bulan))).sort().reverse(),
    [receiptGroups]
  );

  const filteredGroups = useMemo(() => {
    const q = search.trim().toLowerCase();
    return receiptGroups.filter((g) => {
      if (filterMonth !== 'all' && g.bulan !== filterMonth) return false;
      if (!q) return true;
      return (
        g.farmerNama.toLowerCase().includes(q) ||
        (g.farmerNik || '').toLowerCase().includes(q) ||
        g.nomorNota.toLowerCase().includes(q) ||
        g.wilayah.toLowerCase().includes(q) ||
        g.poktan.toLowerCase().includes(q)
      );
    });
  }, [receiptGroups, search, filterMonth]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setFormMessage(null);

    if (!activeFarmer) {
      setFormMessage('Tambahkan atau impor data petani e-RDKK terlebih dahulu.');
      return;
    }

    if (allQuotaExhausted) {
      setFormMessage(
        'Seluruh kuota pupuk e-RDKK untuk petani ini sudah habis dan dikunci otomatis. Penyaluran tidak dapat dilakukan lagi.'
      );
      return;
    }

    const validRows = calc.rowDetails.filter((r) => r.qty > 0);
    if (validRows.length === 0) {
      setFormMessage('Masukkan minimal 1 jenis pupuk dengan jumlah lebih besar dari 0 kg.');
      return;
    }

    if (calc.hasLockedSelectedRow) {
      setFormMessage(
        'Terdapat jenis pupuk dengan sisa kuota 0 kg (terkunci). Hapus baris tersebut atau pilih jenis pupuk lain yang masih memiliki kuota.'
      );
      return;
    }

    if (calc.overQuotaTypes.length > 0) {
      const details = calc.overQuotaTypes
        .map(
          (t) =>
            `${FERTILIZER_LABELS[t]} (diminta ${formatNumber(calc.requestedByType[t])} kg, sisa kuota ${formatNumber(farmerQuotaStatus[t].remaining)} kg)`
        )
        .join(', ');
      setFormMessage(
        `Jumlah penyaluran melebihi batas kuota e-RDKK: ${details}. Penyaluran dikunci otomatis hingga jumlah dikurangi sesuai sisa kuota.`
      );
      return;
    }

    const nota = generateReceiptNumber(receiptGroups.length, tanggal);
    const createdAt = new Date().toISOString();

    const newRecords: DistributionRecord[] = validRows.map((r) => ({
      id: generateId('dist'),
      nomorNota: nota,
      tanggal,
      bulan: tanggal.slice(0, 7),
      farmerId: activeFarmer.id,
      farmerNama: activeFarmer.nama,
      farmerNik: activeFarmer.nik,
      poktan: activeFarmer.poktan,
      wilayah: activeFarmer.wilayah,
      jenisPupuk: r.jenisPupuk,
      jumlahKg: r.qty,
      hetPerKg: r.hetPerKg,
      hargaJualDasarPerKg: r.hargaJualDasarPerKg,
      biayaOperasionalPerKg: r.opPerKg,
      hargaBayarPerKg: r.hargaBayarPerKg,
      totalHet: r.totalHet,
      totalOperasional: r.totalOps,
      totalBayar: r.totalBayar,
      selisihVsHet: r.selisihVsHet,
      selisihVsNonSubsidi: r.selisihVsNonSubsidi,
      metodeBayar,
      catatan: catatan.trim(),
      createdAt,
    }));

    const justUsed: Partial<Record<FertilizerType, number>> = {};
    for (const r of validRows) {
      justUsed[r.jenisPupuk] = (justUsed[r.jenisPupuk] || 0) + r.qty;
    }

    onAddDistributions(newRecords);
    setCatatan('');
    setDraftItems(buildInitialDraftForFarmer(activeFarmer, justUsed));

    setReceiptTarget({
      nomorNota: nota,
      tanggal,
      bulan: tanggal.slice(0, 7),
      farmerNama: activeFarmer.nama,
      farmerNik: activeFarmer.nik,
      poktan: activeFarmer.poktan,
      wilayah: activeFarmer.wilayah,
      metodeBayar,
      catatan: catatan.trim(),
      createdAt,
      items: newRecords,
      totalKg: calc.totals.totalKg,
      totalHet: calc.totals.totalHet,
      totalOps: calc.totals.totalOps,
      totalBayar: calc.totals.totalBayar,
      selisihVsHet: calc.totals.selisihVsHet,
      selisihVsNonSubsidi: calc.totals.selisihVsNonSubsidi,
    });
  };

  const buildDistExport = () => {
    const flat = filteredGroups.flatMap((g) => g.items);
    const headers = [
      'No Nota',
      'Tanggal',
      'Nama Petani',
      'NIK',
      'Poktan',
      'Wilayah',
      'Jenis Pupuk',
      'Jumlah (kg)',
      'HET / kg',
      'Harga Dasar / kg',
      'Biaya Ops / kg',
      'Total HET',
      'Total Ops',
      'Total Bayar',
      'Selisih vs HET',
      'Hemat vs Non-Subsidi',
      'Metode Bayar',
      'Catatan',
    ];
    const rows = flat.map((d) => [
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
      d.selisihVsHet,
      d.selisihVsNonSubsidi,
      d.metodeBayar,
      d.catatan,
    ]);
    return { flat, headers, rows };
  };

  const handleExportCsv = () => {
    const { headers, rows } = buildDistExport();
    downloadCsv(
      `penyaluran-pupuk-${filterMonth}-${new Date().toISOString().slice(0, 10)}.csv`,
      headers,
      rows
    );
  };

  const handleExportExcel = () => {
    const { flat, headers, rows } = buildDistExport();
    downloadExcelWorkbook(
      `penyaluran-pupuk-${filterMonth}-${new Date().toISOString().slice(0, 10)}.xlsx`,
      [
        {
          name: 'Penyaluran Pupuk',
          title: `RIWAYAT PENYALURAN PUPUK SUBSIDI — ${settings.namaKios}`,
          subtitle: `Filter bulan: ${filterMonth === 'all' ? 'Semua Bulan' : filterMonth} · ${filteredGroups.length} nota (${flat.length} item)`,
          headers,
          rows,
          summaryRow:
            flat.length > 0
              ? [
                  'TOTAL',
                  '',
                  '',
                  '',
                  '',
                  '',
                  `${flat.length} item`,
                  flat.reduce((s, d) => s + d.jumlahKg, 0),
                  '',
                  '',
                  '',
                  flat.reduce((s, d) => s + d.totalHet, 0),
                  flat.reduce((s, d) => s + d.totalOperasional, 0),
                  flat.reduce((s, d) => s + d.totalBayar, 0),
                  flat.reduce((s, d) => s + d.selisihVsHet, 0),
                  flat.reduce((s, d) => s + d.selisihVsNonSubsidi, 0),
                  '',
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
            'text',
            'int',
            'currency',
            'currency',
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
    <div className="space-y-6">
      {/* Multi-Item Entry Form + Live Summary */}
      <section className="grid grid-cols-1 items-start gap-5 lg:grid-cols-12 xl:gap-6">
        <form
          onSubmit={handleSubmit}
          className="space-y-4 rounded-lg border border-slate-200 bg-white p-5 sm:p-6 lg:col-span-7 xl:col-span-8"
        >
          <div className="border-b border-slate-200 pb-3">
            <h2 className="font-display text-base font-bold text-slate-900">
              Catat Penyaluran Pupuk Subsidi (Multi-Jenis)
            </h2>
            <p className="text-xs text-slate-500">
              Input satu atau beberapa jenis pupuk sekaligus dalam satu transaksi &amp; satu nota pembayaran. Kuota masing-masing pupuk otomatis terpotong.
            </p>
          </div>

          {farmers.length === 0 ? (
            <div className="rounded-md border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
              Belum ada data petani e-RDKK. Silakan ambil file PDF dari Google Drive atau tambahkan petani di menu <strong>Data e-RDKK</strong> terlebih dahulu.
            </div>
          ) : (
            <>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-12">
                {/* Search by NIK KTP with auto-selection */}
                <div className="relative sm:col-span-5">
                  <label
                    htmlFor="nik-search-input"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    Cari Berdasarkan Nomor NIK KTP
                  </label>
                  <div className="relative mt-1">
                    <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                    <input
                      id="nik-search-input"
                      type="text"
                      inputMode="numeric"
                      value={nikSearch}
                      onChange={(e) => handleNikInputChange(e.target.value)}
                      onFocus={() => setShowNikSuggestions(true)}
                      onBlur={() => setTimeout(() => setShowNikSuggestions(false), 150)}
                      placeholder="Ketik 16 digit NIK KTP..."
                      autoComplete="off"
                      className="w-full rounded-md border border-slate-300 bg-white py-2 pr-7 pl-8 font-mono text-xs text-slate-900 focus:border-emerald-600 focus:outline-none sm:text-[13px]"
                    />
                    {nikSearch && (
                      <button
                        type="button"
                        onClick={() => {
                          setNikSearch('');
                          setShowNikSuggestions(false);
                        }}
                        className="absolute top-1/2 right-2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:text-slate-700"
                        aria-label="Hapus pencarian NIK"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>

                  {/* Suggestions dropdown when typing NIK */}
                  {showNikSuggestions && nikSearch.trim().length > 0 && (
                    <div className="absolute z-20 mt-1 max-h-56 w-full min-w-[260px] overflow-y-auto rounded-md border border-slate-200 bg-white shadow-lg">
                      {nikMatches.length === 0 ? (
                        <div className="px-3 py-2.5 text-xs text-slate-500">
                          NIK tidak ditemukan pada data e-RDKK.
                        </div>
                      ) : (
                        <ul className="divide-y divide-slate-100">
                          {nikMatches.map((f) => {
                            const isSelected = activeFarmer?.id === f.id;
                            return (
                              <li key={f.id}>
                                <button
                                  type="button"
                                  onMouseDown={(e) => {
                                    e.preventDefault();
                                    handlePickFarmerByNik(f);
                                  }}
                                  className={`flex w-full flex-col px-3 py-2 text-left transition-colors hover:bg-emerald-50 ${
                                    isSelected ? 'bg-emerald-50/70' : ''
                                  }`}
                                >
                                  <span className="font-mono text-xs font-semibold text-slate-900">
                                    {f.nik || '-'}
                                  </span>
                                  <span className="text-[11px] text-slate-600">
                                    {f.nama} · {f.poktan} ({f.wilayah})
                                  </span>
                                </button>
                              </li>
                            );
                          })}
                        </ul>
                      )}
                    </div>
                  )}

                  {nikSearch.trim().length > 0 && nikMatches.length === 0 && (
                    <p className="mt-1 text-[11px] text-red-600">
                      NIK tidak cocok dengan daftar petani.
                    </p>
                  )}
                </div>

                <div className="sm:col-span-7">
                  <label
                    htmlFor="farmer-select-input"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    Pilih Petani Penerima
                  </label>
                  <select
                    id="farmer-select-input"
                    value={activeFarmer?.id || ''}
                    onChange={(e) => handleSelectFarmerDropdown(e.target.value)}
                    className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none"
                  >
                    {farmers.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.nama} — {f.poktan} ({f.wilayah})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="sm:col-span-4">
                  <label className="block text-xs font-semibold text-slate-700">
                    Tanggal Penyaluran
                  </label>
                  <input
                    type="date"
                    value={tanggal}
                    onChange={(e) => setTanggal(e.target.value)}
                    required
                    className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900 focus:border-emerald-600 focus:outline-none"
                  />
                </div>

                <div className="sm:col-span-4">
                  <label className="block text-xs font-semibold text-slate-700">
                    Metode Pembayaran
                  </label>
                  <select
                    value={metodeBayar}
                    onChange={(e) =>
                      setMetodeBayar(e.target.value as 'Tunai' | 'Transfer' | 'Kolektif Poktan')
                    }
                    className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none"
                  >
                    <option value="Tunai">Tunai</option>
                    <option value="Transfer">Transfer</option>
                    <option value="Kolektif Poktan">Kolektif Poktan</option>
                  </select>
                </div>

                <div className="sm:col-span-4">
                  <label className="block text-xs font-semibold text-slate-700">
                    Catatan Transaksi
                  </label>
                  <input
                    type="text"
                    value={catatan}
                    onChange={(e) => setCatatan(e.target.value)}
                    placeholder="mis. Pengambilan MT1..."
                    className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none"
                  />
                </div>
              </div>

              {/* Multi-item Fertilizer Rows */}
              <div className="border-t border-slate-200 pt-4">
                {allQuotaExhausted && (
                  <div
                    role="alert"
                    className="mb-3 flex items-start gap-2.5 rounded-md border border-red-200 bg-red-50 px-3.5 py-3 text-xs text-red-900"
                  >
                    <Lock className="mt-0.5 h-4 w-4 shrink-0 text-red-700" />
                    <div>
                      <p className="font-semibold">
                        Penyaluran Dikunci Otomatis — Seluruh Kuota e-RDKK Habis
                      </p>
                      <p className="mt-0.5 text-red-800">
                        Petani <strong>{activeFarmer?.nama}</strong> sudah mencapai batas kuota seluruh jenis pupuk di data e-RDKK (0 kg tersisa). Tidak dapat menyalurkan lagi kecuali ada revisi kuota di menu Data e-RDKK.
                      </p>
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-semibold text-slate-800">
                    Jenis Pupuk dalam Transaksi Ini ({draftItems.length} item)
                  </p>
                  <button
                    type="button"
                    onClick={addDraftItem}
                    disabled={!canAddMoreRows}
                    title={
                      allQuotaExhausted
                        ? 'Seluruh kuota pupuk petani telah habis'
                        : !canAddMoreRows
                          ? 'Seluruh jenis pupuk yang masih memiliki kuota sudah ditambahkan'
                          : undefined
                    }
                    className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-400 whitespace-nowrap"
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
                        <th className="px-3 py-2.5 text-right">Sisa Kuota</th>
                        <th className="px-3 py-2.5 text-right">Jumlah (kg)</th>
                        <th className="px-3 py-2.5 text-right">Setara Zak</th>
                        <th className="px-3 py-2.5 text-right">Subtotal Bayar</th>
                        <th className="px-3 py-2.5 text-right">Hapus</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {calc.rowDetails.map((row) => {
                        const isOver = calc.overQuotaTypes.includes(row.jenisPupuk);
                        const isLocked = row.isLocked;
                        const otherRowsSameType =
                          (calc.requestedByType[row.jenisPupuk] || 0) - row.qty;
                        const maxForThisRow = Math.max(0, row.remaining - otherRowsSameType);

                        return (
                          <tr
                            key={row.id}
                            className={
                              isOver
                                ? 'bg-red-50/70'
                                : isLocked
                                  ? 'bg-slate-50/80'
                                  : ''
                            }
                          >
                            <td className="px-2.5 py-2.5">
                              <select
                                value={row.jenisPupuk}
                                disabled={allQuotaExhausted}
                                onChange={(e) =>
                                  updateDraftItem(row.id, {
                                    jenisPupuk: e.target.value as FertilizerType,
                                  })
                                }
                                className="w-full min-w-[160px] max-w-[260px] rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs focus:border-emerald-600 focus:outline-none disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-500"
                              >
                                {FERTILIZER_TYPES.map((k) => {
                                  const st = farmerQuotaStatus[k];
                                  const suffix =
                                    st.quota <= 0
                                      ? 'Tidak ada kuota'
                                      : st.isLocked
                                        ? 'Kuota habis (terkunci)'
                                        : `Sisa ${formatNumber(st.remaining)} kg`;
                                  return (
                                    <option
                                      key={k}
                                      value={k}
                                      disabled={st.isLocked && k !== row.jenisPupuk}
                                    >
                                      {FERTILIZER_LABELS[k]} — {suffix}
                                    </option>
                                  );
                                })}
                              </select>
                            </td>
                            <td
                              className={`px-3 py-2.5 text-right font-mono tabular-nums whitespace-nowrap ${
                                isOver || isLocked
                                  ? 'font-semibold text-red-700'
                                  : 'text-slate-600'
                              }`}
                            >
                              {isLocked ? (
                                <div className="inline-flex items-center justify-end gap-1">
                                  <Lock className="h-3 w-3 shrink-0" />
                                  <span>0 kg</span>
                                </div>
                              ) : (
                                formatKg(row.remaining)
                              )}
                              {isLocked ? (
                                <div className="text-[10px] font-sans font-medium text-red-600">
                                  Terkunci
                                </div>
                              ) : isOver ? (
                                <div className="text-[10px] font-sans font-medium text-red-600">
                                  Melebihi batas
                                </div>
                              ) : (
                                <div className="text-[10px] font-sans text-slate-400">
                                  dari {formatNumber(row.quota)} kg
                                </div>
                              )}
                            </td>
                            <td className="px-3 py-2.5 text-right">
                              <NumericInput
                                value={isLocked ? '0' : row.jumlahKg}
                                disabled={isLocked}
                                onValueChange={(val) =>
                                  updateDraftItem(row.id, { jumlahKg: val })
                                }
                                placeholder="0"
                                className={`w-24 rounded border px-2.5 py-1.5 text-right font-mono text-xs tabular-nums focus:outline-none disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-400 ${
                                  isOver
                                    ? 'border-red-400 bg-white text-red-800 focus:border-red-600'
                                    : 'border-slate-300 focus:border-emerald-600'
                                }`}
                              />
                              <div className="mt-1 flex justify-end gap-1">
                                {[1, 2].map((zak) => {
                                  const zakKg = zak * row.unitKg;
                                  const disabledBtn = isLocked || zakKg > maxForThisRow;
                                  return (
                                    <button
                                      key={zak}
                                      type="button"
                                      disabled={disabledBtn}
                                      onClick={() =>
                                        updateDraftItem(row.id, {
                                          jumlahKg: String(zakKg),
                                        })
                                      }
                                      className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] text-slate-600 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40"
                                    >
                                      {zak}z
                                    </button>
                                  );
                                })}
                                {!isLocked && maxForThisRow > 0 && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      updateDraftItem(row.id, {
                                        jumlahKg: String(maxForThisRow),
                                      })
                                    }
                                    className="rounded border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 text-[10px] font-medium text-emerald-700 hover:bg-emerald-100"
                                  >
                                    Maks
                                  </button>
                                )}
                              </div>
                            </td>
                            <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-600 whitespace-nowrap">
                              {formatZak(row.qty, row.jenisPupuk)}
                            </td>
                            <td className="px-3 py-2.5 text-right font-mono font-semibold tabular-nums text-slate-900 whitespace-nowrap">
                              {formatRp(row.totalBayar)}
                            </td>
                            <td className="px-3 py-2.5 text-right">
                              <button
                                type="button"
                                disabled={draftItems.length <= 1}
                                onClick={() => removeDraftItem(row.id)}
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

              <p className="rounded-md border border-slate-200/80 bg-slate-50/80 px-3.5 py-2 text-xs text-slate-600">
                Harga jual &amp; biaya operasional mengikuti pengaturan aktif di menu{' '}
                <strong className="text-slate-800">Harga HET</strong>.
              </p>

              {!allQuotaExhausted && calc.overQuotaTypes.length > 0 && (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2.5 text-xs text-red-800"
                >
                  <Lock className="mt-0.5 h-4 w-4 shrink-0 text-red-700" />
                  <span>
                    <strong>Penyaluran dikunci:</strong> melebihi sisa kuota e-RDKK untuk{' '}
                    {calc.overQuotaTypes
                      .map(
                        (t) =>
                          `${FERTILIZER_LABELS[t]} (diminta ${formatNumber(calc.requestedByType[t])} kg, sisa ${formatNumber(farmerQuotaStatus[t].remaining)} kg)`
                      )
                      .join(', ')}
                    . Kurangi jumlah agar sesuai batas kuota.
                  </span>
                </div>
              )}

              {formMessage && (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800"
                >
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{formMessage}</span>
                </div>
              )}

              <div className="flex items-center justify-end pt-1">
                <button
                  type="submit"
                  disabled={
                    allQuotaExhausted ||
                    calc.overQuotaTypes.length > 0 ||
                    calc.hasLockedSelectedRow ||
                    calc.totals.totalKg <= 0
                  }
                  className="inline-flex items-center gap-2 rounded-md bg-emerald-700 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-emerald-800 disabled:cursor-not-allowed disabled:bg-slate-300 disabled:text-slate-600 whitespace-nowrap"
                >
                  {(allQuotaExhausted || calc.overQuotaTypes.length > 0) && (
                    <Lock className="h-4 w-4" />
                  )}
                  {allQuotaExhausted
                    ? 'Kuota Habis — Terkunci'
                    : calc.overQuotaTypes.length > 0
                      ? 'Melebihi Kuota — Terkunci'
                      : 'Simpan Transaksi & Buat Nota'}
                </button>
              </div>
            </>
          )}
        </form>

        {/* Live Summary Panel */}
        <aside className="flex flex-col justify-between rounded-lg border border-slate-200 bg-white p-5 sm:p-6 lg:sticky lg:top-20 lg:col-span-5 xl:col-span-4">
          <div>
            <h3 className="font-display text-base font-bold text-slate-900">
              Ringkasan Nota &amp; Sisa Kuota
            </h3>
            <p className="text-xs text-slate-500">
              Akumulasi seluruh jenis pupuk dalam transaksi ini
            </p>

            {activeFarmer ? (
              <div className="mt-4 border-y border-slate-200 py-3 text-xs space-y-1.5">
                <p className="font-semibold text-slate-900">{activeFarmer.nama}</p>
                <p className="font-mono text-[11px] text-slate-600">
                  NIK: {activeFarmer.nik || '-'}
                </p>
                <p className="text-slate-500">
                  {activeFarmer.poktan} · {activeFarmer.wilayah}
                </p>
                <div className="grid grid-cols-1 gap-y-1.5 pt-2">
                  {FERTILIZER_TYPES.map((t) => {
                    const st = farmerQuotaStatus[t];
                    const req = calc.requestedByType[t] || 0;
                    const isOver = req > st.remaining && req > 0;
                    return (
                      <div key={t} className="flex items-center justify-between gap-2">
                        <span className="text-slate-600">{FERTILIZER_LABELS[t]}:</span>
                        <span
                          className={`inline-flex items-center gap-1 font-mono font-medium tabular-nums ${
                            st.quota <= 0
                              ? 'text-slate-400'
                              : st.isLocked || isOver
                                ? 'text-red-700'
                                : 'text-slate-800'
                          }`}
                        >
                          {st.quota <= 0 ? (
                            '0 kg (tidak ada)'
                          ) : st.isLocked ? (
                            <>
                              <Lock className="h-3 w-3 shrink-0" />
                              Habis (terkunci)
                            </>
                          ) : (
                            <>
                              {formatNumber(st.remaining)} kg
                              <span className="text-[10px] font-sans text-slate-400">
                                / {formatNumber(st.quota)} kg
                              </span>
                            </>
                          )}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            ) : (
              <div className="mt-4 border-y border-slate-200 py-3 text-xs text-slate-500">
                Pilih petani setelah mengimpor data e-RDKK.
              </div>
            )}

            <dl className="mt-4 space-y-2.5 text-sm">
              <div className="flex justify-between">
                <dt className="text-slate-600">Total Volume</dt>
                <dd className="font-mono tabular-nums text-slate-900">
                  {formatKg(calc.totals.totalKg)}
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-600">Total Dasar HET</dt>
                <dd className="font-mono tabular-nums text-slate-900">
                  {formatRp(calc.totals.totalHet)}
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-600">Biaya Ops. &amp; Transport</dt>
                <dd className="font-mono tabular-nums text-slate-900">
                  {formatRp(calc.totals.totalOps)}
                </dd>
              </div>
              <div className="flex justify-between border-t border-slate-200 pt-2.5 text-base font-bold">
                <dt className="text-slate-900">Total Dibayar</dt>
                <dd className="font-mono tabular-nums text-emerald-800">
                  {formatRp(calc.totals.totalBayar)}
                </dd>
              </div>
              <div className="flex justify-between text-xs">
                <dt className="text-slate-500">Selisih vs HET</dt>
                <dd className="font-mono tabular-nums text-slate-700">
                  {calc.totals.selisihVsHet > 0 ? '+' : ''}
                  {formatRp(calc.totals.selisihVsHet)}
                </dd>
              </div>
              <div className="flex justify-between text-xs">
                <dt className="text-slate-500">Hemat vs Non-Subsidi</dt>
                <dd className="font-mono font-semibold tabular-nums text-emerald-700">
                  {formatRp(calc.totals.selisihVsNonSubsidi)}
                </dd>
              </div>
            </dl>
          </div>

          <p className="mt-5 border-t border-slate-100 pt-3 text-xs leading-relaxed text-slate-500">
            {settings.catatanTransparansi}
          </p>
        </aside>
      </section>

      {/* Grouped Receipt Ledger Table */}
      <section className="rounded-lg border border-slate-200 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-6 py-4">
          <div>
            <h2 className="font-display text-base font-bold text-slate-900">
              Riwayat Transaksi Penyaluran
            </h2>
            <p className="text-xs text-slate-500">
              {filteredGroups.length} nota transaksi ({distributions.length} baris item pupuk)
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 sm:flex-none">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari nama / NIK / nota..."
                className="w-full rounded-md border border-slate-300 py-1.5 pr-2.5 pl-8 text-xs focus:border-emerald-600 focus:outline-none sm:w-52"
              />
            </div>
            <select
              value={filterMonth}
              onChange={(e) => setFilterMonth(e.target.value)}
              aria-label="Filter bulan"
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
              disabled={filteredGroups.length === 0}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5" />
              Unduh CSV
            </button>
            <button
              type="button"
              onClick={handleExportExcel}
              disabled={filteredGroups.length === 0}
              className="inline-flex items-center gap-1.5 rounded-md border border-emerald-600 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-50 whitespace-nowrap"
            >
              <FileSpreadsheet className="h-3.5 w-3.5" />
              Excel
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          {filteredGroups.length === 0 ? (
            <div className="px-6 py-10 text-center text-sm text-slate-500">
              Belum ada transaksi penyaluran pada filter ini.
            </div>
          ) : (
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <tr>
                  <th className="px-6 py-3">Tanggal / Nota</th>
                  <th className="px-4 py-3">Petani &amp; Wilayah</th>
                  <th className="px-4 py-3">Rincian Pupuk</th>
                  <th className="px-4 py-3 text-right">Total Volume</th>
                  <th className="px-4 py-3 text-right">Total HET</th>
                  <th className="px-4 py-3 text-right">Ops. Transport</th>
                  <th className="px-4 py-3 text-right">Total Bayar</th>
                  <th className="px-6 py-3 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredGroups.map((g) => (
                  <tr key={g.nomorNota} className="hover:bg-slate-50">
                    <td className="px-6 py-3 whitespace-nowrap">
                      <div className="font-medium text-slate-900">{formatDateId(g.tanggal)}</div>
                      <div className="font-mono text-xs text-slate-500">{g.nomorNota}</div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-medium text-slate-900">{g.farmerNama}</div>
                      <div className="text-xs text-slate-500">
                        {g.poktan} · {g.wilayah} · {g.metodeBayar}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-700">
                      {g.items
                        .map((i) => `${FERTILIZER_LABELS[i.jenisPupuk]} ${formatNumber(i.jumlahKg)} kg`)
                        .join(' · ')}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-800 whitespace-nowrap">
                      {formatKg(g.totalKg)}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-600 whitespace-nowrap">
                      {formatRp(g.totalHet)}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-600 whitespace-nowrap">
                      {formatRp(g.totalOps)}
                    </td>
                    <td className="px-4 py-3 text-right font-mono font-semibold tabular-nums text-slate-900 whitespace-nowrap">
                      {formatRp(g.totalBayar)}
                    </td>
                    <td className="px-6 py-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => setReceiptTarget(g)}
                          className="rounded-md p-1.5 text-slate-500 hover:bg-emerald-50 hover:text-emerald-700"
                          aria-label="Lihat kwitansi"
                        >
                          <Receipt className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(g)}
                          className="rounded-md p-1.5 text-slate-500 hover:bg-red-50 hover:text-red-700"
                          aria-label="Hapus nota transaksi"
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

      {/* Multi-Item Transparent Printable Receipt Modal (Desktop / Laptop Friendly) */}
      {receiptTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-[1px]"
          role="dialog"
          aria-modal="true"
        >
          <div className="print-full flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-lg border border-slate-200 bg-white shadow-xl xl:max-w-4xl">
            {/* Fixed Modal Top Bar */}
            <div className="no-print flex shrink-0 items-center justify-between border-b border-slate-200 bg-slate-50 px-6 py-3">
              <div>
                <span className="text-xs font-semibold text-slate-700">
                  Nota / Bukti Penyaluran Pupuk Subsidi
                </span>
                <span className="ml-2 font-mono text-xs text-slate-500">
                  {receiptTarget.nomorNota}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setReceiptTarget(null)}
                className="rounded-md p-1.5 text-slate-500 hover:bg-slate-200/70 hover:text-slate-800"
                aria-label="Tutup"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Scrollable Body */}
            <div className="overflow-y-auto px-6 py-5 print:overflow-visible print:px-0 print:py-0">
              {/* Two-column Formal Invoice Header */}
              <div className="flex flex-wrap items-start justify-between gap-4 border-b-2 border-slate-900 pb-4">
                <div>
                  <h3 className="font-display text-xl font-bold text-slate-900">
                    {settings.namaKios}
                  </h3>
                  <p className="mt-0.5 text-xs text-slate-600">
                    Desa {settings.desa || '-'}
                    {settings.kecamatan ? ` · Kec. ${settings.kecamatan}` : ''}
                    {settings.kabupaten ? ` · ${settings.kabupaten}` : ''}
                  </p>
                </div>
                <div className="text-left sm:text-right">
                  <p className="text-xs font-bold tracking-wide text-emerald-800 uppercase">
                    Bukti Penyaluran Transparan
                  </p>
                  <p className="mt-0.5 font-mono text-sm font-semibold text-slate-900">
                    {receiptTarget.nomorNota}
                  </p>
                  <p className="text-xs text-slate-600">
                    {formatDateId(receiptTarget.tanggal)} · {receiptTarget.metodeBayar}
                  </p>
                </div>
              </div>

              {/* Farmer Info Grid */}
              <dl className="mt-4 grid grid-cols-2 gap-x-6 gap-y-2.5 rounded-md border border-slate-200 bg-slate-50 px-4 py-3 text-xs sm:grid-cols-4">
                <div>
                  <dt className="text-slate-500">Nama Petani</dt>
                  <dd className="mt-0.5 font-semibold text-slate-900">
                    {receiptTarget.farmerNama}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500">NIK</dt>
                  <dd className="mt-0.5 font-mono text-slate-800">
                    {receiptTarget.farmerNik || '-'}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500">Kelompok Tani (Poktan)</dt>
                  <dd className="mt-0.5 text-slate-800">{receiptTarget.poktan}</dd>
                </div>
                <div>
                  <dt className="text-slate-500">Wilayah / Dusun</dt>
                  <dd className="mt-0.5 text-slate-800">{receiptTarget.wilayah}</dd>
                </div>
              </dl>

              {/* Simplified Itemized Table: Jenis Pupuk, Qty, Subtotal */}
              <div className="mt-4 overflow-x-auto rounded-md border border-slate-200">
                <table className="w-full text-left text-xs sm:text-sm">
                  <thead className="border-b border-slate-200 bg-slate-50 font-semibold text-slate-700">
                    <tr>
                      <th className="px-4 py-2.5">Jenis Pupuk</th>
                      <th className="px-4 py-2.5 text-right">Qty</th>
                      <th className="px-4 py-2.5 text-right">Subtotal</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {receiptTarget.items.map((item) => (
                      <tr key={item.id}>
                        <td className="px-4 py-3 font-semibold text-slate-900">
                          {FERTILIZER_LABELS[item.jenisPupuk]}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-800 whitespace-nowrap">
                          {formatNumber(item.jumlahKg)} kg
                          <span className="ml-1.5 text-[11px] text-slate-500">
                            ({formatZak(item.jumlahKg, item.jenisPupuk)})
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right font-mono font-semibold tabular-nums text-slate-900 whitespace-nowrap">
                          {formatRp(item.totalBayar)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot className="border-t-2 border-slate-200 bg-slate-50 font-bold text-slate-900">
                    <tr>
                      <td className="px-4 py-3">TOTAL</td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums whitespace-nowrap">
                        {formatKg(receiptTarget.totalKg)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-base tabular-nums text-emerald-800 whitespace-nowrap">
                        {formatRp(receiptTarget.totalBayar)}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>

              {/* Catatan & Signature Row */}
              <div className="mt-4 space-y-4">
                {receiptTarget.catatan && (
                  <p className="text-xs text-slate-700">
                    <span className="font-semibold text-slate-800">Catatan:</span>{' '}
                    {receiptTarget.catatan}
                  </p>
                )}

                <div className="grid grid-cols-2 gap-8 pt-4 text-center text-xs text-slate-600">
                  <div>
                    <p>Petani Penerima</p>
                    <div className="mx-auto mt-10 max-w-[200px] border-b border-slate-400" />
                    <p className="mt-1.5 font-semibold text-slate-800">
                      {receiptTarget.farmerNama}
                    </p>
                  </div>
                  <div>
                    <p>Petugas Kios</p>
                    <div className="mx-auto mt-10 max-w-[200px] border-b border-slate-400" />
                    <p className="mt-1.5 font-semibold text-slate-800">{settings.namaKios}</p>
                  </div>
                </div>
              </div>
            </div>

            {/* Fixed Modal Footer Buttons */}
            <div className="no-print flex shrink-0 items-center justify-end gap-2 border-t border-slate-200 bg-slate-50 px-6 py-3">
              <button
                type="button"
                onClick={() => setReceiptTarget(null)}
                className="rounded-md border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100"
              >
                Tutup
              </button>
              <button
                type="button"
                onClick={() => {
                  const esc = (s: string | number) =>
                    String(s ?? '')
                      .replace(/&/g, '&amp;')
                      .replace(/</g, '&lt;')
                      .replace(/>/g, '&gt;');
                  const rowsHtml = receiptTarget.items
                    .map(
                      (item) => `
                        <tr>
                          <td><strong>${esc(FERTILIZER_LABELS[item.jenisPupuk])}</strong></td>
                          <td class="r num">${esc(formatNumber(item.jumlahKg))} kg <span class="muted">(${esc(formatZak(item.jumlahKg, item.jenisPupuk))})</span></td>
                          <td class="r num bold">${esc(formatRp(item.totalBayar))}</td>
                        </tr>`
                    )
                    .join('');
                  const html = `<!doctype html><html lang="id"><head><meta charset="utf-8" /><title>Nota ${esc(receiptTarget.nomorNota)}</title><style>
                    @page { size: A4 portrait; margin: 14mm; }
                    * { box-sizing: border-box; }
                    body { margin: 0; font-family: "Segoe UI", Arial, sans-serif; color: #0f172a; font-size: 10pt; line-height: 1.4; }
                    .kop { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #0f172a; padding-bottom: 10px; }
                    .kop h1 { margin: 0; font-size: 15pt; }
                    .kop p { margin: 2px 0 0; font-size: 8.5pt; color: #475569; }
                    .right { text-align: right; }
                    .info { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px 14px; margin-top: 12px; border: 1px solid #cbd5e1; background: #f8fafc; padding: 8px 12px; font-size: 8.5pt; }
                    .info label { display: block; color: #64748b; font-size: 7.5pt; }
                    .info strong { display: block; margin-top: 1px; color: #0f172a; }
                    table { width: 100%; border-collapse: collapse; margin-top: 14px; font-size: 9.5pt; }
                    th, td { border: 1px solid #cbd5e1; padding: 8px 10px; text-align: left; }
                    th { background: #f1f5f9; font-size: 8.5pt; color: #334155; }
                    tfoot td { background: #f8fafc; font-weight: 700; border-top: 2px solid #94a3b8; }
                    .r { text-align: right; }
                    .num { font-family: "Consolas", monospace; font-variant-numeric: tabular-nums; white-space: nowrap; }
                    .bold { font-weight: 700; }
                    .muted { color: #64748b; font-size: 8pt; font-family: "Segoe UI", Arial, sans-serif; }
                    .total-rp { font-size: 11pt; color: #065f46; }
                    .note { margin-top: 10px; font-size: 8.5pt; color: #334155; }
                    .sig { margin-top: 28px; display: flex; justify-content: space-between; text-align: center; font-size: 9pt; }
                    .sig > div { width: 42%; }
                    .sig-line { margin-top: 46px; border-bottom: 1px solid #475569; }
                  </style></head><body>
                    <div class="kop">
                      <div>
                        <h1>${esc(settings.namaKios)}</h1>
                        <p>Desa ${esc(settings.desa || '-')}${settings.kecamatan ? ` · Kec. ${esc(settings.kecamatan)}` : ''}${settings.kabupaten ? ` · ${esc(settings.kabupaten)}` : ''}</p>
                      </div>
                      <div class="right">
                        <div style="font-size:8pt;font-weight:700;color:#065f46;">NOTA PENYALURAN PUPUK</div>
                        <div class="num bold">${esc(receiptTarget.nomorNota)}</div>
                        <div style="font-size:8.5pt;color:#475569;">${esc(formatDateId(receiptTarget.tanggal))} · ${esc(receiptTarget.metodeBayar)}</div>
                      </div>
                    </div>
                    <div class="info">
                      <div><label>Nama Petani</label><strong>${esc(receiptTarget.farmerNama)}</strong></div>
                      <div><label>NIK</label><strong class="num">${esc(receiptTarget.farmerNik || '-')}</strong></div>
                      <div><label>Poktan</label><strong>${esc(receiptTarget.poktan)}</strong></div>
                      <div><label>Wilayah / Dusun</label><strong>${esc(receiptTarget.wilayah)}</strong></div>
                    </div>
                    <table>
                      <thead><tr><th>Jenis Pupuk</th><th class="r">Qty</th><th class="r">Subtotal</th></tr></thead>
                      <tbody>${rowsHtml}</tbody>
                      <tfoot><tr><td>TOTAL</td><td class="r num">${esc(formatKg(receiptTarget.totalKg))}</td><td class="r num total-rp">${esc(formatRp(receiptTarget.totalBayar))}</td></tr></tfoot>
                    </table>
                    ${receiptTarget.catatan ? `<p class="note"><strong>Catatan:</strong> ${esc(receiptTarget.catatan)}</p>` : ''}
                    <div class="sig">
                      <div><p>Petani Penerima</p><div class="sig-line"></div><p><strong>${esc(receiptTarget.farmerNama)}</strong></p></div>
                      <div><p>Petugas Kios</p><div class="sig-line"></div><p><strong>${esc(settings.namaKios)}</strong></p></div>
                    </div>
                  </body></html>`;
                  const existing = document.getElementById('kdmp-nota-print-frame');
                  if (existing) existing.remove();
                  const iframe = document.createElement('iframe');
                  iframe.id = 'kdmp-nota-print-frame';
                  iframe.style.position = 'fixed';
                  iframe.style.width = '0';
                  iframe.style.height = '0';
                  iframe.style.border = '0';
                  document.body.appendChild(iframe);
                  const doc = iframe.contentWindow?.document;
                  if (doc && iframe.contentWindow) {
                    doc.open();
                    doc.write(html);
                    doc.close();
                    setTimeout(() => {
                      iframe.contentWindow?.focus();
                      iframe.contentWindow?.print();
                    }, 150);
                  }
                }}
                className="inline-flex items-center gap-1.5 rounded-md bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800"
              >
                <Printer className="h-3.5 w-3.5" />
                Cetak Nota
              </button>
            </div>
          </div>
        </div>
      )}

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Hapus Seluruh Nota Penyaluran?"
        description={
          deleteTarget
            ? `Nota ${deleteTarget.nomorNota} untuk ${deleteTarget.farmerNama} (${deleteTarget.items.length} jenis pupuk, total ${formatKg(deleteTarget.totalKg)}) akan dihapus dan seluruh kuota terkait akan dikembalikan.`
            : ''
        }
        confirmLabel="Hapus Nota"
        variant="danger"
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget) onDeleteReceipt(deleteTarget.nomorNota);
          setDeleteTarget(null);
        }}
      />
    </div>
  );
}
