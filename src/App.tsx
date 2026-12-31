/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { SwimDataProvider, useSwimData } from './context/SwimDataContext';
import { Header } from './components/Header';
import { DashboardView } from './components/DashboardView';
import { AthletesView } from './components/AthletesView';
import { EventsView } from './components/EventsView';
import { SeedingView } from './components/SeedingView';
import { TimekeeperView } from './components/TimekeeperView';
import { ResultsView } from './components/ResultsView';
import { PublicBoardView } from './components/PublicBoardView';
import { SettingsView } from './components/SettingsView';
import { EntryListView } from './components/EntryListView';
import { NomorListView } from './components/NomorListView';
import { BukuAcaraView } from './components/BukuAcaraView';
import { IncidentsView } from './components/IncidentsView';
import { SpreadsheetSyncView } from './components/SpreadsheetSyncView';
import { PrintModal } from './components/PrintModal';
import { formatChampionshipPoolSummary } from './utils/seeding';

const MainContent: React.FC = () => {
  const { activeTab, championship } = useSwimData();

  const [isLiveOnly, setIsLiveOnly] = React.useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    const params = new URLSearchParams(window.location.search);
    return params.get('view') === 'live' || params.get('mode') === 'scoreboard' || params.get('role') === 'public';
  });

  // Dedicated standalone public live score view (for spectators, TV screens, or external web viewer)
  if (isLiveOnly) {
    return (
      <div className="min-h-screen flex flex-col bg-slate-950 text-slate-100">
        {/* Public Header */}
        <header className="bg-slate-900 border-b border-slate-800 px-4 sm:px-6 py-3 shrink-0 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg bg-sky-600 flex items-center justify-center text-white font-black text-sm">
              SR
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="flex h-2 w-2 relative">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-red-400 opacity-75"></span>
                  <span className="relative inline-flex rounded-full h-2 w-2 bg-red-500"></span>
                </span>
                <span className="text-[11px] font-bold text-red-400 uppercase tracking-widest">
                  LIVE SCOREBOARD &amp; HASIL
                </span>
              </div>
              <h1 className="text-sm sm:text-base font-bold text-white truncate max-w-xl">
                {championship.name}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <span className="text-xs text-slate-400 font-mono hidden md:inline">
              {championship.venue} · Kolam {championship.poolLength}
            </span>
            <button
              onClick={() => {
                const url = new URL(window.location.href);
                url.searchParams.delete('view');
                url.searchParams.delete('mode');
                url.searchParams.delete('role');
                window.history.pushState({}, '', url.toString());
                setIsLiveOnly(false);
              }}
              className="text-xs text-slate-400 hover:text-white px-2.5 py-1.5 rounded-lg border border-slate-700 hover:bg-slate-800 transition-colors cursor-pointer"
              title="Buka panel admin & manajemen operasional"
            >
              Mode Operator
            </button>
          </div>
        </header>

        {/* Public Scoreboard Content */}
        <main className="flex-1 max-w-7xl w-full mx-auto px-3 sm:px-6 py-5">
          <PublicBoardView isStandalone={true} />
        </main>

        <footer className="border-t border-slate-900 bg-slate-950 py-3 text-center text-xs text-slate-500">
          {championship.name} · Real-time Live Swimming Scoreboard
        </footer>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900 print:bg-white print:min-h-0 print:p-0">
      <div className="print:hidden">
        <Header />
      </div>

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 print:hidden">
        {activeTab === 'dashboard' && <DashboardView />}
        {activeTab === 'athletes' && <AthletesView />}
        {activeTab === 'events' && <EventsView />}
        {activeTab === 'entry_list' && <EntryListView />}
        {activeTab === 'nomor_list' && <NomorListView />}
        {activeTab === 'seeding' && <SeedingView />}
        {activeTab === 'timekeeper' && <TimekeeperView />}
        {activeTab === 'results' && <ResultsView />}
        {activeTab === 'buku_acara' && <BukuAcaraView />}
        {activeTab === 'incidents' && <IncidentsView />}
        {activeTab === 'scoreboard' && <PublicBoardView />}
        {activeTab === 'spreadsheet' && <SpreadsheetSyncView />}
        {activeTab === 'settings' && <SettingsView />}
      </main>

      <footer className="border-t border-slate-200 bg-white py-6 text-xs text-slate-500 print:hidden">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col sm:flex-row items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <span className="font-bold text-slate-700">SwimRace Manager v1.0</span>
            <span aria-hidden="true">·</span>
            <span>Standar World Aquatics &amp; PB Akuatik Indonesia</span>
          </div>
          <div className="text-center sm:text-right text-slate-400">
            {championship.venue} · {formatChampionshipPoolSummary(championship)}
          </div>
        </div>
      </footer>

      {/* Global Printable Modal */}
      <PrintModal />
    </div>
  );
};

export default function App() {
  return (
    <SwimDataProvider>
      <MainContent />
    </SwimDataProvider>
  );
}
