import React, { useState, useRef, useEffect } from 'react';
import { X, Trash2, Send, Terminal, Copy, Check } from 'lucide-react';
import { SerialLogEntry } from '../types/soil';

interface SerialMonitorDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  logs: SerialLogEntry[];
  onClearLogs: () => void;
  onSendManualLine: (line: string) => void;
  isConnected: boolean;
}

export const SerialMonitorDrawer: React.FC<SerialMonitorDrawerProps> = ({
  isOpen,
  onClose,
  logs,
  onClearLogs,
  onSendManualLine,
  isConnected,
}) => {
  const [inputLine, setInputLine] = useState('');
  const [copied, setCopied] = useState(false);
  const terminalEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (isOpen) {
      terminalEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [logs, isOpen]);

  if (!isOpen) return null;

  const handleSend = (e: React.FormEvent) => {
    e.preventDefault();
    if (!inputLine.trim()) return;
    onSendManualLine(inputLine);
    setInputLine('');
  };

  const handleCopyLogs = () => {
    const text = logs.map((l) => `[${l.timestamp}] ${l.text}`).join('\n');
    navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/65 backdrop-blur-xs">
      <div className="bg-[#131a17] rounded-t-2xl sm:rounded-2xl border border-[#26332c] shadow-2xl w-full max-w-3xl flex flex-col max-h-[85vh] sm:max-h-[80vh] overflow-hidden">
        <div className="px-5 py-4 border-b border-[#202c26] flex items-center justify-between bg-[#0e1512]">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-[#1d2b24] text-emerald-400 flex items-center justify-center">
              <Terminal className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-white">Monitor Serial / Envio Manual</h3>
              <p className="text-xs text-slate-400 font-mono">
                {isConnected ? 'Porta USB conectada (115200 baud)' : 'Envio manual ou aguardando porta USB'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleCopyLogs}
              title="Copiar logs"
              className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10"
            >
              {copied ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={onClearLogs}
              title="Limpar logs"
              className="p-1.5 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-white/10"
            >
              <Trash2 className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="p-4 bg-[#090d0b] font-mono text-xs overflow-y-auto flex-1 space-y-1 min-h-[240px] max-h-[380px]">
          {logs.length === 0 ? (
            <div className="text-slate-500 italic py-8 text-center">
              Nenhuma linha recebida ainda.
            </div>
          ) : (
            logs.map((log) => {
              let color = 'text-slate-300';
              if (log.type === 'system') color = 'text-cyan-400 font-semibold';
              if (log.type === 'error') color = 'text-rose-400 font-semibold';
              if (log.extractedValue !== undefined) color = 'text-emerald-400';

              return (
                <div key={log.id} className="flex items-start gap-2 leading-relaxed">
                  <span className="text-slate-600 shrink-0 select-none">[{log.timestamp}]</span>
                  <span className={`${color} break-all`}>{log.text}</span>
                  {log.extractedValue !== undefined && (
                    <span className="text-[10px] bg-emerald-950 text-emerald-300 px-1.5 rounded border border-emerald-800 shrink-0 select-none">
                      → {log.extractedValue.toFixed(1)}%
                    </span>
                  )}
                </div>
              );
            })
          )}
          <div ref={terminalEndRef} />
        </div>

        <form onSubmit={handleSend} className="p-3 border-t border-[#202c26] bg-[#0e1512] flex gap-2 items-center">
          <input
            type="text"
            value={inputLine}
            onChange={(e) => setInputLine(e.target.value)}
            placeholder='Ex: {"moisture": 64.2} ou 65.0'
            className="flex-1 font-mono text-xs bg-[#090d0b] border border-[#25332c] rounded-lg px-3 py-2 text-white focus:outline-none focus:border-emerald-500"
          />
          <button
            type="submit"
            className="inline-flex items-center gap-1.5 px-3 py-2 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold rounded-lg"
          >
            <Send className="w-3.5 h-3.5" />
            Enviar Linha
          </button>
        </form>
      </div>
    </div>
  );
};
