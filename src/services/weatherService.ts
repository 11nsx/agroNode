import { SavedLocation, WeatherCityResult, WeatherData } from '../types/soil';

const LOCATION_STORAGE_KEY = 'agrolora_weather_location_v1';

export const DEFAULT_LOCATION: SavedLocation = {
  city: "Santa Bárbara d'Oeste",
  latitude: -22.7556,
  longitude: -47.4143,
  mode: 'search',
};

function mapWmoCodeToPt(code: number): {
  label: string;
  isRainy: boolean;
  conditionType: 'clear' | 'partly' | 'cloudy' | 'rain' | 'storm';
} {
  if (code === 0) return { label: 'Céu limpo', isRainy: false, conditionType: 'clear' };
  if (code === 1 || code === 2) return { label: 'Parcialmente nublado', isRainy: false, conditionType: 'partly' };
  if (code === 3) return { label: 'Nublado', isRainy: false, conditionType: 'cloudy' };
  if (code === 45 || code === 48) return { label: 'Neblina', isRainy: false, conditionType: 'cloudy' };
  if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) {
    return {
      label: code >= 63 || code >= 81 ? 'Chuva moderada a forte' : 'Chuva leve',
      isRainy: true,
      conditionType: 'rain',
    };
  }
  if (code >= 95) return { label: 'Tempestade', isRainy: true, conditionType: 'storm' };
  return { label: 'Tempo instável', isRainy: false, conditionType: 'partly' };
}

function mapWeekdayShort(dateStr: string, idx: number): string {
  if (idx === 0) return 'Hoje';
  const dt = new Date(`${dateStr}T12:00:00`);
  const days = ['dom.', 'seg.', 'ter.', 'qua.', 'qui.', 'sex.', 'sáb.'];
  return days[dt.getDay()] ?? dateStr;
}

export function loadSavedLocation(): SavedLocation {
  try {
    const raw = localStorage.getItem(LOCATION_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<SavedLocation>;
      if (
        typeof parsed.latitude === 'number' &&
        typeof parsed.longitude === 'number' &&
        typeof parsed.city === 'string'
      ) {
        return {
          city: parsed.city,
          latitude: parsed.latitude,
          longitude: parsed.longitude,
          mode: parsed.mode === 'gps' ? 'gps' : 'search',
        };
      }
    }
  } catch {
    // Ignore storage errors
  }
  return DEFAULT_LOCATION;
}

export function saveLocationPreference(loc: SavedLocation): void {
  try {
    localStorage.setItem(LOCATION_STORAGE_KEY, JSON.stringify(loc));
  } catch {
    // Ignore storage errors
  }
}

