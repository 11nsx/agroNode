import { SavedLocation, WeatherCityResult, WeatherData } from '../types/soil';

const LOCATION_STORAGE_KEY = 'agrolora_weather_location_v1';

export const DEFAULT_LOCATION: SavedLocation = {
  city: "Santa Bárbara d'Oeste",
  latitude: -22.7556,
  longitude: -47.4143,
  mode: 'search',
};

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
  if (query.trim().length < 2) return [];
  try {
    const res = await fetch(`/api/weather/search?q=${encodeURIComponent(query.trim())}`);
    if (!res.ok) return [];
    const data = (await res.json()) as { results?: WeatherCityResult[] };
    return Array.isArray(data.results) ? data.results : [];
  } catch {
    return [];
  }
}

export async function fetchWeatherForLocation(location: SavedLocation): Promise<WeatherData | null> {
  try {
    const params = new URLSearchParams({
      lat: String(location.latitude),
      lon: String(location.longitude),
    });
    if (location.city) {
      params.set('city', location.city);
    }
    const res = await fetch(`/api/weather?${params.toString()}`);
    if (!res.ok) return null;
    return (await res.json()) as WeatherData;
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
