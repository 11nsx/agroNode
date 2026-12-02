import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import {
  ComandoRegistro,
  DatabaseStatusInfo,
  HistoryRange,
  ModuloInfo,
  SimulatorScenario,
  SimulatorStatusInfo,
  SoilMoistureReading,
} from '../types/soil';
import {
  addBrowserSimulatedModule,
  emitBrowserSimulatedReading,
  getBrowserSimulatorStatus,
  processBrowserPendingCommands,
  setBrowserSimulatorScenario,
  startBrowserSimulator,
  stopBrowserSimulator,
  subscribeBrowserSimulator,
} from './browserSimulator';

interface ApiReadingPayload {
  id: string;
  value: number;
  timestamp: string;
  rawAdc?: number;
  moduloId?: number;
  source: 'serial' | 'manual' | 'supabase';
}

interface ApiModulePayload {
  id: number;
  createdAt: string;
  intervaloMinutos: number;
  bateriaAtual: number | null;
  ultimaComunicacao: string | null;
}

interface ApiCommandPayload {
  id: string;
  createdAt: string;
  moduloId: number | null;
  acao: string;
  valorParametro: number | null;
  status: string;
}

const VITE_SUPABASE_URL = (import.meta.env.VITE_SUPABASE_URL || '').trim();
const VITE_SUPABASE_ANON_KEY = (import.meta.env.VITE_SUPABASE_ANON_KEY || '').trim();

const browserSupabase: SupabaseClient | null =
  VITE_SUPABASE_URL && VITE_SUPABASE_ANON_KEY
    ? createClient(VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY, {
        auth: { persistSession: false },
      })
    : null;

// Cache detection of whether a Node/Express /api backend is present (e.g. inside AI Studio)
let backendAvailableCache: boolean | null = null;

async function isBackendAvailable(): Promise<boolean> {
  if (backendAvailableCache !== null) return backendAvailableCache;
  if (typeof window !== 'undefined' && window.location.protocol === 'file:') {
    backendAvailableCache = false;
    return false;
  }
  try {
    const res = await fetch('/api/supabase/status', { method: 'GET' });
    const ct = res.headers.get('content-type') || '';
    backendAvailableCache = res.ok && ct.includes('application/json');
  } catch {
    backendAvailableCache = false;
  }
  return backendAvailableCache;
}

function normalizeRowReading(row: Record<string, unknown>): SoilMoistureReading {
  const rawMoisture =
    typeof row.umidade === 'number'
      ? row.umidade
      : typeof row.moisture === 'number'
        ? row.moisture
        : Number(row.umidade ?? row.moisture ?? 0);
  const clamped = Math.max(0, Math.min(100, Math.round(rawMoisture * 10) / 10));
  const ts = typeof row.created_at === 'string' ? new Date(row.created_at) : new Date();
  const moduloId = typeof row.modulo_id === 'number' ? row.modulo_id : Number(row.modulo_id ?? 1);

  return {
    id: String(row.id ?? `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`),
    value: clamped,
    timestamp: ts,
    moduloId: Number.isNaN(moduloId) ? 1 : moduloId,
    source: 'supabase',
  };
}

function normalizeRowModule(row: Record<string, unknown>): ModuloInfo {
  const rawBat = row.bateria_atual ?? row.baterial_atual;
  const bateriaAtual =
    rawBat !== null && rawBat !== undefined && !Number.isNaN(Number(rawBat))
      ? Number(rawBat)
      : null;

  let ultimaComunicacao: Date | null = null;
  for (const key of Object.keys(row)) {
    if (key.startsWith('ultima_comunicac') && typeof row[key] === 'string') {
      ultimaComunicacao = new Date(row[key] as string);
      break;
    }
  }

  return {
    id: Number(row.id),
    createdAt: typeof row.created_at === 'string' ? new Date(row.created_at) : new Date(),
    intervaloMinutos: Number(row.intervalo_minutos ?? 30),
    bateriaAtual,
    ultimaComunicacao,
  };
}

function normalizeRowCommand(row: Record<string, unknown>): ComandoRegistro {
  return {
    id: String(row.id),
    createdAt: typeof row.created_at === 'string' ? new Date(row.created_at) : new Date(),
    moduloId:
      row.modulo_id !== null && row.modulo_id !== undefined ? Number(row.modulo_id) : null,
    acao: String(row.acao ?? ''),
    valorParametro:
      row.valor_parametro !== null && row.valor_parametro !== undefined
        ? Number(row.valor_parametro)
        : null,
    status: String(row.status ?? 'pendente'),
  };
}

function mapApiReading(item: ApiReadingPayload): SoilMoistureReading {
  return {
    id: item.id,
    value: item.value,
    timestamp: new Date(item.timestamp),
    rawAdc: item.rawAdc,
    moduloId: item.moduloId,
    source: item.source,
  };
}

