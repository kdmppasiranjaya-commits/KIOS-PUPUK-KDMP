import 'dotenv/config';
import express from 'express';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';
import { createServer as createViteServer } from 'vite';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '25mb' }));

// --- Persistent Server Database & Salted Scrypt Auth ---
const DATA_DIR = path.resolve(__dirname, 'data');
const DB_FILE = path.resolve(DATA_DIR, 'kdmp-db.json');
if (!DB_FILE.startsWith(DATA_DIR + path.sep)) {
  throw new Error('Invalid database path configuration');
}

const SESSION_SECRET =
  process.env.SESSION_SECRET && process.env.SESSION_SECRET.length >= 16
    ? process.env.SESSION_SECRET
    : crypto.randomBytes(32).toString('hex');

const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

interface DbUserRecord {
  id: string;
  nama: string;
  email: string;
  role: 'admin' | 'petugas';
  salt: string;
  passwordHash: string;
  createdAt: string;
}

interface PublicUser {
  id: string;
  nama: string;
  email: string;
  role: 'admin' | 'petugas';
  createdAt: string;
}

interface ServerDbPayload {
  users: DbUserRecord[];
  appState: Record<string, unknown> | null;
  stateUpdatedAt: string | null;
  stateUpdatedBy: string | null;
}

const DEFAULT_DB: ServerDbPayload = {
  users: [],
  appState: null,
  stateUpdatedAt: null,
  stateUpdatedBy: null,
};

const revokedTokenJtis = new Set<string>();
const authRateMap = new Map<string, { count: number; resetAt: number }>();

function ensureDataDir(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
  }
}

function readDb(): ServerDbPayload {
  try {
    ensureDataDir();
    if (!fs.existsSync(DB_FILE)) {
      return { ...DEFAULT_DB, users: [] };
    }
    const raw = fs.readFileSync(DB_FILE, 'utf8');
    const parsed = JSON.parse(raw) as Partial<ServerDbPayload>;
    return {
      users: Array.isArray(parsed.users) ? parsed.users : [],
      appState:
        parsed.appState && typeof parsed.appState === 'object' && !Array.isArray(parsed.appState)
          ? (parsed.appState as Record<string, unknown>)
          : null,
      stateUpdatedAt: typeof parsed.stateUpdatedAt === 'string' ? parsed.stateUpdatedAt : null,
      stateUpdatedBy: typeof parsed.stateUpdatedBy === 'string' ? parsed.stateUpdatedBy : null,
    };
  } catch (err) {
    console.error('Failed to read local DB:', err);
    return { ...DEFAULT_DB, users: [] };
  }
}

function writeDb(db: ServerDbPayload): void {
  ensureDataDir();
  const tmpFile = path.resolve(DATA_DIR, `kdmp-db.${crypto.randomBytes(6).toString('hex')}.tmp`);
  if (!tmpFile.startsWith(DATA_DIR + path.sep)) {
    throw new Error('Invalid temporary database path');
  }
  fs.writeFileSync(tmpFile, JSON.stringify(db, null, 2), { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(tmpFile, DB_FILE);
}

function toPublicUser(u: DbUserRecord): PublicUser {
  return {
    id: u.id,
    nama: u.nama,
    email: u.email,
    role: u.role,
    createdAt: u.createdAt,
  };
}

function hashPassword(password: string, saltHex?: string): { salt: string; hash: string } {
  const salt = saltHex || crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return { salt, hash: derived };
}

function verifyPassword(password: string, salt: string, expectedHashHex: string): boolean {
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHashHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

function signSessionToken(user: DbUserRecord): string {
  const payload = {
    sub: user.id,
    email: user.email,
    role: user.role,
    jti: crypto.randomBytes(16).toString('hex'),
    exp: Date.now() + SESSION_TTL_MS,
  };
  const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(body).digest('base64url');
  return `${body}.${sig}`;
}

interface VerifiedSession {
  sub: string;
  email: string;
  role: 'admin' | 'petugas';
  jti: string;
  exp: number;
}

function verifySessionToken(token: string): VerifiedSession | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  if (!body || !sig) return null;
  const expectedSig = crypto.createHmac('sha256', SESSION_SECRET).update(body).digest('base64url');
  const sigBuf = Buffer.from(sig, 'utf8');
  const expBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as VerifiedSession;
    if (!payload.sub || !payload.jti || typeof payload.exp !== 'number') return null;
    if (Date.now() > payload.exp) return null;
    if (revokedTokenJtis.has(payload.jti)) return null;
    return payload;
  } catch {
    return null;
  }
}

function extractBearerToken(req: express.Request): string | null {
  const header = req.headers.authorization;
  if (typeof header !== 'string' || !header.startsWith('Bearer ')) return null;
  const token = header.slice(7).trim();
  return token.length > 10 ? token : null;
}

function checkAuthRateLimit(ip: string): boolean {
  const now = Date.now();
  const entry = authRateMap.get(ip);
  if (!entry || now > entry.resetAt) {
    authRateMap.set(ip, { count: 1, resetAt: now + 60_000 });
    return true;
  }
  entry.count += 1;
  return entry.count <= 20;
}

function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) && email.length <= 160;
}

