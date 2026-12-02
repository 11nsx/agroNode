// ======================================================================
// GATEWAY HELTEC V4 - AgroLoRa (Bluetooth BLE / LoRa SX1262 + CRUD Supabase)
// Responsável exclusivo pelo CRUD no Supabase (modulos, leituras, comandos)
// e pela comunicação com os N Nodes via BLE ou LoRa.
//
// Protocolo unificado (BLE e LoRa):
//   Node -> GW : HELLO|<UID>|<intervalo>     (pareamento, só na varredura)
//   GW -> Node : ASSIGN|<UID>|<id>
//   Node -> GW : D|<id>|<umidade>|<bateria>  (telemetria do Node)
//   Node -> GW : Q|<id>                      (consulta rápida de comandos)
//   GW -> Node : C|<id>|R                    (solicitar leitura atual)
//                C|<id>|I|<minutos>          (alterar intervalo)
//                N|<id>                      (nenhum comando)
//   Node -> GW : A|<id>|R|0  ou  A|<id>|I|<minutos>  (confirmação)
// ======================================================================

// --- MODO DE COMUNICAÇÃO COM OS NODES ---
// 1 = ativo, 0 = desativado
// Para usar BLE e LoRa juntos (ambos = 1), escolha na Arduino IDE:
// Ferramentas -> Partition Scheme -> Huge APP (3MB No OTA/1MB SPIFFS)
#define USAR_LORA 0
#define USAR_BLE  1

#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <HTTPClient.h>
#include <U8g2lib.h>
#include <Wire.h>
#include <ArduinoJson.h>
#include <Preferences.h>

#if USAR_LORA
  #include <RadioLib.h>
#endif

#if USAR_BLE
  #include <BLEDevice.h>
  #include <BLEServer.h>
  #include <BLEUtils.h>
  #include <BLE2902.h>
#endif

// --- PINOUT HELTEC V4 ---
#define LORA_NSS  8
#define LORA_DIO1 14
#define LORA_NRST 12
#define LORA_BUSY 13
#define OLED_SDA  17
#define OLED_SCL  18
#define OLED_RST  21
#define OLED_VEXT 36

// --- UUIDs BLE (Idênticos no código do Node) ---
#define BLE_SERVICE_UUID   "4fafc201-1fb5-459e-8fcc-c5c9c331914b"
#define BLE_CHAR_RX_UUID   "beb5483e-36e1-4688-b7f5-ea07361b26a8" // Node -> Gateway
#define BLE_CHAR_TX_UUID   "1c95d5e3-d8f7-413a-bf3d-7a2e5d7be87e" // Gateway -> Node

// --- CREDENCIAIS ---
const char* ssid = "LEVI";
const char* password = "guot0213";
const char* supabase_url = "https://dxlwlnacqqndfybzwxzp.supabase.co";
const char* supabase_key = "sb_publishable_7xPTdrImiUDmv4HeftIfRw_dWNRYpkJ";

// --- CONFIGURAÇÕES ---
#define INTERVALO_PADRAO 10          // min, se o Node não informar no HELLO
#define LIMPAR_TABELA_NODES false    // true por UMA gravação para esquecer UIDs
#define JANELA_CMD_MS 4500           // janela para troca rápida sem bloqueio HTTP

#if USAR_LORA
SX1262 radio = new Module(LORA_NSS, LORA_DIO1, LORA_NRST, LORA_BUSY);
#endif
U8G2_SSD1306_128X64_NONAME_F_HW_I2C u8g2(U8G2_R0, OLED_RST, OLED_SCL, OLED_SDA);
Preferences prefs;
WiFiClientSecure tlsClient;

#if USAR_BLE
BLEServer* pServer = nullptr;
BLECharacteristic* pTxChar = nullptr;
bool bleDeviceConnected = false;

#define MAX_BLE_FILA 12
String bleFila[MAX_BLE_FILA];
int bleIni = 0, bleQtd = 0;
portMUX_TYPE bleMux = portMUX_INITIALIZER_UNLOCKED;
#endif

// --- ESTADO GERAL ---
unsigned long ultimoCheckComandos = 0;
const int intervaloCheck = 5000;
bool modoPareamento = false;
unsigned long tempoFimPareamento = 0;
String comandoVarreduraId = "";
unsigned long janelaAte = 0;