function mapApiModule(item: ApiModulePayload): ModuloInfo {
  return {
    id: item.id,
    createdAt: new Date(item.createdAt),
    intervaloMinutos: item.intervaloMinutos,
    bateriaAtual: item.bateriaAtual,
    ultimaComunicacao: item.ultimaComunicacao ? new Date(item.ultimaComunicacao) : null,
  };
}

function mapApiCommand(item: ApiCommandPayload): ComandoRegistro {
  return {
    id: item.id,
    createdAt: new Date(item.createdAt),
    moduloId: item.moduloId,
    acao: item.acao,
    valorParametro: item.valorParametro,
    status: item.status,
  };
}

export async function fetchDatabaseStatus(): Promise<DatabaseStatusInfo> {
  if (await isBackendAvailable()) {
    try {
      const response = await fetch('/api/supabase/status');
      const data = await response.json();
      if (!data.configured) {
        return { status: 'unconfigured', table: data.table, error: data.error };
      }
      return data.connected
        ? { status: 'connected', table: data.table }
        : { status: 'error', table: data.table, error: data.error };
    } catch (err) {
      return {
        status: 'error',
        error: err instanceof Error ? err.message : 'Erro ao consultar servidor.',
      };
    }
  }

  // Browser-native direct Supabase mode
  if (!browserSupabase) {
    return {
      status: 'unconfigured',
      table: 'leituras',
      error: 'Defina VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY no arquivo .env.',
    };
  }

  try {
    const { error } = await browserSupabase.from('leituras').select('id').limit(1);
    if (error) {
      return { status: 'error', table: 'leituras', error: error.message };
    }
    return { status: 'connected', table: 'leituras' };
  } catch (err) {
    return {
      status: 'error',
      table: 'leituras',
      error: err instanceof Error ? err.message : 'Falha ao conectar ao Supabase.',
    };
  }
}

export async function fetchModulesFromSupabase(): Promise<ModuloInfo[]> {
  if (await isBackendAvailable()) {
    try {
      const response = await fetch('/api/modules');
      if (!response.ok) return [];
      const data = await response.json();
      return Array.isArray(data.modules) ? data.modules.map(mapApiModule) : [];
    } catch {
      return [];
    }
  }

  if (!browserSupabase) return [];
  const { data } = await browserSupabase.from('modulos').select('*').order('id', { ascending: true });
  return Array.isArray(data)
    ? data.map((row) => normalizeRowModule(row as Record<string, unknown>))
    : [];
}

export async function fetchReadingsFromSupabase(options?: {
  limit?: number;
  moduloId?: number | null;
  range?: HistoryRange;
}): Promise<{
  configured: boolean;
  readings: SoilMoistureReading[];
  error?: string;
}> {
  if (await isBackendAvailable()) {
    try {
      const query = new URLSearchParams({ limit: String(options?.limit ?? 250) });
      if (options?.moduloId !== undefined && options?.moduloId !== null) {
        query.set('moduloId', String(options.moduloId));
      }
      if (options?.range) {
        query.set('range', options.range);
      }

      const response = await fetch(`/api/readings?${query.toString()}`);
      const data = await response.json();
      if (!response.ok) {
        return {
          configured: Boolean(data.configured),
          readings: [],
          error: data.error || 'Erro ao carregar leituras.',
        };
      }
      const list = Array.isArray(data.readings) ? data.readings.map(mapApiReading) : [];
      return { configured: Boolean(data.configured), readings: list, error: data.error };
    } catch (err) {
      return {
        configured: false,
        readings: [],
        error: err instanceof Error ? err.message : 'Falha de comunicação com a API.',
      };
    }
  }

  if (!browserSupabase) {
    return { configured: false, readings: [] };
  }

  let query = browserSupabase
    .from('leituras')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(options?.limit ?? 250);

  if (options?.moduloId !== undefined && options?.moduloId !== null) {
    query = query.eq('modulo_id', options.moduloId);
  }
  if (options?.range) {
    const hours = options.range === '24h' ? 24 : options.range === '7d' ? 24 * 7 : 24 * 30;
    const sinceIso = new Date(Date.now() - hours * 60 * 60 * 1000).toISOString();
    query = query.gte('created_at', sinceIso);
  }

  const { data, error } = await query;
  if (error) {
    return { configured: true, readings: [], error: error.message };
  }

  const list = (Array.isArray(data) ? data : [])
    .reverse()
    .map((row) => normalizeRowReading(row as Record<string, unknown>));

  return { configured: true, readings: list };
}

