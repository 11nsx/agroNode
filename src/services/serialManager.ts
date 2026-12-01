import { SoilMoistureReading, SerialLogEntry, SerialConnectionStatus, CalibrationSettings } from '../types/soil';

type ReadingListener = (reading: SoilMoistureReading) => void;
type LogListener = (log: SerialLogEntry) => void;
type StatusListener = (status: SerialConnectionStatus, portInfo?: string, error?: string) => void;

class SerialManager {
  private port: any = null;
  private reader: any = null;
  private keepReading = false;
  private status: SerialConnectionStatus = 'disconnected';
  private portInfo = '';
  private readonly baudRate = 115200; // Fixed ESP32 default
  private calibration: CalibrationSettings = { airRaw: 3200, waterRaw: 1450 };

  private readingListeners: Set<ReadingListener> = new Set();
  private logListeners: Set<LogListener> = new Set();
  private statusListeners: Set<StatusListener> = new Set();

  public isSupported(): boolean {
    return typeof navigator !== 'undefined' && 'serial' in navigator;
  }

  public getStatus(): SerialConnectionStatus {
    return this.status;
  }

  public getPortInfo(): string {
    return this.portInfo;
  }

  public setCalibration(calibration: CalibrationSettings): void {
    this.calibration = calibration;
  }

  public getCalibration(): CalibrationSettings {
    return { ...this.calibration };
  }

  public onReading(listener: ReadingListener): () => void {
    this.readingListeners.add(listener);
    return () => this.readingListeners.delete(listener);
  }

  public onLog(listener: LogListener): () => void {
    this.logListeners.add(listener);
    return () => this.logListeners.delete(listener);
  }

  public onStatusChange(listener: StatusListener): () => void {
    this.statusListeners.add(listener);
    listener(this.status, this.portInfo);
    return () => this.statusListeners.delete(listener);
  }

  private notifyStatus(status: SerialConnectionStatus, info?: string, error?: string): void {
    this.status = status;
    if (info !== undefined) this.portInfo = info;
    this.statusListeners.forEach((fn) => fn(status, this.portInfo, error));
  }