// --- FILA DE COMANDOS PENDENTES (espelho do Supabase) ---
struct Cmd { bool ativo; String id; int modulo; char tipo; int valor; unsigned long enviadoEm; };
#define MAX_FILA 24
Cmd fila[MAX_FILA];

// --- TAREFAS HTTP ADIADAS (CRUD Supabase fora da janela RF) ---
struct Tarefa { char t; String s; int a; int b; };
#define MAX_TAREFAS 24
Tarefa tarefas[MAX_TAREFAS];
int tIni = 0, tQtd = 0;

enum CanalOrigem { CANAL_LORA, CANAL_BLE };

// --- PROTÓTIPOS ---
void atualizarTela(String linha1, String linha2);
void addHeaders(HTTPClient& http, bool json = false, const char* prefer = nullptr);
void checarComandosNuvem();
void marcarComandoStatus(String id_comando, String novoStatus);
void atualizarIntervalo(int modulo, int minutos);
void processarHello(String pacote, CanalOrigem canal);
void processarLeitura(String pacote);
int proximoId();
int moduloExiste(int id);
int inserirModulo(int id, int intervalo, int bateria = 100);
void enviarResposta(String msg, CanalOrigem canal);
void tratarPacoteRecebido(String pacote, CanalOrigem canal);
void tratarD(String pacote, CanalOrigem canal);
void tratarQuery(String pacote, CanalOrigem canal);
void tratarAck(String pacote, CanalOrigem canal);
bool entregarComando(int modulo, CanalOrigem canal);

#if USAR_BLE
class GatewayServerCallbacks : public BLEServerCallbacks {
  void onConnect(BLEServer* server) override {
    bleDeviceConnected = true;
    Serial.println("[BLE] Node conectado ao Gateway");
    BLEDevice::startAdvertising();
  }
  void onDisconnect(BLEServer* server) override {
    bleDeviceConnected = false;
    Serial.println("[BLE] Node desconectado");
    BLEDevice::startAdvertising();
  }
};

class GatewayRxCallbacks : public BLECharacteristicCallbacks {
  void onWrite(BLECharacteristic* pCharacteristic) override {
    String val = String(pCharacteristic->getValue().c_str());
    val.trim();
    if (val.length() == 0) return;

    portENTER_CRITICAL(&bleMux);
    if (bleQtd < MAX_BLE_FILA) {
      bleFila[(bleIni + bleQtd) % MAX_BLE_FILA] = val;
      bleQtd++;
    }
    portEXIT_CRITICAL(&bleMux);
  }
};

void iniciarBLE() {
  BLEDevice::init("AgroLoRa-Gateway");
  BLEDevice::setMTU(128); // Evita truncar pacotes > 20 bytes (HELLO/ASSIGN/C|)

  pServer = BLEDevice::createServer();
  pServer->setCallbacks(new GatewayServerCallbacks());

  BLEService* pService = pServer->createService(BLE_SERVICE_UUID);
  pTxChar = pService->createCharacteristic(
    BLE_CHAR_TX_UUID,
    BLECharacteristic::PROPERTY_READ | BLECharacteristic::PROPERTY_NOTIFY
  );
  pTxChar->addDescriptor(new BLE2902());

  BLECharacteristic* pRxChar = pService->createCharacteristic(
    BLE_CHAR_RX_UUID,
    BLECharacteristic::PROPERTY_WRITE | BLECharacteristic::PROPERTY_WRITE_NR
  );
  pRxChar->setCallbacks(new GatewayRxCallbacks());

  pService->start();
  BLEAdvertising* pAdvertising = BLEDevice::getAdvertising();
  pAdvertising->addServiceUUID(BLE_SERVICE_UUID);
  pAdvertising->setScanResponse(true);
  pAdvertising->setMinPreferred(0x06);
  pAdvertising->setMaxPreferred(0x12);
  BLEDevice::startAdvertising();
  Serial.println("[BLE] Servidor GATT ativo: AgroLoRa-Gateway");
}
#endif

