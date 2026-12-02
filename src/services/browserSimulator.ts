import { type SupabaseClient } from '@supabase/supabase-js';
import { SimulatorScenario, SimulatorStatusInfo } from '../types/soil';

type SimListener = (state: SimulatorStatusInfo) => void;

const simState: SimulatorStatusInfo = {
  running: false,
  scenario: 'natural',
  currentMoisture: 54,
  lastSyncAt: null,
  processedCommandsCount: 0,
  sentReadingsCount: 0,
  logs: [],
};

let cmdTimer: ReturnType<typeof setInterval> | null = null;
let telemetryTimer: ReturnType<typeof setInterval> | null = null;
let isProcessing = false;
const listeners = new Set<SimListener>();

function notify() {
  const snapshot: SimulatorStatusInfo = { ...simState, logs: [...simState.logs] };
  listeners.forEach((fn) => fn(snapshot));
}

function addLog(message: string, level: 'info' | 'success' | 'error' = 'info') {
  simState.logs = [
    {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      timestamp: new Date().toLocaleTimeString('pt-BR'),
      message,
      level,
    },
    ...simState.logs,
  ].slice(0, 15);
  notify();
}

function computeNextMoisture(): number {
  let targetMin = 42;
  let targetMax = 64;

  if (simState.scenario === 'dry') {
    targetMin = 16;
    targetMax = 26;
  } else if (simState.scenario === 'optimal') {
    targetMin = 44;
    targetMax = 62;
  } else if (simState.scenario === 'saturated') {
    targetMin = 75;
    targetMax = 89;
  }

  if (simState.scenario === 'natural') {
    const delta = Math.round((Math.random() - 0.52) * 4);
    simState.currentMoisture = Math.max(15, Math.min(88, simState.currentMoisture + delta));
  } else {
    const targetMid = (targetMin + targetMax) / 2;
    const step = (targetMid - simState.currentMoisture) * 0.65 + (Math.random() - 0.5) * 3;
    simState.currentMoisture = Math.max(
      targetMin,
      Math.min(targetMax, Math.round(simState.currentMoisture + step))
    );
  }
  return Math.round(simState.currentMoisture);
}

async function ensureModule(client: SupabaseClient, moduloId: number): Promise<number | null> {
  const { data: existing } = await client
    .from('modulos')
    .select('*')
    .eq('id', moduloId)
    .maybeSingle();

  if (existing) {
    const rawBat = existing.baterial_atual ?? existing.bateria_atual;
    return typeof rawBat === 'number' ? rawBat : 95;
  }

  const nowIso = new Date().toISOString();
  let res = await client
    .from('modulos')
    .insert({
      id: moduloId,
      intervalo_minutos: 30,
      baterial_atual: 95,
      ultima_comunicacao: nowIso,
    })
    .select()
    .single();

  if (res.error) {
    res = await client
      .from('modulos')
      .insert({
        id: moduloId,
        intervalo_minutos: 30,
        bateria_atual: 95,
        ultima_comunicacao: nowIso,
      })
      .select()
      .single();
  }

  return res.error ? null : 95;
}

async function updateModFields(
  client: SupabaseClient,
  moduloId: number,
  fields: { ultima_comunicacao?: string; intervalo_minutos?: number; battery?: number }
) {
  const base: Record<string, unknown> = {};
  if (fields.ultima_comunicacao !== undefined) base.ultima_comunicacao = fields.ultima_comunicacao;
  if (fields.intervalo_minutos !== undefined) base.intervalo_minutos = fields.intervalo_minutos;

  if (fields.battery !== undefined) {
    const r1 = await client
      .from('modulos')
      .update({ ...base, baterial_atual: fields.battery })
      .eq('id', moduloId);
    if (!r1.error) return true;

    const r2 = await client
      .from('modulos')
      .update({ ...base, bateria_atual: fields.battery })
      .eq('id', moduloId);
    return !r2.error;
  }

  if (Object.keys(base).length > 0) {
    const r = await client.from('modulos').update(base).eq('id', moduloId);
    return !r.error;
  }
  return true;
}

export async function emitBrowserSimulatedReading(
  client: SupabaseClient,
  moduloId: number,
  reason: string
): Promise<boolean> {
  const nowIso = new Date().toISOString();
  const prevBat = (await ensureModule(client, moduloId)) ?? 95;
  const moisture = computeNextMoisture();
  const nextBat = Math.max(20, prevBat > 25 ? prevBat - (Math.random() > 0.7 ? 1 : 0) : 95);

  await updateModFields(client, moduloId, {
    ultima_comunicacao: nowIso,
    battery: nextBat,
  });

  const { error } = await client.from('leituras').insert({
    modulo_id: moduloId,
    umidade: moisture,
  });

  if (error) {
    addLog(`Falha ao gravar leitura (Módulo #${moduloId}): ${error.message}`, 'error');
    return false;
  }

  simState.sentReadingsCount += 1;
  simState.lastSyncAt = nowIso;
  addLog(`${reason} · Módulo #${moduloId} enviou ${moisture}% para o Supabase.`, 'success');
  return true;
}