  private addLog(text: string, type: 'incoming' | 'system' | 'error', extractedValue?: number): void {
    const entry: SerialLogEntry = {
      id: `${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      timestamp: new Date().toLocaleTimeString('pt-BR'),
      text,
      type,
      extractedValue,
    };
    this.logListeners.forEach((fn) => fn(entry));
  }

  public parseLine(line: string, source: 'serial' | 'manual' = 'serial'): number | null {
    const clean = line.trim();
    if (!clean) return null;

    let moisture: number | null = null;
    let rawAdc: number | undefined = undefined;

    // Format 1: JSON {"moisture": 64.5, "adc": 2180} or {"umidade": 64.5}
    if (clean.startsWith('{') && clean.endsWith('}')) {
      try {
        const parsed = JSON.parse(clean);
        if (typeof parsed.moisture === 'number') {
          moisture = parsed.moisture;
        } else if (typeof parsed.umidade === 'number') {
          moisture = parsed.umidade;
        } else if (typeof parsed.humidity === 'number') {
          moisture = parsed.humidity;
        }
        if (typeof parsed.adc === 'number') {
          rawAdc = parsed.adc;
        }
      } catch {
        // Not JSON, continue with regex
      }
    }

    // Format 2: Regex for UMIDADE: 65% or Moisture: 65
    if (moisture === null) {
      const match = clean.match(/(?:UMIDADE|Umidade|umidade|Moisture|MOISTURE|moisture)[\s:=]+([\d.,]+)%?/i);
      if (match && match[1]) {
        const parsed = parseFloat(match[1].replace(',', '.'));
        if (!isNaN(parsed)) {
          moisture = parsed;
        }
      }
    }

    // Format 3: Match ADC: 2180 -> 62%
    if (moisture === null) {
      const adcMatch = clean.match(/ADC[\s:=]+(\d+).*?([\d.,]+)%/i);
      if (adcMatch && adcMatch[1] && adcMatch[2]) {
        rawAdc = parseInt(adcMatch[1], 10);
        const parsed = parseFloat(adcMatch[2].replace(',', '.'));
        if (!isNaN(parsed)) {
          moisture = parsed;
        }
      }
    }

    // Format 4: Only raw ADC given (e.g. "ADC: 2300" or "RAW: 2300")
    if (moisture === null) {
      const rawMatch = clean.match(/^(?:ADC|RAW|adc|raw)[\s:=]+(\d+)$/i);
      if (rawMatch && rawMatch[1]) {
        rawAdc = parseInt(rawMatch[1], 10);
        const air = this.calibration.airRaw;
        const water = this.calibration.waterRaw;
        if (air !== water) {
          moisture = ((air - rawAdc) / (air - water)) * 100;
        }
      }
    }

    // Format 5: Standalone number (e.g. "65.4" or "70")
    if (moisture === null) {
      const standalone = clean.match(/^([\d.,]+)%?$/);
      if (standalone && standalone[1]) {
        const parsed = parseFloat(standalone[1].replace(',', '.'));
        if (!isNaN(parsed) && parsed >= 0 && parsed <= 100) {
          moisture = parsed;
        }
      }
    }

    if (moisture !== null) {
      const clamped = Math.max(0, Math.min(100, Math.round(moisture * 10) / 10));
      const reading: SoilMoistureReading = {
        id: `${Date.now()}`,
        value: clamped,
        timestamp: new Date(),
        rawAdc,
        source,
      };

      this.addLog(clean, 'incoming', clamped);
      this.readingListeners.forEach((fn) => fn(reading));
      return clamped;
    }

    this.addLog(clean, 'incoming');
    return null;
  }

  public async connect(): Promise<boolean> {
    if (!this.isSupported()) {
      this.notifyStatus('error', '', 'Web Serial API não é suportada neste navegador. Use Google Chrome ou Microsoft Edge.');
      this.addLog('Web Serial API indisponível no navegador.', 'error');
      return false;
    }

    try {
      this.notifyStatus('connecting', 'Solicitando porta USB...');
      const nav = navigator as any;
      this.port = await nav.serial.requestPort();

      await this.port.open({ baudRate: this.baudRate });
      this.keepReading = true;

      const portName = 'ESP32 (USB Serial)';
      this.notifyStatus('connected', portName);
      this.addLog(`Conectado à porta serial do ESP32 (115200 baud).`, 'system');

      this.readSerialStream();
      return true;
    } catch (err: any) {
      if (err.name === 'NotFoundError') {
        this.notifyStatus('disconnected', '', 'Seleção de porta cancelada pelo usuário.');
      } else {
        const msg = err.message || 'Falha ao abrir porta serial.';
        this.notifyStatus('error', '', msg);
        this.addLog(`Erro ao conectar: ${msg}`, 'error');
      }
      return false;
    }
  }

  private async readSerialStream(): Promise<void> {
    let buffer = '';

    while (this.port && this.port.readable && this.keepReading) {
      const textDecoder = new TextDecoderStream();
      const readableStreamClosed = this.port.readable.pipeTo(textDecoder.writable);
      this.reader = textDecoder.readable.getReader();

      try {
        while (this.keepReading) {
          const { value, done } = await this.reader.read();
          if (done) break;
          if (value) {
            buffer += value;
            const lines = buffer.split(/\r?\n/);
            buffer = lines.pop() || '';

            for (const line of lines) {
              this.parseLine(line, 'serial');
            }
          }
        }
      } catch (error: any) {
        if (this.keepReading) {
          this.addLog(`Erro na leitura serial: ${error.message || error}`, 'error');
        }
      } finally {
        this.reader?.releaseLock();
        await readableStreamClosed.catch(() => {});
      }
    }
  }

  public async disconnect(): Promise<void> {
    this.keepReading = false;

    try {
      if (this.reader) {
        await this.reader.cancel();
      }
      if (this.port) {
        await this.port.close();
      }
    } catch (err: any) {
      console.warn('Erro ao fechar porta serial:', err);
    } finally {
      this.port = null;
      this.reader = null;
      this.notifyStatus('disconnected', '');
      this.addLog('Porta serial desconectada.', 'system');
    }
  }

  public injectManualLine(line: string): number | null {
    return this.parseLine(line, 'manual');
  }
}

export const serialManager = new SerialManager();
