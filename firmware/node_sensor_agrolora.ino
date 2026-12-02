// ======================================================================
// NODE SENSOR DE SOLO - AgroLoRa (Bluetooth BLE ou LoRa SX1262)
// Sensor: Capacitivo v2.0 (3.3V, GND, AOUT -> PINO_SENSOR ADC1)
//
// Protocolo idêntico ao Gateway Heltec V4:
//   HELLO|<UID>|<intervalo>     ->  ASSIGN|<UID>|<id>
//   D|<id>|<umidade>|<bateria>  ->  C|<id>|R | C|<id>|I|<min> | N|<id>
//   Q|<id>                      ->  consulta rápida de comandos pendentes
//   A|<id>|R|0  ou  A|<id>|I|<min>
// ======================================================================
// --- ESCOLHA DO TRANSPORTE DO NODE ---
// 1 = LoRa SX1262 (longa distância)
// 2 = Bluetooth BLE (conecta no AgroLoRa-Gateway)
#define MODO_TRANSPORTE 2

// --- MODO DE ENERGIA DO NODE ---
// false = Modo Contínuo/Bancada: consulta comandos a cada 8s via Q|<id>
//         e envia telemetria a cada intervaloMin.
// true  = Modo Deep Sleep (campo): dorme intervaloMin após cada ciclo.
#define USAR_DEEP_SLEEP false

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
#define PINO_SENSOR    4
#define PINO_BATERIA   1      // Heltec V3/V4 VBAT ADC
#define PINO_VBAT_CTRL 37     // LOW ativa divisor na Heltec V3/V4 (-1 se não usar)

// --- PINOUT LORA SX1262 (Heltec V3/V4) ---
#define LORA_NSS  8
#define LORA_DIO1 14
#define LORA_NRST 12
#define LORA_BUSY 13

// --- CALIBRAÇÃO SENSOR CAPACITIVO v2.0 (12 bits: 0..4095) ---
#define VALOR_AR_SECO   3150  // 0% umidade
#define VALOR_AGUA      1380  // 100% umidade

// --- UUIDs BLE (Idênticos ao Gateway) ---
#define BLE_SERVICE_UUID   "4fafc201-1fb5-459e-8fcc-c5c9c331914b"
#define BLE_CHAR_RX_UUID   "beb5483e-36e1-4688-b7f5-ea07361b26a8"
#define BLE_CHAR_TX_UUID   "1c95d5e3-d8f7-413a-bf3d-7a2e5d7be87e"

#define INTERVALO_INICIAL_MIN 10
#define INTERVALO_POLL_CMD_MS 8000
#define LIMPAR_ID_SALVO false

Preferences prefs;
#if MODO_TRANSPORTE == 1
SX1262 radio = new Module(LORA_NSS, LORA_DIO1, LORA_NRST, LORA_BUSY);
#elif MODO_TRANSPORTE == 2
BLEAdvertisedDevice* gwDevice = nullptr;
BLEClient* pClient = nullptr;
BLERemoteCharacteristic* pRemoteRx = nullptr;
BLERemoteCharacteristic* pRemoteTx = nullptr;
String respostaBle = "";
volatile bool recebeuBle = false;
#endif

int nodeId = 0;
int intervaloMin = INTERVALO_INICIAL_MIN;
String nodeUid = "";

unsigned long ultimaTelemetriaMs = 0;
unsigned long ultimoPollCmdMs = 0;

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
  float v = (raw / 4095.0f) * 3.3f * 4.9f;
  int pct = (int)round(((v - 3.2f) / (4.2f - 3.2f)) * 100.0f);
  if (pct < 0) pct = 0;
  if (pct > 100) pct = 100;
  return pct;
}

// ==========================================
// CAMADA DE TRANSPORTE (BLE / LoRa)
// ==========================================
#if MODO_TRANSPORTE == 2
void bleNotifyCallback(BLERemoteCharacteristic* pChar, uint8_t* pData, size_t len, bool isNotify) {
  String msg = "";
  for (size_t i = 0; i < len; i++) msg += (char)pData[i];
  msg.trim();
  respostaBle = msg;
  recebeuBle = true;
}

