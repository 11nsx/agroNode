import React from 'react';
import { Droplets, TrendingDown } from 'lucide-react';
import { WaterSavingsEstimate } from '../types/soil';
import { AreaPresetId, IRRIGATED_AREA_PRESETS } from '../services/waterSavingsService';

interface WaterSavingsCardProps {
  estimate: WaterSavingsEstimate;
  selectedPresetId: AreaPresetId;
  onChangePreset: (id: AreaPresetId) => void;
}

export const WaterSavingsCard: React.FC<WaterSavingsCardProps> = ({
  estimate,
  selectedPresetId,
  onChangePreset,
}) => {
  const formatLiters = (val: number) => `${val.toLocaleString('pt-BR')} L`;

  return (
    <div className="rounded-xl bg-[#131a17] border border-[#222d27] p-4 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="p-2 rounded-lg bg-emerald-500/15 border border-emerald-500/25 text-emerald-400">
            <Droplets className="w-4 h-4" />
          </div>
          <div>
            <h3 className="text-sm font-semibold text-white">
              Economia de Água Estimada vs. Temporizador Fixo
            </h3>
            <p className="text-xs text-slate-400">
              Cálculo dinâmico com base nas leituras atuais do solo
            </p>
          </div>
        </div>

        <select
          value={selectedPresetId}
          onChange={(e) => onChangePreset(e.target.value as AreaPresetId)}
          aria-label="Selecionar área irrigada"
          className="bg-[#0d1210] border border-[#26352e] rounded-lg px-3 py-1.5 text-xs font-medium text-slate-100 focus:outline-none focus:border-emerald-500"
        >
          {IRRIGATED_AREA_PRESETS.map((preset) => (
            <option key={preset.id} value={preset.id}>
              {preset.label}
            </option>
          ))}
        </select>
      </div>

      {!estimate.hasData ? (
        <div className="py-4 text-xs text-slate-400">{estimate.explanation}</div>
      ) : (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="rounded-lg bg-[#0d1411] border border-[#1d2a23] p-3">
              <div className="text-[11px] text-slate-400">Economia Hoje</div>
              <div className="text-xl font-bold text-emerald-400 tabular-nums mt-1">
                {formatLiters(estimate.savedDailyLiters)}
              </div>
              <div className="text-[11px] text-emerald-300/80 flex items-center gap-1 mt-0.5 tabular-nums">
                <TrendingDown className="w-3 h-3" />
                -{estimate.reductionPercent}% vs. fixo
              </div>
            </div>

            <div className="rounded-lg bg-[#0d1411] border border-[#1d2a23] p-3">
              <div className="text-[11px] text-slate-400">Projeção Mensal (30d)</div>
              <div className="text-xl font-bold text-white tabular-nums mt-1">
                {formatLiters(estimate.projectedMonthlySavedLiters)}
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5">
                estimativa conservadora
              </div>
            </div>

            <div className="rounded-lg bg-[#0d1411] border border-[#1d2a23] p-3">
              <div className="text-[11px] text-slate-400">Demanda Temporizador Fixo</div>
              <div className="text-xl font-bold text-slate-300 tabular-nums mt-1">
                {formatLiters(estimate.fixedDailyLiters)}
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5">lâmina padrão diária</div>
            </div>

            <div className="rounded-lg bg-[#0d1411] border border-[#1d2a23] p-3">
              <div className="text-[11px] text-slate-400">Turnos Dispensados</div>
              <div className="text-xl font-bold text-sky-300 tabular-nums mt-1">
                {estimate.avoidedTurnsCount}
                <span className="text-xs font-normal text-slate-500">
                  /{estimate.totalSamples}
                </span>
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5 truncate">
                {estimate.statusLabel}
              </div>
            </div>
          </div>

          <p className="text-xs text-slate-300/85 bg-[#0d1411] border border-[#1d2a23] rounded-lg px-3 py-2.5 leading-relaxed">
            {estimate.explanation}
          </p>
        </>
      )}
    </div>
  );
};
