import 'dotenv/config';
import dns from 'dns';
dns.setDefaultResultOrder('ipv4first');
import express, { type Request, type Response } from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const SUPABASE_URL = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim();
const SUPABASE_KEY = (
  process.env.SUPABASE_SERVICE_ROLE_KEY ||
  process.env.SUPABASE_ANON_KEY ||
  process.env.VITE_SUPABASE_ANON_KEY ||
  ''
).trim();

const isSupabaseConfigured =
  Boolean(SUPABASE_URL) &&
  Boolean(SUPABASE_KEY) &&
  (SUPABASE_URL.startsWith('https://') || SUPABASE_URL.startsWith('http://'));

let supabase: SupabaseClient | null = null;
if (isSupabaseConfigured) {
  supabase = createClient(SUPABASE_URL, SUPABASE_KEY, {
    auth: { persistSession: false },
  });
}

interface NormalizedReading {
  id: string;
  value: number;
  timestamp: string;
  moduloId: number;
  source: 'serial' | 'manual' | 'supabase';
}

interface NormalizedModule {
  id: number;
  createdAt: string;
  intervaloMinutos: number;
  bateriaAtual: number | null;
  ultimaComunicacao: string | null;
}

interface NormalizedCommand {
  id: string;
  createdAt: string;
  moduloId: number | null;
  acao: string;
  valorParametro: number | null;
  status: string;
}

type SimulatorScenario = 'natural' | 'dry' | 'optimal' | 'saturated';

interface SimulatorLogEntry {
  id: string;
  timestamp: string;
  message: string;
  level: 'info' | 'success' | 'error';
}

interface SimulatorState {
  running: boolean;
  scenario: SimulatorScenario;
  currentMoisture: number;
  lastSyncAt: string | null;
  processedCommandsCount: number;
  sentReadingsCount: number;
  logs: SimulatorLogEntry[];
}

function normalizeReading(row: Record<string, unknown>): NormalizedReading {
  const rawMoisture =
    typeof row.umidade === 'number'
      ? row.umidade
      : typeof row.moisture === 'number'
        ? row.moisture
        : Number(row.umidade ?? row.moisture ?? 0);

  const clamped = Math.max(0, Math.min(100, Math.round(rawMoisture * 10) / 10));
  const timestamp =
    typeof row.created_at === 'string'
      ? row.created_at
      : new Date().toISOString();

  const moduloId = typeof row.modulo_id === 'number' ? row.modulo_id : Number(row.modulo_id ?? 1);

  return {
    id: String(row.id ?? `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`),
    value: clamped,
    timestamp,
    moduloId: Number.isNaN(moduloId) ? 1 : moduloId,
    source: 'supabase',
  };
}

function normalizeModule(row: Record<string, unknown>): NormalizedModule {
  const rawBattery = row.bateria_atual ?? row.baterial_atual;
  const bateriaAtual =
    rawBattery !== null && rawBattery !== undefined && !Number.isNaN(Number(rawBattery))
      ? Number(rawBattery)
      : null;

  let ultimaComunicacao: string | null = null;
  for (const key of Object.keys(row)) {
    if (key.startsWith('ultima_comunicac') && typeof row[key] === 'string') {
      ultimaComunicacao = row[key] as string;
      break;
    }
  }

  return {
    id: Number(row.id),
    createdAt: typeof row.created_at === 'string' ? row.created_at : new Date().toISOString(),
    intervaloMinutos: Number(row.intervalo_minutos ?? 30),
    bateriaAtual,
    ultimaComunicacao,
  };
}

