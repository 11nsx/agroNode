# AgroLoRa · Monitoramento Remoto de Solo Agrícola (LoRa / BLE + ESP32 + Supabase)

Documentação técnica completa de hardware para o **Sensor Capacitivo de Umidade do Solo v2.0**, ligação nos microcontroladores **ESP32 / Heltec V3 & V4**, firmware **LoRa SX1262 ou Bluetooth BLE** e integração com o **Supabase**.

---

## 1. Ligação do Sensor Capacitivo de Umidade do Solo v2.0

O **Capacitive Soil Moisture Sensor v2.0** possui regulador onboard (NE555 / TL555I compatível com 3.3V) e saída analógica inversamente proporcional à umidade (tensão menor = solo mais úmido).

> **Importante (ADC1 vs ADC2):**
> Sempre conecte o pino **AOUT** do sensor a uma porta do bloco **ADC1**, pois portas ADC2 conflitam quando o Wi-Fi ou rádio Bluetooth/LoRa estão ativos.

### 1.1. Ligação em Placas Heltec WiFi LoRa 32 V3 / V4 (ESP32-S3)

| Pino do Sensor Capacitivo v2.0 | Pino na Heltec V3/V4 | Função |
| :--- | :--- | :--- |
| **VCC** | **3.3V** (ou **VEXT** se quiser cortar alimentação durante Deep Sleep) | Alimentação estável 3.3V |
| **GND** | **GND** | Referência / Terra comum |
| **AOUT** | **GPIO 4** (`ADC1_CH3`) | Sinal analógico da umidade do solo |

### 1.2. Ligação em ESP32 Clássico (ESP-WROOM-32 DevKit)

| Pino do Sensor Capacitivo v2.0 | Pino no ESP32 Clássico | Função |
| :--- | :--- | :--- |
| **VCC** | **3.3V** | Alimentação estável 3.3V |
| **GND** | **GND** | Referência / Terra comum |
| **AOUT** | **GPIO 34** (`ADC1_CH6`, Input Only) | Sinal analógico livre de ruído digital |

> No arquivo `firmware/node_sensor_agrolora.ino`, ajuste apenas `#define PINO_SENSOR 4` (Heltec V3/V4) ou `#define PINO_SENSOR 34` (ESP32 clássico).

---

## 2. Firmware LoRa ou Bluetooth BLE (`firmware/`)

O sistema suporta comunicação **Node ↔ Gateway** tanto por **LoRa SX1262 (915 MHz)** quanto por **Bluetooth Low Energy (BLE)**:

1. **Gateway (`firmware/gateway_heltec_v4.ino`)**:
   - Controla os flags `#define USAR_LORA true` e `#define USAR_BLE true`.
   - Pode operar com LoRa e BLE ligados simultaneamente, aceitando pacotes `HELLO|`, `D|`, `A|` pelos dois canais e respondendo `ASSIGN|`, `C|`, `N|` pelo mesmo canal de origem.
2. **Node Sensor (`firmware/node_sensor_agrolora.ino`)**:
   - Altere `#define MODO_TRANSPORTE 1` para **LoRa SX1262** ou `2` para **Bluetooth BLE** (`AgroLoRa-Gateway`).
   - Faz 15 amostragens no sensor Capacitivo v2.0, lê nível de bateria, envia telemetria `D|<id>|<umidade>|<bateria>` e entra em Deep Sleep pelo intervalo configurado no painel.
3. **Telemetria Direta via USB Serial (`115200 baud`)**:
   - O painel web também aceita conexão direta via **Web Serial API** (Chrome/Edge) enviando linhas `{"moisture": 62.4, "adc": 2180}` ou `UMIDADE: 62.4%`.

---

## 3. Protocolo e Banco de Dados Supabase

O painel web (`server.ts`) e o Gateway Heltec V4 compartilham exatamente as mesmas três tabelas no **Supabase**:

- **`modulos`**: `id` (int4), `created_at` (timestamptz), `intervalo_minutos` (int4), `bateria_atual` / `baterial_atual` (int4), `ultima_comunicacao` (timestamptz)
- **`leituras`**: `id` (uuid), `created_at` (timestamptz), `modulo_id` (int4), `umidade` (int4)
- **`comandos`**: `id` (uuid), `created_at` (timestamptz), `modulo_id` (int4), `acao` (`varredura` | `leitura` | `intervalo`), `valor_parametro` (int4), `status` (`pendente` | `processando` | `concluido` | `erro`)

> **Observação sobre coluna de bateria:**
> Caso sua tabela `modulos` esteja com o nome `baterial_atual` (com `l` extra) enquanto o Gateway envia `bateria_atual`, o servidor backend lê ambos automaticamente, mas recomenda-se renomear a coluna no Supabase para `bateria_atual` para que o Gateway Heltec V4 atualize a bateria normalmente:
> ```sql
> ALTER TABLE public.modulos RENAME COLUMN baterial_atual TO bateria_atual;
> ```

### Variáveis de Ambiente (`.env`)
```env
SUPABASE_URL="https://seu-projeto.supabase.co"
SUPABASE_ANON_KEY="sua-chave-publica"
VITE_SUPABASE_URL="https://seu-projeto.supabase.co"
VITE_SUPABASE_ANON_KEY="sua-chave-publica"
```

---

## 4. Como Rodar o Site Nativo no Navegador (Fora do AI Studio)

O frontend foi preparado para funcionar **100% no navegador sem precisar de servidor Node/Express** (conecta direto ao Supabase via WebSockets/REST, consulta o Open-Meteo direto pelo navegador e roda o simulador ESP32 no próprio navegador):

1. Crie um arquivo `.env` na raiz com `VITE_SUPABASE_URL` e `VITE_SUPABASE_ANON_KEY`.
2. Instale as dependências: `npm install`
3. Escolha como rodar:
   - **Desenvolvimento direto no navegador**: `npm run dev:client`
   - **Gerar build estático para hospedar em qualquer lugar** (Vercel, Netlify, GitHub Pages, Cloudflare Pages ou abrir via `npx vite preview`):
     ```bash
     npm run build
     ```
     A pasta `dist/` gerada é totalmente estática e funciona nativamente no navegador.