void setup() {
  Serial.begin(115200);
  pinMode(OLED_VEXT, OUTPUT);
  digitalWrite(OLED_VEXT, LOW);
  delay(100);

  Wire.begin(OLED_SDA, OLED_SCL);
  u8g2.begin();
  u8g2.setContrast(255);
  u8g2.setFont(u8g2_font_ncenB10_tr);
  atualizarTela("Iniciando...", "Aguarde...");

  if (LIMPAR_TABELA_NODES) {
    prefs.begin("nodes", false);
    prefs.clear();
    prefs.end();
  }
  for (int i = 0; i < MAX_FILA; i++) fila[i].ativo = false;

  WiFi.mode(WIFI_STA);
  WiFi.setSleep(true); // Necessário para coexistência estável WiFi + BLE no mesmo chip
  WiFi.begin(ssid, password);
  while (WiFi.status() != WL_CONNECTED) {
    delay(500);
    Serial.print(".");
  }
  Serial.println("\n[WiFi] Conectado!");
  tlsClient.setInsecure();
  atualizarTela("WiFi Conectado!", "Rede OK");
  delay(600);

#if USAR_LORA
  ConfigLoRa_t config = {};
  int16_t estadoLoRa = radio.begin(config);
  if (estadoLoRa == RADIOLIB_ERR_NONE) {
    radio.setFrequency(915.0f);
    radio.setBandwidth(125.0f);
    radio.setSpreadingFactor(9);
    radio.setCodingRate(7);
    radio.setSyncWord(0x12);
    radio.setPreambleLength(8);
    radio.setOutputPower(10);
  } else {
    Serial.print("Erro LoRa: ");
    Serial.println(estadoLoRa);
    atualizarTela("Erro no LoRa", "Falha de HW");
    while (true);
  }
#endif

#if USAR_BLE
  iniciarBLE();
#endif

  String modoTxt = (USAR_LORA && USAR_BLE) ? "LoRa + BLE" : (USAR_LORA ? "Modo LoRa" : "Modo BLE");
  atualizarTela("Gateway Pronto", modoTxt);
}

void loop() {
  bool quieto = millis() > janelaAte;

  // 1. Buscar comandos pendentes no Supabase (a cada 5 s, fora da janela RF)
  if (quieto && millis() - ultimoCheckComandos > intervaloCheck) {
    if (WiFi.status() == WL_CONNECTED) checarComandosNuvem();
    ultimoCheckComandos = millis();
  }

  // 2. Fim da janela de pareamento
  if (modoPareamento && millis() > tempoFimPareamento) {
    modoPareamento = false;
    if (comandoVarreduraId != "") {
      marcarComandoStatus(comandoVarreduraId, "concluido");
      comandoVarreduraId = "";
    }
    String modoTxt = (USAR_LORA && USAR_BLE) ? "LoRa + BLE" : (USAR_LORA ? "Modo LoRa" : "Modo BLE");
    atualizarTela("Gateway Pronto", modoTxt);
  }

  // 3. Executar fila de CRUD adiado no Supabase
  if (quieto && tQtd > 0) {
    Tarefa k = tarefas[tIni];
    tIni = (tIni + 1) % MAX_TAREFAS;
    tQtd--;
    if (k.t == 'L') processarLeitura(k.s);
    else if (k.t == 'K') marcarComandoStatus(k.s, "concluido");
    else if (k.t == 'V') atualizarIntervalo(k.a, k.b);
  }

  // 4. Recepção LoRa
#if USAR_LORA
  {
    String pacote;
    int state = radio.receive(pacote);
    if (state == RADIOLIB_ERR_NONE && pacote.length() > 0) {
      Serial.println("RX LoRa: " + pacote);
      tratarPacoteRecebido(pacote, CANAL_LORA);
    }
  }
#endif

  // 5. Recepção Bluetooth BLE (fila thread-safe)
#if USAR_BLE
  while (true) {
    String pacoteBle = "";
    portENTER_CRITICAL(&bleMux);
    if (bleQtd > 0) {
      pacoteBle = bleFila[bleIni];
      bleIni = (bleIni + 1) % MAX_BLE_FILA;
      bleQtd--;
    }
    portEXIT_CRITICAL(&bleMux);

    if (pacoteBle.length() == 0) break;
    Serial.println("RX BLE: " + pacoteBle);
    tratarPacoteRecebido(pacoteBle, CANAL_BLE);
  }
#endif
}

