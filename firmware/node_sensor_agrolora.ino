// ======================================================================
// NODE SENSOR DE SOLO - AgroLoRa (Suporte LoRa SX1262 OU Bluetooth BLE)
// Sensor: Capacitivo v2.0 (ligado em 3.3V, GND, AOUT -> PINO_SENSOR ADC1)
// Protocolo idêntico ao Gateway Heltec V4:
//   HELLO|<UID>|<intervalo>  ->  ASSIGN|<UID>|<id>
//   D|<id>|<umidade>|<bateria> -> C|<id>|R | C|<id>|I|<min> | N|<id>
//   A|<id>|R|0  ou  A|<id>|I|<min>
// ======================================================================
// --- ESCOLHA DO TRANSPORTE DO NODE ---
// 1 = LoRa SX1262 (longa distância)
// 2 = Bluetooth BLE (curta distância / sem rádio LoRa)
#define MODO_TRANSPORTE 1

#include <Arduino.h>
#include <Preferences.h>

#if MODO_TRANSPORTE == 1
  #include <RadioLib.h>
#elif MODO_TRANSPORTE == 2
  #include <BLEDevice.h>
  #include <BLEClient.h>
  #include <BLEUtils.h>
  #include <BLERemoteCharacteristic.h>
#endif

// --- PINAGEM DO SENSOR CAPACITIVO v2.0 E BATERIA ---
// Heltec V3/V4 (ESP32-S3): use GPIO 4 (ADC1 livre).
// ESP32 clássico (WROOM-32): use GPIO 34 (ADC1_CH6).
#define PINO_SENSOR   4
#define PINO_BATERIA  1       // Heltec V3/V4 VBAT ADC (ou divisor resistivo em ESP32 comum)
#define PINO_VBAT_CTRL 37     // LOW ativa divisor na Heltec V3/V4 (-1 se não usar)

// --- PINOUT LORA SX1262 (Heltec V3/V4) ---
#define LORA_NSS  8
#define LORA_DIO1 14
#define LORA_NRST 12
#define LORA_BUSY 13

// --- CALIBRAÇÃO SENSOR CAPACITIVO v2.0 (12 bits: 0..4095) ---
#define VALOR_AR_SECO   3150  // Ajuste após testar no ar seco (0%)
#define VALOR_AGUA      1380  // Ajuste após testar na água (100%)

// --- UUIDs BLE (Idênticos ao Gateway) ---
#define BLE_SERVICE_UUID   "4fafc201-1fb5-459e-8fcc-c5c9c331914b"
#define BLE_CHAR_RX_UUID   "beb5483e-36e1-4688-b7f5-ea07361b26a8"
#define BLE_CHAR_TX_UUID   "1c95d5e3-d8f7-413a-bf3d-7a2e5d7be87e"

#define INTERVALO_INICIAL_MIN 10
#define LIMPAR_ID_SALVO false  // true por 1 gravação para forçar novo pareamento

Preferences prefs;
#if MODO_TRANSPORTE == 1
SX1262 radio = new Module(LORA_NSS, LORA_DIO1, LORA_NRST, LORA_BUSY);
#elif MODO_TRANSPORTE == 2
// --- ESTADO BLE ---
BLERemoteCharacteristic* pRemoteRx = nullptr;
BLERemoteCharacteristic* pRemoteTx = nullptr;
BLEClient* pClient = nullptr;
String respostaBle = "";
volatile bool recebeuBle = false;
#endif

int nodeId = 0;
int intervaloMin = INTERVALO_INICIAL_MIN;
String nodeUid = "";

String obterUID12() {
  uint64_t mac = ESP.getEfuseMac();
  char buf[13];
  snprintf(buf, sizeof(buf), "%04X%08X", (uint16_t)(mac >> 32), (uint32_t)mac);
  return String(buf);
}

int lerUmidadeCapacitivo() {
  const int amostras = 15;
  long soma = 0;
  for (int i = 0; i < amostras; i++) {
    soma += analogRead(PINO_SENSOR);
    delay(15);
  }
  int adc = soma / amostras;
  float pct = (float)(VALOR_AR_SECO - adc) / (float)(VALOR_AR_SECO - VALOR_AGUA) * 100.0f;
  if (pct < 0) pct = 0;
  if (pct > 100) pct = 100;
  Serial.printf("[Sensor] ADC=%d -> Umidade=%d%%\n", adc, (int)round(pct));
  return (int)round(pct);
}