function requireLocalAuth(
  req: express.Request,
  res: express.Response,
  next: express.NextFunction
): void {
  const token = extractBearerToken(req);
  if (!token) {
    res.status(401).json({ error: 'Sesi login tidak ditemukan. Silakan masuk kembali.' });
    return;
  }
  const session = verifySessionToken(token);
  if (!session) {
    res.status(401).json({ error: 'Sesi login telah berakhir. Silakan masuk kembali.' });
    return;
  }
  const db = readDb();
  const user = db.users.find((u) => u.id === session.sub);
  if (!user) {
    res.status(401).json({ error: 'Akun tidak ditemukan. Silakan masuk kembali.' });
    return;
  }
  (req as express.Request & { authUser?: PublicUser; authSession?: VerifiedSession }).authUser =
    toPublicUser(user);
  (req as express.Request & { authUser?: PublicUser; authSession?: VerifiedSession }).authSession =
    session;
  next();
}

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, service: 'kdmp-kios-pupuk' });
});

app.get('/api/auth/status', (_req, res) => {
  const db = readDb();
  res.json({
    hasAccounts: db.users.length > 0,
    databaseConnected: true,
    hasSavedData: db.appState !== null,
  });
});

app.post('/api/auth/register', (req, res) => {
  const ip = req.ip || req.socket.remoteAddress || 'unknown';
  if (!checkAuthRateLimit(ip)) {
    res.status(429).json({ error: 'Terlalu banyak percobaan. Tunggu 1 menit lalu coba lagi.' });
    return;
  }

  const rawNama = typeof req.body?.nama === 'string' ? req.body.nama.trim() : '';
  const rawEmail = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  const rawPassword = typeof req.body?.password === 'string' ? req.body.password : '';
  const rawNamaKios = typeof req.body?.namaKios === 'string' ? req.body.namaKios.trim() : '';

  if (rawNama.length < 2 || rawNama.length > 100) {
    res.status(400).json({ error: 'Nama lengkap wajib diisi (2–100 karakter).' });
    return;
  }
  if (!isValidEmail(rawEmail)) {
    res.status(400).json({ error: 'Format alamat email tidak valid.' });
    return;
  }
  if (rawPassword.length < 6 || rawPassword.length > 128) {
    res.status(400).json({ error: 'Kata sandi minimal 6 karakter.' });
    return;
  }

  const db = readDb();
  if (db.users.some((u) => u.email.toLowerCase() === rawEmail)) {
    res.status(409).json({ error: 'Email tersebut sudah terdaftar. Silakan masuk menggunakan akun Anda.' });
    return;
  }

  const { salt, hash } = hashPassword(rawPassword);
  const newUser: DbUserRecord = {
    id: `usr_${crypto.randomBytes(8).toString('hex')}`,
    nama: rawNama,
    email: rawEmail,
    role: db.users.length === 0 ? 'admin' : 'petugas',
    salt,
    passwordHash: hash,
    createdAt: new Date().toISOString(),
  };

  db.users.push(newUser);
  if (rawNamaKios && db.appState && typeof db.appState === 'object') {
    const existingSettings =
      db.appState.settings && typeof db.appState.settings === 'object'
        ? (db.appState.settings as Record<string, unknown>)
        : {};
    db.appState = {
      ...db.appState,
      settings: {
        ...existingSettings,
        namaKios: rawNamaKios.slice(0, 100),
      },
    };
  }
  writeDb(db);

  const token = signSessionToken(newUser);
  res.status(201).json({
    token,
    user: toPublicUser(newUser),
    hasSavedData: db.appState !== null,
    initialNamaKios: rawNamaKios ? rawNamaKios.slice(0, 100) : null,
  });
});

