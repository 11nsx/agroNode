import React, { useState } from 'react';
import {
  Search,
  LocateFixed,
  CloudRain,
  Wind,
  Droplets,
  MapPin,
  RefreshCw,
} from 'lucide-react';
import { SavedLocation, WeatherCityResult, WeatherData } from '../types/soil';
import { searchCities } from '../services/weatherService';
import { WeatherConditionIcon } from './WeatherWidget';

interface WeatherDetailViewProps {
  weather: WeatherData | null;
  loading: boolean;
  location: SavedLocation;
  onSelectCity: (city: WeatherCityResult) => void;
  onUseGeolocation: () => void;
  onRefreshWeather: () => void;
  geoLoading: boolean;
  geoError: string | null;
}

export const WeatherDetailView: React.FC<WeatherDetailViewProps> = ({
  weather,
  loading,
  location,
  onSelectCity,
  onUseGeolocation,
  onRefreshWeather,
  geoLoading,
  geoError,
}) => {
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

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-white">Clima e Previsão</h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Localização atual ou busca manual para cruzamento com a umidade do solo
          </p>
        </div>

        <button
          type="button"
          onClick={onRefreshWeather}
          disabled={loading}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#131a17] hover:bg-[#1a241f] border border-[#24302a] text-xs font-medium text-slate-200 disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Atualizar Clima
        </button>
      </div>

      {/* Location Selector Card */}
      <div className="rounded-xl bg-[#131a17] border border-[#222d27] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-sm text-white font-medium">
            <MapPin className="w-4 h-4 text-sky-400" />
            <span>Local selecionado: {weather?.city || location.city}</span>
            <span className="text-xs text-slate-500 tabular-nums">
              ({location.latitude.toFixed(2)}, {location.longitude.toFixed(2)})
            </span>
          </div>

          <button
            type="button"
            onClick={onUseGeolocation}
            disabled={geoLoading}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 text-xs font-semibold text-white transition-colors disabled:opacity-50"
          >
            <LocateFixed className="w-3.5 h-3.5" />
            {geoLoading ? 'Obtendo GPS...' : 'Usar minha localização atual'}
          </button>
        </div>

        {geoError && (
          <div className="text-xs text-amber-300 bg-amber-500/10 border border-amber-500/25 rounded-lg px-3 py-2">
            {geoError}
          </div>
        )}

        <form onSubmit={handleSearch} className="flex flex-col sm:flex-row gap-2">
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Digite o nome da cidade ou município (ex: Piracicaba, Campinas, Ribeirão Preto)..."
            className="flex-1 bg-[#0d1210] border border-[#25332c] rounded-lg px-3.5 py-2 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-sky-400"
          />
          <button
            type="submit"
            disabled={searching}
            className="px-4 py-2 rounded-lg bg-[#192620] hover:bg-[#22342b] border border-[#2b3d34] text-xs font-semibold text-emerald-200 flex items-center justify-center gap-1.5 shrink-0"
          >
            <Search className="w-3.5 h-3.5" />
            {searching ? 'Buscando...' : 'Pesquisar cidade'}
          </button>
        </form>

        {results.length > 0 && (
          <div className="rounded-lg bg-[#0d1210] border border-[#202d26] divide-y divide-[#1a241e]">
            {results.map((city) => (
              <button
                key={city.id}
                type="button"
                onClick={() => {
                  onSelectCity(city);
                  setResults([]);
                  setQuery('');
                }}
                className="w-full text-left px-3.5 py-2.5 text-xs hover:bg-[#16211c] flex items-center justify-between transition-colors"
              >
                <span className="font-semibold text-white">{city.name}</span>
                <span className="text-slate-400">
                  {[city.admin1, city.country].filter(Boolean).join(', ')}
                </span>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Current Weather Summary + 5-Day Forecast */}
      {weather && (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="rounded-xl bg-[#131a17] border border-[#222d27] p-4">
              <div className="text-xs text-slate-400">Temperatura Atual</div>
              <div className="text-2xl font-bold text-white tabular-nums mt-1">
                {weather.currentTemp}°C
              </div>
              <div className="text-[11px] text-slate-400 mt-0.5">{weather.conditionLabel}</div>
            </div>

            <div className="rounded-xl bg-[#131a17] border border-[#222d27] p-4">
              <div className="text-xs text-slate-400 flex items-center gap-1">
                <CloudRain className="w-3.5 h-3.5 text-sky-400" />
                Chuva Hoje
              </div>
              <div className="text-2xl font-bold text-sky-300 tabular-nums mt-1">
                {weather.rainProbabilityToday}%
              </div>
              <div className="text-[11px] text-slate-400 mt-0.5">
                {weather.isRainingNow
                  ? `Chovendo agora (${weather.currentRainMm} mm)`
                  : `Amanhã: ${weather.rainProbabilityTomorrow}%`}
              </div>
            </div>

            <div className="rounded-xl bg-[#131a17] border border-[#222d27] p-4">
              <div className="text-xs text-slate-400 flex items-center gap-1">
                <Droplets className="w-3.5 h-3.5 text-emerald-400" />
                Umidade do Ar
              </div>
              <div className="text-2xl font-bold text-white tabular-nums mt-1">
                {weather.airHumidity}%
              </div>
              <div className="text-[11px] text-slate-400 mt-0.5">evapotranspiração</div>
            </div>

            <div className="rounded-xl bg-[#131a17] border border-[#222d27] p-4">
              <div className="text-xs text-slate-400 flex items-center gap-1">
                <Wind className="w-3.5 h-3.5 text-slate-300" />
                Vento
              </div>
              <div className="text-2xl font-bold text-white tabular-nums mt-1">
                {weather.windSpeedKmh} km/h
              </div>
              <div className="text-[11px] text-slate-400 mt-0.5">
                Máx {weather.todayMax}° · Mín {weather.todayMin}°
              </div>
            </div>
          </div>

          <div className="rounded-xl bg-[#131a17] border border-[#222d27] p-5">
            <h3 className="text-sm font-semibold text-white mb-4">Previsão para 5 dias</h3>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
              {weather.forecast.map((day) => (
                <div
                  key={day.date}
                  className="rounded-xl bg-[#0e1512] border border-[#1f2c25] p-3.5 text-center space-y-2"
                >
                  <div className="text-xs font-semibold text-white capitalize">{day.dayLabel}</div>
                  <div className="flex justify-center">
                    <WeatherConditionIcon type={day.conditionType} className="w-7 h-7" />
                  </div>
                  <div className="text-[11px] text-slate-400 truncate">{day.conditionLabel}</div>
                  <div className="text-sm font-bold text-white tabular-nums">
                    {day.tempMax}° <span className="text-slate-500 font-normal">{day.tempMin}°</span>
                  </div>
                  <div className="text-xs text-sky-300 tabular-nums">
                    Chuva: {day.rainProb}% ({day.rainMm} mm)
                  </div>
                </div>
              ))}
            </div>
          </div>
        </>
      )}
    </div>
  );
};