int lerBateriaPct() {
  if (PINO_VBAT_CTRL >= 0) {
    pinMode(PINO_VBAT_CTRL, OUTPUT);
    digitalWrite(PINO_VBAT_CTRL, LOW);
    delay(10);
  }
  int raw = analogRead(PINO_BATERIA);
  if (PINO_VBAT_CTRL >= 0) {
    digitalWrite(PINO_VBAT_CTRL, HIGH);
  }
  // Estimativa padrão para LiPo 3.2V (0%) a 4.2V (100%) com divisor
  float v = (raw / 4095.0f) * 3.3f * 4.9f; // Fator típico Heltec V3/V4 (ajuste conforme seu divisor)
  int pct = (int)round(((v - 3.2f) / (4.2f - 3.2f)) * 100.0f);
  if (pct < 0) pct = 0;
  if (pct > 100) pct = 100;
  return pct;
}

// ==========================================
// CAMADA DE TRANSPORTE (LoRa / BLE)
// ==========================================
#if MODO_TRANSPORTE == 2
void bleNotifyCallback(BLERemoteCharacteristic* pChar, uint8_t* pData, size_t len, bool isNotify) {
  String msg = "";
  for (size_t i = 0; i < len; i++) msg += (char)pData[i];
  msg.trim();
  respostaBle = msg;
  recebeuBle = true;
}

bool conectarBleGateway() {
  BLEDevice::init("");
  BLEScan* pScan = BLEDevice::getScan();
  pScan->setActiveScan(true);
  BLEScanResults* results = pScan->start(5, false);

  BLEAdvertisedDevice* gwDevice = nullptr;
  for (int i = 0; i < results->getCount(); i++) {
    BLEAdvertisedDevice dev = results->getDevice(i);
    if (dev.haveServiceUUID() && dev.isAdvertisingService(BLEUUID(BLE_SERVICE_UUID))) {
      gwDevice = new BLEAdvertisedDevice(dev);
      break;
    }
  }
  if (!gwDevice) return false;

  pClient = BLEDevice::createClient();
  if (!pClient->connect(gwDevice)) return false;

  BLERemoteService* pService = pClient->getService(BLE_SERVICE_UUID);
  if (!pService) return false;

  pRemoteRx = pService->getCharacteristic(BLE_CHAR_RX_UUID);
  pRemoteTx = pService->getCharacteristic(BLE_CHAR_TX_UUID);
  if (!pRemoteRx || !pRemoteTx) return false;

  if (pRemoteTx->canNotify()) {
    pRemoteTx->registerForNotify(bleNotifyCallback);
  }
  return true;
}
#endif

bool enviarEAguardar(String msg, String& resposta, unsigned long timeoutMs = 3500) {
#if MODO_TRANSPORTE == 1
  radio.transmit(msg);
  Serial.println("TX LoRa: " + msg);
  unsigned long ini = millis();
  while (millis() - ini < timeoutMs) {
    String rx;
    if (radio.receive(rx) == RADIOLIB_ERR_NONE && rx.length() > 0) {
      resposta = rx;
      Serial.println("RX LoRa: " + rx);
      return true;
    }
    delay(10);
  }
  return false;
#else
  if (!pClient || !pClient->isConnected()) {
    if (!conectarBleGateway()) return false;
  }
  recebeuBle = false;
  respostaBle = "";
  pRemoteRx->writeValue(msg.c_str(), msg.length());
  Serial.println("TX BLE: " + msg);

  unsigned long ini = millis();
  while (millis() - ini < timeoutMs) {
    if (recebeuBle) {
      resposta = respostaBle;
      Serial.println("RX BLE: " + resposta);
      return true;
    }
    delay(10);
  }
  return false;
#endif
}

