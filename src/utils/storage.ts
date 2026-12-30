import { AppDataState } from '../types/fertilizer';
import { DEFAULT_APP_STATE, DEFAULT_DOSAGE_NORMS, DEFAULT_OPERATIONAL_COSTS, DEFAULT_PRICES } from '../data/defaults';

const STORAGE_KEY = 'kdmp_kios_pupuk_state_v1';

export function normalizeAppState(parsed?: Partial<AppDataState> | null): AppDataState {
  if (!parsed || typeof parsed !== 'object') return DEFAULT_APP_STATE;
  return {
    settings: { ...DEFAULT_APP_STATE.settings, ...(parsed.settings || {}) },
    farmers: Array.isArray(parsed.farmers) ? parsed.farmers : [],
    distributions: Array.isArray(parsed.distributions) ? parsed.distributions : [],
    stockIns: Array.isArray(parsed.stockIns) ? parsed.stockIns : [],
    processedErdkkFiles: Array.isArray(parsed.processedErdkkFiles)
      ? parsed.processedErdkkFiles
      : [],
    prices: {
      urea: { ...DEFAULT_PRICES.urea, ...(parsed.prices?.urea || {}) },
      npk: { ...DEFAULT_PRICES.npk, ...(parsed.prices?.npk || {}) },
      npk_formula: { ...DEFAULT_PRICES.npk_formula, ...(parsed.prices?.npk_formula || {}) },
      organik: { ...DEFAULT_PRICES.organik, ...(parsed.prices?.organik || {}) },
    },
    operationalCosts: Array.isArray(parsed.operationalCosts)
      ? parsed.operationalCosts
      : DEFAULT_OPERATIONAL_COSTS,
    dosageNorms: Array.isArray(parsed.dosageNorms)
      ? parsed.dosageNorms
      : DEFAULT_DOSAGE_NORMS,
    spreadsheetLink: parsed.spreadsheetLink || null,
  };
}

export function loadAppState(): AppDataState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_APP_STATE;
    const parsed = JSON.parse(raw) as Partial<AppDataState>;
    return normalizeAppState(parsed);
  } catch {
    return DEFAULT_APP_STATE;
  }
}

export function saveAppState(state: AppDataState): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch (err) {
    console.warn('Gagal menyimpan data lokal:', err);
  }
}
