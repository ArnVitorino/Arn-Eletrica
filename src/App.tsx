import { useEffect, useMemo, useState } from 'react';
import {
  FileText, Plus, BookOpen, Settings, Trash2, Copy,
  Download, MessageCircle, Search, CheckCircle2, RotateCcw,
  Calendar, Users, ChevronLeft, ChevronRight
} from 'lucide-react';
import type {
  CatalogItem, ClientInfo, CompanySettings, ItemKind, PriceTier, Quote, QuoteItem, QuoteMode, QuoteStatus
} from './types';
import { DEFAULT_CATALOG } from './data/catalog';
import {
  loadCatalog, loadQuotes, loadSettings, nextQuoteNumber,
  saveCatalog, saveQuotes, saveSettings
} from './utils/storage';
import { calcItemTotal, formatCurrency, formatDate, uid } from './utils/format';
import { buildWhatsAppLink, calculateQuoteTotals, generateQuotePDF } from './utils/pdf';
import {
  deleteQuoteFromCloud,
  fetchQuotesFromCloud,
  fetchSettingsFromCloud,
  isSupabaseEnabled,
  saveSettingsToCloud,
  upsertCatalogItemToCloud,
  upsertQuoteToCloud,
} from './utils/supabase';

type Tab = 'list' | 'editor' | 'calendar' | 'clients' | 'catalog' | 'settings';

const STATUS_LABEL: Record<QuoteStatus, string> = {
  draft: 'Rascunho',
  sent: 'Enviado',
  approved: 'Aprovado',
  rejected: 'Recusado',
};

const WEEKDAYS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
const MONTH_NAMES = [
  'Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
  'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro',
];

function currentMonthKey() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function todayKey() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function createEmptyQuote(quotes: Quote[], settings: CompanySettings, presetClient?: ClientInfo): Quote {
  const now = new Date().toISOString();
  return {
    id: uid('orc'),
    number: nextQuoteNumber(quotes),
    version: 1,
    createdAt: now,
    updatedAt: now,
    validDays: settings.defaultValidDays,
    status: 'draft',
    mode: 'both',
    priceTier: 'avg',
    client: presetClient ? { ...presetClient } : { name: '', phone: '', document: '', address: '' },
    items: [],
    discountPercent: 0,
    notes: settings.defaultNotes,
    paymentTerms: settings.defaultPaymentTerms,
    executionDays: '2 a 3 dias úteis',
    warranty: settings.defaultWarranty,
    scheduledDate: '',
    scheduledTime: '',
    materialCost: 0,
  };
}

function tierPrice(item: CatalogItem, tier: PriceTier): number {
  if (tier === 'min') return item.minPrice;
  if (tier === 'max') return item.maxPrice;
  return item.avgPrice;
}

const APP_PASSWORD = 'Jebiel';
const UNLOCK_KEY = 'arn_eletrica_unlocked';

