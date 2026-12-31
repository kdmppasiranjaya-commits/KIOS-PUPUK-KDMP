import { useEffect, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  LayoutDashboard,
  FileUp,
  PackagePlus,
  Truck,
  Calculator,
  BarChart3,
  FileSpreadsheet,
  Menu,
  X,
  LogOut,
  Sprout,
  PanelLeftClose,
  PanelLeftOpen,
} from 'lucide-react';
import {
  ActiveView,
  AppDataState,
  AppSettings,
  DistributionRecord,
  FarmerQuota,
  OperationalCostItem,
  PriceConfigMap,
  ProcessedErdkkFile,
  SpreadsheetLink,
  StockInRecord,
} from './types/fertilizer';
import { DEFAULT_APP_STATE, createSampleSimulationData } from './data/defaults';
import { loadAppState, normalizeAppState, saveAppState } from './utils/storage';
import {
  clearAccessToken,
  describeGoogleAuthError,
  googleSignIn,
  googleSignInRedirect,
  initAuth,
  logout,
} from './lib/auth';
import {
  AuthStatusResponse,
  LocalAccountUser,
  fetchAuthStatus,
  fetchServerDbState,
  loginLocalAccount,
  logoutLocalAccount,
  registerLocalAccount,
  saveServerDbState,
  setLocalSessionToken,
} from './lib/localAuth';
import {
  hasBrowserAccounts,
  isStaticPagesHost,
  loginBrowserAccount,
  registerBrowserAccount,
} from './lib/browserLocalAuth';
import firebaseConfig from '../firebase-applet-config.json';
import { SignedOutLanding } from './components/SignedOutLanding';
import { OverviewView } from './components/OverviewView';
import { ErdkkView } from './components/ErdkkView';
import { StockInView } from './components/StockInView';
import { DistributionView } from './components/DistributionView';
import { PricingCalculatorView } from './components/PricingCalculatorView';
import { ReportsView } from './components/ReportsView';
import { GoogleSheetsView } from './components/GoogleSheetsView';
import bgAgrarisSoft from './assets/images/bg_agraris_soft_1798642684311.jpg';

type UiThemeMode = 'agraris' | 'aurora' | 'bersih';
const UI_THEME_STORAGE_KEY = 'kdmp_ui_theme_v1';
const SIDEBAR_COLLAPSED_KEY = 'kdmp_sidebar_collapsed_v1';

function loadUiTheme(): UiThemeMode {
  try {
    const saved = localStorage.getItem(UI_THEME_STORAGE_KEY);
    if (saved === 'aurora' || saved === 'bersih' || saved === 'agraris') return saved;
  } catch {
    // ignore storage errors
  }
  return 'agraris';
}

function loadSidebarCollapsed(): boolean {
  try {
    return localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === '1';
  } catch {
    return false;
  }
}

const NAV_ITEMS: Array<{
  id: ActiveView;
  label: string;
  title: string;
  subtitle: string;
  icon: typeof LayoutDashboard;
}> = [
  {
    id: 'overview',
    label: 'Ringkasan',
    title: 'Ringkasan Penyaluran',
    subtitle: 'Kuota e-RDKK, realisasi bulanan, dan distribusi per wilayah',
    icon: LayoutDashboard,
  },
  {
    id: 'erdkk',
    label: 'Data e-RDKK',
    title: 'Data Master e-RDKK & Kuota',
    subtitle: 'Unggah PDF e-RDKK otomatis dan pantau sisa kuota per petani',
    icon: FileUp,
  },
  {
    id: 'stock_in',
    label: 'Barang Masuk',
    title: 'Barang Masuk & Surat Jalan',
    subtitle: 'Catat surat jalan distributor, harga pembelian (HPP), dan pantau stok gudang',
    icon: PackagePlus,
  },
  {
    id: 'distribution',
    label: 'Penyaluran',
    title: 'Pencatatan Penyaluran Pupuk',
    subtitle: 'Catat realisasi satu atau beberapa jenis pupuk per nota dan potong kuota otomatis',
    icon: Truck,
  },
  {
    id: 'pricing',
    label: 'Harga HET',
    title: 'Harga HET, Transportasi & Kalkulator',
    subtitle: 'Atur harga jual sesuai regulasi, ongkos transparan, dan hitung selisih riil',
    icon: Calculator,
  },
  {
    id: 'reports',
    label: 'Laporan Bulanan',
    title: 'Laporan Bulanan & Wilayah',
    subtitle: 'Rekapitulasi periodik per dusun/wilayah dan kelompok tani',
    icon: BarChart3,
  },
  {
    id: 'sheets',
    label: 'Google Sheets',
    title: 'Sinkronisasi Google Sheets',
    subtitle: 'Bagikan dan perbarui laporan transparansi langsung ke Google Sheets',
    icon: FileSpreadsheet,
  },
];

