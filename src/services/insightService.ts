import { SoilInsight, SoilMoistureReading } from '../types/soil';

export function calculateSoilInsights(readings: SoilMoistureReading[]): SoilInsight {
  if (readings.length === 0) {
    return {
      category: 'optimal',
      badgeLabel: 'Aguardando Leitura',
      badgeVariant: 'info',
      statusSummary: 'Aguardando o envio do primeiro pacote de dados via porta serial do ESP32.',
      irrigationRecommendation: 'Conecte o ESP32 para diagnosticar a necessidade hídrica.',
      waterAvailability: 'Sem dados de umidade disponíveis.',
      actionGuide: 'Conecte o ESP32 ao computador via USB para iniciar a telemetria em tempo real.',
      trend: 'stable',
      trendText: 'Sem dados suficientes para cálculo de tendência.',
    };
  }

  const latest = readings[readings.length - 1].value;

  // Calculate trend across last readings (up to 8 samples)
  let trend: 'falling' | 'stable' | 'rising' = 'stable';
  let trendText = 'Umidade estabilizada na zona de raízes.';

  if (readings.length >= 3) {
    const recentSample = readings.slice(-6);
    const firstVal = recentSample[0].value;
    const lastVal = recentSample[recentSample.length - 1].value;
    const diff = Math.round((lastVal - firstVal) * 10) / 10;

    if (diff <= -1.2) {
      trend = 'falling';
      trendText = `Declínio de ${Math.abs(diff)}% detectado (evapotranspiração da cultura em andamento).`;
    } else if (diff >= 1.5) {
      trend = 'rising';
      trendText = `Acréscimo de ${diff}% detectado (infiltração por irrigação ou chuva recente).`;
    } else {
      trend = 'stable';
      trendText = 'Umidade estável com baixa oscilação nas últimas medições.';
    }
  }

  // Categories
  if (latest < 30.0) {
    return {
      category: 'dry',
      badgeLabel: 'Solo Seco · Déficit Hídrico',
      badgeVariant: 'warning',
      statusSummary: `Umidade atual em ${latest.toFixed(1)}%. O teor de água está abaixo da faixa de segurança hídrica, aproximando-se da tensão limite de murcha.`,
      irrigationRecommendation: 'Irrigação Imediata Recomendada',
      waterAvailability: 'Água residual retida com alta sucção no solo. Dificuldade de absorção pelo sistema radicular.',
      actionGuide: 'Acionar turno de irrigação para repor a lâmina hídrica até a faixa de 50% a 65%. Evitar prolongar o estresse para não prejudicar a fotossíntese.',
      trend,
      trendText,
    };
  }

  if (latest > 70.0) {
    return {
      category: 'saturated',
      badgeLabel: 'Solo Saturado · Risco de Encharcamento',
      badgeVariant: 'info',
      statusSummary: `Umidade atual em ${latest.toFixed(1)}%. Macroporos do solo preenchidos com excesso de água livre gravitacional.`,
      irrigationRecommendation: 'Suspender Toda e Qualquer Irrigação',
      waterAvailability: 'Saturação hídrica plena. Baixa disponibilidade de oxigênio gasoso na rizosfera.',
      actionGuide: 'Manter sistemas de aspersão/gotejamento desligados. Acompanhar a drenagem natural da área para prevenir anóxia radicular e proliferação de fungos.',
      trend,
      trendText,
    };
  }

  // 30% to 70%
  return {
    category: 'optimal',
    badgeLabel: 'Ideal · Capacidade de Campo',
    badgeVariant: 'success',
    statusSummary: `Umidade atual em ${latest.toFixed(1)}%. Proporção ideal de água capilar disponível e oxigênio para desenvolvimento radicular pleno.`,
    irrigationRecommendation: 'Irrigação Desnecessária (Em Espera)',
    waterAvailability: 'Água Prontamente Disponível (APD) em níveis ideais de consumo vegetal.',
    actionGuide: 'Manter irrigação desligada. O manejo atual preserva 100% dos recursos hídricos e evita lixiviação de nutrientes.',
    trend,
    trendText,
  };
}
