import type { CatalogItem, CompanySettings, Quote } from '../types';
import { DEFAULT_CATALOG, DEFAULT_SETTINGS } from '../data/catalog';

const KEYS = {
  quotes: 'eletroorca_quotes_v1',
  catalog: 'eletroorca_catalog_v1',
  settings: 'eletroorca_settings_v1',
};

export function loadQuotes(): Quote[] {
  try {
    const raw = localStorage.getItem(KEYS.quotes);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

export function saveQuotes(quotes: Quote[]): void {
  localStorage.setItem(KEYS.quotes, JSON.stringify(quotes));
}

export function loadCatalog(): CatalogItem[] {
  try {
    const raw = localStorage.getItem(KEYS.catalog);
    return raw ? JSON.parse(raw) : DEFAULT_CATALOG;
  } catch {
    return DEFAULT_CATALOG;
  }
}

export function saveCatalog(catalog: CatalogItem[]): void {
  localStorage.setItem(KEYS.catalog, JSON.stringify(catalog));
}

export function loadSettings(): CompanySettings {
  try {
    const raw = localStorage.getItem(KEYS.settings);
    return raw ? { ...DEFAULT_SETTINGS, ...JSON.parse(raw) } : DEFAULT_SETTINGS;
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function saveSettings(settings: CompanySettings): void {
  localStorage.setItem(KEYS.settings, JSON.stringify(settings));
}

export function nextQuoteNumber(quotes: Quote[]): string {
  const year = new Date().getFullYear();
  const prefix = `ORC-${year}-`;
  const seq = quotes
    .filter((q) => q.number.startsWith(prefix))
    .map((q) => parseInt(q.number.replace(prefix, ''), 10))
    .filter((n) => !Number.isNaN(n));
  const next = seq.length ? Math.max(...seq) + 1 : 1;
  return `${prefix}${String(next).padStart(4, '0')}`;
}
