/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useMemo, useEffect, useRef, useCallback } from 'react';
import { useSwimData } from '../context/SwimDataContext';
import { 
  STROKE_LABELS, 
  formatTimeDifference, 
  formatDateToDDMMYYYY, 
  formatDateToDDMMMMYYYY,
  formatChampionshipDateRange,
  getCategoryLetter 
} from '../utils/timeUtils';
import { groupBestSwimmersByAgeGroup, matchesSwimmerAgeGroup } from '../utils/scoring';
import { Printer, X, Download, Filter, Sparkles, Edit3, ChevronDown, Check } from 'lucide-react';
import { SwimEvent } from '../types/swim';
import { LetterheadBanner } from './LetterheadBanner';
import { formatChampionshipPoolSummary, resolvePoolConfigForEvent } from '../utils/seeding';

export const PrintModal: React.FC = () => {
  const { 
    activePrintDoc, 
    openPrintModal,
    closePrintModal, 
    printTargetEventId, 
    printTargetClubId,
    printTargetAgeGroup,
    championship, 
    updateChampionship,
    events, 
    athletes, 
    clubs, 
    incidents, 
    recordBreakers, 
    officialMinutes, 
    clubMedalTally, 
    bestSwimmers,
    customAgeGroups,
    getStrokeLabel,
    getAgeGroupLabel,
    getEventAgeGroupsLabel
  } = useSwimData();

  const [selectedClubIds, setSelectedClubIds] = useState<string[]>([]);
  const [showClubPicker, setShowClubPicker] = useState<boolean>(false);
  const clubPickerRef = useRef<HTMLDivElement | null>(null);
  const [selectedNomorEventId, setSelectedNomorEventId] = useState<string>('ALL');
  const [bestSwimmerKUFilter, setBestSwimmerKUFilter] = useState<string>('ALL');
  const [bestSwimmerGenderFilter, setBestSwimmerGenderFilter] = useState<'ALL' | 'MALE' | 'FEMALE'>('ALL');
  const [bestSwimmerTopLimit, setBestSwimmerTopLimit] = useState<'ALL' | 'TOP3'>('ALL');
  const [contactName, setContactName] = useState<string>('Sekretariat Panitia Pelaksana');
  const [contactEmail, setContactEmail] = useState<string>('');
  const [contactPhone, setContactPhone] = useState<string>('');
  const [showEditContact, setShowEditContact] = useState<boolean>(false);
  const [bukuAcaraSession, setBukuAcaraSession] = useState<string>('ALL');
  const [handoverEventFilter, setHandoverEventFilter] = useState<string>('ALL');
  const [handoverOrientation, setHandoverOrientation] = useState<'landscape' | 'portrait'>('landscape');
  const [showEditChairman, setShowEditChairman] = useState<boolean>(false);
  const [chairmanDraft, setChairmanDraft] = useState<string>('');
  const printableRef = useRef<HTMLDivElement | null>(null);

  const clubMap = useMemo(() => new Map(clubs.map(c => [c.id, c])), [clubs]);
  const eventMap = useMemo(() => new Map(events.map(e => [e.id, e])), [events]);
  const athleteMap = useMemo(() => new Map(athletes.map(a => [a.id, a])), [athletes]);

  // Available sessions in championship
  const allSessions = useMemo(() => {
    const s = new Set<number>();
    events.forEach(e => s.add(e.session || 1));
    return Array.from(s).sort((a, b) => a - b);
  }, [events]);

  // Events filtered for Buku Acara / Meet Program
  const bukuAcaraEvents = useMemo(() => {
    return events.filter(e => {
      if (bukuAcaraSession !== 'ALL' && e.session !== parseInt(bukuAcaraSession, 10)) {
        return false;
      }
      return true;
    }).sort((a, b) => a.eventNumber - b.eventNumber);
  }, [events, bukuAcaraSession]);

  const bestSwimmerKUOptions = useMemo(() => {
    const activeCustom = customAgeGroups
      .filter(ag => ag.isActive && ag.code !== 'OPEN')
      .slice()
      .sort((a, b) => a.minAge - b.minAge || a.maxAge - b.maxAge);

    const options = activeCustom.map(ag => ({
      code: ag.code,
      label: ag.label || ag.name,
      count: bestSwimmers.filter(s => matchesSwimmerAgeGroup(s, ag.code, customAgeGroups)).length,
    }));

    bestSwimmers.forEach(s => {
      const covered = options.some(o => matchesSwimmerAgeGroup(s, o.code, customAgeGroups));
      if (!covered && s.ageGroup) {
        options.push({
          code: s.ageGroup,
          label: getAgeGroupLabel(s.ageGroup, s.age),
          count: bestSwimmers.filter(bs => bs.ageGroup === s.ageGroup).length,
        });
      }
    });

    return options;
  }, [customAgeGroups, bestSwimmers, getAgeGroupLabel]);

  const filteredBestSwimmersForPrint = useMemo(() => {
    return bestSwimmers.filter(swimmer => {
      if (!matchesSwimmerAgeGroup(swimmer, bestSwimmerKUFilter, customAgeGroups)) return false;
      if (bestSwimmerGenderFilter !== 'ALL' && swimmer.gender !== bestSwimmerGenderFilter) return false;
      return true;
    });
  }, [bestSwimmers, bestSwimmerKUFilter, bestSwimmerGenderFilter, customAgeGroups]);

  const groupedBestSwimmersForPrint = useMemo(() => {
    const groups = groupBestSwimmersByAgeGroup(filteredBestSwimmersForPrint, customAgeGroups, getAgeGroupLabel);
    if (bestSwimmerTopLimit === 'TOP3') {
      return groups.map(group => ({
        ...group,
        swimmers: group.swimmers.slice(0, 3),
      }));
    }
    return groups;
  }, [filteredBestSwimmersForPrint, customAgeGroups, getAgeGroupLabel, bestSwimmerTopLimit]);

  // Statistics of athletes and registered event entries for every club
  const clubEntryStats = useMemo(() => {
    const map = new Map<string, {
      clubId: string;
      clubName: string;
      clubCode: string;
      city: string;
      province: string;
      maleAthletes: number;
      femaleAthletes: number;
      totalAthletes: number;
      totalNomorLomba: number;
      distinctEventsCount: number;
    }>();

    clubs.forEach(c => {
      map.set(c.id, {
        clubId: c.id,
        clubName: c.name,
        clubCode: c.code,
        city: c.city,
        province: c.province,
        maleAthletes: 0,
        femaleAthletes: 0,
        totalAthletes: 0,
        totalNomorLomba: 0,
        distinctEventsCount: 0,
      });
    });

    const eventSetByClub = new Map<string, Set<string>>();

    athletes.forEach(ath => {
      let stat = map.get(ath.clubId);
      if (!stat) {
        stat = {
          clubId: ath.clubId,
          clubName: 'Independen',
          clubCode: 'IND',
          city: '-',
          province: '-',
          maleAthletes: 0,
          femaleAthletes: 0,
          totalAthletes: 0,
          totalNomorLomba: 0,
          distinctEventsCount: 0,
        };
        map.set(ath.clubId, stat);
      }

      stat.totalAthletes += 1;
      if (ath.gender === 'MALE') {
        stat.maleAthletes += 1;
      } else {
        stat.femaleAthletes += 1;
      }

      const entriesCount = ath.registeredEvents?.length || 0;
      stat.totalNomorLomba += entriesCount;

      if (!eventSetByClub.has(ath.clubId)) {
        eventSetByClub.set(ath.clubId, new Set<string>());
      }
      const set = eventSetByClub.get(ath.clubId)!;
      ath.registeredEvents?.forEach(r => {
        if (r.eventId) set.add(r.eventId);
      });
    });

    map.forEach((stat, clubId) => {
      const set = eventSetByClub.get(clubId) || new Set<string>();
      stat.distinctEventsCount = set.size;
    });

    const list = Array.from(map.values()).sort((a, b) => {
      if (b.totalNomorLomba !== a.totalNomorLomba) {
        return b.totalNomorLomba - a.totalNomorLomba;
      }
      return a.clubName.localeCompare(b.clubName);
    });

    const grandTotalAthletes = list.reduce((sum, c) => sum + c.totalAthletes, 0);
    const grandTotalMale = list.reduce((sum, c) => sum + c.maleAthletes, 0);
    const grandTotalFemale = list.reduce((sum, c) => sum + c.femaleAthletes, 0);
    const grandTotalNomorLomba = list.reduce((sum, c) => sum + c.totalNomorLomba, 0);

    return {
      map,
      list,
      grandTotals: {
        totalAthletes: grandTotalAthletes,
        maleAthletes: grandTotalMale,
        femaleAthletes: grandTotalFemale,
        totalNomorLomba: grandTotalNomorLomba,
      }
    };
  }, [clubs, athletes]);

  // Synchronize club/event selection on open
  useEffect(() => {
    if (activePrintDoc === 'entry_list' || activePrintDoc === 'nomor_list' || activePrintDoc === 'start_list' || activePrintDoc === 'start_list_all' || activePrintDoc === 'buku_acara') {
      if (activePrintDoc === 'nomor_list') {
        if (printTargetEventId) {
          setSelectedNomorEventId(printTargetEventId);
        } else {
          setSelectedNomorEventId('ALL');
        }
      }
      if (activePrintDoc === 'entry_list') {
        if (printTargetClubId) {
          setSelectedClubIds([printTargetClubId]);
        } else {
          setSelectedClubIds([]);
        }
        setShowClubPicker(false);
      }
    } else if (activePrintDoc === 'best_swimmer') {
      setBestSwimmerKUFilter(printTargetAgeGroup || 'ALL');
      setBestSwimmerGenderFilter('ALL');
      setBestSwimmerTopLimit('ALL');
    } else if (activePrintDoc === 'certificate_handover') {
      setHandoverEventFilter(printTargetEventId || 'ALL');
      setChairmanDraft(championship.eventChairman || '');
      setShowEditChairman(false);
    }
  }, [activePrintDoc, printTargetEventId, printTargetClubId, printTargetAgeGroup, clubs, championship.eventChairman]);

  // Close multi-select club picker when clicking outside
  useEffect(() => {
    if (!showClubPicker) return;
    const handleClickOutside = (event: MouseEvent) => {
      if (clubPickerRef.current && !clubPickerRef.current.contains(event.target as Node)) {
        setShowClubPicker(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [showClubPicker]);

  const activeSelectedClubIds = useMemo(
    () => selectedClubIds.filter(id => clubMap.has(id)),
    [selectedClubIds, clubMap]
  );

  const selectedClubIdSet = useMemo(
    () => new Set(activeSelectedClubIds),
    [activeSelectedClubIds]
  );

  const isAllClubsSelected = activeSelectedClubIds.length === 0;
  const isSingleClubSelected = activeSelectedClubIds.length === 1;
  const singleSelectedClubId = isSingleClubSelected ? activeSelectedClubIds[0] : null;
  const isMultipleClubsSelected = activeSelectedClubIds.length > 1;

  const selectedClubSummary = useMemo(() => {
    if (isAllClubsSelected) {
      return {
        clubCount: clubEntryStats.list.filter(c => c.totalAthletes > 0).length,
        totalAthletes: clubEntryStats.grandTotals.totalAthletes,
        maleAthletes: clubEntryStats.grandTotals.maleAthletes,
        femaleAthletes: clubEntryStats.grandTotals.femaleAthletes,
        totalNomorLomba: clubEntryStats.grandTotals.totalNomorLomba,
      };
    }

    let totalAthletes = 0;
    let maleAthletes = 0;
    let femaleAthletes = 0;
    let totalNomorLomba = 0;
    activeSelectedClubIds.forEach(id => {
      const st = clubEntryStats.map.get(id);
      if (st) {
        totalAthletes += st.totalAthletes;
        maleAthletes += st.maleAthletes;
        femaleAthletes += st.femaleAthletes;
        totalNomorLomba += st.totalNomorLomba;
      }
    });

    return {
      clubCount: activeSelectedClubIds.length,
      totalAthletes,
      maleAthletes,
      femaleAthletes,
      totalNomorLomba,
    };
  }, [isAllClubsSelected, activeSelectedClubIds, clubEntryStats]);

  const toggleClubSelection = (clubId: string) => {
    setSelectedClubIds(prev => {
      const clean = prev.filter(id => clubMap.has(id));
      if (clean.includes(clubId)) {
        return clean.filter(id => id !== clubId);
      }
      return [...clean, clubId];
    });
  };

  // Sync contact details when single selected club changes
  useEffect(() => {
    if (singleSelectedClubId) {
      const c = clubMap.get(singleSelectedClubId);
      if (c) {
        setContactName(c.coach || 'Official Klub');
        setContactEmail(`${c.code.toLowerCase().replace(/[^a-z0-9]/g, '')}@gmail.com`);
        setContactPhone(c.contactNumber || '-');
      }
    } else {
      setContactName('Sekretariat Panitia Pelaksana');
      setContactEmail(`sekretariat.${(championship.city || 'panitia').toLowerCase().replace(/\s+/g, '')}@akuatik.id`);
      setContactPhone('-');
    }
  }, [singleSelectedClubId, clubMap, championship]);

  // Prepare Event Results if applicable
  const targetEvent = events.find(e => e.id === printTargetEventId) || events[0];

  const applyShrinkToFit = useCallback(() => {
    const container = printableRef.current;
    if (!container) return;

    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // Exact usable width:
    // - A4 Portrait: 21cm - 1.5cm - 1cm = 18.5cm @ 96dpi = 699px
    // - A5 Landscape (1.5cm margins): 21cm - 3cm = 18cm @ 96dpi = 680px
    // - A5 Portrait (1.5cm margins): 14.8cm - 3cm = 11.8cm @ 96dpi = 446px
    const TARGET_INNER_PX =
      activePrintDoc === 'certificate_handover'
        ? (handoverOrientation === 'landscape' ? 680 : 446)
        : 699;
    const MIN_FONT_PX = 5.5;
    const ARIAL_FAMILY = "'Arial', 'Helvetica Neue', Helvetica, sans-serif";
    const ARIAL_BLACK_FAMILY = "'Arial Black', 'Arial', sans-serif";
    const ARIAL_NARROW_FAMILY = "'Arial Narrow', 'Liberation Sans Narrow', 'Arial', sans-serif";
    const tables = container.querySelectorAll<HTMLTableElement>('table');
    if (tables.length === 0) return;

    // Single layout read
    const baseTableWidth = Math.min(container.clientWidth || TARGET_INNER_PX, TARGET_INNER_PX);

    // Pure CPU text measurement (zero forced reflows!)
    const updates: Array<{ cell: HTMLTableCellElement; fontSize: string }> = [];
    const widthCache = new Map<string, number>();

    const measure = (text: string, font: string): number => {
      const key = `${font}|${text}`;
      const cached = widthCache.get(key);
      if (cached !== undefined) return cached;
      if (ctx.font !== font) ctx.font = font;
      const w = ctx.measureText(text).width;
      widthCache.set(key, w);
      return w;
    };

    tables.forEach((table) => {
      const headerRow = table.querySelector('thead tr');
      if (!headerRow) return;

      const cols = table.querySelectorAll<HTMLTableColElement>('colgroup col');
      const colWidthsPct: number[] = [];

      if (cols.length > 0) {
        let sum = 0;
        cols.forEach((col) => {
          const match = (col.style.width || '').match(/([\d.]+)%/);
          const pct = match ? parseFloat(match[1]) : 0;
          colWidthsPct.push(pct);
          sum += pct;
        });
        if (sum > 0 && Math.abs(sum - 100) > 0.5) {
          for (let i = 0; i < colWidthsPct.length; i++) {
            colWidthsPct[i] = (colWidthsPct[i] / sum) * 100;
          }
        }
      }

      const fallbackColCount = headerRow.children.length || 1;
      const getColWidthPx = (colIndex: number): number => {
        const pct = colWidthsPct[colIndex] && colWidthsPct[colIndex] > 0
          ? colWidthsPct[colIndex]
          : 100 / fallbackColCount;
        return (pct / 100) * baseTableWidth;
      };

      const isCompactTable =
        table.classList.contains('print-entry-list-table') ||
        table.classList.contains('print-nomor-list-table') ||
        table.classList.contains('print-start-list-table') ||
        table.classList.contains('print-handover-table');

      const rows = table.rows;
      for (let r = 0; r < rows.length; r++) {
        const row = rows[r];
        const isHeaderRow = row.parentElement?.tagName === 'THEAD';
        let colCursor = 0;
        const cells = row.cells;

        for (let c = 0; c < cells.length; c++) {
          const cell = cells[c];
          const span = cell.colSpan || 1;
          const startCol = colCursor;
          colCursor += span;
          if (span > 1) continue;

          const rawText = (cell.textContent || '').trim();
          if (!rawText || rawText.length <= 2) {
            if (cell.style.fontSize) updates.push({ cell, fontSize: '' });
            continue;
          }

          const cls = cell.className || '';
          const basePx = isHeaderRow
            ? (isCompactTable ? 9.5 : 10.5)
            : (isCompactTable ? 9.5 : 11);
          const padX = isCompactTable ? 6 : 12;
          const targetWidth = getColWidthPx(startCol) - padX - 2;
          if (targetWidth <= 6) continue;

          const isBlack = cls.includes('font-black');
          const isBold =
            isHeaderRow ||
            cls.includes('font-bold') ||
            cls.includes('font-extrabold') ||
            isBlack;
          const isMedium = !isBold && (cls.includes('font-semibold') || cls.includes('font-medium'));
          const weight = isBlack ? '900' : isBold ? '700' : isMedium ? '600' : '400';
          const isNarrow = isCompactTable || cls.includes('font-arial-narrow');
          const family = isBlack
            ? ARIAL_BLACK_FAMILY
            : isNarrow
              ? ARIAL_NARROW_FAMILY
              : ARIAL_FAMILY;
          const stylePrefix = cls.includes('italic') ? 'italic ' : '';
          const font = `${stylePrefix}${weight} ${basePx}px ${family}`;

          const measuredText = cls.includes('uppercase') ? rawText.toUpperCase() : rawText;
          const textWidth = measure(measuredText, font);

          let nextFontSize = '';
          if (textWidth > targetWidth) {
            const shrunk = Math.max(MIN_FONT_PX, basePx * (targetWidth / textWidth) * 0.94);
            nextFontSize = `${shrunk.toFixed(2)}px`;
          }

          if (cell.style.fontSize !== nextFontSize) {
            updates.push({ cell, fontSize: nextFontSize });
          }
        }
      }
    });

    // Single write-only DOM batch
    for (let i = 0; i < updates.length; i++) {
      updates[i].cell.style.fontSize = updates[i].fontSize;
    }
  }, [activePrintDoc, handoverOrientation]);

  useEffect(() => {
    if (!activePrintDoc) return;

    const rafId = window.requestAnimationFrame(() => applyShrinkToFit());
    let resizeTimer: number | undefined;
    let fontsCancelled = false;

    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(() => {
        if (!fontsCancelled) applyShrinkToFit();
      });
    }

    const handleResize = () => {
      window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(() => applyShrinkToFit(), 150);
    };
    const handleBeforePrint = () => applyShrinkToFit();

    window.addEventListener('resize', handleResize);
    window.addEventListener('beforeprint', handleBeforePrint);

    return () => {
      fontsCancelled = true;
      window.cancelAnimationFrame(rafId);
      window.clearTimeout(resizeTimer);
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('beforeprint', handleBeforePrint);
    };
  }, [
    activePrintDoc,
    activeSelectedClubIds,
    selectedNomorEventId,
    bukuAcaraSession,
    bestSwimmerKUFilter,
    bestSwimmerGenderFilter,
    bestSwimmerTopLimit,
    handoverEventFilter,
    handoverOrientation,
    printTargetEventId,
    printTargetClubId,
    printTargetAgeGroup,
    athletes,
    events,
    clubs,
    incidents,
    clubMedalTally,
    bestSwimmers,
    applyShrinkToFit,
  ]);

  const handleTriggerPrint = () => {
    applyShrinkToFit();
    window.print();
  };

  const allLanes = targetEvent?.heats ? targetEvent.heats.flatMap(h => h.lanes) : [];
  const sortedEventResults = [...allLanes].sort((a, b) => {
    if (a.rankInEvent && b.rankInEvent) return a.rankInEvent - b.rankInEvent;
    if (a.rankInEvent) return -1;
    if (b.rankInEvent) return 1;
    return (a.finalTimeMs || 9999999) - (b.finalTimeMs || 9999999);
  });
  const winnerMs = sortedEventResults.find(l => l.rankInEvent === 1)?.finalTimeMs || 0;

  const getSignerName = (fullName: string) => {
    if (!fullName) return 'Official';
    const clean = fullName.split('(')[0].replace(/^(Drs\.|Dra\.|Ir\.|H\.|Hj\.)\s*/i, '').trim();
    const parts = clean.split(' ').filter(p => !p.includes('.') && p.length > 1);
    if (parts.length >= 2) return `${parts[0]} ${parts[1][0]}.`;
    if (parts.length === 1) return parts[0];
    return clean.slice(0, 14);
  };

  // Helper functions for Indonesian official entry list format
  const getKU = (ageGroup: string, age: number): string => {
    return getCategoryLetter(ageGroup, age);
  };

  const getDisplayRegNumber = (reg?: string, idx: number = 0): string => {
    if (!reg) return (412 + idx).toString();
    if (/^\d+$/.test(reg)) return reg;
    const match = reg.match(/\d+$/);
    if (match) return match[0];
    return reg;
  };

  const getDateParts = (birthDate?: string, age: number = 10) => {
    if (!birthDate || !birthDate.includes('-')) {
      const currentYear = new Date().getFullYear();
      return { day: '01', month: '01', year: (currentYear - age).toString() };
    }
    const parts = birthDate.split('-');
    if (parts[0].length === 4) {
      // yyyy-mm-dd
      return {
        day: (parts[2] || '01').padStart(2, '0'),
        month: (parts[1] || '01').padStart(2, '0'),
        year: parts[0] || '2016',
      };
    } else {
      // dd-mm-yyyy
      return {
        day: (parts[0] || '01').padStart(2, '0'),
        month: (parts[1] || '01').padStart(2, '0'),
        year: parts[2] || '2016',
      };
    }
  };

  const getEventIndonesianTitle = (ev: SwimEvent | undefined, athGender: 'MALE' | 'FEMALE', ku: string): string => {
    if (!ev) return '-';
    const rawTitle = (ev.title || '').trim();
    if (rawTitle) {
      return rawTitle
        .toUpperCase()
        .replace(/^(\d+)\s*M\b/, '$1 M')
        .replace(/\s+/g, ' ')
        .trim();
    }

    const strokeMap: Record<string, string> = {
      FREESTYLE: 'GAYA BEBAS',
      BACKSTROKE: 'GAYA PUNGGUNG',
      BREASTSTROKE: 'GAYA DADA',
      BUTTERFLY: 'GAYA KUPU-KUPU',
      INDIVIDUAL_MEDLEY: 'GAYA GANTI PERORANGAN',
      RELAY_FREESTYLE: 'ESTAFET GAYA BEBAS',
      RELAY_MEDLEY: 'ESTAFET GAYA GANTI',
    };
    const customStrokeLabel = getStrokeLabel(ev.stroke);
    const strokeName = (
      customStrokeLabel && customStrokeLabel !== ev.stroke
        ? customStrokeLabel
        : strokeMap[ev.stroke] || ev.stroke.replace(/_/g, ' ')
    ).toUpperCase();
    const effectiveGender = ev.gender === 'MALE' ? 'MALE' : ev.gender === 'FEMALE' ? 'FEMALE' : athGender;
    const genderName = effectiveGender === 'MALE' ? 'PUTRA' : 'PUTRI';
    const rawEventKUs = getEventAgeGroupsLabel(ev);
    const kuLabel =
      rawEventKUs && rawEventKUs !== '-'
        ? rawEventKUs.toUpperCase().startsWith('KU ') || rawEventKUs.toUpperCase().includes('SEMUA')
          ? rawEventKUs.toUpperCase()
          : `KU ${rawEventKUs.toUpperCase()}`
        : ku
          ? `KU ${ku.toUpperCase()}`
          : '';
    return `${ev.distance} M ${strokeName} ${genderName} ${kuLabel}`.replace(/\s+/g, ' ').trim();
  };

  // Compile Entry List rows matching exact reference layout
  const entryListRows = useMemo(() => {
    if (activePrintDoc !== 'entry_list') return [];

    const rows: {
      clubId: string;
      regNumber: string;
      athleteName: string;
      gender: 'MALE' | 'FEMALE';
      ku: string;
      clubName: string;
      tgl: string;
      bln: string;
      tahun: string;
      umur: number;
      noAcara: number | string;
      noLomba: string;
      waktu: string;
    }[] = [];

    const filtered = athletes.filter(a => {
      if (!isAllClubsSelected) {
        return selectedClubIdSet.has(a.clubId);
      }
      return true;
    });

    // Sort athletes: if viewing ALL or multiple clubs, group by club first (A-Z), then sort by Name A-Z
    const sorted = [...filtered].sort((a, b) => {
      if (!isSingleClubSelected) {
        const clubA = (clubMap.get(a.clubId)?.name || 'INDEPENDEN').trim();
        const clubB = (clubMap.get(b.clubId)?.name || 'INDEPENDEN').trim();
        const clubCmp = clubA.localeCompare(clubB, 'id', { sensitivity: 'base' });
        if (clubCmp !== 0) return clubCmp;
        if (a.clubId !== b.clubId) return a.clubId.localeCompare(b.clubId);
      }
      const nameCmp = (a.name || '').trim().localeCompare((b.name || '').trim(), 'id', { sensitivity: 'base' });
      if (nameCmp !== 0) return nameCmp;
      const numA = parseInt((a.regNumber || '').replace(/\D/g, ''), 10) || 0;
      const numB = parseInt((b.regNumber || '').replace(/\D/g, ''), 10) || 0;
      return numA - numB;
    });

    sorted.forEach((ath, idx) => {
      const club = clubMap.get(ath.clubId);
      const clubName = (club?.name || 'INDEPENDEN').toUpperCase();
      const ku = getKU(ath.ageGroup, ath.age);
      const regNo = getDisplayRegNumber(ath.regNumber, idx);
      const dateParts = getDateParts(ath.birthDate, ath.age);

      if (ath.registeredEvents && ath.registeredEvents.length > 0) {
        const sortedRegs = [...ath.registeredEvents].sort((r1, r2) => {
          const ev1 = eventMap.get(r1.eventId)?.eventNumber ?? 999999;
          const ev2 = eventMap.get(r2.eventId)?.eventNumber ?? 999999;
          return ev1 - ev2;
        });
        sortedRegs.forEach(reg => {
          const ev = eventMap.get(reg.eventId);
          const eventNo = ev ? ev.eventNumber : '-';
          const eventTitle = getEventIndonesianTitle(ev, ath.gender, ku);
          const waktu = (!reg.seedTime || reg.seedTime === '00:00.00' || reg.seedTime === 'NT' || reg.seedTimeMs === 0)
            ? 'NT'
            : reg.seedTime;

          rows.push({
            clubId: ath.clubId,
            regNumber: regNo,
            athleteName: ath.name.toUpperCase(),
            gender: ath.gender,
            ku,
            clubName,
            tgl: dateParts.day,
            bln: dateParts.month,
            tahun: dateParts.year,
            umur: ath.age,
            noAcara: eventNo,
            noLomba: eventTitle,
            waktu,
          });
        });
      } else {
        rows.push({
          clubId: ath.clubId,
          regNumber: regNo,
          athleteName: ath.name.toUpperCase(),
          gender: ath.gender,
          ku,
          clubName,
          tgl: dateParts.day,
          bln: dateParts.month,
          tahun: dateParts.year,
          umur: ath.age,
          noAcara: '-',
          noLomba: '-',
          waktu: 'NT',
        });
      }
    });

    return rows;
  }, [activePrintDoc, athletes, isAllClubsSelected, isSingleClubSelected, selectedClubIdSet, clubMap, eventMap]);

  // Grouped events and participants for Nomor List printing
  const nomorListEvents = useMemo(() => {
    if (activePrintDoc !== 'nomor_list') return [];

    const evList = events
      .filter(ev => selectedNomorEventId === 'ALL' || ev.id === selectedNomorEventId)
      .sort((a, b) => a.eventNumber - b.eventNumber);

    return evList.map(ev => {
      // Find all heat/lane mappings for this event if seeded
      const seedingMap = new Map<string, { heat: number; lane: number }>();
      if (ev.heats) {
        ev.heats.forEach(h => {
          h.lanes.forEach(l => {
            if (l.athleteId) {
              seedingMap.set(l.athleteId, { heat: h.heatNumber, lane: l.laneNumber });
            }
          });
        });
      }

      const participants: {
        athleteId: string;
        regNumber: string;
        name: string;
        gender: 'MALE' | 'FEMALE';
        birthDate: string;
        age: number;
        ageGroup: string;
        clubName: string;
        clubCode: string;
        seedTime: string;
        seedTimeMs: number;
        heatNumber?: number;
        laneNumber?: number;
      }[] = [];

      athletes.forEach(ath => {
        if (!ath.registeredEvents) return;
        const reg = ath.registeredEvents.find(r => r.eventId === ev.id);
        if (reg) {
          const club = clubMap.get(ath.clubId);
          const clubName = (club?.name || 'INDEPENDEN').toUpperCase();
          const clubCode = club?.code || 'IND';
          const regNumber = ath.regNumber || ath.nik || (412 + participants.length).toString();
          const seed = seedingMap.get(ath.id);

          participants.push({
            athleteId: ath.id,
            regNumber,
            name: ath.name.toUpperCase(),
            gender: ath.gender,
            birthDate: ath.birthDate,
            age: ath.age,
            ageGroup: ath.ageGroup,
            clubName,
            clubCode,
            seedTime: (!reg.seedTime || reg.seedTime === '00:00.00' || reg.seedTime === 'NT' || reg.seedTimeMs === 0) ? 'NT' : reg.seedTime,
            seedTimeMs: reg.seedTimeMs || 0,
            heatNumber: seed?.heat,
            laneNumber: seed?.lane,
          });
        }
      });

      // Sort participants by Seed Time ascending (NT at end)
      participants.sort((a, b) => {
        if (a.seedTimeMs === 0 && b.seedTimeMs !== 0) return 1;
        if (b.seedTimeMs === 0 && a.seedTimeMs !== 0) return -1;
        if (a.seedTimeMs !== b.seedTimeMs) return a.seedTimeMs - b.seedTimeMs;
        return a.name.localeCompare(b.name);
      });

      const totalClubs = new Set(participants.map(p => p.clubName)).size;

      return {
        event: ev,
        participants,
        totalParticipants: participants.length,
        totalClubs,
        isSeeded: ev.status === 'SEEDED' || ev.status === 'IN_PROGRESS' || ev.status === 'COMPLETED',
      };
    });
  }, [activePrintDoc, events, athletes, selectedNomorEventId, clubMap]);

  const totalNomorListParticipants = useMemo(() => {
    return nomorListEvents.reduce((acc, curr) => acc + curr.totalParticipants, 0);
  }, [nomorListEvents]);

  if (!activePrintDoc) return null;

  return (
    <div 
      id="print-modal-root"
      className="fixed inset-0 z-50 bg-slate-900/70 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4 overflow-y-auto print:static print:inset-auto print:z-auto print:bg-transparent print:p-0 print:m-0 print:overflow-visible print:block print:w-full print:backdrop-blur-none"
    >
      {/* Inline Print & Shrink-to-Fit Styles ensuring exact visual reproduction on screen and in PDF */}
      <style>{`
        .printable-content,
        .printable-content * {
          font-family: 'Arial', 'Helvetica Neue', Helvetica, sans-serif;
        }
        .printable-content .font-black {
          font-family: 'Arial Black', 'Arial', sans-serif !important;
          font-weight: 900;
        }
        .printable-content .font-arial-narrow,
        .printable-content .print-entry-list-table th,
        .printable-content .print-entry-list-table td,
        .printable-content .print-nomor-list-table th,
        .printable-content .print-nomor-list-table td,
        .printable-content .print-start-list-table th,
        .printable-content .print-start-list-table td {
          font-family: 'Arial Narrow', 'Liberation Sans Narrow', 'Arial', sans-serif !important;
        }
        .printable-content table {
          table-layout: fixed !important;
          width: 100% !important;
          max-width: 100% !important;
          border-collapse: collapse !important;
        }
        .printable-content table th:not([colspan]),
        .printable-content table th[colspan="1"],
        .printable-content table td:not([colspan]),
        .printable-content table td[colspan="1"] {
          white-space: nowrap !important;
          word-break: normal !important;
          overflow-wrap: normal !important;
          overflow: hidden !important;
        }
        .printable-content table th > *,
        .printable-content table td > * {
          font-size: inherit !important;
        }
        .printable-content .print-handover-table th,
        .printable-content .print-handover-table td {
          font-family: 'Arial', 'Helvetica Neue', Helvetica, sans-serif;
        }
        @media print {
          @page {
            size: ${activePrintDoc === 'certificate_handover' ? `A5 ${handoverOrientation}` : 'A4 portrait'};
            margin: ${activePrintDoc === 'certificate_handover' ? '1.5cm' : '1.5cm 1cm 1cm 1.5cm'};
          }
          .print-handover-page {
            page-break-inside: avoid !important;
            break-inside: avoid !important;
            width: 100% !important;
          }
          .print-handover-page:not(:last-child) {
            page-break-after: always !important;
            break-after: page !important;
          }
          html, body {
            background: #ffffff !important;
            color: #000000 !important;
            margin: 0 !important;
            padding: 0 !important;
            width: 100% !important;
            max-width: 100% !important;
            height: auto !important;
            overflow: visible !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
          header, footer, nav, main, aside, .print\\:hidden, [class*="print:hidden"] {
            display: none !important;
          }
          #print-modal-root {
            position: static !important;
            background: transparent !important;
            padding: 0 !important;
            margin: 0 !important;
            inset: auto !important;
            display: block !important;
            width: 100% !important;
            max-width: 100% !important;
            overflow: visible !important;
          }
          .printable-content {
            padding: 0 !important;
            margin: 0 !important;
            width: 100% !important;
            max-width: 100% !important;
            max-height: none !important;
            overflow: visible !important;
            box-shadow: none !important;
            border: none !important;
          }
          .print-entry-list-table,
          .print-nomor-list-table,
          .print-start-list-table {
            border-collapse: collapse !important;
            width: 100% !important;
            max-width: 100% !important;
            table-layout: fixed !important;
            page-break-inside: auto !important;
          }
          .print-entry-list-table thead,
          .print-nomor-list-table thead,
          .print-start-list-table thead {
            display: table-header-group !important;
          }
          .print-entry-list-table tfoot,
          .print-nomor-list-table tfoot,
          .print-start-list-table tfoot {
            display: table-footer-group !important;
          }
          .print-entry-list-table tr,
          .print-nomor-list-table tr,
          .print-start-list-table tr {
            page-break-inside: avoid !important;
            break-inside: avoid !important;
          }
          .printable-content table {
            width: 100% !important;
            max-width: 100% !important;
            table-layout: fixed !important;
            border-collapse: collapse !important;
            page-break-inside: auto !important;
          }
          .printable-content th,
          .printable-content td {
            overflow-wrap: normal !important;
            word-break: normal !important;
          }
          .printable-content th {
            text-align: center !important;
          }
          .printable-content table th:not([colspan]),
          .printable-content table th[colspan="1"],
          .printable-content table td:not([colspan]),
          .printable-content table td[colspan="1"] {
            white-space: nowrap !important;
            overflow-wrap: normal !important;
            word-break: normal !important;
            overflow: hidden !important;
          }
          .print-entry-list-table th,
          .print-nomor-list-table th,
          .print-start-list-table th {
            color: #dc2626 !important;
            font-weight: 700 !important;
            border: 1px solid #000000 !important;
            background-color: #ffffff !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
            padding: 2.5px 2px !important;
            font-size: 9.5px !important;
            line-height: 1.15 !important;
          }
          .print-entry-list-table td,
          .print-nomor-list-table td,
          .print-start-list-table td {
            border: 1px solid #000000 !important;
            color: #000000 !important;
            padding: 2px 3px !important;
            font-size: 9.5px !important;
            line-height: 1.15 !important;
          }
          .print-break-after-avoid {
            break-after: avoid !important;
            page-break-after: avoid !important;
          }
          .print-heat-block {
            break-inside: avoid !important;
            page-break-inside: avoid !important;
          }
        }
      `}</style>

      {/* Container - wider for entry list, nomor list, and start list table preview */}
      <div className={`bg-white rounded-2xl w-full shadow-2xl border border-slate-300 overflow-hidden my-4 max-h-[94vh] flex flex-col print:shadow-none print:border-none print:rounded-none print:my-0 print:mx-0 print:max-h-none print:max-w-none print:w-full print:overflow-visible print:bg-white ${
        (activePrintDoc === 'entry_list' || activePrintDoc === 'nomor_list' || activePrintDoc === 'start_list' || activePrintDoc === 'start_list_all' || activePrintDoc === 'buku_acara')
          ? 'max-w-5xl'
          : 'max-w-4xl'
      }`}>
        
        {/* Modal Top Action Bar (hidden in print) */}
        <div className="relative z-30 px-6 py-3.5 bg-slate-900 text-white flex flex-wrap items-center justify-between gap-3 shrink-0 print:hidden">
          <div className="flex items-center gap-2">
            <Printer className="w-4 h-4 text-sky-400" />
            <span className="font-bold text-sm">
              {(activePrintDoc === 'buku_acara' || activePrintDoc === 'start_list_all')
                ? 'Pratinjau Cetak Buku Acara Perlombaan (Official Meet Program)'
                : activePrintDoc === 'entry_list' 
                ? 'Pratinjau Cetak Entry List (Format Resmi PB Akuatik Indonesia)' 
                : activePrintDoc === 'nomor_list'
                ? 'Pratinjau Cetak Nomor List (Daftar Peserta per Nomor Lomba)'
                : activePrintDoc === 'start_list'
                ? 'Pratinjau Cetak Starting List (Susunan Lintasan Seri)'
                : activePrintDoc === 'certificate_handover'
                ? 'Pratinjau Daftar Serah Terima Piagam Juara 1, 2 & 3 (PDF A5)'
                : 'Pratinjau Cetak Dokumen Resmi (Format Standar A4)'}
            </span>
            {(activePrintDoc === 'entry_list' || activePrintDoc === 'nomor_list' || activePrintDoc === 'start_list' || activePrintDoc === 'start_list_all' || activePrintDoc === 'buku_acara') && (
              <span className="hidden md:inline-flex items-center text-[10.5px] font-semibold bg-sky-950 border border-sky-600/60 text-sky-300 px-2 py-0.5 rounded-full">
                A4 Potret (Pas Lebar Halaman)
              </span>
            )}
            {activePrintDoc === 'certificate_handover' && (
              <span className="hidden md:inline-flex items-center text-[10.5px] font-semibold bg-amber-950 border border-amber-500/60 text-amber-300 px-2 py-0.5 rounded-full">
                A5 {handoverOrientation === 'landscape' ? 'Lanskap' : 'Potret'} · Margin 1,5 cm
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 sm:gap-3">
            {/* Entry List Controls */}
            {activePrintDoc === 'entry_list' && (
              <>
                <div ref={clubPickerRef} className="relative">
                  <button
                    type="button"
                    onClick={() => setShowClubPicker(prev => !prev)}
                    className="flex items-center gap-2 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-lg px-2.5 py-1 text-xs cursor-pointer transition-colors"
                  >
                    <span className="text-slate-400">Pilih Klub:</span>
                    <span className="font-semibold text-white max-w-[200px] truncate">
                      {isAllClubsSelected
                        ? `Semua Club (${clubs.length})`
                        : isSingleClubSelected && singleSelectedClubId
                          ? `${clubMap.get(singleSelectedClubId)?.name || '1 Klub'}`
                          : `${activeSelectedClubIds.length} Klub Dipilih`}
                    </span>
                    <ChevronDown className={`w-3.5 h-3.5 text-slate-400 transition-transform ${showClubPicker ? 'rotate-180' : ''}`} />
                  </button>

                  {showClubPicker && (
                    <div className="absolute left-0 mt-1.5 w-80 max-w-[calc(100vw-3rem)] bg-white text-slate-900 rounded-xl shadow-2xl border border-slate-200 z-50 overflow-hidden">
                      <div className="px-3 py-2 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2">
                        <span className="text-[11px] font-bold uppercase tracking-wide text-slate-600">
                          Pilih Klub ({isAllClubsSelected ? 'Semua' : `${activeSelectedClubIds.length}/${clubs.length}`})
                        </span>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setSelectedClubIds([])}
                            className="text-[11px] font-semibold text-sky-700 hover:text-sky-900 cursor-pointer"
                          >
                            Semua Club
                          </button>
                          {!isAllClubsSelected && (
                            <>
                              <span className="text-slate-300">|</span>
                              <button
                                type="button"
                                onClick={() => setSelectedClubIds(clubs.map(c => c.id))}
                                className="text-[11px] font-semibold text-slate-600 hover:text-slate-900 cursor-pointer"
                              >
                                Centang Semua
                              </button>
                            </>
                          )}
                        </div>
                      </div>

                      <div className="max-h-64 overflow-y-auto divide-y divide-slate-100">
                        <label
                          className={`flex items-center gap-2.5 px-3 py-2 text-xs cursor-pointer transition-colors ${
                            isAllClubsSelected ? 'bg-sky-50 font-semibold text-sky-900' : 'hover:bg-slate-50 text-slate-700'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={isAllClubsSelected}
                            onChange={() => setSelectedClubIds([])}
                            className="rounded border-slate-300 text-sky-600 focus:ring-sky-500"
                          />
                          <span className="flex-1 truncate">Semua Club</span>
                          <span className="text-[10.5px] font-mono text-slate-500 shrink-0">
                            {clubEntryStats.grandTotals.totalNomorLomba} nomor
                          </span>
                        </label>

                        {clubs.map(c => {
                          const stat = clubEntryStats.map.get(c.id);
                          const totalNomor = stat ? stat.totalNomorLomba : 0;
                          const totalAth = stat ? stat.totalAthletes : 0;
                          const isChecked = selectedClubIdSet.has(c.id);
                          return (
                            <label
                              key={c.id}
                              className={`flex items-center gap-2.5 px-3 py-2 text-xs cursor-pointer transition-colors ${
                                isChecked ? 'bg-sky-50 font-semibold text-sky-900' : 'hover:bg-slate-50 text-slate-700'
                              }`}
                            >
                              <input
                                type="checkbox"
                                checked={isChecked}
                                onChange={() => toggleClubSelection(c.id)}
                                className="rounded border-slate-300 text-sky-600 focus:ring-sky-500"
                              />
                              <div className="flex-1 min-w-0">
                                <div className="truncate">{c.name}</div>
                                <div className="text-[10px] font-mono text-slate-400">
                                  {c.code} · {totalAth} atlet
                                </div>
                              </div>
                              <span className="text-[10.5px] font-mono text-slate-500 shrink-0">
                                {totalNomor} nomor
                              </span>
                            </label>
                          );
                        })}
                      </div>

                      <div className="px-3 py-2 bg-slate-50 border-t border-slate-200 flex items-center justify-between gap-2">
                        <span className="text-[10.5px] text-slate-500">
                          Total: <strong className="text-slate-800">{selectedClubSummary.totalNomorLomba}</strong> nomor ({selectedClubSummary.totalAthletes} atlet)
                        </span>
                        <button
                          type="button"
                          onClick={() => setShowClubPicker(false)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 bg-sky-600 hover:bg-sky-700 text-white text-[11px] font-semibold rounded-md cursor-pointer transition-colors"
                        >
                          <Check className="w-3 h-3" />
                          <span>Selesai</span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                <div className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 bg-slate-800 border border-slate-700 text-xs rounded-lg">
                  <span className="text-slate-400">Total Nomor:</span>
                  <span className="font-mono font-bold text-amber-300">
                    {selectedClubSummary.totalNomorLomba} Nomor
                  </span>
                </div>

                <button
                  type="button"
                  onClick={() => setShowEditContact(!showEditContact)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium rounded-lg transition-colors cursor-pointer"
                  title="Sesuaikan nama narahubung / coach, email, dan nomor telepon"
                >
                  <Edit3 className="w-3 h-3 text-slate-400" />
                  <span>Edit Kontak</span>
                </button>
              </>
            )}

            {/* Nomor List Controls */}
            {activePrintDoc === 'nomor_list' && (
              <>
                {/* Event Selector */}
                <div className="flex items-center gap-1.5 bg-slate-800 rounded-lg px-2.5 py-1 text-xs">
                  <span className="text-slate-400">Pilih Nomor:</span>
                  <select
                    value={selectedNomorEventId}
                    onChange={(e) => setSelectedNomorEventId(e.target.value)}
                    className="bg-slate-700 text-white rounded px-2 py-0.5 text-xs font-semibold focus:outline-hidden max-w-[240px] truncate"
                  >
                    <option value="ALL">Semua Nomor Lomba ({events.length} Nomor)</option>
                    {events.map(ev => {
                      const pCount = athletes.filter(a => a.registeredEvents?.some(r => r.eventId === ev.id)).length;
                      return (
                        <option key={ev.id} value={ev.id}>
                          #{ev.eventNumber} - {ev.title} ({pCount} Peserta)
                        </option>
                      );
                    })}
                  </select>
                </div>

                <div className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 bg-slate-800 border border-slate-700 text-xs rounded-lg">
                  <span className="text-slate-400">Total Peserta:</span>
                  <span className="font-mono font-bold text-amber-300">
                    {totalNomorListParticipants} Atlet
                  </span>
                </div>
              </>
            )}

            {(activePrintDoc === 'start_list' || activePrintDoc === 'start_list_all' || activePrintDoc === 'buku_acara') && (
              <>
                {/* Session filter for Buku Acara */}
                {(activePrintDoc === 'start_list_all' || activePrintDoc === 'buku_acara') && allSessions.length > 1 && (
                  <div className="flex items-center gap-1.5 bg-slate-800 rounded-lg px-2.5 py-1 text-xs">
                    <span className="text-slate-400">Sesi:</span>
                    <select
                      value={bukuAcaraSession}
                      onChange={(e) => setBukuAcaraSession(e.target.value)}
                      className="bg-slate-700 text-white rounded px-2 py-0.5 text-xs font-semibold focus:outline-hidden"
                    >
                      <option value="ALL">Semua Sesi ({events.length} Nomor)</option>
                      {allSessions.map(s => {
                        const cnt = events.filter(e => e.session === s).length;
                        return (
                          <option key={s} value={s.toString()}>
                            Sesi {s} ({cnt} Nomor)
                          </option>
                        );
                      })}
                    </select>
                  </div>
                )}

                <div className="flex items-center bg-slate-800 rounded-lg p-0.5 text-xs">
                  <button
                    type="button"
                    onClick={() => openPrintModal('buku_acara')}
                    className={`px-2.5 py-1 rounded-md font-medium transition-colors ${
                      (activePrintDoc === 'buku_acara' || activePrintDoc === 'start_list_all') ? 'bg-sky-500 text-white font-bold' : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    Buku Acara Lengkap
                  </button>
                  <button
                    type="button"
                    onClick={() => openPrintModal('start_list', printTargetEventId || undefined)}
                    className={`px-2.5 py-1 rounded-md font-medium transition-colors ${
                      activePrintDoc === 'start_list' ? 'bg-sky-500 text-white font-bold' : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    Nomor Ini Saja
                  </button>
                </div>
              </>
            )}

            {activePrintDoc === 'best_swimmer' && (
              <>
                <div className="flex items-center gap-1.5 bg-slate-800 rounded-lg px-2.5 py-1 text-xs">
                  <Filter className="w-3.5 h-3.5 text-sky-400" />
                  <span className="text-slate-400">Kelompok Umur:</span>
                  <select
                    value={bestSwimmerKUFilter}
                    onChange={(e) => setBestSwimmerKUFilter(e.target.value)}
                    className="bg-slate-700 text-white rounded px-2 py-0.5 text-xs font-semibold focus:outline-hidden max-w-[200px] truncate"
                  >
                    <option value="ALL">Semua Kelompok Umur ({bestSwimmers.length})</option>
                    {bestSwimmerKUOptions.map(opt => (
                      <option key={opt.code} value={opt.code}>
                        {opt.label} ({opt.count})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex items-center gap-1.5 bg-slate-800 rounded-lg px-2.5 py-1 text-xs">
                  <span className="text-slate-400">Gender:</span>
                  <select
                    value={bestSwimmerGenderFilter}
                    onChange={(e) => setBestSwimmerGenderFilter(e.target.value as 'ALL' | 'MALE' | 'FEMALE')}
                    className="bg-slate-700 text-white rounded px-2 py-0.5 text-xs font-semibold focus:outline-hidden"
                  >
                    <option value="ALL">Putra &amp; Putri</option>
                    <option value="MALE">Putra</option>
                    <option value="FEMALE">Putri</option>
                  </select>
                </div>

                <div className="flex items-center gap-1.5 bg-slate-800 rounded-lg px-2.5 py-1 text-xs">
                  <span className="text-slate-400">Peringkat:</span>
                  <select
                    value={bestSwimmerTopLimit}
                    onChange={(e) => setBestSwimmerTopLimit(e.target.value as 'ALL' | 'TOP3')}
                    className="bg-slate-700 text-white rounded px-2 py-0.5 text-xs font-semibold focus:outline-hidden"
                  >
                    <option value="ALL">Semua</option>
                    <option value="TOP3">3 Terbaik</option>
                  </select>
                </div>
              </>
            )}

            {activePrintDoc === 'certificate_handover' && (
              <>
                <div className="flex items-center gap-1.5 bg-slate-800 rounded-lg px-2.5 py-1 text-xs">
                  <span className="text-slate-400">Nomor Lomba:</span>
                  <select
                    value={handoverEventFilter}
                    onChange={(e) => setHandoverEventFilter(e.target.value)}
                    className="bg-slate-700 text-white rounded px-2 py-0.5 text-xs font-semibold focus:outline-hidden max-w-[220px] truncate"
                  >
                    <option value="ALL">Semua Nomor ({events.length} hal. A5)</option>
                    {[...events]
                      .sort((a, b) => a.eventNumber - b.eventNumber)
                      .map(ev => (
                        <option key={ev.id} value={ev.id}>
                          #{ev.eventNumber}: {ev.title}
                        </option>
                      ))}
                  </select>
                </div>

                <div className="flex items-center bg-slate-800 rounded-lg p-0.5 text-[11px] border border-slate-700">
                  <button
                    type="button"
                    onClick={() => setHandoverOrientation('landscape')}
                    className={`px-2 py-1 rounded-md font-semibold cursor-pointer transition-colors ${
                      handoverOrientation === 'landscape'
                        ? 'bg-amber-500 text-white'
                        : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    A5 Lanskap
                  </button>
                  <button
                    type="button"
                    onClick={() => setHandoverOrientation('portrait')}
                    className={`px-2 py-1 rounded-md font-semibold cursor-pointer transition-colors ${
                      handoverOrientation === 'portrait'
                        ? 'bg-amber-500 text-white'
                        : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    A5 Potret
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setChairmanDraft(championship.eventChairman || '');
                    setShowEditChairman(prev => !prev);
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1 bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium rounded-lg transition-colors cursor-pointer"
                  title="Ubah nama Ketua Pelaksana yang tampil di bawah tabel"
                >
                  <Edit3 className="w-3 h-3 text-amber-400" />
                  <span>Ketua Pelaksana</span>
                </button>
              </>
            )}

            <button
              onClick={handleTriggerPrint}
              className="flex items-center gap-1.5 px-3.5 py-1.5 bg-sky-500 hover:bg-sky-600 text-white text-xs font-bold rounded-lg shadow-xs transition-colors cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Cetak / Simpan PDF</span>
            </button>
            <button
              onClick={closePrintModal}
              className="text-slate-400 hover:text-white transition-colors cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Global Document Switcher Bar (Screen only, for immediate access to any document) */}
        <div className="bg-slate-800 px-6 py-2 flex items-center gap-1.5 overflow-x-auto text-xs border-b border-slate-700 print:hidden scrollbar-none">
          <span className="text-slate-400 font-semibold mr-1 shrink-0 text-[11px] uppercase tracking-wider">
            Ganti Dokumen:
          </span>
          <button
            onClick={() => openPrintModal('buku_acara')}
            className={`px-2.5 py-1 rounded-md font-semibold shrink-0 transition-colors cursor-pointer ${
              (activePrintDoc === 'buku_acara' || activePrintDoc === 'start_list_all')
                ? 'bg-sky-500 text-white shadow-xs'
                : 'text-slate-300 hover:text-white hover:bg-slate-700'
            }`}
          >
            📖 Buku Acara (Meet Program)
          </button>
          <button
            onClick={() => openPrintModal('nomor_list')}
            className={`px-2.5 py-1 rounded-md font-semibold shrink-0 transition-colors cursor-pointer ${
              activePrintDoc === 'nomor_list'
                ? 'bg-red-600 text-white shadow-xs'
                : 'text-slate-300 hover:text-white hover:bg-slate-700'
            }`}
          >
            📋 Nomor List
          </button>
          <button
            onClick={() => openPrintModal('entry_list')}
            className={`px-2.5 py-1 rounded-md font-semibold shrink-0 transition-colors cursor-pointer ${
              activePrintDoc === 'entry_list'
                ? 'bg-amber-600 text-white shadow-xs'
                : 'text-slate-300 hover:text-white hover:bg-slate-700'
            }`}
          >
            📝 Entry List
          </button>
          <button
            onClick={() => openPrintModal('start_list')}
            className={`px-2.5 py-1 rounded-md font-semibold shrink-0 transition-colors cursor-pointer ${
              activePrintDoc === 'start_list'
                ? 'bg-sky-600 text-white shadow-xs'
                : 'text-slate-300 hover:text-white hover:bg-slate-700'
            }`}
          >
            ⏱️ Start List (Per Nomor)
          </button>
          <button
            onClick={() => openPrintModal('result_sheet')}
            className={`px-2.5 py-1 rounded-md font-semibold shrink-0 transition-colors cursor-pointer ${
              activePrintDoc === 'result_sheet'
                ? 'bg-emerald-600 text-white shadow-xs'
                : 'text-slate-300 hover:text-white hover:bg-slate-700'
            }`}
          >
            🏁 Hasil Lomba
          </button>
          <button
            onClick={() => openPrintModal('certificate_handover', printTargetEventId || undefined)}
            className={`px-2.5 py-1 rounded-md font-semibold shrink-0 transition-colors cursor-pointer ${
              activePrintDoc === 'certificate_handover'
                ? 'bg-amber-600 text-white shadow-xs'
                : 'text-slate-300 hover:text-white hover:bg-slate-700'
            }`}
          >
            📜 Serah Terima Piagam (A5)
          </button>
          <button
            onClick={() => openPrintModal('medal_tally')}
            className={`px-2.5 py-1 rounded-md font-semibold shrink-0 transition-colors cursor-pointer ${
              activePrintDoc === 'medal_tally'
                ? 'bg-amber-500 text-white shadow-xs'
                : 'text-slate-300 hover:text-white hover:bg-slate-700'
            }`}
          >
            🥇 Perolehan Medali
          </button>
          <button
            onClick={() => openPrintModal('best_swimmer')}
            className={`px-2.5 py-1 rounded-md font-semibold shrink-0 transition-colors cursor-pointer ${
              activePrintDoc === 'best_swimmer'
                ? 'bg-indigo-600 text-white shadow-xs'
                : 'text-slate-300 hover:text-white hover:bg-slate-700'
            }`}
          >
            🏆 Perenang Terbaik
          </button>
          <button
            onClick={() => openPrintModal('incident_report')}
            className={`px-2.5 py-1 rounded-md font-semibold shrink-0 transition-colors cursor-pointer ${
              activePrintDoc === 'incident_report'
                ? 'bg-rose-600 text-white shadow-xs'
                : 'text-slate-300 hover:text-white hover:bg-slate-700'
            }`}
          >
            ⚠️ Rekap Kasus & DQ
          </button>
        </div>

        {/* Collapsible Contact Editor Toolbar (screen-only) */}
        {activePrintDoc === 'entry_list' && showEditContact && (
          <div className="bg-slate-100 border-b border-slate-200 px-6 py-2.5 flex flex-wrap items-center gap-3 text-xs print:hidden">
            <span className="font-semibold text-slate-700">Header Narahubung:</span>
            <input
              type="text"
              value={contactName}
              onChange={(e) => setContactName(e.target.value)}
              placeholder="Nama Kontak / Coach"
              className="bg-white border border-slate-300 rounded px-2.5 py-1 text-slate-800 text-xs w-44 focus:outline-sky-500"
            />
            <input
              type="text"
              value={contactEmail}
              onChange={(e) => setContactEmail(e.target.value)}
              placeholder="Email"
              className="bg-white border border-slate-300 rounded px-2.5 py-1 text-slate-800 text-xs w-64 focus:outline-sky-500"
            />
            <input
              type="text"
              value={contactPhone}
              onChange={(e) => setContactPhone(e.target.value)}
              placeholder="Nomor Telepon"
              className="bg-white border border-slate-300 rounded px-2.5 py-1 text-slate-800 text-xs w-36 focus:outline-sky-500"
            />
            <button
              type="button"
              onClick={() => setShowEditContact(false)}
              className="px-2 py-1 bg-slate-700 hover:bg-slate-800 text-white rounded text-xs"
            >
              Simpan
            </button>
          </div>
        )}

        {/* Collapsible Ketua Pelaksana Editor Toolbar (screen-only) */}
        {activePrintDoc === 'certificate_handover' && showEditChairman && (
          <div className="bg-amber-50 border-b border-amber-200 px-6 py-2.5 flex flex-wrap items-center gap-3 text-xs print:hidden">
            <span className="font-semibold text-amber-950">Nama Ketua Pelaksana:</span>
            <input
              type="text"
              maxLength={100}
              value={chairmanDraft}
              onChange={(e) => setChairmanDraft(e.target.value)}
              placeholder="Contoh: H. Budi Santoso, S.Pd."
              className="bg-white border border-amber-300 rounded px-2.5 py-1 text-slate-900 text-xs w-64 focus:outline-hidden focus:border-amber-500"
            />
            <button
              type="button"
              onClick={() => {
                updateChampionship({ eventChairman: chairmanDraft.trim().slice(0, 100) });
                setShowEditChairman(false);
              }}
              className="px-3 py-1 bg-amber-600 hover:bg-amber-700 text-white font-semibold rounded text-xs cursor-pointer"
            >
              Simpan
            </button>
            <button
              type="button"
              onClick={() => setShowEditChairman(false)}
              className="px-2 py-1 text-slate-600 hover:text-slate-900 text-xs cursor-pointer"
            >
              Tutup
            </button>
          </div>
        )}

        {/* Printable Document Body */}
        <div
          ref={printableRef}
          className="p-6 sm:p-10 overflow-y-auto printable-content font-sans text-slate-900 space-y-6 print:p-0 print:m-0 print:space-y-4 print:overflow-visible print:w-full"
        >
          
          {/* Official Letterhead (KOP SURAT RESMI) - entry_list, nomor_list, start_list, buku_acara, and certificate_handover render their own dedicated LetterheadBanner */}
          {activePrintDoc !== 'entry_list' && activePrintDoc !== 'nomor_list' && activePrintDoc !== 'start_list' && activePrintDoc !== 'start_list_all' && activePrintDoc !== 'buku_acara' && activePrintDoc !== 'certificate_handover' && (
            <LetterheadBanner
              logoLeft={championship.letterheadLogoLeft}
              logoRight={championship.letterheadLogoRight}
              logoLeftSize={championship.letterheadLogoLeftSize}
              logoRightSize={championship.letterheadLogoRightSize}
              className="border-b-2 border-slate-900 pb-4"
            >
              <div className="space-y-1">
                <h1 className="text-lg font-black uppercase text-slate-900 tracking-tight">
                  {championship.name}
                </h1>
                <div className="text-xs text-slate-600">
                  {championship.venue} · {formatChampionshipPoolSummary(championship)} · {formatChampionshipDateRange(championship.startDate, championship.endDate)}
                </div>
              </div>
            </LetterheadBanner>
          )}

          {/* ========================================================================= */}
          {/* DOCUMENT: ENTRY LIST (EXACT FORMAT MATCHING REFERENCE SCREENSHOT)          */}
          {/* ========================================================================= */}
          {activePrintDoc === 'entry_list' && (
            <div className="space-y-4 print:space-y-2 font-sans text-black">
              {/* Official Letterhead Header Title & Contact Line */}
              <LetterheadBanner
                logoLeft={championship.letterheadLogoLeft}
                logoRight={championship.letterheadLogoRight}
                logoLeftSize={championship.letterheadLogoLeftSize}
                logoRightSize={championship.letterheadLogoRightSize}
                className="pb-2 border-b-2 border-black"
              >
                <h1 className="text-xl sm:text-2xl font-bold tracking-[0.45em] uppercase text-black font-sans select-none">
                  E n t r y &nbsp; L i s t
                </h1>
                <div className="text-xs sm:text-sm font-normal text-black mt-1">
                  {contactName} &lt;{contactEmail}&gt; {contactPhone}
                </div>
              </LetterheadBanner>

              {/* Official Information Banner: Club & Total Nomor Lomba */}
              {isSingleClubSelected && singleSelectedClubId ? (
                <div className="border border-black bg-white px-3 py-2 text-black text-xs flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="font-bold text-red-600">CLUB:</span>{' '}
                    <span className="font-bold uppercase tracking-wide">
                      {clubMap.get(singleSelectedClubId)?.name || 'KLUB RENANG'}
                    </span>{' '}
                    <span className="text-[11px] text-slate-500 font-mono">({clubMap.get(singleSelectedClubId)?.code})</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-3">
                    <div>
                      Jumlah Atlet: <strong className="font-bold">{selectedClubSummary.totalAthletes}</strong> Orang{' '}
                      <span className="text-[10.5px] text-slate-500">
                        ({selectedClubSummary.maleAthletes} PA / {selectedClubSummary.femaleAthletes} PI)
                      </span>
                    </div>
                    <div className="border-l border-red-600 pl-2.5 font-bold text-red-600">
                      TOTAL NOMOR LOMBA DIIKUTI:{' '}
                      <span className="text-xs font-bold text-red-600">
                        {selectedClubSummary.totalNomorLomba}
                      </span>{' '}
                      NOMOR LOMBA
                    </div>
                  </div>
                </div>
              ) : (
                <div className="border border-black bg-white px-3 py-2 text-black text-xs flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="font-bold text-red-600">
                      {isMultipleClubsSelected ? `DAFTAR ENTRI ${activeSelectedClubIds.length} CLUB TERPILIH` : 'DAFTAR ENTRI SELURUH CLUB'}
                    </span>{' '}
                    <span className="text-[11px] text-slate-500">
                      {isMultipleClubsSelected
                        ? `(${activeSelectedClubIds.map(id => clubMap.get(id)?.code || clubMap.get(id)?.name || '').filter(Boolean).join(', ')})`
                        : `(${selectedClubSummary.clubCount} Club Terdaftar)`}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-3">
                    <div>
                      Total Atlet: <strong className="font-bold">{selectedClubSummary.totalAthletes}</strong> Orang{' '}
                      <span className="text-[10.5px] text-slate-500">
                        ({selectedClubSummary.maleAthletes} PA / {selectedClubSummary.femaleAthletes} PI)
                      </span>
                    </div>
                    <div className="border-l border-red-600 pl-2.5 font-bold text-red-600">
                      TOTAL KESELURUHAN NOMOR LOMBA:{' '}
                      <span className="text-xs font-bold text-red-600">
                        {selectedClubSummary.totalNomorLomba}
                      </span>{' '}
                      NOMOR LOMBA
                    </div>
                  </div>
                </div>
              )}

              {/* Grid Table with Black Solid Borders and Red Bold Headers */}
              <div className="overflow-x-auto w-full print:overflow-visible">
                <table className="w-full border-collapse border border-black text-black text-[10.5px] leading-tight print-entry-list-table table-fixed">
                  <colgroup>
                    <col style={{ width: '7%' }} />
                    <col style={{ width: '24%' }} />
                    <col style={{ width: '5%' }} />
                    <col style={{ width: '4%' }} />
                    <col style={{ width: '20%' }} />
                    <col style={{ width: '6.5%' }} />
                    <col style={{ width: '27.5%' }} />
                    <col style={{ width: '6%' }} />
                  </colgroup>
                  <thead>
                    <tr className="bg-white border-b border-black">
                      <th className="border border-black px-1 py-1 text-center font-bold text-red-600 whitespace-nowrap">
                        No. Regist.
                      </th>
                      <th className="border border-black px-1.5 py-1 text-center font-bold text-red-600 whitespace-nowrap">
                        Nama (Sesuai dengan akte kelahiran)
                      </th>
                      <th className="border border-black px-1 py-1 text-center font-bold text-red-600 whitespace-nowrap">
                        PA/PI
                      </th>
                      <th className="border border-black px-1 py-1 text-center font-bold text-red-600 whitespace-nowrap">
                        KU
                      </th>
                      <th className="border border-black px-1.5 py-1 text-center font-bold text-red-600 whitespace-nowrap">
                        Club
                      </th>
                      <th className="border border-black px-1 py-1 text-center font-bold text-red-600 whitespace-nowrap">
                        NO. Acara
                      </th>
                      <th className="border border-black px-1.5 py-1 text-center font-bold text-red-600 whitespace-nowrap">
                        NO. Lomba
                      </th>
                      <th className="border border-black px-1 py-1 text-center font-bold text-red-600 whitespace-nowrap">
                        Waktu
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {entryListRows.map((row, idx) => {
                      const isFirstOfClub = !isSingleClubSelected && (idx === 0 || row.clubId !== entryListRows[idx - 1]?.clubId);
                      const isLastOfClub = !isSingleClubSelected && (idx === entryListRows.length - 1 || row.clubId !== entryListRows[idx + 1]?.clubId);
                      const clubStat = clubEntryStats.map.get(row.clubId);

                      return (
                        <React.Fragment key={idx}>
                          {/* Club Section Header when viewing ALL or multiple clubs */}
                          {isFirstOfClub && (
                            <tr className="bg-slate-100/90 border-t-2 border-b border-black font-bold">
                              <td colSpan={8} className="border border-black px-2.5 py-1.5 text-left text-black font-extrabold text-[11px]">
                                <span className="text-red-600 uppercase">CLUB:</span> {row.clubName} &nbsp;|&nbsp;{' '}
                                <span className="font-semibold text-slate-800">
                                  {clubStat?.totalAthletes || 0} Atlet ({clubStat?.maleAthletes || 0} PA / {clubStat?.femaleAthletes || 0} PI)
                                </span>{' '}
                                &nbsp;|&nbsp;{' '}
                                <span className="text-red-700 font-black">
                                  TOTAL NOMOR LOMBA DIIKUTI: {clubStat?.totalNomorLomba || 0} NOMOR LOMBA
                                </span>
                              </td>
                            </tr>
                          )}

                          <tr className="border-b border-black hover:bg-slate-50/50 print:hover:bg-transparent">
                            <td className="border border-black px-1 py-1 text-center font-medium whitespace-nowrap">
                              {row.regNumber}
                            </td>
                            <td className="border border-black px-1.5 py-1 text-left font-medium whitespace-nowrap">
                              {row.athleteName}
                            </td>
                            <td className="border border-black px-1 py-1 text-center font-medium whitespace-nowrap">
                              {row.gender === 'MALE' ? 'PA' : 'PI'}
                            </td>
                            <td className="border border-black px-1 py-1 text-center font-medium whitespace-nowrap">
                              {row.ku}
                            </td>
                            <td className="border border-black px-1.5 py-1 text-left font-medium whitespace-nowrap">
                              {row.clubName}
                            </td>
                            <td className="border border-black px-1 py-1 text-center font-medium whitespace-nowrap">
                              {row.noAcara}
                            </td>
                            <td className="border border-black px-1.5 py-1 text-left font-medium whitespace-nowrap">
                              {row.noLomba}
                            </td>
                            <td className="border border-black px-1 py-1 text-center font-medium font-mono whitespace-nowrap">
                              {row.waktu}
                            </td>
                          </tr>

                          {/* Club Subtotal Row when viewing ALL clubs */}
                          {isLastOfClub && (
                            <tr className="bg-amber-50/80 border-b-2 border-black font-bold text-[10.5px]">
                              <td colSpan={5} className="border border-black px-2 py-1 text-right font-extrabold text-black uppercase">
                                Subtotal Nomor Lomba {row.clubName}:
                              </td>
                              <td colSpan={3} className="border border-black px-2 py-1 text-center font-black text-red-700">
                                {clubStat?.totalNomorLomba || 0} Nomor Lomba ({clubStat?.totalAthletes || 0} Atlet)
                              </td>
                            </tr>
                          )}
                        </React.Fragment>
                      );
                    })}

                    {entryListRows.length === 0 && (
                      <tr>
                        <td colSpan={8} className="border border-black py-8 text-center text-slate-500 italic">
                          Tidak ada entri atlet yang terdaftar untuk club ini.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>

              {/* Sub-summary count */}
              <div className="flex flex-wrap justify-between items-center text-[10px] text-slate-500 pt-1.5 border-t border-slate-200 print:text-black gap-2">
                <div>
                  Total:{' '}
                  <span className="font-bold text-slate-800">
                    {entryListRows.length} entri perlombaan
                  </span>
                  {' · '}
                  <span className="font-bold text-red-600">
                    {`${selectedClubSummary.totalNomorLomba} nomor lomba diikuti oleh ${selectedClubSummary.totalAthletes} atlet`}
                  </span>
                </div>
                <div className="text-slate-600">
                  Dicetak pada {formatDateToDDMMMMYYYY(new Date().toISOString().slice(0, 10))}
                </div>
              </div>
            </div>
          )}

          {/* ========================================================================= */}
          {/* DOCUMENT: NOMOR LIST (DAFTAR PESERTA DIKELOMPOKKAN PER NOMOR LOMBA)      */}
          {/* ========================================================================= */}
          {activePrintDoc === 'nomor_list' && (
            <div className="space-y-6 print:space-y-4 font-sans text-black">
              {/* Official Header */}
              <LetterheadBanner
                logoLeft={championship.letterheadLogoLeft}
                logoRight={championship.letterheadLogoRight}
                logoLeftSize={championship.letterheadLogoLeftSize}
                logoRightSize={championship.letterheadLogoRightSize}
                className="pb-2 border-b-2 border-black"
              >
                <h1 className="text-lg sm:text-xl font-black uppercase text-black tracking-tight font-sans mt-0.5">
                  {championship.name}
                </h1>
                <div className="text-sm sm:text-base font-extrabold uppercase text-red-600 tracking-wider mt-0.5">
                  DAFTAR PESERTA PER NOMOR LOMBA (NOMOR LIST)
                </div>
                <div className="text-[11px] text-black mt-0.5">
                  {championship.venue} · {formatChampionshipPoolSummary(championship)} · {formatChampionshipDateRange(championship.startDate, championship.endDate)}
                </div>
              </LetterheadBanner>

              {/* List of Events & Participant Tables */}
              {nomorListEvents.length === 0 ? (
                <div className="border border-black p-8 text-center text-slate-500 italic">
                  Tidak ada nomor lomba yang dipilih atau tidak ada peserta terdaftar.
                </div>
              ) : (
                nomorListEvents.map(({ event: ev, participants, totalParticipants, totalClubs }) => (
                  <div key={ev.id} className="space-y-1.5 print:space-y-0.5 print:mb-2.5">
                    {/* Event Banner */}
                    <div className="print-break-after-avoid border border-black bg-slate-50/90 px-3 py-1.5 print:py-1 flex flex-wrap items-center justify-between text-black font-bold text-xs">
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-black text-red-700 bg-red-100 px-2 py-0.5 rounded text-xs border border-red-300">
                          #{ev.eventNumber}
                        </span>
                        <span className="uppercase text-black font-extrabold text-[12px]">
                          {ev.title}
                        </span>
                        <span className="text-[11px] font-semibold text-black">
                          ({ev.gender === 'MALE' ? 'Putra' : ev.gender === 'FEMALE' ? 'Putri' : 'Campuran'} · {getEventAgeGroupsLabel(ev)})
                        </span>
                      </div>
                      <div className="text-[11px] font-mono text-black font-semibold">
                        Sesi {ev.session} · {ev.round === 'TIMED_FINAL' ? 'Timed Final' : 'Babak Penyisihan'} · {totalParticipants} Peserta · {ev.heats?.length || 0} Seri
                      </div>
                    </div>

                    {/* Participant Table */}
                    <table className="print-nomor-list-table print-entry-list-table w-full text-xs border border-black border-collapse">
                      <colgroup>
                        <col style={{ width: '4%' }} />
                        <col style={{ width: '12%' }} />
                        <col style={{ width: '32%' }} />
                        <col style={{ width: '5%' }} />
                        <col style={{ width: '6%' }} />
                        <col style={{ width: '22%' }} />
                        <col style={{ width: '10%' }} />
                        <col style={{ width: '9%' }} />
                      </colgroup>
                      <thead>
                        <tr>
                          <th className="border border-black px-1 py-1 text-center font-bold text-red-600">NO</th>
                          <th className="border border-black px-1.5 py-1 text-center font-bold text-red-600">NO. REG</th>
                          <th className="border border-black px-2 py-1 text-center font-bold text-red-600">NAMA LENGKAP ATLET</th>
                          <th className="border border-black px-1 py-1 text-center font-bold text-red-600">L/P</th>
                          <th className="border border-black px-1 py-1 text-center font-bold text-red-600">KU</th>
                          <th className="border border-black px-2 py-1 text-center font-bold text-red-600">KLUB RENANG</th>
                          <th className="border border-black px-1.5 py-1 text-center font-bold text-red-600">SEED TIME</th>
                          <th className="border border-black px-1 py-1 text-center font-bold text-red-600">SERI/LN</th>
                        </tr>
                      </thead>
                      <tbody>
                        {participants.length === 0 ? (
                          <tr>
                            <td colSpan={8} className="border border-black py-3 text-center text-slate-500 italic">
                              Belum ada peserta yang mendaftar pada nomor lomba ini.
                            </td>
                          </tr>
                        ) : (
                          participants.map((p, pIdx) => (
                            <tr key={p.athleteId} className="hover:bg-slate-50">
                              <td className="border border-black px-1 py-1 text-center font-mono font-medium">{pIdx + 1}</td>
                              <td className="border border-black px-1.5 py-1 text-center font-mono font-bold">{p.regNumber}</td>
                              <td className="border border-black px-2 py-1 text-left font-bold uppercase">{p.name}</td>
                              <td className="border border-black px-1 py-1 text-center font-semibold">{p.gender === 'MALE' ? 'L' : 'P'}</td>
                              <td className="border border-black px-1 py-1 text-center font-bold font-mono">{getKU(p.ageGroup, p.age)}</td>
                              <td className="border border-black px-2 py-1 text-left uppercase font-medium">{p.clubName}</td>
                              <td className="border border-black px-1.5 py-1 text-center font-mono font-bold">{p.seedTime || 'NT'}</td>
                              <td className="border border-black px-1 py-1 text-center font-mono font-semibold">
                                {p.heatNumber !== undefined && p.laneNumber !== undefined ? `S${p.heatNumber}/L${p.laneNumber}` : '-'}
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                      <tfoot>
                        <tr className="bg-slate-50 font-bold border-t border-black text-black">
                          <td colSpan={6} className="border border-black px-2 py-1 text-right font-extrabold uppercase text-[10.5px]">
                            SUBTOTAL PESERTA NOMOR LOMBA #{ev.eventNumber}:
                          </td>
                          <td colSpan={2} className="border border-black px-2 py-1 text-center font-black text-red-600 text-[10.5px]">
                            {totalParticipants} ATLET ({totalClubs} KLUB)
                          </td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                ))
              )}

              {/* Grand Total Footer */}
              <div className="border-t-2 border-black pt-2 flex flex-wrap items-center justify-between font-bold text-xs text-black">
                <div>
                  JUMLAH TOTAL:{' '}
                  <span className="font-extrabold text-red-600">
                    {nomorListEvents.length} NOMOR LOMBA · {totalNomorListParticipants} ENTRI PESERTA
                  </span>
                </div>
                <div className="text-[11px] text-slate-600">
                  Dicetak pada {formatDateToDDMMMMYYYY(new Date().toISOString().slice(0, 10))}
                </div>
              </div>
            </div>
          )}

          {/* ========================================================================= */}
          {/* DOCUMENT: START LIST ALL EVENTS (BUKU ACARA LOMBA LENGKAP)                */}
          {/* ========================================================================= */}
          {(activePrintDoc === 'start_list_all' || activePrintDoc === 'buku_acara') && (
            <div className="space-y-6 print:space-y-2 font-sans text-black">
              {/* Official Meet Header */}
              <LetterheadBanner
                logoLeft={championship.letterheadLogoLeft}
                logoRight={championship.letterheadLogoRight}
                logoLeftSize={championship.letterheadLogoLeftSize}
                logoRightSize={championship.letterheadLogoRightSize}
                className="pb-2 border-b-2 border-black"
              >
                <h1 className="text-lg sm:text-xl font-black uppercase text-black tracking-tight font-sans mt-0.5">
                  {championship.name}
                </h1>
                <div className="text-sm sm:text-base font-extrabold uppercase text-red-600 tracking-wider mt-0.5">
                  BUKU ACARA PERTANDINGAN & SUSUNAN LINTASAN LENGKAP (MEET PROGRAM / START LIST)
                </div>
                <div className="text-[11px] text-black mt-0.5">
                  {championship.venue} · {formatChampionshipPoolSummary(championship)} · {formatChampionshipDateRange(championship.startDate, championship.endDate)}
                  {bukuAcaraSession !== 'ALL' && ` · Sesi ${bukuAcaraSession}`}
                </div>
              </LetterheadBanner>

              {/* Event Listings */}
              {bukuAcaraEvents.map((ev) => (
                <div key={ev.id} className="space-y-1.5 print:space-y-1 print:mb-2.5">
                  {/* Event Banner */}
                  <div className="print-break-after-avoid border border-black bg-slate-50/90 px-3 py-1.5 print:py-1 flex flex-wrap items-center justify-between text-black font-bold text-xs">
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-black text-red-700 bg-red-100 px-2 py-0.5 rounded text-xs border border-red-300">
                        #{ev.eventNumber}
                      </span>
                      <span className="uppercase text-black font-extrabold text-[12px]">
                        {ev.title}
                      </span>
                      <span className="text-[11px] font-semibold text-black">
                        ({ev.gender === 'MALE' ? 'Putra' : ev.gender === 'FEMALE' ? 'Putri' : 'Campuran'} · {getEventAgeGroupsLabel(ev)})
                      </span>
                    </div>
                    <div className="text-[11px] font-mono text-black font-semibold">
                      Sesi {ev.session} · {ev.round === 'TIMED_FINAL' ? 'Timed Final' : 'Babak Penyisihan'} · {ev.heats?.length || 0} Seri
                      {championship.useDualPoolLanes && (() => {
                        const evPool = resolvePoolConfigForEvent(championship, ev);
                        return ` · ${evPool.shortLabel} (${evPool.poolLanes} Lintasan)`;
                      })()}
                      {ev.meetRecord && ` · Rekor: ${ev.meetRecord.time} (${ev.meetRecord.holder})`}
                    </div>
                  </div>

                  {/* Heats */}
                  {(!ev.heats || ev.heats.length === 0) ? (
                    <div className="border border-black p-4 text-xs text-slate-500 italic text-center bg-white">
                      Nomor lomba ini belum dijalankan undian seri (auto-seeding).
                    </div>
                  ) : (
                    ev.heats.map(heat => (
                      <div key={heat.heatNumber} className="space-y-0 print-heat-block">
                        {/* Heat Banner */}
                        <div className="print-break-after-avoid border border-black border-b-0 bg-slate-100 px-3 py-1 print:py-0.5 text-xs font-bold text-black uppercase flex items-center justify-between">
                          <span>SERI {heat.heatNumber} DARI {ev.heats.length}</span>
                          <span className="font-mono text-[11px] text-black font-bold">{heat.lanes.length} PERENANG</span>
                        </div>

                        {/* Starting Table */}
                        <table className="print-start-list-table print-entry-list-table w-full text-[10.5px] border border-black border-collapse mb-3 print:mb-1.5 table-fixed">
                          <colgroup>
                            <col style={{ width: '5.5%' }} />
                            <col style={{ width: '13.5%' }} />
                            <col style={{ width: '31%' }} />
                            <col style={{ width: '5%' }} />
                            <col style={{ width: '5%' }} />
                            <col style={{ width: '29%' }} />
                            <col style={{ width: '11%' }} />
                          </colgroup>
                          <thead>
                            <tr>
                              <th className="border border-black px-1 py-1 text-center font-bold text-red-600 whitespace-nowrap print-nowrap-cell">LINT</th>
                              <th className="border border-black px-1 py-1 text-center font-bold text-red-600 whitespace-nowrap print-nowrap-cell">NO. REG</th>
                              <th className="border border-black px-1.5 py-1 text-center font-bold text-red-600 whitespace-nowrap print-nowrap-cell">NAMA LENGKAP ATLET</th>
                              <th className="border border-black px-1 py-1 text-center font-bold text-red-600 whitespace-nowrap print-nowrap-cell">L/P</th>
                              <th className="border border-black px-1 py-1 text-center font-bold text-red-600 whitespace-nowrap print-nowrap-cell">KU</th>
                              <th className="border border-black px-1.5 py-1 text-center font-bold text-red-600 whitespace-nowrap print-nowrap-cell">KLUB RENANG</th>
                              <th className="border border-black px-1 py-1 text-center font-bold text-red-600 whitespace-nowrap print-nowrap-cell">SEED TIME</th>
                            </tr>
                          </thead>
                          <tbody>
                            {[...heat.lanes]
                              .sort((a, b) => a.laneNumber - b.laneNumber)
                              .map(lane => {
                                const ath = athleteMap.get(lane.athleteId);
                                const clb = ath ? clubMap.get(ath.clubId) : null;
                                const regText = ath?.regNumber || ath?.nik || '-';
                                const nameText = ath?.name || 'Tanpa Nama';
                                const clubText = `${clb?.name || '-'} (${clb?.code || '-'})`;
                                const regSizeClass = regText.length > 13 ? 'text-[8.5px]' : 'text-[9.5px]';
                                const nameSizeClass =
                                  nameText.length > 36
                                    ? 'text-[7.5px]'
                                    : nameText.length > 28
                                    ? 'text-[8.5px]'
                                    : nameText.length > 22
                                    ? 'text-[9.5px]'
                                    : 'text-[10.5px]';
                                const clubSizeClass =
                                  clubText.length > 36
                                    ? 'text-[7.5px]'
                                    : clubText.length > 28
                                    ? 'text-[8.5px]'
                                    : clubText.length > 22
                                    ? 'text-[9.5px]'
                                    : 'text-[10.5px]';
                                return (
                                  <tr key={`buku-heat-${heat.heatNumber}-lane-${lane.laneNumber}`} className="hover:bg-slate-50">
                                    <td className="border border-black px-1 py-1 text-center font-mono font-bold text-black whitespace-nowrap print-nowrap-cell">{lane.laneNumber}</td>
                                    <td className={`border border-black px-1 py-1 text-center font-mono font-bold text-black whitespace-nowrap print-nowrap-cell ${regSizeClass}`}>{regText}</td>
                                    <td className={`border border-black px-1.5 py-1 text-left font-bold uppercase text-black whitespace-nowrap print-nowrap-cell ${nameSizeClass}`}>{nameText}</td>
                                    <td className="border border-black px-1 py-1 text-center font-semibold text-black whitespace-nowrap print-nowrap-cell">{ath?.gender === 'MALE' ? 'L' : 'P'}</td>
                                    <td className="border border-black px-1 py-1 text-center font-medium text-black whitespace-nowrap print-nowrap-cell">{getKU(ath?.ageGroup || '', ath?.age || 0)}</td>
                                    <td className={`border border-black px-1.5 py-1 text-left uppercase font-medium text-black whitespace-nowrap print-nowrap-cell ${clubSizeClass}`}>{clubText}</td>
                                    <td className="border border-black px-1 py-1 text-center font-mono font-bold text-black whitespace-nowrap print-nowrap-cell">{lane.seedTime || 'NT'}</td>
                                  </tr>
                                );
                              })}
                          </tbody>
                        </table>
                      </div>
                    ))
                  )}
                </div>
              ))}

              {/* Grand Total Footer */}
              <div className="border-t-2 border-black pt-2 flex flex-wrap items-center justify-between font-bold text-xs text-black">
                <div>
                  JUMLAH TOTAL:{' '}
                  <span className="font-extrabold text-red-600">
                    {bukuAcaraEvents.length} NOMOR LOMBA · {bukuAcaraEvents.reduce((acc, ev) => acc + (ev.heats?.length || 0), 0)} SERI TERJADWAL
                  </span>
                </div>
                <div className="text-[11px] text-slate-600">
                  Dicetak pada {formatDateToDDMMMMYYYY(new Date().toISOString().slice(0, 10))}
                </div>
              </div>
            </div>
          )}

          {/* ========================================================================= */}
          {/* DOCUMENT: START LIST SINGLE EVENT (LEMBAR PERTANDINGAN SATU NOMOR)        */}
          {/* ========================================================================= */}
          {activePrintDoc === 'start_list' && targetEvent && (
            <div className="space-y-6 print:space-y-4 font-sans text-black">
              {/* Official Meet Header */}
              <LetterheadBanner
                logoLeft={championship.letterheadLogoLeft}
                logoRight={championship.letterheadLogoRight}
                logoLeftSize={championship.letterheadLogoLeftSize}
                logoRightSize={championship.letterheadLogoRightSize}
                className="pb-2 border-b-2 border-black"
              >
                <h1 className="text-lg sm:text-xl font-black uppercase text-black tracking-tight font-sans mt-0.5">
                  {championship.name}
                </h1>
                <div className="text-sm sm:text-base font-extrabold uppercase text-red-600 tracking-wider mt-0.5">
                  DAFTAR SUSUNAN LINTASAN PERTANDINGAN (START LIST)
                </div>
                <div className="text-[11px] text-black mt-0.5">
                  {championship.venue} · {formatChampionshipPoolSummary(championship)} · {formatChampionshipDateRange(championship.startDate, championship.endDate)}
                </div>
              </LetterheadBanner>

              {/* Event Details */}
              <div className="space-y-1.5 print:space-y-1">
                {/* Event Banner */}
                <div className="print-break-after-avoid border border-black bg-slate-50/90 px-3 py-1.5 print:py-1 flex flex-wrap items-center justify-between text-black font-bold text-xs">
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-black text-red-700 bg-red-100 px-2 py-0.5 rounded text-xs border border-red-300">
                      #{targetEvent.eventNumber}
                    </span>
                    <span className="uppercase text-black font-extrabold text-[12px]">
                      {targetEvent.title}
                    </span>
                    <span className="text-[11px] font-semibold text-black">
                      ({targetEvent.gender === 'MALE' ? 'Putra' : targetEvent.gender === 'FEMALE' ? 'Putri' : 'Campuran'} · {getEventAgeGroupsLabel(targetEvent)})
                    </span>
                  </div>
                  <div className="text-[11px] font-mono text-black font-semibold">
                    Sesi {targetEvent.session} · {targetEvent.round === 'TIMED_FINAL' ? 'Timed Final' : 'Babak Penyisihan'} · {targetEvent.heats?.length || 0} Seri
                    {championship.useDualPoolLanes && (() => {
                      const evPool = resolvePoolConfigForEvent(championship, targetEvent);
                      return ` · ${evPool.shortLabel} (${evPool.poolLanes} Lintasan)`;
                    })()}
                    {targetEvent.meetRecord && ` · Rekor: ${targetEvent.meetRecord.time} (${targetEvent.meetRecord.holder})`}
                  </div>
                </div>

                {/* Heats */}
                {(!targetEvent.heats || targetEvent.heats.length === 0) ? (
                  <div className="border border-black p-4 text-xs text-slate-500 italic text-center bg-white">
                    Nomor lomba ini belum dijalankan undian seri (auto-seeding).
                  </div>
                ) : (
                  targetEvent.heats.map(heat => (
                    <div key={heat.heatNumber} className="space-y-0 print-heat-block">
                      {/* Heat Banner */}
                      <div className="print-break-after-avoid border border-black border-b-0 bg-slate-100 px-3 py-1 print:py-0.5 text-xs font-bold text-black uppercase flex items-center justify-between">
                        <span>SERI {heat.heatNumber} DARI {targetEvent.heats.length}</span>
                        <span className="font-mono text-[11px] text-black font-bold">{heat.lanes.length} PERENANG</span>
                      </div>

                      {/* Starting Table */}
                      <table className="print-start-list-table print-entry-list-table w-full text-[10.5px] border border-black border-collapse mb-3 print:mb-1.5 table-fixed">
                        <colgroup>
                          <col style={{ width: '5.5%' }} />
                          <col style={{ width: '13.5%' }} />
                          <col style={{ width: '31%' }} />
                          <col style={{ width: '5%' }} />
                          <col style={{ width: '5%' }} />
                          <col style={{ width: '29%' }} />
                          <col style={{ width: '11%' }} />
                        </colgroup>
                        <thead>
                          <tr>
                            <th className="border border-black px-1 py-1 text-center font-bold text-red-600 whitespace-nowrap print-nowrap-cell">LINT</th>
                            <th className="border border-black px-1 py-1 text-center font-bold text-red-600 whitespace-nowrap print-nowrap-cell">NO. REG</th>
                            <th className="border border-black px-1.5 py-1 text-center font-bold text-red-600 whitespace-nowrap print-nowrap-cell">NAMA LENGKAP ATLET</th>
                            <th className="border border-black px-1 py-1 text-center font-bold text-red-600 whitespace-nowrap print-nowrap-cell">L/P</th>
                            <th className="border border-black px-1 py-1 text-center font-bold text-red-600 whitespace-nowrap print-nowrap-cell">KU</th>
                            <th className="border border-black px-1.5 py-1 text-center font-bold text-red-600 whitespace-nowrap print-nowrap-cell">KLUB RENANG</th>
                            <th className="border border-black px-1 py-1 text-center font-bold text-red-600 whitespace-nowrap print-nowrap-cell">SEED TIME</th>
                          </tr>
                        </thead>
                        <tbody>
                          {[...heat.lanes]
                            .sort((a, b) => a.laneNumber - b.laneNumber)
                            .map(lane => {
                              const ath = athleteMap.get(lane.athleteId);
                              const clb = ath ? clubMap.get(ath.clubId) : null;
                              const regText = ath?.regNumber || ath?.nik || '-';
                              const nameText = ath?.name || 'Tanpa Nama';
                              const clubText = `${clb?.name || '-'} (${clb?.code || '-'})`;
                              const regSizeClass = regText.length > 13 ? 'text-[8.5px]' : 'text-[9.5px]';
                              const nameSizeClass =
                                nameText.length > 36
                                  ? 'text-[7.5px]'
                                  : nameText.length > 28
                                  ? 'text-[8.5px]'
                                  : nameText.length > 22
                                  ? 'text-[9.5px]'
                                  : 'text-[10.5px]';
                              const clubSizeClass =
                                clubText.length > 36
                                  ? 'text-[7.5px]'
                                  : clubText.length > 28
                                  ? 'text-[8.5px]'
                                  : clubText.length > 22
                                  ? 'text-[9.5px]'
                                  : 'text-[10.5px]';
                              return (
                                <tr key={`startlist-heat-${heat.heatNumber}-lane-${lane.laneNumber}`} className="hover:bg-slate-50">
                                  <td className="border border-black px-1 py-1 text-center font-mono font-bold text-black whitespace-nowrap print-nowrap-cell">{lane.laneNumber}</td>
                                  <td className={`border border-black px-1 py-1 text-center font-mono font-bold text-black whitespace-nowrap print-nowrap-cell ${regSizeClass}`}>{regText}</td>
                                  <td className={`border border-black px-1.5 py-1 text-left font-bold uppercase text-black whitespace-nowrap print-nowrap-cell ${nameSizeClass}`}>{nameText}</td>
                                  <td className="border border-black px-1 py-1 text-center font-semibold text-black whitespace-nowrap print-nowrap-cell">{ath?.gender === 'MALE' ? 'L' : 'P'}</td>
                                  <td className="border border-black px-1 py-1 text-center font-medium text-black whitespace-nowrap print-nowrap-cell">{getKU(ath?.ageGroup || '', ath?.age || 0)}</td>
                                  <td className={`border border-black px-1.5 py-1 text-left uppercase font-medium text-black whitespace-nowrap print-nowrap-cell ${clubSizeClass}`}>{clubText}</td>
                                  <td className="border border-black px-1 py-1 text-center font-mono font-bold text-black whitespace-nowrap print-nowrap-cell">{lane.seedTime || 'NT'}</td>
                                </tr>
                              );
                            })}
                        </tbody>
                      </table>
                    </div>
                  ))
                )}
              </div>

              {/* Event Sub-summary */}
              <div className="border-t-2 border-black pt-2 flex flex-wrap items-center justify-between font-bold text-xs text-black">
                <div>
                  TOTAL SERI:{' '}
                  <span className="font-extrabold text-red-600">
                    {targetEvent.heats?.length || 0} SERI PERLOMBAAN
                  </span>
                </div>
                <div className="text-[11px] text-slate-600">
                  Dicetak pada {formatDateToDDMMMMYYYY(new Date().toISOString().slice(0, 10))}
                </div>
              </div>
            </div>
          )}

          {/* DOCUMENT 2: RESULT SHEET (HASIL PER NOMOR) */}
          {activePrintDoc === 'result_sheet' && targetEvent && (
            <div className="space-y-6">
              <div className="flex items-center justify-between border-b border-slate-300 pb-2">
                <div>
                  <div className="text-xs font-bold uppercase text-slate-500">HASIL PERLOMBAAN RESMI (OFFICIAL RESULT SHEET)</div>
                  <h2 className="text-base font-extrabold text-slate-900">
                    Nomor #{targetEvent.eventNumber}: {targetEvent.title}
                  </h2>
                </div>
                <div className="text-right text-xs text-slate-600 font-mono">
                  <div>{targetEvent.round.replace('_', ' ')} · Sesi {targetEvent.session}</div>
                  {targetEvent.meetRecord && (
                    <div className="text-[11px] text-slate-500">
                      Rekor Lama: {targetEvent.meetRecord.time} ({targetEvent.meetRecord.holder})
                    </div>
                  )}
                </div>
              </div>

              <table className="w-full text-left text-xs border border-slate-300 table-fixed">
                <colgroup>
                  <col style={{ width: '7%' }} />
                  <col style={{ width: '33%' }} />
                  <col style={{ width: '14%' }} />
                  <col style={{ width: '9%' }} />
                  <col style={{ width: '7%' }} />
                  <col style={{ width: '12%' }} />
                  <col style={{ width: '8%' }} />
                  <col style={{ width: '10%' }} />
                </colgroup>
                <thead className="bg-slate-100 border-b border-slate-300 font-bold text-slate-700 text-[11px]">
                  <tr>
                    <th className="py-2 px-1 text-center border-r">Rank</th>
                    <th className="py-2 px-2 text-center border-r">Nama Perenang</th>
                    <th className="py-2 px-2 text-center border-r font-mono">No. Register</th>
                    <th className="py-2 px-1.5 text-center border-r">Klub</th>
                    <th className="py-2 px-1 text-center border-r font-mono">S/L</th>
                    <th className="py-2 px-2 text-center font-mono border-r">Waktu Finis</th>
                    <th className="py-2 px-1 text-center font-mono border-r">Selisih</th>
                    <th className="py-2 px-1.5 text-center">Keterangan</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {sortedEventResults.map((lane, idx) => {
                    const ath = athleteMap.get(lane.athleteId);
                    const clb = ath ? clubMap.get(ath.clubId) : null;
                    return (
                      <tr key={`res-${lane.heatNumber}-${lane.laneNumber}-${lane.athleteId || idx}`} className={lane.rankInEvent === 1 ? 'bg-amber-50/70 font-semibold' : ''}>
                        <td className="py-2 px-1 text-center font-mono font-bold border-r">
                          {lane.rankInEvent ? `#${lane.rankInEvent}` : '-'}
                        </td>
                        <td className="py-2 px-2 text-slate-900 border-r">{ath?.name}</td>
                        <td className="py-2 px-2 text-center font-mono text-slate-600 border-r">{ath?.regNumber || ath?.nik || '-'}</td>
                        <td className="py-2 px-1.5 text-center text-slate-700 border-r">{clb?.code}</td>
                        <td className="py-2 px-1 text-center font-mono text-slate-500 border-r">
                          S{lane.heatNumber}/L{lane.laneNumber}
                        </td>
                        <td className="py-2 px-2 text-right font-mono font-bold text-slate-900 border-r tabular-nums">
                          {lane.finalTime || 'DNS'}
                        </td>
                        <td className="py-2 px-1 text-right font-mono text-slate-500 border-r tabular-nums">
                          {formatTimeDifference(lane.finalTimeMs || 0, winnerMs)}
                        </td>
                        <td className="py-2 px-1.5 text-center text-xs text-slate-500">
                          {lane.status === 'DQ' && <span className="text-rose-600 font-bold">DQ ({lane.dqReason || 'Disqualified'})</span>}
                          {lane.status === 'DNS' && <span className="text-amber-600">DNS</span>}
                          {lane.status === 'DNF' && <span className="text-amber-600">DNF</span>}
                          {lane.isNewRecord && <span className="text-amber-600 font-bold">REKOR BARU</span>}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {/* DOCUMENT 2B: CERTIFICATE HANDOVER SHEET (DAFTAR SERAH TERIMA PIAGAM JUARA 1, 2 & 3 - A5) */}
          {activePrintDoc === 'certificate_handover' && (() => {
            const handoverEvents = [...events]
              .filter(ev => handoverEventFilter === 'ALL' || ev.id === handoverEventFilter)
              .sort((a, b) => a.eventNumber - b.eventNumber);

            const rankMedalLabel = (rank: number) => {
              if (rank === 1) return 'Juara 1 (Emas)';
              if (rank === 2) return 'Juara 2 (Perak)';
              if (rank === 3) return 'Juara 3 (Perunggu)';
              return `Juara ${rank}`;
            };

            return (
              <div className="space-y-8 print:space-y-0 text-black">
                {handoverEvents.map((ev, evIdx) => {
                  const lanes = ev.heats.flatMap(h => h.lanes);
                  const podiumLanes = lanes
                    .filter(l => l.rankInEvent && l.rankInEvent >= 1 && l.rankInEvent <= 3)
                    .sort((a, b) => (a.rankInEvent || 99) - (b.rankInEvent || 99));

                  const handoverRows: { no: number; athleteName: string; rankLabel: string }[] = [];
                  [1, 2, 3].forEach(rankNo => {
                    const matched = podiumLanes.filter(l => l.rankInEvent === rankNo);
                    if (matched.length > 0) {
                      matched.forEach(m => {
                        const ath = athleteMap.get(m.athleteId);
                        handoverRows.push({
                          no: handoverRows.length + 1,
                          athleteName: ath?.name ? ath.name.toUpperCase() : '-',
                          rankLabel: rankMedalLabel(rankNo),
                        });
                      });
                    } else {
                      handoverRows.push({
                        no: handoverRows.length + 1,
                        athleteName: '-',
                        rankLabel: rankMedalLabel(rankNo),
                      });
                    }
                  });

                  return (
                    <div
                      key={ev.id}
                      className={`print-handover-page bg-white ${
                        handoverOrientation === 'landscape'
                          ? 'max-w-[794px] mx-auto'
                          : 'max-w-[560px] mx-auto'
                      } border border-slate-300 rounded-xl p-5 shadow-xs print:max-w-none print:border-0 print:rounded-none print:shadow-none print:p-0 ${
                        evIdx > 0 ? 'mt-6 print:mt-0' : ''
                      }`}
                    >
                      {/* Kop Surat Resmi */}
                      <LetterheadBanner
                        logoLeft={championship.letterheadLogoLeft}
                        logoRight={championship.letterheadLogoRight}
                        logoLeftSize={championship.letterheadLogoLeftSize}
                        logoRightSize={championship.letterheadLogoRightSize}
                        className="pb-2 border-b-2 border-black"
                      >
                        <h1 className="text-sm sm:text-base font-black uppercase text-black tracking-tight leading-tight">
                          {championship.name}
                        </h1>
                        <div className="text-[10px] text-slate-700 mt-0.5 leading-snug">
                          {championship.venue} · {formatChampionshipPoolSummary(championship)} · {formatChampionshipDateRange(championship.startDate, championship.endDate)}
                        </div>
                      </LetterheadBanner>

                      {/* Title & Event Info */}
                      <div className="text-center mt-3 mb-2.5">
                        <div className="text-xs sm:text-sm font-black uppercase tracking-wide text-black">
                          DAFTAR SERAH TERIMA PENGAMBILAN PIAGAM
                        </div>
                        <div className="text-[11px] font-bold text-slate-800 mt-0.5">
                          Nomor #{ev.eventNumber}: {ev.title}
                        </div>
                      </div>

                      {/* Handover Table — Fit All Columns on One Page */}
                      <table className="print-handover-table w-full border-collapse border border-black text-black text-[10px] table-fixed">
                        <colgroup>
                          <col style={{ width: '6%' }} />
                          <col style={{ width: '25%' }} />
                          <col style={{ width: '15%' }} />
                          <col style={{ width: '20%' }} />
                          <col style={{ width: '19%' }} />
                          <col style={{ width: '15%' }} />
                        </colgroup>
                        <thead>
                          <tr className="bg-slate-100 border-b border-black">
                            <th className="border border-black px-1 py-1.5 text-center font-bold text-black">
                              No.
                            </th>
                            <th className="border border-black px-1.5 py-1.5 text-center font-bold text-black">
                              Nama Atlet
                            </th>
                            <th className="border border-black px-1 py-1.5 text-center font-bold text-black">
                              Peringkat
                            </th>
                            <th className="border border-black px-1.5 py-1.5 text-center font-bold text-black">
                              Nama Pengambil
                            </th>
                            <th className="border border-black px-1.5 py-1.5 text-center font-bold text-black">
                              Tanda Tangan Pengambil
                            </th>
                            <th className="border border-black px-1.5 py-1.5 text-center font-bold text-black">
                              Keterangan
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {handoverRows.map((row) => (
                            <tr key={`${ev.id}-rank-${row.no}`} className="h-12 print:h-11">
                              <td className="border border-black px-1 py-1 text-center font-bold align-middle">
                                {row.no}
                              </td>
                              <td className="border border-black px-1.5 py-1 text-left font-semibold align-middle">
                                {row.athleteName}
                              </td>
                              <td className="border border-black px-1 py-1 text-center font-semibold align-middle">
                                {row.rankLabel}
                              </td>
                              <td className="border border-black px-1.5 py-1 align-middle">&nbsp;</td>
                              <td className="border border-black px-1.5 py-1 align-middle">&nbsp;</td>
                              <td className="border border-black px-1.5 py-1 align-middle">&nbsp;</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>

                      {/* Ketua Pelaksana Signature Block */}
                      <div className="mt-4 flex justify-end text-[10.5px] text-black">
                        <div className="w-52 text-center">
                          <div className="text-[10px] text-slate-700 mb-0.5">
                            {championship.city}, {formatDateToDDMMMMYYYY(new Date().toISOString().slice(0, 10))}
                          </div>
                          <div className="font-bold uppercase text-[10px]">
                            Ketua Pelaksana
                          </div>
                          <div className="h-12" />
                          <div className="font-bold underline">
                            {championship.eventChairman ? championship.eventChairman : '........................................'}
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            );
          })()}

          {/* DOCUMENT 3: MEDAL TALLY (KLASEMEN MEDALI) */}
          {activePrintDoc === 'medal_tally' && (
            <div className="space-y-6">
              <div className="border-b border-slate-300 pb-2 text-center">
                <div className="text-xs font-bold uppercase text-slate-500">KLASEMEN PEROLEHAN MEDALI & POIN KLUB</div>
                <h2 className="text-base font-extrabold text-slate-900">
                  DAFTAR JUARA UMUM KEJUARAAN RENANG RESMI
                </h2>
                <div className="text-xs text-slate-600 mt-0.5">
                  Standar Penghitungan Skor World Aquatics (Emas 9, Perak 7, Perunggu 6, dst.)
                </div>
              </div>

              <table className="w-full text-left text-xs border border-slate-300">
                <thead className="bg-slate-100 border-b border-slate-300 font-bold text-slate-700 text-[11px]">
                  <tr>
                    <th className="py-2 px-2 text-center border-r w-12">Peringkat</th>
                    <th className="py-2 px-3 text-center border-r">Klub / Kontingen Club</th>
                    <th className="py-2 px-2 text-center border-r">Daerah</th>
                    <th className="py-2 px-2 text-center border-r bg-amber-100/50">Emas</th>
                    <th className="py-2 px-2 text-center border-r bg-slate-200/50">Perak</th>
                    <th className="py-2 px-2 text-center border-r bg-amber-200/30">Perunggu</th>
                    <th className="py-2 px-2 text-center border-r font-bold">Total Medali</th>
                    <th className="py-2 px-3 text-center font-bold text-sky-800">Total Skor Poin</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {clubMedalTally.map((tally) => (
                    <tr key={tally.clubId} className={tally.rank === 1 ? 'bg-amber-50/50 font-bold' : ''}>
                      <td className="py-2 px-2 text-center font-mono font-bold border-r">#{tally.rank}</td>
                      <td className="py-2 px-3 text-slate-900 border-r">{tally.clubName} ({tally.clubCode})</td>
                      <td className="py-2 px-2 text-center text-slate-500 border-r">{tally.city}</td>
                      <td className="py-2 px-2 text-center font-mono font-bold text-amber-600 border-r">{tally.gold}</td>
                      <td className="py-2 px-2 text-center font-mono font-bold text-slate-600 border-r">{tally.silver}</td>
                      <td className="py-2 px-2 text-center font-mono font-bold text-amber-700 border-r">{tally.bronze}</td>
                      <td className="py-2 px-2 text-center font-mono font-extrabold text-slate-900 border-r">{tally.totalMedals}</td>
                      <td className="py-2 px-3 text-right font-mono font-extrabold text-sky-700">{tally.points}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* DOCUMENT 4: BEST SWIMMERS (PERENANG TERBAIK) */}
          {activePrintDoc === 'best_swimmer' && (
            <div className="space-y-6">
              <div className="border-b-2 border-slate-900 pb-2.5 text-center">
                <div className="text-xs font-bold uppercase text-slate-500">DAFTAR ATLET TERBAIK (BEST SWIMMERS)</div>
                <h2 className="text-base font-extrabold text-slate-900 uppercase">
                  REKAPITULASI PERENANG TERBAIK BERDASARKAN KELOMPOK UMUR
                </h2>
                <div className="text-xs font-semibold text-slate-700 mt-1">
                  {bestSwimmerKUFilter === 'ALL'
                    ? 'Semua Kelompok Umur'
                    : `Kelompok Umur: ${bestSwimmerKUOptions.find(o => o.code === bestSwimmerKUFilter)?.label || getAgeGroupLabel(bestSwimmerKUFilter)}`}
                  {bestSwimmerGenderFilter !== 'ALL' && (
                    <span> &bull; Kategori {bestSwimmerGenderFilter === 'MALE' ? 'Putra' : 'Putri'}</span>
                  )}
                  {bestSwimmerTopLimit === 'TOP3' && (
                    <span> &bull; 3 Terbaik</span>
                  )}
                </div>
              </div>

              {groupedBestSwimmersForPrint.length === 0 ? (
                <div className="py-10 text-center border border-dashed border-slate-300 rounded-lg text-xs text-slate-500">
                  Belum ada data perenang terbaik yang memenuhi filter kelompok umur/gender ini.
                </div>
              ) : (
                <div className="space-y-6 print:space-y-2.5">
                  {groupedBestSwimmersForPrint.map((group) => {
                    const topMale = group.swimmers.find(s => s.gender === 'MALE');
                    const topFemale = group.swimmers.find(s => s.gender === 'FEMALE');
                    return (
                      <div key={group.code} className="border border-slate-300 rounded-md overflow-hidden print:overflow-visible print:rounded-none">
                        <div className="print-break-after-avoid bg-slate-100 px-3 py-2 print:py-1 border-b border-slate-300 flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <div className="text-xs font-extrabold text-slate-900 uppercase">
                              {group.label}
                            </div>
                            <div className="text-[11px] text-slate-600">
                              {group.swimmers.length} Perenang Peraih Poin / Medali
                            </div>
                          </div>
                          <div className="flex flex-wrap items-center gap-2 text-[11px]">
                            {topMale && (
                              <span className="px-2 py-0.5 rounded bg-sky-100 text-sky-900 border border-sky-200 font-semibold">
                                Terbaik Putra: <span className="font-bold">{topMale.athleteName}</span> ({topMale.gold}E {topMale.silver}P {topMale.bronze}Pr • {topMale.totalPoints} Poin)
                              </span>
                            )}
                            {topFemale && (
                              <span className="px-2 py-0.5 rounded bg-rose-100 text-rose-900 border border-rose-200 font-semibold">
                                Terbaik Putri: <span className="font-bold">{topFemale.athleteName}</span> ({topFemale.gold}E {topFemale.silver}P {topFemale.bronze}Pr • {topFemale.totalPoints} Poin)
                              </span>
                            )}
                          </div>
                        </div>

                        <table className="print-best-swimmers-table w-full text-left text-xs table-fixed border-collapse">
                          <colgroup>
                            <col style={{ width: '5%' }} />
                            <col style={{ width: '29%' }} />
                            <col style={{ width: '5%' }} />
                            <col style={{ width: '4%' }} />
                            <col style={{ width: '26%' }} />
                            <col style={{ width: '5%' }} />
                            <col style={{ width: '5%' }} />
                            <col style={{ width: '8%' }} />
                            <col style={{ width: '5%' }} />
                            <col style={{ width: '8%' }} />
                          </colgroup>
                          <thead className="bg-slate-50 border-b border-slate-300 font-bold text-slate-700 text-[10.5px]">
                            <tr>
                              <th className="py-1.5 px-1.5 text-center border-r whitespace-nowrap">Rank</th>
                              <th className="py-1.5 px-2.5 text-center border-r print-nowrap-cell whitespace-nowrap">Nama Perenang</th>
                              <th className="py-1.5 px-1 text-center border-r whitespace-nowrap">PA/PI</th>
                              <th className="py-1.5 px-1 text-center border-r whitespace-nowrap">KU</th>
                              <th className="py-1.5 px-2.5 text-center border-r print-nowrap-cell whitespace-nowrap">Klub</th>
                              <th className="py-1.5 px-1 text-center border-r whitespace-nowrap">Emas</th>
                              <th className="py-1.5 px-1 text-center border-r whitespace-nowrap">Perak</th>
                              <th className="py-1.5 px-1 text-center border-r whitespace-nowrap">Perunggu</th>
                              <th className="py-1.5 px-1 text-center border-r whitespace-nowrap">Rekor</th>
                              <th className="py-1.5 px-2 text-center font-bold text-sky-800 whitespace-nowrap">Total Skor</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-200">
                            {group.swimmers.map((swimmer, idx) => {
                              const nameLen = (swimmer.athleteName || '').length;
                              const clubLen = (swimmer.clubName || '').length;
                              const nameSizeClass =
                                nameLen > 34 ? 'text-[8.5px]' : nameLen > 24 ? 'text-[9.5px]' : 'text-[11px]';
                              const clubSizeClass =
                                clubLen > 32 ? 'text-[8.5px]' : clubLen > 22 ? 'text-[9.5px]' : 'text-[11px]';
                              return (
                                <tr key={swimmer.athleteId || idx} className={idx === 0 ? 'bg-amber-50/40' : ''}>
                                  <td className="py-1.5 px-1.5 text-center font-mono font-bold text-slate-800 border-r whitespace-nowrap">
                                    #{idx + 1}
                                  </td>
                                  <td className={`py-1.5 px-2.5 font-bold text-slate-900 border-r whitespace-nowrap print-nowrap-cell ${nameSizeClass}`}>
                                    {swimmer.athleteName}
                                  </td>
                                  <td className="py-1.5 px-1 text-center font-semibold text-slate-700 border-r whitespace-nowrap">
                                    {swimmer.gender === 'MALE' ? 'PA' : 'PI'}
                                  </td>
                                  <td className="py-1.5 px-1 text-center font-bold text-slate-800 border-r whitespace-nowrap">
                                    {getAgeGroupLabel(swimmer.ageGroup, swimmer.age)}
                                  </td>
                                  <td className={`py-1.5 px-2.5 text-slate-700 border-r whitespace-nowrap print-nowrap-cell ${clubSizeClass}`}>
                                    {swimmer.clubName}
                                  </td>
                                  <td className="py-1.5 px-1 text-center font-mono font-bold text-amber-600 border-r whitespace-nowrap">{swimmer.gold}</td>
                                  <td className="py-1.5 px-1 text-center font-mono font-bold text-slate-500 border-r whitespace-nowrap">{swimmer.silver}</td>
                                  <td className="py-1.5 px-1 text-center font-mono font-bold text-amber-700 border-r whitespace-nowrap">{swimmer.bronze}</td>
                                  <td className="py-1.5 px-1 text-center font-mono font-bold text-indigo-600 border-r whitespace-nowrap">
                                    {swimmer.recordsBroken > 0 ? `${swimmer.recordsBroken}` : '-'}
                                  </td>
                                  <td className="py-1.5 px-2 text-right font-mono font-extrabold text-sky-700 whitespace-nowrap">{swimmer.totalPoints}</td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* 7. Official Incidents and Disqualifications Report */}
          {activePrintDoc === 'incident_report' && (
            <div className="space-y-6">
              <div className="text-center border-b-2 border-slate-900 pb-3">
                <h2 className="text-base font-black tracking-tight text-slate-900 uppercase">
                  LAPORAN KASUS, PELANGGARAN & DISKUALIFIKASI (DQ)
                </h2>
                <div className="text-xs font-semibold text-slate-700 uppercase mt-0.5">
                  STANDAR WORLD AQUATICS & PB AKUATIK INDONESIA
                </div>
                <div className="text-xs text-slate-500 mt-1">
                  Total {incidents.length} Kasus / Diskualifikasi Tercatat
                </div>
              </div>

              {incidents.length === 0 ? (
                <div className="text-center py-12 text-slate-500 text-xs border border-dashed border-slate-300 rounded-lg">
                  Tidak ada catatan pelanggaran atau diskualifikasi yang terjadi selama perlombaan.
                </div>
              ) : (
                <div className="overflow-x-auto print:overflow-visible">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b-2 border-slate-900 text-slate-800 font-bold uppercase text-[10px]">
                        <th className="py-2 px-2 text-center w-8">No</th>
                        <th className="py-2 px-2 text-center w-16">Waktu</th>
                        <th className="py-2 px-2 text-center">Acara / Nomor</th>
                        <th className="py-2 px-2 text-center w-24">Seri/Lintasan</th>
                        <th className="py-2 px-2 text-center">Nama Perenang</th>
                        <th className="py-2 px-2 text-center">Klub / Kontingen</th>
                        <th className="py-2 px-2 font-mono text-center w-20">Aturan</th>
                        <th className="py-2 px-2 text-center">Alasan & Keputusan Wasit</th>
                        <th className="py-2 px-2 text-center w-24">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {incidents.map((inc, i) => (
                        <tr key={inc.id} className="text-[11px]">
                          <td className="py-2 px-2 text-center font-mono">{i + 1}</td>
                          <td className="py-2 px-2 font-mono text-slate-600">{inc.timestamp}</td>
                          <td className="py-2 px-2 font-semibold">
                            #{inc.eventNumber} {inc.eventTitle}
                          </td>
                          <td className="py-2 px-2 text-center font-mono">
                            Seri {inc.heatNumber} · L-{inc.laneNumber}
                          </td>
                          <td className="py-2 px-2 font-bold text-slate-900">{inc.athleteName}</td>
                          <td className="py-2 px-2 text-slate-700">{inc.clubName}</td>
                          <td className="py-2 px-2 font-mono font-bold text-rose-700 text-center">{inc.ruleCode}</td>
                          <td className="py-2 px-2">
                            <div className="font-medium">{inc.reason}</div>
                            <div className="text-[10px] text-slate-500 italic mt-0.5">Keputusan: {inc.refereeDecision}</div>
                          </td>
                          <td className="py-2 px-2 text-center font-bold">
                            {inc.status === 'WARNING' ? (
                              <span className="text-amber-700">Peringatan</span>
                            ) : inc.status === 'OVERTURNED' ? (
                              <span className="text-emerald-700">Banding Diterima</span>
                            ) : (
                              <span className="text-rose-700">Diskualifikasi (DQ)</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}



          {/* Standard Official Signature Blocks (always present at bottom of printed reports except entry_list, result_sheet, and certificate_handover) */}
          {activePrintDoc !== 'entry_list' && activePrintDoc !== 'result_sheet' && activePrintDoc !== 'certificate_handover' && (
            <div className="pt-8 border-t border-slate-400 mt-8 text-xs text-center">
              <div className="text-right text-[11px] text-slate-500 mb-4 font-medium">
                {championship.city}, {formatDateToDDMMMMYYYY(new Date().toISOString().slice(0, 10))}
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-6">
                <div>
                  <span className="text-[10px] uppercase font-bold text-slate-500 block">Technical Delegate</span>
                  <div className="h-16 flex items-center justify-center italic text-slate-800 text-sm">
                    {officialMinutes.signedTD ? getSignerName(championship.technicalDelegate) : '(tanda tangan)'}
                  </div>
                  <div className="font-bold text-slate-900 underline">{championship.technicalDelegate.split('(')[0]}</div>
                  <div className="text-[10px] text-slate-500">World Aquatics Ref</div>
                </div>

                <div>
                  <span className="text-[10px] uppercase font-bold text-slate-500 block">Wasit Utama (Referee)</span>
                  <div className="h-16 flex items-center justify-center italic text-slate-800 text-sm">
                    {officialMinutes.signedReferee ? getSignerName(championship.referee) : '(tanda tangan)'}
                  </div>
                  <div className="font-bold text-slate-900 underline">{championship.referee.split('(')[0]}</div>
                  <div className="text-[10px] text-slate-500">Wasit Nasional</div>
                </div>

                <div>
                  <span className="text-[10px] uppercase font-bold text-slate-500 block">Ketua Juri Kedatangan</span>
                  <div className="h-16 flex items-center justify-center italic text-slate-800 text-sm">
                    {officialMinutes.signedChiefJudge ? getSignerName(championship.chiefJudge) : '(tanda tangan)'}
                  </div>
                  <div className="font-bold text-slate-900 underline">{championship.chiefJudge}</div>
                  <div className="text-[10px] text-slate-500">Chief Judge</div>
                </div>

                <div>
                  <span className="text-[10px] uppercase font-bold text-slate-500 block">Ketua Pencatat Waktu</span>
                  <div className="h-16 flex items-center justify-center italic text-slate-800 text-sm">
                    {officialMinutes.signedRecorder ? getSignerName(championship.chiefRecorder) : '(tanda tangan)'}
                  </div>
                  <div className="font-bold text-slate-900 underline">{championship.chiefRecorder}</div>
                  <div className="text-[10px] text-slate-500">Chief Recorder</div>
                </div>
              </div>
            </div>
          )}

        </div>

      </div>
    </div>
  );
};
