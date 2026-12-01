import React, { useState } from 'react';
import {
  Radio,
  RefreshCw,
  Clock,
  Power,
  PlusCircle,
  Send,
  Usb,
  Terminal,
  CheckCircle2,
  AlertCircle,
} from 'lucide-react';
import {
  ModuloInfo,
  SerialConnectionStatus,
  SimulatorScenario,
  SimulatorStatusInfo,
} from '../types/soil';
import { getModuleLabel } from '../utils/formatters';

interface ControlCenterViewProps {
  modules: ModuloInfo[];
  onDispatchCommand: (payload: {
    scope: 'geral' | 'individual';
    moduloId?: number | null;
    acao: 'varredura' | 'leitura' | 'intervalo';
    valorParametro?: number | null;
  }) => Promise<{ ok: boolean; message: string }>;
  simulatorStatus: SimulatorStatusInfo;
  onStartSimulator: () => void;
  onStopSimulator: () => void;
  onChangeScenario: (scenario: SimulatorScenario) => void;
  onTriggerSimulatorReading: (moduloId: number) => void;
  onAddSimulatedModule: () => void;
  serialStatus: SerialConnectionStatus;
  onConnectSerial: () => void;
  onDisconnectSerial: () => void;
  onOpenSerialDrawer: () => void;
}

const INTERVAL_PRESETS = [1, 5, 10, 15, 30, 60];