app.post('/api/auth/login', (req, res) => {
  const ip = req.ip || req.socket.remoteAddress || 'unknown';
  if (!checkAuthRateLimit(ip)) {
    res.status(429).json({ error: 'Terlalu banyak percobaan login. Tunggu 1 menit lalu coba lagi.' });
    return;
  }

  const rawEmail = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  const rawPassword = typeof req.body?.password === 'string' ? req.body.password : '';

  if (!isValidEmail(rawEmail) || !rawPassword) {
    res.status(400).json({ error: 'Masukkan email dan kata sandi dengan benar.' });
    return;
  }

  const db = readDb();
  const user = db.users.find((u) => u.email.toLowerCase() === rawEmail);
  if (!user || !verifyPassword(rawPassword, user.salt, user.passwordHash)) {
    res.status(401).json({ error: 'Email atau kata sandi tidak cocok.' });
    return;
  }

  const token = signSessionToken(user);
  res.json({
    token,
    user: toPublicUser(user),
    hasSavedData: db.appState !== null,
  });
});

app.post('/api/auth/logout', (req, res) => {
  const token = extractBearerToken(req);
  if (token) {
    const session = verifySessionToken(token);
    if (session) {
      revokedTokenJtis.add(session.jti);
    }
  }
  res.json({ ok: true });
});

app.get('/api/auth/me', requireLocalAuth, (req, res) => {
  const authReq = req as express.Request & { authUser?: PublicUser };
  res.json({ user: authReq.authUser });
});

app.get('/api/db/state', requireLocalAuth, (_req, res) => {
  const db = readDb();
  res.json({
    appState: db.appState,
    updatedAt: db.stateUpdatedAt,
    updatedBy: db.stateUpdatedBy,
  });
});

app.put('/api/db/state', requireLocalAuth, (req, res) => {
  const authReq = req as express.Request & { authUser?: PublicUser };
  const incoming = req.body?.appState;
  if (!incoming || typeof incoming !== 'object' || Array.isArray(incoming)) {
    res.status(400).json({ error: 'Format data aplikasi tidak valid.' });
    return;
  }

  const serialized = JSON.stringify(incoming);
  if (serialized.length > 15_000_000) {
    res.status(413).json({ error: 'Ukuran data melebihi batas penyimpanan server.' });
    return;
  }

  const db = readDb();
  db.appState = incoming as Record<string, unknown>;
  db.stateUpdatedAt = new Date().toISOString();
  db.stateUpdatedBy = authReq.authUser?.email || 'system';
  writeDb(db);

  res.json({
    ok: true,
    updatedAt: db.stateUpdatedAt,
    updatedBy: db.stateUpdatedBy,
  });
});

const ERDKK_MODELS = ['gemini-3.5-flash-lite', 'gemini-4-hydrogen', 'gemini-helium'] as const;
const modelCooldownUntil = new Map<string, number>();

function isRateLimitError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err ?? '');
  return /\b429\b|resource_exhausted|rate limit|quota/i.test(msg);
}

function parseRetryCooldownMs(err: unknown): number {
  const msg = err instanceof Error ? err.message : String(err ?? '');
  const match = msg.match(/retry in\s+(?:(\d+)h)?(?:(\d+)m)?(?:(\d+(?:\.\d+)?)s)?/i);
  if (match && (match[1] || match[2] || match[3])) {
    const hours = Number(match[1] || 0);
    const minutes = Number(match[2] || 0);
    const seconds = Number(match[3] || 0);
    const totalMs = (hours * 3600 + minutes * 60 + seconds) * 1000;
    if (totalMs > 0) {
      return Math.min(totalMs, 24 * 3600 * 1000);
    }
  }
  return 15 * 60 * 1000; // Default 15-minute cooldown when retry hint is absent
}

function formatCooldownRemaining(ms: number): string {
  const totalSec = Math.max(1, Math.ceil(ms / 1000));
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  if (h > 0) return `${h} jam ${m} menit`;
  if (m > 0) return `${m} menit`;
  return `${totalSec} detik`;
}

interface ParsedFarmerServer {
  nik: string;
  nama: string;
  poktan: string;
  gapoktan: string;
  wilayah: string;
  komoditas: string;
  luasHa: number;
  kuotaUreaKg: number;
  kuotaNpkKg: number;
  kuotaNpkFormulaKg: number;
  kuotaOrganikKg: number;
  periodeTanam: string;
  sourceFile: string;
}