void tratarPacoteRecebido(String pacote, CanalOrigem canal) {
  if (pacote.startsWith("D|")) tratarD(pacote, canal);
  else if (pacote.startsWith("Q|")) tratarQuery(pacote, canal);
  else if (pacote.startsWith("A|")) tratarAck(pacote, canal);
  else if (pacote.startsWith("HELLO|")) {
    if (modoPareamento) {
      processarHello(pacote, canal);
    } else {
      Serial.println("[Pareamento] Ignorado HELLO fora do modo varredura.");
    }
  }
}

// ==========================================
// UTILIDADES
// ==========================================
void addHeaders(HTTPClient& http, bool json, const char* prefer) {
  http.addHeader("apikey", supabase_key);
  http.addHeader("Authorization", String("Bearer ") + supabase_key);
  if (json) http.addHeader("Content-Type", "application/json");
  if (prefer) http.addHeader("Prefer", prefer);
}

void enviarResposta(String msg, CanalOrigem canal) {
#if USAR_LORA
  if (canal == CANAL_LORA) {
    delay(40);
    radio.transmit(msg);
    Serial.println("TX LoRa: " + msg);
    return;
  }
#endif
#if USAR_BLE
  if (canal == CANAL_BLE && pTxChar != nullptr) {
    delay(30);
    pTxChar->setValue(msg.c_str());
    pTxChar->notify();
    Serial.println("TX BLE: " + msg);
  }
#endif
}

void adiar(char t, String s, int a = 0, int b = 0) {
  if (tQtd >= MAX_TAREFAS) { Serial.println("Fila de tarefas cheia"); return; }
  tarefas[(tIni + tQtd) % MAX_TAREFAS] = {t, s, a, b};
  tQtd++;
}

// ==========================================
// CRUD SUPABASE: COMANDOS
// ==========================================
void checarComandosNuvem() {
  HTTPClient http;
  http.setTimeout(5000);
  http.begin(
    tlsClient,
    String(supabase_url) +
    "/rest/v1/comandos?status=eq.pendente&order=created_at.asc&limit=40&select=id,acao,modulo_id,valor_parametro"
  );
  addHeaders(http);

  int code = http.GET();
  if (code == 200) {
    DynamicJsonDocument doc(12288);
    if (!deserializeJson(doc, http.getString())) {
      for (JsonObject c : doc.as<JsonArray>()) {
        String id = c["id"].as<String>();
        String acao = c["acao"].as<String>();

        if (acao == "varredura") {
          if (!modoPareamento && comandoVarreduraId == "") {
            comandoVarreduraId = id;
            modoPareamento = true;
            tempoFimPareamento = millis() + 120000;
            atualizarTela("Modo Parear", "Buscando...");
            Serial.println("[Supabase] Varredura ativada (2 min)");
          }
        } else if (acao == "leitura" || acao == "solicitar_leitura" || acao == "intervalo" || acao == "alterar_intervalo") {
          bool isIntervalo = (acao == "intervalo" || acao == "alterar_intervalo");
          int mod = c["modulo_id"] | 0;
          int val = c["valor_parametro"] | 0;
          if (mod <= 0 || (isIntervalo && (val < 1 || val > 1440))) {
            marcarComandoStatus(id, "erro");
            continue;
          }
          bool jaNaFila = false;
          for (int i = 0; i < MAX_FILA; i++) if (fila[i].ativo && fila[i].id == id) jaNaFila = true;
          if (jaNaFila) continue;
          for (int i = 0; i < MAX_FILA; i++) {
            if (!fila[i].ativo) {
              fila[i] = {true, id, mod, isIntervalo ? 'I' : 'R', val, 0};
              Serial.printf("[Supabase] Comando na fila -> Modulo #%d | %s (%d)\n", mod, acao.c_str(), val);
              break;
            }
          }
        } else {
          marcarComandoStatus(id, "erro");
        }
      }
    }
  } else {
    Serial.printf("[Supabase] GET comandos falhou: HTTP %d\n", code);
  }
  http.end();
}

void marcarComandoStatus(String id_comando, String novoStatus) {
  HTTPClient http;
  http.setTimeout(5000);
  http.begin(tlsClient, String(supabase_url) + "/rest/v1/comandos?id=eq." + id_comando);
  addHeaders(http, true, "return=minimal");
  int code = http.PATCH("{\"status\":\"" + novoStatus + "\"}");
  Serial.printf("[Supabase] PATCH comando %s -> %s (HTTP %d)\n", id_comando.c_str(), novoStatus.c_str(), code);
  http.end();
}