export async function searchCities(query: string): Promise<WeatherCityResult[]> {
  const trimmed = query.trim();
  if (trimmed.length < 2) return [];
  try {
    const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(
      trimmed
    )}&count=6&language=pt&format=json`;
    const res = await fetch(url);
    if (!res.ok) return [];
    const data = (await res.json()) as {
      results?: Array<{
        id: number;
        name: string;
        admin1?: string;
        country?: string;
        latitude: number;
        longitude: number;
      }>;
    };
    return (data.results ?? []).map((item) => ({
      id: item.id,
      name: item.name,
      admin1: item.admin1 ?? '',
      country: item.country ?? '',
      latitude: item.latitude,
      longitude: item.longitude,
    }));
  } catch {
    return [];
  }
}

async function resolveCityNameBrowser(lat: number, lon: number): Promise<string> {
  try {
    const res = await fetch(
      `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${lat}&longitude=${lon}&localityLanguage=pt`
    );
    if (res.ok) {
      const json = (await res.json()) as {
        city?: string;
        locality?: string;
        principalSubdivision?: string;
      };
      const name = json.city || json.locality || json.principalSubdivision;
      if (name) return name;
    }
  } catch {
    // Ignore reverse-geocode failure
  }
  return 'Sua Localização';
}

export async function fetchWeatherForLocation(location: SavedLocation): Promise<WeatherData | null> {
  try {
    const lat = location.latitude || DEFAULT_LOCATION.latitude;
    const lon = location.longitude || DEFAULT_LOCATION.longitude;

    const [resolvedCity, wxRes] = await Promise.all([
      location.city ? Promise.resolve(location.city) : resolveCityNameBrowser(lat, lon),
      fetch(
        `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}` +
          `&current=temperature_2m,relative_humidity_2m,precipitation,rain,weather_code,wind_speed_10m` +
          `&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,precipitation_sum` +
          `&timezone=auto&forecast_days=5`
      ),
    ]);

    if (!wxRes.ok) return null;

    const wx = (await wxRes.json()) as {
      current?: {
        temperature_2m?: number;
        relative_humidity_2m?: number;
        precipitation?: number;
        rain?: number;
        weather_code?: number;
        wind_speed_10m?: number;
      };
      daily?: {
        time?: string[];
        weather_code?: number[];
        temperature_2m_max?: number[];
        temperature_2m_min?: number[];
        precipitation_probability_max?: number[];
        precipitation_sum?: number[];
      };
    };

    const cur = wx.current ?? {};
    const daily = wx.daily ?? {};
    const curCode = Number(cur.weather_code ?? 0);
    const curMeta = mapWmoCodeToPt(curCode);
    const currentRainMm = Number(cur.precipitation ?? cur.rain ?? 0);

    const times = daily.time ?? [];
    const forecast = times.map((dateStr, idx) => {
      const code = Number(daily.weather_code?.[idx] ?? 0);
      const meta = mapWmoCodeToPt(code);
      return {
        date: dateStr,
        dayLabel: mapWeekdayShort(dateStr, idx),
        weatherCode: code,
        conditionLabel: meta.label,
        conditionType: meta.conditionType,
        tempMax: Math.round(Number(daily.temperature_2m_max?.[idx] ?? 26)),
        tempMin: Math.round(Number(daily.temperature_2m_min?.[idx] ?? 18)),
        rainProb: Math.round(Number(daily.precipitation_probability_max?.[idx] ?? 0)),
        rainMm: Math.round(Number(daily.precipitation_sum?.[idx] ?? 0) * 10) / 10,
      };
    });

    const todayForecast = forecast[0];
    const tomorrowForecast = forecast[1];
    const isRainingNow = currentRainMm >= 0.2 || curMeta.isRainy;
    const rainProbabilityToday = todayForecast?.rainProb ?? 0;
    const rainProbabilityTomorrow = tomorrowForecast?.rainProb ?? 0;
    const rainExpectedSoon =
      isRainingNow || rainProbabilityToday >= 55 || rainProbabilityTomorrow >= 60;

    return {
      city: resolvedCity,
      latitude: lat,
      longitude: lon,
      updatedAt: new Date().toISOString(),
      currentTemp: Math.round(Number(cur.temperature_2m ?? 25)),
      conditionLabel: curMeta.label,
      conditionType: curMeta.conditionType,
      airHumidity: Math.round(Number(cur.relative_humidity_2m ?? 60)),
      windSpeedKmh: Math.round(Number(cur.wind_speed_10m ?? 8)),
      currentRainMm: Math.round(currentRainMm * 10) / 10,
      todayMax: todayForecast?.tempMax ?? Math.round(Number(cur.temperature_2m ?? 25)),
      todayMin: todayForecast?.tempMin ?? Math.round(Number(cur.temperature_2m ?? 18)),
      rainProbabilityToday,
      rainProbabilityTomorrow,
      isRainingNow,
      rainExpectedSoon,
      forecast,
    };
  } catch {
    return null;
  }
}

export function requestBrowserGeolocation(): Promise<{ latitude: number; longitude: number }> {
  return new Promise((resolve, reject) => {
    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      reject(new Error('Geolocalização não suportada neste navegador.'));
      return;
    }

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        resolve({
          latitude: Math.round(pos.coords.latitude * 10000) / 10000,
          longitude: Math.round(pos.coords.longitude * 10000) / 10000,
        });
      },
      (err) => {
        reject(new Error(err.message || 'Permissão de localização negada.'));
      },
      { enableHighAccuracy: false, timeout: 9000, maximumAge: 300000 }
    );
  });
}
