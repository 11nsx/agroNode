export type SoilStatusCategory = 'dry' | 'optimal' | 'saturated';

export type NavSection =
  | 'overview'
  | 'modules'
  | 'moisture'
  | 'control'
  | 'commands'
  | 'weather'
  | 'settings';

export type HistoryRange = '24h' | '7d' | '30d';

export interface SoilMoistureReading {
  id: string;
  value: number; // 0 to 100%
  timestamp: Date;
  rawAdc?: number;
  moduloId?: number;
  source: 'serial' | 'manual' | 'supabase';
}

export interface ModuloInfo {
  id: number;
  createdAt: Date;
  intervaloMinutos: number;
  bateriaAtual: number | null;
  ultimaComunicacao: Date | null;
}

export interface ComandoRegistro {
  id: string;
  createdAt: Date;
  moduloId: number | null;
  acao: string;
  valorParametro: number | null;
  status: string;
}

export interface SoilInsight {
  category: SoilStatusCategory;
  badgeLabel: string;
  badgeVariant: 'warning' | 'success' | 'info';
  statusSummary: string;
  irrigationRecommendation: string;
  waterAvailability: string;
  actionGuide: string;
  trend: 'falling' | 'stable' | 'rising';
  trendText: string;
}

export interface WaterSavingsEstimate {
  hasData: boolean;
  fixedDailyLiters: number;
  smartDailyLiters: number;
  savedDailyLiters: number;
  reductionPercent: number;
  projectedMonthlySavedLiters: number;
  historicalSavedLiters: number;
  avoidedTurnsCount: number;
  totalSamples: number;
  statusLabel: string;
  explanation: string;
}

export interface SerialLogEntry {
  id: string;
  timestamp: string;
  text: string;
  type: 'incoming' | 'system' | 'error';
  extractedValue?: number;
}

export type SerialConnectionStatus = 'disconnected' | 'connecting' | 'connected' | 'error';

export type DatabaseSyncStatus = 'checking' | 'connected' | 'unconfigured' | 'error';

export interface DatabaseStatusInfo {
  status: DatabaseSyncStatus;
  table?: string;
  error?: string;
}

export interface CalibrationSettings {
  airRaw: number;   // ADC value in air (0% moisture, e.g. 3200)
  waterRaw: number; // ADC value in water (100% moisture, e.g. 1450)
}

export type SimulatorScenario = 'natural' | 'dry' | 'optimal' | 'saturated';

export interface SimulatorLogEntry {
  id: string;
  timestamp: string;
  message: string;
  level: 'info' | 'success' | 'error';
}

export interface SimulatorStatusInfo {
  running: boolean;
  scenario: SimulatorScenario;
  currentMoisture: number;
  lastSyncAt: string | null;
  processedCommandsCount: number;
  sentReadingsCount: number;
  logs: SimulatorLogEntry[];
}

export interface WeatherForecastDay {
  date: string;
  dayLabel: string;
  weatherCode: number;
  conditionLabel: string;
  conditionType: 'clear' | 'partly' | 'cloudy' | 'rain' | 'storm';
  tempMax: number;
  tempMin: number;
  rainProb: number;
  rainMm: number;
}

export interface WeatherData {
  city: string;
  latitude: number;
  longitude: number;
  updatedAt: string;
  currentTemp: number;
  conditionLabel: string;
  conditionType: 'clear' | 'partly' | 'cloudy' | 'rain' | 'storm';
  airHumidity: number;
  windSpeedKmh: number;
  currentRainMm: number;
  todayMax: number;
  todayMin: number;
  rainProbabilityToday: number;
  rainProbabilityTomorrow: number;
  isRainingNow: boolean;
  rainExpectedSoon: boolean;
  forecast: WeatherForecastDay[];
}

export interface WeatherCityResult {
  id: number;
  name: string;
  admin1: string;
  country: string;
  latitude: number;
  longitude: number;
}

export interface SavedLocation {
  city: string;
  latitude: number;
  longitude: number;
  mode: 'gps' | 'search';
}

export type AdvisorSituation = 'irrigate' | 'hold_rain' | 'optimal' | 'offline';

export interface CharacterAdvice {
  situation: AdvisorSituation;
  recommendationTag: string;
  headline: string;
  speechText: string;
  subDetail: string;
  imageUrl: string;
  bannerBgClass: string;
  bannerBorderClass: string;
  accentTextClass: string;
  badgeBgClass: string;
}
