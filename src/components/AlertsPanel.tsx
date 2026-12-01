import React from 'react';
import { ModuloInfo, SoilMoistureReading, WeatherData } from '../types/soil';
import { isModuleOnline } from '../services/characterAdvisorService';
import { formatRelativeTimePt, getModuleLabel } from '../utils/formatters';

interface AlertsPanelProps {
  modules: ModuloInfo[];
  latestByModule: Map<number, SoilMoistureReading>;
  weather: WeatherData | null;
}

interface AlertItem {
  id: string;
  severity: 'critical' | 'warning' | 'info';
  title: string;
  subtitle: string;
}

export const AlertsPanel: React.FC<AlertsPanelProps> = ({
  modules,
  latestByModule,
  weather,
}) => {
  const nowMs = Date.now();
  const alerts: AlertItem[] = [];

  for (const mod of modules) {
    const label = getModuleLabel(mod.id);
    if (!isModuleOnline(mod, nowMs)) {
      alerts.push({
        id: `offline-${mod.id}`,
        severity: 'critical',
        title: `${label} sem comunicação`,
        subtitle: mod.ultimaComunicacao
          ? `Último sinal ${formatRelativeTimePt(mod.ultimaComunicacao)}.`
          : 'Aguardando primeiro pacote do nó.',
      });
    }

    const latest = latestByModule.get(mod.id);
    if (latest) {
      if (latest.value < 30) {
        alerts.push({
          id: `dry-${mod.id}`,
          severity: 'warning',
          title: `${label} está seco`,
          subtitle: weather?.rainExpectedSoon
            ? `Umidade em ${latest.value}%, mas chuva prevista (${weather.rainProbabilityToday}% hoje).`
            : `Umidade em ${latest.value}%, abaixo de 30%. Irrigação recomendada.`,
        });
      } else if (latest.value > 70) {
        alerts.push({
          id: `sat-${mod.id}`,
          severity: 'info',
          title: `${label} saturado`,
          subtitle: `Umidade em ${latest.value}%, acima de 70%. Manter irrigação suspensa.`,
        });
      }
    }

    if (mod.bateriaAtual !== null && mod.bateriaAtual < 25) {
      alerts.push({
        id: `bat-${mod.id}`,
        severity: 'warning',
        title: `${label} com bateria baixa`,
        subtitle: `Nível atual em ${mod.bateriaAtual}%. Considere recarregar.`,
      });
    }
  }

  if (weather?.isRainingNow) {
    alerts.unshift({
      id: 'weather-rain-now',
      severity: 'info',
      title: `Chuva ativa em ${weather.city}`,
      subtitle: `Precipitação de ${weather.currentRainMm} mm · Irrigação automaticamente desaconselhada.`,
    });
  }

  const dotClass = (sev: AlertItem['severity']) => {
    if (sev === 'critical') return 'bg-rose-500';
    if (sev === 'warning') return 'bg-amber-400';
    return 'bg-sky-400';
  };

  return (
    <div className="rounded-xl bg-[#131a17] border border-[#222d27] p-4">
      <div className="flex items-center justify-between mb-3">
        <h3 className="text-sm font-semibold text-white">Central de alertas</h3>
        <span className="text-xs text-slate-400 tabular-nums">{alerts.length}</span>
      </div>

      {alerts.length === 0 ? (
        <div className="py-5 text-center text-xs text-emerald-300/80">
          Nenhum alerta ativo no momento. Operação normal.
        </div>
      ) : (
        <div className="space-y-3 max-h-64 overflow-y-auto pr-1">
          {alerts.map((alert) => (
            <div key={alert.id} className="flex items-start gap-2.5">
              <span className={`w-2 h-2 rounded-full mt-1.5 shrink-0 ${dotClass(alert.severity)}`} />
              <div className="min-w-0">
                <div className="text-xs font-semibold text-slate-100">{alert.title}</div>
                <div className="text-[11px] text-slate-400 mt-0.5 leading-snug">
                  {alert.subtitle}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
