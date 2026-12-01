import { CharacterAdvice, ModuloInfo, SoilMoistureReading, WeatherData } from '../types/soil';
import alertImage from '../assets/images/personagem_alerta_irrigar_1796148770370.jpg';
import optimalImage from '../assets/images/personagem_ideal_verde_1796148771024.jpg';
import rainImage from '../assets/images/personagem_chuva_pausa_1796148771554.jpg';

export function isModuleOnline(mod: ModuloInfo, nowMs = Date.now()): boolean {
  if (!mod.ultimaComunicacao) return false;
  const maxOfflineMs = Math.max(mod.intervaloMinutos * 2.5, 45) * 60 * 1000;
  return nowMs - mod.ultimaComunicacao.getTime() <= maxOfflineMs;
}

export function computeCharacterAdvice(params: {
  modules: ModuloInfo[];
  latestByModule: Map<number, SoilMoistureReading>;
  allReadings: SoilMoistureReading[];
  weather: WeatherData | null;
}): CharacterAdvice {
  const { modules, latestByModule, allReadings, weather } = params;
  const nowMs = Date.now();

  const onlineModules = modules.filter((m) => isModuleOnline(m, nowMs));
  const latestValues: number[] = [];

  for (const mod of modules) {
    const r = latestByModule.get(mod.id);
    if (r) latestValues.push(r.value);
  }

  if (latestValues.length === 0 && allReadings.length > 0) {
    latestValues.push(allReadings[allReadings.length - 1].value);
  }

  const avgMoisture =
    latestValues.length > 0
      ? Math.round((latestValues.reduce((acc, v) => acc + v, 0) / latestValues.length) * 10) / 10
      : null;

  const isRainingNow = Boolean(weather?.isRainingNow);
  const rainProbToday = weather?.rainProbabilityToday ?? 0;
  const rainProbTomorrow = weather?.rainProbabilityTomorrow ?? 0;
  const rainExpectedSoon = Boolean(weather?.rainExpectedSoon);
  const cityLabel = weather?.city || 'sua região';

  // Case 1: Communication offline across all registered modules
  if (modules.length > 0 && onlineModules.length === 0) {
    const lastStr = avgMoisture !== null ? `Última umidade registrada: ${avgMoisture}%.` : 'Sem leitura recente.';
    let rainHint = '';
    if (weather) {
      if (isRainingNow) {
        rainHint = ` No clima de ${cityLabel}, há chuva ativa agora (${rainProbToday}% hoje) — irrigação deve permanecer pausada.`;
      } else if (rainExpectedSoon) {
        rainHint = ` Previsão em ${cityLabel} aponta ${Math.max(rainProbToday, rainProbTomorrow)}% de chance de chuva — aguarde antes de irrigar.`;
      } else if (avgMoisture !== null && avgMoisture < 30) {
        rainHint = ` O último valor estava seco (${avgMoisture}%) e sem chuva prevista em ${cityLabel} — valide o campo antes de irrigar.`;
      }
    }

    return {
      situation: 'offline',
      recommendationTag: 'Atenção · Falha de Comunicação',
      headline: 'Falha crítica de comunicação nos módulos.',
      speechText: `Todos os ${modules.length} módulo(s) estão sem sinal recente no Gateway. ${lastStr}${rainHint}`,
      subDetail: 'Verifique bateria, alimentação do Gateway ou execute uma Varredura / Leitura na Central de Controle.',
      imageUrl: alertImage,
      bannerBgClass: 'bg-gradient-to-r from-[#261217] via-[#1c1116] to-[#261217]',
      bannerBorderClass: 'border-rose-500/35',
      accentTextClass: 'text-rose-200',
      badgeBgClass: 'bg-rose-500/20 text-rose-200 border-rose-400/30',
    };
  }

  // Case 2: No telemetry yet
  if (avgMoisture === null) {
    return {
      situation: rainExpectedSoon ? 'hold_rain' : 'optimal',
      recommendationTag: 'Aguardando Telemetria',
      headline: 'Conectado e aguardando primeira leitura do solo.',
      speechText: weather
        ? `Clima em ${cityLabel}: ${weather.currentTemp}°C (${weather.conditionLabel}, chuva hoje ${rainProbToday}%). Assim que o sensor enviar umidade, informarei se deve irrigar.`
        : 'Conecte o Gateway, o sensor USB ou ligue o ESP32 simulado para iniciar a análise hídrica.',
      subDetail: 'Envie uma leitura manual ou clique em "Solicitar leitura" para calibrar a decisão imediata.',
      imageUrl: rainExpectedSoon ? rainImage : optimalImage,
      bannerBgClass: rainExpectedSoon
        ? 'bg-gradient-to-r from-[#0e2236] via-[#112a42] to-[#0e2236]'
        : 'bg-gradient-to-r from-[#0c2319] via-[#102d20] to-[#0c2319]',
      bannerBorderClass: rainExpectedSoon ? 'border-sky-500/30' : 'border-emerald-500/30',
      accentTextClass: rainExpectedSoon ? 'text-sky-200' : 'text-emerald-200',
      badgeBgClass: rainExpectedSoon
        ? 'bg-sky-500/20 text-sky-200 border-sky-400/30'
        : 'bg-emerald-500/20 text-emerald-200 border-emerald-400/30',
    };
  }

  // Case 3: Soil Saturated (> 70%) OR Raining Now
  if (avgMoisture > 70 || isRainingNow) {
    const reason = isRainingNow
      ? `Está chovendo agora em ${cityLabel} (${weather?.currentRainMm ?? 0} mm, chance ${rainProbToday}% hoje) e a umidade do solo marca ${avgMoisture}%.`
      : `A umidade média do solo está elevada em ${avgMoisture}% (acima de 70%, faixa de saturação).`;

    return {
      situation: 'hold_rain',
      recommendationTag: 'Não Irrigar · Suspensão Climática',
      headline: 'Irrigação NÃO recomendada no momento.',
      speechText: `${reason} Mantenha as válvulas fechadas para evitar encharcamento das raízes e desperdício de água.`,
      subDetail: `Previsão amanhã em ${cityLabel}: ${rainProbTomorrow}% de probabilidade de chuva.`,
      imageUrl: rainImage,
      bannerBgClass: 'bg-gradient-to-r from-[#0c2238] via-[#122e4a] to-[#0c2238]',
      bannerBorderClass: 'border-sky-400/35',
      accentTextClass: 'text-sky-100',
      badgeBgClass: 'bg-sky-500/20 text-sky-200 border-sky-400/35',
    };
  }

  // Case 4: Soil is Dry (< 30%)
  if (avgMoisture < 30) {
    if (rainExpectedSoon) {
      return {
        situation: 'hold_rain',
        recommendationTag: 'Aguardar Chuva · Não Irrigar',
        headline: 'Solo seco, mas há chuva prevista — segure a irrigação.',
        speechText: `O solo está seco (${avgMoisture}%), porém ${cityLabel} tem ${Math.max(
          rainProbToday,
          rainProbTomorrow
        )}% de chance de chuva nas próximas horas. Recomendo aguardar a precipitação natural para economizar água.`,
        subDetail: `Caso a chuva não se confirme nas próximas horas, acione turno leve até atingir 50–60%.`,
        imageUrl: rainImage,
        bannerBgClass: 'bg-gradient-to-r from-[#0d2236] via-[#13314d] to-[#0d2236]',
        bannerBorderClass: 'border-sky-400/35',
        accentTextClass: 'text-sky-100',
        badgeBgClass: 'bg-sky-500/20 text-sky-200 border-sky-400/35',
      };
    }

    return {
      situation: 'irrigate',
      recommendationTag: 'Irrigação Recomendada',
      headline: 'Recomendo iniciar a irrigação agora.',
      speechText: `A umidade média do solo caiu para ${avgMoisture}% (abaixo do limite mínimo de 30%) e não há chuva prevista para ${cityLabel} (${rainProbToday}% hoje / ${rainProbTomorrow}% amanhã).`,
      subDetail: 'Aplique lâmina controlada até o solo retornar à capacidade de campo (entre 45% e 60%).',
      imageUrl: alertImage,
      bannerBgClass: 'bg-gradient-to-r from-[#2e1712] via-[#381d14] to-[#2a1510]',
      bannerBorderClass: 'border-amber-500/40',
      accentTextClass: 'text-amber-100',
      badgeBgClass: 'bg-amber-500/20 text-amber-200 border-amber-400/35',
    };
  }

  // Case 5: Optimal Soil Moisture (30% - 70%)
  if (rainExpectedSoon) {
    return {
      situation: 'hold_rain',
      recommendationTag: 'Não Irrigar · Solo Ideal + Chuva Prevista',
      headline: 'Irrigação dispensada — solo ideal e chuva a caminho.',
      speechText: `Umidade média em ${avgMoisture}% (faixa ideal) e previsão de chuva em ${cityLabel} (${Math.max(
        rainProbToday,
        rainProbTomorrow
      )}%). Nenhuma irrigação é necessária.`,
      subDetail: `Temperatura atual de ${weather?.currentTemp ?? '--'}°C com umidade do ar em ${weather?.airHumidity ?? '--'}%.`,
      imageUrl: rainImage,
      bannerBgClass: 'bg-gradient-to-r from-[#0c2335] via-[#102d42] to-[#0c2335]',
      bannerBorderClass: 'border-sky-500/35',
      accentTextClass: 'text-sky-100',
      badgeBgClass: 'bg-sky-500/20 text-sky-200 border-sky-400/30',
    };
  }

  return {
    situation: 'optimal',
    recommendationTag: 'Não Irrigar · Condição Ideal',
    headline: 'Solo em capacidade de campo — irrigação desnecessária.',
    speechText: `A umidade média está em ${avgMoisture}%, garantindo água disponível para as raízes sem risco de estresse hídrico. Clima em ${cityLabel}: ${
      weather ? `${weather.currentTemp}°C (${weather.conditionLabel})` : 'estável'
    }.`,
    subDetail: 'Temporizador fixo dispensado hoje, gerando economia máxima de água e energia.',
    imageUrl: optimalImage,
    bannerBgClass: 'bg-gradient-to-r from-[#0a261a] via-[#0f3424] to-[#0a261a]',
    bannerBorderClass: 'border-emerald-500/35',
    accentTextClass: 'text-emerald-100',
    badgeBgClass: 'bg-emerald-500/20 text-emerald-200 border-emerald-400/35',
  };
}
