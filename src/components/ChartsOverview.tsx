import React, { useMemo } from 'react';
import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  BarElement,
  PointElement,
  LineElement,
  Filler,
  Tooltip,
  type ChartOptions,
  type Plugin,
} from 'chart.js';
import { Bar, Line } from 'react-chartjs-2';
import { HistoryRange, ModuloInfo, SoilMoistureReading } from '../types/soil';
import { getModuleLabel } from '../utils/formatters';

ChartJS.register(
  CategoryScale,
  LinearScale,
  BarElement,
  PointElement,
  LineElement,
  Filler,
  Tooltip
);

const thresholdLinesPlugin: Plugin<'line'> = {
  id: 'agroloraThresholdLines',
  beforeDatasetsDraw(chart) {
    const { ctx, chartArea, scales } = chart;
    if (!chartArea || !scales.y) return;

    const drawDashed = (val: number, color: string) => {
      const yPos = scales.y.getPixelForValue(val);
      if (yPos < chartArea.top || yPos > chartArea.bottom) return;
      ctx.save();
      ctx.beginPath();
      ctx.setLineDash([5, 5]);
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.25;
      ctx.moveTo(chartArea.left, yPos);
      ctx.lineTo(chartArea.right, yPos);
      ctx.stroke();
      ctx.restore();
    };

    drawDashed(30, 'rgba(245, 158, 11, 0.55)');
    drawDashed(70, 'rgba(56, 189, 248, 0.55)');
  },
};

interface ChartsOverviewProps {
  modules: ModuloInfo[];
  latestByModule: Map<number, SoilMoistureReading>;
  historyReadings: SoilMoistureReading[];
  historyRange: HistoryRange;
  onChangeRange: (range: HistoryRange) => void;
  historyModuleId: number | null;
  onChangeHistoryModule: (id: number | null) => void;
  showBarCharts?: boolean;
}

