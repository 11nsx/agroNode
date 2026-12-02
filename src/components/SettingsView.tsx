import React from 'react';
import { Sliders, Terminal, Database, CheckCircle2, AlertTriangle, Download } from 'lucide-react';
import { CalibrationSettings, DatabaseStatusInfo } from '../types/soil';
import { AreaPresetId, IRRIGATED_AREA_PRESETS } from '../services/waterSavingsService';

interface SettingsViewProps {
  dbStatus: DatabaseStatusInfo;
  calibration: CalibrationSettings;
  onOpenCalibration: () => void;
  onOpenSerialDrawer: () => void;
  selectedPresetId: AreaPresetId;
  onChangePreset: (id: AreaPresetId) => void;
  onRetrySupabase: () => void;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  dbStatus,
  calibration,
  onOpenCalibration,
  onOpenSerialDrawer,
  selectedPresetId,
  onChangePreset,
  onRetrySupabase,
}) => {
  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-xl font-bold text-white">Configurações</h2>
        <p className="text-xs text-slate-400 mt-0.5">
          Parâmetros agronômicos, calibração do sensor capacitivo e estado da conexão Supabase
        </p>
      </div>

      {/* Supabase Health */}
      <div className="rounded-xl bg-[#131a17] border border-[#222d27] p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Database className="w-4 h-4 text-emerald-400" />
            <h3 className="text-sm font-semibold text-white">Integração Direta com Supabase</h3>
          </div>

          <button
            type="button"
            onClick={onRetrySupabase}
            className="px-3 py-1.5 rounded-lg bg-[#1a2620] hover:bg-[#22332b] border border-[#2b3d34] text-xs font-medium text-slate-200"
          >
            Testar Conexão
          </button>
        </div>

        <div className="flex items-start gap-2.5 text-xs">
          {dbStatus.status === 'connected' ? (
            <>
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
              <div className="text-emerald-200">
                Conectado ao Supabase (tabelas <code className="text-emerald-300">modulos</code>,{' '}
                <code className="text-emerald-300">leituras</code> e{' '}
                <code className="text-emerald-300">comandos</code> ativas).
              </div>
            </>
          ) : (
            <>
              <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
              <div className="text-amber-200">
                {dbStatus.error || 'Verificando conexão com o Supabase...'}
              </div>
            </>
          )}
        </div>
      </div>

      {/* Irrigated Area Preset + Calibration */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="rounded-xl bg-[#131a17] border border-[#222d27] p-5 space-y-3">
          <h3 className="text-sm font-semibold text-white">Área Irrigada (Cálculo de Litros)</h3>
          <p className="text-xs text-slate-400">
            Define a área base usada para estimar a economia em litros comparada ao temporizador fixo.
          </p>
          <select
            value={selectedPresetId}
            onChange={(e) => onChangePreset(e.target.value as AreaPresetId)}
            className="w-full bg-[#0d1210] border border-[#25332c] rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-emerald-500"
          >
            {IRRIGATED_AREA_PRESETS.map((preset) => (
              <option key={preset.id} value={preset.id}>
                {preset.label}
              </option>
            ))}
          </select>
        </div>

        <div className="rounded-xl bg-[#131a17] border border-[#222d27] p-5 flex flex-col justify-between gap-4">
          <div>
            <h3 className="text-sm font-semibold text-white">Calibração do Sensor Capacitivo</h3>
            <p className="text-xs text-slate-400 mt-1">
              Referência atual: Ar Seco (0%) ={' '}
              <strong className="text-white font-mono">{calibration.airRaw}</strong> · Água (100%) ={' '}
              <strong className="text-white font-mono">{calibration.waterRaw}</strong>
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={onOpenCalibration}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold text-white"
            >
              <Sliders className="w-3.5 h-3.5" />
              Calibrar Sensor
            </button>

            <button
              type="button"
              onClick={onOpenSerialDrawer}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#1a241f] hover:bg-[#22302a] border border-[#2b3c33] text-xs font-medium text-slate-200"
            >
              <Terminal className="w-3.5 h-3.5" />
              Monitor Serial USB
            </button>
          </div>
        </div>
      </div>

      {typeof window !== 'undefined' && window.location.protocol !== 'file:' && (
        <div className="rounded-xl bg-[#131a17] border border-[#222d27] p-5 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h3 className="text-sm font-semibold text-white">Arquivo Único Portátil (`index.html`)</h3>
            <p className="text-xs text-slate-400 mt-1">
              Baixe uma cópia única em <code className="text-slate-300">.html</code> com toda a interface, imagens, Supabase e clima embutidos para abrir direto em qualquer navegador.
            </p>
          </div>
          <a
            href="/api/download-standalone"
            download="agrolora-index.html"
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold text-white shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            Baixar index.html Único
          </a>
        </div>
      )}
    </div>
  );
};