export default function App() {
  const [isCheckingAuth, setIsCheckingAuth] = useState(true);
  const [needsAuth, setNeedsAuth] = useState(true);
  const [authMode, setAuthMode] = useState<'none' | 'local' | 'google' | 'browser'>('none');
  const [user, setUser] = useState<User | null>(null);
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [localUser, setLocalUser] = useState<LocalAccountUser | null>(null);
  const [localToken, setLocalToken] = useState<string | null>(null);
  const [authStatus, setAuthStatus] = useState<AuthStatusResponse | null>(() =>
    isStaticPagesHost()
      ? {
          hasAccounts: hasBrowserAccounts(),
          databaseConnected: false,
          hasSavedData: true,
        }
      : null
  );
  const [serverDbHydrated, setServerDbHydrated] = useState(false);
  const [localAuthBusy, setLocalAuthBusy] = useState(false);
  const [localAuthError, setLocalAuthError] = useState<string | null>(null);
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [authNotice, setAuthNotice] = useState<string | null>(null);
  const [offerGoogleRedirect, setOfferGoogleRedirect] = useState(false);
  const [showFirebaseDomainLink, setShowFirebaseDomainLink] = useState(false);
  const [isStaticGitHubPages, setIsStaticGitHubPages] = useState<boolean>(() =>
    isStaticPagesHost()
  );
  const [googleBannerNotice, setGoogleBannerNotice] = useState<string | null>(null);

  const localAuthActiveRef = useRef(false);
  const skipNextServerSaveRef = useRef(false);

  const [activeView, setActiveView] = useState<ActiveView>('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [state, setState] = useState<AppDataState>(() => loadAppState());
  const [themeMode, setThemeMode] = useState<UiThemeMode>(() => loadUiTheme());
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => loadSidebarCollapsed());

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', themeMode);
    try {
      localStorage.setItem(UI_THEME_STORAGE_KEY, themeMode);
    } catch {
      // ignore storage errors
    }
  }, [themeMode]);

  useEffect(() => {
    try {
      localStorage.setItem(SIDEBAR_COLLAPSED_KEY, sidebarCollapsed ? '1' : '0');
    } catch {
      // ignore storage errors
    }
  }, [sidebarCollapsed]);

  useEffect(() => {
    let cancelled = false;
    if (!isStaticPagesHost()) {
      fetchAuthStatus()
        .then((status) => {
          if (!cancelled) {
            setAuthStatus(status);
            setIsStaticGitHubPages(false);
          }
        })
        .catch(() => {
          // Keep server mode on non-static hosts; real errors surface cleanly on submit
        });
    }

    const unsubscribe = initAuth(
      (signedInUser, token) => {
        setUser(signedInUser);
        setAccessToken(token);
        if (!localAuthActiveRef.current) {
          setAuthMode('google');
          setNeedsAuth(false);
        }
        setIsCheckingAuth(false);
      },
      () => {
        setUser(null);
        setAccessToken(null);
        if (!localAuthActiveRef.current) {
          setAuthMode('none');
          setNeedsAuth(true);
        }
        setIsCheckingAuth(false);
      },
      (err) => {
        const info = describeGoogleAuthError(err);
        setAuthNotice(info.message);
        setOfferGoogleRedirect(false);
        setShowFirebaseDomainLink(Boolean(info.unauthorizedDomain));
        setIsCheckingAuth(false);
      }
    );
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, []);

  useEffect(() => {
    saveAppState(state);
  }, [state]);

  // Auto-sync app state to persistent server database when authenticated with local account
  useEffect(() => {
    if (authMode !== 'local' || !localToken || !serverDbHydrated) return;
    if (skipNextServerSaveRef.current) {
      skipNextServerSaveRef.current = false;
      return;
    }

    const timer = window.setTimeout(() => {
      saveServerDbState(localToken, state).catch((err: unknown) => {
        const status = (err as { status?: number })?.status;
        if (status === 401) {
          localAuthActiveRef.current = false;
          setLocalSessionToken(null);
          setLocalToken(null);
          setLocalUser(null);
          setServerDbHydrated(false);
          setAuthMode('none');
          setNeedsAuth(true);
          setAuthNotice('Sesi akun Anda telah berakhir. Silakan masuk kembali untuk melanjutkan.');
        } else {
          console.warn('Gagal menyinkronkan data ke database server:', err);
        }
      });
    }, 1000);

    return () => window.clearTimeout(timer);
  }, [state, authMode, localToken, serverDbHydrated]);

  const hydrateAndEnterLocalSession = async (
    token: string,
    account: LocalAccountUser,
    initialNamaKios?: string | null
  ) => {
    const dbPayload = await fetchServerDbState(token);
    if (dbPayload.appState) {
      skipNextServerSaveRef.current = true;
      setState(normalizeAppState(dbPayload.appState));
    } else {
      const migratedState: AppDataState = initialNamaKios
        ? {
            ...state,
            settings: {
              ...state.settings,
              namaKios: initialNamaKios,
            },
          }
        : state;
      skipNextServerSaveRef.current = true;
      setState(migratedState);
      await saveServerDbState(token, migratedState);
    }

    localAuthActiveRef.current = true;
    setLocalToken(token);
    setLocalUser(account);
    setServerDbHydrated(true);
    setAuthMode('local');
    setGoogleBannerNotice(null);
    setAuthNotice(null);
    setNeedsAuth(false);
    setAuthStatus((prev) => ({
      hasAccounts: true,
      databaseConnected: true,
      hasSavedData: true,
      ...(prev ? { databaseConnected: prev.databaseConnected } : {}),
    }));
  };

  const handleLocalLogin = async (input: { email: string; password: string }) => {
    setLocalAuthBusy(true);
    setLocalAuthError(null);
    setAuthNotice(null);
    try {
      if (isStaticGitHubPages || isStaticPagesHost()) {
        const result = await loginBrowserAccount(input);
        localAuthActiveRef.current = true;
        setLocalUser(result.user);
        setAuthMode('browser');
        setGoogleBannerNotice(null);
        setNeedsAuth(false);
        return;
      }
      const result = await loginLocalAccount(input);
      await hydrateAndEnterLocalSession(result.token, result.user);
    } catch (err) {
      localAuthActiveRef.current = false;
      setLocalSessionToken(null);
      setLocalAuthError(
        err instanceof Error ? err.message : 'Gagal masuk. Periksa email dan kata sandi Anda.'
      );
    } finally {
      setLocalAuthBusy(false);
    }
  };

  const handleLocalRegister = async (input: {
    nama: string;
    email: string;
    password: string;
    namaKios?: string;
  }) => {
    setLocalAuthBusy(true);
    setLocalAuthError(null);
    setAuthNotice(null);
    try {
      if (isStaticGitHubPages || isStaticPagesHost()) {
        const result = await registerBrowserAccount(input);
        if (result.initialNamaKios) {
          setState((prev) => ({
            ...prev,
            settings: {
              ...prev.settings,
              namaKios: result.initialNamaKios || prev.settings.namaKios,
            },
          }));
        }
        localAuthActiveRef.current = true;
        setLocalUser(result.user);
        setAuthMode('browser');
        setAuthStatus({
          hasAccounts: true,
          databaseConnected: false,
          hasSavedData: true,
        });
        setGoogleBannerNotice(null);
        setNeedsAuth(false);
        return;
      }
      const result = await registerLocalAccount(input);
      await hydrateAndEnterLocalSession(result.token, result.user, result.initialNamaKios);
    } catch (err) {
      localAuthActiveRef.current = false;
      setLocalSessionToken(null);
      setLocalAuthError(
        err instanceof Error ? err.message : 'Gagal membuat akun baru. Silakan coba kembali.'
      );
    } finally {
      setLocalAuthBusy(false);
    }
  };

  const handleSignIn = async () => {
    setIsSigningIn(true);
    setAuthNotice(null);
    setOfferGoogleRedirect(false);
    setShowFirebaseDomainLink(false);
    setLocalAuthError(null);
    try {
      const result = await googleSignIn();
      setUser(result.user);
      setAccessToken(result.accessToken);
      setGoogleBannerNotice(null);
      if (!localAuthActiveRef.current) {
        setAuthMode('google');
        setNeedsAuth(false);
      }
    } catch (err) {
      console.error('Sign in failed:', err);
      const info = describeGoogleAuthError(err);
      if (localAuthActiveRef.current) {
        setGoogleBannerNotice(info.message);
      } else {
        setAuthNotice(info.message);
        setOfferGoogleRedirect(info.offerRedirect);
        setShowFirebaseDomainLink(Boolean(info.unauthorizedDomain));
      }
    } finally {
      setIsSigningIn(false);
    }
  };

  const handleSignInRedirect = async () => {
    setIsSigningIn(true);
    setAuthNotice(null);
    setOfferGoogleRedirect(false);
    setShowFirebaseDomainLink(false);
    try {
      await googleSignInRedirect();
    } catch (err) {
      console.error('Redirect sign in failed:', err);
      const info = describeGoogleAuthError(err);
      setAuthNotice(info.message);
      setShowFirebaseDomainLink(Boolean(info.unauthorizedDomain));
      setIsSigningIn(false);
    }
  };

  const handleEnterBrowserMode = () => {
    if (!isStaticGitHubPages) return;
    localAuthActiveRef.current = true;
    setAuthMode('browser');
    setAuthNotice(null);
    setLocalAuthError(null);
    setGoogleBannerNotice(null);
    setNeedsAuth(false);
  };

  const handleLogout = async () => {
    const wasLocal = authMode === 'local';
    if (authMode === 'browser') {
      localAuthActiveRef.current = false;
      setLocalUser(null);
    }
    if (wasLocal) {
      localAuthActiveRef.current = false;
      await logoutLocalAccount();
      setLocalToken(null);
      setLocalUser(null);
      setServerDbHydrated(false);
    }
    if (user || accessToken) {
      await logout();
      setUser(null);
      setAccessToken(null);
    }
    setAuthMode('none');
    setGoogleBannerNotice(null);
    setShowFirebaseDomainLink(false);
    setNeedsAuth(true);
    if (isStaticGitHubPages) {
      setAuthStatus({
        hasAccounts: hasBrowserAccounts(),
        databaseConnected: false,
        hasSavedData: true,
      });
    } else {
      fetchAuthStatus()
        .then((status) => setAuthStatus(status))
        .catch(() => {});
    }
  };

  const handleAuthExpired = () => {
    clearAccessToken();
    setAccessToken(null);
    if (authMode === 'local' || authMode === 'browser') {
      setGoogleBannerNotice(
        authMode === 'browser'
          ? 'Izin akses Google Drive/Sheets perlu diperbarui. Data Anda tetap tersimpan di browser ini.'
          : 'Izin akses Google Drive/Sheets perlu diperbarui. Data kios Anda tetap aman di database.'
      );
      return;
    }
    setAuthMode('none');
    setNeedsAuth(true);
    setAuthNotice(
      'Izin akses Google Sheets perlu diperbarui. Silakan masuk kembali dengan akun Google.'
    );
  };

  // State updaters
  const handleAddFarmer = (farmer: FarmerQuota) => {
    setState((prev) => ({ ...prev, farmers: [...prev.farmers, farmer] }));
  };

  const handleUpdateFarmer = (farmer: FarmerQuota) => {
    setState((prev) => ({
      ...prev,
      farmers: prev.farmers.map((f) => (f.id === farmer.id ? farmer : f)),
    }));
  };

  const handleDeleteFarmer = (farmerId: string) => {
    setState((prev) => ({
      ...prev,
      farmers: prev.farmers.filter((f) => f.id !== farmerId),
    }));
  };

  const handleImportFarmers = (
    imported: FarmerQuota[],
    mode: 'add_new' | 'merge' | 'replace'
  ) => {
    setState((prev) => {
      if (mode === 'replace') {
        return { ...prev, farmers: imported };
      }

      const normNik = (s: string) => (s || '').replace(/\D/g, '').trim();
      const normText = (s: string) => (s || '').toLowerCase().replace(/\s+/g, ' ').trim();
      const findExistingIdx = (list: FarmerQuota[], item: FarmerQuota) => {
        const itemNik = normNik(item.nik);
        if (itemNik.length >= 6) {
          const idxByNik = list.findIndex((x) => normNik(x.nik) === itemNik);
          if (idxByNik >= 0) return idxByNik;
        }
        const itemNama = normText(item.nama);
        const itemPoktan = normText(item.poktan);
        return list.findIndex(
          (x) =>
            normText(x.nama) === itemNama &&
            normText(x.poktan) === itemPoktan &&
            (itemNik.length < 6 || normNik(x.nik).length < 6)
        );
      };

      const next = [...prev.farmers];
      for (const item of imported) {
        const matchIdx = findExistingIdx(next, item);
        if (matchIdx >= 0) {
          if (mode === 'merge') {
            next[matchIdx] = {
              ...item,
              id: next[matchIdx].id,
            };
          }
          // For 'add_new', keep existing farmer untouched and skip duplicate
        } else {
          next.push(item);
        }
      }
      return { ...prev, farmers: next };
    });
  };

  const handleMarkErdkkFilesProcessed = (files: ProcessedErdkkFile[]) => {
    if (files.length === 0) return;
    setState((prev) => {
      const existing = [...prev.processedErdkkFiles];
      for (const f of files) {
        const idx = existing.findIndex(
          (e) =>
            (e.fileId && e.fileId === f.fileId) ||
            e.fileName.toLowerCase().trim() === f.fileName.toLowerCase().trim()
        );
        if (idx >= 0) {
          existing[idx] = f;
        } else {
          existing.push(f);
        }
      }
      return { ...prev, processedErdkkFiles: existing };
    });
  };

  const handleResetProcessedErdkkFiles = () => {
    setState((prev) => ({ ...prev, processedErdkkFiles: [] }));
  };

  const handleUpdateLocationMeta = (meta: {
    desa?: string;
    kecamatan?: string;
    kabupaten?: string;
    tahun?: number;
  }) => {
    setState((prev) => ({
      ...prev,
      settings: {
        ...prev.settings,
        desa: meta.desa || prev.settings.desa,
        kecamatan: meta.kecamatan || prev.settings.kecamatan,
        kabupaten: meta.kabupaten || prev.settings.kabupaten,
        tahunAlokasi: meta.tahun || prev.settings.tahunAlokasi,
      },
    }));
  };

  const handleAddStockIn = (record: StockInRecord) => {
    setState((prev) => ({
      ...prev,
      stockIns: [record, ...prev.stockIns],
    }));
  };

  const handleDeleteStockIn = (id: string) => {
    setState((prev) => ({
      ...prev,
      stockIns: prev.stockIns.filter((s) => s.id !== id),
    }));
  };

  const handleAddDistributions = (records: DistributionRecord[]) => {
    setState((prev) => ({
      ...prev,
      distributions: [...records, ...prev.distributions],
    }));
  };

  const handleDeleteReceipt = (nomorNota: string) => {
    setState((prev) => ({
      ...prev,
      distributions: prev.distributions.filter((d) => d.nomorNota !== nomorNota),
    }));
  };

  const handleUpdatePrices = (prices: PriceConfigMap) => {
    setState((prev) => ({ ...prev, prices }));
  };

  const handleUpdateOperationalCosts = (operationalCosts: OperationalCostItem[]) => {
    setState((prev) => ({ ...prev, operationalCosts }));
  };

  const handleUpdateSpreadsheetLink = (spreadsheetLink: SpreadsheetLink | null) => {
    setState((prev) => ({ ...prev, spreadsheetLink }));
  };

  const handleUpdateSettings = (settings: AppSettings) => {
    setState((prev) => ({ ...prev, settings }));
  };

  const handleLoadSimulation = () => {
    const sim = createSampleSimulationData(state.prices, state.operationalCosts);
    setState((prev) => ({
      ...prev,
      farmers: sim.farmers,
      distributions: sim.distributions,
    }));
  };

  const handleResetAllData = () => {
    setState({
      ...DEFAULT_APP_STATE,
      spreadsheetLink: state.spreadsheetLink,
      settings: state.settings,
    });
  };

  if (isCheckingAuth) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50">
        <div className="text-center">
          <div className="mx-auto h-7 w-7 animate-spin rounded-full border-2 border-slate-300 border-t-emerald-700" />
          <p className="mt-3 text-sm text-slate-600">Memeriksa sesi aplikasi...</p>
        </div>
      </div>
    );
  }

  if (needsAuth) {
    return (
      <SignedOutLanding
        onSignIn={handleSignIn}
        onSignInRedirect={handleSignInRedirect}
        showRedirectFallback={offerGoogleRedirect}
        showFirebaseSettingsLink={showFirebaseDomainLink}
        firebaseProjectId={firebaseConfig.projectId}
        onEnterBrowserMode={isStaticGitHubPages ? handleEnterBrowserMode : undefined}
        isSigningIn={isSigningIn}
        notice={authNotice}
        authStatus={authStatus}
        onLocalLogin={handleLocalLogin}
        onLocalRegister={handleLocalRegister}
        localAuthBusy={localAuthBusy}
        localAuthError={localAuthError}
        onClearLocalError={() => setLocalAuthError(null)}
      />
    );
  }

  const displayAccountName =
    authMode === 'local'
      ? localUser?.nama || 'Pengurus Kios'
      : authMode === 'browser'
        ? localUser?.nama || 'Pengurus Kios'
        : user?.displayName || 'Pengurus Kios';
  const displayAccountEmail =
    authMode === 'local'
      ? localUser?.email || ''
      : authMode === 'browser'
        ? localUser?.email || 'Penyimpanan lokal browser'
        : user?.email || '';
  const displayAccountRole =
    authMode === 'local'
      ? localUser?.role === 'admin'
        ? 'Admin'
        : 'Petugas'
      : authMode === 'browser'
        ? localUser?.role === 'admin'
          ? 'Admin'
          : localUser?.role === 'petugas'
            ? 'Petugas'
            : 'Lokal'
        : null;

  const currentNav = NAV_ITEMS.find((n) => n.id === activeView) || NAV_ITEMS[0];

  const handleSelectNav = (id: ActiveView) => {
    setActiveView(id);
    setMobileMenuOpen(false);
  };

  const isGlassTheme = themeMode !== 'bersih';

  return (
    <div
      className={`relative flex min-h-screen text-slate-900 ${
        isGlassTheme ? 'bg-transparent' : 'bg-slate-50'
      }`}
    >
      {/* Ambient Translucent Theme Backdrop */}
      {themeMode === 'agraris' && (
        <div
          className="no-print pointer-events-none fixed inset-0 -z-10 overflow-hidden bg-emerald-50/40"
          aria-hidden="true"
        >
          <img
            src={bgAgrarisSoft}
            alt=""
            referrerPolicy="no-referrer"
            className="h-full w-full scale-105 object-cover object-center opacity-75 blur-[6px]"
          />
          <div className="absolute inset-0 bg-gradient-to-br from-emerald-50/55 via-white/35 to-sky-50/55" />
        </div>
      )}
      {themeMode === 'aurora' && (
        <div
          className="no-print theme-aurora-bg pointer-events-none fixed inset-0 -z-10"
          aria-hidden="true"
        />
      )}

      {/* Desktop Sidebar — sticky full viewport height, collapsible for laptops */}
      <aside
        className={`no-print glass-shell-panel sticky top-0 hidden h-screen shrink-0 flex-col border-r border-slate-200 bg-white transition-[width] duration-200 ease-out lg:flex ${
          sidebarCollapsed ? 'w-[68px]' : 'w-56 xl:w-64'
        }`}
      >
        <div
          className={`flex h-16 shrink-0 items-center border-b border-slate-200/70 ${
            sidebarCollapsed ? 'justify-center px-2' : 'justify-between gap-2 px-4 xl:px-5'
          }`}
        >
          <div className={`flex min-w-0 items-center ${sidebarCollapsed ? '' : 'gap-2.5'}`}>
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-emerald-700 text-white shadow-sm">
              <Sprout className="h-4 w-4" />
            </div>
            {!sidebarCollapsed && (
              <span className="truncate font-display text-sm font-bold tracking-tight text-slate-900 xl:text-base">
                {state.settings.namaKios}
              </span>
            )}
          </div>
          {!sidebarCollapsed && (
            <button
              type="button"
              onClick={() => setSidebarCollapsed(true)}
              className="shrink-0 rounded-md p-1.5 text-slate-400 transition-colors hover:bg-slate-900/5 hover:text-slate-700"
              title="Kecilkan sidebar"
              aria-label="Kecilkan sidebar"
            >
              <PanelLeftClose className="h-4 w-4" />
            </button>
          )}
        </div>

        <nav className="flex-1 space-y-1 overflow-y-auto p-2.5 xl:p-3" aria-label="Menu utama">
          {sidebarCollapsed && (
            <button
              type="button"
              onClick={() => setSidebarCollapsed(false)}
              className="mb-1 flex w-full items-center justify-center rounded-md p-2.5 text-slate-500 transition-colors hover:bg-slate-900/5 hover:text-slate-900"
              title="Perluas sidebar"
              aria-label="Perluas sidebar"
            >
              <PanelLeftOpen className="h-4 w-4" />
            </button>
          )}
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeView === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelectNav(item.id)}
                title={sidebarCollapsed ? item.label : undefined}
                aria-label={sidebarCollapsed ? item.label : undefined}
                className={`flex w-full items-center rounded-md py-2.5 text-left text-sm font-medium transition-colors whitespace-nowrap ${
                  sidebarCollapsed ? 'justify-center px-2' : 'gap-3 px-3'
                } ${
                  active
                    ? isGlassTheme
                      ? 'bg-emerald-600/12 text-emerald-900 ring-1 ring-emerald-600/20'
                      : 'bg-emerald-50 text-emerald-800'
                    : isGlassTheme
                      ? 'text-slate-700 hover:bg-white/60 hover:text-slate-900'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <Icon className={`h-4 w-4 shrink-0 ${active ? 'text-emerald-700' : 'text-slate-500'}`} />
                {!sidebarCollapsed && <span className="truncate">{item.label}</span>}
              </button>
            );
          })}
        </nav>

        <div className="shrink-0 border-t border-slate-200/70 p-3 xl:p-4 space-y-3">
          {!sidebarCollapsed && (
            <div>
              <p className="text-[11px] font-medium text-slate-500">Nuansa Tampilan</p>
              <div className="mt-1.5 grid grid-cols-3 gap-1 rounded-md bg-slate-900/5 p-1">
                {(
                  [
                    { id: 'agraris', label: 'Agraris' },
                    { id: 'aurora', label: 'Aurora' },
                    { id: 'bersih', label: 'Bersih' },
                  ] as const
                ).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setThemeMode(t.id)}
                    className={`rounded px-1.5 py-1 text-[11px] font-medium transition-colors ${
                      themeMode === t.id
                        ? 'bg-white text-emerald-800 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className={sidebarCollapsed ? '' : 'border-t border-slate-200/60 pt-3'}>
            {!sidebarCollapsed && (
              <>
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-xs font-medium text-slate-900">
                    {displayAccountName}
                  </span>
                  {displayAccountRole && (
                    <span className="shrink-0 text-[10px] font-semibold uppercase tracking-wide text-emerald-700">
                      {displayAccountRole}
                    </span>
                  )}
                </div>
                <div className="truncate text-[11px] text-slate-500">{displayAccountEmail}</div>
              </>
            )}
            <button
              type="button"
              onClick={handleLogout}
              title={sidebarCollapsed ? 'Keluar Akun' : undefined}
              aria-label={sidebarCollapsed ? 'Keluar Akun' : undefined}
              className={`inline-flex w-full items-center justify-center rounded-md border border-slate-200/90 bg-white/80 text-xs font-medium text-slate-700 hover:bg-white ${
                sidebarCollapsed ? 'p-2' : 'mt-2.5 gap-1.5 px-3 py-1.5'
              }`}
            >
              <LogOut className="h-3.5 w-3.5 shrink-0" />
              {!sidebarCollapsed && <span>Keluar Akun</span>}
            </button>
          </div>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="no-print fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-900/40"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="glass-shell-panel relative z-10 flex w-64 flex-col bg-white shadow-xl">
            <div className="flex h-16 items-center justify-between border-b border-slate-200/70 px-5">
              <span className="truncate font-display text-base font-bold text-slate-900">
                {state.settings.namaKios}
              </span>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100"
                aria-label="Tutup menu"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <nav className="flex-1 space-y-1 p-3">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = activeView === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleSelectNav(item.id)}
                    className={`flex w-full items-center gap-3 rounded-md px-3 py-2.5 text-left text-sm font-medium ${
                      active
                        ? 'bg-emerald-600/12 text-emerald-900'
                        : 'text-slate-700 hover:bg-white/60'
                    }`}
                  >
                    <Icon className={`h-4 w-4 ${active ? 'text-emerald-700' : 'text-slate-500'}`} />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
            <div className="border-t border-slate-200/70 p-4 space-y-3">
              <div className="grid grid-cols-3 gap-1 rounded-md bg-slate-900/5 p-1">
                {(
                  [
                    { id: 'agraris', label: 'Agraris' },
                    { id: 'aurora', label: 'Aurora' },
                    { id: 'bersih', label: 'Bersih' },
                  ] as const
                ).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setThemeMode(t.id)}
                    className={`rounded px-1.5 py-1 text-[11px] font-medium ${
                      themeMode === t.id
                        ? 'bg-white text-emerald-800 shadow-sm'
                        : 'text-slate-600'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
              <div>
                <div className="flex items-center justify-between gap-2">
                  <p className="truncate text-xs font-medium text-slate-900">
                    {displayAccountName}
                  </p>
                  {displayAccountRole && (
                    <span className="shrink-0 text-[10px] font-semibold uppercase tracking-wide text-emerald-700">
                      {displayAccountRole}
                    </span>
                  )}
                </div>
                <p className="truncate text-[11px] text-slate-500">{displayAccountEmail}</p>
              </div>
              <button
                type="button"
                onClick={handleLogout}
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-md border border-slate-300 bg-white/85 px-3 py-2 text-xs font-medium text-slate-700"
              >
                <LogOut className="h-3.5 w-3.5" />
                Keluar Akun
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="no-print glass-topbar sticky top-0 z-20 flex h-14 sm:h-16 items-center justify-between gap-3 border-b border-slate-200 bg-white/95 px-4 backdrop-blur-sm sm:px-5 lg:px-6 xl:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="rounded-md p-2 text-slate-600 hover:bg-slate-100 lg:hidden"
              aria-label="Buka menu navigasi"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="min-w-0">
              <h1 className="truncate font-display text-sm font-bold text-slate-900 sm:text-base lg:text-lg">
                {currentNav.title}
              </h1>
              <p className="hidden truncate text-xs text-slate-500 sm:block">
                {currentNav.subtitle}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-3">
            <span className="hidden text-xs text-slate-500 md:inline whitespace-nowrap">
              {state.settings.desa ? `Desa ${state.settings.desa}` : 'Tahun'} · {state.settings.tahunAlokasi}
            </span>
            {activeView !== 'distribution' && (
              <button
                type="button"
                onClick={() => setActiveView('distribution')}
                className="rounded-md bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-emerald-800 whitespace-nowrap sm:px-3.5 sm:py-2"
              >
                Catat Penyaluran
              </button>
            )}
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1680px] flex-1 p-3 sm:p-5 lg:p-6 xl:p-7">
          {googleBannerNotice && (
            <div
              role="alert"
              className="no-print mb-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-200 bg-amber-50/95 px-4 py-2.5 text-xs text-amber-900"
            >
              <span>{googleBannerNotice}</span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleSignIn}
                  disabled={isSigningIn}
                  className="rounded-md bg-emerald-700 px-3 py-1 font-semibold text-white hover:bg-emerald-800 disabled:opacity-60"
                >
                  {isSigningIn ? 'Menghubungkan...' : 'Hubungkan Google'}
                </button>
                <button
                  type="button"
                  onClick={() => setGoogleBannerNotice(null)}
                  className="rounded-md px-2 py-1 font-medium text-amber-800 hover:bg-amber-100"
                >
                  Tutup
                </button>
              </div>
            </div>
          )}
          {activeView === 'overview' && (
            <OverviewView
              state={state}
              onNavigate={setActiveView}
              onLoadSimulation={handleLoadSimulation}
            />
          )}
          {activeView === 'erdkk' && (
            <ErdkkView
              accessToken={accessToken}
              onAuthExpired={handleAuthExpired}
              farmers={state.farmers}
              distributions={state.distributions}
              processedFiles={state.processedErdkkFiles}
              onAddFarmer={handleAddFarmer}
              onUpdateFarmer={handleUpdateFarmer}
              onDeleteFarmer={handleDeleteFarmer}
              onImportFarmers={handleImportFarmers}
              onMarkFilesProcessed={handleMarkErdkkFilesProcessed}
              onResetProcessedFiles={handleResetProcessedErdkkFiles}
              onUpdateLocationMeta={handleUpdateLocationMeta}
            />
          )}
          {activeView === 'stock_in' && (
            <StockInView
              settings={state.settings}
              stockIns={state.stockIns}
              distributions={state.distributions}
              onAddStockIn={handleAddStockIn}
              onDeleteStockIn={handleDeleteStockIn}
            />
          )}
          {activeView === 'distribution' && (
            <DistributionView
              settings={state.settings}
              farmers={state.farmers}
              distributions={state.distributions}
              prices={state.prices}
              operationalCosts={state.operationalCosts}
              onAddDistributions={handleAddDistributions}
              onDeleteReceipt={handleDeleteReceipt}
            />
          )}
          {activeView === 'pricing' && (
            <PricingCalculatorView
              farmers={state.farmers}
              prices={state.prices}
              operationalCosts={state.operationalCosts}
              dosageNorms={state.dosageNorms}
              onUpdatePrices={handleUpdatePrices}
              onUpdateOperationalCosts={handleUpdateOperationalCosts}
            />
          )}
          {activeView === 'reports' && (
            <ReportsView
              settings={state.settings}
              farmers={state.farmers}
              distributions={state.distributions}
              stockIns={state.stockIns}
            />
          )}
          {activeView === 'sheets' && (
            <GoogleSheetsView
              userEmail={user?.email || localUser?.email || null}
              accessToken={accessToken}
              state={state}
              onUpdateSpreadsheetLink={handleUpdateSpreadsheetLink}
              onImportFarmers={handleImportFarmers}
              onUpdateSettings={handleUpdateSettings}
              onResetAllData={handleResetAllData}
              onAuthExpired={handleAuthExpired}
            />
          )}
        </main>
      </div>
    </div>
  );
}
