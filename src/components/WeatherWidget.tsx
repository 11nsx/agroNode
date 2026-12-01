import React, { useState } from 'react';
import {
  CloudSun,
  Sun,
  Cloud,
  CloudRain,
  CloudLightning,
  Droplets,
  MapPin,
  Search,
  LocateFixed,
  X,
} from 'lucide-react';
import { SavedLocation, WeatherCityResult, WeatherData } from '../types/soil';
import { searchCities } from '../services/weatherService';

interface WeatherWidgetProps {
  weather: WeatherData | null;
  loading: boolean;
  location: SavedLocation;
  onSelectCity: (city: WeatherCityResult) => void;
  onUseGeolocation: () => void;
  geoLoading: boolean;
  geoError: string | null;
}

export function WeatherConditionIcon({
  type,
  className = 'w-5 h-5',
}: {
  type: 'clear' | 'partly' | 'cloudy' | 'rain' | 'storm';
  className?: string;
}) {
  if (type === 'clear') return <Sun className={`${className} text-amber-300`} />;
  if (type === 'partly') return <CloudSun className={`${className} text-amber-200`} />;
  if (type === 'rain') return <CloudRain className={`${className} text-sky-200`} />;
  if (type === 'storm') return <CloudLightning className={`${className} text-amber-200`} />;
  return <Cloud className={`${className} text-slate-200`} />;
}

export const WeatherWidget: React.FC<WeatherWidgetProps> = ({
  weather,
  loading,
  location,
  onSelectCity,
  onUseGeolocation,
  geoLoading,
  geoError,
}) => {
  const [pickerOpen, setPickerOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<WeatherCityResult[]>([]);
  const [searching, setSearching] = useState(false);

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (query.trim().length < 2) return;
    setSearching(true);
    const list = await searchCities(query);
    setResults(list);
    setSearching(false);
  };

  const forecastDays = weather?.forecast.slice(0, 4) ?? [];

  return (
    <div className="relative rounded-xl overflow-hidden bg-gradient-to-br from-[#0f74a8] via-[#126291] to-[#12486b] border border-sky-400/25 p-4 text-white shadow-lg">
      {/* Top Row: Temp + Icon + Location Trigger */}
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="flex items-baseline gap-2">
            <span className="text-4xl font-bold tracking-tight tabular-nums">
              {loading && !weather ? '--' : `${weather?.currentTemp ?? '--'}°`}
            </span>
            <button
              type="button"
              onClick={() => setPickerOpen((prev) => !prev)}
              className="inline-flex items-center gap-1 text-xs text-sky-100/90 hover:text-white bg-white/10 hover:bg-white/20 px-2 py-0.5 rounded-md transition-colors"
              title="Alterar cidade ou usar localização atual"
            >
              <MapPin className="w-3 h-3 shrink-0" />
              <span className="max-w-[140px] truncate">{weather?.city || location.city}</span>
            </button>
          </div>

          <div className="text-sm font-medium text-sky-50 mt-0.5">
            {weather?.conditionLabel || 'Carregando clima...'}
          </div>
          <div className="text-xs text-sky-100/80 tabular-nums">
            Dia {weather?.todayMax ?? '--'}° · Noite {weather?.todayMin ?? '--'}°
          </div>
        </div>

        <div className="p-2 rounded-xl bg-white/10">
          <WeatherConditionIcon
            type={weather?.conditionType ?? 'partly'}
            className="w-9 h-9"
          />
        </div>
      </div>

      {/* Inline City / GPS Picker Drawer */}
      {pickerOpen && (
        <div className="mt-3 p-3 rounded-lg bg-[#082538]/95 border border-sky-300/25 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-sky-100">
              Definir local do clima
            </span>
            <button
              type="button"
              onClick={() => setPickerOpen(false)}
              className="text-sky-200 hover:text-white p-0.5"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => {
              onUseGeolocation();
              setPickerOpen(false);
            }}
            disabled={geoLoading}
            className="w-full flex items-center justify-center gap-1.5 text-xs font-medium bg-sky-500/30 hover:bg-sky-500/45 border border-sky-300/30 rounded-md py-1.5 px-2.5 transition-colors disabled:opacity-60"
          >
            <LocateFixed className="w-3.5 h-3.5" />
            {geoLoading ? 'Obtendo GPS...' : 'Usar minha localização atual'}
          </button>

          {geoError && (
            <div className="text-[11px] text-amber-200">{geoError}</div>
          )}

          <form onSubmit={handleSearch} className="flex gap-1.5">
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Pesquisar cidade..."
              className="flex-1 min-w-0 bg-black/30 border border-white/15 rounded-md px-2.5 py-1.5 text-xs text-white placeholder:text-sky-200/50 focus:outline-none focus:border-sky-300"
            />
            <button
              type="submit"
              disabled={searching}
              className="px-2.5 py-1.5 rounded-md bg-white/15 hover:bg-white/25 text-xs font-medium shrink-0 flex items-center gap-1"
            >
              <Search className="w-3.5 h-3.5" />
              Buscar
            </button>
          </form>

          {results.length > 0 && (
            <ul className="max-h-32 overflow-y-auto divide-y divide-white/10">
              {results.map((city) => (
                <li key={city.id}>
                  <button
                    type="button"
                    onClick={() => {
                      onSelectCity(city);
                      setPickerOpen(false);
                      setResults([]);
                    }}
                    className="w-full text-left py-1.5 px-1 text-xs hover:bg-white/10 rounded transition-colors flex items-center justify-between gap-2"
                  >
                    <span className="truncate font-medium">{city.name}</span>
                    <span className="text-[11px] text-sky-200/75 shrink-0">
                      {[city.admin1, city.country].filter(Boolean).join(', ')}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {/* 4-Day Mini Forecast */}
      <div className="mt-3 pt-2.5 border-t border-white/15 grid grid-cols-4 gap-1.5 text-center">
        {forecastDays.map((day) => (
          <div key={day.date} className="rounded-lg bg-black/15 py-1.5 px-1">
            <div className="text-[11px] font-medium text-sky-100/90">{day.dayLabel}</div>
            <div className="flex justify-center my-1">
              <WeatherConditionIcon type={day.conditionType} className="w-4 h-4" />
            </div>
            <div className="text-[11px] font-semibold tabular-nums">
              {day.tempMax}° <span className="text-sky-100/70 font-normal">{day.tempMin}°</span>
            </div>
            <div className="text-[10px] text-sky-200/90 tabular-nums mt-0.5">
              {day.rainProb}%
            </div>
          </div>
        ))}
      </div>

      {/* Air Humidity Bar */}
      <div className="mt-2.5 flex items-center justify-between bg-black/20 rounded-lg px-2.5 py-1.5 text-xs">
        <span className="flex items-center gap-1.5 text-sky-100">
          <Droplets className="w-3.5 h-3.5 text-sky-300" />
          Umidade do ar
        </span>
        <span className="font-bold tabular-nums">{weather?.airHumidity ?? '--'}%</span>
      </div>

      <div className="mt-2 text-[10px] text-sky-100/75 leading-snug">
        {weather?.city || location.city} · vento {weather?.windSpeedKmh ?? '--'} km/h · chuva hoje{' '}
        {weather?.rainProbabilityToday ?? '--'}%. Previsão do tempo, não é medição do sensor de solo.
      </div>
    </div>
  );
};