async function runErdkkExtraction(
  files: Array<{ cleanBase64: string; fileName: string }>
): Promise<{
  metadata: {
    desa: string;
    kecamatan: string;
    kabupaten: string;
    tahun: number;
    sumberDokumen: string;
  };
  farmers: ParsedFarmerServer[];
  warnings: string[];
  modelUsed: string;
}> {
  const isBatch = files.length > 1;
  const schema = {
    type: 'object',
    properties: {
      metadata: {
        type: 'object',
        properties: {
          desa: { type: 'string', description: 'Nama desa / kelurahan pada dokumen e-RDKK' },
          kecamatan: { type: 'string', description: 'Nama kecamatan pada dokumen' },
          kabupaten: { type: 'string', description: 'Nama kabupaten/kota pada dokumen' },
          tahun: { type: 'integer', description: 'Tahun alokasi e-RDKK, misalnya 2026' },
          sumberDokumen: { type: 'string', description: 'Judul atau nama file dokumen' },
        },
        required: ['desa', 'kecamatan', 'kabupaten', 'tahun', 'sumberDokumen'],
      },
      farmers: {
        type: 'array',
        description: 'Daftar seluruh petani dan alokasi kuota pupuk subsidi dari tabel e-RDKK',
        items: {
          type: 'object',
          properties: {
            sourceFile: { type: 'string', description: 'Nama file PDF asal baris data petani ini' },
            nik: { type: 'string', description: 'NIK petani (16 digit atau string jika tidak terbaca lengkap)' },
            nama: { type: 'string', description: 'Nama lengkap petani sesuai dokumen' },
            poktan: { type: 'string', description: 'Nama Kelompok Tani (Poktan)' },
            gapoktan: { type: 'string', description: 'Nama Gapoktan jika tertera, kosongkan jika tidak ada' },
            wilayah: { type: 'string', description: 'Dusun / Blok / RT-RW / Desa wilayah petani' },
            komoditas: { type: 'string', description: 'Komoditas utama (mis. Padi, Jagung, Kedelai, Cabai, Bawang Merah)' },
            luasHa: { type: 'number', description: 'Luas lahan garapan dalam Hektar (Ha)' },
            kuotaUreaKg: { type: 'number', description: 'Total alokasi kuota Urea dalam kg (jumlah MT1+MT2+MT3 jika terpisah)' },
            kuotaNpkKg: { type: 'number', description: 'Total alokasi kuota NPK / Phonska dalam kg' },
            kuotaNpkFormulaKg: { type: 'number', description: 'Total alokasi kuota NPK Formula Khusus (Kakao/dll) dalam kg, 0 jika tidak ada' },
            kuotaOrganikKg: { type: 'number', description: 'Total alokasi kuota Pupuk Organik dalam kg, 0 jika tidak ada' },
            periodeTanam: { type: 'string', description: 'Musim tanam yang tercantum (mis. MT1-MT3 atau Tahunan)' },
          },
          required: [
            'sourceFile',
            'nik',
            'nama',
            'poktan',
            'wilayah',
            'komoditas',
            'luasHa',
            'kuotaUreaKg',
            'kuotaNpkKg',
            'kuotaNpkFormulaKg',
            'kuotaOrganikKg',
          ],
        },
      },
      warnings: {
        type: 'array',
        items: { type: 'string' },
        description: 'Catatan jika ada kolom kurang jelas, halaman terpotong, atau angka yang perlu diverifikasi manual',
      },
    },
    required: ['metadata', 'farmers', 'warnings'],
  };

  const inputBlocks: Array<
    | { type: 'document'; mime_type: 'application/pdf'; data: string }
    | { type: 'text'; text: string }
  > = [];

  for (const f of files) {
    inputBlocks.push({ type: 'text', text: `DOKUMEN PDF: "${f.fileName}"` });
    inputBlocks.push({
      type: 'document',
      mime_type: 'application/pdf',
      data: f.cleanBase64,
    });
  }

  inputBlocks.push({
    type: 'text',
    text: isBatch
      ? `Ekstrak SELURUH baris data master petani dan kuota pupuk subsidi dari ${files.length} dokumen PDF e-RDKK di atas (${files.map((f) => f.fileName).join(', ')}). Pastikan setiap baris mengisi field sourceFile persis sesuai nama file PDF asalnya.`
      : `Ekstrak seluruh data master petani dan kuota pupuk subsidi dari dokumen PDF e-RDKK bernama "${files[0].fileName}" ini ke dalam format JSON sesuai skema yang ditentukan. Isi sourceFile dengan "${files[0].fileName}".`,
  });

  const systemInstruction =
    'Anda adalah asisten ekstraksi data e-RDKK pupuk bersubsidi Kementerian Pertanian Indonesia yang sangat teliti. Ekstrak seluruh baris data petani, kelompok tani, wilayah/dusun, luas lahan (Ha), komoditas, serta kuota alokasi pupuk (Urea, NPK/Phonska, NPK Formula Khusus, Organik) dalam satuan kilogram (kg). Jika kuota tertulis per musim tanam (MT1, MT2, MT3), jumlahkan menjadi total tahunan. Jika tertulis dalam ton, konversikan ke kg (1 ton = 1000 kg). Jangan mengarang data fiktif; jika ada baris buram atau kolom tidak tercantum, beri nilai 0 untuk angka yang kosong dan tuliskan catatan pada array warnings. Selalu cantumkan sourceFile sesuai nama file PDF asal baris tersebut.';

  const now = Date.now();
  const availableModels = ERDKK_MODELS.filter((m) => (modelCooldownUntil.get(m) || 0) <= now);
  if (availableModels.length === 0) {
    const soonest = Math.min(...ERDKK_MODELS.map((m) => modelCooldownUntil.get(m) || 0));
    const waitText = formatCooldownRemaining(soonest - now);
    throw new Error(
      `429 Kuota harian gratis semua model Gemini sedang penuh. Coba lagi sekitar ${waitText} atau pilih API key berbayar di panel Settings > Secrets.`
    );
  }

  let lastErr: unknown = null;
  let interaction: Awaited<ReturnType<typeof ai.interactions.create>> | null = null;
  let modelUsed: string = availableModels[0];

  for (const model of availableModels) {
    try {
      interaction = await ai.interactions.create({
        model,
        store: false,
        system_instruction: systemInstruction,
        input: inputBlocks,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema,
        },
      });
      modelUsed = model;
      modelCooldownUntil.delete(model);
      break;
    } catch (err) {
      lastErr = err;
      if (isRateLimitError(err)) {
        const cooldownMs = parseRetryCooldownMs(err);
        modelCooldownUntil.set(model, Date.now() + cooldownMs);
        console.info(
          `Model ${model} mencapai batas kuota gratis, dialihkan ke model berikutnya (jeda ${formatCooldownRemaining(cooldownMs)}).`
        );
        continue;
      }
      console.info(
        `Model ${model} gagal memproses dokumen (${err instanceof Error ? err.message : err}), mencoba alternatif berikutnya.`
      );
    }
  }

  if (!interaction) {
    throw lastErr || new Error('Gagal memproses dokumen PDF.');
  }

  const rawText = interaction.output_text?.trim();
  if (!rawText) {
    throw new Error(
      'Tidak ada data yang dapat diekstrak dari file PDF ini. Pastikan PDF berisi tabel teks atau pindaian yang terbaca jelas.'
    );
  }

  let parsed: {
    metadata?: Record<string, unknown>;
    farmers?: Array<Record<string, unknown>>;
    warnings?: string[];
  };
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new Error(
      'Format hasil pembacaan dokumen tidak valid. Coba unggah ulang file PDF yang lebih jelas.'
    );
  }

  const fallbackFile = files[0]?.fileName || 'e-rdkk.pdf';
  const farmersRaw = Array.isArray(parsed.farmers) ? parsed.farmers : [];
  const farmers: ParsedFarmerServer[] = farmersRaw
    .map((f) => ({
      sourceFile: String(f.sourceFile || fallbackFile).trim(),
      nik: String(f.nik || '').trim(),
      nama: String(f.nama || '').trim(),
      poktan: String(f.poktan || '').trim(),
      gapoktan: String(f.gapoktan || '').trim(),
      wilayah: String(f.wilayah || parsed.metadata?.desa || 'Wilayah Umum').trim(),
      komoditas: String(f.komoditas || 'Padi').trim(),
      luasHa: Math.max(0, Number(f.luasHa) || 0),
      kuotaUreaKg: Math.max(0, Math.round(Number(f.kuotaUreaKg) || 0)),
      kuotaNpkKg: Math.max(0, Math.round(Number(f.kuotaNpkKg) || 0)),
      kuotaNpkFormulaKg: Math.max(0, Math.round(Number(f.kuotaNpkFormulaKg) || 0)),
      kuotaOrganikKg: Math.max(0, Math.round(Number(f.kuotaOrganikKg) || 0)),
      periodeTanam: String(f.periodeTanam || 'Tahunan').trim(),
    }))
    .filter((f) => f.nama.length > 0);

  return {
    metadata: {
      desa: String(parsed.metadata?.desa || ''),
      kecamatan: String(parsed.metadata?.kecamatan || ''),
      kabupaten: String(parsed.metadata?.kabupaten || ''),
      tahun: Number(parsed.metadata?.tahun) || new Date().getFullYear(),
      sumberDokumen: isBatch
        ? files.map((f) => f.fileName).join(', ')
        : String(parsed.metadata?.sumberDokumen || fallbackFile),
    },
    farmers,
    warnings: Array.isArray(parsed.warnings) ? parsed.warnings.map(String) : [],
    modelUsed,
  };
}