export async function processBrowserPendingCommands(client: SupabaseClient) {
  if (!simState.running || isProcessing) return;
  isProcessing = true;

  try {
    const { data: pendingRows, error } = await client
      .from('comandos')
      .select('*')
      .eq('status', 'pendente')
      .order('created_at', { ascending: true })
      .limit(10);

    if (error || !pendingRows || pendingRows.length === 0) return;

    for (const row of pendingRows) {
      if (!simState.running) break;
      const id = String(row.id);
      const rawAcao = String(row.acao ?? '').trim().toLowerCase();
      const acao =
        rawAcao === 'solicitar_leitura'
          ? 'leitura'
          : rawAcao === 'alterar_intervalo'
            ? 'intervalo'
            : rawAcao;
      const moduloId =
        row.modulo_id !== null && row.modulo_id !== undefined ? Number(row.modulo_id) : null;
      const valorParametro =
        row.valor_parametro !== null && row.valor_parametro !== undefined
          ? Number(row.valor_parametro)
          : null;

      await client.from('comandos').update({ status: 'processando' }).eq('id', id);
      addLog(`ESP32 Simulado capturou '${acao}' (Módulo #${moduloId ?? 'Geral'}).`, 'info');
      await new Promise((r) => setTimeout(r, 600));

      let finalStatus = 'concluido';

      if (acao === 'varredura') {
        const { data: mods } = await client.from('modulos').select('id').order('id', { ascending: true });
        const ids = mods && mods.length > 0 ? mods.map((m) => Number(m.id)) : [1];
        for (const mId of ids) {
          await emitBrowserSimulatedReading(client, mId, 'Resposta à varredura');
        }
      } else if (acao === 'leitura') {
        if (moduloId === null) {
          const { data: mods } = await client.from('modulos').select('id').order('id', { ascending: true });
          const ids = mods && mods.length > 0 ? mods.map((m) => Number(m.id)) : [1];
          for (const mId of ids) {
            await emitBrowserSimulatedReading(client, mId, 'Leitura geral sob demanda');
          }
        } else {
          const ok = await emitBrowserSimulatedReading(client, moduloId, 'Leitura individual sob demanda');
          if (!ok) finalStatus = 'erro';
        }
      } else if (acao === 'intervalo') {
        const newMin = valorParametro && valorParametro >= 1 && valorParametro <= 1440 ? valorParametro : 30;
        const targetIds =
          moduloId !== null
            ? [moduloId]
            : ((await client.from('modulos').select('id')).data ?? []).map((m) => Number(m.id));

        for (const mId of targetIds.length > 0 ? targetIds : [1]) {
          await ensureModule(client, mId);
          await updateModFields(client, mId, {
            intervalo_minutos: newMin,
            ultima_comunicacao: new Date().toISOString(),
          });
        }
        addLog(`Intervalo atualizado para ${newMin} min.`, 'success');
      }

      await client.from('comandos').update({ status: finalStatus }).eq('id', id);
      simState.processedCommandsCount += 1;
      simState.lastSyncAt = new Date().toISOString();
      notify();
    }
  } finally {
    isProcessing = false;
  }
}

export function subscribeBrowserSimulator(listener: SimListener): () => void {
  listeners.add(listener);
  listener({ ...simState, logs: [...simState.logs] });
  return () => listeners.delete(listener);
}

export function getBrowserSimulatorStatus(): SimulatorStatusInfo {
  return { ...simState, logs: [...simState.logs] };
}

export function startBrowserSimulator(client: SupabaseClient): SimulatorStatusInfo {
  if (simState.running) return getBrowserSimulatorStatus();
  simState.running = true;
  simState.lastSyncAt = new Date().toISOString();
  addLog('ESP32 Simulado ligado (direto no navegador via Supabase).', 'info');

  cmdTimer = setInterval(() => {
    processBrowserPendingCommands(client);
  }, 2000);

  telemetryTimer = setInterval(async () => {
    if (!simState.running) return;
    const { data: mods } = await client.from('modulos').select('id').order('id', { ascending: true });
    const ids = mods && mods.length > 0 ? mods.map((m) => Number(m.id)) : [1];
    for (const id of ids) {
      await emitBrowserSimulatedReading(client, id, 'Telemetria periódica');
    }
  }, 18000);

  setTimeout(() => processBrowserPendingCommands(client), 400);
  notify();
  return getBrowserSimulatorStatus();
}

export function stopBrowserSimulator(): SimulatorStatusInfo {
  if (!simState.running) return getBrowserSimulatorStatus();
  simState.running = false;
  if (cmdTimer) clearInterval(cmdTimer);
  if (telemetryTimer) clearInterval(telemetryTimer);
  cmdTimer = null;
  telemetryTimer = null;
  addLog('ESP32 Simulado desligado.', 'info');
  notify();
  return getBrowserSimulatorStatus();
}

export function setBrowserSimulatorScenario(scenario: SimulatorScenario): SimulatorStatusInfo {
  simState.scenario = scenario;
  addLog(`Cenário do sensor alterado para: ${scenario}.`, 'info');
  notify();
  return getBrowserSimulatorStatus();
}

export async function addBrowserSimulatedModule(client: SupabaseClient): Promise<SimulatorStatusInfo> {
  const { data: mods } = await client
    .from('modulos')
    .select('id')
    .order('id', { ascending: false })
    .limit(1);
  const nextId = mods && mods.length > 0 ? Number(mods[0].id) + 1 : 1;
  await ensureModule(client, nextId);
  await emitBrowserSimulatedReading(client, nextId, 'Novo módulo pareado');
  return getBrowserSimulatorStatus();
}
