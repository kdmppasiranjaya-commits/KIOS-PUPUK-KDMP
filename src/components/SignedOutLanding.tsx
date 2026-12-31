import { FormEvent, useEffect, useState } from 'react';
import {
  Database,
  Eye,
  EyeOff,
  Loader2,
  Sprout,
  UserPlus,
  LogIn,
} from 'lucide-react';
import { AuthStatusResponse } from '../lib/localAuth';
import heroImage from '../assets/images/kdmp_rice_field_1798632968344.jpg';

interface SignedOutLandingProps {
  onSignIn: () => void;
  onSignInRedirect?: () => void;
  showRedirectFallback?: boolean;
  isSigningIn: boolean;
  notice: string | null;
  authStatus: AuthStatusResponse | null;
  onLocalLogin: (input: { email: string; password: string }) => Promise<void>;
  onLocalRegister: (input: {
    nama: string;
    email: string;
    password: string;
    namaKios?: string;
  }) => Promise<void>;
  localAuthBusy: boolean;
  localAuthError: string | null;
  onClearLocalError: () => void;
  showFirebaseSettingsLink?: boolean;
  firebaseProjectId?: string;
  onEnterBrowserMode?: () => void;
}

const HERO_IMAGE = heroImage;

export function SignedOutLanding({
  onSignIn,
  onSignInRedirect,
  showRedirectFallback,
  isSigningIn,
  notice,
  authStatus,
  onLocalLogin,
  onLocalRegister,
  localAuthBusy,
  localAuthError,
  onClearLocalError,
  showFirebaseSettingsLink,
  firebaseProjectId,
  onEnterBrowserMode,
}: SignedOutLandingProps) {
  const [imgFailed, setImgFailed] = useState(false);
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [hasInitializedMode, setHasInitializedMode] = useState(false);

  // Login form fields
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [showLoginPassword, setShowLoginPassword] = useState(false);

  // Register form fields
  const [regNama, setRegNama] = useState('');
  const [regNamaKios, setRegNamaKios] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regConfirmPassword, setRegConfirmPassword] = useState('');
  const [showRegPassword, setShowRegPassword] = useState(false);

  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (authStatus && !hasInitializedMode) {
      setMode(authStatus.hasAccounts ? 'login' : 'register');
      setHasInitializedMode(true);
    }
  }, [authStatus, hasInitializedMode]);

  const switchMode = (nextMode: 'login' | 'register') => {
    setMode(nextMode);
    setFormError(null);
    onClearLocalError();
  };

  const handleLoginSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    onClearLocalError();

    const email = loginEmail.trim();
    if (!email || !loginPassword) {
      setFormError('Masukkan email dan kata sandi untuk masuk.');
      return;
    }

    await onLocalLogin({ email, password: loginPassword });
  };

  const handleRegisterSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    onClearLocalError();

    const nama = regNama.trim();
    const email = regEmail.trim();
    const namaKios = regNamaKios.trim();

    if (nama.length < 2) {
      setFormError('Masukkan nama lengkap minimal 2 karakter.');
      return;
    }
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setFormError('Masukkan alamat email yang valid.');
      return;
    }
    if (regPassword.length < 6) {
      setFormError('Kata sandi minimal 6 karakter.');
      return;
    }
    if (regPassword !== regConfirmPassword) {
      setFormError('Konfirmasi kata sandi tidak cocok.');
      return;
    }

    await onLocalRegister({
      nama,
      email,
      password: regPassword,
      ...(isFirstAccount && namaKios ? { namaKios } : {}),
    });
  };

  const isFirstAccount = authStatus?.hasAccounts === false;
  const activeError = formError || localAuthError;

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <div className="mx-auto grid min-h-screen max-w-[1440px] grid-cols-1 lg:grid-cols-12">
        {/* Left Auth Column */}
        <main className="flex flex-col justify-between px-5 py-7 sm:px-10 lg:col-span-6 lg:px-14 lg:py-10">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-emerald-700 text-white">
                <Sprout className="h-4 w-4" />
              </div>
              <span className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap">
                KDMP Kios Pupuk
              </span>
            </div>
            <span className="hidden text-xs font-medium text-slate-500 sm:inline whitespace-nowrap">
              Pasiranjaya · Distribusi Bersubsidi
            </span>
          </div>

          <div className="mx-auto my-8 w-full max-w-md lg:my-6">
            <div>
              <h1
                className="font-display text-2xl font-bold leading-tight tracking-tight text-slate-900 sm:text-3xl"
                style={{ textWrap: 'balance' }}
              >
                {mode === 'login' ? 'Masuk ke KDMP Kios Pupuk' : 'Buat Akun Pengurus'}
              </h1>
              <p className="mt-2 text-sm leading-relaxed text-slate-600">
                {mode === 'login'
                  ? 'Masuk dengan akun Anda untuk membuka data e-RDKK, penyaluran, harga HET, dan laporan kios.'
                  : isFirstAccount
                    ? 'Belum ada akun terdaftar. Akun pertama otomatis menjadi pengelola utama (Admin) kios.'
                    : 'Daftarkan akun petugas baru untuk mengakses dan mencatat data kios secara bersama.'}
              </p>
            </div>

            {/* Tab Switcher */}
            <div
              className="mt-6 grid grid-cols-2 gap-1 rounded-lg bg-slate-200/70 p-1"
              role="tablist"
              aria-label="Pilih mode autentikasi"
            >
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'login'}
                onClick={() => switchMode('login')}
                className={`inline-flex items-center justify-center gap-1.5 rounded-md px-3 py-2 text-sm font-medium transition-colors ${
                  mode === 'login'
                    ? 'bg-white text-emerald-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <LogIn className="h-4 w-4" />
                Masuk
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'register'}
                onClick={() => switchMode('register')}
                className={`inline-flex items-center justify-center gap-1.5 rounded-md px-3 py-2 text-sm font-medium transition-colors ${
                  mode === 'register'
                    ? 'bg-white text-emerald-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <UserPlus className="h-4 w-4" />
                Buat Akun Baru
              </button>
            </div>

            {/* Auth Form Card */}
            <div className="mt-4 rounded-xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
              {mode === 'login' ? (
                <form onSubmit={handleLoginSubmit} className="space-y-4" noValidate>
                  <div>
                    <label
                      htmlFor="login-email"
                      className="block text-xs font-semibold text-slate-700"
                    >
                      Email
                    </label>
                    <input
                      id="login-email"
                      type="email"
                      autoComplete="email"
                      value={loginEmail}
                      onChange={(e) => setLoginEmail(e.target.value)}
                      placeholder="contoh@kiospupuk.id"
                      disabled={localAuthBusy}
                      className="mt-1.5 block w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 disabled:bg-slate-50"
                      required
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="login-password"
                      className="block text-xs font-semibold text-slate-700"
                    >
                      Kata Sandi
                    </label>
                    <div className="relative mt-1.5">
                      <input
                        id="login-password"
                        type={showLoginPassword ? 'text' : 'password'}
                        autoComplete="current-password"
                        value={loginPassword}
                        onChange={(e) => setLoginPassword(e.target.value)}
                        placeholder="Masukkan kata sandi"
                        disabled={localAuthBusy}
                        className="block w-full rounded-md border border-slate-300 bg-white py-2 pl-3 pr-10 text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 disabled:bg-slate-50"
                        required
                      />
                      <button
                        type="button"
                        onClick={() => setShowLoginPassword((prev) => !prev)}
                        className="absolute inset-y-0 right-0 flex items-center px-3 text-slate-400 hover:text-slate-700"
                        aria-label={showLoginPassword ? 'Sembunyikan kata sandi' : 'Lihat kata sandi'}
                      >
                        {showLoginPassword ? (
                          <EyeOff className="h-4 w-4" />
                        ) : (
                          <Eye className="h-4 w-4" />
                        )}
                      </button>
                    </div>
                  </div>

                  {activeError && (
                    <p
                      role="alert"
                      className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-800"
                    >
                      {activeError}
                    </p>
                  )}

                  <button
                    type="submit"
                    disabled={localAuthBusy}
                    className="inline-flex w-full items-center justify-center gap-2 rounded-md bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {localAuthBusy && <Loader2 className="h-4 w-4 animate-spin" />}
                    {localAuthBusy ? 'Memverifikasi akun...' : 'Masuk ke Sistem'}
                  </button>
                </form>
              ) : (
                <form onSubmit={handleRegisterSubmit} className="space-y-3.5" noValidate>
                  <div>
                    <label
                      htmlFor="reg-nama"
                      className="block text-xs font-semibold text-slate-700"
                    >
                      Nama Lengkap
                    </label>
                    <input
                      id="reg-nama"
                      type="text"
                      autoComplete="name"
                      value={regNama}
                      onChange={(e) => setRegNama(e.target.value)}
                      placeholder="Contoh: Budi Santoso"
                      disabled={localAuthBusy}
                      className="mt-1 block w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 disabled:bg-slate-50"
                      required
                    />
                  </div>

                  {isFirstAccount && (
                    <div>
                      <label
                        htmlFor="reg-kios"
                        className="block text-xs font-semibold text-slate-700"
                      >
                        Nama Kios <span className="font-normal text-slate-400">(opsional)</span>
                      </label>
                      <input
                        id="reg-kios"
                        type="text"
                        value={regNamaKios}
                        onChange={(e) => setRegNamaKios(e.target.value)}
                        placeholder="Contoh: KDMP Kios Pupuk Pasiranjaya"
                        disabled={localAuthBusy}
                        className="mt-1 block w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 disabled:bg-slate-50"
                      />
                    </div>
                  )}

                  <div>
                    <label
                      htmlFor="reg-email"
                      className="block text-xs font-semibold text-slate-700"
                    >
                      Email
                    </label>
                    <input
                      id="reg-email"
                      type="email"
                      autoComplete="email"
                      value={regEmail}
                      onChange={(e) => setRegEmail(e.target.value)}
                      placeholder="contoh@kiospupuk.id"
                      disabled={localAuthBusy}
                      className="mt-1 block w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 disabled:bg-slate-50"
                      required
                    />
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label
                        htmlFor="reg-password"
                        className="block text-xs font-semibold text-slate-700"
                      >
                        Kata Sandi
                      </label>
                      <div className="relative mt-1">
                        <input
                          id="reg-password"
                          type={showRegPassword ? 'text' : 'password'}
                          autoComplete="new-password"
                          value={regPassword}
                          onChange={(e) => setRegPassword(e.target.value)}
                          placeholder="Min. 6 karakter"
                          disabled={localAuthBusy}
                          className="block w-full rounded-md border border-slate-300 bg-white py-2 pl-3 pr-9 text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 disabled:bg-slate-50"
                          required
                        />
                        <button
                          type="button"
                          onClick={() => setShowRegPassword((prev) => !prev)}
                          className="absolute inset-y-0 right-0 flex items-center px-2.5 text-slate-400 hover:text-slate-700"
                          aria-label={showRegPassword ? 'Sembunyikan kata sandi' : 'Lihat kata sandi'}
                        >
                          {showRegPassword ? (
                            <EyeOff className="h-4 w-4" />
                          ) : (
                            <Eye className="h-4 w-4" />
                          )}
                        </button>
                      </div>
                    </div>

                    <div>
                      <label
                        htmlFor="reg-confirm"
                        className="block text-xs font-semibold text-slate-700"
                      >
                        Konfirmasi Sandi
                      </label>
                      <input
                        id="reg-confirm"
                        type={showRegPassword ? 'text' : 'password'}
                        autoComplete="new-password"
                        value={regConfirmPassword}
                        onChange={(e) => setRegConfirmPassword(e.target.value)}
                        placeholder="Ulangi kata sandi"
                        disabled={localAuthBusy}
                        className="mt-1 block w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 disabled:bg-slate-50"
                        required
                      />
                    </div>
                  </div>

                  {activeError && (
                    <p
                      role="alert"
                      className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-800"
                    >
                      {activeError}
                    </p>
                  )}

                  <button
                    type="submit"
                    disabled={localAuthBusy}
                    className="inline-flex w-full items-center justify-center gap-2 rounded-md bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {localAuthBusy && <Loader2 className="h-4 w-4 animate-spin" />}
                    {localAuthBusy ? 'Membuat akun...' : 'Buat Akun & Masuk'}
                  </button>
                </form>
              )}

              <div className="mt-4 flex items-start gap-2 border-t border-slate-100 pt-3 text-xs text-slate-500">
                <Database className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-700" />
                <span>
                  {onEnterBrowserMode
                    ? 'Akun & data tersimpan otomatis di penyimpanan lokal browser perangkat ini.'
                    : 'Database aplikasi terhubung otomatis setelah Anda masuk.'}
                </span>
              </div>
            </div>

            {/* Quiet Google Sign-In Divider */}
            <div className="my-5 flex items-center gap-3">
              <div className="h-px flex-1 bg-slate-200" />
              <span className="text-xs font-medium text-slate-400">atau</span>
              <div className="h-px flex-1 bg-slate-200" />
            </div>

            <div className="flex flex-col items-center">
              <button
                type="button"
                onClick={onSignIn}
                disabled={isSigningIn || localAuthBusy}
                className="gsi-material-button w-full justify-center"
              >
                <div className="gsi-material-button-content-wrapper">
                  <div className="gsi-material-button-icon">
                    <svg
                      version="1.1"
                      xmlns="http://www.w3.org/2000/svg"
                      viewBox="0 0 48 48"
                      style={{ display: 'block' }}
                    >
                      <path
                        fill="#EA4335"
                        d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                      />
                      <path
                        fill="#4285F4"
                        d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                      />
                      <path
                        fill="#FBBC05"
                        d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                      />
                      <path
                        fill="#34A853"
                        d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                      />
                    </svg>
                  </div>
                  <span className="gsi-material-button-contents">
                    {isSigningIn ? 'Menghubungkan ke Google...' : 'Sign in with Google'}
                  </span>
                </div>
              </button>

              {notice && (
                <div
                  role="alert"
                  className="mt-3 w-full rounded-md border border-red-200 bg-red-50 px-3 py-2.5 text-xs leading-relaxed text-red-800"
                >
                  <p>{notice}</p>
                  {showFirebaseSettingsLink && firebaseProjectId && (
                    <a
                      href={`https://console.firebase.google.com/project/${firebaseProjectId}/authentication/settings`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="mt-2 inline-flex w-full items-center justify-center rounded-md border border-red-300 bg-white px-3 py-1.5 text-xs font-semibold text-red-900 transition-colors hover:bg-red-100"
                    >
                      Buka Pengaturan Authorized Domains Firebase
                    </a>
                  )}
                  {showRedirectFallback && onSignInRedirect && (
                    <button
                      type="button"
                      onClick={onSignInRedirect}
                      disabled={isSigningIn || localAuthBusy}
                      className="mt-2 inline-flex w-full items-center justify-center rounded-md border border-red-300 bg-white px-3 py-1.5 text-xs font-semibold text-red-900 transition-colors hover:bg-red-100 disabled:opacity-60"
                    >
                      Masuk Google tanpa pop-up (Redirect)
                    </button>
                  )}
                </div>
              )}

              {onEnterBrowserMode && (
                <div className="mt-3 w-full rounded-md border border-emerald-200 bg-emerald-50/80 p-3 text-xs text-emerald-950">
                  <p className="leading-relaxed">
                    Halaman GitHub Pages bersifat statis tanpa server backend. Anda tetap dapat langsung membuka dashboard menggunakan penyimpanan lokal browser ini.
                  </p>
                  <button
                    type="button"
                    onClick={onEnterBrowserMode}
                    className="mt-2 inline-flex w-full items-center justify-center rounded-md bg-emerald-700 px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-emerald-800"
                  >
                    Masuk Mode Browser (Tanpa Server)
                  </button>
                </div>
              )}

              <p className="mt-2.5 text-center text-[11px] leading-relaxed text-slate-500">
                Gunakan akun Google jika ingin mengambil PDF e-RDKK dari Drive atau menyinkronkan laporan ke Google Sheets.
              </p>
            </div>
          </div>

          <footer className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500">
            <span>KDMP Kios Pupuk</span>
            <span aria-hidden="true">·</span>
            <span>Transparansi Kuota &amp; Harga HET</span>
            <span aria-hidden="true">·</span>
            <span>Akun &amp; Database Terintegrasi</span>
          </footer>
        </main>

        {/* Right Editorial Image Column */}
        <aside className="relative hidden overflow-hidden bg-slate-900 lg:col-span-6 lg:block">
          {!imgFailed ? (
            <img
              src={HERO_IMAGE}
              alt="Hamparan sawah terasering Indonesia dan gudang koperasi pertanian di pagi hari"
              referrerPolicy="no-referrer"
              onError={() => setImgFailed(true)}
              className="h-full w-full object-cover"
            />
          ) : (
            <div className="flex h-full w-full flex-col items-center justify-center bg-slate-800 p-12 text-center text-slate-200">
              <Sprout className="h-12 w-12 text-emerald-400" />
              <p className="mt-4 font-display text-xl font-bold">KDMP Kios Pupuk</p>
              <p className="mt-1 text-sm text-slate-400">
                Distribusi pupuk subsidi transparan berbasis e-RDKK
              </p>
            </div>
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-slate-950/85 via-slate-950/25 to-transparent" />
          <div className="absolute right-0 bottom-0 left-0 p-10 text-white">
            <p className="text-xs font-medium tracking-wide text-emerald-300">
              Akuntabilitas Distribusi Pertanian
            </p>
            <p className="mt-2 max-w-md font-display text-2xl font-semibold leading-snug">
              Satu catatan terpadu dari alokasi e-RDKK hingga kwitansi penyaluran petani.
            </p>
            <div className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-white/20 pt-4 text-xs text-slate-200">
              <span>Urea · NPK Phonska · NPK Formula · Organik</span>
              <span aria-hidden="true">·</span>
              <span>Laporan Bulanan &amp; Per Wilayah</span>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