bool buscarGatewayBle() {
  if (gwDevice != nullptr) {
    delete gwDevice;
    gwDevice = nullptr;
  }

  Serial.println("[BLE] Escaneando AgroLoRa-Gateway...");
  BLEScan* pScan = BLEDevice::getScan();
  pScan->setActiveScan(true);
  pScan->setInterval(100);
  pScan->setWindow(99);
  BLEScanResults* results = pScan->start(4, false);

  for (int i = 0; i < results->getCount(); i++) {
    BLEAdvertisedDevice dev = results->getDevice(i);
    if (dev.haveServiceUUID() && dev.isAdvertisingService(BLEUUID(BLE_SERVICE_UUID))) {
      gwDevice = new BLEAdvertisedDevice(dev);
      Serial.println("[BLE] Gateway encontrado: " + String(dev.getAddress().toString().c_str()));
      break;
    }
  }
  pScan->clearResults();
  return gwDevice != nullptr;
}

bool conectarBleGateway() {
  if (pClient != nullptr && pClient->isConnected()) return true;

  if (gwDevice == nullptr && !buscarGatewayBle()) {
    return false;
  }

  if (pClient == nullptr) {
    pClient = BLEDevice::createClient();
  }

  if (!pClient->connect(gwDevice)) {
    Serial.println("[BLE] Falha ao conectar, re-escaneando na próxima tentativa.");
    delete gwDevice;
    gwDevice = nullptr;
    return false;
  }

  pClient->setMTU(128); // Permite pacotes completos (> 20 bytes) sem truncar

  BLERemoteService* pService = pClient->getService(BLE_SERVICE_UUID);
  if (!pService) {
    pClient->disconnect();
    return false;
  }

  pRemoteRx = pService->getCharacteristic(BLE_CHAR_RX_UUID);
  pRemoteTx = pService->getCharacteristic(BLE_CHAR_TX_UUID);
  if (!pRemoteRx || !pRemoteTx) {
    pClient->disconnect();
    return false;
  }

  if (pRemoteTx->canNotify()) {
    pRemoteTx->registerForNotify(bleNotifyCallback);
    BLERemoteDescriptor* pCccd = pRemoteTx->getDescriptor(BLEUUID((uint16_t)0x2902));
    if (pCccd != nullptr) {
      uint8_t notifOn[2] = {0x01, 0x00};
      pCccd->writeValue(notifOn, 2, true);
    }
  }
  delay(80); // Garante CCCD ativo no servidor antes de enviar
  return true;
}

void desconectarBleGateway() {
  if (pClient != nullptr && pClient->isConnected()) {
    pClient->disconnect();
  }
  pRemoteRx = nullptr;
  pRemoteTx = nullptr;
}
#endif

