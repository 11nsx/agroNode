import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import {
  CalibrationSettings,
  ComandoRegistro,
  DatabaseStatusInfo,
  HistoryRange,
  ModuloInfo,
  NavSection,
  SavedLocation,
  SerialConnectionStatus,
  SerialLogEntry,
  SimulatorScenario,
  SimulatorStatusInfo,
  SoilMoistureReading,
  WeatherCityResult,
  WeatherData,
} from './types/soil';
import { serialManager } from './services/serialManager';
import { calculateSoilInsights } from './services/insightService';
import {
  AreaPresetId,
  calculateWaterSavings,
  IRRIGATED_AREA_PRESETS,
} from './services/waterSavingsService';
import {
  addSimulatedModule,
  fetchCommandsFromSupabase,
  fetchDatabaseStatus,
  fetchModulesFromSupabase,
  fetchReadingsFromSupabase,
  fetchSimulatorStatus,
  saveReadingToSupabase,
  sendCommandToSupabase,
  startEspSimulator,
  stopEspSimulator,
  subscribeToSupabaseStream,
  triggerSimulatorReading,
  updateSimulatorScenario,
} from './services/supabaseReadingsService';
import {
  fetchWeatherForLocation,
  loadSavedLocation,
  requestBrowserGeolocation,
  saveLocationPreference,
} from './services/weatherService';
import { computeCharacterAdvice, isModuleOnline } from './services/characterAdvisorService';
import { Sidebar } from './components/Sidebar';
import { CharacterAdvisorBanner } from './components/CharacterAdvisorBanner';
import { WeatherWidget } from './components/WeatherWidget';
import { KpiOverviewGrid } from './components/KpiOverviewGrid';
import { ChartsOverview } from './components/ChartsOverview';
import { AlertsPanel } from './components/AlertsPanel';
import { ModulesPanel } from './components/ModulesPanel';
import { RecentActivityPanel } from './components/RecentActivityPanel';
import { WaterSavingsCard } from './components/WaterSavingsCard';
import { ControlCenterView } from './components/ControlCenterView';
import { CommandHistoryView } from './components/CommandHistoryView';
import { WeatherDetailView } from './components/WeatherDetailView';
import { SettingsView } from './components/SettingsView';
import { CalibrationModal } from './components/CalibrationModal';
import { SerialMonitorDrawer } from './components/SerialMonitorDrawer';

const AREA_PRESET_KEY = 'agrolora_area_preset_v1';