// ==========================================
// PAREAMENTO E CICLO DE OPERAÇÃO
// ==========================================
void parearComGateway() {
  Serial.println("Iniciando pareamento HELLO -> ASSIGN...");
  while (nodeId <= 0) {
    String rx;
    String hello = "HELLO|" + nodeUid + "|" + String(intervaloMin);
    if (enviarEAguardar(hello, rx, 4000)) {
      String prefix = "ASSIGN|" + nodeUid + "|";
      if (rx.startsWith(prefix)) {
        nodeId = rx.substring(prefix.length()).toInt();
        if (nodeId > 0) {
          prefs.begin("node_cfg", false);
          prefs.putInt("id", nodeId);
          prefs.end();
          Serial.printf("Pareado com sucesso! Novo ID = %d\n", nodeId);
          break;
        }
      }
    }
    delay(3000);
  }
}

void processarComandosGateway(String respostaInicial) {
  String rx = respostaInicial;
  for (int tentativa = 0; tentativa < 6; tentativa++) {
    if (rx.startsWith("N|" + String(nodeId))) {
      Serial.println("Sem comandos pendentes.");
      break;
    }

    if (rx.startsWith("C|" + String(nodeId) + "|R")) {
      int u = lerUmidadeCapacitivo();
      int b = lerBateriaPct();
      String ack = "A|" + String(nodeId) + "|R|0";
      String nextRx;
      enviarEAguardar(ack, nextRx, 3500);

      // Envia a leitura atual solicitada
      String dados = "D|" + String(nodeId) + "|" + String(u) + "|" + String(b);
      enviarEAguardar(dados, rx, 3500);
      continue;
    }

    if (rx.startsWith("C|" + String(nodeId) + "|I|")) {
      int novoMin = rx.substring(rx.lastIndexOf('|') + 1).toInt();
      if (novoMin >= 1 && novoMin <= 1440) {
        intervaloMin = novoMin;
        prefs.begin("node_cfg", false);
        prefs.putInt("intervalo", intervaloMin);
        prefs.end();
        Serial.printf("Novo intervalo salvo: %d min\n", intervaloMin);
      }
      String ack = "A|" + String(nodeId) + "|I|" + String(intervaloMin);
      String nextRx;
      if (enviarEAguardar(ack, nextRx, 3500)) {
        rx = nextRx;
        continue;
      }
    }
    break;
  }
}

void setup() {
  Serial.begin(115200);
  delay(200);

  analogReadResolution(12);
  analogSetAttenuation(ADC_11db);

  nodeUid = obterUID12();
  prefs.begin("node_cfg", false);
  if (LIMPAR_ID_SALVO) prefs.clear();
  nodeId = prefs.getInt("id", 0);
  intervaloMin = prefs.getInt("intervalo", INTERVALO_INICIAL_MIN);
  prefs.end();

#if MODO_TRANSPORTE == 1
  ConfigLoRa_t config = {};
  if (radio.begin(config) == RADIOLIB_ERR_NONE) {
    radio.setFrequency(915.0f);
    radio.setBandwidth(125.0f);
    radio.setSpreadingFactor(9);
    radio.setCodingRate(7);
    radio.setSyncWord(0x12);
    radio.setPreambleLength(8);
    radio.setOutputPower(10);
  } else {
    Serial.println("Falha ao inicializar LoRa SX1262");
    esp_sleep_enable_timer_wakeup(60ULL * 1000000ULL);
    esp_deep_sleep_start();
  }
#endif

  if (nodeId <= 0) {
    parearComGateway();
  }

  int umidade = lerUmidadeCapacitivo();
  int bateria = lerBateriaPct();
  String pacoteDados = "D|" + String(nodeId) + "|" + String(umidade) + "|" + String(bateria);

  String resposta;
  if (enviarEAguardar(pacoteDados, resposta, 4000)) {
    processarComandosGateway(resposta);
  } else {
    Serial.println("Sem resposta do Gateway neste ciclo.");
  }

#if MODO_TRANSPORTE == 2
  if (pClient && pClient->isConnected()) pClient->disconnect();
#endif

  Serial.printf("Entrando em Deep Sleep por %d min...\n", intervaloMin);
  Serial.flush();
  esp_sleep_enable_timer_wakeup((uint64_t)intervaloMin * 60ULL * 1000000ULL);
  esp_deep_sleep_start();
}

void loop() {
  // O Node opera em ciclo único + Deep Sleep para máxima economia de bateria
}