export const ControlCenterView: React.FC<ControlCenterViewProps> = ({
  modules,
  onDispatchCommand,
  simulatorStatus,
  onStartSimulator,
  onStopSimulator,
  onChangeScenario,
  onTriggerSimulatorReading,
  onAddSimulatedModule,
  serialStatus,
  onConnectSerial,
  onDisconnectSerial,
  onOpenSerialDrawer,
}) => {
  const [scope, setScope] = useState<'geral' | 'individual'>('geral');
  const [selectedModuloId, setSelectedModuloId] = useState<number>(
    modules[0]?.id ?? 1
  );
  const [intervalMinutes, setIntervalMinutes] = useState<number>(10);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(
    null
  );

  const effectiveModuleId =
    modules.some((m) => m.id === selectedModuloId)
      ? selectedModuloId
      : modules[0]?.id ?? 1;

  const runCommand = async (
    acao: 'varredura' | 'leitura' | 'intervalo',
    valorParametro?: number
  ) => {
    setBusyAction(acao);
    setFeedback(null);
    const res = await onDispatchCommand({
      scope: acao === 'varredura' ? 'geral' : scope,
      moduloId: scope === 'individual' ? effectiveModuleId : null,
      acao,
      valorParametro: valorParametro ?? null,
    });
    setFeedback({ ok: res.ok, text: res.message });
    setBusyAction(null);
  };

  const scenarios: Array<{ id: SimulatorScenario; label: string }> = [
    { id: 'natural', label: 'Oscilação Natural' },
    { id: 'dry', label: 'Solo Seco (<30%)' },
    { id: 'optimal', label: 'Ideal (45–60%)' },
    { id: 'saturated', label: 'Saturado (>75%)' },
  ];

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-xl font-bold text-white">Central de controle</h2>
        <p className="text-xs text-slate-400 mt-0.5">
          Envie comandos gerais ou individuais para a fila do Supabase e gerencie o ESP32 simulado
        </p>
      </div>

      {feedback && (
        <div
          className={`rounded-xl border px-4 py-3 text-xs flex items-center gap-2 ${
            feedback.ok
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-200'
              : 'bg-rose-500/10 border-rose-500/30 text-rose-200'
          }`}
        >
          {feedback.ok ? (
            <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-400" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0 text-rose-400" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* Remote Supabase Commands Card */}
      <div className="rounded-xl bg-[#131a17] border border-[#222d27] p-5 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h3 className="text-sm font-semibold text-white">
              Comandos Remotos via Gateway (LoRa / BLE)
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              Escolha entre aplicar a todos os nós cadastrados ou a um módulo específico
            </p>
          </div>

          {/* Scope Toggle: Geral vs Individual */}
          <div className="inline-flex rounded-lg bg-[#0d1210] border border-[#24312a] p-1">
            <button
              type="button"
              onClick={() => setScope('geral')}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                scope === 'geral'
                  ? 'bg-emerald-600 text-white'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              Geral (Todos os módulos)
            </button>
            <button
              type="button"
              onClick={() => setScope('individual')}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                scope === 'individual'
                  ? 'bg-emerald-600 text-white'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              Individual
            </button>
          </div>
        </div>

        {/* Target Module Picker when Individual */}
        {scope === 'individual' && (
          <div className="flex flex-wrap items-center gap-3 bg-[#0e1411] border border-[#1f2b25] rounded-lg p-3">
            <label htmlFor="target-mod-select" className="text-xs font-medium text-slate-300">
              Módulo de destino:
            </label>
            <select
              id="target-mod-select"
              value={effectiveModuleId}
              onChange={(e) => setSelectedModuloId(Number(e.target.value))}
              className="bg-[#131a17] border border-[#293830] rounded-lg px-3 py-1.5 text-xs font-medium text-white focus:outline-none focus:border-emerald-500"
            >
              {modules.length > 0 ? (
                modules.map((m) => (
                  <option key={m.id} value={m.id}>
                    {getModuleLabel(m.id)} (Intervalo atual: {m.intervaloMinutos} min)
                  </option>
                ))
              ) : (
                <option value={1}>Setor #1</option>
              )}
            </select>
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {/* Action 1: Solicitar leitura atual */}
          <div className="rounded-xl bg-[#0e1512] border border-[#202d26] p-4 flex flex-col justify-between gap-3">
            <div>
              <div className="flex items-center gap-2 text-sm font-semibold text-white">
                <RefreshCw className="w-4 h-4 text-sky-400" />
                Solicitar leitura atual
              </div>
              <p className="text-xs text-slate-400 mt-1">
                {scope === 'geral'
                  ? `Envia comando 'leitura' para todos os ${modules.length} módulo(s).`
                  : `Envia comando 'leitura' exclusivamente para ${getModuleLabel(effectiveModuleId)}.`}
              </p>
            </div>
            <button
              type="button"
              onClick={() => runCommand('leitura')}
              disabled={busyAction !== null}
              className="w-full py-2 px-3 rounded-lg bg-sky-600 hover:bg-sky-500 text-xs font-semibold text-white transition-colors disabled:opacity-50"
            >
              {busyAction === 'leitura'
                ? 'Enfileirando...'
                : scope === 'geral'
                  ? 'Ler Todos os Módulos'
                  : `Ler ${getModuleLabel(effectiveModuleId)}`}
            </button>
          </div>

          {/* Action 2: Alterar intervalo de leitura */}
          <div className="rounded-xl bg-[#0e1512] border border-[#202d26] p-4 flex flex-col justify-between gap-3">
            <div>
              <div className="flex items-center gap-2 text-sm font-semibold text-white">
                <Clock className="w-4 h-4 text-emerald-400" />
                Alterar intervalo (min)
              </div>
              <div className="flex flex-wrap gap-1.5 mt-2.5">
                {INTERVAL_PRESETS.map((val) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => setIntervalMinutes(val)}
                    className={`px-2 py-1 rounded text-[11px] font-medium tabular-nums border transition-colors ${
                      intervalMinutes === val
                        ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200'
                        : 'bg-[#141d19] border-[#26352d] text-slate-400 hover:text-white'
                    }`}
                  >
                    {val}m
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-2 mt-2">
                <input
                  type="number"
                  min={1}
                  max={1440}
                  value={intervalMinutes}
                  onChange={(e) => setIntervalMinutes(Math.max(1, Math.min(1440, Number(e.target.value) || 1)))}
                  className="w-24 bg-[#141d19] border border-[#26352d] rounded-md px-2.5 py-1 text-xs text-white tabular-nums focus:outline-none focus:border-emerald-500"
                />
                <span className="text-[11px] text-slate-400">minutos (1–1440)</span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => runCommand('intervalo', intervalMinutes)}
              disabled={busyAction !== null}
              className="w-full py-2 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold text-white transition-colors disabled:opacity-50"
            >
              {busyAction === 'intervalo'
                ? 'Enviando...'
                : scope === 'geral'
                  ? `Aplicar ${intervalMinutes} min (Geral)`
                  : `Aplicar ${intervalMinutes} min (${getModuleLabel(effectiveModuleId)})`}
            </button>
          </div>

          {/* Action 3: Varredura de pareamento */}
          <div className="rounded-xl bg-[#0e1512] border border-[#202d26] p-4 flex flex-col justify-between gap-3">
            <div>
              <div className="flex items-center gap-2 text-sm font-semibold text-white">
                <Radio className="w-4 h-4 text-amber-400" />
                Varredura de pareamento
              </div>
              <p className="text-xs text-slate-400 mt-1">
                Coloca o Gateway em janela de pareamento (2 min) para cadastrar novos nós LoRa ou BLE.
              </p>
            </div>
            <button
              type="button"
              onClick={() => runCommand('varredura')}
              disabled={busyAction !== null}
              className="w-full py-2 px-3 rounded-lg bg-amber-600 hover:bg-amber-500 text-xs font-semibold text-white transition-colors disabled:opacity-50"
            >
              {busyAction === 'varredura' ? 'Ativando...' : 'Iniciar Varredura'}
            </button>
          </div>
        </div>
      </div>

      {/* Simulated ESP32 Gateway Engine + USB Serial Bridge */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 rounded-xl bg-[#131a17] border border-[#222d27] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-white">
                ESP32 Gateway Simulado (Sincronizado com Supabase)
              </h3>
              <p className="text-xs text-slate-400 mt-0.5">
                Lê comandos pendentes no Supabase e envia leituras reais para os módulos
              </p>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onAddSimulatedModule}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1a2420] hover:bg-[#22302a] border border-[#2c3b34] text-xs font-medium text-slate-200 transition-colors"
              >
                <PlusCircle className="w-3.5 h-3.5 text-emerald-400" />
                + Módulo
              </button>

              <button
                type="button"
                onClick={simulatorStatus.running ? onStopSimulator : onStartSimulator}
                className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                  simulatorStatus.running
                    ? 'bg-rose-600 hover:bg-rose-500 text-white'
                    : 'bg-emerald-600 hover:bg-emerald-500 text-white'
                }`}
              >
                <Power className="w-3.5 h-3.5" />
                {simulatorStatus.running ? 'Desligar Simulador' : 'Ligar Simulador'}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {scenarios.map((sc) => (
              <button
                key={sc.id}
                type="button"
                onClick={() => onChangeScenario(sc.id)}
                className={`px-3 py-2 rounded-lg text-xs font-medium border transition-colors text-left ${
                  simulatorStatus.scenario === sc.id
                    ? 'bg-emerald-500/15 border-emerald-400/50 text-emerald-200'
                    : 'bg-[#0e1411] border-[#202c26] text-slate-400 hover:text-white'
                }`}
              >
                {sc.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <div className="flex items-center gap-4 text-xs text-slate-400 tabular-nums">
              <span>
                Status:{' '}
                <strong className={simulatorStatus.running ? 'text-emerald-400' : 'text-slate-300'}>
                  {simulatorStatus.running ? 'Ativo' : 'Parado'}
                </strong>
              </span>
              <span>
                Leituras enviadas: <strong className="text-white">{simulatorStatus.sentReadingsCount}</strong>
              </span>
              <span>
                Comandos atendidos:{' '}
                <strong className="text-white">{simulatorStatus.processedCommandsCount}</strong>
              </span>
            </div>

            <button
              type="button"
              onClick={() => onTriggerSimulatorReading(effectiveModuleId)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#192520] hover:bg-[#22332c] border border-[#2b3c34] text-xs font-medium text-emerald-200 transition-colors"
            >
              <Send className="w-3.5 h-3.5" />
              Enviar Leitura Agora ({getModuleLabel(effectiveModuleId)})
            </button>
          </div>

          {/* Simulator Event Log */}
          <div className="rounded-lg bg-[#0a0f0d] border border-[#1d2722] p-3 max-h-40 overflow-y-auto space-y-1 font-mono text-[11px]">
            {simulatorStatus.logs.length === 0 ? (
              <div className="text-slate-500">
                Ligue o simulador para acompanhar a comunicação com o Supabase.
              </div>
            ) : (
              simulatorStatus.logs.map((entry) => (
                <div
                  key={entry.id}
                  className={
                    entry.level === 'error'
                      ? 'text-rose-400'
                      : entry.level === 'success'
                        ? 'text-emerald-300'
                        : 'text-slate-300'
                  }
                >
                  <span className="text-slate-500">[{entry.timestamp}]</span> {entry.message}
                </div>
              ))
            )}
          </div>
        </div>

        {/* USB Serial Connection Card */}
        <div className="rounded-xl bg-[#131a17] border border-[#222d27] p-5 flex flex-col justify-between gap-4">
          <div>
            <h3 className="text-sm font-semibold text-white">ESP32 via Cabo USB</h3>
            <p className="text-xs text-slate-400 mt-1 leading-relaxed">
              Caso conecte um ESP32 físico pela porta USB, as leituras são gravadas automaticamente no Supabase.
            </p>
            <div className="mt-3 text-xs text-slate-300">
              Estado:{' '}
              <span
                className={
                  serialStatus === 'connected'
                    ? 'text-emerald-400 font-semibold'
                    : serialStatus === 'error'
                      ? 'text-rose-400 font-semibold'
                      : 'text-slate-400'
                }
              >
                {serialStatus === 'connected'
                  ? 'Conectado (115200 baud)'
                  : serialStatus === 'connecting'
                    ? 'Conectando...'
                    : serialStatus === 'error'
                      ? 'Erro na porta'
                      : 'Desconectado'}
              </span>
            </div>
          </div>

          <div className="space-y-2">
            {serialStatus === 'connected' ? (
              <button
                type="button"
                onClick={onDisconnectSerial}
                className="w-full py-2 px-3 rounded-lg bg-rose-600 hover:bg-rose-500 text-xs font-semibold text-white flex items-center justify-center gap-1.5"
              >
                <Usb className="w-3.5 h-3.5" />
                Desconectar USB
              </button>
            ) : (
              <button
                type="button"
                onClick={onConnectSerial}
                className="w-full py-2 px-3 rounded-lg bg-[#1a2922] hover:bg-[#23372d] border border-[#2e4539] text-xs font-semibold text-emerald-200 flex items-center justify-center gap-1.5"
              >
                <Usb className="w-3.5 h-3.5" />
                Conectar ESP32 (USB)
              </button>
            )}

            <button
              type="button"
              onClick={onOpenSerialDrawer}
              className="w-full py-2 px-3 rounded-lg bg-[#0d1411] hover:bg-[#151f1a] border border-[#222d27] text-xs font-medium text-slate-300 flex items-center justify-center gap-1.5"
            >
              <Terminal className="w-3.5 h-3.5" />
              Abrir Monitor Serial / Envio Manual
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