export const ChartsOverview: React.FC<ChartsOverviewProps> = ({
  modules,
  latestByModule,
  historyReadings,
  historyRange,
  onChangeRange,
  historyModuleId,
  onChangeHistoryModule,
  showBarCharts = true,
}) => {
  // 1. Moisture Bar Chart Data (dynamic N modules)
  const moistureBarData = useMemo(() => {
    const labels = modules.map((m) => getModuleLabel(m.id));
    const values = modules.map((m) => latestByModule.get(m.id)?.value ?? 0);
    const colors = values.map((v) =>
      v < 30 ? '#f59e0b' : v > 70 ? '#38bdf8' : '#10b981'
    );

    return {
      labels,
      datasets: [
        {
          label: 'Umidade (%)',
          data: values,
          backgroundColor: colors,
          borderRadius: 6,
          maxBarThickness: 48,
        },
      ],
    };
  }, [modules, latestByModule]);

  // 2. Battery Bar Chart Data (dynamic N modules)
  const batteryBarData = useMemo(() => {
    const labels = modules.map((m) => getModuleLabel(m.id));
    const values = modules.map((m) => m.bateriaAtual ?? 0);
    const colors = values.map((v) =>
      v <= 0 ? 'rgba(148,163,184,0.2)' : v < 25 ? '#f43f5e' : v < 50 ? '#f59e0b' : '#10b981'
    );

    return {
      labels,
      datasets: [
        {
          label: 'Bateria (%)',
          data: values,
          backgroundColor: colors,
          borderRadius: 6,
          maxBarThickness: 48,
        },
      ],
    };
  }, [modules]);

  const barOptions: ChartOptions<'bar'> = {
    responsive: true,
    maintainAspectRatio: false,
    plugins: {
      legend: { display: false },
      tooltip: {
        backgroundColor: '#0c1411',
        borderColor: '#25352d',
        borderWidth: 1,
        titleColor: '#e2e8f0',
        bodyColor: '#ffffff',
        callbacks: {
          label: (ctx) => `${ctx.parsed.y ?? 0}%`,
        },
      },
    },
    scales: {
      x: {
        grid: { display: false },
        ticks: { color: '#94a3b8', font: { size: 11 } },
      },
      y: {
        min: 0,
        max: 100,
        grid: { color: 'rgba(255,255,255,0.06)' },
        ticks: {
          stepSize: 10,
          color: '#64748b',
          font: { size: 10 },
        },
      },
    },
  };

  // 3. History Line Chart Data
  const filteredHistory = useMemo(() => {
    const now = Date.now();
    const hours = historyRange === '24h' ? 24 : historyRange === '7d' ? 24 * 7 : 24 * 30;
    const cutoff = now - hours * 60 * 60 * 1000;

    return historyReadings.filter((r) => {
      if (historyModuleId !== null && r.moduloId !== historyModuleId) return false;
      return r.timestamp.getTime() >= cutoff;
    });
  }, [historyReadings, historyModuleId, historyRange]);

  const lineStats = useMemo(() => {
    if (filteredHistory.length === 0) {
      return { min: null, avg: null, max: null };
    }
    let min = filteredHistory[0].value;
    let max = filteredHistory[0].value;
    let sum = 0;
    for (const r of filteredHistory) {
      if (r.value < min) min = r.value;
      if (r.value > max) max = r.value;
      sum += r.value;
    }
    return {
      min: Math.round(min),
      avg: Math.round(sum / filteredHistory.length),
      max: Math.round(max),
    };
  }, [filteredHistory]);

  const lineData = useMemo(() => {
    return {
      labels: filteredHistory.map((r) =>
        historyRange === '24h'
          ? r.timestamp.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
          : r.timestamp.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })
      ),
      datasets: [
        {
          label: 'Umidade',
          data: filteredHistory.map((r) => r.value),
          borderColor: '#38bdf8',
          backgroundColor: 'rgba(56, 189, 248, 0.14)',
          fill: true,
          tension: 0.25,
          borderWidth: 2,
          pointRadius: filteredHistory.length <= 24 ? 3 : 1.5,
          pointBackgroundColor: '#38bdf8',
          pointBorderColor: '#0c1210',
          pointBorderWidth: 1,
        },
      ],
    };
  }, [filteredHistory, historyRange]);

  const lineOptions: ChartOptions<'line'> = {
    responsive: true,
    maintainAspectRatio: false,
    plugins: {
      legend: { display: false },
      tooltip: {
        backgroundColor: '#0c1411',
        borderColor: '#25352d',
        borderWidth: 1,
        callbacks: {
          label: (ctx) =>
            ctx.parsed.y != null ? `Umidade: ${ctx.parsed.y.toFixed(1)}%` : 'Sem valor',
        },
      },
    },
    scales: {
      x: {
        grid: { color: 'rgba(255,255,255,0.04)' },
        ticks: { color: '#64748b', font: { size: 10 }, maxTicksLimit: 7 },
      },
      y: {
        min: 0,
        max: 100,
        grid: { color: 'rgba(255,255,255,0.06)' },
        ticks: {
          stepSize: 25,
          color: '#64748b',
          font: { size: 10 },
          callback: (val) => `${val}%`,
        },
      },
    },
  };

  return (
    <div className="space-y-4">
      {showBarCharts && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* Umidade por módulo */}
          <div className="rounded-xl bg-[#131a17] border border-[#222d27] p-4">
            <h3 className="text-sm font-semibold text-white mb-3">Umidade por módulo</h3>
            <div className="h-52">
              {modules.length > 0 ? (
                <Bar data={moistureBarData} options={barOptions} />
              ) : (
                <div className="h-full flex items-center justify-center text-xs text-slate-500">
                  Nenhum módulo cadastrado
                </div>
              )}
            </div>
          </div>

          {/* Bateria por módulo */}
          <div className="rounded-xl bg-[#131a17] border border-[#222d27] p-4">
            <h3 className="text-sm font-semibold text-white mb-3">Bateria por módulo</h3>
            <div className="h-52">
              {modules.length > 0 ? (
                <Bar data={batteryBarData} options={barOptions} />
              ) : (
                <div className="h-full flex items-center justify-center text-xs text-slate-500">
                  Nenhum módulo cadastrado
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Histórico Line Chart */}
      <div className="rounded-xl bg-[#131a17] border border-[#222d27] p-4">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div className="flex items-center gap-3">
            <h3 className="text-sm font-semibold text-white">Histórico</h3>
            <div className="inline-flex rounded-lg bg-[#0d1210] border border-[#222d27] p-0.5">
              {(['24h', '7d', '30d'] as HistoryRange[]).map((rng) => (
                <button
                  key={rng}
                  type="button"
                  onClick={() => onChangeRange(rng)}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
                    historyRange === rng
                      ? 'bg-[#202d27] text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {rng}
                </button>
              ))}
            </div>
          </div>

          <select
            value={historyModuleId ?? 'all'}
            onChange={(e) =>
              onChangeHistoryModule(e.target.value === 'all' ? null : Number(e.target.value))
            }
            aria-label="Selecionar módulo para histórico"
            className="bg-[#0d1210] border border-[#26352e] rounded-lg px-3 py-1.5 text-xs font-medium text-slate-100 focus:outline-none focus:border-emerald-500"
          >
            <option value="all">Todos os módulos</option>
            {modules.map((mod) => (
              <option key={mod.id} value={mod.id}>
                {getModuleLabel(mod.id)}
              </option>
            ))}
          </select>
        </div>

        <div className="h-56">
          {filteredHistory.length > 0 ? (
            <Line data={lineData} options={lineOptions} plugins={[thresholdLinesPlugin]} />
          ) : (
            <div className="h-full flex items-center justify-center text-xs text-slate-500">
              Nenhuma leitura encontrada para o período selecionado ({historyRange}).
            </div>
          )}
        </div>

        <div className="mt-3 pt-2.5 border-t border-[#1e2923] flex items-center justify-between text-xs text-slate-400 tabular-nums">
          <span>
            Min <strong className="text-white">{lineStats.min !== null ? `${lineStats.min}%` : '—'}</strong>
          </span>
          <span>
            Média <strong className="text-white">{lineStats.avg !== null ? `${lineStats.avg}%` : '—'}</strong>
          </span>
          <span>
            Máx <strong className="text-white">{lineStats.max !== null ? `${lineStats.max}%` : '—'}</strong>
          </span>
        </div>
      </div>
    </div>
  );
};
