/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect } from 'react';
import { useSwimData } from '../context/SwimDataContext';
import { STROKE_LABELS } from '../utils/timeUtils';
import { 
  Trophy, 
  Tv, 
  Play, 
  Pause, 
  Clock, 
  Sparkles,
  ChevronRight
} from 'lucide-react';

interface PublicBoardViewProps {
  isStandalone?: boolean;
}

export const PublicBoardView: React.FC<PublicBoardViewProps> = ({ isStandalone = false }) => {
  const { 
    events, 
    athletes, 
    clubs, 
    championship, 
    selectedEventId, 
    setSelectedEventId 
  } = useSwimData();

  const [autoCycle, setAutoCycle] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [copiedEmbed, setCopiedEmbed] = useState(false);
  const [showShareModal, setShowShareModal] = useState(false);

  const publicLiveUrl = typeof window !== 'undefined' 
    ? `${window.location.origin}${window.location.pathname}?view=live`
    : '';

  const handleCopyLink = () => {
    if (!publicLiveUrl) return;
    navigator.clipboard.writeText(publicLiveUrl);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2500);
  };

  const handleCopyEmbed = () => {
    const embedCode = `<iframe src="${publicLiveUrl}" width="100%" height="900" frameborder="0" style="border:0; border-radius:12px; width:100%; min-height:850px;" allowfullscreen></iframe>`;
    navigator.clipboard.writeText(embedCode);
    setCopiedEmbed(true);
    setTimeout(() => setCopiedEmbed(false), 2500);
  };

  const athleteMap = new Map(athletes.map(a => [a.id, a]));
  const clubMap = new Map(clubs.map(c => [c.id, c]));

  const currentEvent = events.find(e => e.id === selectedEventId) || events[0];

  // Auto-cycle through completed/active events every 8 seconds if enabled
  useEffect(() => {
    if (!autoCycle || events.length <= 1) return;
    const interval = window.setInterval(() => {
      const currentIndex = events.findIndex(e => e.id === selectedEventId);
      const nextIndex = (currentIndex + 1) % events.length;
      setSelectedEventId(events[nextIndex].id);
    }, 8000);
    return () => window.clearInterval(interval);
  }, [autoCycle, events, selectedEventId, setSelectedEventId]);

  // Flatten lanes for current event
  const allLanes = currentEvent?.heats.flatMap(h => h.lanes) || [];
  const sortedByRank = [...allLanes].sort((a, b) => {
    if (a.rankInEvent && b.rankInEvent) return a.rankInEvent - b.rankInEvent;
    if (a.rankInEvent) return -1;
    if (b.rankInEvent) return 1;
    return (a.finalTimeMs || 9999999) - (b.finalTimeMs || 9999999);
  });

  return (
    <div className="space-y-6">
      {/* Top Banner & Display Mode Controls */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <span className="px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider bg-rose-500/20 text-rose-400 rounded border border-rose-500/30 flex items-center gap-1.5">
              <span className="w-1.5 h-1.5 rounded-full bg-rose-500 animate-pulse"></span>
              Live Broadcast Scoreboard
            </span>
            <span className="text-xs text-slate-400 font-mono">
              Real-time Firestore
            </span>
          </div>
          <h1 className={`text-xl font-bold flex items-center gap-2 mt-1 ${isStandalone ? 'text-white' : 'text-slate-900'}`}>
            <Tv className="w-5 h-5 text-sky-500" />
            <span>Papan Skor Digital Stadion (Live Arena Scoreboard)</span>
          </h1>
          <p className={`text-xs ${isStandalone ? 'text-slate-400' : 'text-slate-500'}`}>
            Tampilan resolusi tinggi ramah layar lebar LED stadion akuatik, proyektor, dan smartphone publik penonton
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {!isStandalone && (
            <button
              onClick={() => setShowShareModal(true)}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-sky-600 hover:bg-sky-700 text-white shadow-xs transition-colors cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>Bagikan Link Publik</span>
            </button>
          )}

          <button
            onClick={() => setAutoCycle(!autoCycle)}
            className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
              autoCycle
                ? 'bg-emerald-600 text-white'
                : isStandalone 
                  ? 'bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700'
                  : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
            }`}
          >
            {autoCycle ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            <span>{autoCycle ? 'Auto-Cycle Aktif (8s)' : 'Mulai Bergulir Otomatis'}</span>
          </button>
        </div>
      </div>

      {/* Sharing Info Banner for Operator */}
      {!isStandalone && (
        <div className="bg-gradient-to-r from-sky-900 via-indigo-900 to-slate-900 text-white rounded-xl p-4 border border-sky-700/50 shadow-md">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <span className="font-bold text-sm text-sky-200 flex items-center gap-1.5">
                  🌐 Tautan Publik Live Skor Mandiri
                </span>
                <span className="text-[10px] px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 font-bold uppercase">
                  Bebas Login
                </span>
              </div>
              <p className="text-xs text-slate-300 max-w-2xl">
                Penonton, pelatih, wali atlet, dan layar TV stadion dapat membuka tautan ini di browser mana pun tanpa menu operator / admin:
              </p>
              <div className="flex items-center gap-2 pt-1 font-mono text-xs text-sky-300 bg-slate-950/60 px-3 py-1.5 rounded-lg border border-slate-800 break-all select-all">
                {publicLiveUrl}
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                onClick={handleCopyLink}
                className="px-3.5 py-2 text-xs font-bold rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 transition-colors cursor-pointer shadow-xs"
              >
                {copiedLink ? '✓ Berhasil Disalin!' : 'Salin Tautan'}
              </button>
              <a
                href="?view=live"
                target="_blank"
                rel="noreferrer"
                className="px-3.5 py-2 text-xs font-semibold rounded-lg bg-slate-800 hover:bg-slate-700 text-white border border-slate-700 transition-colors inline-flex items-center gap-1"
              >
                <span>Buka Tab Baru</span>
                <ChevronRight className="w-3 h-3" />
              </a>
            </div>
          </div>
        </div>
      )}


      {/* High-Contrast Stadium LED Style Scoreboard */}
      <div className="bg-slate-950 text-white rounded-2xl border-2 border-slate-800 overflow-hidden shadow-2xl font-sans">
        
        {/* Stadium Header Bar */}
        <div className="bg-gradient-to-r from-sky-900 via-slate-900 to-indigo-950 p-4 sm:p-6 border-b border-slate-800 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-xs font-mono font-bold tracking-widest text-sky-400 uppercase">
              <span>{championship.venue}</span>
              <span aria-hidden="true">·</span>
              <span>KOLAM {championship.poolLength}</span>
            </div>
            <h2 className="text-xl sm:text-2xl font-black text-white tracking-tight">
              #{currentEvent?.eventNumber}: {currentEvent?.title}
            </h2>
            <div className="text-xs text-slate-300">
              {currentEvent ? STROKE_LABELS[currentEvent.stroke] : ''} · {currentEvent?.round.replace('_', ' ')}
            </div>
          </div>

          <div className="flex items-center gap-3">
            <select
              value={currentEvent?.id}
              onChange={e => setSelectedEventId(e.target.value)}
              className="px-3 py-2 text-xs font-mono font-bold bg-slate-900 border border-slate-700 text-sky-300 rounded-lg focus:outline-hidden"
            >
              {events.map(ev => (
                <option key={ev.id} value={ev.id}>
                  #{ev.eventNumber}: {ev.title}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Big LED Board Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="bg-slate-900/90 border-b border-slate-800 text-slate-400 font-mono uppercase text-xs">
                <th className="py-3 px-4 w-16 text-center">POS</th>
                <th className="py-3 px-4 w-16 text-center">LANE</th>
                <th className="py-3 px-4">SWIMMER</th>
                <th className="py-3 px-4">TEAM / CLUB</th>
                <th className="py-3 px-4 font-mono text-center">HEAT</th>
                <th className="py-3 px-4 font-mono text-right">SEED</th>
                <th className="py-3 px-4 font-mono text-right">FINAL TIME</th>
                <th className="py-3 px-4 text-center">STATUS</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-850">
              {sortedByRank.length > 0 ? (
                sortedByRank.map((lane) => {
                  const ath = athleteMap.get(lane.athleteId);
                  const clb = ath ? clubMap.get(ath.clubId) : null;
                  const isGold = lane.rankInEvent === 1;
                  const isSilver = lane.rankInEvent === 2;
                  const isBronze = lane.rankInEvent === 3;

                  return (
                    <tr 
                      key={`pub-row-${currentEvent?.id}-${lane.heatNumber}-${lane.laneNumber}-${lane.athleteId || ''}`}
                      className={`hover:bg-slate-900/60 transition-colors font-mono ${
                        isGold ? 'bg-amber-950/30' : ''
                      }`}
                    >
                      {/* Rank Position */}
                      <td className="py-4 px-4 text-center font-bold text-base">
                        {lane.rankInEvent ? (
                          <span className={
                            isGold ? 'text-amber-400 text-lg font-black' :
                            isSilver ? 'text-slate-300 font-bold' :
                            isBronze ? 'text-orange-400 font-bold' : 'text-slate-400'
                          }>
                            {lane.rankInEvent}
                          </span>
                        ) : (
                          <span className="text-slate-600">-</span>
                        )}
                      </td>

                      {/* Lane Number */}
                      <td className="py-4 px-4 text-center">
                        <span className="inline-block w-8 h-8 rounded-md bg-slate-800 text-white font-black leading-8 text-sm">
                          {lane.laneNumber}
                        </span>
                      </td>

                      {/* Swimmer Name */}
                      <td className="py-4 px-4 font-sans font-extrabold text-white text-base">
                        <div className="flex items-center gap-2">
                          <span>{ath?.name || 'Vacant'}</span>
                          {lane.isNewRecord && (
                            <span className="text-[10px] bg-amber-500 text-slate-950 font-black px-1.5 py-0.5 rounded uppercase">
                              RECORD
                            </span>
                          )}
                        </div>
                      </td>

                      {/* Club */}
                      <td className="py-4 px-4 font-sans">
                        <span className="font-bold text-sky-400 text-sm">{clb?.code}</span>
                        <span className="text-xs text-slate-400 ml-2 hidden sm:inline">{clb?.name}</span>
                      </td>

                      {/* Heat */}
                      <td className="py-4 px-4 text-center text-slate-400">
                        H{lane.heatNumber}
                      </td>

                      {/* Seed Time */}
                      <td className="py-4 px-4 text-right text-slate-400">
                        {lane.seedTime}
                      </td>

                      {/* Final Time */}
                      <td className="py-4 px-4 text-right font-black text-lg text-white tabular-nums tracking-wide">
                        {lane.finalTime || (
                          <span className="text-slate-600 text-sm font-normal">--:--.--</span>
                        )}
                      </td>

                      {/* Status */}
                      <td className="py-4 px-4 text-center">
                        {lane.status === 'OK' ? (
                          <span className="text-emerald-400 text-xs font-bold uppercase">FIN</span>
                        ) : lane.status === 'DQ' ? (
                          <span className="text-rose-400 text-xs font-bold uppercase">DQ</span>
                        ) : (
                          <span className="text-amber-400 text-xs font-bold uppercase">{lane.status}</span>
                        )}
                      </td>
                    </tr>
                  );
                })
              ) : (
                <tr>
                  <td colSpan={8} className="py-12 text-center text-slate-500 font-sans">
                    Belum ada atlet yang di-seeding untuk nomor lomba ini.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* Stadium Footer Bar */}
        <div className="p-3 bg-slate-900 border-t border-slate-800 flex items-center justify-between text-xs text-slate-400 font-mono">
          <span>WORLD AQUATICS TIMING & RESULTS SYSTEM</span>
          <span>SISTEM INFORMASI PERLOMBAAN RENANG INDONESIA</span>
        </div>
      </div>

      {/* Share / Broadcast Modal */}
      {showShareModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-800 text-white rounded-2xl max-w-xl w-full p-6 space-y-5 shadow-2xl animate-in fade-in zoom-in-95">
            <div className="flex items-start justify-between">
              <div>
                <span className="text-[10px] font-bold tracking-widest text-sky-400 uppercase bg-sky-950/80 px-2 py-0.5 rounded border border-sky-800/60">
                  Integrasi Publik & Layar Stadion
                </span>
                <h3 className="text-lg font-bold text-white mt-1">
                  Bagikan Live Skor Ke Publik / Layar Berbeda
                </h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  Gunakan URL mandiri ini agar penonton atau TV stadion dapat melihat papan skor secara real-time tanpa akses ke menu admin.
                </p>
              </div>
              <button
                onClick={() => setShowShareModal(false)}
                className="text-slate-400 hover:text-white p-1 rounded-lg hover:bg-slate-800 text-sm cursor-pointer"
              >
                ✕
              </button>
            </div>

            {/* Direct Link Section */}
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-300">
                1. Tautan Langsung Web Publik (HP Penonton / Smart TV / Tablet Juri):
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  readOnly
                  value={publicLiveUrl}
                  className="flex-1 bg-slate-950 border border-slate-800 text-sky-300 font-mono text-xs px-3 py-2 rounded-lg select-all"
                />
                <button
                  onClick={handleCopyLink}
                  className="px-4 py-2 bg-sky-600 hover:bg-sky-500 text-white text-xs font-bold rounded-lg transition-colors cursor-pointer shrink-0"
                >
                  {copiedLink ? '✓ Disalin' : 'Salin'}
                </button>
              </div>
              <p className="text-[11px] text-slate-400">
                Tip: Tautan ini dapat diubah menjadi kode QR dan dicetak di buku acara atau spanduk kolam untuk di-scan penonton.
              </p>
            </div>

            {/* Embed Snippet */}
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-300">
                2. Kode Sematkan Iframe (Untuk Website Klub / Portal Berita / WordPress):
              </label>
              <div className="flex gap-2">
                <textarea
                  readOnly
                  rows={2}
                  value={`<iframe src="${publicLiveUrl}" width="100%" height="900" frameborder="0" style="border:0; border-radius:12px; width:100%; min-height:850px;" allowfullscreen></iframe>`}
                  className="flex-1 bg-slate-950 border border-slate-800 text-slate-300 font-mono text-xs p-2.5 rounded-lg select-all resize-none"
                />
                <button
                  onClick={handleCopyEmbed}
                  className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-white border border-slate-700 text-xs font-bold rounded-lg transition-colors cursor-pointer shrink-0"
                >
                  {copiedEmbed ? '✓ Disalin' : 'Salin'}
                </button>
              </div>
            </div>

            {/* Architecture note */}
            <div className="p-3 bg-slate-950 rounded-xl border border-slate-800/80 text-[11px] space-y-1 text-slate-400">
              <div className="font-bold text-slate-200">🚀 Ingin membuat Web App terpisah secara independen?</div>
              <p>
                Aplikasi ini terhubung langsung ke Firebase Firestore. Web app kedua dapat langsung menghubungkan SDK Firebase dengan ID proyek yang sama untuk membaca data skor secara sub-detik!
              </p>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-800">
              <button
                onClick={() => setShowShareModal(false)}
                className="px-4 py-2 text-xs font-semibold rounded-lg bg-slate-800 hover:bg-slate-700 text-white cursor-pointer"
              >
                Tutup
              </button>
              <a
                href="?view=live"
                target="_blank"
                rel="noreferrer"
                className="px-4 py-2 text-xs font-bold rounded-lg bg-sky-600 hover:bg-sky-500 text-white inline-flex items-center gap-1.5"
              >
                <span>Buka di Tab Baru</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </a>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