bool enviarEAguardar(String msg, String& resposta, unsigned long timeoutMs = 3000) {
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
  if (!conectarBleGateway()) return false;

  recebeuBle = false;
  respostaBle = "";
  pRemoteRx->writeValue((uint8_t*)msg.c_str(), msg.length(), false);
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

bool enviarComRetry(String msg, String& resposta, int tentativas = 3, unsigned long timeoutMs = 2800) {
  for (int i = 0; i < tentativas; i++) {
    if (enviarEAguardar(msg, resposta, timeoutMs)) {
      return true;
    }
    Serial.printf("Sem resposta na tentativa %d/%d...\n", i + 1, tentativas);
#if MODO_TRANSPORTE == 2
    desconectarBleGateway();
#endif
    delay(500);
  }
  return false;
}

// ==========================================
// PAREAMENTO E CICLO DE OPERAÇÃO
// ==========================================
void parearComGateway() {
  Serial.println("Iniciando pareamento HELLO -> ASSIGN...");
  while (nodeId <= 0) {
    String rx;
    String hello = "HELLO|" + nodeUid + "|" + String(intervaloMin);
    if (enviarEAguardar(hello, rx, 3500)) {
      String prefix = "ASSIGN|" + nodeUid + "|";
      if (rx.startsWith(prefix)) {
        nodeId = rx.substring(prefix.length()).toInt();
        if (nodeId > 0) {
          prefs.begin("node_cfg", false);
          prefs.putInt("id", nodeId);
          prefs.end();
          Serial.printf("Pareado com sucesso! Novo ID = %d\n", nodeId);
          delay(250);
          break;
        }
      }
    }
#if MODO_TRANSPORTE == 2
    desconectarBleGateway();
#endif
    delay(2000);
  }
}

void processarComandosGateway(String respostaInicial) {
  String rx = respostaInicial;
  for (int tentativa = 0; tentativa < 8; tentativa++) {
    if (rx.startsWith("N|" + String(nodeId))) {
      Serial.println("Sem mais comandos pendentes.");
      break;
    }

    if (rx.startsWith("C|" + String(nodeId) + "|R")) {
      Serial.println("Executando comando: LEITURA ATUAL");
      int u = lerUmidadeCapacitivo();
      int b = lerBateriaPct();

      String ack = "A|" + String(nodeId) + "|R|0";
      String nextRx = "";
      enviarComRetry(ack, nextRx, 3, 2500);

      String dados = "D|" + String(nodeId) + "|" + String(u) + "|" + String(b);
      String rxDados = "";
      enviarComRetry(dados, rxDados, 3, 2500);

      if (rxDados.startsWith("C|")) rx = rxDados;
      else if (nextRx.startsWith("C|")) rx = nextRx;
      else rx = rxDados;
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
      String nextRx = "";
      if (enviarComRetry(ack, nextRx, 3, 2500)) {
        rx = nextRx;
        continue;
      }
    }
    break;
  }
}

void enviarLeituraCompleta() {
  int umidade = lerUmidadeCapacitivo();
  int bateria = lerBateriaPct();
  String pacoteDados = "D|" + String(nodeId) + "|" + String(umidade) + "|" + String(bateria);

  String resposta;
  if (enviarComRetry(pacoteDados, resposta, 3, 2800)) {
    processarComandosGateway(resposta);
  } else {
    Serial.println("Sem resposta do Gateway neste ciclo.");
  }
#if MODO_TRANSPORTE == 2
  desconectarBleGateway(); // Libera slot BLE para os outros Nodes
#endif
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
    delay(5000);
    ESP.restart();
  }
#elif MODO_TRANSPORTE == 2
  BLEDevice::init("");
  BLEDevice::setMTU(128);
#endif

  if (nodeId <= 0) {
    parearComGateway();
  }

  enviarLeituraCompleta();
  ultimaTelemetriaMs = millis();
  ultimoPollCmdMs = millis();

#if USAR_DEEP_SLEEP
  Serial.printf("Entrando em Deep Sleep por %d min...\n", intervaloMin);
  Serial.flush();
  esp_sleep_enable_timer_wakeup((uint64_t)intervaloMin * 60ULL * 1000000ULL);
  esp_deep_sleep_start();
#else
  Serial.printf("Modo contínuo BLE ativo (ID=%d, intervalo=%d min).\n", nodeId, intervaloMin);
#endif
}

void loop() {
#if !USAR_DEEP_SLEEP
  unsigned long agora = millis();
  unsigned long intervaloMs = (unsigned long)intervaloMin * 60000UL;

  // 1. Envio periódico de leitura conforme intervalo_minutos
  if (agora - ultimaTelemetriaMs >= intervaloMs) {
    ultimaTelemetriaMs = agora;
    ultimoPollCmdMs = agora;
    enviarLeituraCompleta();
    return;
  }

  // 2. Consulta rápida de comandos pendentes (desconecta em seguida para liberar outros Nodes)
  if (agora - ultimoPollCmdMs >= INTERVALO_POLL_CMD_MS) {
    ultimoPollCmdMs = agora;
    String rx;
    if (enviarEAguardar("Q|" + String(nodeId), rx, 2500)) {
      if (rx.startsWith("C|")) {
        processarComandosGateway(rx);
      }
    }
  #if MODO_TRANSPORTE == 2
    desconectarBleGateway();
  #endif
  }
#endif
}