function normalizeCommand(row: Record<string, unknown>): NormalizedCommand {
  return {
    id: String(row.id),
    createdAt: typeof row.created_at === 'string' ? row.created_at : new Date().toISOString(),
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

function normalizeActionName(raw: string): string {
  const lower = raw.trim().toLowerCase();
  if (lower === 'solicitar_leitura' || lower === 'leitura') return 'leitura';
  if (lower === 'alterar_intervalo' || lower === 'intervalo') return 'intervalo';
  if (lower === 'varredura') return 'varredura';
  return lower;
}

// Helper to update modulos cleanly whether column is named bateria_atual or baterial_atual
async function updateModuleFields(
  moduloId: number,
  fields: {
    ultima_comunicacao?: string;
    intervalo_minutos?: number;
    battery?: number;
  }
): Promise<NormalizedModule | null> {
  if (!supabase) return null;

  const basePayload: Record<string, unknown> = {};
  if (fields.ultima_comunicacao !== undefined) basePayload.ultima_comunicacao = fields.ultima_comunicacao;
  if (fields.intervalo_minutos !== undefined) basePayload.intervalo_minutos = fields.intervalo_minutos;

  if (fields.battery !== undefined) {
    const attempt1 = await supabase
      .from('modulos')
      .update({ ...basePayload, bateria_atual: fields.battery })
      .eq('id', moduloId)
      .select()
      .maybeSingle();

    if (!attempt1.error && attempt1.data) {
      return normalizeModule(attempt1.data as Record<string, unknown>);
    }

    const attempt2 = await supabase
      .from('modulos')
      .update({ ...basePayload, baterial_atual: fields.battery })
      .eq('id', moduloId)
      .select()
      .maybeSingle();

    if (!attempt2.error && attempt2.data) {
      return normalizeModule(attempt2.data as Record<string, unknown>);
    }
  }

  if (Object.keys(basePayload).length > 0) {
    const { data } = await supabase
      .from('modulos')
      .update(basePayload)
      .eq('id', moduloId)
      .select()
      .maybeSingle();
    if (data) return normalizeModule(data as Record<string, unknown>);
  }

  return null;
}

// Track active SSE clients for real-time push
const sseClients = new Set<Response>();

function broadcastEvent(
  eventName: 'reading' | 'module' | 'command' | 'simulator',
  data: unknown
) {
  const payload = `event: ${eventName}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const client of sseClients) {
    client.write(payload);
  }
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// ============================================================================
// Weather Helper (Open-Meteo - Free, no API key required)
// ============================================================================
function mapWmoCodeToPt(code: number): { label: string; isRainy: boolean; conditionType: 'clear' | 'partly' | 'cloudy' | 'rain' | 'storm' } {
  if (code === 0) return { label: 'Céu limpo', isRainy: false, conditionType: 'clear' };
  if (code === 1 || code === 2) return { label: 'Parcialmente nublado', isRainy: false, conditionType: 'partly' };
  if (code === 3) return { label: 'Nublado', isRainy: false, conditionType: 'cloudy' };
  if (code === 45 || code === 48) return { label: 'Neblina', isRainy: false, conditionType: 'cloudy' };
  if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) {
    return { label: code >= 63 || code >= 81 ? 'Chuva moderada a forte' : 'Chuva leve', isRainy: true, conditionType: 'rain' };
  }
  if (code >= 95) return { label: 'Tempestade', isRainy: true, conditionType: 'storm' };
  return { label: 'Tempo instável', isRainy: false, conditionType: 'partly' };
}

function mapWeekdayShort(dateStr: string, idx: number): string {
  if (idx === 0) return 'Hoje';
  const dt = new Date(`${dateStr}T12:00:00`);
  const days = ['dom.', 'seg.', 'ter.', 'qua.', 'qui.', 'sex.', 'sáb.'];
  return days[dt.getDay()] ?? dateStr;
}

// ============================================================================
// Simulated ESP32 Gateway Engine (Reads commands & modules directly from Supabase)
// ============================================================================
const simState: SimulatorState = {
  running: false,
  scenario: 'natural',
  currentMoisture: 54,
  lastSyncAt: null,
  processedCommandsCount: 0,
  sentReadingsCount: 0,
  logs: [],
};

let commandPollTimer: ReturnType<typeof setInterval> | null = null;
let telemetryTimer: ReturnType<typeof setInterval> | null = null;
let isProcessingCommands = false;

function addSimLog(message: string, level: 'info' | 'success' | 'error' = 'info') {
  const entry: SimulatorLogEntry = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    timestamp: new Date().toLocaleTimeString('pt-BR'),
    message,
    level,
  };
  simState.logs = [entry, ...simState.logs].slice(0, 15);
  broadcastEvent('simulator', { ...simState });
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

async function ensureModuleInSupabase(moduloId: number): Promise<NormalizedModule | null> {
  if (!supabase) return null;
  const nowIso = new Date().toISOString();

  const { data: existing } = await supabase
    .from('modulos')
    .select('*')
    .eq('id', moduloId)
    .maybeSingle();

  if (existing) {
    return normalizeModule(existing as Record<string, unknown>);
  }

  // Try bateria_atual first, then baterial_atual fallback
  let createdRes = await supabase
    .from('modulos')
    .insert({
      id: moduloId,
      intervalo_minutos: 30,
      bateria_atual: 95,
      ultima_comunicacao: nowIso,
    })
    .select()
    .single();

  if (createdRes.error) {
    createdRes = await supabase
      .from('modulos')
      .insert({
        id: moduloId,
        intervalo_minutos: 30,
        baterial_atual: 95,
        ultima_comunicacao: nowIso,
      })
      .select()
      .single();
  }

  if (createdRes.error || !createdRes.data) {
    addSimLog(`Erro ao registrar Módulo #${moduloId} no Supabase: ${createdRes.error?.message}`, 'error');
    return null;
  }

  const normalized = normalizeModule(createdRes.data as Record<string, unknown>);
  broadcastEvent('module', normalized);
  return normalized;
}

async function emitSimulatedReading(moduloId: number, reason: string) {
  if (!supabase) return false;
  const nowIso = new Date().toISOString();

  const mod = await ensureModuleInSupabase(moduloId);
  const moisture = computeNextMoisture();

  const prevBattery = mod?.bateriaAtual ?? 95;
  const nextBattery = Math.max(20, prevBattery > 25 ? prevBattery - (Math.random() > 0.7 ? 1 : 0) : 95);

  const modUpdated = await updateModuleFields(moduloId, {
    ultima_comunicacao: nowIso,
    battery: nextBattery,
  });

  if (modUpdated) {
    broadcastEvent('module', modUpdated);
  }

  const { data: readingRow, error } = await supabase
    .from('leituras')
    .insert({
      modulo_id: moduloId,
      umidade: moisture,
    })
    .select()
    .single();

  if (error || !readingRow) {
    addSimLog(
      `Falha ao gravar leitura em 'leituras' (Módulo #${moduloId}): ${error?.message || 'Erro desconhecido'}`,
      'error'
    );
    return false;
  }

  const normalizedReading = normalizeReading(readingRow as Record<string, unknown>);
  broadcastEvent('reading', normalizedReading);

  simState.sentReadingsCount += 1;
  simState.lastSyncAt = nowIso;
  addSimLog(
    `${reason} · Módulo #${moduloId} enviou ${moisture}% para 'leituras' no Supabase.`,
    'success'
  );
  return true;
}

async function processPendingCommandsFromSupabase() {
  if (!simState.running || !supabase || isProcessingCommands) return;
  isProcessingCommands = true;

  try {
    const { data: pendingRows, error } = await supabase
      .from('comandos')
      .select('*')
      .eq('status', 'pendente')
      .order('created_at', { ascending: true })
      .limit(10);

    if (error) {
      addSimLog(`Erro ao consultar fila 'comandos' no Supabase: ${error.message}`, 'error');
      return;
    }

    if (!pendingRows || pendingRows.length === 0) {
      return;
    }

    for (const rawRow of pendingRows) {
      if (!simState.running) break;

      const cmd = normalizeCommand(rawRow as Record<string, unknown>);
      const normalizedAction = normalizeActionName(cmd.acao);
      simState.lastSyncAt = new Date().toISOString();

      const { data: processingRow, error: procErr } = await supabase
        .from('comandos')
        .update({ status: 'processando' })
        .eq('id', cmd.id)
        .select()
        .maybeSingle();

      if (procErr) {
        addSimLog(
          `ESP32 leu comando '${cmd.acao}', mas RLS bloqueou atualização em 'comandos': ${procErr.message}`,
          'error'
        );
        continue;
      }

      if (processingRow) {
        broadcastEvent('command', normalizeCommand(processingRow as Record<string, unknown>));
      }

      addSimLog(`ESP32 capturou comando '${cmd.acao}' (Módulo #${cmd.moduloId ?? 'Geral'}).`, 'info');
      await sleep(650);

      let finalStatus = 'concluido';

      if (normalizedAction === 'varredura') {
        const { data: allMods } = await supabase
          .from('modulos')
          .select('*')
          .order('id', { ascending: true });

        if (!allMods || allMods.length === 0) {
          await ensureModuleInSupabase(1);
          await emitSimulatedReading(1, 'Varredura inicial');
        } else {
          for (const modRow of allMods) {
            const mod = normalizeModule(modRow as Record<string, unknown>);
            await emitSimulatedReading(mod.id, 'Resposta à varredura');
          }
        }
      } else if (normalizedAction === 'leitura') {
        if (cmd.moduloId === null) {
          const { data: allMods } = await supabase.from('modulos').select('id').order('id', { ascending: true });
          const ids = allMods && allMods.length > 0 ? allMods.map((m) => Number(m.id)) : [1];
          for (const id of ids) {
            await emitSimulatedReading(id, 'Leitura geral sob demanda');
          }
        } else {
          const ok = await emitSimulatedReading(cmd.moduloId, 'Leitura individual sob demanda');
          if (!ok) finalStatus = 'erro';
        }
      } else if (normalizedAction === 'intervalo') {
        const newInterval =
          cmd.valorParametro && cmd.valorParametro >= 1 && cmd.valorParametro <= 1440
            ? cmd.valorParametro
            : 30;

        if (cmd.moduloId === null) {
          const { data: allMods } = await supabase.from('modulos').select('id').order('id', { ascending: true });
          const ids = allMods && allMods.length > 0 ? allMods.map((m) => Number(m.id)) : [1];
          for (const id of ids) {
            await ensureModuleInSupabase(id);
            const updated = await updateModuleFields(id, {
              intervalo_minutos: newInterval,
              ultima_comunicacao: new Date().toISOString(),
            });
            if (updated) broadcastEvent('module', updated);
          }
          addSimLog(`Todos os módulos sincronizaram intervalo de ${newInterval} min.`, 'success');
        } else {
          await ensureModuleInSupabase(cmd.moduloId);
          const updated = await updateModuleFields(cmd.moduloId, {
            intervalo_minutos: newInterval,
            ultima_comunicacao: new Date().toISOString(),
          });
          if (!updated) {
            finalStatus = 'erro';
            addSimLog(`Falha ao atualizar intervalo do Módulo #${cmd.moduloId}.`, 'error');
          } else {
            broadcastEvent('module', updated);
            addSimLog(
              `Módulo #${cmd.moduloId} sincronizou novo intervalo (${newInterval} min).`,
              'success'
            );
          }
        }
      } else {
        addSimLog(`Comando '${cmd.acao}' reconhecido e marcado como concluído.`, 'info');
      }

      const { data: doneRow } = await supabase
        .from('comandos')
        .update({ status: finalStatus })
        .eq('id', cmd.id)
        .select()
        .maybeSingle();

      if (doneRow) {
        broadcastEvent('command', normalizeCommand(doneRow as Record<string, unknown>));
      }

      simState.processedCommandsCount += 1;
      broadcastEvent('simulator', { ...simState });
    }
  } catch (err) {
    addSimLog(
      `Erro no ciclo do ESP32 simulado: ${err instanceof Error ? err.message : String(err)}`,
      'error'
    );
  } finally {
    isProcessingCommands = false;
  }
}

async function runPeriodicTelemetryTick() {
  if (!simState.running || !supabase) return;

  try {
    const { data: mods } = await supabase
      .from('modulos')
      .select('id')
      .order('id', { ascending: true });

    const ids = mods && mods.length > 0 ? mods.map((m) => Number(m.id)) : [1];
    for (const targetId of ids) {
      await emitSimulatedReading(targetId, 'Telemetria periódica');
    }
  } catch (err) {
    addSimLog(
      `Falha na telemetria periódica: ${err instanceof Error ? err.message : String(err)}`,
      'error'
    );
  }
}

function startSimulator() {
  if (simState.running) return;
  simState.running = true;
  simState.lastSyncAt = new Date().toISOString();
  addSimLog('ESP32 Simulado ligado. Lendo fila de comandos e módulos do Supabase.', 'info');

  commandPollTimer = setInterval(() => {
    processPendingCommandsFromSupabase();
  }, 2000);

  telemetryTimer = setInterval(() => {
    runPeriodicTelemetryTick();
  }, 18000);

  setTimeout(() => {
    processPendingCommandsFromSupabase();
  }, 400);

  broadcastEvent('simulator', { ...simState });
}

function stopSimulator() {
  if (!simState.running) return;
  simState.running = false;
  if (commandPollTimer) {
    clearInterval(commandPollTimer);
    commandPollTimer = null;
  }
  if (telemetryTimer) {
    clearInterval(telemetryTimer);
    telemetryTimer = null;
  }
  addSimLog('ESP32 Simulado desligado.', 'info');
  broadcastEvent('simulator', { ...simState });
}

async function startServer() {
  const app = express();
  app.use(express.json());

  if (supabase) {
    try {
      supabase
        .channel('supabase-telemetry-realtime')
        .on(
          'postgres_changes',
          { event: 'INSERT', schema: 'public', table: 'leituras' },
          (payload) => {
            if (payload.new && typeof payload.new === 'object') {
              broadcastEvent('reading', normalizeReading(payload.new as Record<string, unknown>));
            }
          }
        )
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'modulos' },
          (payload) => {
            if (payload.new && typeof payload.new === 'object') {
              broadcastEvent('module', normalizeModule(payload.new as Record<string, unknown>));
            }
          }
        )
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'comandos' },
          (payload) => {
            if (payload.new && typeof payload.new === 'object') {
              broadcastEvent('command', normalizeCommand(payload.new as Record<string, unknown>));
            }
          }
        )
        .subscribe();
    } catch (err) {
      console.warn('Falha ao iniciar assinatura Realtime do Supabase:', err);
    }
  }

  // ==========================================================================
  // Weather Proxy Endpoints (Open-Meteo Geocoding + Forecast)
  // ==========================================================================
  app.get('/api/weather/search', async (req: Request, res: Response) => {
    const query = String(req.query.q || '').trim();
    if (query.length < 2) {
      res.json({ results: [] });
      return;
    }

    try {
      const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(
        query
      )}&count=6&language=pt&format=json`;
      const response = await fetch(url);
      if (!response.ok) {
        res.status(502).json({ results: [], error: 'Erro ao consultar serviço de localização.' });
        return;
      }
      const data = (await response.json()) as {
        results?: Array<{
          id: number;
          name: string;
          admin1?: string;
          country?: string;
          latitude: number;
          longitude: number;
        }>;
      };

      const results = (data.results ?? []).map((item) => ({
        id: item.id,
        name: item.name,
        admin1: item.admin1 ?? '',
        country: item.country ?? '',
        latitude: item.latitude,
        longitude: item.longitude,
      }));
      res.json({ results });
    } catch (err) {
      res.status(500).json({
        results: [],
        error: err instanceof Error ? err.message : 'Falha na busca de cidades.',
      });
    }
  });

  app.get('/api/weather', async (req: Request, res: Response) => {
    const latParam = Number(req.query.lat);
    const lonParam = Number(req.query.lon);
    const latitude = !Number.isNaN(latParam) && latParam !== 0 ? latParam : -22.7556; // Santa Bárbara d'Oeste default
    const longitude = !Number.isNaN(lonParam) && lonParam !== 0 ? lonParam : -47.4143;
    const requestedCity = String(req.query.city || '').trim();

    try {
      let resolvedCity = requestedCity;
      if (!resolvedCity) {
        try {
          const revUrl = `https://nominatim.openstreetmap.org/reverse?lat=${latitude}&lon=${longitude}&format=json&accept-language=pt-BR`;
          const revRes = await fetch(revUrl, {
            headers: { 'User-Agent': 'AgroLoRa-SoilMonitor/1.0' },
          });
          if (revRes.ok) {
            const revJson = (await revRes.json()) as {
              address?: {
                city?: string;
                town?: string;
                municipality?: string;
                village?: string;
                state?: string;
              };
            };
            const addr = revJson.address;
            const cityName = addr?.city || addr?.town || addr?.municipality || addr?.village;
            if (cityName) {
              resolvedCity = cityName;
            }
          }
        } catch {
          // Ignore reverse geocode errors
        }
      }
      if (!resolvedCity) {
        resolvedCity = "Santa Bárbara d'Oeste";
      }

      const forecastUrl =
        `https://api.open-meteo.com/v1/forecast?latitude=${latitude}&longitude=${longitude}` +
        `&current=temperature_2m,relative_humidity_2m,precipitation,rain,weather_code,wind_speed_10m` +
        `&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,precipitation_sum` +
        `&timezone=auto&forecast_days=5`;

      const wxRes = await fetch(forecastUrl);
      if (!wxRes.ok) {
        res.status(502).json({ error: 'Serviço meteorológico indisponível no momento.' });
        return;
      }

      const wx = (await wxRes.json()) as {
        current?: {
          temperature_2m?: number;
          relative_humidity_2m?: number;
          precipitation?: number;
          rain?: number;
          weather_code?: number;
          wind_speed_10m?: number;
        };
        daily?: {
          time?: string[];
          weather_code?: number[];
          temperature_2m_max?: number[];
          temperature_2m_min?: number[];
          precipitation_probability_max?: number[];
          precipitation_sum?: number[];
        };
      };

      const cur = wx.current ?? {};
      const daily = wx.daily ?? {};
      const curCode = Number(cur.weather_code ?? 0);
      const curMeta = mapWmoCodeToPt(curCode);
      const currentRainMm = Number(cur.precipitation ?? cur.rain ?? 0);

      const times = daily.time ?? [];
      const forecast = times.map((dateStr, idx) => {
        const code = Number(daily.weather_code?.[idx] ?? 0);
        const meta = mapWmoCodeToPt(code);
        return {
          date: dateStr,
          dayLabel: mapWeekdayShort(dateStr, idx),
          weatherCode: code,
          conditionLabel: meta.label,
          conditionType: meta.conditionType,
          tempMax: Math.round(Number(daily.temperature_2m_max?.[idx] ?? 26)),
          tempMin: Math.round(Number(daily.temperature_2m_min?.[idx] ?? 18)),
          rainProb: Math.round(Number(daily.precipitation_probability_max?.[idx] ?? 0)),
          rainMm: Math.round(Number(daily.precipitation_sum?.[idx] ?? 0) * 10) / 10,
        };
      });

      const todayForecast = forecast[0];
      const tomorrowForecast = forecast[1];
      const isRainingNow = currentRainMm >= 0.2 || curMeta.isRainy;
      const rainProbabilityToday = todayForecast?.rainProb ?? 0;
      const rainProbabilityTomorrow = tomorrowForecast?.rainProb ?? 0;
      const rainExpectedSoon =
        isRainingNow || rainProbabilityToday >= 55 || rainProbabilityTomorrow >= 60;

      res.json({
        city: resolvedCity,
        latitude,
        longitude,
        updatedAt: new Date().toISOString(),
        currentTemp: Math.round(Number(cur.temperature_2m ?? 25)),
        conditionLabel: curMeta.label,
        conditionType: curMeta.conditionType,
        airHumidity: Math.round(Number(cur.relative_humidity_2m ?? 60)),
        windSpeedKmh: Math.round(Number(cur.wind_speed_10m ?? 8)),
        currentRainMm: Math.round(currentRainMm * 10) / 10,
        todayMax: todayForecast?.tempMax ?? Math.round(Number(cur.temperature_2m ?? 25)),
        todayMin: todayForecast?.tempMin ?? Math.round(Number(cur.temperature_2m ?? 18)),
        rainProbabilityToday,
        rainProbabilityTomorrow,
        isRainingNow,
        rainExpectedSoon,
        forecast,
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Erro ao obter dados climáticos.',
      });
    }
  });

  // Health & Supabase connection status
  app.get('/api/supabase/status', async (_req: Request, res: Response) => {
    if (!supabase) {
      res.json({
        configured: false,
        connected: false,
        table: 'leituras',
        error: 'Variáveis SUPABASE_URL e SUPABASE_ANON_KEY não configuradas.',
      });
      return;
    }

    try {
      const { error } = await supabase.from('leituras').select('id').limit(1);
      if (error) {
        const rawDetails = `${error.message || ''} ${error.details || ''}`;
        const friendlyError = rawDetails.includes('ENOTFOUND')
          ? 'Projeto Supabase inacessível (verifique se o projeto não está pausado no painel do Supabase).'
          : error.message;

        res.json({
          configured: true,
          connected: false,
          table: 'leituras',
          error: friendlyError,
        });
        return;
      }

      res.json({
        configured: true,
        connected: true,
        table: 'leituras',
      });
    } catch (err) {
      res.json({
        configured: true,
        connected: false,
        table: 'leituras',
        error: err instanceof Error ? err.message : 'Erro desconhecido ao consultar Supabase.',
      });
    }
  });

  // Fetch modules from "modulos"
  app.get('/api/modules', async (_req: Request, res: Response) => {
    if (!supabase) {
      res.json({ configured: false, modules: [] });
      return;
    }

    try {
      const { data, error } = await supabase
        .from('modulos')
        .select('*')
        .order('id', { ascending: true });

      if (error) {
        res.status(500).json({ configured: true, modules: [], error: error.message });
        return;
      }

      const modules = (Array.isArray(data) ? data : []).map((row) =>
        normalizeModule(row as Record<string, unknown>)
      );
      res.json({ configured: true, modules });
    } catch (err) {
      res.status(500).json({
        configured: true,
        modules: [],
        error: err instanceof Error ? err.message : 'Erro ao buscar módulos.',
      });
    }
  });

  // Fetch soil moisture readings from "leituras" (supports range=24h|7d|30d & optional moduloId)
  app.get('/api/readings', async (req: Request, res: Response) => {
    if (!supabase) {
      res.json({ configured: false, readings: [] });
      return;
    }

    const limitParam = Number(req.query.limit) || 250;
    const limit = Math.max(1, Math.min(1000, limitParam));
    const moduloIdParam = req.query.moduloId ? Number(req.query.moduloId) : null;
    const rangeParam = String(req.query.range || '').trim();

    try {
      let query = supabase
        .from('leituras')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(limit);

      if (moduloIdParam !== null && !Number.isNaN(moduloIdParam)) {
        query = query.eq('modulo_id', moduloIdParam);
      }

      if (rangeParam === '24h' || rangeParam === '7d' || rangeParam === '30d') {
        const hours = rangeParam === '24h' ? 24 : rangeParam === '7d' ? 24 * 7 : 24 * 30;
        const sinceIso = new Date(Date.now() - hours * 60 * 60 * 1000).toISOString();
        query = query.gte('created_at', sinceIso);
      }

      const { data, error } = await query;

      if (error) {
        res.status(500).json({ configured: true, readings: [], error: error.message });
        return;
      }

      const rows = Array.isArray(data) ? data : [];
      const readings = rows.reverse().map((row) => normalizeReading(row as Record<string, unknown>));

      res.json({ configured: true, readings });
    } catch (err) {
      res.status(500).json({
        configured: true,
        readings: [],
        error: err instanceof Error ? err.message : 'Erro ao buscar leituras do Supabase.',
      });
    }
  });

  // Insert a new soil moisture reading into "leituras"
  app.post('/api/readings', async (req: Request, res: Response) => {
    const rawValue = req.body?.moisture ?? req.body?.umidade ?? req.body?.value;
    const moisture = Number(rawValue);

    if (Number.isNaN(moisture) || moisture < 0 || moisture > 100) {
      res.status(400).json({ error: 'Valor de umidade inválido (deve estar entre 0 e 100).' });
      return;
    }

    if (!supabase) {
      res.status(503).json({ configured: false, error: 'Supabase não configurado no servidor.' });
      return;
    }

    try {
      let moduloId = req.body?.moduloId ? Number(req.body.moduloId) : NaN;
      if (Number.isNaN(moduloId)) {
        const { data: firstMod } = await supabase
          .from('modulos')
          .select('id')
          .order('id', { ascending: true })
          .limit(1)
          .maybeSingle();
        moduloId = firstMod?.id ? Number(firstMod.id) : 1;
      }

      await ensureModuleInSupabase(moduloId);
      await updateModuleFields(moduloId, { ultima_comunicacao: new Date().toISOString() });

      const { data, error } = await supabase
        .from('leituras')
        .insert({
          modulo_id: moduloId,
          umidade: Math.round(moisture),
        })
        .select()
        .single();

      if (error) {
        res.status(500).json({ configured: true, error: error.message });
        return;
      }

      const normalized = normalizeReading(data as Record<string, unknown>);
      broadcastEvent('reading', normalized);

      res.status(201).json({ configured: true, reading: normalized });
    } catch (err) {
      res.status(500).json({
        configured: true,
        error: err instanceof Error ? err.message : 'Erro ao salvar leitura no Supabase.',
      });
    }
  });

  // Fetch recent commands from "comandos"
  app.get('/api/commands', async (req: Request, res: Response) => {
    if (!supabase) {
      res.json({ configured: false, commands: [] });
      return;
    }

    const moduloIdParam = req.query.moduloId ? Number(req.query.moduloId) : null;
    const limit = Math.max(1, Math.min(100, Number(req.query.limit) || 40));

    try {
      let query = supabase
        .from('comandos')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(limit);

      if (moduloIdParam !== null && !Number.isNaN(moduloIdParam)) {
        query = query.eq('modulo_id', moduloIdParam);
      }

      const { data, error } = await query;
      if (error) {
        res.status(500).json({ configured: true, commands: [], error: error.message });
        return;
      }

      const commands = (Array.isArray(data) ? data : []).map((row) =>
        normalizeCommand(row as Record<string, unknown>)
      );
      res.json({ configured: true, commands });
    } catch (err) {
      res.status(500).json({
        configured: true,
        commands: [],
        error: err instanceof Error ? err.message : 'Erro ao buscar comandos.',
      });
    }
  });

  // Enqueue command(s) into "comandos"
  // Supports scope='individual' (single moduloId) or scope='geral' (creates 1 row per registered module so the Gateway processes every node)
  app.post('/api/commands', async (req: Request, res: Response) => {
    const rawAcao = String(req.body?.acao || '').trim();
    const acao = normalizeActionName(rawAcao);
    const scope = req.body?.scope === 'geral' ? 'geral' : 'individual';
    const moduloId =
      req.body?.moduloId !== undefined && req.body?.moduloId !== null
        ? Number(req.body.moduloId)
        : null;
    const valorParametro =
      req.body?.valorParametro !== undefined && req.body?.valorParametro !== null
        ? Math.round(Number(req.body.valorParametro))
        : null;

    if (!acao) {
      res.status(400).json({ error: 'Campo "acao" é obrigatório.' });
      return;
    }

    if (acao === 'intervalo' && (valorParametro === null || Number.isNaN(valorParametro) || valorParametro < 1 || valorParametro > 1440)) {
      res.status(400).json({ error: 'Informe um intervalo válido entre 1 e 1440 minutos.' });
      return;
    }

    if (!supabase) {
      res.status(503).json({ configured: false, error: 'Supabase não configurado no servidor.' });
      return;
    }

    try {
      const payloads: Record<string, unknown>[] = [];

      if (acao === 'varredura') {
        payloads.push({ acao: 'varredura', status: 'pendente' });
      } else if (scope === 'geral' || moduloId === null) {
        // Gateway requires modulo_id > 0 for 'leitura' and 'intervalo', so create 1 command per registered module
        const { data: allMods, error: modsErr } = await supabase
          .from('modulos')
          .select('id')
          .order('id', { ascending: true });

        if (modsErr) {
          res.status(500).json({ configured: true, error: modsErr.message });
          return;
        }

        const modIds = (allMods ?? []).map((m) => Number(m.id)).filter((id) => id > 0);
        if (modIds.length === 0) {
          res.status(400).json({
            configured: true,
            error: 'Nenhum módulo cadastrado encontrado para comando geral. Execute uma varredura primeiro.',
          });
          return;
        }

        for (const id of modIds) {
          const item: Record<string, unknown> = {
            acao,
            modulo_id: id,
            status: 'pendente',
          };
          if (valorParametro !== null && !Number.isNaN(valorParametro)) {
            item.valor_parametro = valorParametro;
          }
          payloads.push(item);
        }
      } else {
        const item: Record<string, unknown> = {
          acao,
          modulo_id: moduloId,
          status: 'pendente',
        };
        if (valorParametro !== null && !Number.isNaN(valorParametro)) {
          item.valor_parametro = valorParametro;
        }
        payloads.push(item);
      }

      const { data, error } = await supabase
        .from('comandos')
        .insert(payloads)
        .select();

      if (error) {
        res.status(500).json({ configured: true, error: error.message });
        return;
      }

      const createdCommands = (Array.isArray(data) ? data : []).map((row) =>
        normalizeCommand(row as Record<string, unknown>)
      );

      for (const cmd of createdCommands) {
        broadcastEvent('command', cmd);
      }

      if (simState.running) {
        setTimeout(() => {
          processPendingCommandsFromSupabase();
        }, 550);
      }

      res.status(201).json({
        configured: true,
        command: createdCommands[0] ?? null,
        commands: createdCommands,
      });
    } catch (err) {
      res.status(500).json({
        configured: true,
        error: err instanceof Error ? err.message : 'Erro ao enviar comando para o Supabase.',
      });
    }
  });

  // ==========================================================================
  // ESP32 Simulator API Endpoints
  // ==========================================================================
  app.get('/api/simulator/status', (_req: Request, res: Response) => {
    res.json({ ...simState });
  });

  app.post('/api/simulator/start', (_req: Request, res: Response) => {
    if (!supabase) {
      res.status(503).json({ error: 'Configure o Supabase antes de ligar o ESP32 simulado.' });
      return;
    }
    startSimulator();
    res.json({ ...simState });
  });

  app.post('/api/simulator/stop', (_req: Request, res: Response) => {
    stopSimulator();
    res.json({ ...simState });
  });

  app.post('/api/simulator/scenario', (req: Request, res: Response) => {
    const scenario = String(req.body?.scenario || '');
    if (
      scenario === 'natural' ||
      scenario === 'dry' ||
      scenario === 'optimal' ||
      scenario === 'saturated'
    ) {
      simState.scenario = scenario;
      const labels: Record<SimulatorScenario, string> = {
        natural: 'Oscilação Natural',
        dry: 'Solo Seco (Déficit)',
        optimal: 'Capacidade de Campo (Ideal)',
        saturated: 'Solo Saturado (Pós-Chuva)',
      };
      addSimLog(`Cenário do sensor simulado alterado para: ${labels[scenario]}.`, 'info');
      broadcastEvent('simulator', { ...simState });
      res.json({ ...simState });
      return;
    }
    res.status(400).json({ error: 'Cenário inválido.' });
  });

  app.post('/api/simulator/trigger', async (req: Request, res: Response) => {
    if (!supabase) {
      res.status(503).json({ error: 'Supabase não configurado.' });
      return;
    }
    const moduloId = req.body?.moduloId ? Number(req.body.moduloId) : 1;
    await emitSimulatedReading(Number.isNaN(moduloId) ? 1 : moduloId, 'Envio direto do ESP32 simulado');
    res.json({ ...simState });
  });

  app.post('/api/simulator/add-module', async (_req: Request, res: Response) => {
    if (!supabase) {
      res.status(503).json({ error: 'Supabase não configurado.' });
      return;
    }
    const { data: mods } = await supabase.from('modulos').select('id').order('id', { ascending: false }).limit(1);
    const nextId = mods && mods.length > 0 ? Number(mods[0].id) + 1 : 1;
    await ensureModuleInSupabase(nextId);
    await emitSimulatedReading(nextId, 'Novo módulo pareado');
    res.json({ ...simState, addedModuleId: nextId });
  });

  // Real-time Server-Sent Events stream for browser clients
  app.get('/api/readings/stream', (req: Request, res: Response) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders();

    res.write(`event: connected\ndata: ${JSON.stringify({ configured: isSupabaseConfigured })}\n\n`);
    sseClients.add(res);

    const heartbeat = setInterval(() => {
      res.write(': heartbeat\n\n');
    }, 25000);

    req.on('close', () => {
      clearInterval(heartbeat);
      sseClients.delete(res);
    });
  });

  // Download self-contained single-file index.html
  app.get('/api/download-standalone', (_req: Request, res: Response) => {
    const standalonePath = path.resolve(__dirname, 'standalone', 'index.html');
    const distHtmlPath = path.resolve(__dirname, 'dist', 'index.html');
    const target = fs.existsSync(standalonePath)
      ? standalonePath
      : fs.existsSync(distHtmlPath)
        ? distHtmlPath
        : null;

    if (!target) {
      res.status(404).json({ error: 'Arquivo index.html único ainda não gerado.' });
      return;
    }

    res.setHeader('Content-Disposition', 'attachment; filename="agrolora-index.html"');
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.sendFile(target);
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Servidor rodando em http://0.0.0.0:${PORT}`);
    console.log(
      isSupabaseConfigured
        ? 'Supabase configurado (tabelas: leituras, modulos, comandos)'
        : 'Supabase aguardando configuracao (defina SUPABASE_URL e SUPABASE_ANON_KEY)'
    );
  });
}

startServer();
