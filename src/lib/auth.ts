import { initializeApp } from 'firebase/app';
import {
  getAuth,
  getRedirectResult,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signInWithRedirect,
  User,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);

export const SHEETS_SCOPES = [
  'https://www.googleapis.com/auth/spreadsheets',
  'https://www.googleapis.com/auth/drive.readonly',
];

const provider = new GoogleAuthProvider();
for (const scope of SHEETS_SCOPES) {
  provider.addScope(scope);
}
provider.setCustomParameters({ prompt: 'select_account' });

let isSigningIn = false;
// Access token is strictly kept in memory — never persisted in localStorage or sessionStorage.
let cachedAccessToken: string | null = null;

export function isTopLevelWindow(): boolean {
  try {
    return window.self === window.top;
  } catch {
    return false;
  }
}

export function getAuthErrorCode(err: unknown): string {
  if (err && typeof err === 'object' && 'code' in err && typeof err.code === 'string') {
    return err.code;
  }
  return '';
}

export function describeGoogleAuthError(err: unknown): {
  message: string;
  code: string;
  offerRedirect: boolean;
  unauthorizedDomain?: boolean;
} {
  const code = getAuthErrorCode(err);
  const hostname = typeof window !== 'undefined' ? window.location.hostname : '';
  const canRedirect = isTopLevelWindow();

  switch (code) {
    case 'auth/unauthorized-domain':
      return {
        code,
        offerRedirect: false,
        unauthorizedDomain: true,
        message: `Domain "${hostname || 'ini'}" belum diizinkan untuk login Google. Tambahkan domain tersebut di Firebase Console (Authentication → Settings → Authorized domains), atau buka aplikasi melalui tautan resmi AI Studio.`,
      };
    case 'auth/popup-blocked':
      return {
        code,
        offerRedirect: canRedirect,
        message: canRedirect
          ? 'Jendela pop-up login Google diblokir oleh browser. Izinkan pop-up atau gunakan tombol masuk tanpa pop-up di bawah.'
          : 'Jendela pop-up login Google diblokir oleh browser. Klik ikon pop-up terblokir di bilah alamat, pilih Izinkan, lalu coba kembali.',
      };
    case 'auth/popup-closed-by-user':
      return {
        code,
        offerRedirect: false,
        message: 'Jendela login Google ditutup sebelum selesai. Klik tombol Sign in with Google untuk mencoba lagi.',
      };
    case 'auth/cancelled-popup-request':
      return {
        code,
        offerRedirect: false,
        message: 'Jendela login Google lain masih terbuka. Tutup jendela tersebut lalu klik Sign in with Google kembali.',
      };
    case 'auth/network-request-failed':
      return {
        code,
        offerRedirect: false,
        message: 'Koneksi internet bermasalah saat menghubungi Google. Periksa jaringan lalu coba kembali.',
      };
    case 'auth/operation-not-allowed':
      return {
        code,
        offerRedirect: false,
        message: 'Metode login Google belum diaktifkan pada konfigurasi autentikasi proyek ini.',
      };
    case 'auth/account-exists-with-different-credential':
      return {
        code,
        offerRedirect: false,
        message: 'Akun Google ini sudah terdaftar dengan metode masuk yang berbeda.',
      };
    case 'auth/web-storage-unsupported':
      return {
        code,
        offerRedirect: false,
        message: 'Penyimpanan sesi browser diblokir (mis. cookie pihak ketiga nonaktif). Aktifkan penyimpanan situs lalu coba lagi.',
      };
    case 'auth/internal-error':
    case 'auth/invalid-api-key':
      return {
        code,
        offerRedirect: false,
        message: `Konfigurasi autentikasi Google mengalami kendala (${code}). Coba muat ulang halaman atau buka tautan resmi aplikasi.`,
      };
    default: {
      const rawMessage = err instanceof Error ? err.message : '';
      if (rawMessage.includes('izin akses Google Sheets')) {
        return {
          code: 'missing-access-token',
          offerRedirect: false,
          message:
            'Izin akses Google Drive/Sheets belum disetujui. Saat memilih akun Google, pastikan seluruh izin akses dicentang lalu coba lagi.',
        };
      }
      return {
        code,
        offerRedirect: canRedirect,
        message: code
          ? `Gagal masuk dengan akun Google (${code}). Izinkan pop-up atau coba kembali beberapa saat lagi.`
          : 'Gagal masuk dengan akun Google. Izinkan pop-up atau coba kembali beberapa saat lagi.',
      };
    }
  }
}

export const initAuth = (
  onAuthSuccess?: (user: User, token: string) => void,
  onAuthFailure?: () => void,
  onRedirectError?: (err: unknown) => void
) => {
  let redirectChecked = false;
  let unsubscribeAuth = () => {};

  const startListener = () => {
    unsubscribeAuth = onAuthStateChanged(auth, (user: User | null) => {
      if (user) {
        if (cachedAccessToken) {
          onAuthSuccess?.(user, cachedAccessToken);
        } else if (!isSigningIn && redirectChecked) {
          cachedAccessToken = null;
          onAuthFailure?.();
        }
      } else if (!isSigningIn && redirectChecked) {
        cachedAccessToken = null;
        onAuthFailure?.();
      }
    });
  };

  if (isTopLevelWindow()) {
    getRedirectResult(auth)
      .then((result) => {
        if (result?.user) {
          const credential = GoogleAuthProvider.credentialFromResult(result);
          if (credential?.accessToken) {
            cachedAccessToken = credential.accessToken;
            onAuthSuccess?.(result.user, cachedAccessToken);
          }
        }
      })
      .catch((err) => {
        onRedirectError?.(err);
      })
      .finally(() => {
        redirectChecked = true;
        startListener();
      });
  } else {
    redirectChecked = true;
    startListener();
  }

  return () => {
    unsubscribeAuth();
  };
};

export const googleSignIn = async (): Promise<{
  user: User;
  accessToken: string;
}> => {
  try {
    isSigningIn = true;
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('Gagal mendapatkan izin akses Google Sheets dari akun Google.');
    }
    cachedAccessToken = credential.accessToken;
    return { user: result.user, accessToken: cachedAccessToken };
  } finally {
    isSigningIn = false;
  }
};

export const googleSignInRedirect = async (): Promise<void> => {
  isSigningIn = true;
  try {
    await signInWithRedirect(auth, provider);
  } catch (err) {
    isSigningIn = false;
    throw err;
  }
};

export const getAccessToken = (): string | null => cachedAccessToken;

export const clearAccessToken = (): void => {
  cachedAccessToken = null;
};

export const logout = async (): Promise<void> => {
  await auth.signOut();
  cachedAccessToken = null;
};