void atualizarIntervalo(int modulo, int minutos) {
  HTTPClient http;
  http.setTimeout(5000);
  http.begin(tlsClient, String(supabase_url) + "/rest/v1/modulos?id=eq." + String(modulo));
  addHeaders(http, true, "return=minimal");
  int code = http.PATCH("{\"intervalo_minutos\":" + String(minutos) + ",\"ultima_comunicacao\":\"now()\"}");
  Serial.printf("[Supabase] PATCH modulo #%d intervalo=%d min (HTTP %d)\n", modulo, minutos, code);
  http.end();
}

bool entregarComando(int modulo, CanalOrigem canal) {
  for (int i = 0; i < MAX_FILA; i++) {
    if (fila[i].ativo && fila[i].modulo == modulo && (fila[i].enviadoEm == 0 || millis() - fila[i].enviadoEm > 4000)) {
      fila[i].enviadoEm = millis();
      String msg = "C|" + String(modulo) + "|" + String(fila[i].tipo);
      if (fila[i].tipo == 'I') msg += "|" + String(fila[i].valor);
      enviarResposta(msg, canal);
      janelaAte = millis() + JANELA_CMD_MS;
      atualizarTela("Cmd p/ Node " + String(modulo), fila[i].tipo == 'R' ? "Leitura atual" : "Intervalo");
      return true;
    }
  }
  enviarResposta("N|" + String(modulo), canal);
  return false;
}

void tratarD(String pacote, CanalOrigem canal) {
  int p2 = pacote.indexOf('|', 2);
  if (p2 < 0) return;
  int id = pacote.substring(2, p2).toInt();
  entregarComando(id, canal);
  adiar('L', pacote);
}

void tratarQuery(String pacote, CanalOrigem canal) {
  int id = pacote.substring(2).toInt();
  if (id <= 0) return;
  entregarComando(id, canal);
}

void tratarAck(String pacote, CanalOrigem canal) {
  int p1 = pacote.indexOf('|'), p2 = pacote.indexOf('|', p1 + 1), p3 = pacote.indexOf('|', p2 + 1);
  if (p1 < 0 || p2 < 0 || p3 < 0) return;
  int mod = pacote.substring(p1 + 1, p2).toInt();
  char tipo = pacote.charAt(p2 + 1);
  int val = pacote.substring(p3 + 1).toInt();

  for (int i = 0; i < MAX_FILA; i++) {
    if (fila[i].ativo && fila[i].modulo == mod && fila[i].tipo == tipo && (tipo == 'R' || fila[i].valor == val)) {
      String idCmd = fila[i].id;
      fila[i].ativo = false;
      adiar('K', idCmd);
      if (tipo == 'I') adiar('V', "", mod, val);
      Serial.printf("[ACK] Comando %s do Modulo #%d confirmado\n", idCmd.c_str(), mod);
      break;
    }
  }
  entregarComando(mod, canal);
}

// ==========================================
// CRUD SUPABASE: PAREAMENTO DE MÓDULOS
// ==========================================
int proximoId() {
  HTTPClient http;
  http.setTimeout(5000);
  http.begin(tlsClient, String(supabase_url) + "/rest/v1/modulos?select=id&order=id.desc&limit=1");
  addHeaders(http);
  int prox = 0;
  if (http.GET() == 200) {
    StaticJsonDocument<128> doc;
    if (!deserializeJson(doc, http.getString())) prox = doc.size() ? doc[0]["id"].as<int>() + 1 : 1;
  }
  http.end();
  return prox;
}

int moduloExiste(int id) {
  HTTPClient http;
  http.setTimeout(5000);
  http.begin(tlsClient, String(supabase_url) + "/rest/v1/modulos?id=eq." + String(id) + "&select=id");
  addHeaders(http);
  int code = http.GET();
  int r = -1;
  if (code == 200) r = (http.getString() == "[]") ? 0 : 1;
  http.end();
  return r;
}

int inserirModulo(int id, int intervalo, int bateria) {
  HTTPClient http;
  http.setTimeout(5000);
  http.begin(tlsClient, String(supabase_url) + "/rest/v1/modulos");
  addHeaders(http, true, "return=minimal");
  StaticJsonDocument<220> doc;
  doc["id"] = id;
  doc["intervalo_minutos"] = intervalo;
  doc["baterial_atual"] = bateria; // Nome exato da coluna no Supabase (baterial_atual)
  doc["ultima_comunicacao"] = "now()";
  String body;
  serializeJson(doc, body);
  int code = http.POST(body);
  Serial.printf("[Supabase] POST modulos id=%d (HTTP %d)\n", id, code);
  http.end();
  return code;
}

