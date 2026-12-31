/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useMemo, useState } from 'react';
import { useSwimData } from '../context/SwimDataContext';
import { Athlete, SwimEvent } from '../types/swim';
import {
  calculateAge,
  determineAgeGroup,
  generateRegisterNumber,
  getCategoryLetter,
} from '../utils/timeUtils';
import { resolvePoolConfigForEvent } from '../utils/seeding';
import {
  AlertCircle,
  CheckCircle2,
  ListPlus,
  Search,
  ShieldCheck,
  UserPlus,
  X,
} from 'lucide-react';

interface ManualEventDraft {
  eventId: string;
  seedTime: string;
  assignManual: boolean;
  heatNumber: number;
  laneNumber: number;
}

interface ManualLaneEntryModalProps {
  mode: 'add_events' | 'late_athlete';
  athlete?: Athlete | null;
  onClose: () => void;
  onSuccess?: (message: string) => void;
}

export const ManualLaneEntryModal: React.FC<ManualLaneEntryModalProps> = ({
  mode,
  athlete,
  onClose,
  onSuccess,
}) => {
  const {
    athletes,
    clubs,
    events,
    championship,
    customAgeGroups,
    getEventAgeGroupsLabel,
    addEventsToExistingAthlete,
    addLateAthlete,
  } = useSwimData();

  const isAddEventsMode = mode === 'add_events' && Boolean(athlete);

  // Late athlete biodata fields
  const [name, setName] = useState('');
  const [regNumber, setRegNumber] = useState('');
  const [gender, setGender] = useState<'MALE' | 'FEMALE'>('MALE');
  const [birthDate, setBirthDate] = useState('2015-05-15');
  const [clubId, setClubId] = useState(clubs[0]?.id || '');

  // Event selection & manual heat/lane drafts
  const [eventSearch, setEventSearch] = useState('');
  const [selectedDrafts, setSelectedDrafts] = useState<ManualEventDraft[]>([]);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const athleteMap = useMemo(() => new Map(athletes.map(a => [a.id, a])), [athletes]);
  const clubMap = useMemo(() => new Map(clubs.map(c => [c.id, c])), [clubs]);

  const getEventPoolInfo = (ev: SwimEvent) => {
    const cfg = resolvePoolConfigForEvent(championship, ev);
    return {
      ...cfg,
      activeLaneSet: new Set(cfg.activeLanes),
      allLaneNumbers: Array.from({ length: cfg.poolLanes }, (_, i) => i + 1),
    };
  };

  // Live KU preview for late athlete
  const previewAge = useMemo(
    () => calculateAge(birthDate, championship.cutoffDate),
    [birthDate, championship.cutoffDate]
  );
  const previewKU = useMemo(() => {
    const matched = customAgeGroups.find(
      ag => ag.isActive && previewAge >= ag.minAge && previewAge <= ag.maxAge
    );
    return matched ? matched.name : determineAgeGroup(previewAge);
  }, [previewAge, customAgeGroups]);

  // Existing registered event IDs (only relevant for add_events mode)
  const existingEventIds = useMemo(() => {
    if (!isAddEventsMode || !athlete) return new Set<string>();
    return new Set((athlete.registeredEvents || []).map(r => r.eventId));
  }, [isAddEventsMode, athlete]);

  // Sorted & filtered events list
  const availableEvents = useMemo(() => {
    const q = eventSearch.trim().toLowerCase();
    return [...events]
      .filter(ev => !existingEventIds.has(ev.id))
      .filter(ev => {
        if (!q) return true;
        return (
          String(ev.eventNumber).includes(q) ||
          ev.title.toLowerCase().includes(q) ||
          getEventAgeGroupsLabel(ev).toLowerCase().includes(q)
        );
      })
      .sort((a, b) => a.eventNumber - b.eventNumber);
  }, [events, existingEventIds, eventSearch, getEventAgeGroupsLabel]);

  // Helper: pick the best empty heat & lane suggestion without touching existing swimmers
  const findDefaultEmptySlot = (ev: SwimEvent): { heatNumber: number; laneNumber: number } => {
    const { activeLaneSet, allLaneNumbers } = getEventPoolInfo(ev);
    const sortedHeats = [...(ev.heats || [])].sort((a, b) => a.heatNumber - b.heatNumber);
    for (const h of sortedHeats) {
      const occupied = new Set(h.lanes.map(l => l.laneNumber));
      const freeActiveLane = allLaneNumbers.find(l => activeLaneSet.has(l) && !occupied.has(l));
      if (freeActiveLane !== undefined) {
        return { heatNumber: h.heatNumber, laneNumber: freeActiveLane };
      }
      const freeAnyLane = allLaneNumbers.find(l => !occupied.has(l));
      if (freeAnyLane !== undefined) {
        return { heatNumber: h.heatNumber, laneNumber: freeAnyLane };
      }
    }
    const nextHeatNumber = sortedHeats.length > 0
      ? Math.max(...sortedHeats.map(h => h.heatNumber)) + 1
      : 1;
    const firstActive = allLaneNumbers.find(l => activeLaneSet.has(l)) || 1;
    return { heatNumber: nextHeatNumber, laneNumber: firstActive };
  };

  // Helper: get first empty lane in a specific heat
  const findFirstEmptyLaneInHeat = (ev: SwimEvent, heatNumber: number): number => {
    const { activeLaneSet, allLaneNumbers } = getEventPoolInfo(ev);
    const heat = (ev.heats || []).find(h => h.heatNumber === heatNumber);
    if (!heat) return allLaneNumbers.find(l => activeLaneSet.has(l)) || 1;
    const occupied = new Set(heat.lanes.map(l => l.laneNumber));
    return (
      allLaneNumbers.find(l => activeLaneSet.has(l) && !occupied.has(l)) ||
      allLaneNumbers.find(l => !occupied.has(l)) ||
      1
    );
  };

  const toggleEvent = (ev: SwimEvent) => {
    setErrorMessage(null);
    setSelectedDrafts(prev => {
      if (prev.some(d => d.eventId === ev.id)) {
        return prev.filter(d => d.eventId !== ev.id);
      }
      const hasHeats = (ev.heats || []).length > 0;
      const defaultSlot = findDefaultEmptySlot(ev);
      return [
        ...prev,
        {
          eventId: ev.id,
          seedTime: 'NT',
          assignManual: hasHeats,
          heatNumber: defaultSlot.heatNumber,
          laneNumber: defaultSlot.laneNumber,
        },
      ];
    });
  };

  const updateDraft = (eventId: string, updates: Partial<ManualEventDraft>) => {
    setErrorMessage(null);
    setSelectedDrafts(prev =>
      prev.map(d => (d.eventId === eventId ? { ...d, ...updates } : d))
    );
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    if (!isAddEventsMode) {
      if (!name.trim()) {
        setErrorMessage('Nama lengkap peserta susulan wajib diisi.');
        return;
      }
      if (!clubId) {
        setErrorMessage('Asal klub / kontingen wajib dipilih.');
        return;
      }
    }

    if (selectedDrafts.length === 0) {
      setErrorMessage('Pilih minimal satu nomor lomba untuk ditambahkan.');
      return;
    }

    // Validate manual slots before committing
    for (const draft of selectedDrafts) {
      const ev = events.find(item => item.id === draft.eventId);
      if (!ev) continue;
      if (draft.assignManual) {
        const heat = (ev.heats || []).find(h => h.heatNumber === draft.heatNumber);
        const occupant = heat?.lanes.find(l => l.laneNumber === draft.laneNumber);
        if (occupant && (!isAddEventsMode || occupant.athleteId !== athlete?.id)) {
          const occName = athleteMap.get(occupant.athleteId)?.name || 'peserta lain';
          setErrorMessage(
            `Acara #${ev.eventNumber} Seri ${draft.heatNumber} Lintasan ${draft.laneNumber} sudah terisi oleh ${occName}. Pilih lintasan kosong atau buat seri baru.`
          );
          return;
        }
      }
    }

    const placements = selectedDrafts.map(d => ({
      eventId: d.eventId,
      seedTime: d.seedTime,
      heatNumber: d.assignManual ? d.heatNumber : undefined,
      laneNumber: d.assignManual ? d.laneNumber : undefined,
    }));

    if (isAddEventsMode && athlete) {
      const res = addEventsToExistingAthlete(athlete.id, placements);
      if (!res.ok) {
        setErrorMessage(res.error || 'Gagal menambahkan nomor lomba.');
        return;
      }
      onSuccess?.(
        `Berhasil menambahkan ${placements.length} nomor lomba untuk ${athlete.name} tanpa mengubah undian peserta yang sudah ada.`
      );
      onClose();
    } else {
      const res = addLateAthlete(
        {
          name: name.trim(),
          regNumber: regNumber.trim() || undefined,
          gender,
          birthDate,
          clubId,
        },
        placements
      );
      if (!res.ok) {
        setErrorMessage(res.error || 'Gagal menambahkan peserta susulan.');
        return;
      }
      onSuccess?.(
        `Berhasil mendaftarkan peserta susulan ${name.trim()} pada ${placements.length} nomor lomba tanpa mengubah undian yang sudah ada.`
      );
      onClose();
    }
  };

  const athleteClub = athlete ? clubMap.get(athlete.clubId) : null;

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
      <div className="bg-white rounded-2xl max-w-3xl w-full shadow-2xl border border-slate-200 overflow-hidden my-6 flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between bg-slate-900 text-white shrink-0">
          <div className="flex items-center gap-2.5">
            {isAddEventsMode ? (
              <ListPlus className="w-5 h-5 text-amber-400 shrink-0" />
            ) : (
              <UserPlus className="w-5 h-5 text-amber-400 shrink-0" />
            )}
            <div>
              <h3 className="text-sm sm:text-base font-bold">
                {isAddEventsMode
                  ? 'Tambah Nomor Lomba Peserta (Tanpa Ubah Undian)'
                  : 'Tambah Peserta Susulan & Input Lintasan Manual'}
              </h3>
              <p className="text-[11px] text-slate-300">
                {isAddEventsMode
                  ? 'Pilih nomor lomba tambahan dan tempatkan seri/lintasan secara manual'
                  : 'Daftarkan peserta baru susulan sekaligus tempatkan ke seri & lintasan kosong atau seri baru'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-white cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col flex-1 overflow-hidden">
          <div className="p-5 sm:p-6 space-y-5 overflow-y-auto flex-1">
            {/* Safety Guarantee Banner */}
            <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-3 flex items-start gap-2.5 text-xs text-emerald-900">
              <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              <div>
                <span className="font-bold">Undian yang sudah ada tetap aman.</span>{' '}
                Menambahkan nomor atau peserta susulan hanya menyisipkan atlet ke lintasan kosong atau seri baru yang Anda pilih — tidak ada peserta lain yang berpindah atau berubah undiannya.
              </div>
            </div>

            {errorMessage && (
              <div className="bg-rose-50 border border-rose-200 rounded-xl p-3 flex items-start gap-2 text-xs text-rose-800">
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                <span>{errorMessage}</span>
              </div>
            )}

            {/* Mode 1: Existing Athlete Summary Card */}
            {isAddEventsMode && athlete && (
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                    Peserta Terdaftar
                  </div>
                  <div className="text-sm font-bold text-slate-900 mt-0.5">
                    {athlete.name}
                  </div>
                  <div className="text-xs text-slate-600 flex flex-wrap items-center gap-2 mt-0.5">
                    <span className="font-mono font-semibold text-sky-700">
                      {athlete.regNumber || athlete.nik}
                    </span>
                    <span>•</span>
                    <span>{athleteClub?.name || 'Independen'}</span>
                    <span>•</span>
                    <span>{athlete.gender === 'MALE' ? 'Putra' : 'Putri'}</span>
                    <span>•</span>
                    <span className="font-bold">KU {getCategoryLetter(athlete.ageGroup, athlete.age)}</span>
                  </div>
                </div>
                <div className="text-right">
                  <span className="text-[10px] font-bold uppercase text-slate-500 block">
                    Nomor Terdaftar Saat Ini
                  </span>
                  <div className="flex flex-wrap justify-end gap-1 mt-1">
                    {athlete.registeredEvents.length === 0 ? (
                      <span className="text-xs text-slate-400 italic">Belum ada nomor</span>
                    ) : (
                      athlete.registeredEvents.map(r => {
                        const ev = events.find(e => e.id === r.eventId);
                        return (
                          <span
                            key={r.eventId}
                            className="text-[10.5px] font-bold bg-white border border-slate-300 text-slate-700 px-1.5 py-0.5 rounded"
                          >
                            #{ev?.eventNumber ?? '?'}
                          </span>
                        );
                      })
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* Mode 2: Late Athlete Biodata Fields */}
            {!isAddEventsMode && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 bg-slate-50 border border-slate-200 rounded-xl p-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Nama Lengkap Peserta Susulan *
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={150}
                    value={name}
                    onChange={e => setName(e.target.value)}
                    placeholder="Contoh: Kenzo Alfarizi Pratama"
                    className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg focus:outline-hidden focus:border-sky-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    No. Register (Kosongkan untuk Otomatis)
                  </label>
                  <input
                    type="text"
                    maxLength={50}
                    value={regNumber}
                    onChange={e => setRegNumber(e.target.value)}
                    placeholder={
                      name.trim()
                        ? `Otomatis: ${generateRegisterNumber(name, athletes.length + 1)}`
                        : 'Contoh: REG-KEN-101'
                    }
                    className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg font-mono focus:outline-hidden focus:border-sky-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Jenis Kelamin *
                  </label>
                  <select
                    value={gender}
                    onChange={e => setGender(e.target.value as 'MALE' | 'FEMALE')}
                    className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg focus:outline-hidden focus:border-sky-500"
                  >
                    <option value="MALE">Putra (PA)</option>
                    <option value="FEMALE">Putri (PI)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Asal Klub / Kontingen *
                  </label>
                  <select
                    value={clubId}
                    onChange={e => setClubId(e.target.value)}
                    className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg focus:outline-hidden focus:border-sky-500"
                  >
                    {clubs.map(c => (
                      <option key={c.id} value={c.id}>
                        {c.name} ({c.code})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Tanggal Lahir *
                  </label>
                  <input
                    type="date"
                    required
                    value={birthDate}
                    onChange={e => setBirthDate(e.target.value)}
                    className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg focus:outline-hidden focus:border-sky-500"
                  />
                </div>

                <div className="bg-sky-50 border border-sky-200 rounded-lg p-3 flex items-center justify-between">
                  <div>
                    <span className="text-[10px] uppercase font-bold text-sky-700 block">
                      KU Otomatis
                    </span>
                    <span className="text-sm font-extrabold text-sky-900">
                      {previewKU.replace('_', ' ')}
                    </span>
                  </div>
                  <div className="text-right">
                    <span className="text-[10px] text-sky-700 block">Usia Per Cutoff</span>
                    <span className="text-sm font-mono font-bold text-sky-900">
                      {previewAge} Tahun
                    </span>
                  </div>
                </div>
              </div>
            )}

            {/* Event Selector + Manual Heat & Lane Assignment */}
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="text-xs font-bold text-slate-800">
                  {isAddEventsMode
                    ? 'Pilih Nomor Lomba Tambahan & Tentukan Seri / Lintasan Manual'
                    : 'Pilih Nomor Lomba & Tentukan Seri / Lintasan Manual'}
                </label>
                <span className="text-[11px] font-semibold text-sky-700 bg-sky-50 border border-sky-200 px-2 py-0.5 rounded">
                  {selectedDrafts.length} nomor dipilih
                </span>
              </div>

              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={eventSearch}
                  onChange={e => setEventSearch(e.target.value)}
                  placeholder="Cari nomor acara, gaya, jarak, atau KU..."
                  className="w-full pl-8 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-hidden focus:border-sky-500 focus:bg-white"
                />
              </div>

              <div className="max-h-[340px] overflow-y-auto border border-slate-200 rounded-xl divide-y divide-slate-200">
                {availableEvents.length === 0 ? (
                  <div className="p-6 text-center text-xs text-slate-400 italic">
                    {isAddEventsMode && events.length > 0 && !eventSearch
                      ? 'Peserta ini sudah terdaftar pada seluruh nomor lomba.'
                      : 'Tidak ada nomor lomba yang sesuai.'}
                  </div>
                ) : (
                  availableEvents.map(ev => {
                    const draft = selectedDrafts.find(d => d.eventId === ev.id);
                    const isSelected = Boolean(draft);
                    const evPool = getEventPoolInfo(ev);
                    const sortedHeats = [...(ev.heats || [])].sort(
                      (a, b) => a.heatNumber - b.heatNumber
                    );
                    const hasHeats = sortedHeats.length > 0;
                    const maxHeatNo = hasHeats
                      ? Math.max(...sortedHeats.map(h => h.heatNumber))
                      : 0;
                    const newHeatOptionNo = maxHeatNo + 1;

                    const selectedHeatObj = draft
                      ? sortedHeats.find(h => h.heatNumber === draft.heatNumber)
                      : undefined;

                    return (
                      <div
                        key={ev.id}
                        className={`p-3 space-y-2.5 transition-colors ${
                          isSelected ? 'bg-sky-50/60' : 'bg-white hover:bg-slate-50'
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <label className="flex items-center gap-2.5 cursor-pointer flex-1 min-w-[200px]">
                            <input
                              type="checkbox"
                              checked={isSelected}
                              onChange={() => toggleEvent(ev)}
                              className="rounded-sm border-slate-300 text-sky-600 focus:ring-sky-500"
                            />
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="font-bold text-slate-900 text-xs">
                                  #{ev.eventNumber}:
                                </span>
                                <span className="text-xs font-semibold text-slate-800">
                                  {ev.title}
                                </span>
                                <span className="text-[10px] bg-slate-100 text-slate-600 px-1.5 py-0.5 rounded font-semibold border border-slate-200">
                                  {getEventAgeGroupsLabel(ev)}
                                </span>
                                {championship.useDualPoolLanes && (
                                  <span className={`text-[10px] px-1.5 py-0.5 rounded font-bold border ${
                                    evPool.courseType === '25m'
                                      ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                      : 'bg-indigo-50 text-indigo-800 border-indigo-200'
                                  }`}>
                                    {evPool.courseLabel} · {evPool.poolLanes}L
                                  </span>
                                )}
                              </div>
                              <div className="text-[10.5px] text-slate-500 mt-0.5">
                                {hasHeats ? (
                                  <span className="text-amber-700 font-semibold">
                                    Sudah diundi ({sortedHeats.length} Seri) — disarankan input lintasan manual
                                  </span>
                                ) : (
                                  <span className="text-slate-500">
                                    Belum diundi — bisa langsung input lintasan manual atau nanti
                                  </span>
                                )}
                              </div>
                            </div>
                          </label>

                          {isSelected && draft && (
                            <div className="flex items-center gap-1.5 shrink-0">
                              <span className="text-[11px] text-slate-600 font-medium">
                                Seed Time:
                              </span>
                              <input
                                type="text"
                                value={draft.seedTime}
                                onChange={e =>
                                  updateDraft(ev.id, { seedTime: e.target.value })
                                }
                                placeholder="NT"
                                className="w-24 px-2 py-1 text-xs bg-white border border-slate-300 rounded-md font-mono text-center focus:outline-hidden focus:border-sky-500"
                              />
                            </div>
                          )}
                        </div>

                        {isSelected && draft && (
                          <div className="ml-6 bg-white border border-sky-200 rounded-lg p-3 space-y-2.5">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <label className="flex items-center gap-2 text-xs font-semibold text-slate-800 cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={draft.assignManual}
                                  onChange={e => {
                                    const checked = e.target.checked;
                                    if (checked) {
                                      const slot = findDefaultEmptySlot(ev);
                                      updateDraft(ev.id, {
                                        assignManual: true,
                                        heatNumber: slot.heatNumber,
                                        laneNumber: slot.laneNumber,
                                      });
                                    } else {
                                      updateDraft(ev.id, { assignManual: false });
                                    }
                                  }}
                                  className="rounded-sm border-slate-300 text-sky-600 focus:ring-sky-500"
                                />
                                <span>Input Seri &amp; Lintasan Manual</span>
                              </label>
                              {!draft.assignManual && (
                                <span className="text-[10.5px] text-slate-500 italic">
                                  Terdaftar tanpa mengubah seri (dapat diundi/ditempatkan nanti)
                                </span>
                              )}
                            </div>

                            {draft.assignManual && (
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <div>
                                  <label className="block text-[10.5px] font-bold uppercase text-slate-600 mb-1">
                                    Pilih Seri
                                  </label>
                                  <select
                                    value={draft.heatNumber}
                                    onChange={e => {
                                      const nextHeat = parseInt(e.target.value, 10);
                                      const nextLane = findFirstEmptyLaneInHeat(ev, nextHeat);
                                      updateDraft(ev.id, {
                                        heatNumber: nextHeat,
                                        laneNumber: nextLane,
                                      });
                                    }}
                                    className="w-full px-2.5 py-1.5 text-xs bg-slate-50 border border-slate-300 rounded-md font-semibold focus:outline-hidden focus:border-sky-500 focus:bg-white"
                                  >
                                    {sortedHeats.map(h => (
                                      <option key={h.heatNumber} value={h.heatNumber}>
                                        Seri {h.heatNumber} ({h.lanes.length}/{evPool.poolLanes} lintasan terisi)
                                        {h.isCompleted ? ' • Selesai' : ''}
                                      </option>
                                    ))}
                                    <option value={newHeatOptionNo}>
                                      + Buat Seri Baru (Seri {newHeatOptionNo})
                                    </option>
                                  </select>
                                </div>

                                <div>
                                  <label className="block text-[10.5px] font-bold uppercase text-slate-600 mb-1">
                                    Pilih Lintasan (Kosong)
                                  </label>
                                  <select
                                    value={draft.laneNumber}
                                    onChange={e =>
                                      updateDraft(ev.id, {
                                        laneNumber: parseInt(e.target.value, 10),
                                      })
                                    }
                                    className="w-full px-2.5 py-1.5 text-xs bg-slate-50 border border-slate-300 rounded-md font-semibold focus:outline-hidden focus:border-sky-500 focus:bg-white"
                                  >
                                    {evPool.allLaneNumbers.map(laneNo => {
                                      const occupant = selectedHeatObj?.lanes.find(
                                        l => l.laneNumber === laneNo
                                      );
                                      const isOccupied = Boolean(occupant);
                                      const occName = occupant
                                        ? athleteMap.get(occupant.athleteId)?.name || 'Peserta lain'
                                        : '';
                                      const isInactive = !evPool.activeLaneSet.has(laneNo);
                                      return (
                                        <option
                                          key={laneNo}
                                          value={laneNo}
                                          disabled={isOccupied}
                                        >
                                          Lintasan {laneNo}
                                          {isInactive ? ' (Non-aktif)' : ''} —{' '}
                                          {isOccupied ? `Terisi: ${occName}` : 'Kosong'}
                                        </option>
                                      );
                                    })}
                                  </select>
                                </div>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>

          {/* Footer Buttons */}
          <div className="px-6 py-3.5 border-t border-slate-200 bg-slate-50 flex items-center justify-end gap-2 shrink-0">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-200 rounded-lg transition-colors cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-sky-600 hover:bg-sky-700 rounded-lg shadow-xs transition-colors cursor-pointer"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>
                {isAddEventsMode
                  ? 'Simpan Penambahan Nomor'
                  : 'Simpan Peserta Susulan'}
              </span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