app.post('/api/erdkk/parse-batch', async (req, res) => {
  try {
    if (!process.env.GEMINI_API_KEY) {
      res.status(500).json({ error: 'Kunci API Gemini belum dikonfigurasi pada server.' });
      return;
    }

    const rawFiles = Array.isArray(req.body?.files) ? req.body.files : [];
    if (rawFiles.length === 0) {
      res.status(400).json({ error: 'Tidak ada file PDF yang dikirim.' });
      return;
    }

    const cleaned: Array<{ cleanBase64: string; fileName: string }> = [];
    for (const item of rawFiles.slice(0, 6)) {
      const b64 =
        typeof item?.pdfBase64 === 'string'
          ? item.pdfBase64.replace(/^data:application\/pdf;base64,/i, '').trim()
          : '';
      const name =
        typeof item?.fileName === 'string' && item.fileName.trim()
          ? item.fileName.trim().slice(0, 120)
          : 'e-rdkk.pdf';
      if (b64.length >= 20) {
        cleaned.push({ cleanBase64: b64, fileName: name });
      }
    }

    if (cleaned.length === 0) {
      res.status(400).json({ error: 'File PDF tidak valid atau kosong.' });
      return;
    }

    const totalLen = cleaned.reduce((sum, f) => sum + f.cleanBase64.length, 0);
    if (totalLen > 23_000_000) {
      res.status(413).json({
        error: 'Total ukuran file PDF dalam satu batch terlalu besar. Kurangi jumlah file per batch.',
      });
      return;
    }

    const result = await runErdkkExtraction(cleaned);
    res.json(result);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Terjadi kesalahan saat memproses file PDF.';
    console.error('e-RDKK batch parse error:', message);
    if (isRateLimitError(err)) {
      res.status(429).json({
        code: 'RATE_LIMIT',
        error:
          'Kuota harian gratis API Gemini sedang penuh (429). Tunggu beberapa saat/besok atau pilih API key berbayar di panel Settings > Secrets untuk melanjutkan ekstraksi PDF sisanya.',
      });
      return;
    }
    res.status(500).json({ error: `Gagal memproses PDF e-RDKK: ${message}` });
  }
});