void processarHello(String pacote, CanalOrigem canal) {
  int p1 = pacote.indexOf('|');
  int p2 = pacote.indexOf('|', p1 + 1);
  String uid = (p2 > 0) ? pacote.substring(p1 + 1, p2) : pacote.substring(p1 + 1);
  int intervalo = (p2 > 0) ? pacote.substring(p2 + 1).toInt() : 0;
  if (intervalo <= 0) intervalo = INTERVALO_PADRAO;
  uid.trim();
  if (uid.length() != 12) return;

  prefs.begin("nodes", false);
  int id = prefs.getInt(uid.c_str(), 0);

  if (id > 0) {
    int ex = moduloExiste(id);
    if (ex < 0) { prefs.end(); return; }
    if (ex == 0 && inserirModulo(id, intervalo, 100) != 201) { prefs.end(); return; }
  } else {
    for (int t = 0; t < 3 && id == 0; t++) {
      int cand = proximoId();
      if (cand == 0) break;
      int code = inserirModulo(cand, intervalo, 100);
      if (code == 201) id = cand;
      else if (code != 409) break;
    }
    if (id > 0) prefs.putInt(uid.c_str(), id);
  }
  prefs.end();

  if (id == 0) {
    atualizarTela("Erro cadastro", "Tente de novo");
    return;
  }

  enviarResposta("ASSIGN|" + uid + "|" + String(id), canal);
  atualizarTela("Node Registr!", "ID: " + String(id));
}

// ==========================================
// CRUD SUPABASE: LEITURAS E BATERIA
// ==========================================
void processarLeitura(String pacote) {
  int pos1 = pacote.indexOf('|');
  int pos2 = pacote.indexOf('|', pos1 + 1);
  int pos3 = pacote.indexOf('|', pos2 + 1);
  if (pos1 < 0 || pos2 < 0 || pos3 < 0) return;

  int id_node = pacote.substring(pos1 + 1, pos2).toInt();
  int umidade = pacote.substring(pos2 + 1, pos3).toInt();
  int bateria = pacote.substring(pos3 + 1).toInt();

  if (id_node <= 0) return;
  if (umidade < 0) umidade = 0;
  if (umidade > 100) umidade = 100;
  if (bateria < 0) bateria = 0;
  if (bateria > 100) bateria = 100;

  HTTPClient http;
  http.setTimeout(5000);
  http.begin(tlsClient, String(supabase_url) + "/rest/v1/modulos?id=eq." + String(id_node));
  addHeaders(http, true, "return=representation");
  int code = http.PATCH("{\"baterial_atual\":" + String(bateria) + ",\"ultima_comunicacao\":\"now()\"}");
  String resp = http.getString();
  http.end();

  if (code != 200 || resp == "[]") {
    Serial.printf("[Supabase] Modulo #%d ausente ao atualizar (HTTP %d), recriando...\n", id_node, code);
    if (inserirModulo(id_node, INTERVALO_PADRAO, bateria) != 201) {
      return;
    }
  }

  http.setTimeout(5000);
  http.begin(tlsClient, String(supabase_url) + "/rest/v1/leituras");
  addHeaders(http, true, "return=minimal");
  StaticJsonDocument<200> doc;
  doc["modulo_id"] = id_node;
  doc["umidade"] = umidade;
  String json;
  serializeJson(doc, json);
  int postCode = http.POST(json);
  Serial.printf("[Supabase] POST leituras modulo=%d umid=%d%% bat=%d%% (HTTP %d)\n", id_node, umidade, bateria, postCode);
  http.end();

  atualizarTela("RX Node " + String(id_node), "Umid: " + String(umidade) + "% Bat:" + String(bateria) + "%");
}

void atualizarTela(String linha1, String linha2) {
  u8g2.clearBuffer();
  u8g2.setCursor(0, 24);
  u8g2.print(linha1);
  u8g2.setCursor(0, 52);
  u8g2.print(linha2);
  u8g2.sendBuffer();
}
