import React from 'react';
import { RefreshCw, Clock } from 'lucide-react';
import { ModuloInfo, SoilMoistureReading } from '../types/soil';
import { isModuleOnline } from '../services/characterAdvisorService';
import { formatDateTimePt, formatRelativeTimePt, getModuleLabel } from '../utils/formatters';

interface ModulesPanelProps {
  modules: ModuloInfo[];
  latestByModule: Map<number, SoilMoistureReading>;
  compact?: boolean;
  onRequestReading?: (moduloId: number) => void;
  onUpdateInterval?: (moduloId: number, minutos: number) => void;
  busyKey?: string | null;
}

export const ModulesPanel: React.FC<ModulesPanelProps> = ({
  modules,
  latestByModule,
  compact = false,
  onRequestReading,
  onUpdateInterval,
  busyKey,
}) => {
  const nowMs = Date.now();

  return (
    <div className="space-y-3">
      <div>
        <h3 className="text-sm font-semibold text-white">Módulos</h3>
        <p className="text-xs text-slate-400 mt-0.5">
          Nós de sensoriamento cadastrados no Gateway ({modules.length})
        </p>
      </div>

      {modules.length === 0 ? (
        <div className="rounded-xl bg-[#131a17] border border-[#222d27] p-6 text-center text-xs text-slate-400">
          Nenhum módulo cadastrado no Supabase ainda. Execute uma Varredura na Central de Controle ou ligue o ESP32 Simulado.
        </div>
      ) : (
        <div
          className={
            compact
              ? 'space-y-3'
              : 'grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4'
          }
        >
          {modules.map((mod) => {
            const online = isModuleOnline(mod, nowMs);
            const latest = latestByModule.get(mod.id);
            const battery = mod.bateriaAtual;
            const moistureVal = latest?.value ?? null;
            const readingBusy = busyKey === `leitura-${mod.id}`;

            return (
              <div
                key={mod.id}
                className="rounded-xl bg-[#131a17] border border-[#222d27] p-4 flex flex-col justify-between gap-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-sm font-semibold text-white">
                      {getModuleLabel(mod.id)}
                    </div>
                    <div className="text-[11px] text-slate-400">Módulo ID {mod.id}</div>
                  </div>
                  <span
                    className={`inline-flex items-center gap-1.5 text-[11px] font-semibold px-2.5 py-0.5 rounded-md border ${
                      online
                        ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30'
                        : 'bg-rose-500/10 text-rose-300 border-rose-500/30'
                    }`}
                  >
                    <span
                      className={`w-1.5 h-1.5 rounded-full ${
                        online ? 'bg-emerald-400' : 'bg-rose-400'
                      }`}
                    />
                    {online ? 'Online' : 'Offline'}
                  </span>
                </div>

                <div>
                  <div className="flex items-baseline gap-2">
                    <span className="text-3xl font-bold tabular-nums text-white">
                      {moistureVal !== null ? `${moistureVal}%` : '—'}
                    </span>
                    <span className="text-xs text-slate-400">
                      última umidade · {latest ? formatRelativeTimePt(latest.timestamp) : '—'}
                    </span>
                  </div>

                  {/* Battery progress bar */}
                  <div className="mt-3">
                    <div className="flex items-center justify-between text-[11px] text-slate-400 mb-1">
                      <span>Bateria</span>
                      <span className="tabular-nums text-slate-300">
                        {battery !== null ? `${battery}%` : '—'}
                      </span>
                    </div>
                    <div className="h-1.5 rounded-full bg-[#1e2723] overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all ${
                          battery === null
                            ? 'bg-slate-700 w-0'
                            : battery < 25
                              ? 'bg-rose-500'
                              : battery < 50
                                ? 'bg-amber-400'
                                : 'bg-emerald-500'
                        }`}
                        style={{ width: `${battery ?? 0}%` }}
                      />
                    </div>
                  </div>
                </div>

                <div className="pt-2 border-t border-[#1d2621] text-[11px] text-slate-400 space-y-1">
                  <div className="flex items-center justify-between">
                    <span>Intervalo: {mod.intervaloMinutos} min</span>
                    {!compact && onUpdateInterval && (
                      <div className="flex items-center gap-1">
                        {[5, 10, 30].map((min) => (
                          <button
                            key={min}
                            type="button"
                            onClick={() => onUpdateInterval(mod.id, min)}
                            disabled={busyKey === `intervalo-${mod.id}`}
                            className={`px-1.5 py-0.5 rounded border text-[10px] tabular-nums transition-colors ${
                              mod.intervaloMinutos === min
                                ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300'
                                : 'border-[#27332d] text-slate-400 hover:text-white'
                            }`}
                          >
                            {min}m
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                  <div className="truncate">
                    Última comunicação: {formatDateTimePt(mod.ultimaComunicacao)}
                  </div>
                </div>

                {!compact && onRequestReading && (
                  <div className="flex items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => onRequestReading(mod.id)}
                      disabled={readingBusy}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1a2922] hover:bg-[#22372d] border border-[#2c4237] text-xs font-medium text-emerald-200 transition-colors disabled:opacity-50"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${readingBusy ? 'animate-spin' : ''}`} />
                      {readingBusy ? 'Enviando...' : 'Solicitar leitura'}
                    </button>
                    {onUpdateInterval && (
                      <button
                        type="button"
                        onClick={() => {
                          const next = mod.intervaloMinutos === 10 ? 30 : 10;
                          onUpdateInterval(mod.id, next);
                        }}
                        disabled={busyKey === `intervalo-${mod.id}`}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#141c19] hover:bg-[#1d2723] border border-[#26322c] text-xs text-slate-300 transition-colors"
                        title={`Alternar intervalo para ${mod.intervaloMinutos === 10 ? 30 : 10} min`}
                      >
                        <Clock className="w-3.5 h-3.5 text-slate-400" />
                        {mod.intervaloMinutos === 10 ? '30m' : '10m'}
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
