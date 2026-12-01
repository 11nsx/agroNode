import React, { useState } from 'react';
import {
  LayoutGrid,
  Cpu,
  Droplets,
  SlidersHorizontal,
  History,
  CloudSun,
  Settings,
  Menu,
  X,
} from 'lucide-react';
import { NavSection } from '../types/soil';

interface SidebarProps {
  activeSection: NavSection;
  onSelectSection: (section: NavSection) => void;
  pendingCommandsCount: number;
  offlineCount: number;
}

const NAV_ITEMS: Array<{
  id: NavSection;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'overview', label: 'Visão geral', icon: LayoutGrid },
  { id: 'modules', label: 'Módulos', icon: Cpu },
  { id: 'moisture', label: 'Umidade', icon: Droplets },
  { id: 'control', label: 'Central de controle', icon: SlidersHorizontal },
  { id: 'commands', label: 'Histórico de comandos', icon: History },
  { id: 'weather', label: 'Clima', icon: CloudSun },
  { id: 'settings', label: 'Configurações', icon: Settings },
];

export const Sidebar: React.FC<SidebarProps> = ({
  activeSection,
  onSelectSection,
  pendingCommandsCount,
  offlineCount,
}) => {
  const [mobileOpen, setMobileOpen] = useState(false);

  const handleSelect = (id: NavSection) => {
    onSelectSection(id);
    setMobileOpen(false);
  };

  const renderNavContent = () => (
    <div className="flex flex-col h-full bg-[#081a10] border-r border-[#163322]">
      <div className="px-5 pt-6 pb-5 border-b border-[#122a1c]">
        <div className="text-lg font-bold tracking-tight text-white">AgroLoRa</div>
        <div className="text-xs text-emerald-300/70 mt-0.5">Monitoramento de solo</div>
      </div>

      <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activeSection === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleSelect(item.id)}
              className={`w-full flex items-center justify-between gap-2.5 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                active
                  ? 'bg-[#173a25] text-white'
                  : 'text-emerald-100/70 hover:bg-[#10291a] hover:text-white'
              }`}
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <Icon
                  className={`w-4 h-4 shrink-0 ${
                    active ? 'text-emerald-400' : 'text-emerald-300/60'
                  }`}
                />
                <span className="truncate">{item.label}</span>
              </span>

              {item.id === 'commands' && pendingCommandsCount > 0 && (
                <span className="text-[11px] font-semibold tabular-nums text-amber-300">
                  {pendingCommandsCount}
                </span>
              )}
              {item.id === 'modules' && offlineCount > 0 && (
                <span className="text-[11px] font-semibold tabular-nums text-rose-300">
                  {offlineCount}
                </span>
              )}
            </button>
          );
        })}
      </nav>
    </div>
  );

  return (
    <>
      {/* Mobile Header Bar */}
      <div className="lg:hidden sticky top-0 z-30 flex items-center justify-between px-4 py-3 bg-[#081a10] border-b border-[#163322]">
        <div>
          <span className="text-base font-bold text-white">AgroLoRa</span>
          <span className="text-xs text-emerald-300/70 ml-2">Monitoramento de solo</span>
        </div>
        <button
          type="button"
          onClick={() => setMobileOpen((prev) => !prev)}
          aria-label="Abrir menu"
          className="p-2 rounded-lg text-emerald-100 hover:bg-[#173a25]"
        >
          {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
        </button>
      </div>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="lg:hidden fixed inset-0 z-40 flex">
          <div className="w-64 h-full">{renderNavContent()}</div>
          <div
            className="flex-1 bg-black/60 backdrop-blur-xs"
            onClick={() => setMobileOpen(false)}
          />
        </div>
      )}

      {/* Desktop Fixed Left Sidebar */}
      <aside className="hidden lg:block w-56 xl:w-60 shrink-0 sticky top-0 h-screen">
        {renderNavContent()}
      </aside>
    </>
  );
};
