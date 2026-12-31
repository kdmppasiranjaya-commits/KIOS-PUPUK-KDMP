import { useCallback, useMemo, useState } from 'react';
import {
  Plus,
  Search,
  Download,
  Trash2,
  Pencil,
  AlertCircle,
  CheckCircle2,
  X,
  HardDrive,
  FileText,
  RefreshCw,
  ExternalLink,
  FileSpreadsheet,
} from 'lucide-react';
import {
  DistributionRecord,
  ErdkkParseResult,
  FarmerQuota,
  ProcessedErdkkFile,
} from '../types/fertilizer';
import {
  calculateFarmerUsageMap,
  downloadCsv,
  formatKg,
  formatNumber,
  formatPct,
  generateId,
  getFarmerTotalQuota,
} from '../utils/format';
import { NumericInput } from './NumericInput';
import { downloadExcelWorkbook } from '../utils/exportExcel';
import {
  downloadDrivePdfAsBase64,
  DriveApiError,
  DrivePdfFile,
  formatDriveFileSize,
  listDrivePdfFiles,
} from '../lib/driveApi';
import { isStaticPagesHost } from '../lib/browserLocalAuth';
import { ConfirmModal } from './ConfirmModal';

interface ErdkkViewProps {
  accessToken: string | null;
  onAuthExpired: () => void;
  farmers: FarmerQuota[];
  distributions: DistributionRecord[];
  processedFiles: ProcessedErdkkFile[];
  onAddFarmer: (farmer: FarmerQuota) => void;
  onUpdateFarmer: (farmer: FarmerQuota) => void;
  onDeleteFarmer: (farmerId: string) => void;
  onImportFarmers: (imported: FarmerQuota[], mode: 'add_new' | 'merge' | 'replace') => void;
  onMarkFilesProcessed: (files: ProcessedErdkkFile[]) => void;
  onResetProcessedFiles: () => void;
  onUpdateLocationMeta?: (meta: { desa?: string; kecamatan?: string; kabupaten?: string; tahun?: number }) => void;
}

const normNik = (s: string) => (s || '').replace(/\D/g, '').trim();
const normText = (s: string) => (s || '').toLowerCase().replace(/\s+/g, ' ').trim();

function matchesExistingFarmer(
  candidate: { nik: string; nama: string; poktan: string },
  existing: Array<{ nik: string; nama: string; poktan: string }>
): boolean {
  const cNik = normNik(candidate.nik);
  if (cNik.length >= 6) {
    if (existing.some((x) => normNik(x.nik) === cNik)) return true;
  }
  const cNama = normText(candidate.nama);
  const cPoktan = normText(candidate.poktan || '-');
  return existing.some(
    (x) =>
      normText(x.nama) === cNama &&
      normText(x.poktan || '-') === cPoktan &&
      (cNik.length < 6 || normNik(x.nik).length < 6)
  );
}

interface FarmerFormState {
  id?: string;
  nik: string;
  nama: string;
  poktan: string;
  gapoktan: string;
  wilayah: string;
  komoditas: string;
  luasHa: string;
  kuotaUreaKg: string;
  kuotaNpkKg: string;
  kuotaNpkFormulaKg: string;
  kuotaOrganikKg: string;
  periodeTanam: string;
}

const EMPTY_FORM: FarmerFormState = {
  nik: '',
  nama: '',
  poktan: '',
  gapoktan: '',
  wilayah: '',
  komoditas: 'Padi',
  luasHa: '0.5',
  kuotaUreaKg: '0',
  kuotaNpkKg: '0',
  kuotaNpkFormulaKg: '0',
  kuotaOrganikKg: '0',
  periodeTanam: 'MT1–MT2',
};