app.post('/api/erdkk/parse', async (req, res) => {
  try {
    if (!process.env.GEMINI_API_KEY) {
      res.status(500).json({ error: 'Kunci API Gemini belum dikonfigurasi pada server.' });
      return;
    }

    const { pdfBase64, fileName } = req.body ?? {};
    if (typeof pdfBase64 !== 'string' || pdfBase64.trim().length < 20) {
      res.status(400).json({
        error: 'File PDF tidak valid atau kosong. Silakan unggah dokumen e-RDKK PDF yang sesuai.',
      });
      return;
    }

    const cleanBase64 = pdfBase64.replace(/^data:application\/pdf;base64,/i, '').trim();
    if (cleanBase64.length > 22_000_000) {
      res.status(413).json({
        error: 'Ukuran file PDF terlalu besar (maksimal sekitar 15 MB).',
      });
      return;
    }

    const safeName = typeof fileName === 'string' ? fileName.slice(0, 120) : 'e-rdkk.pdf';
    const result = await runErdkkExtraction([{ cleanBase64, fileName: safeName }]);
    res.json(result);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Terjadi kesalahan saat memproses file PDF.';
    console.error('e-RDKK PDF parse error:', message);
    if (isRateLimitError(err)) {
      res.status(429).json({
        code: 'RATE_LIMIT',
        error:
          'Kuota harian gratis API Gemini sedang penuh (429). Tunggu beberapa saat/besok atau pilih API key berbayar di panel Settings > Secrets.',
      });
      return;
    }
    res.status(500).json({ error: `Gagal memproses PDF e-RDKK: ${message}` });
  }
});

async function startServer() {
  if (!IS_PROD) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distPath, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`KDMP Kios Pupuk server listening on http://localhost:${PORT}`);
  });
}

startServer();
