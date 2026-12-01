import React from 'react';
import { ComandoRegistro, ModuloInfo, SoilMoistureReading } from '../types/soil';
import { isModuleOnline } from '../services/characterAdvisorService';
import { formatDateTimePt, formatRelativeTimePt, getModuleLabel } from '../utils/formatters';

interface KpiOverviewGridProps {
  modules: ModuloInfo[];
  latestByModule: Map<number, SoilMoistureReading>;
  latestGlobalReading: SoilMoistureReading | null;
  commands: ComandoRegistro[];
}

export const KpiOverviewGrid: React.FC<KpiOverviewGridProps> = ({
  modules,
  latestByModule,
  latestGlobalReading,
  commands,
}) => {
  const nowMs = Date.now();
  const totalModules = modules.length;
  const onlineModules = modules.filter((m) => isModuleOnline(m, nowMs));
  const offlineCount = Math.max(0, totalModules - onlineModules.length);

  // Average moisture using latest value of each registered module
  const latestMoistureValues: number[] = [];
  for (const mod of modules) {
    const r = latestByModule.get(mod.id);
    if (r) latestMoistureValues.push(r.value);
  }
  const avgMoisture =
    latestMoistureValues.length > 0
      ? Math.round(
          (latestMoistureValues.reduce((sum, val) => sum + val, 0) / latestMoistureValues.length) *
            10
        ) / 10
      : latestGlobalReading
        ? latestGlobalReading.value
        : null;

  // Average battery
  const batteryValues = modules
    .map((m) => m.bateriaAtual)
    .filter((b): b is number => b !== null && !Number.isNaN(b));
  const avgBattery =
    batteryValues.length > 0
      ? Math.round(batteryValues.reduce((sum, b) => sum + b, 0) / batteryValues.length)
      : null;

  // Most recent communication timestamp across modules
  let latestCommDate: Date | null = null;
  for (const mod of modules) {
    if (mod.ultimaComunicacao) {
      if (!latestCommDate || mod.ultimaComunicacao.getTime() > latestCommDate.getTime()) {
        latestCommDate = mod.ultimaComunicacao;
      }
    }
  }

  const pendingCommandsCount = commands.filter(
    (c) => c.status === 'pendente' || c.status === 'processando'
  ).length;

  const moistureTone =
    avgMoisture === null
      ? 'text-white'
      : avgMoisture < 30
        ? 'text-amber-400'
        : avgMoisture > 70
          ? 'text-sky-400'
          : 'text-emerald-400';

  return (
    <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
      {/* 1. Módulos cadastrados */}
      <div className="rounded-xl bg-[#131a17] border border-[#222d27] p-4 flex flex-col justify-between min-h-[104px]">
        <div className="text-xs font-medium text-slate-400">Módulos cadastrados</div>
        <div className="text-2xl font-bold tabular-nums text-white mt-2">{totalModules}</div>
      </div>

      {/* 2. Conectados */}
      <div className="rounded-xl bg-[#131a17] border border-[#222d27] p-4 flex flex-col justify-between min-h-[104px]">
        <div className="text-xs font-medium text-slate-400">Conectados</div>
        <div
          className={`text-2xl font-bold tabular-nums mt-2 ${
            onlineModules.length > 0 ? 'text-emerald-400' : 'text-white'
          }`}
        >
          {onlineModules.length}
        </div>
      </div>

      {/* 3. Sem comunicação recente */}
      <div className="rounded-xl bg-[#131a17] border border-[#222d27] p-4 flex flex-col justify-between min-h-[104px]">
        <div className="text-xs font-medium text-slate-400">Sem comunicação recente</div>
        <div
          className={`text-2xl font-bold tabular-nums mt-2 ${
            offlineCount > 0 ? 'text-rose-400' : 'text-white'
          }`}
        >
          {offlineCount}
        </div>
      </div>

      {/* 4. Umidade média */}
      <div className="rounded-xl bg-[#131a17] border border-[#222d27] p-4 flex flex-col justify-between min-h-[104px]">
        <div className="text-xs font-medium text-slate-400">Umidade média</div>
        <div className="mt-2">
          <div className={`text-2xl font-bold tabular-nums ${moistureTone}`}>
            {avgMoisture !== null ? `${avgMoisture}%` : '—'}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">último valor de cada módulo</div>
        </div>
      </div>

      {/* 5. Bateria média */}
      <div className="rounded-xl bg-[#131a17] border border-[#222d27] p-4 flex flex-col justify-between min-h-[104px]">
        <div className="text-xs font-medium text-slate-400">Bateria média</div>
        <div className="text-2xl font-bold tabular-nums text-white mt-2">
          {avgBattery !== null ? `${avgBattery}%` : '—'}
        </div>
      </div>

      {/* 6. Última comunicação */}
      <div className="rounded-xl bg-[#131a17] border border-[#222d27] p-4 flex flex-col justify-between min-h-[104px]">
        <div className="text-xs font-medium text-slate-400">Última comunicação</div>
        <div className="mt-2">
          <div className="text-xl font-bold tabular-nums text-white">
            {formatRelativeTimePt(latestCommDate)}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5 truncate">
            {latestCommDate ? `${formatDateTimePt(latestCommDate)} (via Gateway)` : 'Aguardando sinal'}
          </div>
        </div>
      </div>

      {/* 7. Última leitura */}
      <div className="rounded-xl bg-[#131a17] border border-[#222d27] p-4 flex flex-col justify-between min-h-[104px]">
        <div className="text-xs font-medium text-slate-400">Última leitura</div>
        <div className="mt-2">
          <div className="text-2xl font-bold tabular-nums text-white">
            {latestGlobalReading ? `${latestGlobalReading.value}%` : '—'}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5 truncate">
            {latestGlobalReading
              ? `${getModuleLabel(latestGlobalReading.moduloId)} · ${formatDateTimePt(
                  latestGlobalReading.timestamp
                )}`
              : 'Sem leituras'}
          </div>
        </div>
      </div>

      {/* 8. Comandos pendentes */}
      <div className="rounded-xl bg-[#131a17] border border-[#222d27] p-4 flex flex-col justify-between min-h-[104px]">
        <div className="text-xs font-medium text-slate-400">Comandos pendentes</div>
        <div
          className={`text-2xl font-bold tabular-nums mt-2 ${
            pendingCommandsCount > 0 ? 'text-amber-400' : 'text-white'
          }`}
        >
          {pendingCommandsCount}
        </div>
      </div>
    </div>
  );
};