export default function App() {
  const [unlocked, setUnlocked] = useState<boolean>(() => {
    try {
      return sessionStorage.getItem(UNLOCK_KEY) === 'true';
    } catch {
      return false;
    }
  });
  const [passwordInput, setPasswordInput] = useState('');
  const [passwordError, setPasswordError] = useState('');

  const [tab, setTab] = useState<Tab>('list');
  const [quotes, setQuotes] = useState<Quote[]>(() => loadQuotes());
  const [catalog, setCatalog] = useState<CatalogItem[]>(() => loadCatalog());
  const [settings, setSettings] = useState<CompanySettings>(() => loadSettings());
  const [draft, setDraft] = useState<Quote | null>(null);

  // Month filter for financial dashboard
  const [reportMonth, setReportMonth] = useState<string>(() => currentMonthKey());

  // Calendar state
  const [calYear, setCalYear] = useState(() => new Date().getFullYear());
  const [calMonth, setCalMonth] = useState(() => new Date().getMonth());
  const [selectedDay, setSelectedDay] = useState<string>(() => todayKey());

  // Clients filter
  const [clientSearch, setClientSearch] = useState('');

  // Picker state inside editor
  const [pickerKind, setPickerKind] = useState<ItemKind>('labor');
  const [pickerSearch, setPickerSearch] = useState('');
  const [pickerCat, setPickerCat] = useState('Todas');

  // Manual / generic item state inside editor
  const [manualItem, setManualItem] = useState({
    kind: 'labor' as ItemKind,
    name: '',
    unit: 'un',
    quantity: '1',
    unitPrice: '',
    saveToCatalog: false,
  });

  // Catalog form state
  const [catSearch, setCatSearch] = useState('');
  const [newItem, setNewItem] = useState({
    kind: 'labor' as ItemKind,
    category: 'Personalizado',
    name: '',
    unit: 'un',
    minPrice: '',
    avgPrice: '',
    maxPrice: '',
  });

  useEffect(() => saveQuotes(quotes), [quotes]);
  useEffect(() => saveCatalog(catalog), [catalog]);
  useEffect(() => {
    saveSettings(settings);
    if (!isSupabaseEnabled) return;
    const t = setTimeout(() => { void saveSettingsToCloud(settings); }, 800);
    return () => clearTimeout(t);
  }, [settings]);

  // Initial load from Supabase cloud
  useEffect(() => {
    if (!isSupabaseEnabled) return;
    void (async () => {
      const cloudQuotes = await fetchQuotesFromCloud();
      if (cloudQuotes && cloudQuotes.length > 0) setQuotes(cloudQuotes);
      const cloudSettings = await fetchSettingsFromCloud();
      if (cloudSettings) setSettings((prev) => ({ ...prev, ...cloudSettings }));
    })();
  }, []);

  const categories = useMemo(() => {
    const set = new Set(catalog.filter((c) => c.kind === pickerKind).map((c) => c.category));
    return ['Todas', ...Array.from(set)];
  }, [catalog, pickerKind]);

  const filteredPicker = useMemo(() => {
    const q = pickerSearch.trim().toLowerCase();
    return catalog.filter((c) => {
      if (c.kind !== pickerKind) return false;
      if (pickerCat !== 'Todas' && c.category !== pickerCat) return false;
      if (q && !c.name.toLowerCase().includes(q) && !c.category.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [catalog, pickerKind, pickerCat, pickerSearch]);

  // Monthly financial summary
  const monthStats = useMemo(() => {
    const inMonth = quotes.filter((q) => q.createdAt.slice(0, 7) === reportMonth);
    const madeValue = inMonth.reduce((s, q) => s + calculateQuoteTotals(q).netTotal, 0);
    const approved = inMonth.filter((q) => q.status === 'approved');
    const approvedValue = approved.reduce((s, q) => s + calculateQuoteTotals(q).netTotal, 0);
    const totalCost = approved.reduce((s, q) => {
      const explicitCost = q.materialCost ?? 0;
      if (explicitCost > 0) return s + explicitCost;
      // If user didn't fill explicit cost, use material subtotal as estimated cost
      return s + calculateQuoteTotals(q).materialSubtotal;
    }, 0);
    const monthProfit = Math.max(0, approvedValue - totalCost);
    return {
      madeCount: inMonth.length,
      madeValue,
      approvedCount: approved.length,
      approvedValue,
      totalCost,
      monthProfit,
    };
  }, [quotes, reportMonth]);

  // Calendar days array
  const calendarCells = useMemo(() => {
    const first = new Date(calYear, calMonth, 1);
    const startWeekday = first.getDay();
    const daysInMonth = new Date(calYear, calMonth + 1, 0).getDate();
    const cells: Array<{ dateKey: string | null; day: number | null }> = [];
    for (let i = 0; i < startWeekday; i++) cells.push({ dateKey: null, day: null });
    for (let d = 1; d <= daysInMonth; d++) {
      const key = `${calYear}-${String(calMonth + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      cells.push({ dateKey: key, day: d });
    }
    return cells;
  }, [calYear, calMonth]);

  const scheduledByDay = useMemo(() => {
    const map: Record<string, Quote[]> = {};
    quotes.forEach((q) => {
      if (q.scheduledDate) {
        if (!map[q.scheduledDate]) map[q.scheduledDate] = [];
        map[q.scheduledDate].push(q);
      }
    });
    return map;
  }, [quotes]);

  const approvedUnscheduled = useMemo(
    () => quotes.filter((q) => q.status === 'approved' && !q.scheduledDate),
    [quotes]
  );

  // Clients aggregation
  const clientsList = useMemo(() => {
    const map = new Map<string, {
      client: ClientInfo;
      quotes: Quote[];
      approvedTotal: number;
    }>();
    quotes.forEach((q) => {
      const key = (q.client.name || 'Sem nome').trim().toLowerCase() + '|' + (q.client.address || '').trim().toLowerCase();
      if (!map.has(key)) {
        map.set(key, { client: q.client, quotes: [], approvedTotal: 0 });
      }
      const entry = map.get(key)!;
      entry.quotes.push(q);
      if (q.status === 'approved') {
        entry.approvedTotal += calculateQuoteTotals(q).netTotal;
      }
    });
    const arr = Array.from(map.values());
    if (!clientSearch.trim()) return arr;
    const s = clientSearch.toLowerCase();
    return arr.filter((e) =>
      (e.client.name || '').toLowerCase().includes(s) ||
      (e.client.address || '').toLowerCase().includes(s) ||
      (e.client.phone || '').toLowerCase().includes(s)
    );
  }, [quotes, clientSearch]);

  function startNewQuote(presetClient?: ClientInfo) {
    setDraft(createEmptyQuote(quotes, settings, presetClient));
    setPickerKind('labor');
    setPickerCat('Todas');
    setPickerSearch('');
    setTab('editor');
  }

  function editQuote(q: Quote) {
    setDraft(JSON.parse(JSON.stringify(q)));
    setTab('editor');
  }

  function duplicateQuote(q: Quote) {
    const copy: Quote = {
      ...JSON.parse(JSON.stringify(q)),
      id: uid('orc'),
      number: nextQuoteNumber(quotes),
      version: 1,
      status: 'draft',
      scheduledDate: '',
      scheduledTime: '',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    setQuotes((prev) => [copy, ...prev]);
    void upsertQuoteToCloud(copy);
  }

  function deleteQuote(id: string) {
    if (!confirm('Deseja excluir este orçamento?')) return;
    setQuotes((prev) => prev.filter((q) => q.id !== id));
    void deleteQuoteFromCloud(id);
  }

  function scheduleQuoteOnDay(quoteId: string, dateKey: string, time = '09:00') {
    setQuotes((prev) =>
      prev.map((q) => {
        if (q.id !== quoteId) return q;
        const updated = { ...q, scheduledDate: dateKey, scheduledTime: time, updatedAt: new Date().toISOString() };
        void upsertQuoteToCloud(updated);
        return updated;
      })
    );
  }

  function saveDraft() {
    if (!draft) return;
    const now = new Date().toISOString();
    const exists = quotes.some((q) => q.id === draft.id);
    const updated: Quote = {
      ...draft,
      version: exists ? draft.version + 1 : draft.version,
      updatedAt: now,
    };
    setQuotes((prev) => (exists ? prev.map((q) => (q.id === updated.id ? updated : q)) : [updated, ...prev]));
    setDraft(updated);
    void upsertQuoteToCloud(updated);
    alert('Orçamento salvo com sucesso!');
  }

  function addCatalogItemToDraft(item: CatalogItem) {
    if (!draft) return;
    const qi: QuoteItem = {
      id: uid('qi'),
      catalogId: item.id,
      kind: item.kind,
      category: item.category,
      name: item.name,
      unit: item.unit,
      quantity: 1,
      unitPrice: tierPrice(item, draft.priceTier),
      wastePercent: item.kind === 'material' ? 10 : 0,
    };
    setDraft({ ...draft, items: [...draft.items, qi] });
  }

  function addManualItemToDraft(e: React.FormEvent) {
    e.preventDefault();
    if (!draft || !manualItem.name.trim()) return;
    const price = parseFloat(manualItem.unitPrice.replace(',', '.')) || 0;
    const qty = parseFloat(manualItem.quantity.replace(',', '.')) || 1;
    const kind: ItemKind = draft.mode === 'labor_only' ? 'labor' : manualItem.kind;
    const qi: QuoteItem = {
      id: uid('qi'),
      kind,
      category: 'Item Livre',
      name: manualItem.name.trim(),
      unit: manualItem.unit.trim() || 'un',
      quantity: qty,
      unitPrice: price,
      wastePercent: kind === 'material' ? 10 : 0,
    };
    setDraft({ ...draft, items: [...draft.items, qi] });
    if (manualItem.saveToCatalog) {
      const catItem: CatalogItem = {
        id: uid('cat'),
        kind,
        category: 'Personalizado',
        name: qi.name,
        unit: qi.unit,
        minPrice: price,
        avgPrice: price,
        maxPrice: price,
        custom: true,
      };
      setCatalog((prev) => [catItem, ...prev]);
      void upsertCatalogItemToCloud(catItem);
    }
    setManualItem({
      kind: manualItem.kind,
      name: '',
      unit: 'un',
      quantity: '1',
      unitPrice: '',
      saveToCatalog: false,
    });
  }

  function updateDraftItem(id: string, patch: Partial<QuoteItem>) {
    if (!draft) return;
    setDraft({
      ...draft,
      items: draft.items.map((i) => (i.id === id ? { ...i, ...patch } : i)),
    });
  }

  function removeDraftItem(id: string) {
    if (!draft) return;
    setDraft({ ...draft, items: draft.items.filter((i) => i.id !== id) });
  }

  function applyTierToLabor(tier: PriceTier) {
    if (!draft) return;
    setDraft({
      ...draft,
      priceTier: tier,
      items: draft.items.map((i) => {
        if (!i.catalogId) return i;
        const found = catalog.find((c) => c.id === i.catalogId);
        if (!found) return i;
        return { ...i, unitPrice: tierPrice(found, tier) };
      }),
    });
  }

  function addCustomCatalogItem(e: React.FormEvent) {
    e.preventDefault();
    if (!newItem.name.trim()) return;
    const avg = parseFloat(newItem.avgPrice.replace(',', '.')) || 0;
    const min = parseFloat(newItem.minPrice.replace(',', '.')) || avg;
    const max = parseFloat(newItem.maxPrice.replace(',', '.')) || avg;
    const created: CatalogItem = {
      id: uid('cat'),
      kind: newItem.kind,
      category: newItem.category || 'Personalizado',
      name: newItem.name.trim(),
      unit: newItem.unit || 'un',
      minPrice: min,
      avgPrice: avg,
      maxPrice: max,
      custom: true,
    };
    setCatalog((prev) => [created, ...prev]);
    void upsertCatalogItemToCloud(created);
    setNewItem({ kind: newItem.kind, category: 'Personalizado', name: '', unit: 'un', minPrice: '', avgPrice: '', maxPrice: '' });
  }

  function changeMonth(delta: number) {
    let m = calMonth + delta;
    let y = calYear;
    if (m < 0) { m = 11; y--; }
    if (m > 11) { m = 0; y++; }
    setCalMonth(m);
    setCalYear(y);
  }

  function handleUnlock(e: React.FormEvent) {
    e.preventDefault();
    if (passwordInput === APP_PASSWORD) {
      setUnlocked(true);
      setPasswordError('');
      try {
        sessionStorage.setItem(UNLOCK_KEY, 'true');
      } catch {
        // ignore storage errors
      }
    } else {
      setPasswordError('Senha incorreta. Tente novamente.');
    }
  }

  const draftTotals = draft ? calculateQuoteTotals(draft) : null;
  const today = todayKey();
  const dayQuotes = scheduledByDay[selectedDay] || [];

  if (!unlocked) {
    return (
      <div
        style={{
          minHeight: '100vh',
          display: 'grid',
          placeItems: 'center',
          background: '#0a0a0a',
          padding: 16,
        }}
      >
        <form
          onSubmit={handleUnlock}
          style={{
            width: '100%',
            maxWidth: 360,
            background: '#111827',
            border: '2px solid #f59e0b',
            borderRadius: 16,
            padding: 24,
            textAlign: 'center',
            color: '#fff',
          }}
        >
          <img
            src="/logo.jpg"
            alt="Arn Elétrica"
            style={{ width: '100%', maxWidth: 240, borderRadius: 10, marginBottom: 18 }}
          />
          <h2 style={{ margin: '0 0 6px', fontSize: '1.15rem' }}>Acesso Restrito</h2>
          <p style={{ margin: '0 0 16px', fontSize: '0.85rem', color: '#94a3b8' }}>
            Digite a senha para abrir o app
          </p>
          <input
            type="password"
            value={passwordInput}
            onChange={(e) => {
              setPasswordInput(e.target.value);
              if (passwordError) setPasswordError('');
            }}
            placeholder="Digite a senha"
            autoFocus
            style={{ marginBottom: 10, textAlign: 'center' }}
          />
          {passwordError && (
            <div style={{ color: '#f87171', fontSize: '0.82rem', marginBottom: 10 }}>
              {passwordError}
            </div>
          )}
          <button type="submit" className="btn btn-primary" style={{ width: '100%', padding: '11px' }}>
            Entrar
          </button>
        </form>
      </div>
    );
  }

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand">
          <img src="/logo.jpg" alt="Arn Elétrica" style={{ height: 38, borderRadius: 6, objectFit: 'cover' }} />
          <span>Arn Elétrica</span>
        </div>
        <nav className="nav-tabs">
          <button className={`nav-btn ${tab === 'list' ? 'active' : ''}`} onClick={() => setTab('list')}>
            <FileText size={16} /> Orçamentos
          </button>
          <button className={`nav-btn ${tab === 'editor' ? 'active' : ''}`} onClick={() => (draft ? setTab('editor') : startNewQuote())}>
            <Plus size={16} /> Novo
          </button>
          <button className={`nav-btn ${tab === 'calendar' ? 'active' : ''}`} onClick={() => setTab('calendar')}>
            <Calendar size={16} /> Agenda
          </button>
          <button className={`nav-btn ${tab === 'clients' ? 'active' : ''}`} onClick={() => setTab('clients')}>
            <Users size={16} /> Clientes
          </button>
          <button className={`nav-btn ${tab === 'catalog' ? 'active' : ''}`} onClick={() => setTab('catalog')}>
            <BookOpen size={16} /> Catálogo
          </button>
          <button className={`nav-btn ${tab === 'settings' ? 'active' : ''}`} onClick={() => setTab('settings')}>
            <Settings size={16} /> Empresa
          </button>
        </nav>
      </header>

      <main className="container">
        {tab === 'list' && (
          <>
            <div className="row between" style={{ marginBottom: 14 }}>
              <div>
                <h2 style={{ margin: 0 }}>Painel e Orçamentos</h2>
                <span className="muted">Resumo financeiro do mês e histórico de propostas</span>
              </div>
              <div className="row">
                <input
                  type="month"
                  style={{ width: 'auto' }}
                  value={reportMonth}
                  onChange={(e) => setReportMonth(e.target.value)}
                />
                <button className="btn btn-primary" onClick={() => startNewQuote()}>
                  <Plus size={16} /> Novo Orçamento
                </button>
              </div>
            </div>

            <div className="stats-grid">
              <div className="stat">
                <div className="stat-label">Orçamentos Feitos (mês)</div>
                <div className="stat-value">{monthStats.madeCount}</div>
                <div className="muted">{formatCurrency(monthStats.madeValue)}</div>
              </div>
              <div className="stat">
                <div className="stat-label">Aprovados (mês)</div>
                <div className="stat-value" style={{ color: 'var(--success)' }}>{monthStats.approvedCount}</div>
                <div className="muted">{formatCurrency(monthStats.approvedValue)}</div>
              </div>
              <div className="stat">
                <div className="stat-label">Custos / Materiais</div>
                <div className="stat-value" style={{ color: 'var(--muted)' }}>{formatCurrency(monthStats.totalCost)}</div>
                <div className="muted">Nos aprovados do mês</div>
              </div>
              <div className="stat" style={{ borderColor: 'var(--amber)' }}>
                <div className="stat-label">Lucro do Mês</div>
                <div className="stat-value" style={{ color: 'var(--amber-dark)' }}>{formatCurrency(monthStats.monthProfit)}</div>
                <div className="muted">Aprovados − custos</div>
              </div>
            </div>

            <div className="card">
              <h3 className="card-title">Todos os Orçamentos ({quotes.length})</h3>
              {quotes.length === 0 ? (
                <div style={{ textAlign: 'center', padding: '32px 16px' }}>
                  <p className="muted" style={{ marginBottom: 12 }}>Nenhum orçamento criado ainda.</p>
                  <button className="btn btn-primary" onClick={() => startNewQuote()}>
                    <Plus size={16} /> Criar primeiro orçamento
                  </button>
                </div>
              ) : (
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Número</th>
                        <th>Cliente / Endereço</th>
                        <th>Agenda</th>
                        <th>Status</th>
                        <th className="text-right">Total</th>
                        <th className="text-right">Ações</th>
                      </tr>
                    </thead>
                    <tbody>
                      {quotes.map((q) => {
                        const t = calculateQuoteTotals(q);
                        return (
                          <tr key={q.id}>
                            <td>
                              <strong>{q.number}</strong>
                              <div className="muted">V{q.version} • {formatDate(q.createdAt)}</div>
                            </td>
                            <td>
                              <strong>{q.client.name || 'Sem nome'}</strong>
                              <div className="muted">{q.client.address || q.client.phone}</div>
                            </td>
                            <td>
                              {q.scheduledDate ? (
                                <span className="badge badge-sent">{q.scheduledDate.split('-').reverse().join('/')} {q.scheduledTime || ''}</span>
                              ) : (
                                <span className="muted">—</span>
                              )}
                            </td>
                            <td>
                              <span className={`badge badge-${q.status}`}>{STATUS_LABEL[q.status]}</span>
                            </td>
                            <td className="text-right"><strong>{formatCurrency(t.netTotal)}</strong></td>
                            <td className="text-right">
                              <div className="row" style={{ justifyContent: 'flex-end' }}>
                                <button className="btn btn-outline btn-sm" onClick={() => editQuote(q)}>Editar</button>
                                <button className="btn btn-dark btn-sm" title="Gerar PDF" onClick={() => generateQuotePDF(q, settings)}>
                                  <Download size={14} />
                                </button>
                                <a className="btn btn-success btn-sm" title="WhatsApp" href={buildWhatsAppLink(q, settings)} target="_blank" rel="noreferrer">
                                  <MessageCircle size={14} />
                                </a>
                                <button className="btn btn-outline btn-sm" title="Duplicar" onClick={() => duplicateQuote(q)}>
                                  <Copy size={14} />
                                </button>
                                <button className="btn btn-danger btn-sm" title="Excluir" onClick={() => deleteQuote(q.id)}>
                                  <Trash2 size={14} />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </>
        )}

        {tab === 'calendar' && (
          <>
            <div className="row between" style={{ marginBottom: 14 }}>
              <div>
                <h2 style={{ margin: 0 }}>Agenda de Serviços</h2>
                <span className="muted">Agende seus orçamentos aprovados e acompanhe o mês</span>
              </div>
            </div>

            <div className="card">
              <div className="calendar-header">
                <button className="btn btn-outline btn-sm" onClick={() => changeMonth(-1)}><ChevronLeft size={16} /></button>
                <h3 style={{ margin: 0 }}>{MONTH_NAMES[calMonth]} {calYear}</h3>
                <button className="btn btn-outline btn-sm" onClick={() => changeMonth(1)}><ChevronRight size={16} /></button>
              </div>
              <div className="calendar-grid">
                {WEEKDAYS.map((w) => (
                  <div key={w} className="calendar-weekday">{w}</div>
                ))}
                {calendarCells.map((cell, idx) => {
                  if (!cell.dateKey) return <div key={`e-${idx}`} className="calendar-day empty" />;
                  const items = scheduledByDay[cell.dateKey] || [];
                  const cls = [
                    'calendar-day',
                    cell.dateKey === today ? 'today' : '',
                    cell.dateKey === selectedDay ? 'selected' : '',
                  ].filter(Boolean).join(' ');
                  return (
                    <div key={cell.dateKey} className={cls} onClick={() => setSelectedDay(cell.dateKey!)}>
                      <span className="calendar-day-num">{cell.day}</span>
                      {items.slice(0, 2).map((q) => (
                        <span key={q.id} className={`calendar-pill ${q.status === 'approved' ? 'approved' : ''}`}>
                          {q.scheduledTime ? `${q.scheduledTime} ` : ''}{q.client.name || q.number}
                        </span>
                      ))}
                      {items.length > 2 && <span className="muted">+{items.length - 2}</span>}
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="form-grid" style={{ alignItems: 'start' }}>
              <div className="card">
                <h3 className="card-title">Serviços em {selectedDay.split('-').reverse().join('/')}</h3>
                {dayQuotes.length === 0 ? (
                  <p className="muted">Nenhum serviço agendado neste dia.</p>
                ) : (
                  dayQuotes.map((q) => (
                    <div key={q.id} className="picker-item" style={{ paddingLeft: 0, paddingRight: 0 }}>
                      <div>
                        <strong>{q.scheduledTime || '--:--'} • {q.client.name || q.number}</strong>
                        <div className="muted">{q.client.address || 'Sem endereço'} • {formatCurrency(calculateQuoteTotals(q).netTotal)}</div>
                      </div>
                      <button className="btn btn-outline btn-sm" onClick={() => editQuote(q)}>Abrir</button>
                    </div>
                  ))
                )}
              </div>

              <div className="card">
                <h3 className="card-title">Aprovados sem agendamento ({approvedUnscheduled.length})</h3>
                {approvedUnscheduled.length === 0 ? (
                  <p className="muted">Todos os orçamentos aprovados já estão agendados (ou nenhum aprovado ainda).</p>
                ) : (
                  approvedUnscheduled.map((q) => (
                    <div key={q.id} className="picker-item" style={{ paddingLeft: 0, paddingRight: 0 }}>
                      <div>
                        <strong>{q.number} • {q.client.name || 'Sem nome'}</strong>
                        <div className="muted">{formatCurrency(calculateQuoteTotals(q).netTotal)}</div>
                      </div>
                      <button className="btn btn-primary btn-sm" onClick={() => scheduleQuoteOnDay(q.id, selectedDay, '09:00')}>
                        Agendar dia {selectedDay.slice(8)}
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>
          </>
        )}

        {tab === 'clients' && (
          <>
            <div className="row between" style={{ marginBottom: 14 }}>
              <div>
                <h2 style={{ margin: 0 }}>Clientes e Endereços</h2>
                <span className="muted">Histórico agrupado automaticamente a partir dos orçamentos</span>
              </div>
              <button className="btn btn-primary" onClick={() => startNewQuote()}>
                <Plus size={16} /> Novo Orçamento
              </button>
            </div>

            <div className="card">
              <div className="row between" style={{ marginBottom: 12 }}>
                <input
                  style={{ maxWidth: 340 }}
                  value={clientSearch}
                  onChange={(e) => setClientSearch(e.target.value)}
                  placeholder="Buscar por nome, endereço ou telefone..."
                />
                <span className="muted">{clientsList.length} clientes</span>
              </div>
              {clientsList.length === 0 ? (
                <p className="muted">Nenhum cliente cadastrado ainda. Crie um orçamento para aparecer aqui.</p>
              ) : (
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Cliente</th>
                        <th>Endereço</th>
                        <th>Telefone</th>
                        <th>Orçamentos</th>
                        <th className="text-right">Total Aprovado</th>
                        <th className="text-right">Ações</th>
                      </tr>
                    </thead>
                    <tbody>
                      {clientsList.map((entry, idx) => (
                        <tr key={idx}>
                          <td><strong>{entry.client.name || 'Sem nome'}</strong></td>
                          <td>{entry.client.address || <span className="muted">Não informado</span>}</td>
                          <td>{entry.client.phone || <span className="muted">—</span>}</td>
                          <td>{entry.quotes.length}</td>
                          <td className="text-right"><strong>{formatCurrency(entry.approvedTotal)}</strong></td>
                          <td className="text-right">
                            <button className="btn btn-primary btn-sm" onClick={() => startNewQuote(entry.client)}>
                              <Plus size={14} /> Orçar
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </>
        )}

        {tab === 'editor' && draft && draftTotals && (
          <>
            <div className="row between" style={{ marginBottom: 14 }}>
              <div>
                <h2 style={{ margin: 0 }}>{draft.number} <span className="muted">V{draft.version}</span></h2>
                <span className="muted">Edite os dados e gere o PDF pronto para envio</span>
              </div>
              <div className="row">
                <button className="btn btn-primary" onClick={saveDraft}>
                  <CheckCircle2 size={16} /> Salvar
                </button>
                <button className="btn btn-dark" onClick={() => generateQuotePDF(draft, settings)}>
                  <Download size={16} /> PDF
                </button>
                <a className="btn btn-success" href={buildWhatsAppLink(draft, settings)} target="_blank" rel="noreferrer">
                  <MessageCircle size={16} /> WhatsApp
                </a>
              </div>
            </div>

            <div className="card">
              <div className="card-title">
                <span>Modo e Referência de Preço</span>
                <select
                  style={{ width: 'auto' }}
                  value={draft.status}
                  onChange={(e) => setDraft({ ...draft, status: e.target.value as QuoteStatus })}
                >
                  <option value="draft">Rascunho</option>
                  <option value="sent">Enviado</option>
                  <option value="approved">Aprovado</option>
                  <option value="rejected">Recusado</option>
                </select>
              </div>
              <div className="row between">
                <div className="segmented">
                  <button className={draft.mode === 'labor_only' ? 'active' : ''} onClick={() => setDraft({ ...draft, mode: 'labor_only' as QuoteMode })}>
                    Só Mão de Obra
                  </button>
                  <button className={draft.mode === 'both' ? 'active' : ''} onClick={() => setDraft({ ...draft, mode: 'both' as QuoteMode })}>
                    Material + Mão de Obra
                  </button>
                </div>
                <div className="segmented">
                  <button className={draft.priceTier === 'min' ? 'active' : ''} onClick={() => applyTierToLabor('min')}>Mínimo</button>
                  <button className={draft.priceTier === 'avg' ? 'active' : ''} onClick={() => applyTierToLabor('avg')}>Médio</button>
                  <button className={draft.priceTier === 'max' ? 'active' : ''} onClick={() => applyTierToLabor('max')}>Máximo</button>
                </div>
              </div>
            </div>

            <div className="card">
              <h3 className="card-title">Cliente, Endereço e Agendamento</h3>
              <div className="form-grid">
                <label className="field">Nome do cliente
                  <input value={draft.client.name} onChange={(e) => setDraft({ ...draft, client: { ...draft.client, name: e.target.value } })} placeholder="Ex: João Silva" />
                </label>
                <label className="field">WhatsApp / Telefone
                  <input value={draft.client.phone} onChange={(e) => setDraft({ ...draft, client: { ...draft.client, phone: e.target.value } })} placeholder="(19) 99999-9999" />
                </label>
                <label className="field">CPF / CNPJ
                  <input value={draft.client.document} onChange={(e) => setDraft({ ...draft, client: { ...draft.client, document: e.target.value } })} placeholder="Opcional" />
                </label>
                <label className="field">Endereço da obra
                  <input value={draft.client.address} onChange={(e) => setDraft({ ...draft, client: { ...draft.client, address: e.target.value } })} placeholder="Rua, número, bairro" />
                </label>
                <label className="field">Data agendada (opcional)
                  <input type="date" value={draft.scheduledDate || ''} onChange={(e) => setDraft({ ...draft, scheduledDate: e.target.value })} />
                </label>
                <label className="field">Horário (opcional)
                  <input type="time" value={draft.scheduledTime || ''} onChange={(e) => setDraft({ ...draft, scheduledTime: e.target.value })} />
                </label>
                <label className="field">Custo material/despesa (R$)
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={draft.materialCost || ''}
                    onChange={(e) => setDraft({ ...draft, materialCost: parseFloat(e.target.value) || 0 })}
                    placeholder="Para cálculo de lucro"
                  />
                </label>
              </div>
            </div>

            <div className="card">
              <div className="card-title">
                <span>Adicionar do Catálogo</span>
                <div className="segmented">
                  <button className={pickerKind === 'labor' ? 'active' : ''} onClick={() => { setPickerKind('labor'); setPickerCat('Todas'); }}>
                    Mão de Obra
                  </button>
                  {draft.mode === 'both' && (
                    <button className={pickerKind === 'material' ? 'active' : ''} onClick={() => { setPickerKind('material'); setPickerCat('Todas'); }}>
                      Materiais
                    </button>
                  )}
                </div>
              </div>
              <div className="form-grid">
                <label className="field">Buscar item
                  <div className="row" style={{ flexWrap: 'nowrap' }}>
                    <Search size={16} color="#64748b" />
                    <input value={pickerSearch} onChange={(e) => setPickerSearch(e.target.value)} placeholder="Ex: tomada, disjuntor, QDC, cabo..." />
                  </div>
                </label>
                <label className="field">Categoria
                  <select value={pickerCat} onChange={(e) => setPickerCat(e.target.value)}>
                    {categories.map((c) => <option key={c} value={c}>{c}</option>)}
                  </select>
                </label>
              </div>
              <div className="picker-list">
                {filteredPicker.map((c) => (
                  <div key={c.id} className="picker-item">
                    <div>
                      <strong>{c.name}</strong>
                      <div className="muted">{c.category} • {c.unit} • {formatCurrency(tierPrice(c, draft.priceTier))}</div>
                    </div>
                    <button className="btn btn-primary btn-sm" onClick={() => addCatalogItemToDraft(c)}>
                      <Plus size={14} /> Add
                    </button>
                  </div>
                ))}
              </div>
            </div>

            <form className="card" onSubmit={addManualItemToDraft}>
              <h3 className="card-title">Item Livre / Preço Manual</h3>
              <div className="form-grid">
                {draft.mode === 'both' && (
                  <label className="field">Tipo
                    <select value={manualItem.kind} onChange={(e) => setManualItem({ ...manualItem, kind: e.target.value as ItemKind })}>
                      <option value="labor">Mão de Obra</option>
                      <option value="material">Material</option>
                    </select>
                  </label>
                )}
                <label className="field" style={{ gridColumn: 'span 2' }}>Descrição do serviço ou material
                  <input
                    required
                    value={manualItem.name}
                    onChange={(e) => setManualItem({ ...manualItem, name: e.target.value })}
                    placeholder="Ex: Visita técnica, adaptação de quadro, reparo especial..."
                  />
                </label>
                <label className="field">Unidade
                  <input value={manualItem.unit} onChange={(e) => setManualItem({ ...manualItem, unit: e.target.value })} placeholder="un, m, sv, h" />
                </label>
                <label className="field">Quantidade
                  <input type="number" min="0.1" step="any" value={manualItem.quantity} onChange={(e) => setManualItem({ ...manualItem, quantity: e.target.value })} />
                </label>
                <label className="field">Preço unitário (R$)
                  <input required value={manualItem.unitPrice} onChange={(e) => setManualItem({ ...manualItem, unitPrice: e.target.value })} placeholder="150,00" />
                </label>
              </div>
              <div className="row between" style={{ marginTop: 12 }}>
                <label className="row" style={{ fontSize: '0.84rem', cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    style={{ width: 'auto' }}
                    checked={manualItem.saveToCatalog}
                    onChange={(e) => setManualItem({ ...manualItem, saveToCatalog: e.target.checked })}
                  />
                  Salvar também no catálogo
                </label>
                <button type="submit" className="btn btn-primary">
                  <Plus size={16} /> Adicionar Item Livre
                </button>
              </div>
            </form>

            <div className="card">
              <h3 className="card-title">Itens do Orçamento ({draft.items.length})</h3>
              {draft.items.length === 0 ? (
                <p className="muted">Adicione serviços ou materiais acima para montar o orçamento.</p>
              ) : (
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Tipo</th>
                        <th>Descrição</th>
                        <th style={{ width: 82 }}>Qtd.</th>
                        <th style={{ width: 112 }}>Unit. (R$)</th>
                        {draft.mode === 'both' && <th style={{ width: 82 }}>Perda %</th>}
                        <th className="text-right">Total</th>
                        <th></th>
                      </tr>
                    </thead>
                    <tbody>
                      {draft.items.map((item) => (
                        <tr key={item.id}>
                          <td><span className="badge badge-draft">{item.kind === 'labor' ? 'MO' : 'MAT'}</span></td>
                          <td>
                            <input value={item.name} onChange={(e) => updateDraftItem(item.id, { name: e.target.value })} />
                          </td>
                          <td>
                            <input type="number" min="0.1" step="any" value={item.quantity} onChange={(e) => updateDraftItem(item.id, { quantity: parseFloat(e.target.value) || 0 })} />
                          </td>
                          <td>
                            <input type="number" min="0" step="0.01" value={item.unitPrice} onChange={(e) => updateDraftItem(item.id, { unitPrice: parseFloat(e.target.value) || 0 })} />
                          </td>
                          {draft.mode === 'both' && (
                            <td>
                              {item.kind === 'material' ? (
                                <input type="number" min="0" max="50" value={item.wastePercent || 0} onChange={(e) => updateDraftItem(item.id, { wastePercent: parseFloat(e.target.value) || 0 })} />
                              ) : (
                                <span className="muted">—</span>
                              )}
                            </td>
                          )}
                          <td className="text-right"><strong>{formatCurrency(calcItemTotal(item.quantity, item.unitPrice, item.kind === 'material' ? item.wastePercent : 0))}</strong></td>
                          <td>
                            <button className="btn btn-danger btn-sm" onClick={() => removeDraftItem(item.id)}>
                              <Trash2 size={14} />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div className="form-grid" style={{ alignItems: 'start' }}>
              <div className="card">
                <h3 className="card-title">Condições da Proposta</h3>
                <div className="form-grid">
                  <label className="field">Validade (dias)
                    <input type="number" value={draft.validDays} onChange={(e) => setDraft({ ...draft, validDays: parseInt(e.target.value, 10) || 15 })} />
                  </label>
                  <label className="field">Desconto (%)
                    <input type="number" min="0" max="100" value={draft.discountPercent} onChange={(e) => setDraft({ ...draft, discountPercent: parseFloat(e.target.value) || 0 })} />
                  </label>
                  <label className="field">Prazo de execução
                    <input value={draft.executionDays} onChange={(e) => setDraft({ ...draft, executionDays: e.target.value })} />
                  </label>
                  <label className="field">Garantia
                    <input value={draft.warranty} onChange={(e) => setDraft({ ...draft, warranty: e.target.value })} />
                  </label>
                </div>
                <label className="field" style={{ marginTop: 10 }}>Condições de pagamento
                  <textarea rows={2} value={draft.paymentTerms} onChange={(e) => setDraft({ ...draft, paymentTerms: e.target.value })} />
                </label>
                <label className="field" style={{ marginTop: 10 }}>Observações técnicas
                  <textarea rows={2} value={draft.notes} onChange={(e) => setDraft({ ...draft, notes: e.target.value })} />
                </label>
              </div>

              <div className="summary-box">
                <h3 style={{ margin: '0 0 12px' }}>Resumo Financeiro</h3>
                <div className="summary-line"><span>Mão de obra</span><span>{formatCurrency(draftTotals.laborSubtotal)}</span></div>
                {draft.mode === 'both' && (
                  <div className="summary-line"><span>Materiais (c/ perda)</span><span>{formatCurrency(draftTotals.materialSubtotal)}</span></div>
                )}
                {draftTotals.discountValue > 0 && (
                  <div className="summary-line"><span>Desconto ({draft.discountPercent}%)</span><span>- {formatCurrency(draftTotals.discountValue)}</span></div>
                )}
                <div className="summary-total"><span>TOTAL</span><span>{formatCurrency(draftTotals.netTotal)}</span></div>
                <div className="row" style={{ marginTop: 14 }}>
                  <button className="btn btn-primary" style={{ flex: 1 }} onClick={() => generateQuotePDF(draft, settings)}>
                    <Download size={16} /> Baixar PDF
                  </button>
                  <a className="btn btn-success" style={{ flex: 1 }} href={buildWhatsAppLink(draft, settings)} target="_blank" rel="noreferrer">
                    <MessageCircle size={16} /> Enviar WhatsApp
                  </a>
                </div>
              </div>
            </div>
          </>
        )}

        {tab === 'catalog' && (
          <>
            <div className="row between" style={{ marginBottom: 14 }}>
              <div>
                <h2 style={{ margin: 0 }}>Catálogo de Preços</h2>
                <span className="muted">Tabela de mão de obra 2026 + materiais editáveis</span>
              </div>
              <button className="btn btn-outline" onClick={() => { if (confirm('Restaurar a tabela padrão?')) setCatalog(DEFAULT_CATALOG); }}>
                <RotateCcw size={15} /> Restaurar padrão
              </button>
            </div>

            <form className="card" onSubmit={addCustomCatalogItem}>
              <h3 className="card-title">Adicionar novo serviço ou material</h3>
              <div className="form-grid">
                <label className="field">Tipo
                  <select value={newItem.kind} onChange={(e) => setNewItem({ ...newItem, kind: e.target.value as ItemKind })}>
                    <option value="labor">Mão de Obra</option>
                    <option value="material">Material</option>
                  </select>
                </label>
                <label className="field">Categoria
                  <input value={newItem.category} onChange={(e) => setNewItem({ ...newItem, category: e.target.value })} />
                </label>
                <label className="field">Descrição
                  <input required value={newItem.name} onChange={(e) => setNewItem({ ...newItem, name: e.target.value })} placeholder="Ex: Instalação de fita LED" />
                </label>
                <label className="field">Unidade
                  <input value={newItem.unit} onChange={(e) => setNewItem({ ...newItem, unit: e.target.value })} />
                </label>
                <label className="field">Mín. (R$)
                  <input value={newItem.minPrice} onChange={(e) => setNewItem({ ...newItem, minPrice: e.target.value })} placeholder="80" />
                </label>
                <label className="field">Médio (R$)
                  <input required value={newItem.avgPrice} onChange={(e) => setNewItem({ ...newItem, avgPrice: e.target.value })} placeholder="100" />
                </label>
                <label className="field">Máx. (R$)
                  <input value={newItem.maxPrice} onChange={(e) => setNewItem({ ...newItem, maxPrice: e.target.value })} placeholder="120" />
                </label>
              </div>
              <button className="btn btn-primary" style={{ marginTop: 12 }} type="submit">
                <Plus size={16} /> Adicionar ao Catálogo
              </button>
            </form>

            <div className="card">
              <div className="row between" style={{ marginBottom: 10 }}>
                <input style={{ maxWidth: 320 }} value={catSearch} onChange={(e) => setCatSearch(e.target.value)} placeholder="Filtrar catálogo..." />
                <span className="muted">{catalog.length} itens</span>
              </div>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Tipo</th>
                      <th>Categoria</th>
                      <th>Descrição</th>
                      <th className="text-right">Mín.</th>
                      <th className="text-right">Médio</th>
                      <th className="text-right">Máx.</th>
                    </tr>
                  </thead>
                  <tbody>
                    {catalog
                      .filter((c) => !catSearch || c.name.toLowerCase().includes(catSearch.toLowerCase()) || c.category.toLowerCase().includes(catSearch.toLowerCase()))
                      .map((c) => (
                        <tr key={c.id}>
                          <td><span className="badge badge-draft">{c.kind === 'labor' ? 'MO' : 'MAT'}</span></td>
                          <td className="muted">{c.category}</td>
                          <td><strong>{c.name}</strong> <span className="muted">({c.unit})</span></td>
                          <td className="text-right">{formatCurrency(c.minPrice)}</td>
                          <td className="text-right"><strong>{formatCurrency(c.avgPrice)}</strong></td>
                          <td className="text-right">{formatCurrency(c.maxPrice)}</td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        )}

        {tab === 'settings' && (
          <div className="card">
            <h2 className="card-title">Dados da Sua Empresa</h2>
            <p className="muted" style={{ marginTop: 0 }}>Essas informações saem automaticamente no cabeçalho do PDF e no WhatsApp.</p>
            <div className="form-grid">
              <label className="field">Nome da empresa
                <input value={settings.name} onChange={(e) => setSettings({ ...settings, name: e.target.value })} />
              </label>
              <label className="field">Seu nome / título
                <input value={settings.professionalName} onChange={(e) => setSettings({ ...settings, professionalName: e.target.value })} />
              </label>
              <label className="field">Telefone / WhatsApp
                <input value={settings.phone} onChange={(e) => setSettings({ ...settings, phone: e.target.value })} />
              </label>
              <label className="field">E-mail
                <input value={settings.email} onChange={(e) => setSettings({ ...settings, email: e.target.value })} />
              </label>
              <label className="field">CPF / CNPJ
                <input value={settings.document} onChange={(e) => setSettings({ ...settings, document: e.target.value })} />
              </label>
              <label className="field">Cidade - UF
                <input value={settings.city} onChange={(e) => setSettings({ ...settings, city: e.target.value })} />
              </label>
              <label className="field">Registro (CREA / CFT / MEI)
                <input value={settings.registration} onChange={(e) => setSettings({ ...settings, registration: e.target.value })} />
              </label>
              <label className="field">Validade padrão (dias)
                <input type="number" value={settings.defaultValidDays} onChange={(e) => setSettings({ ...settings, defaultValidDays: parseInt(e.target.value, 10) || 15 })} />
              </label>
            </div>
            <label className="field" style={{ marginTop: 12 }}>Condições de pagamento padrão
              <textarea rows={2} value={settings.defaultPaymentTerms} onChange={(e) => setSettings({ ...settings, defaultPaymentTerms: e.target.value })} />
            </label>
            <label className="field" style={{ marginTop: 12 }}>Garantia padrão
              <input value={settings.defaultWarranty} onChange={(e) => setSettings({ ...settings, defaultWarranty: e.target.value })} />
            </label>
            <label className="field" style={{ marginTop: 12 }}>Observações técnicas padrão
              <textarea rows={2} value={settings.defaultNotes} onChange={(e) => setSettings({ ...settings, defaultNotes: e.target.value })} />
            </label>
          </div>
        )}
      </main>

      <nav className="mobile-bottom-nav">
        <button className={tab === 'list' ? 'active' : ''} onClick={() => setTab('list')}><FileText size={16} />Orç.</button>
        <button className={tab === 'editor' ? 'active' : ''} onClick={() => (draft ? setTab('editor') : startNewQuote())}><Plus size={16} />Novo</button>
        <button className={tab === 'calendar' ? 'active' : ''} onClick={() => setTab('calendar')}><Calendar size={16} />Agenda</button>
        <button className={tab === 'clients' ? 'active' : ''} onClick={() => setTab('clients')}><Users size={16} />Clientes</button>
        <button className={tab === 'catalog' ? 'active' : ''} onClick={() => setTab('catalog')}><BookOpen size={16} />Catál.</button>
        <button className={tab === 'settings' ? 'active' : ''} onClick={() => setTab('settings')}><Settings size={16} />Emp.</button>
      </nav>
    </div>
  );
}