export async function saveReadingToSupabase(reading: {
  moisture: number;
  moduloId?: number | null;
}): Promise<SoilMoistureReading | null> {
  if (await isBackendAvailable()) {
    try {
      const response = await fetch('/api/readings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(reading),
      });
      if (!response.ok) return null;
      const data = await response.json();
      return data.reading ? mapApiReading(data.reading) : null;
    } catch {
      return null;
    }
  }

  if (!browserSupabase) return null;
  const moduloId = reading.moduloId ?? 1;
  const nowIso = new Date().toISOString();

  await browserSupabase
    .from('modulos')
    .update({ ultima_comunicacao: nowIso })
    .eq('id', moduloId);

  const { data } = await browserSupabase
    .from('leituras')
    .insert({ modulo_id: moduloId, umidade: Math.round(reading.moisture) })
    .select()
    .single();

  return data ? normalizeRowReading(data as Record<string, unknown>) : null;
}

export async function fetchCommandsFromSupabase(
  moduloId?: number | null,
  limit = 40
): Promise<ComandoRegistro[]> {
  if (await isBackendAvailable()) {
    try {
      const query = new URLSearchParams({ limit: String(limit) });
      if (moduloId !== undefined && moduloId !== null) {
        query.set('moduloId', String(moduloId));
      }
      const response = await fetch(`/api/commands?${query.toString()}`);
      if (!response.ok) return [];
      const data = await response.json();
      return Array.isArray(data.commands) ? data.commands.map(mapApiCommand) : [];
    } catch {
      return [];
    }
  }

  if (!browserSupabase) return [];
  let query = browserSupabase
    .from('comandos')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(limit);

  if (moduloId !== undefined && moduloId !== null) {
    query = query.eq('modulo_id', moduloId);
  }
  const { data } = await query;
  return Array.isArray(data)
    ? data.map((row) => normalizeRowCommand(row as Record<string, unknown>))
    : [];
}

export async function sendCommandToSupabase(payload: {
  scope: 'geral' | 'individual';
  moduloId?: number | null;
  acao: 'varredura' | 'leitura' | 'intervalo';
  valorParametro?: number | null;
}): Promise<{ commands: ComandoRegistro[]; error?: string }> {
  if (await isBackendAvailable()) {
    try {
      const response = await fetch('/api/commands', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await response.json();
      if (!response.ok) {
        return { commands: [], error: data.error || 'Erro ao enviar comando.' };
      }
      const list = Array.isArray(data.commands)
        ? data.commands.map(mapApiCommand)
        : data.command
          ? [mapApiCommand(data.command)]
          : [];
      return { commands: list };
    } catch (err) {
      return {
        commands: [],
        error: err instanceof Error ? err.message : 'Erro de rede ao enviar comando.',
      };
    }
  }

  if (!browserSupabase) {
    return { commands: [], error: 'Supabase não configurado.' };
  }

  const payloads: Record<string, unknown>[] = [];
  if (payload.acao === 'varredura') {
    payloads.push({ acao: 'varredura', status: 'pendente' });
  } else if (payload.scope === 'geral' || payload.moduloId == null) {
    const { data: mods, error: modsErr } = await browserSupabase
      .from('modulos')
      .select('id')
      .order('id', { ascending: true });
    if (modsErr) return { commands: [], error: modsErr.message };
    const modIds = (mods ?? []).map((m) => Number(m.id)).filter((id) => id > 0);
    if (modIds.length === 0) {
      return {
        commands: [],
        error: 'Nenhum módulo cadastrado encontrado para comando geral.',
      };
    }
    for (const id of modIds) {
      const item: Record<string, unknown> = {
        acao: payload.acao,
        modulo_id: id,
        status: 'pendente',
      };
      if (payload.valorParametro != null) item.valor_parametro = payload.valorParametro;
      payloads.push(item);
    }
  } else {
    const item: Record<string, unknown> = {
      acao: payload.acao,
      modulo_id: payload.moduloId,
      status: 'pendente',
    };
    if (payload.valorParametro != null) item.valor_parametro = payload.valorParametro;
    payloads.push(item);
  }

  const { data, error } = await browserSupabase.from('comandos').insert(payloads).select();
  if (error) return { commands: [], error: error.message };

  const created = (Array.isArray(data) ? data : []).map((row) =>
    normalizeRowCommand(row as Record<string, unknown>)
  );

  if (getBrowserSimulatorStatus().running) {
    setTimeout(() => {
      if (browserSupabase) processBrowserPendingCommands(browserSupabase);
    }, 500);
  }

  return { commands: created };
}

export async function fetchSimulatorStatus(): Promise<SimulatorStatusInfo | null> {
  if (await isBackendAvailable()) {
    try {
      const res = await fetch('/api/simulator/status');
      if (res.ok) return (await res.json()) as SimulatorStatusInfo;
    } catch {
      // fallback
    }
  }
  return getBrowserSimulatorStatus();
}

export async function startEspSimulator(): Promise<SimulatorStatusInfo | null> {
  if (await isBackendAvailable()) {
    try {
      const res = await fetch('/api/simulator/start', { method: 'POST' });
      if (res.ok) return (await res.json()) as SimulatorStatusInfo;
    } catch {
      // fallback
    }
  }
  if (!browserSupabase) return null;
  return startBrowserSimulator(browserSupabase);
}

export async function stopEspSimulator(): Promise<SimulatorStatusInfo | null> {
  if (await isBackendAvailable()) {
    try {
      const res = await fetch('/api/simulator/stop', { method: 'POST' });
      if (res.ok) return (await res.json()) as SimulatorStatusInfo;
    } catch {
      // fallback
    }
  }
  return stopBrowserSimulator();
}

export async function updateSimulatorScenario(
  scenario: SimulatorScenario
): Promise<SimulatorStatusInfo | null> {
  if (await isBackendAvailable()) {
    try {
      const res = await fetch('/api/simulator/scenario', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ scenario }),
      });
      if (res.ok) return (await res.json()) as SimulatorStatusInfo;
    } catch {
      // fallback
    }
  }
  return setBrowserSimulatorScenario(scenario);
}

