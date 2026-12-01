import React, { useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { ComandoRegistro } from '../types/soil';
import { formatDateTimePt, getModuleLabel } from '../utils/formatters';

interface CommandHistoryViewProps {
  commands: ComandoRegistro[];
  onRefresh: () => void;
}

export const CommandHistoryView: React.FC<CommandHistoryViewProps> = ({
  commands,
  onRefresh,
}) => {
  const [statusFilter, setStatusFilter] = useState<string>('todos');

  const filtered =
    statusFilter === 'todos'
      ? commands
      : commands.filter((c) => c.status === statusFilter);

  const actionLabel = (cmd: ComandoRegistro) => {
    if (cmd.acao === 'leitura' || cmd.acao === 'solicitar_leitura') return 'Leitura atual';
    if (cmd.acao === 'intervalo' || cmd.acao === 'alterar_intervalo') return 'Alterar intervalo';
    if (cmd.acao === 'varredura') return 'Varredura de nós';
    return cmd.acao;
  };

  const statusBadge = (status: string) => {
    if (status === 'concluido')
      return 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30';
    if (status === 'processando')
      return 'bg-sky-500/15 text-sky-300 border-sky-500/30';
    if (status === 'erro')
      return 'bg-rose-500/15 text-rose-300 border-rose-500/30';
    return 'bg-amber-500/15 text-amber-300 border-amber-500/30';
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-white">Histórico de comandos</h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Fila sincronizada diretamente com a tabela comandos no Supabase
          </p>
        </div>

        <div className="flex items-center gap-2">
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="bg-[#131a17] border border-[#24302a] rounded-lg px-3 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-emerald-500"
          >
            <option value="todos">Todos os status</option>
            <option value="pendente">Pendente</option>
            <option value="processando">Processando</option>
            <option value="concluido">Concluído</option>
            <option value="erro">Erro</option>
          </select>

          <button
            type="button"
            onClick={onRefresh}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#131a17] hover:bg-[#1a241f] border border-[#24302a] text-xs font-medium text-slate-200"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Atualizar
          </button>
        </div>
      </div>

      <div className="rounded-xl bg-[#131a17] border border-[#222d27] overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#0e1411] border-b border-[#1f2924] text-slate-400">
              <tr>
                <th className="py-3 px-4 font-medium">Data / Hora</th>
                <th className="py-3 px-4 font-medium">Destino</th>
                <th className="py-3 px-4 font-medium">Ação</th>
                <th className="py-3 px-4 font-medium">Parâmetro</th>
                <th className="py-3 px-4 font-medium">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1c2520]">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-slate-500">
                    Nenhum comando encontrado para o filtro selecionado.
                  </td>
                </tr>
              ) : (
                filtered.map((cmd) => (
                  <tr key={cmd.id} className="hover:bg-[#17201c]/60">
                    <td className="py-3 px-4 text-slate-300 tabular-nums whitespace-nowrap">
                      {formatDateTimePt(cmd.createdAt)}
                    </td>
                    <td className="py-3 px-4 text-white font-medium whitespace-nowrap">
                      {cmd.moduloId ? getModuleLabel(cmd.moduloId) : 'Geral'}
                    </td>
                    <td className="py-3 px-4 text-slate-200">{actionLabel(cmd)}</td>
                    <td className="py-3 px-4 text-slate-300 tabular-nums">
                      {cmd.valorParametro !== null ? `${cmd.valorParametro} min` : '—'}
                    </td>
                    <td className="py-3 px-4">
                      <span
                        className={`inline-block px-2 py-0.5 rounded border text-[11px] font-medium capitalize ${statusBadge(
                          cmd.status
                        )}`}
                      >
                        {cmd.status}
                      </span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
