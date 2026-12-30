import { useState } from 'react';
import {
  FileSpreadsheet,
  ExternalLink,
  RefreshCw,
  Download,
  Link2,
  PlusSquare,
  AlertCircle,
  CheckCircle2,
  Trash2,
} from 'lucide-react';
import {
  AppDataState,
  AppSettings,
  FarmerQuota,
  SpreadsheetLink,
} from '../types/fertilizer';
import {
  createTransparencySpreadsheet,
  getSpreadsheetMeta,
  parseSpreadsheetId,
  readFarmersFromSheet,
  SheetsApiError,
  SpreadsheetMeta,
  SYNC_TABS,
  syncAllToSpreadsheet,
} from '../lib/sheetsApi';
import { ConfirmModal } from './ConfirmModal';

interface GoogleSheetsViewProps {
  userEmail: string | null;
  accessToken: string | null;
  state: AppDataState;
  onUpdateSpreadsheetLink: (link: SpreadsheetLink | null) => void;
  onImportFarmers: (imported: FarmerQuota[], mode: 'merge' | 'replace') => void;
  onUpdateSettings: (settings: AppSettings) => void;
  onResetAllData: () => void;
  onAuthExpired: () => void;
}

export function GoogleSheetsView({
  userEmail,
  accessToken,
  state,
  onUpdateSpreadsheetLink,
  onImportFarmers,
  onUpdateSettings,
  onResetAllData,
  onAuthExpired,
}: GoogleSheetsViewProps) {
  const [newSheetTitle, setNewSheetTitle] = useState(
    `Laporan Transparansi Pupuk - ${state.settings.namaKios} ${state.settings.tahunAlokasi}`
  );
  const [linkInput, setLinkInput] = useState(state.spreadsheetLink?.url || '');
  const [linkedMeta, setLinkedMeta] = useState<SpreadsheetMeta | null>(null);
  const [selectedImportTab, setSelectedImportTab] = useState('');

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [confirmSyncOpen, setConfirmSyncOpen] = useState(false);
  const [confirmImportOpen, setConfirmImportOpen] = useState(false);
  const [pendingImportFarmers, setPendingImportFarmers] = useState<FarmerQuota[] | null>(null);
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);

  const handleApiError = (err: unknown, fallback: string) => {
    if (err instanceof SheetsApiError && err.status === 401) {
      setError('Sesi izin Google Sheets telah berakhir. Silakan masuk ulang dengan akun Google Anda.');
      onAuthExpired();
      return;
    }
    setError(err instanceof Error ? err.message : fallback);
  };

  const handleCreateNewSheet = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!accessToken) {
      onAuthExpired();
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const meta = await createTransparencySpreadsheet(
        accessToken,
        newSheetTitle.trim() || 'KDMP Kios Pupuk - Laporan Pupuk Subsidi'
      );
      const syncResult = await syncAllToSpreadsheet(accessToken, meta.spreadsheetId, state);
      setLinkedMeta(syncResult.meta);
      setSelectedImportTab(syncResult.meta.sheets[0]?.title || 'Data e-RDKK');
      setLinkInput(meta.url);
      onUpdateSpreadsheetLink({
        spreadsheetId: meta.spreadsheetId,
        title: meta.title,
        url: meta.url,
        lastSyncedAt: new Date().toISOString(),
      });
      setNotice(
        `Spreadsheet "${meta.title}" berhasil dibuat dan diisi (${syncResult.farmerRows} petani, ${syncResult.stockInRows} barang masuk, ${syncResult.distributionRows} item penyaluran, ${syncResult.monthlyRows} baris rekap bulanan).`
      );
    } catch (err) {
      handleApiError(err, 'Gagal membuat spreadsheet baru di Google Sheets.');
    } finally {
      setBusy(false);
    }
  };

  const handleConnectExisting = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!accessToken) {
      onAuthExpired();
      return;
    }
    const id = parseSpreadsheetId(linkInput);
    if (!id) {
      setError('Masukkan tautan URL Google Sheets atau ID Spreadsheet yang valid.');
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const meta = await getSpreadsheetMeta(accessToken, id);
      setLinkedMeta(meta);
      setSelectedImportTab(meta.sheets[0]?.title || '');
      onUpdateSpreadsheetLink({
        spreadsheetId: meta.spreadsheetId,
        title: meta.title,
        url: meta.url,
        lastSyncedAt: state.spreadsheetLink?.spreadsheetId === meta.spreadsheetId
          ? state.spreadsheetLink.lastSyncedAt
          : null,
      });
      setNotice(`Terhubung ke spreadsheet "${meta.title}" (${meta.sheets.length} tab ditemukan).`);
    } catch (err) {
      handleApiError(err, 'Tidak dapat membuka spreadsheet tersebut. Pastikan akun Anda memiliki akses.');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmSync = async () => {
    if (!accessToken || !state.spreadsheetLink) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const result = await syncAllToSpreadsheet(
        accessToken,
        state.spreadsheetLink.spreadsheetId,
        state
      );
      setLinkedMeta(result.meta);
      onUpdateSpreadsheetLink({
        ...state.spreadsheetLink,
        title: result.meta.title,
        url: result.meta.url,
        lastSyncedAt: new Date().toISOString(),
      });
      setNotice(
        `Sinkronisasi selesai: ${result.farmerRows} petani, ${result.stockInRows} barang masuk, ${result.distributionRows} item penyaluran, dan ${result.monthlyRows} baris rekap bulanan berhasil ditulis ke Google Sheets.`
      );
    } catch (err) {
      handleApiError(err, 'Gagal menyinkronkan data ke Google Sheets.');
    } finally {
      setBusy(false);
      setConfirmSyncOpen(false);
    }
  };

  const handlePreviewImportFromSheet = async () => {
    if (!accessToken || !state.spreadsheetLink || !selectedImportTab) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const rows = await readFarmersFromSheet(
        accessToken,
        state.spreadsheetLink.spreadsheetId,
        selectedImportTab
      );
      if (rows.length === 0) {
        setError(`Tab "${selectedImportTab}" belum memiliki baris data petani yang dapat dibaca.`);
        return;
      }
      setPendingImportFarmers(rows);
      setConfirmImportOpen(true);
    } catch (err) {
      handleApiError(err, 'Gagal membaca data dari tab Google Sheets.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Status Banner */}
      <section className="rounded-lg border border-slate-200 bg-white p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <FileSpreadsheet className="mt-0.5 h-6 w-6 shrink-0 text-emerald-700" />
            <div>
              <h2 className="font-display text-base font-bold text-slate-900">
                Integrasi &amp; Transparansi Google Sheets
              </h2>
              <p className="mt-1 text-sm text-slate-600">
                Masuk sebagai <strong className="text-slate-900">{userEmail || 'Akun Google'}</strong>. Sinkronkan seluruh data kuota e-RDKK, barang masuk surat jalan distributor, riwayat penyaluran, harga HET, rincian biaya transportasi, dan rekap bulanan beserta laba rugi ke Google Sheets agar mudah diakses oleh semua pihak terkait.
              </p>
            </div>
          </div>

          {state.spreadsheetLink && (
            <a
              href={state.spreadsheetLink.url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-md border border-emerald-700 bg-white px-3.5 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-50 whitespace-nowrap"
            >
              Buka Google Sheet
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          )}
        </div>

        {error && (
          <div
            role="alert"
            className="mt-4 flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {notice && (
          <div className="mt-4 flex items-start gap-2 rounded-md border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
            <span>{notice}</span>
          </div>
        )}

        {/* Active Link Controls */}
        {state.spreadsheetLink && (
          <div className="mt-5 rounded-md border border-slate-200 bg-slate-50 p-4">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <p className="text-xs font-medium text-slate-500">Spreadsheet Terhubung</p>
                <p className="text-sm font-bold text-slate-900">{state.spreadsheetLink.title}</p>
                <p className="mt-0.5 font-mono text-xs text-slate-500">
                  ID: {state.spreadsheetLink.spreadsheetId}
                  {state.spreadsheetLink.lastSyncedAt
                    ? ` · Terakhir disinkronkan: ${new Date(state.spreadsheetLink.lastSyncedAt).toLocaleString('id-ID')}`
                    : ' · Belum pernah disinkronkan'}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmSyncOpen(true)}
                  disabled={busy}
                  className="inline-flex items-center gap-1.5 rounded-md bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-60 whitespace-nowrap"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${busy ? 'animate-spin' : ''}`} />
                  Perbarui &amp; Sinkronkan ke Sheets
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onUpdateSpreadsheetLink(null);
                    setLinkedMeta(null);
                    setLinkInput('');
                  }}
                  disabled={busy}
                  className="rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 whitespace-nowrap"
                >
                  Putuskan Tautan
                </button>
              </div>
            </div>

            {linkedMeta && linkedMeta.sheets.length > 0 && (
              <div className="mt-4 flex flex-wrap items-end gap-3 border-t border-slate-200 pt-4">
                <div className="min-w-[200px] flex-1">
                  <label className="block text-xs font-semibold text-slate-700">
                    Tarik Data Master e-RDKK dari Tab Spreadsheet
                  </label>
                  <select
                    value={selectedImportTab}
                    onChange={(e) => setSelectedImportTab(e.target.value)}
                    className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs text-slate-800 focus:border-emerald-600 focus:outline-none"
                  >
                    {linkedMeta.sheets.map((s) => (
                      <option key={s.sheetId} value={s.title}>
                        {s.title}
                      </option>
                    ))}
                  </select>
                </div>
                <button
                  type="button"
                  onClick={handlePreviewImportFromSheet}
                  disabled={busy || !selectedImportTab}
                  className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-100 disabled:opacity-50 whitespace-nowrap"
                >
                  <Download className="h-3.5 w-3.5" />
                  Baca Data dari Tab Ini
                </button>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Create New / Link Existing Grid */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <form
          onSubmit={handleCreateNewSheet}
          className="rounded-lg border border-slate-200 bg-white p-6"
        >
          <div className="flex items-center gap-2">
            <PlusSquare className="h-4 w-4 text-emerald-700" />
            <h3 className="font-display text-base font-bold text-slate-900">
              Buat Spreadsheet Transparansi Baru
            </h3>
          </div>
          <p className="mt-1 text-xs text-slate-600">
            Otomatis membuat 5 tab terstruktur (<em>Data e-RDKK, Barang Masuk, Penyaluran, Harga &amp; Transportasi, Rekap Bulanan</em>) siap dibagikan ke Poktan, PPL, atau pengurus koperasi.
          </p>
          <div className="mt-4">
            <label className="block text-xs font-semibold text-slate-700">Judul Spreadsheet</label>
            <input
              type="text"
              value={newSheetTitle}
              onChange={(e) => setNewSheetTitle(e.target.value)}
              required
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
            />
          </div>
          <button
            type="submit"
            disabled={busy}
            className="mt-4 rounded-md bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-60"
          >
            {busy ? 'Membuat...' : 'Buat & Isi Google Sheet'}
          </button>
        </form>

        <form
          onSubmit={handleConnectExisting}
          className="rounded-lg border border-slate-200 bg-white p-6"
        >
          <div className="flex items-center gap-2">
            <Link2 className="h-4 w-4 text-emerald-700" />
            <h3 className="font-display text-base font-bold text-slate-900">
              Hubungkan Spreadsheet yang Sudah Ada
            </h3>
          </div>
          <p className="mt-1 text-xs text-slate-600">
            Tempel tautan URL Google Sheets atau ID Spreadsheet yang Anda miliki untuk membaca atau menyinkronkan data.
          </p>
          <div className="mt-4">
            <label className="block text-xs font-semibold text-slate-700">
              URL atau ID Google Sheets
            </label>
            <input
              type="text"
              value={linkInput}
              onChange={(e) => setLinkInput(e.target.value)}
              placeholder="https://docs.google.com/spreadsheets/d/..."
              required
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 font-mono text-xs focus:border-emerald-600 focus:outline-none"
            />
          </div>
          <button
            type="submit"
            disabled={busy}
            className="mt-4 rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-60"
          >
            {busy ? 'Memeriksa...' : 'Hubungkan Spreadsheet'}
          </button>
        </form>
      </div>

      {/* Kiosk Settings & Data Reset */}
      <section className="rounded-lg border border-slate-200 bg-white p-6">
        <h3 className="font-display text-base font-bold text-slate-900">
          Identitas Kios &amp; Catatan Transparansi Nota
        </h3>
        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700">Nama Kios / Koperasi</label>
            <input
              type="text"
              value={state.settings.namaKios}
              onChange={(e) => onUpdateSettings({ ...state.settings, namaKios: e.target.value })}
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700">Desa / Kelurahan</label>
            <input
              type="text"
              value={state.settings.desa}
              onChange={(e) => onUpdateSettings({ ...state.settings, desa: e.target.value })}
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700">Kecamatan</label>
            <input
              type="text"
              value={state.settings.kecamatan}
              onChange={(e) => onUpdateSettings({ ...state.settings, kecamatan: e.target.value })}
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700">Kabupaten / Kota</label>
            <input
              type="text"
              value={state.settings.kabupaten}
              onChange={(e) => onUpdateSettings({ ...state.settings, kabupaten: e.target.value })}
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
            />
          </div>
          <div className="sm:col-span-2 lg:col-span-4">
            <label className="block text-xs font-semibold text-slate-700">
              Catatan Transparansi (ditampilkan pada rincian harga &amp; nota)
            </label>
            <input
              type="text"
              value={state.settings.catatanTransparansi}
              onChange={(e) =>
                onUpdateSettings({ ...state.settings, catatanTransparansi: e.target.value })
              }
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
            />
          </div>
        </div>

        <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-4">
          <p className="text-xs text-slate-500">
            Data operasional disimpan di penyimpanan lokal peramban Anda dan dapat disinkronkan ke Google Sheets kapan saja.
          </p>
          <button
            type="button"
            onClick={() => setConfirmResetOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-md border border-red-200 bg-white px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50 whitespace-nowrap"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Hapus Semua Data Lokal
          </button>
        </div>
      </section>

      {/* Explicit Confirmation Modal BEFORE overwriting Google Sheets */}
      <ConfirmModal
        open={confirmSyncOpen}
        title="Perbarui Isi Google Sheets?"
        busy={busy}
        confirmLabel="Ya, Perbarui Spreadsheet"
        description={
          state.spreadsheetLink ? (
            <div className="space-y-2">
              <p>
                Tindakan ini akan memperbarui dan menimpa isi 5 tab berikut pada spreadsheet{' '}
                <strong className="text-slate-900">{state.spreadsheetLink.title}</strong>:
              </p>
              <ul className="list-disc pl-5 text-xs text-slate-700 space-y-1">
                {SYNC_TABS.map((tab) => (
                  <li key={tab}>
                    <strong>{tab}</strong>
                  </li>
                ))}
              </ul>
              <p className="text-xs text-slate-600">
                Data yang akan ditulis: {state.farmers.length} baris petani e-RDKK,{' '}
                {state.stockIns.length} surat jalan barang masuk,{' '}
                {state.distributions.length} item penyaluran, serta konfigurasi HET, biaya transportasi, dan rekap laba rugi bulanan.
              </p>
            </div>
          ) : null
        }
        onCancel={() => setConfirmSyncOpen(false)}
        onConfirm={handleConfirmSync}
      />

      {/* Explicit Confirmation Modal BEFORE importing from Google Sheets */}
      <ConfirmModal
        open={confirmImportOpen}
        title="Impor Data e-RDKK dari Google Sheets?"
        confirmLabel="Tambahkan ke Data Master"
        description={
          pendingImportFarmers ? (
            <p>
              Ditemukan <strong>{pendingImportFarmers.length} baris petani</strong> dari tab{' '}
              <strong>{selectedImportTab}</strong>. Apakah Anda ingin menambahkan dan memperbarui data master e-RDKK lokal dengan baris tersebut?
            </p>
          ) : null
        }
        onCancel={() => {
          setConfirmImportOpen(false);
          setPendingImportFarmers(null);
        }}
        onConfirm={() => {
          if (pendingImportFarmers) {
            onImportFarmers(pendingImportFarmers, 'merge');
            setNotice(
              `Berhasil mengimpor ${pendingImportFarmers.length} data petani dari tab "${selectedImportTab}".`
            );
          }
          setConfirmImportOpen(false);
          setPendingImportFarmers(null);
        }}
      />

      <ConfirmModal
        open={confirmResetOpen}
        title="Hapus Seluruh Data Lokal?"
        variant="danger"
        confirmLabel="Hapus Semua Data"
        description="Seluruh data master e-RDKK, surat jalan barang masuk, dan riwayat penyaluran pada peramban ini akan dikosongkan. Spreadsheet di Google Sheets tidak akan dihapus."
        onCancel={() => setConfirmResetOpen(false)}
        onConfirm={() => {
          onResetAllData();
          setConfirmResetOpen(false);
          setNotice('Data lokal telah dikosongkan.');
        }}
      />
    </div>
  );
}