export async function triggerSimulatorReading(
  moduloId?: number | null
): Promise<SimulatorStatusInfo | null> {
  if (await isBackendAvailable()) {
    try {
      const res = await fetch('/api/simulator/trigger', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ moduloId }),
      });
      if (res.ok) return (await res.json()) as SimulatorStatusInfo;
    } catch {
      // fallback
    }
  }
  if (!browserSupabase) return null;
  await emitBrowserSimulatedReading(
    browserSupabase,
    moduloId ?? 1,
    'Envio direto do ESP32 simulado'
  );
  return getBrowserSimulatorStatus();
}

export async function addSimulatedModule(): Promise<SimulatorStatusInfo | null> {
  if (await isBackendAvailable()) {
    try {
      const res = await fetch('/api/simulator/add-module', { method: 'POST' });
      if (res.ok) return (await res.json()) as SimulatorStatusInfo;
    } catch {
      // fallback
    }
  }
  if (!browserSupabase) return null;
  return addBrowserSimulatedModule(browserSupabase);
}

export function subscribeToSupabaseStream(handlers: {
  onReading: (reading: SoilMoistureReading) => void;
  onModule?: (mod: ModuloInfo) => void;
  onCommand?: (cmd: ComandoRegistro) => void;
  onSimulator?: (sim: SimulatorStatusInfo) => void;
}): () => void {
  let cancelled = false;
  let cleanupFn: (() => void) | null = null;

  (async () => {
    const useServer = await isBackendAvailable();
    if (cancelled) return;

    if (useServer && typeof EventSource !== 'undefined') {
      const eventSource = new EventSource('/api/readings/stream');

      eventSource.addEventListener('reading', (event: MessageEvent) => {
        try {
          handlers.onReading(mapApiReading(JSON.parse(event.data) as ApiReadingPayload));
        } catch {
          // ignore
        }
      });

      eventSource.addEventListener('module', (event: MessageEvent) => {
        try {
          handlers.onModule?.(mapApiModule(JSON.parse(event.data) as ApiModulePayload));
        } catch {
          // ignore
        }
      });

      eventSource.addEventListener('command', (event: MessageEvent) => {
        try {
          handlers.onCommand?.(mapApiCommand(JSON.parse(event.data) as ApiCommandPayload));
        } catch {
          // ignore
        }
      });

      eventSource.addEventListener('simulator', (event: MessageEvent) => {
        try {
          handlers.onSimulator?.(JSON.parse(event.data) as SimulatorStatusInfo);
        } catch {
          // ignore
        }
      });

      cleanupFn = () => eventSource.close();
      return;
    }

    // Native Browser Realtime (direct Supabase WebSockets + browser simulator events)
    const unsubSim = handlers.onSimulator ? subscribeBrowserSimulator(handlers.onSimulator) : null;

    if (!browserSupabase) {
      cleanupFn = () => unsubSim?.();
      return;
    }

    const channel = browserSupabase
      .channel('browser-agrolora-realtime')
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'leituras' },
        (payload) => {
          if (payload.new && typeof payload.new === 'object') {
            handlers.onReading(normalizeRowReading(payload.new as Record<string, unknown>));
          }
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'modulos' },
        (payload) => {
          if (payload.new && typeof payload.new === 'object') {
            handlers.onModule?.(normalizeRowModule(payload.new as Record<string, unknown>));
          }
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'comandos' },
        (payload) => {
          if (payload.new && typeof payload.new === 'object') {
            handlers.onCommand?.(normalizeRowCommand(payload.new as Record<string, unknown>));
          }
        }
      )
      .subscribe();

    cleanupFn = () => {
      unsubSim?.();
      browserSupabase.removeChannel(channel);
    };
  })();

  return () => {
    cancelled = true;
    cleanupFn?.();
  };
}
