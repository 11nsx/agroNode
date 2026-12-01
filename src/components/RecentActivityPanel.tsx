import React, { useMemo } from 'react';
import { ComandoRegistro, ModuloInfo, SoilMoistureReading } from '../types/soil';
import { isModuleOnline } from '../services/characterAdvisorService';
import { formatRelativeTimePt, getModuleLabel } from '../utils/formatters';

interface RecentActivityPanelProps {
  readings: SoilMoistureReading[];
  modules: ModuloInfo[];
  commands: ComandoRegistro[];
}

interface ActivityEntry {
  id: string;
  timestamp: Date;
  label: string;
  tone: 'default' | 'error' | 'success' | 'info';
}

export const RecentActivityPanel: React.FC<RecentActivityPanelProps> = ({
  readings,
  modules,
  commands,
}) => {
  const entries = useMemo(() => {
    const list: ActivityEntry[] = [];
    const nowMs = Date.now();

    // Latest readings (newest first)
    const recentReadings = [...readings].slice(-12).reverse();
    for (const r of recentReadings) {
      list.push({
        id: `read-${r.id}`,
        timestamp: r.timestamp,
        label: `Nova leitura: ${getModuleLabel(r.moduloId)} · ${r.value}%`,
        tone: r.value < 30 ? 'default' : 'success',
      });
    }

    // Registered modules
    for (const m of modules) {
      list.push({
        id: `mod-${m.id}`,
        timestamp: m.createdAt,
        label: `Módulo cadastrado: ${getModuleLabel(m.id)}`,
        tone: 'info',
      });

      if (!isModuleOnline(m, nowMs) && m.ultimaComunicacao) {
        list.push({
          id: `off-${m.id}`,
          timestamp: m.ultimaComunicacao,
          label: `Falha de comunicação: ${getModuleLabel(m.id)} sem sinal`,
          tone: 'error',
        });
      }
    }

    // Recent commands
    for (const c of commands.slice(0, 8)) {
      const target = c.moduloId ? getModuleLabel(c.moduloId) : 'Geral';
      const actionLabel =
        c.acao === 'leitura' || c.acao === 'solicitar_leitura'
          ? 'Leitura solicitada'
          : c.acao === 'intervalo' || c.acao === 'alterar_intervalo'
            ? `Intervalo (${c.valorParametro ?? '--'} min)`
            : c.acao === 'varredura'
              ? 'Varredura de nós'
              : c.acao;
      list.push({
        id: `cmd-${c.id}`,
        timestamp: c.createdAt,
        label: `Comando: ${actionLabel} · ${target} (${c.status})`,
        tone: c.status === 'erro' ? 'error' : 'info',
      });
    }

    return list
      .sort((a, b) => b.timestamp.getTime() - a.timestamp.getTime())
      .slice(0, 12);
  }, [readings, modules, commands]);

  const textTone = (tone: ActivityEntry['tone']) => {
    if (tone === 'error') return 'text-rose-400 font-medium';
    return 'text-slate-200';
  };

  return (
    <div className="rounded-xl bg-[#131a17] border border-[#222d27] p-4">
      <h3 className="text-sm font-semibold text-white mb-3">Atividade recente</h3>

      {entries.length === 0 ? (
        <div className="py-6 text-center text-xs text-slate-500">
          Sem eventos registrados ainda.
        </div>
      ) : (
        <div className="divide-y divide-[#1e2722]">
          {entries.map((item) => (
            <div
              key={item.id}
              className="py-2.5 flex items-center justify-between gap-4 text-xs"
            >
              <span className={`truncate ${textTone(item.tone)}`}>{item.label}</span>
              <span className="text-slate-400 shrink-0 tabular-nums">
                {formatRelativeTimePt(item.timestamp)}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
