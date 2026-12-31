import { LocalAccountUser } from './localAuth';

interface StoredBrowserUser extends LocalAccountUser {
  salt: string;
  passwordHash: string;
}

const BROWSER_ACCOUNTS_KEY = 'kdmp_browser_accounts_v1';
const PBKDF2_ITERATIONS = 100_000;

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function hexToBytes(hex: string): Uint8Array {
  const clean = hex.length % 2 === 0 ? hex : `0${hex}`;
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i += 1) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function constantTimeEqualHex(aHex: string, bHex: string): boolean {
  const a = hexToBytes(aHex);
  const b = hexToBytes(bHex);
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

async function derivePasswordHash(password: string, saltHex: string): Promise<string> {
  if (!window.crypto?.subtle) {
    throw new Error('Browser ini tidak mendukung enkripsi kata sandi lokal (gunakan HTTPS).');
  }
  const encoder = new TextEncoder();
  const keyMaterial = await window.crypto.subtle.importKey(
    'raw',
    encoder.encode(password),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const saltBytes = hexToBytes(saltHex);
  const saltBuffer = saltBytes.buffer.slice(
    saltBytes.byteOffset,
    saltBytes.byteOffset + saltBytes.byteLength
  ) as ArrayBuffer;
  const bits = await window.crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: saltBuffer,
      iterations: PBKDF2_ITERATIONS,
      hash: 'SHA-256',
    },
    keyMaterial,
    256
  );
  return bytesToHex(new Uint8Array(bits));
}

function readBrowserAccounts(): StoredBrowserUser[] {
  try {
    const raw = localStorage.getItem(BROWSER_ACCOUNTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as StoredBrowserUser[]) : [];
  } catch {
    return [];
  }
}

function writeBrowserAccounts(accounts: StoredBrowserUser[]): void {
  localStorage.setItem(BROWSER_ACCOUNTS_KEY, JSON.stringify(accounts));
}

function toPublicUser(u: StoredBrowserUser): LocalAccountUser {
  return {
    id: u.id,
    nama: u.nama,
    email: u.email,
    role: u.role,
    createdAt: u.createdAt,
  };
}

export function hasBrowserAccounts(): boolean {
  return readBrowserAccounts().length > 0;
}

export function isStaticPagesHost(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.location.hostname.endsWith('.github.io') ||
    window.location.protocol === 'file:'
  );
}

export async function registerBrowserAccount(input: {
  nama: string;
  email: string;
  password: string;
  namaKios?: string;
}): Promise<{ user: LocalAccountUser; initialNamaKios?: string | null }> {
  const nama = input.nama.trim();
  const email = input.email.trim().toLowerCase();
  const password = input.password;
  const namaKios = input.namaKios?.trim() || '';

  if (nama.length < 2 || nama.length > 100) {
    throw new Error('Nama lengkap wajib diisi (2–100 karakter).');
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
    throw new Error('Format alamat email tidak valid.');
  }
  if (password.length < 6 || password.length > 128) {
    throw new Error('Kata sandi minimal 6 karakter.');
  }

  const accounts = readBrowserAccounts();
  if (accounts.some((u) => u.email.toLowerCase() === email)) {
    throw new Error('Email tersebut sudah terdaftar di browser ini. Silakan masuk.');
  }

  const saltBytes = new Uint8Array(16);
  window.crypto.getRandomValues(saltBytes);
  const salt = bytesToHex(saltBytes);
  const passwordHash = await derivePasswordHash(password, salt);

  const randomId = new Uint8Array(8);
  window.crypto.getRandomValues(randomId);

  const newAccount: StoredBrowserUser = {
    id: `brw_${bytesToHex(randomId)}`,
    nama,
    email,
    role: accounts.length === 0 ? 'admin' : 'petugas',
    salt,
    passwordHash,
    createdAt: new Date().toISOString(),
  };

  accounts.push(newAccount);
  writeBrowserAccounts(accounts);

  return {
    user: toPublicUser(newAccount),
    initialNamaKios: namaKios ? namaKios.slice(0, 100) : null,
  };
}

export async function loginBrowserAccount(input: {
  email: string;
  password: string;
}): Promise<{ user: LocalAccountUser }> {
  const email = input.email.trim().toLowerCase();
  const password = input.password;

  if (!email || !password) {
    throw new Error('Masukkan email dan kata sandi dengan benar.');
  }

  const accounts = readBrowserAccounts();
  const user = accounts.find((u) => u.email.toLowerCase() === email);
  if (!user) {
    throw new Error('Email atau kata sandi tidak cocok.');
  }

  const computedHash = await derivePasswordHash(password, user.salt);
  if (!constantTimeEqualHex(computedHash, user.passwordHash)) {
    throw new Error('Email atau kata sandi tidak cocok.');
  }

  return { user: toPublicUser(user) };
}
