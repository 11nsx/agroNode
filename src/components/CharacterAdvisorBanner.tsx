import React, { useState } from 'react';
import { Droplets, CloudRain, Sprout, AlertTriangle } from 'lucide-react';
import { CharacterAdvice } from '../types/soil';

interface CharacterAdvisorBannerProps {
  advice: CharacterAdvice;
  avgMoisture: number | null;
  rainProbabilityToday: number | null;
}

export const CharacterAdvisorBanner: React.FC<CharacterAdvisorBannerProps> = ({
  advice,
  avgMoisture,
  rainProbabilityToday,
}) => {
  const [imgError, setImgError] = useState(false);

  const renderFallbackAvatar = () => {
    const icon =
      advice.situation === 'hold_rain' ? (
        <CloudRain className="w-10 h-10 text-sky-300" />
      ) : advice.situation === 'irrigate' || advice.situation === 'offline' ? (
        <AlertTriangle className="w-10 h-10 text-amber-300" />
      ) : (
        <Sprout className="w-10 h-10 text-emerald-300" />
      );
    return (
      <div className="w-full h-full flex items-center justify-center bg-[#0f1714]">
        {icon}
      </div>
    );
  };

  return (
    <section
      aria-label="Assistente Agronômico de Campo"
      className={`w-full rounded-xl border ${advice.bannerBgClass} ${advice.bannerBorderClass} p-4 sm:p-5 transition-colors duration-300`}
    >
      <div className="flex flex-col md:flex-row items-center gap-4 sm:gap-6">
        {/* Character Square Portrait on the left */}
        <div className="w-28 h-28 sm:w-32 sm:h-32 rounded-xl overflow-hidden border border-white/15 bg-black/30 shrink-0 shadow-md">
          {!imgError ? (
            <img
              src={advice.imageUrl}
              alt="Consultor Agrícola AgroLoRa"
              referrerPolicy="no-referrer"
              onError={() => setImgError(true)}
              className="w-full h-full object-cover"
            />
          ) : (
            renderFallbackAvatar()
          )}
        </div>

        {/* Centered Advisory Text in the Middle */}
        <div className="flex-1 text-center px-1 sm:px-4">
          <div className="flex flex-wrap items-center justify-center gap-2 mb-1.5">
            <span
              className={`text-xs font-semibold uppercase tracking-wider px-2.5 py-0.5 rounded-md border ${advice.badgeBgClass}`}
            >
              {advice.recommendationTag}
            </span>
          </div>

          <h2 className={`text-lg sm:text-xl font-bold tracking-tight ${advice.accentTextClass}`}>
            {advice.headline}
          </h2>

          <p className="text-sm text-slate-200/90 mt-1.5 max-w-3xl mx-auto leading-relaxed">
            {advice.speechText}
          </p>

          <p className="text-xs text-slate-300/70 mt-1.5 max-w-2xl mx-auto">
            {advice.subDetail}
          </p>
        </div>

        {/* Compact Telemetry Context on the Right */}
        <div className="w-full md:w-auto flex md:flex-col items-center md:items-end justify-center gap-4 md:gap-2 shrink-0 border-t md:border-t-0 md:border-l border-white/10 pt-3 md:pt-0 md:pl-5">
          <div className="text-center md:text-right">
            <div className="text-[11px] uppercase tracking-wider text-slate-400">Umidade Média</div>
            <div className="text-xl font-bold tabular-nums text-white flex items-center justify-center md:justify-end gap-1">
              <Droplets className="w-4 h-4 text-emerald-400" />
              {avgMoisture !== null ? `${avgMoisture}%` : '—'}
            </div>
          </div>

          <div className="text-center md:text-right">
            <div className="text-[11px] uppercase tracking-wider text-slate-400">Chuva Hoje</div>
            <div className="text-sm font-semibold tabular-nums text-sky-200 flex items-center justify-center md:justify-end gap-1">
              <CloudRain className="w-3.5 h-3.5 text-sky-400" />
              {rainProbabilityToday !== null ? `${rainProbabilityToday}%` : '—'}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
