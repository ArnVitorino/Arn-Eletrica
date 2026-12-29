import { createClient } from '@supabase/supabase-js';
import type { CatalogItem, CompanySettings, Quote } from '../types';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const supabaseKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

export const isSupabaseEnabled = Boolean(supabaseUrl && supabaseKey);

export const supabase = isSupabaseEnabled
  ? createClient(supabaseUrl!, supabaseKey!)
  : null;

export async function fetchQuotesFromCloud(): Promise<Quote[] | null> {
  if (!supabase) return null;
  const { data, error } = await supabase
    .from('quotes')
    .select('data')
    .order('created_at', { ascending: false });
  if (error || !data) return null;
  return data.map((row) => row.data as Quote);
}

export async function upsertQuoteToCloud(quote: Quote): Promise<void> {
  if (!supabase) return;
  await supabase.from('quotes').upsert({
    id: quote.id,
    number: quote.number,
    status: quote.status,
    scheduled_date: quote.scheduledDate || null,
    created_at: quote.createdAt,
    updated_at: quote.updatedAt,
    data: quote,
  });
}

export async function deleteQuoteFromCloud(id: string): Promise<void> {
  if (!supabase) return;
  await supabase.from('quotes').delete().eq('id', id);
}

export async function fetchSettingsFromCloud(): Promise<CompanySettings | null> {
  if (!supabase) return null;
  const { data, error } = await supabase
    .from('app_settings')
    .select('data')
    .eq('id', 'default')
    .maybeSingle();
  if (error || !data) return null;
  return data.data as CompanySettings;
}

export async function saveSettingsToCloud(settings: CompanySettings): Promise<void> {
  if (!supabase) return;
  await supabase.from('app_settings').upsert({
    id: 'default',
    data: settings,
    updated_at: new Date().toISOString(),
  });
}

export async function fetchCatalogFromCloud(): Promise<CatalogItem[] | null> {
  if (!supabase) return null;
  const { data, error } = await supabase.from('catalog_items').select('data');
  if (error || !data || data.length === 0) return null;
  return data.map((row) => row.data as CatalogItem);
}

export async function upsertCatalogItemToCloud(item: CatalogItem): Promise<void> {
  if (!supabase) return;
  await supabase.from('catalog_items').upsert({
    id: item.id,
    data: item,
    updated_at: new Date().toISOString(),
  });
}
