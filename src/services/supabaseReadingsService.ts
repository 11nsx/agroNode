import {
  ComandoRegistro,
  DatabaseStatusInfo,
  HistoryRange,
  ModuloInfo,
  SimulatorScenario,
  SimulatorStatusInfo,
  SoilMoistureReading,
} from '../types/soil';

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
  try {
    const response = await fetch('/api/supabase/status');
    if (!response.ok) {
      return { status: 'error', error: 'Falha ao verificar conexão com o servidor.' };
    }
    const data = await response.json();
    if (!data.configured) {
      return { status: 'unconfigured', table: data.table, error: data.error };
    }
    if (data.connected) {
      return { status: 'connected', table: data.table };
    }
    return { status: 'error', table: data.table, error: data.error };
  } catch (err) {
    return {
      status: 'error',
      error: err instanceof Error ? err.message : 'Erro de rede ao consultar banco.',
    };
  }
}

export async function fetchModulesFromSupabase(): Promise<ModuloInfo[]> {
  try {
    const response = await fetch('/api/modules');
    if (!response.ok) return [];
    const data = await response.json();
    return Array.isArray(data.modules) ? data.modules.map(mapApiModule) : [];
  } catch {
    return [];
  }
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
    return {
      configured: Boolean(data.configured),
      readings: list,
      error: data.error,
    };
  } catch (err) {
    return {
      configured: false,
      readings: [],
      error: err instanceof Error ? err.message : 'Falha de comunicação com a API.',
    };
  }
}

export async function saveReadingToSupabase(reading: {
  moisture: number;
  moduloId?: number | null;
}): Promise<SoilMoistureReading | null> {
  try {
    const response = await fetch('/api/readings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(reading),
    });

    if (!response.ok) {
      return null;
    }

    const data = await response.json();
    if (data.reading) {
      return mapApiReading(data.reading);
    }
    return null;
  } catch {
    return null;
  }
}

export async function fetchCommandsFromSupabase(moduloId?: number | null, limit = 40): Promise<ComandoRegistro[]> {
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

export async function sendCommandToSupabase(payload: {
  scope: 'geral' | 'individual';
  moduloId?: number | null;
  acao: 'varredura' | 'leitura' | 'intervalo';
  valorParametro?: number | null;
}): Promise<{ commands: ComandoRegistro[]; error?: string }> {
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

export async function fetchSimulatorStatus(): Promise<SimulatorStatusInfo | null> {
  try {
    const res = await fetch('/api/simulator/status');
    if (!res.ok) return null;
    return (await res.json()) as SimulatorStatusInfo;
  } catch {
    return null;
  }
}

export async function startEspSimulator(): Promise<SimulatorStatusInfo | null> {
  try {
    const res = await fetch('/api/simulator/start', { method: 'POST' });
    if (!res.ok) return null;
    return (await res.json()) as SimulatorStatusInfo;
  } catch {
    return null;
  }
}

export async function stopEspSimulator(): Promise<SimulatorStatusInfo | null> {
  try {
    const res = await fetch('/api/simulator/stop', { method: 'POST' });
    if (!res.ok) return null;
    return (await res.json()) as SimulatorStatusInfo;
  } catch {
    return null;
  }
}

export async function updateSimulatorScenario(
  scenario: SimulatorScenario
): Promise<SimulatorStatusInfo | null> {
  try {
    const res = await fetch('/api/simulator/scenario', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ scenario }),
    });
    if (!res.ok) return null;
    return (await res.json()) as SimulatorStatusInfo;
  } catch {
    return null;
  }
}

export async function triggerSimulatorReading(
  moduloId?: number | null
): Promise<SimulatorStatusInfo | null> {
  try {
    const res = await fetch('/api/simulator/trigger', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ moduloId }),
    });
    if (!res.ok) return null;
    return (await res.json()) as SimulatorStatusInfo;
  } catch {
    return null;
  }
}

export async function addSimulatedModule(): Promise<SimulatorStatusInfo | null> {
  try {
    const res = await fetch('/api/simulator/add-module', { method: 'POST' });
    if (!res.ok) return null;
    return (await res.json()) as SimulatorStatusInfo;
  } catch {
    return null;
  }
}

export function subscribeToSupabaseStream(handlers: {
  onReading: (reading: SoilMoistureReading) => void;
  onModule?: (mod: ModuloInfo) => void;
  onCommand?: (cmd: ComandoRegistro) => void;
  onSimulator?: (sim: SimulatorStatusInfo) => void;
}): () => void {
  if (typeof EventSource === 'undefined') {
    return () => {};
  }

  const eventSource = new EventSource('/api/readings/stream');

  eventSource.addEventListener('reading', (event: MessageEvent) => {
    try {
      const parsed = JSON.parse(event.data) as ApiReadingPayload;
      handlers.onReading(mapApiReading(parsed));
    } catch {
      // Ignore malformed SSE frames
    }
  });

  eventSource.addEventListener('module', (event: MessageEvent) => {
    try {
      const parsed = JSON.parse(event.data) as ApiModulePayload;
      handlers.onModule?.(mapApiModule(parsed));
    } catch {
      // Ignore malformed SSE frames
    }
  });

  eventSource.addEventListener('command', (event: MessageEvent) => {
    try {
      const parsed = JSON.parse(event.data) as ApiCommandPayload;
      handlers.onCommand?.(mapApiCommand(parsed));
    } catch {
      // Ignore malformed SSE frames
    }
  });

  eventSource.addEventListener('simulator', (event: MessageEvent) => {
    try {
      const parsed = JSON.parse(event.data) as SimulatorStatusInfo;
      handlers.onSimulator?.(parsed);
    } catch {
      // Ignore malformed SSE frames
    }
  });

  return () => {
    eventSource.close();
  };
}
