import { SoilInsight, SoilMoistureReading, WaterSavingsEstimate } from '../types/soil';

export const IRRIGATED_AREA_PRESETS = [
  { id: 'small', label: 'Horta / Estufa (250 m²)', areaM2: 250, litersPerM2: 4 },
  { id: 'medium', label: 'Talhão Médio (1.000 m²)', areaM2: 1000, litersPerM2: 4 },
  { id: 'large', label: 'Talhão Amplo (5.000 m²)', areaM2: 5000, litersPerM2: 4 },
  { id: 'hectare', label: '1 Hectare (10.000 m²)', areaM2: 10000, litersPerM2: 4 },
] as const;

export type AreaPresetId = (typeof IRRIGATED_AREA_PRESETS)[number]['id'];

/**
 * Computes estimated liters of water saved compared to a traditional fixed-timer irrigation schedule,
 * directly driven by the current agronomic SoilInsight and the recorded moisture readings.
 */
export function calculateWaterSavings(
  readings: SoilMoistureReading[],
  insight: SoilInsight,
  fixedDailyLiters: number
): WaterSavingsEstimate {
  if (readings.length === 0) {
    return {
      hasData: false,
      fixedDailyLiters,
      smartDailyLiters: 0,
      savedDailyLiters: 0,
      reductionPercent: 0,
      projectedMonthlySavedLiters: 0,
      historicalSavedLiters: 0,
      avoidedTurnsCount: 0,
      totalSamples: 0,
      statusLabel: 'Aguardando Leituras',
      explanation:
        'Assim que as leituras de umidade chegarem, o sistema calculará os litros economizados em relação ao temporizador fixo.',
    };
  }

  const latest = readings[readings.length - 1].value;

  // Determine water demand for today based on the current sensor insight
  let smartDailyLiters = 0;
  let statusLabel = '';
  let explanation = '';

  if (insight.category === 'saturated') {
    smartDailyLiters = 0;
    statusLabel = 'Economia Total (Solo Saturado)';
    explanation =
      'Irrigação 100% suspensa pelo diagnóstico de saturação. Um temporizador fixo desperdiçaria toda a lâmina diária e agravaria o encharcamento.';
  } else if (insight.category === 'optimal') {
    smartDailyLiters = 0;
    statusLabel = 'Economia Total (Capacidade de Campo)';
    explanation =
      'O solo possui água prontamente disponível para as raízes. O turno do temporizador fixo é dispensado hoje sem perda produtiva.';
  } else {
    // Soil is dry (< 30%): smart irrigation replenishes only the deficit up to ideal 55% field capacity
    const targetMoisture = 55;
    const deficitFraction = Math.min(1, Math.max(0.25, (targetMoisture - latest) / targetMoisture));
    smartDailyLiters = Math.round(fixedDailyLiters * deficitFraction);
    statusLabel = 'Reposição Controlada por Demanda';
    explanation = `Déficit hídrico detectado (${latest.toFixed(1)}%). A irrigação sob demanda aplica apenas o volume exato para retornar à capacidade de campo.`;
  }

  const savedDailyLiters = Math.max(0, Math.round(fixedDailyLiters - smartDailyLiters));
  const reductionPercent =
    fixedDailyLiters > 0 ? Math.round((savedDailyLiters / fixedDailyLiters) * 100) : 0;

  // Calculate empirical efficiency across all recorded readings
  let avoidedTurnsCount = 0;
  let totalEfficiencyScore = 0;

  for (const reading of readings) {
    if (reading.value >= 30) {
      avoidedTurnsCount += 1;
      totalEfficiencyScore += 1;
    } else {
      const deficitFraction = Math.min(1, Math.max(0.25, (55 - reading.value) / 55));
      totalEfficiencyScore += 1 - deficitFraction;
    }
  }

  const avgReductionRatio = totalEfficiencyScore / readings.length;
  // Estimate historical window volume: each reading represents an evaluation interval,
  // or if timestamps span multiple days, scale by elapsed days (minimum 1 day cycle for current session)
  const firstTime = readings[0].timestamp.getTime();
  const lastTime = readings[readings.length - 1].timestamp.getTime();
  const elapsedDays = Math.max(1, (lastTime - firstTime) / (1000 * 60 * 60 * 24));

  const historicalSavedLiters = Math.round(fixedDailyLiters * elapsedDays * avgReductionRatio);
  const projectedMonthlySavedLiters = Math.round(fixedDailyLiters * 30 * avgReductionRatio);

  return {
    hasData: true,
    fixedDailyLiters,
    smartDailyLiters,
    savedDailyLiters,
    reductionPercent,
    projectedMonthlySavedLiters,
    historicalSavedLiters,
    avoidedTurnsCount,
    totalSamples: readings.length,
    statusLabel,
    explanation,
  };
}