export function ErdkkView({
  accessToken,
  onAuthExpired,
  farmers,
  distributions,
  processedFiles,
  onAddFarmer,
  onUpdateFarmer,
  onDeleteFarmer,
  onImportFarmers,
  onMarkFilesProcessed,
  onResetProcessedFiles,
  onUpdateLocationMeta,
}: ErdkkViewProps) {
  const [search, setSearch] = useState('');
  const [filterWilayah, setFilterWilayah] = useState('all');
  const [filterPoktan, setFilterPoktan] = useState('all');

  const [isParsing, setIsParsing] = useState(false);
  const [parseError, setParseError] = useState<string | null>(null);
  const [parseResult, setParseResult] = useState<ErdkkParseResult | null>(null);
  const [pendingProcessedMeta, setPendingProcessedMeta] = useState<ProcessedErdkkFile[]>([]);
  const [importNotice, setImportNotice] = useState<string | null>(null);

  // Google Drive PDF Browser state (multi-select batch)
  const [showDriveModal, setShowDriveModal] = useState(false);
  const [driveFiles, setDriveFiles] = useState<DrivePdfFile[]>([]);
  const [driveSearch, setDriveSearch] = useState('');
  const [driveLoading, setDriveLoading] = useState(false);
  const [driveError, setDriveError] = useState<string | null>(null);
  const [driveNeedsReauth, setDriveNeedsReauth] = useState(false);
  const [selectedDriveMap, setSelectedDriveMap] = useState<Record<string, DrivePdfFile>>({});
  const [batchProgress, setBatchProgress] = useState<{
    current: number;
    total: number;
    fileName: string;
  } | null>(null);
  const [batchSummary, setBatchSummary] = useState<
    Array<{
      fileName: string;
      status: 'ok' | 'skipped' | 'error';
      count: number;
      error?: string;
    }>
  >([]);
  const [farmerSourceLabels, setFarmerSourceLabels] = useState<string[]>([]);

  const [showFormModal, setShowFormModal] = useState(false);
  const [formState, setFormState] = useState<FarmerFormState>(EMPTY_FORM);
  const [formError, setFormError] = useState<string | null>(null);

  const [deleteTarget, setDeleteTarget] = useState<FarmerQuota | null>(null);
  const [confirmReplaceImport, setConfirmReplaceImport] = useState(false);

  const usageMap = useMemo(() => calculateFarmerUsageMap(distributions), [distributions]);

  const wilayahOptions = useMemo(
    () => Array.from(new Set(farmers.map((f) => f.wilayah))).sort(),
    [farmers]
  );
  const poktanOptions = useMemo(
    () => Array.from(new Set(farmers.map((f) => f.poktan))).sort(),
    [farmers]
  );

  const filteredFarmers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return farmers.filter((f) => {
      if (filterWilayah !== 'all' && f.wilayah !== filterWilayah) return false;
      if (filterPoktan !== 'all' && f.poktan !== filterPoktan) return false;
      if (!q) return true;
      return (
        f.nama.toLowerCase().includes(q) ||
        f.nik.toLowerCase().includes(q) ||
        f.poktan.toLowerCase().includes(q) ||
        f.wilayah.toLowerCase().includes(q) ||
        f.komoditas.toLowerCase().includes(q)
      );
    });
  }, [farmers, search, filterWilayah, filterPoktan]);

  const fetchDrivePdfs = useCallback(
    async (queryText = '') => {
      if (!accessToken) {
        setDriveNeedsReauth(true);
        setDriveError('Sesi Google perlu diperbarui untuk mengakses file di Google Drive.');
        return;
      }
      setDriveLoading(true);
      setDriveError(null);
      setDriveNeedsReauth(false);
      try {
        const files = await listDrivePdfFiles(accessToken, queryText);
        setDriveFiles(files);
      } catch (err) {
        if (err instanceof DriveApiError && (err.status === 401 || err.status === 403)) {
          setDriveNeedsReauth(true);
          setDriveError(
            'Izin akses Google Drive belum tersedia atau sesi telah berakhir. Silakan masuk ulang dengan akun Google untuk memberikan izin membaca PDF dari Google Drive.'
          );
        } else {
          setDriveError(
            err instanceof Error
              ? err.message
              : 'Gagal memuat daftar file PDF dari Google Drive.'
          );
        }
      } finally {
        setDriveLoading(false);
      }
    },
    [accessToken]
  );

  const handleOpenDrivePicker = () => {
    setShowDriveModal(true);
    setParseError(null);
    setImportNotice(null);
    setDriveError(null);
    void fetchDrivePdfs(driveSearch);
  };

  const toggleDriveSelection = (file: DrivePdfFile) => {
    setSelectedDriveMap((prev) => {
      const next = { ...prev };
      if (next[file.id]) {
        delete next[file.id];
      } else {
        next[file.id] = file;
      }
      return next;
    });
  };

  const selectedDriveList = useMemo(
    () => Object.values(selectedDriveMap),
    [selectedDriveMap]
  );

  const findProcessedInfo = useCallback(
    (file: DrivePdfFile) =>
      processedFiles.find(
        (p) =>
          (p.fileId && p.fileId === file.id) ||
          p.fileName.toLowerCase().trim() === file.name.toLowerCase().trim()
      ) || null,
    [processedFiles]
  );

  const unprocessedDriveFiles = useMemo(
    () => driveFiles.filter((f) => !findProcessedInfo(f)),
    [driveFiles, findProcessedInfo]
  );

  const allUnprocessedSelected = useMemo(
    () =>
      unprocessedDriveFiles.length > 0 &&
      unprocessedDriveFiles.every((f) => Boolean(selectedDriveMap[f.id])),
    [unprocessedDriveFiles, selectedDriveMap]
  );

  const handleToggleSelectAllVisible = () => {
    const targets = unprocessedDriveFiles.length > 0 ? unprocessedDriveFiles : driveFiles;
    const allTargetsSelected =
      targets.length > 0 && targets.every((f) => Boolean(selectedDriveMap[f.id]));
    setSelectedDriveMap((prev) => {
      const next = { ...prev };
      if (allTargetsSelected) {
        for (const f of targets) delete next[f.id];
      } else {
        for (const f of targets) next[f.id] = f;
      }
      return next;
    });
  };

  // Annotate parsed rows as new vs already existing (also deduplicates inside the batch)
  const previewAnalysis = useMemo(() => {
    if (!parseResult) return { rows: [], newCount: 0, existingCount: 0 };
    const seen: Array<{ nik: string; nama: string; poktan: string }> = [...farmers];
    let newCount = 0;
    let existingCount = 0;
    const rows = parseResult.farmers.map((f, idx) => {
      const isDup = matchesExistingFarmer(f, seen);
      if (isDup) {
        existingCount += 1;
      } else {
        newCount += 1;
        seen.push(f);
      }
      return {
        farmer: f,
        sourceFile: f.sourceFile || farmerSourceLabels[idx] || '-',
        isExisting: isDup,
      };
    });
    return { rows, newCount, existingCount };
  }, [parseResult, farmers, farmerSourceLabels]);

  const handleProcessDriveBatch = async (
    filesToProcess: DrivePdfFile[],
    forceReprocess = false
  ) => {
    if (!accessToken) {
      setDriveNeedsReauth(true);
      return;
    }
    if (filesToProcess.length === 0) return;

    if (isStaticPagesHost()) {
      setShowDriveModal(false);
      setImportNotice(null);
      setBatchSummary([]);
      setParseError(
        'Pembacaan PDF e-RDKK otomatis memerlukan server backend aktif, sehingga tidak tersedia di halaman statis GitHub Pages. Buka aplikasi melalui tautan resmi AI Studio untuk mengekstrak PDF otomatis, atau gunakan tombol Impor Excel/CSV / Tambah Petani.'
      );
      return;
    }

    setShowDriveModal(false);
    setParseError(null);
    setImportNotice(null);
    setBatchSummary([]);
    setIsParsing(true);

    const summary: Array<{
      fileName: string;
      status: 'ok' | 'skipped' | 'error';
      count: number;
      error?: string;
    }> = [];

    // 1. Skip already-processed PDF files automatically (saves Gemini API quota!)
    const queue: DrivePdfFile[] = [];
    for (const file of filesToProcess) {
      const already = !forceReprocess ? findProcessedInfo(file) : null;
      if (already) {
        summary.push({
          fileName: file.name,
          status: 'skipped',
          count: already.farmerCount,
          error: 'Dilewati (sudah pernah diproses)',
        });
        continue;
      }
      if (file.size > 15 * 1024 * 1024) {
        summary.push({
          fileName: file.name,
          status: 'error',
          count: 0,
          error: 'Ukuran file melebihi batas maksimal 15 MB',
        });
        continue;
      }
      queue.push(file);
    }

    if (queue.length === 0) {
      setBatchProgress(null);
      setBatchSummary(summary);
      setIsParsing(false);
      setSelectedDriveMap({});
      setImportNotice(
        'Semua file PDF yang dipilih sudah pernah diproses sebelumnya sehingga tidak diproses ulang.'
      );
      return;
    }

    // 2. Group PDFs into chunks of up to 4 files (<= ~14 MB base64) to minimize API calls
    const chunks: DrivePdfFile[][] = [];
    let currentChunk: DrivePdfFile[] = [];
    let currentBytes = 0;
    for (const file of queue) {
      const estSize = file.size || 500_000;
      if (
        currentChunk.length >= 4 ||
        (currentChunk.length > 0 && currentBytes + estSize > 10 * 1024 * 1024)
      ) {
        chunks.push(currentChunk);
        currentChunk = [];
        currentBytes = 0;
      }
      currentChunk.push(file);
      currentBytes += estSize;
    }
    if (currentChunk.length > 0) chunks.push(currentChunk);

    const combinedFarmers: ErdkkParseResult['farmers'] = [];
    const combinedSources: string[] = [];
    const combinedWarnings: string[] = [];
    const succeededMeta: ProcessedErdkkFile[] = [];
    let firstMeta: ErdkkParseResult['metadata'] | null = null;
    let authFailed = false;
    let hitRateLimit = false;
    let rateLimitMessage = '';
    let processedCount = 0;

    for (let cIdx = 0; cIdx < chunks.length; cIdx++) {
      const chunk = chunks[cIdx];
      const chunkLabel =
        chunk.length === 1
          ? chunk[0].name
          : `${chunk.length} file sekaligus (${chunk.map((f) => f.name).join(', ')})`;

      setBatchProgress({
        current: processedCount + 1,
        total: queue.length,
        fileName: chunkLabel,
      });

      // Download all PDFs in this chunk from Google Drive
      const downloaded: Array<{ file: DrivePdfFile; pdfBase64: string }> = [];
      for (const file of chunk) {
        try {
          const base64 = await downloadDrivePdfAsBase64(accessToken, file.id);
          downloaded.push({ file, pdfBase64: base64 });
        } catch (err) {
          if (err instanceof DriveApiError && (err.status === 401 || err.status === 403)) {
            authFailed = true;
            summary.push({
              fileName: file.name,
              status: 'error',
              count: 0,
              error: 'Izin akses Google Drive berakhir',
            });
            break;
          }
          summary.push({
            fileName: file.name,
            status: 'error',
            count: 0,
            error: err instanceof Error ? err.message : 'Gagal mengunduh file dari Drive',
          });
        }
      }

      if (authFailed) break;
      if (downloaded.length === 0) {
        processedCount += chunk.length;
        continue;
      }

      try {
        const res = await fetch('/api/erdkk/parse-batch', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            files: downloaded.map((d) => ({
              pdfBase64: d.pdfBase64,
              fileName: d.file.name,
            })),
          }),
        });

        const rawText = await res.text();
        let data: Record<string, unknown> | null = null;
        try {
          data = rawText ? (JSON.parse(rawText) as Record<string, unknown>) : null;
        } catch {
          const isHtml = /^\s*</.test(rawText);
          if (res.status === 404 || res.status === 405) {
            throw new Error(
              'Layanan pembacaan PDF otomatis tidak tersedia di hosting ini. Buka aplikasi lewat tautan resmi AI Studio.'
            );
          }
          if (res.status === 413) {
            throw new Error(
              'Ukuran batch PDF terlalu besar untuk diproses sekaligus. Coba pilih lebih sedikit file (1–2 PDF).'
            );
          }
          if (res.status === 502 || res.status === 504) {
            throw new Error(
              `Server kehabisan waktu saat memproses batch PDF (HTTP ${res.status}). Coba pilih 1–2 file sekaligus.`
            );
          }
          throw new Error(
            isHtml
              ? `Server mengembalikan halaman error HTML (HTTP ${res.status}), bukan data hasil pembacaan PDF.`
              : `Format respons server tidak valid (HTTP ${res.status}).`
          );
        }
        if (res.status === 429 || data?.code === 'RATE_LIMIT') {
          hitRateLimit = true;
          rateLimitMessage = String(
            data?.error ||
              'Kuota harian gratis API Gemini sedang penuh (429). Silakan coba lagi nanti atau pilih API key berbayar di panel Settings > Secrets.'
          );
          for (const d of downloaded) {
            summary.push({
              fileName: d.file.name,
              status: 'error',
              count: 0,
              error: 'Terhenti: kuota harian API Gemini penuh (429)',
            });
          }
          // Mark remaining chunks as stopped so user sees clearly what wasn't run
          for (let rIdx = cIdx + 1; rIdx < chunks.length; rIdx++) {
            for (const f of chunks[rIdx]) {
              summary.push({
                fileName: f.name,
                status: 'error',
                count: 0,
                error: 'Belum diproses (menunggu kuota API pulih)',
              });
            }
          }
          break;
        }

        if (!res.ok) {
          throw new Error(String(data?.error || 'Gagal membaca isi dokumen PDF e-RDKK.'));
        }

        const parsed = data as unknown as ErdkkParseResult;
        if (!firstMeta) firstMeta = parsed.metadata;

        // Count farmers per source file in this chunk
        const countByFile = new Map<string, number>();
        for (const farmer of parsed.farmers) {
          const srcName = farmer.sourceFile || downloaded[0].file.name;
          combinedFarmers.push({ ...farmer, sourceFile: srcName });
          combinedSources.push(srcName);
          countByFile.set(srcName, (countByFile.get(srcName) || 0) + 1);
        }

        for (const w of parsed.warnings) {
          combinedWarnings.push(chunk.length > 1 ? `[Batch ${cIdx + 1}] ${w}` : w);
        }

        const nowIso = new Date().toISOString();
        for (const d of downloaded) {
          const matchedCount =
            countByFile.get(d.file.name) ??
            Array.from(countByFile.entries()).find(
              ([k]) => k.toLowerCase().trim() === d.file.name.toLowerCase().trim()
            )?.[1] ??
            (downloaded.length === 1 ? parsed.farmers.length : 0);
          summary.push({
            fileName: d.file.name,
            status: 'ok',
            count: matchedCount,
          });
          succeededMeta.push({
            fileId: d.file.id,
            fileName: d.file.name,
            processedAt: nowIso,
            farmerCount: matchedCount,
          });
        }
      } catch (err) {
        for (const d of downloaded) {
          summary.push({
            fileName: d.file.name,
            status: 'error',
            count: 0,
            error: err instanceof Error ? err.message : 'Gagal memproses file PDF',
          });
        }
      }

      processedCount += chunk.length;
    }

    setBatchProgress(null);
    setBatchSummary(summary);
    setIsParsing(false);
    setSelectedDriveMap({});

    if (authFailed) {
      setParseError(
        'Izin membaca file Google Drive telah berakhir. Silakan masuk ulang dengan akun Google Anda.'
      );
      onAuthExpired();
      return;
    }

    const okFiles = summary.filter((s) => s.status === 'ok');
    if (hitRateLimit) {
      setParseError(rateLimitMessage);
    }

    if (combinedFarmers.length > 0 && firstMeta) {
      setFarmerSourceLabels(combinedSources);
      setPendingProcessedMeta(succeededMeta);
      setParseResult({
        metadata: {
          ...firstMeta,
          sumberDokumen:
            okFiles.length === 1
              ? okFiles[0].fileName
              : `${okFiles.length} file PDF e-RDKK (${okFiles.map((s) => s.fileName).join(', ')})`,
        },
        farmers: combinedFarmers,
        warnings: combinedWarnings,
      });
    } else if (!hitRateLimit) {
      setParseResult(null);
      setPendingProcessedMeta([]);
      setFarmerSourceLabels([]);
      const firstErr = summary.find((s) => s.status === 'error')?.error;
      setParseError(
        firstErr
          ? `Tidak ada data petani yang berhasil diekstrak. ${firstErr}`
          : 'Tidak ada baris data petani yang terbaca dari file PDF yang dipilih.'
      );
    }
  };

  const commitImport = (mode: 'add_new' | 'replace') => {
    if (!parseResult) return;
    const now = new Date().toISOString();

    const rowsToImport =
      mode === 'add_new'
        ? previewAnalysis.rows.filter((r) => !r.isExisting).map((r) => r.farmer)
        : parseResult.farmers;

    const mapped: FarmerQuota[] = rowsToImport.map((f, idx) => ({
      id: generateId(`pdf_${idx}`),
      nik: f.nik,
      nama: f.nama,
      poktan: f.poktan || '-',
      gapoktan: f.gapoktan || '',
      wilayah: f.wilayah || parseResult.metadata.desa || 'Wilayah Umum',
      komoditas: f.komoditas || 'Padi',
      luasHa: f.luasHa,
      kuotaUreaKg: f.kuotaUreaKg,
      kuotaNpkKg: f.kuotaNpkKg,
      kuotaNpkFormulaKg: f.kuotaNpkFormulaKg,
      kuotaOrganikKg: f.kuotaOrganikKg,
      periodeTanam: f.periodeTanam || `Tahunan ${parseResult.metadata.tahun}`,
      sumber: 'pdf_erdkk',
      updatedAt: now,
    }));

    if (mode === 'replace' || mapped.length > 0) {
      onImportFarmers(mapped, mode);
    }

    if (pendingProcessedMeta.length > 0) {
      onMarkFilesProcessed(pendingProcessedMeta);
    }

    if (onUpdateLocationMeta) {
      onUpdateLocationMeta({
        desa: parseResult.metadata.desa || undefined,
        kecamatan: parseResult.metadata.kecamatan || undefined,
        kabupaten: parseResult.metadata.kabupaten || undefined,
        tahun: parseResult.metadata.tahun || undefined,
      });
    }

    if (mode === 'replace') {
      setImportNotice(
        `Berhasil mengganti seluruh data master dengan ${mapped.length} petani dari "${parseResult.metadata.sumberDokumen}".`
      );
    } else if (mapped.length === 0) {
      setImportNotice(
        `Seluruh ${previewAnalysis.existingCount} petani dari "${parseResult.metadata.sumberDokumen}" sudah terdaftar. File ditandai selesai sehingga tidak akan diproses ulang.`
      );
    } else {
      setImportNotice(
        `Berhasil menambahkan ${mapped.length} petani baru${
          previewAnalysis.existingCount > 0
            ? ` (${previewAnalysis.existingCount} petani yang sudah ada dilewati)`
            : ''
        } dari "${parseResult.metadata.sumberDokumen}".`
      );
    }

    setParseResult(null);
    setPendingProcessedMeta([]);
    setConfirmReplaceImport(false);
  };

  const openAddModal = () => {
    setFormState(EMPTY_FORM);
    setFormError(null);
    setShowFormModal(true);
  };

  const openEditModal = (farmer: FarmerQuota) => {
    setFormState({
      id: farmer.id,
      nik: farmer.nik,
      nama: farmer.nama,
      poktan: farmer.poktan,
      gapoktan: farmer.gapoktan,
      wilayah: farmer.wilayah,
      komoditas: farmer.komoditas,
      luasHa: String(farmer.luasHa),
      kuotaUreaKg: String(farmer.kuotaUreaKg),
      kuotaNpkKg: String(farmer.kuotaNpkKg),
      kuotaNpkFormulaKg: String(farmer.kuotaNpkFormulaKg),
      kuotaOrganikKg: String(farmer.kuotaOrganikKg),
      periodeTanam: farmer.periodeTanam,
    });
    setFormError(null);
    setShowFormModal(true);
  };

  const handleSaveForm = (e: React.FormEvent) => {
    e.preventDefault();
    if (!formState.nama.trim()) {
      setFormError('Nama petani wajib diisi.');
      return;
    }
    if (!formState.wilayah.trim()) {
      setFormError('Wilayah / dusun petani wajib diisi.');
      return;
    }

    const now = new Date().toISOString();
    const record: FarmerQuota = {
      id: formState.id || generateId('f'),
      nik: formState.nik.trim(),
      nama: formState.nama.trim(),
      poktan: formState.poktan.trim() || '-',
      gapoktan: formState.gapoktan.trim(),
      wilayah: formState.wilayah.trim(),
      komoditas: formState.komoditas.trim() || 'Padi',
      luasHa: Math.max(0, Number(formState.luasHa) || 0),
      kuotaUreaKg: Math.max(0, Math.round(Number(formState.kuotaUreaKg) || 0)),
      kuotaNpkKg: Math.max(0, Math.round(Number(formState.kuotaNpkKg) || 0)),
      kuotaNpkFormulaKg: Math.max(0, Math.round(Number(formState.kuotaNpkFormulaKg) || 0)),
      kuotaOrganikKg: Math.max(0, Math.round(Number(formState.kuotaOrganikKg) || 0)),
      periodeTanam: formState.periodeTanam.trim() || 'Tahunan',
      sumber: 'manual',
      updatedAt: now,
    };

    if (formState.id) {
      onUpdateFarmer(record);
    } else {
      onAddFarmer(record);
    }
    setShowFormModal(false);
  };

  const buildErdkkExportMatrix = () => {
    const headers = [
      'NIK',
      'Nama Petani',
      'Poktan',
      'Gapoktan',
      'Wilayah',
      'Komoditas',
      'Luas (Ha)',
      'Kuota Urea (kg)',
      'Tersalur Urea (kg)',
      'Sisa Urea (kg)',
      'Kuota NPK (kg)',
      'Tersalur NPK (kg)',
      'Sisa NPK (kg)',
      'Kuota NPK Formula (kg)',
      'Tersalur NPK Formula (kg)',
      'Sisa NPK Formula (kg)',
      'Kuota Organik (kg)',
      'Tersalur Organik (kg)',
      'Sisa Organik (kg)',
      'Total Kuota (kg)',
      'Total Tersalur (kg)',
      'Total Sisa (kg)',
      'Periode Tanam',
    ];
    const rows = filteredFarmers.map((f) => {
      const u = usageMap[f.id] || { urea: 0, npk: 0, npk_formula: 0, organik: 0 };
      const totalKuota = getFarmerTotalQuota(f);
      const totalSalur = u.urea + u.npk + u.npk_formula + u.organik;
      return [
        f.nik,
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
        u.npk_formula,
        Math.max(0, f.kuotaNpkFormulaKg - u.npk_formula),
        f.kuotaOrganikKg,
        u.organik,
        Math.max(0, f.kuotaOrganikKg - u.organik),
        totalKuota,
        totalSalur,
        Math.max(0, totalKuota - totalSalur),
        f.periodeTanam,
      ];
    });
    return { headers, rows };
  };

  const handleExportCsv = () => {
    const { headers, rows } = buildErdkkExportMatrix();
    downloadCsv(
      `master-erdkk-kdmp-${new Date().toISOString().slice(0, 10)}.csv`,
      headers,
      rows
    );
  };

  const handleExportExcel = () => {
    const { headers, rows } = buildErdkkExportMatrix();
    downloadExcelWorkbook(`master-erdkk-kdmp-${new Date().toISOString().slice(0, 10)}.xlsx`, [
      {
        name: 'Data e-RDKK',
        title: 'DATA MASTER e-RDKK & SISA KUOTA PETANI',
        subtitle: `Total ${filteredFarmers.length} petani · Diekspor ${new Date().toISOString().slice(0, 10)}`,
        headers,
        rows,
        columnFormats: [
          'text',
          'text',
          'text',
          'text',
          'text',
          'text',
          'decimal',
          'int',
          'int',
          'int',
          'int',
          'int',
          'int',
          'int',
          'int',
          'int',
          'int',
          'int',
          'int',
          'int',
          'int',
          'int',
          'text',
        ],
      },
    ]);
  };

  return (
    <div className="space-y-6">
      {/* Google Drive PDF Selector Zone */}
      <section className="rounded-lg border border-slate-200 bg-white p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-2xl">
            <h2 className="font-display text-base font-bold text-slate-900">
              Ambil Dokumen e-RDKK (PDF) Langsung dari Google Drive
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              Pilih satu atau beberapa file PDF e-RDKK sekaligus langsung dari Google Drive Anda tanpa membuka file explorer perangkat. Sistem akan membaca seluruh tabel petani, NIK, Poktan, wilayah, luas lahan, serta kuota pupuk secara berurutan lalu menggabungkannya dalam satu pratinjau.
            </p>
            {isStaticPagesHost() && (
              <p className="mt-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                Catatan: Pembacaan PDF otomatis memerlukan server aktif (tersedia melalui tautan resmi AI Studio), bukan halaman HTML statis GitHub Pages. Di sini Anda tetap dapat menambahkan data lewat <strong>Impor Excel/CSV</strong> atau <strong>Tambah Petani</strong>.
              </p>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleOpenDrivePicker}
              disabled={isParsing}
              className="inline-flex items-center gap-2 rounded-md bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-emerald-800 disabled:opacity-60 whitespace-nowrap"
            >
              <HardDrive className="h-4 w-4" />
              {isParsing ? 'Membaca PDF dari Drive...' : 'Pilih PDF dari Google Drive'}
            </button>
          </div>
        </div>

        {isParsing && batchProgress && (
          <div className="mt-4 space-y-2 rounded-md border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-700">
            <div className="flex items-center justify-between gap-2 text-xs font-medium">
              <span className="truncate">
                Memproses file {batchProgress.current} dari {batchProgress.total}:{' '}
                <strong>{batchProgress.fileName}</strong>
              </span>
              <span className="font-mono tabular-nums text-slate-500 shrink-0">
                {Math.round((batchProgress.current / batchProgress.total) * 100)}%
              </span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
              <div
                className="h-full bg-emerald-700 transition-all"
                style={{
                  width: `${Math.max(8, (batchProgress.current / batchProgress.total) * 100)}%`,
                }}
              />
            </div>
          </div>
        )}

        {!isParsing && batchSummary.length > 0 && (
          <div className="mt-4 rounded-md border border-slate-200 bg-slate-50 px-4 py-3">
            <p className="text-xs font-semibold text-slate-700">
              Ringkasan pembacaan (
              {batchSummary.filter((s) => s.status === 'ok').length} berhasil
              {batchSummary.filter((s) => s.status === 'skipped').length > 0
                ? `, ${batchSummary.filter((s) => s.status === 'skipped').length} dilewati`
                : ''}
              {' '}dari {batchSummary.length} file):
            </p>
            <ul className="mt-1.5 space-y-1 text-xs">
              {batchSummary.map((item, idx) => (
                <li
                  key={`${item.fileName}_${idx}`}
                  className={`flex flex-wrap items-center justify-between gap-2 ${
                    item.status === 'ok'
                      ? 'text-slate-700'
                      : item.status === 'skipped'
                      ? 'text-slate-500'
                      : 'text-red-700'
                  }`}
                >
                  <span className="truncate font-medium">{item.fileName}</span>
                  <span className="font-mono tabular-nums shrink-0">
                    {item.status === 'ok'
                      ? `${item.count} petani terbaca`
                      : item.error || 'Gagal'}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {parseError && (
          <div
            role="alert"
            className="mt-4 flex items-start gap-2.5 rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{parseError}</span>
          </div>
        )}

        {importNotice && (
          <div className="mt-4 flex items-start gap-2.5 rounded-md border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
            <span>{importNotice}</span>
          </div>
        )}

        {/* Parsed PDF Preview */}
        {parseResult && (
          <div className="mt-5 border-t border-slate-200 pt-5">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <h3 className="font-display text-sm font-bold text-slate-900">
                  Hasil Pembacaan: {parseResult.metadata.sumberDokumen}
                </h3>
                <p className="mt-0.5 text-xs text-slate-600">
                  {parseResult.metadata.desa || '-'} · Kec. {parseResult.metadata.kecamatan || '-'} ·{' '}
                  {parseResult.metadata.kabupaten || '-'} · Tahun {parseResult.metadata.tahun} ·{' '}
                  <strong className="text-emerald-800">
                    {previewAnalysis.newCount} petani baru
                  </strong>
                  {previewAnalysis.existingCount > 0 && (
                    <> · {previewAnalysis.existingCount} sudah ada (dilewati)</>
                  )}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setParseResult(null);
                    setPendingProcessedMeta([]);
                  }}
                  className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                >
                  Batalkan
                </button>
                {farmers.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setConfirmReplaceImport(true)}
                    className="rounded-md border border-red-300 bg-white px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50 whitespace-nowrap"
                  >
                    Ganti Seluruh Data
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => commitImport('add_new')}
                  className="rounded-md bg-emerald-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800 whitespace-nowrap"
                >
                  {previewAnalysis.newCount > 0
                    ? `Tambahkan Petani Baru (${previewAnalysis.newCount})`
                    : 'Tandai File Selesai (0 Baru)'}
                </button>
              </div>
            </div>

            {parseResult.warnings.length > 0 && (
              <div className="mt-3 rounded-md border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-900">
                <p className="font-semibold">Catatan verifikasi:</p>
                <ul className="mt-1 list-disc pl-4 space-y-0.5">
                  {parseResult.warnings.map((w, i) => (
                    <li key={i}>{w}</li>
                  ))}
                </ul>
              </div>
            )}

            <div className="mt-3 max-h-72 overflow-auto border-y border-slate-200">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 border-b border-slate-200 bg-slate-50 font-semibold text-slate-600">
                  <tr>
                    <th className="px-3 py-2">Status</th>
                    <th className="px-3 py-2">NIK</th>
                    <th className="px-3 py-2">Nama</th>
                    <th className="px-3 py-2">Poktan / Wilayah</th>
                    {batchSummary.filter((s) => s.status === 'ok').length > 1 && (
                      <th className="px-3 py-2">Sumber File</th>
                    )}
                    <th className="px-3 py-2 text-right">Luas</th>
                    <th className="px-3 py-2 text-right">Urea (kg)</th>
                    <th className="px-3 py-2 text-right">NPK (kg)</th>
                    <th className="px-3 py-2 text-right">Formula (kg)</th>
                    <th className="px-3 py-2 text-right">Organik (kg)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {previewAnalysis.rows.map(({ farmer: f, sourceFile, isExisting }, i) => (
                    <tr
                      key={i}
                      className={isExisting ? 'bg-slate-50/70 text-slate-400' : 'hover:bg-slate-50'}
                    >
                      <td className="px-3 py-2 whitespace-nowrap font-medium">
                        {isExisting ? (
                          <span className="text-slate-400">Sudah ada</span>
                        ) : (
                          <span className="text-emerald-700">Baru</span>
                        )}
                      </td>
                      <td className="px-3 py-2 font-mono whitespace-nowrap">{f.nik || '-'}</td>
                      <td
                        className={`px-3 py-2 font-medium whitespace-nowrap ${
                          isExisting ? 'text-slate-500' : 'text-slate-900'
                        }`}
                      >
                        {f.nama}
                      </td>
                      <td className="px-3 py-2">
                        {f.poktan || '-'} · {f.wilayah}
                      </td>
                      {batchSummary.filter((s) => s.status === 'ok').length > 1 && (
                        <td className="px-3 py-2 max-w-[160px] truncate">{sourceFile}</td>
                      )}
                      <td className="px-3 py-2 text-right font-mono tabular-nums">{formatNumber(f.luasHa, 2)}</td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums">{formatNumber(f.kuotaUreaKg)}</td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums">{formatNumber(f.kuotaNpkKg)}</td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums">{formatNumber(f.kuotaNpkFormulaKg)}</td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums">{formatNumber(f.kuotaOrganikKg)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </section>

      {/* Master Data Table */}
      <section className="rounded-lg border border-slate-200 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-6 py-4">
          <div>
            <h2 className="font-display text-base font-bold text-slate-900">
              Data Master Petani &amp; Kuota e-RDKK
            </h2>
            <p className="text-xs text-slate-500">
              Menampilkan {filteredFarmers.length} dari {farmers.length} petani terdaftar
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleExportCsv}
              disabled={filteredFarmers.length === 0}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5" />
              Unduh CSV
            </button>
            <button
              type="button"
              onClick={handleExportExcel}
              disabled={filteredFarmers.length === 0}
              className="inline-flex items-center gap-1.5 rounded-md border border-emerald-600 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-50 whitespace-nowrap"
            >
              <FileSpreadsheet className="h-3.5 w-3.5" />
              Excel
            </button>
            <button
              type="button"
              onClick={openAddModal}
              className="inline-flex items-center gap-1.5 rounded-md bg-emerald-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-800 whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5" />
              Tambah Petani
            </button>
          </div>
        </div>

        {/* Filter Bar */}
        <div className="grid grid-cols-1 gap-3 border-b border-slate-100 px-5 py-3 sm:grid-cols-2 lg:grid-cols-[1fr_auto_auto] sm:px-6">
          <div className="relative sm:col-span-2 lg:col-span-1">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari nama petani, NIK, poktan, komoditas..."
              className="w-full rounded-md border border-slate-300 bg-white py-2 pr-3 pl-9 text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:outline-none focus:ring-1 focus:ring-emerald-600"
            />
          </div>
          <select
            value={filterWilayah}
            onChange={(e) => setFilterWilayah(e.target.value)}
            aria-label="Filter wilayah"
            className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700 focus:border-emerald-600 focus:outline-none lg:w-44"
          >
            <option value="all">Semua Wilayah</option>
            {wilayahOptions.map((w) => (
              <option key={w} value={w}>
                {w}
              </option>
            ))}
          </select>
          <select
            value={filterPoktan}
            onChange={(e) => setFilterPoktan(e.target.value)}
            aria-label="Filter poktan"
            className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700 focus:border-emerald-600 focus:outline-none lg:w-48"
          >
            <option value="all">Semua Poktan</option>
            {poktanOptions.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>
        </div>

        <div className="overflow-x-auto">
          {filteredFarmers.length === 0 ? (
            <div className="px-6 py-12 text-center">
              <p className="text-sm font-medium text-slate-700">
                {farmers.length === 0
                  ? 'Belum ada data petani e-RDKK tersimpan.'
                  : 'Tidak ada data petani yang cocok dengan pencarian.'}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                {farmers.length === 0
                  ? 'Unggah PDF e-RDKK di atas atau tambahkan petani secara manual.'
                  : 'Coba ubah kata kunci pencarian atau reset filter wilayah/poktan.'}
              </p>
            </div>
          ) : (
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <tr>
                  <th className="px-4 py-3 lg:px-5">Petani &amp; NIK</th>
                  <th className="px-3 py-3">Wilayah / Poktan</th>
                  <th className="px-3 py-3 text-right whitespace-nowrap">Luas</th>
                  <th className="px-3 py-3 text-right whitespace-nowrap">Urea (Sisa / Kuota)</th>
                  <th className="px-3 py-3 text-right whitespace-nowrap">NPK (Sisa / Kuota)</th>
                  <th className="px-3 py-3 text-right whitespace-nowrap">Organik (Sisa / Kuota)</th>
                  <th className="px-3 py-3 text-right whitespace-nowrap">Realisasi</th>
                  <th className="px-4 py-3 text-right lg:px-5">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredFarmers.map((f) => {
                  const u = usageMap[f.id] || { urea: 0, npk: 0, npk_formula: 0, organik: 0 };
                  const totalQuota = getFarmerTotalQuota(f);
                  const totalUsed = u.urea + u.npk + u.npk_formula + u.organik;
                  const pct = totalQuota > 0 ? Math.min(100, (totalUsed / totalQuota) * 100) : 0;

                  return (
                    <tr key={f.id} className="hover:bg-slate-50">
                      <td className="px-4 py-3 lg:px-5">
                        <div className="font-semibold text-slate-900">{f.nama}</div>
                        <div className="font-mono text-xs text-slate-500">
                          {f.nik || 'NIK belum diisi'} · {f.komoditas}
                        </div>
                      </td>
                      <td className="px-3 py-3">
                        <div className="text-slate-900">{f.wilayah}</div>
                        <div className="text-xs text-slate-500">{f.poktan}</div>
                      </td>
                      <td className="px-3 py-3 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                        {formatNumber(f.luasHa, 2)} Ha
                      </td>
                      <td className="px-3 py-3 text-right font-mono tabular-nums whitespace-nowrap">
                        <span className="font-semibold text-slate-900">
                          {formatNumber(Math.max(0, f.kuotaUreaKg - u.urea))}
                        </span>
                        <span className="text-xs text-slate-500"> / {formatNumber(f.kuotaUreaKg)}</span>
                      </td>
                      <td className="px-3 py-3 text-right font-mono tabular-nums whitespace-nowrap">
                        <span className="font-semibold text-slate-900">
                          {formatNumber(Math.max(0, f.kuotaNpkKg - u.npk))}
                        </span>
                        <span className="text-xs text-slate-500"> / {formatNumber(f.kuotaNpkKg)}</span>
                      </td>
                      <td className="px-3 py-3 text-right font-mono tabular-nums whitespace-nowrap">
                        <span className="font-semibold text-slate-900">
                          {formatNumber(Math.max(0, f.kuotaOrganikKg - u.organik))}
                        </span>
                        <span className="text-xs text-slate-500"> / {formatNumber(f.kuotaOrganikKg)}</span>
                      </td>
                      <td className="px-3 py-3 text-right whitespace-nowrap">
                        <div className="font-mono text-xs font-medium text-slate-800 tabular-nums">
                          {formatPct(totalUsed, totalQuota)}
                        </div>
                        <div className="mt-1 ml-auto h-1.5 w-20 overflow-hidden rounded-full bg-slate-200">
                          <div
                            className="h-full bg-emerald-700 transition-all"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap lg:px-5">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => openEditModal(f)}
                            className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                            aria-label={`Edit ${f.nama}`}
                          >
                            <Pencil className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(f)}
                            className="rounded-md p-1.5 text-slate-500 hover:bg-red-50 hover:text-red-700"
                            aria-label={`Hapus ${f.nama}`}
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </section>

      {/* Add / Edit Farmer Modal */}
      {showFormModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-[1px]"
          role="dialog"
          aria-modal="true"
        >
          <div className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-lg border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="font-display text-lg font-bold text-slate-900">
                {formState.id ? 'Ubah Data Petani & Kuota' : 'Tambah Data Petani e-RDKK'}
              </h3>
              <button
                type="button"
                onClick={() => setShowFormModal(false)}
                className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100"
                aria-label="Tutup"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSaveForm} className="mt-4 space-y-4">
              {formError && (
                <p className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
                  {formError}
                </p>
              )}

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Nama Lengkap Petani *</label>
                  <input
                    type="text"
                    required
                    value={formState.nama}
                    onChange={(e) => setFormState({ ...formState, nama: e.target.value })}
                    className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">NIK (16 Digit)</label>
                  <input
                    type="text"
                    value={formState.nik}
                    onChange={(e) => setFormState({ ...formState, nik: e.target.value })}
                    className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 font-mono text-sm focus:border-emerald-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Wilayah / Dusun *</label>
                  <input
                    type="text"
                    required
                    value={formState.wilayah}
                    onChange={(e) => setFormState({ ...formState, wilayah: e.target.value })}
                    placeholder="mis. Dusun Krajan"
                    className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Kelompok Tani (Poktan)</label>
                  <input
                    type="text"
                    value={formState.poktan}
                    onChange={(e) => setFormState({ ...formState, poktan: e.target.value })}
                    className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Komoditas Utama</label>
                  <input
                    type="text"
                    value={formState.komoditas}
                    onChange={(e) => setFormState({ ...formState, komoditas: e.target.value })}
                    className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Luas Lahan (Hektar)</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={formState.luasHa}
                    onChange={(e) => setFormState({ ...formState, luasHa: e.target.value })}
                    className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 font-mono text-sm focus:border-emerald-600 focus:outline-none"
                  />
                </div>
              </div>

              <div className="border-t border-slate-200 pt-4">
                <p className="text-xs font-semibold text-slate-700">Alokasi Kuota e-RDKK (dalam kg)</p>
                <div className="mt-2 grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <div>
                    <label className="block text-xs text-slate-600">Urea (kg)</label>
                    <NumericInput
                      value={formState.kuotaUreaKg}
                      onValueChange={(val) => setFormState({ ...formState, kuotaUreaKg: val })}
                      placeholder="0"
                      className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 font-mono text-sm tabular-nums focus:border-emerald-600 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-slate-600">NPK Phonska (kg)</label>
                    <NumericInput
                      value={formState.kuotaNpkKg}
                      onValueChange={(val) => setFormState({ ...formState, kuotaNpkKg: val })}
                      placeholder="0"
                      className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 font-mono text-sm tabular-nums focus:border-emerald-600 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-slate-600">NPK Formula (kg)</label>
                    <NumericInput
                      value={formState.kuotaNpkFormulaKg}
                      onValueChange={(val) =>
                        setFormState({ ...formState, kuotaNpkFormulaKg: val })
                      }
                      placeholder="0"
                      className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 font-mono text-sm tabular-nums focus:border-emerald-600 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-slate-600">Organik (kg)</label>
                    <NumericInput
                      value={formState.kuotaOrganikKg}
                      onValueChange={(val) =>
                        setFormState({ ...formState, kuotaOrganikKg: val })
                      }
                      placeholder="0"
                      className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 font-mono text-sm tabular-nums focus:border-emerald-600 focus:outline-none"
                    />
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Gapoktan (Opsional)</label>
                  <input
                    type="text"
                    value={formState.gapoktan}
                    onChange={(e) => setFormState({ ...formState, gapoktan: e.target.value })}
                    className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Periode Tanam</label>
                  <input
                    type="text"
                    value={formState.periodeTanam}
                    onChange={(e) => setFormState({ ...formState, periodeTanam: e.target.value })}
                    className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-3 border-t border-slate-200 pt-4">
                <button
                  type="button"
                  onClick={() => setShowFormModal(false)}
                  className="rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="rounded-md bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800"
                >
                  Simpan Data
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Hapus Data Petani?"
        description={
          deleteTarget
            ? `Data master "${deleteTarget.nama}" (${formatKg(getFarmerTotalQuota(deleteTarget))} total kuota) akan dihapus dari daftar e-RDKK lokal.`
            : ''
        }
        confirmLabel="Hapus Petani"
        variant="danger"
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget) onDeleteFarmer(deleteTarget.id);
          setDeleteTarget(null);
        }}
      />

      {/* Google Drive PDF Browser Modal */}
      {showDriveModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-[1px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="drive-modal-title"
        >
          <div className="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-lg border border-slate-200 bg-white shadow-xl">
            <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-6 py-4">
              <div className="flex items-center gap-2.5">
                <HardDrive className="h-5 w-5 text-emerald-700" />
                <div>
                  <h3 id="drive-modal-title" className="font-display text-base font-bold text-slate-900">
                    Pilih File PDF e-RDKK dari Google Drive
                  </h3>
                  <p className="text-xs text-slate-500">
                    Menampilkan dokumen PDF terbaru dari Google Drive dan Drive Bersama Anda
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowDriveModal(false)}
                className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                aria-label="Tutup jendela Google Drive"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void fetchDrivePdfs(driveSearch);
              }}
              className="flex flex-wrap items-center gap-2 border-b border-slate-100 bg-slate-50 px-6 py-3"
            >
              <div className="relative min-w-[200px] flex-1">
                <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={driveSearch}
                  onChange={(e) => setDriveSearch(e.target.value)}
                  placeholder="Cari nama file PDF e-RDKK di Drive..."
                  className="w-full rounded-md border border-slate-300 bg-white py-2 pr-3 pl-9 text-sm focus:border-emerald-600 focus:outline-none"
                />
              </div>
              <button
                type="submit"
                disabled={driveLoading}
                className="rounded-md border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-100 disabled:opacity-60 whitespace-nowrap"
              >
                Cari
              </button>
              <button
                type="button"
                onClick={() => void fetchDrivePdfs(driveSearch)}
                disabled={driveLoading}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-60 whitespace-nowrap"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${driveLoading ? 'animate-spin' : ''}`} />
                Muat Ulang
              </button>
            </form>

            <div className="flex-1 overflow-y-auto px-6 py-4">
              {driveLoading ? (
                <div className="space-y-3">
                  {[1, 2, 3, 4].map((i) => (
                    <div
                      key={i}
                      className="flex items-center justify-between rounded-md border border-slate-200 p-3.5"
                    >
                      <div className="space-y-2">
                        <div className="h-4 w-56 animate-pulse rounded bg-slate-200" />
                        <div className="h-3 w-36 animate-pulse rounded bg-slate-100" />
                      </div>
                      <div className="h-8 w-24 animate-pulse rounded bg-slate-200" />
                    </div>
                  ))}
                </div>
              ) : driveError ? (
                <div className="rounded-md border border-red-200 bg-red-50 p-4 text-sm text-red-800">
                  <div className="flex items-start gap-2">
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                    <div>
                      <p>{driveError}</p>
                      <div className="mt-3 flex flex-wrap gap-2">
                        {driveNeedsReauth ? (
                          <button
                            type="button"
                            onClick={() => {
                              setShowDriveModal(false);
                              onAuthExpired();
                            }}
                            className="rounded-md bg-emerald-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800"
                          >
                            Masuk Ulang dengan Google
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => void fetchDrivePdfs(driveSearch)}
                            className="rounded-md border border-red-300 bg-white px-3 py-1.5 text-xs font-semibold text-red-800 hover:bg-red-100"
                          >
                            Coba Lagi
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              ) : driveFiles.length === 0 ? (
                <div className="py-12 text-center">
                  <FileText className="mx-auto h-8 w-8 text-slate-300" />
                  <p className="mt-3 text-sm font-medium text-slate-700">
                    {driveSearch.trim()
                      ? `Tidak ditemukan file PDF dengan nama "${driveSearch.trim()}" di Google Drive.`
                      : 'Belum ada file PDF di Google Drive Anda.'}
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    Pastikan file PDF e-RDKK sudah tersimpan di Google Drive akun Anda, lalu klik Muat Ulang.
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                    <span>
                      Centang beberapa file PDF sekaligus ({selectedDriveList.length} dipilih ·{' '}
                      {unprocessedDriveFiles.length} belum diproses)
                    </span>
                    <div className="flex items-center gap-3">
                      {processedFiles.length > 0 && (
                        <button
                          type="button"
                          onClick={onResetProcessedFiles}
                          className="text-slate-500 underline hover:text-slate-800 whitespace-nowrap"
                        >
                          Reset riwayat
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={handleToggleSelectAllVisible}
                        className="font-semibold text-emerald-700 hover:text-emerald-800 whitespace-nowrap"
                      >
                        {allUnprocessedSelected
                          ? 'Batal Pilih Belum Diproses'
                          : unprocessedDriveFiles.length > 0
                          ? `Pilih Belum Diproses (${unprocessedDriveFiles.length})`
                          : `Pilih Semua (${driveFiles.length})`}
                      </button>
                    </div>
                  </div>
                  <ul className="divide-y divide-slate-200 rounded-md border border-slate-200">
                    {driveFiles.map((file) => {
                      const checked = Boolean(selectedDriveMap[file.id]);
                      const processed = findProcessedInfo(file);
                      return (
                        <li
                          key={file.id}
                          className={`flex flex-wrap items-center justify-between gap-3 px-4 py-3 transition-colors ${
                            checked
                              ? 'bg-emerald-50/60'
                              : processed
                              ? 'bg-slate-50/60'
                              : 'hover:bg-slate-50'
                          }`}
                        >
                          <label className="flex min-w-0 flex-1 cursor-pointer items-start gap-3">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleDriveSelection(file)}
                              className="mt-1 h-4 w-4 shrink-0 rounded border-slate-300 accent-emerald-700"
                            />
                            <FileText
                              className={`mt-0.5 h-5 w-5 shrink-0 ${
                                processed ? 'text-slate-400' : 'text-red-600'
                              }`}
                            />
                            <div className="min-w-0">
                              <p
                                className={`truncate text-sm font-semibold ${
                                  processed ? 'text-slate-600' : 'text-slate-900'
                                }`}
                              >
                                {file.name}
                              </p>
                              <p className="mt-0.5 text-xs text-slate-500">
                                {formatDriveFileSize(file.size)}
                                {file.modifiedTime
                                  ? ` · Diubah ${new Date(file.modifiedTime).toLocaleDateString('id-ID', {
                                      day: 'numeric',
                                      month: 'short',
                                      year: 'numeric',
                                    })}`
                                  : ''}
                                {processed
                                  ? ` · Sudah diproses (${processed.farmerCount} petani)`
                                  : ''}
                              </p>
                            </div>
                          </label>
                          <div className="flex shrink-0 items-center gap-2">
                            {file.webViewLink && (
                              <a
                                href={file.webViewLink}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                                aria-label={`Lihat ${file.name} di Google Drive`}
                              >
                                <ExternalLink className="h-4 w-4" />
                              </a>
                            )}
                            <button
                              type="button"
                              onClick={() => void handleProcessDriveBatch([file], true)}
                              className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 whitespace-nowrap"
                            >
                              {processed ? 'Proses Ulang' : 'Proses Saja'}
                            </button>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-slate-50 px-6 py-3">
              <div className="text-xs text-slate-600">
                {selectedDriveList.length > 0 ? (
                  <>
                    <strong>{selectedDriveList.length} file</strong> dipilih (file yang sudah diproses otomatis dilewati, sisanya digabung per 4 file agar hemat kuota).{' '}
                    <button
                      type="button"
                      onClick={() => setSelectedDriveMap({})}
                      className="font-semibold text-slate-700 underline hover:text-slate-900"
                    >
                      Hapus pilihan
                    </button>
                  </>
                ) : (
                  'Centang satu atau lebih PDF, lalu klik Proses Terpilih.'
                )}
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowDriveModal(false)}
                  className="rounded-md border border-slate-300 bg-white px-4 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
                >
                  Tutup
                </button>
                <button
                  type="button"
                  disabled={selectedDriveList.length === 0 || driveLoading}
                  onClick={() => void handleProcessDriveBatch(selectedDriveList)}
                  className="rounded-md bg-emerald-700 px-4 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50 whitespace-nowrap"
                >
                  Proses Terpilih ({selectedDriveList.length} File)
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      <ConfirmModal
        open={confirmReplaceImport}
        title="Ganti Seluruh Data Master e-RDKK?"
        description={
          parseResult
            ? `Seluruh ${farmers.length} data petani yang ada saat ini akan diganti dengan ${parseResult.farmers.length} data petani baru hasil pembacaan PDF "${parseResult.metadata.sumberDokumen}".`
            : ''
        }
        confirmLabel="Ya, Ganti Semua"
        variant="danger"
        onCancel={() => setConfirmReplaceImport(false)}
        onConfirm={() => commitImport('replace')}
      />
    </div>
  );
}