export function App() {
  const [activeSection, setActiveSection] = useState<NavSection>('overview');

  // Telemetry & Supabase State
  const [readings, setReadings] = useState<SoilMoistureReading[]>([]);
  const [modules, setModules] = useState<ModuloInfo[]>([]);
  const modulesRef = useRef<ModuloInfo[]>([]);
  modulesRef.current = modules;
  const [commands, setCommands] = useState<ComandoRegistro[]>([]);
  const [dbStatus, setDbStatus] = useState<DatabaseStatusInfo>({ status: 'checking' });

  // History Chart Filter State
  const [historyRange, setHistoryRange] = useState<HistoryRange>('24h');
  const [historyModuleId, setHistoryModuleId] = useState<number | null>(null);

  // Weather & Location State
  const [location, setLocation] = useState<SavedLocation>(() => loadSavedLocation());
  const [weather, setWeather] = useState<WeatherData | null>(null);
  const [weatherLoading, setWeatherLoading] = useState<boolean>(true);
  const [geoLoading, setGeoLoading] = useState<boolean>(false);
  const [geoError, setGeoError] = useState<string | null>(null);

  // Simulator State
  const [simulatorStatus, setSimulatorStatus] = useState<SimulatorStatusInfo>({
    running: false,
    scenario: 'natural',
    currentMoisture: 54,
    lastSyncAt: null,
    processedCommandsCount: 0,
    sentReadingsCount: 0,
    logs: [],
  });

  // USB Serial & Calibration State
  const [serialStatus, setSerialStatus] = useState<SerialConnectionStatus>(
    serialManager.getStatus()
  );
  const [logs, setLogs] = useState<SerialLogEntry[]>([]);
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [isCalibrationOpen, setIsCalibrationOpen] = useState(false);
  const [calibration, setCalibration] = useState<CalibrationSettings>(
    serialManager.getCalibration()
  );

  // Water Savings Area Preset
  const [areaPresetId, setAreaPresetId] = useState<AreaPresetId>(() => {
    try {
      const saved = localStorage.getItem(AREA_PRESET_KEY);
      if (saved && IRRIGATED_AREA_PRESETS.some((p) => p.id === saved)) {
        return saved as AreaPresetId;
      }
    } catch {
      // Ignore
    }
    return 'medium';
  });

  const [busyModuleCmd, setBusyModuleCmd] = useState<string | null>(null);

  // Load weather whenever location changes
  const refreshWeather = useCallback(async (loc: SavedLocation) => {
    setWeatherLoading(true);
    const data = await fetchWeatherForLocation(loc);
    if (data) {
      setWeather(data);
    }
    setWeatherLoading(false);
  }, []);

  useEffect(() => {
    refreshWeather(location);
  }, [location, refreshWeather]);

  const handleSelectCity = useCallback((city: WeatherCityResult) => {
    const next: SavedLocation = {
      city: city.name,
      latitude: city.latitude,
      longitude: city.longitude,
      mode: 'search',
    };
    saveLocationPreference(next);
    setGeoError(null);
    setLocation(next);
  }, []);

  const handleUseGeolocation = useCallback(async () => {
    setGeoLoading(true);
    setGeoError(null);
    try {
      const coords = await requestBrowserGeolocation();
      const next: SavedLocation = {
        city: '',
        latitude: coords.latitude,
        longitude: coords.longitude,
        mode: 'gps',
      };
      saveLocationPreference(next);
      setLocation(next);
    } catch (err) {
      setGeoError(
        err instanceof Error ? err.message : 'Não foi possível obter sua localização.'
      );
    } finally {
      setGeoLoading(false);
    }
  }, []);

  // Load Supabase Data
  const loadSupabaseAll = useCallback(async (range: HistoryRange) => {
    const [statusInfo, modList, readRes, cmdList, sim] = await Promise.all([
      fetchDatabaseStatus(),
      fetchModulesFromSupabase(),
      fetchReadingsFromSupabase({ limit: 500, range }),
      fetchCommandsFromSupabase(null, 50),
      fetchSimulatorStatus(),
    ]);

    setDbStatus(statusInfo);
    setModules(modList);
    if (readRes.configured) {
      setReadings(readRes.readings);
    }
    setCommands(cmdList);
    if (sim) setSimulatorStatus(sim);
  }, []);

  useEffect(() => {
    loadSupabaseAll(historyRange);
    const timer = setInterval(() => {
      loadSupabaseAll(historyRange);
    }, 10000);
    return () => clearInterval(timer);
  }, [historyRange, loadSupabaseAll]);

  // Real-time SSE / WebSocket + Serial Listeners (single persistent connection)
  useEffect(() => {
    const unsubStatus = serialManager.onStatusChange((status) => {
      setSerialStatus(status);
    });

    const unsubLog = serialManager.onLog((entry) => {
      setLogs((prev) => [...prev.slice(-199), entry]);
    });

    const unsubReading = serialManager.onReading((newReading) => {
      const modId = modulesRef.current[0]?.id ?? 1;
      const readingWithMod = { ...newReading, moduloId: modId };
      setReadings((prev) => [...prev.slice(-499), readingWithMod]);
      saveReadingToSupabase({ moisture: newReading.value, moduloId: modId });
    });

    const unsubSse = subscribeToSupabaseStream({
      onReading: (incoming) => {
        setReadings((prev) => {
          if (prev.some((r) => r.id === incoming.id)) return prev;
          return [...prev.slice(-499), incoming];
        });
      },
      onModule: (mod) => {
        setModules((prev) => {
          const exists = prev.some((m) => m.id === mod.id);
          const next = exists ? prev.map((m) => (m.id === mod.id ? mod : m)) : [...prev, mod];
          return next.sort((a, b) => a.id - b.id);
        });
      },
      onCommand: (cmd) => {
        setCommands((prev) => {
          const exists = prev.some((c) => c.id === cmd.id);
          const next = exists ? prev.map((c) => (c.id === cmd.id ? cmd : c)) : [cmd, ...prev];
          return next.slice(0, 60);
        });
      },
      onSimulator: (sim) => {
        setSimulatorStatus(sim);
      },
    });

    return () => {
      unsubStatus();
      unsubLog();
      unsubReading();
      unsubSse();
    };
  }, []);

  // Derived Maps & Insights
  const latestByModule = useMemo(() => {
    const map = new Map<number, SoilMoistureReading>();
    for (const r of readings) {
      const mId = r.moduloId ?? 1;
      const prev = map.get(mId);
      if (!prev || r.timestamp.getTime() >= prev.timestamp.getTime()) {
        map.set(mId, r);
      }
    }
    return map;
  }, [readings]);

  const latestGlobalReading = useMemo(() => {
    if (readings.length === 0) return null;
    return readings[readings.length - 1];
  }, [readings]);

  const avgMoisture = useMemo(() => {
    const vals: number[] = [];
    for (const m of modules) {
      const r = latestByModule.get(m.id);
      if (r) vals.push(r.value);
    }
    if (vals.length === 0 && latestGlobalReading) {
      vals.push(latestGlobalReading.value);
    }
    if (vals.length === 0) return null;
    return Math.round((vals.reduce((a, b) => a + b, 0) / vals.length) * 10) / 10;
  }, [modules, latestByModule, latestGlobalReading]);

  const pendingCommandsCount = useMemo(
    () => commands.filter((c) => c.status === 'pendente' || c.status === 'processando').length,
    [commands]
  );

  const offlineCount = useMemo(() => {
    const now = Date.now();
    return modules.filter((m) => !isModuleOnline(m, now)).length;
  }, [modules]);

  const characterAdvice = useMemo(
    () =>
      computeCharacterAdvice({
        modules,
        latestByModule,
        allReadings: readings,
        weather,
      }),
    [modules, latestByModule, readings, weather]
  );

  const insight = useMemo(() => calculateSoilInsights(readings), [readings]);

  const activePreset = useMemo(
    () => IRRIGATED_AREA_PRESETS.find((p) => p.id === areaPresetId) ?? IRRIGATED_AREA_PRESETS[1],
    [areaPresetId]
  );

  const waterSavingsEstimate = useMemo(() => {
    const fixedDailyLiters = activePreset.areaM2 * activePreset.litersPerM2;
    return calculateWaterSavings(readings, insight, fixedDailyLiters);
  }, [readings, insight, activePreset]);

  const handleChangeAreaPreset = (id: AreaPresetId) => {
    setAreaPresetId(id);
    try {
      localStorage.setItem(AREA_PRESET_KEY, id);
    } catch {
      // Ignore
    }
  };

  // Command dispatch handlers
  const handleDispatchCommand = async (payload: {
    scope: 'geral' | 'individual';
    moduloId?: number | null;
    acao: 'varredura' | 'leitura' | 'intervalo';
    valorParametro?: number | null;
  }): Promise<{ ok: boolean; message: string }> => {
    const { commands: created, error } = await sendCommandToSupabase(payload);
    if (error || created.length === 0) {
      return { ok: false, message: error || 'Não foi possível enviar comando ao Supabase.' };
    }
    setCommands((prev) => [...created, ...prev].slice(0, 60));

    if (payload.acao === 'varredura') {
      return { ok: true, message: 'Varredura de pareamento enviada para o Gateway.' };
    }
    if (payload.scope === 'geral') {
      return {
        ok: true,
        message: `Comando '${payload.acao}' enfileirado para todos os ${created.length} módulo(s).`,
      };
    }
    return {
      ok: true,
      message: `Comando '${payload.acao}' enviado para o Setor #${payload.moduloId}.`,
    };
  };

  const handleQuickModuleReading = async (moduloId: number) => {
    setBusyModuleCmd(`leitura-${moduloId}`);
    await handleDispatchCommand({
      scope: 'individual',
      moduloId,
      acao: 'leitura',
    });
    setBusyModuleCmd(null);
  };

  const handleQuickModuleInterval = async (moduloId: number, minutos: number) => {
    setBusyModuleCmd(`intervalo-${moduloId}`);
    await handleDispatchCommand({
      scope: 'individual',
      moduloId,
      acao: 'intervalo',
      valorParametro: minutos,
    });
    setBusyModuleCmd(null);
  };

  // Simulator handlers
  const handleStartSimulator = async () => {
    const updated = await startEspSimulator();
    if (updated) setSimulatorStatus(updated);
  };

  const handleStopSimulator = async () => {
    const updated = await stopEspSimulator();
    if (updated) setSimulatorStatus(updated);
  };

  const handleChangeScenario = async (scenario: SimulatorScenario) => {
    const updated = await updateSimulatorScenario(scenario);
    if (updated) setSimulatorStatus(updated);
  };

  const handleTriggerSimulatorReading = async (moduloId: number) => {
    const updated = await triggerSimulatorReading(moduloId);
    if (updated) setSimulatorStatus(updated);
  };

  const handleAddSimulatedModule = async () => {
    const updated = await addSimulatedModule();
    if (updated) {
      setSimulatorStatus(updated);
      loadSupabaseAll(historyRange);
    }
  };

  const handleSaveCalibration = (settings: CalibrationSettings) => {
    setCalibration(settings);
    serialManager.setCalibration(settings);
  };

  return (
    <div className="min-h-screen bg-[#0c1210] text-slate-100 flex flex-col lg:flex-row">
      <Sidebar
        activeSection={activeSection}
        onSelectSection={setActiveSection}
        pendingCommandsCount={pendingCommandsCount}
        offlineCount={offlineCount}
      />

      <main className="flex-1 min-w-0 p-4 sm:p-6 space-y-5">
        {activeSection === 'overview' && (
          <>
            {/* Top Header */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h1 className="text-xl font-bold text-white tracking-tight">Visão geral</h1>
                <p className="text-xs text-slate-400 mt-0.5">
                  Resumo operacional dos módulos de solo
                </p>
              </div>
              {dbStatus.status !== 'connected' && dbStatus.error && (
                <div className="text-xs text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded-lg px-3 py-1.5 max-w-md truncate">
                  {dbStatus.error}
                </div>
              )}
            </div>

            {/* Full-width ("fora a fora") Character Advisor Section */}
            <CharacterAdvisorBanner
              advice={characterAdvice}
              avgMoisture={avgMoisture}
              rainProbabilityToday={weather?.rainProbabilityToday ?? null}
            />

            {/* Main 12-column Overview Grid */}
            <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
              {/* Left 8 Columns: KPIs + Charts + Water Savings + Activity */}
              <div className="xl:col-span-8 space-y-5 min-w-0">
                <KpiOverviewGrid
                  modules={modules}
                  latestByModule={latestByModule}
                  latestGlobalReading={latestGlobalReading}
                  commands={commands}
                />

                <ChartsOverview
                  modules={modules}
                  latestByModule={latestByModule}
                  historyReadings={readings}
                  historyRange={historyRange}
                  onChangeRange={setHistoryRange}
                  historyModuleId={historyModuleId}
                  onChangeHistoryModule={setHistoryModuleId}
                  showBarCharts={true}
                />

                <WaterSavingsCard
                  estimate={waterSavingsEstimate}
                  selectedPresetId={areaPresetId}
                  onChangePreset={handleChangeAreaPreset}
                />

                <RecentActivityPanel
                  readings={readings}
                  modules={modules}
                  commands={commands}
                />
              </div>

              {/* Right 4 Columns: Weather Widget + Alerts + Modules */}
              <div className="xl:col-span-4 space-y-5 min-w-0">
                <WeatherWidget
                  weather={weather}
                  loading={weatherLoading}
                  location={location}
                  onSelectCity={handleSelectCity}
                  onUseGeolocation={handleUseGeolocation}
                  geoLoading={geoLoading}
                  geoError={geoError}
                />

                <AlertsPanel
                  modules={modules}
                  latestByModule={latestByModule}
                  weather={weather}
                />

                <ModulesPanel
                  modules={modules}
                  latestByModule={latestByModule}
                  compact={true}
                />
              </div>
            </div>
          </>
        )}

        {activeSection === 'modules' && (
          <div className="space-y-5">
            <CharacterAdvisorBanner
              advice={characterAdvice}
              avgMoisture={avgMoisture}
              rainProbabilityToday={weather?.rainProbabilityToday ?? null}
            />
            <ModulesPanel
              modules={modules}
              latestByModule={latestByModule}
              compact={false}
              onRequestReading={handleQuickModuleReading}
              onUpdateInterval={handleQuickModuleInterval}
              busyKey={busyModuleCmd}
            />
          </div>
        )}

        {activeSection === 'moisture' && (
          <div className="space-y-5">
            <div>
              <h2 className="text-xl font-bold text-white">Umidade e Economia Hídrica</h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Evolução temporal por módulo, recomendação e estimativa de água economizada
              </p>
            </div>
            <CharacterAdvisorBanner
              advice={characterAdvice}
              avgMoisture={avgMoisture}
              rainProbabilityToday={weather?.rainProbabilityToday ?? null}
            />
            <ChartsOverview
              modules={modules}
              latestByModule={latestByModule}
              historyReadings={readings}
              historyRange={historyRange}
              onChangeRange={setHistoryRange}
              historyModuleId={historyModuleId}
              onChangeHistoryModule={setHistoryModuleId}
              showBarCharts={true}
            />
            <WaterSavingsCard
              estimate={waterSavingsEstimate}
              selectedPresetId={areaPresetId}
              onChangePreset={handleChangeAreaPreset}
            />
          </div>
        )}

        {activeSection === 'control' && (
          <ControlCenterView
            modules={modules}
            onDispatchCommand={handleDispatchCommand}
            simulatorStatus={simulatorStatus}
            onStartSimulator={handleStartSimulator}
            onStopSimulator={handleStopSimulator}
            onChangeScenario={handleChangeScenario}
            onTriggerSimulatorReading={handleTriggerSimulatorReading}
            onAddSimulatedModule={handleAddSimulatedModule}
            serialStatus={serialStatus}
            onConnectSerial={() => serialManager.connect()}
            onDisconnectSerial={() => serialManager.disconnect()}
            onOpenSerialDrawer={() => setIsDrawerOpen(true)}
          />
        )}

        {activeSection === 'commands' && (
          <CommandHistoryView
            commands={commands}
            onRefresh={() => loadSupabaseAll(historyRange)}
          />
        )}

        {activeSection === 'weather' && (
          <WeatherDetailView
            weather={weather}
            loading={weatherLoading}
            location={location}
            onSelectCity={handleSelectCity}
            onUseGeolocation={handleUseGeolocation}
            onRefreshWeather={() => refreshWeather(location)}
            geoLoading={geoLoading}
            geoError={geoError}
          />
        )}

        {activeSection === 'settings' && (
          <SettingsView
            dbStatus={dbStatus}
            calibration={calibration}
            onOpenCalibration={() => setIsCalibrationOpen(true)}
            onOpenSerialDrawer={() => setIsDrawerOpen(true)}
            selectedPresetId={areaPresetId}
            onChangePreset={handleChangeAreaPreset}
            onRetrySupabase={() => loadSupabaseAll(historyRange)}
          />
        )}
      </main>

      <SerialMonitorDrawer
        isOpen={isDrawerOpen}
        onClose={() => setIsDrawerOpen(false)}
        logs={logs}
        onClearLogs={() => setLogs([])}
        onSendManualLine={(line) => serialManager.injectManualLine(line)}
        isConnected={serialStatus === 'connected'}
      />

      <CalibrationModal
        isOpen={isCalibrationOpen}
        onClose={() => setIsCalibrationOpen(false)}
        currentSettings={calibration}
        onSave={handleSaveCalibration}
      />
    </div>
  );
}

export default App;
