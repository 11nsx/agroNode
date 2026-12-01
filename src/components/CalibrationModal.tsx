import React, { useState } from 'react';
import { X, Sliders, Check } from 'lucide-react';
import { CalibrationSettings } from '../types/soil';

interface CalibrationModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentSettings: CalibrationSettings;
  onSave: (settings: CalibrationSettings) => void;
}

export const CalibrationModal: React.FC<CalibrationModalProps> = ({
  isOpen,
  onClose,
  currentSettings,
  onSave,
}) => {
  const [air, setAir] = useState(currentSettings.airRaw);
  const [water, setWater] = useState(currentSettings.waterRaw);

  if (!isOpen) return null;

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    onSave({ airRaw: Number(air), waterRaw: Number(water) });
    onClose();
  };

  const handleReset = () => {
    setAir(3150);
    setWater(1380);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/65 backdrop-blur-xs">
      <div className="bg-[#131a17] rounded-2xl border border-[#26332c] shadow-2xl w-full max-w-md overflow-hidden">
        <div className="px-5 py-4 border-b border-[#202c26] flex items-center justify-between bg-[#0e1512]">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 flex items-center justify-center">
              <Sliders className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-white">Calibração do Sensor Capacitivo</h3>
              <p className="text-xs text-slate-400">Ajuste dos limites ADC (0% a 100%)</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSave} className="p-5 space-y-4">
          <div className="text-xs text-slate-300 bg-[#0d1310] border border-[#1f2b25] rounded-lg p-3 leading-relaxed">
            Ajuste os valores ADC de referência (ar seco e imerso na água) caso utilize o sensor via porta USB Serial com envio de ADC bruto.
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1">
              Valor no Ar / Solo Seco (0% Umidade):
            </label>
            <input
              type="number"
              value={air}
              onChange={(e) => setAir(Number(e.target.value))}
              required
              className="w-full text-sm font-mono bg-[#0b100e] border border-[#26352e] rounded-lg px-3 py-2 text-white focus:outline-none focus:border-emerald-500"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1">
              Valor na Água / Solo Saturado (100% Umidade):
            </label>
            <input
              type="number"
              value={water}
              onChange={(e) => setWater(Number(e.target.value))}
              required
              className="w-full text-sm font-mono bg-[#0b100e] border border-[#26352e] rounded-lg px-3 py-2 text-white focus:outline-none focus:border-emerald-500"
            />
          </div>

          <div className="pt-2 flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={handleReset}
              className="text-xs text-slate-400 hover:text-white transition-colors"
            >
              Restaurar Padrões (v2.0)
            </button>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-3 py-1.5 rounded-lg text-xs font-medium text-slate-300 bg-[#1a231f] hover:bg-[#232f2a]"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-500"
              >
                <Check className="w-3.5 h-3.5" />
                Salvar
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
