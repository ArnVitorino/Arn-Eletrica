export type ItemKind = 'labor' | 'material';
export type PriceTier = 'min' | 'avg' | 'max';
export type QuoteMode = 'labor_only' | 'both';
export type QuoteStatus = 'draft' | 'sent' | 'approved' | 'rejected';

export interface CatalogItem {
  id: string;
  category: string;
  name: string;
  unit: string;
  kind: ItemKind;
  minPrice: number;
  avgPrice: number;
  maxPrice: number;
  custom?: boolean;
}

export interface QuoteItem {
  id: string;
  catalogId?: string;
  kind: ItemKind;
  category: string;
  name: string;
  unit: string;
  quantity: number;
  unitPrice: number;
  wastePercent?: number; // only relevant for materials
}

export interface ClientInfo {
  name: string;
  phone: string;
  document: string;
  address: string;
}

export interface Quote {
  id: string;
  number: string; // ORC-2026-0001
  version: number;
  createdAt: string;
  updatedAt: string;
  validDays: number;
  status: QuoteStatus;
  mode: QuoteMode;
  priceTier: PriceTier;
  client: ClientInfo;
  items: QuoteItem[];
  discountPercent: number;
  notes: string;
  paymentTerms: string;
  executionDays: string;
  warranty: string;
  scheduledDate?: string; // YYYY-MM-DD
  scheduledTime?: string; // HH:MM
  materialCost?: number; // custo real de material/despesa para cálculo de lucro
}

export interface CompanySettings {
  name: string;
  professionalName: string;
  phone: string;
  email: string;
  document: string;
  city: string;
  registration: string; // CREA / CFT / MEI
  defaultValidDays: number;
  defaultPaymentTerms: string;
  defaultWarranty: string;
  defaultNotes: string;
}
