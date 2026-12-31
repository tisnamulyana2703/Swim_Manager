/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import * as XLSX from 'xlsx';
import { 
  Athlete, 
  ChampionshipInfo, 
  Club, 
  ClubMedalTally, 
  CustomAgeGroupConfig,
  EventRound,
  EventStatus,
  Heat,
  IncidentReport, 
  LaneAllocation,
  OfficialMinutes,
  StrokeConfig,
  SwimEvent,
  SwimmerStatus
} from '../types/swim';
import { 
  calculateAge, 
  determineAgeGroup, 
  formatDateToDDMMYYYY, 
  formatTimeDifference, 
  generateRegisterNumber, 
  getCategoryLetter, 
  parseTimeToMs 
} from './timeUtils';

export interface ChampionshipRawDatabase {
  version: string;
  exportedAt: string;
  championship: ChampionshipInfo;
  clubs: Club[];
  athletes: Athlete[];
  events: SwimEvent[];
  incidents: IncidentReport[];
  officialMinutes: OfficialMinutes;
  customStrokes?: StrokeConfig[];
  customAgeGroups?: CustomAgeGroupConfig[];
}

export interface ChampionshipSpreadsheetSheets {
  infoKejuaraan: (string | number)[][];
  dataKlub: (string | number)[][];
  dataAtlet: (string | number)[][];
  nomorLomba: (string | number)[][];
  startingListSeri: (string | number)[][];
  hasilLomba: (string | number)[][];
  klasemenMedali: (string | number)[][];
  catatanKasusDQ: (string | number)[][];
}

export interface ChampionshipSpreadsheetData {
  summaryInfo: {
    name: string;
    organizer: string;
    venue: string;
    poolLength: string;
    poolLanes: number;
    startDate: string;
    endDate: string;
    city: string;
    totalClubs: number;
    totalAthletes: number;
    totalEvents: number;
    totalIncidents: number;
    exportedAt: string;
  };
  sheets: ChampionshipSpreadsheetSheets;
  rawDatabase?: ChampionshipRawDatabase;
}

export interface SpreadsheetPullResponse {
  success: boolean;
  spreadsheetName?: string;
  spreadsheetUrl?: string;
  pulledAt?: string;
  hasRawBackup?: boolean;
  rawDatabase?: ChampionshipRawDatabase | null;
  sheets?: Partial<ChampionshipSpreadsheetSheets>;
  message?: string;
  error?: string;
}

/**
 * Builds the comprehensive structured dataset of the championship
 */
export function buildChampionshipSpreadsheetData(
  championship: ChampionshipInfo,
  clubs: Club[],
  athletes: Athlete[],
  events: SwimEvent[],
  incidents: IncidentReport[],
  medalTally: ClubMedalTally[],
  getStrokeLabel: (code: string) => string,
  getEventAgeGroupsLabel: (ev: SwimEvent) => string,
  officialMinutes?: OfficialMinutes,
  customStrokes?: StrokeConfig[],
  customAgeGroups?: CustomAgeGroupConfig[]
): ChampionshipSpreadsheetData {
  const clubMap = new Map(clubs.map(c => [c.id, c]));
  const athleteMap = new Map(athletes.map(a => [a.id, a]));

  const exportedAt = new Date().toLocaleString('id-ID', {
    dateStyle: 'full',
    timeStyle: 'medium',
  });

  // 1. INFO KEJUARAAN
  const infoKejuaraan: (string | number)[][] = [
    ['INFORMASI RESMI KEJUARAAN RENANG'],
    ['Waktu Ekspor', exportedAt],
    [''],
    ['Parameter', 'Keterangan'],
    ['Nama Kejuaraan', championship.name],
    ['Penyelenggara', championship.organizer],
    ['Lokasi / Venue', championship.venue],
    ['Kota Penyelenggaraan', championship.city],
    ['Spesifikasi Kolam', championship.useDualPoolLanes ? `25m Fun Swimming (${championship.poolLanes25m ?? 9} Lintasan) | 50m Prestasi (${championship.poolLanes50m ?? 6} Lintasan)` : `${championship.poolLength} (${championship.poolLanes} Lintasan)`],
    ['Tanggal Mulai', championship.startDate],
    ['Tanggal Selesai', championship.endDate],
    ['Sistem Timing', championship.timingDeviceType === 'AUTOMATIC_TOUCHPAD' ? 'Automatic Timing System (Touchpad)' : championship.timingDeviceType === 'SEMI_AUTOMATIC' ? 'Semi-Automatic' : 'Manual Stopwatch'],
    ['Kunci Data / Status', championship.isLocked ? 'Terkunci (Final)' : 'Aktif (Berjalan)'],
    [''],
    ['RINGKASAN REKAPITULASI DATA', ''],
    ['Total Klub Terdaftar', clubs.length],
    ['Total Atlet Terdaftar', athletes.length],
    ['Total Atlet Putra (PA)', athletes.filter(a => a.gender === 'MALE').length],
    ['Total Atlet Putri (PI)', athletes.filter(a => a.gender === 'FEMALE').length],
    ['Total Nomor Perlombaan', events.length],
    ['Total Catatan Kasus & DQ', incidents.length],
  ];

  // 2. DATA KLUB
  const dataKlub: (string | number)[][] = [
    ['NO', 'KODE KLUB', 'NAMA LENGKAP KLUB', 'NAMA PELATIH', 'NO. TELEPON', 'KOTA', 'PROVINSI', 'JML ATLET', 'JML NOMOR DIIKUTI']
  ];
  clubs.forEach((c, idx) => {
    const clubAthletes = athletes.filter(a => a.clubId === c.id);
    const totalEntries = clubAthletes.reduce((sum, a) => sum + (a.registeredEvents?.length || 0), 0);
    dataKlub.push([
      idx + 1,
      c.code,
      c.name,
      c.coach || '-',
      c.contactNumber || '-',
      c.city,
      c.province,
      clubAthletes.length,
      totalEntries
    ]);
  });

  // 3. DATA ATLET
  const dataAtlet: (string | number)[][] = [
    ['NO', 'NO. REGISTRASI', 'NIK / ID', 'NAMA LENGKAP ATLET', 'GENDER', 'KU', 'TGL LAHIR', 'USIA', 'KODE KLUB', 'NAMA KLUB', 'JML NOMOR DIIKUTI']
  ];
  athletes.forEach((a, idx) => {
    const club = clubMap.get(a.clubId);
    dataAtlet.push([
      idx + 1,
      a.regNumber || '-',
      a.nik || '-',
      a.name,
      a.gender === 'MALE' ? 'Putra' : 'Putri',
      getCategoryLetter(a.ageGroup, a.age),
      formatDateToDDMMYYYY(a.birthDate),
      a.age,
      club?.code || 'IND',
      club?.name || 'Independen',
      a.registeredEvents?.length || 0
    ]);
  });

  // 4. NOMOR LOMBA
  const nomorLomba: (string | number)[][] = [
    ['NO. LOMBA', 'JUDUL NOMOR LOMBA', 'SESI', 'JARAK (M)', 'GAYA', 'GENDER', 'KELOMPOK USIA (KU)', 'BABAK', 'JML PESERTA', 'JML SERI', 'STATUS']
  ];
  const sortedEvents = [...events].sort((a, b) => a.eventNumber - b.eventNumber);
  sortedEvents.forEach(ev => {
    const participantsCount = athletes.filter(a => a.registeredEvents?.some(r => r.eventId === ev.id)).length;
    nomorLomba.push([
      ev.eventNumber,
      ev.title,
      ev.session,
      ev.distance,
      getStrokeLabel(ev.stroke),
      ev.gender === 'MALE' ? 'Putra' : ev.gender === 'FEMALE' ? 'Putri' : 'Campuran',
      getEventAgeGroupsLabel(ev),
      ev.round === 'TIMED_FINAL' ? 'Timed Final' : ev.round === 'PRELIM' ? 'Penyisihan' : 'Final',
      participantsCount,
      ev.heats?.length || 0,
      ev.status
    ]);
  });

  // 5. STARTING LIST (SUSUNAN SERI & LINTASAN)
  const startingListSeri: (string | number)[][] = [
    ['NO. LOMBA', 'NAMA NOMOR LOMBA', 'SESI', 'SERI KE', 'DARI TOTAL SERI', 'LINTASAN', 'NO. REGISTRASI', 'NAMA ATLET', 'GENDER', 'KU', 'KLUB', 'SEED TIME', 'STATUS']
  ];
  sortedEvents.forEach(ev => {
    if (ev.heats && ev.heats.length > 0) {
      ev.heats.forEach(heat => {
        const sortedLanes = [...heat.lanes].sort((a, b) => a.laneNumber - b.laneNumber);
        sortedLanes.forEach(lane => {
          const ath = athleteMap.get(lane.athleteId);
          const club = ath ? clubMap.get(ath.clubId) : null;
          startingListSeri.push([
            ev.eventNumber,
            ev.title,
            ev.session,
            heat.heatNumber,
            ev.heats.length,
            lane.laneNumber,
            ath?.regNumber || '-',
            ath?.name || 'Tanpa Nama',
            ath?.gender === 'MALE' ? 'L' : 'P',
            getCategoryLetter(ath?.ageGroup, ath?.age),
            club ? `${club.name} (${club.code})` : '-',
            lane.seedTime || 'NT',
            lane.status
          ]);
        });
      });
    }
  });

  // 6. HASIL PERLOMBAAN
  const hasilLomba: (string | number)[][] = [
    ['NO. LOMBA', 'NAMA NOMOR LOMBA', 'SESI', 'PERINGKAT', 'SERI', 'LINTASAN', 'NO. REGISTRASI', 'NAMA ATLET', 'GENDER', 'KU', 'KLUB', 'WAKTU AKHIR', 'SELISIH', 'POIN', 'STATUS', 'REKOR']
  ];
  sortedEvents.forEach(ev => {
    if (ev.heats && ev.heats.length > 0) {
      const allLanes = ev.heats.flatMap(h => h.lanes.map(l => ({ ...l, heatNumber: h.heatNumber })));
      const sortedResults = [...allLanes].sort((a, b) => {
        if (a.rankInEvent && b.rankInEvent) return a.rankInEvent - b.rankInEvent;
        if (a.rankInEvent) return -1;
        if (b.rankInEvent) return 1;
        return (a.finalTimeMs || 9999999) - (b.finalTimeMs || 9999999);
      });
      const winnerMs = sortedResults.find(r => r.rankInEvent === 1)?.finalTimeMs || 0;

      sortedResults.forEach(l => {
        const ath = athleteMap.get(l.athleteId);
        const club = ath ? clubMap.get(ath.clubId) : null;
        hasilLomba.push([
          ev.eventNumber,
          ev.title,
          ev.session,
          l.rankInEvent || '-',
          l.heatNumber,
          l.laneNumber,
          ath?.regNumber || '-',
          ath?.name || 'Tanpa Nama',
          ath?.gender === 'MALE' ? 'L' : 'P',
          getCategoryLetter(ath?.ageGroup, ath?.age),
          club ? `${club.name} (${club.code})` : '-',
          l.finalTime || '-',
          (l.finalTime && winnerMs && l.finalTimeMs && l.rankInEvent !== 1) ? formatTimeDifference(l.finalTimeMs, winnerMs) : '-',
          l.points || 0,
          l.status,
          l.isNewRecord ? 'REKOR BARU' : '-'
        ]);
      });
    }
  });

  // 7. KLASEMEN MEDALI
  const klasemenMedali: (string | number)[][] = [
    ['PERINGKAT', 'KODE KLUB', 'NAMA KLUB RENANG', 'EMAS (GOLD)', 'PERAK (SILVER)', 'PERUNGGU (BRONZE)', 'TOTAL MEDALI', 'TOTAL POIN KEJUARAAN']
  ];
  medalTally.forEach((t, idx) => {
    klasemenMedali.push([
      idx + 1,
      t.clubCode,
      t.clubName,
      t.gold,
      t.silver,
      t.bronze,
      t.totalMedals,
      t.points
    ]);
  });

  // 8. CATATAN KASUS & DQ
  const catatanKasusDQ: (string | number)[][] = [
    ['NO', 'ID KASUS', 'WAKTU PELAPORAN', 'NO. LOMBA', 'NAMA NOMOR LOMBA', 'SERI', 'LINTASAN', 'NAMA ATLET', 'KLUB', 'KODE ATURAN', 'ALASAN PELANGGARAN', 'PUTUSAN WASIT', 'DITANDATANGANI']
  ];
  incidents.forEach((inc, idx) => {
    catatanKasusDQ.push([
      idx + 1,
      inc.id,
      new Date(inc.timestamp).toLocaleString('id-ID'),
      inc.eventNumber,
      inc.eventTitle,
      inc.heatNumber || '-',
      inc.laneNumber || '-',
      inc.athleteName || '-',
      inc.clubName || '-',
      inc.ruleCode || inc.category || 'DQ',
      inc.reason,
      inc.refereeDecision,
      inc.signedByRef ? 'Ya (Disahkan Wasit)' : 'Belum Disahkan'
    ]);
  });

  const rawDatabase: ChampionshipRawDatabase | undefined = officialMinutes
    ? {
        version: '1.0',
        exportedAt: new Date().toISOString(),
        championship,
        clubs,
        athletes,
        events,
        incidents,
        officialMinutes,
        customStrokes,
        customAgeGroups,
      }
    : undefined;

  return {
    summaryInfo: {
      name: championship.name,
      organizer: championship.organizer,
      venue: championship.venue,
      poolLength: championship.poolLength,
      poolLanes: championship.poolLanes,
      startDate: championship.startDate,
      endDate: championship.endDate,
      city: championship.city,
      totalClubs: clubs.length,
      totalAthletes: athletes.length,
      totalEvents: events.length,
      totalIncidents: incidents.length,
      exportedAt,
    },
    sheets: {
      infoKejuaraan,
      dataKlub,
      dataAtlet,
      nomorLomba,
      startingListSeri,
      hasilLomba,
      klasemenMedali,
      catatanKasusDQ,
    },
    rawDatabase,
  };
}

/**
 * Helper to convert chunked backup sheet rows back into ChampionshipRawDatabase
 */
function parseChunkedRawDatabase(rows?: (string | number)[][]): ChampionshipRawDatabase | null {
  if (!rows || rows.length < 2) return null;
  try {
    const chunks: string[] = [];
    for (let i = 1; i < rows.length; i++) {
      const cell = rows[i]?.[0];
      if (cell !== undefined && cell !== null && String(cell).length > 0) {
        chunks.push(String(cell));
      }
    }
    if (chunks.length === 0) return null;
    const parsed = JSON.parse(chunks.join(''));
    if (parsed && parsed.championship && Array.isArray(parsed.athletes) && Array.isArray(parsed.events)) {
      return parsed as ChampionshipRawDatabase;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Normalize various date formats (DD-MM-YYYY, YYYY-MM-DD, DD/MM/YYYY) into YYYY-MM-DD
 */
function normalizeDateToYMD(val: string | number | undefined | null, fallback = '2012-01-01'): string {
  if (val === undefined || val === null) return fallback;
  const str = String(val).trim();
  if (!str || str === '-') return fallback;

  const ymd = str.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (ymd) {
    return `${ymd[1]}-${ymd[2].padStart(2, '0')}-${ymd[3].padStart(2, '0')}`;
  }

  const dmy = str.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})/);
  if (dmy) {
    return `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`;
  }

  return fallback;
}

/**
 * Match stroke label text back into Stroke code
 */
function matchStrokeCode(label: string, customStrokes: StrokeConfig[]): string {
  const clean = (label || '').trim().toLowerCase();
  if (!clean) return 'FREESTYLE';

  for (const s of customStrokes) {
    if (
      s.code.toLowerCase() === clean ||
      s.name.toLowerCase() === clean ||
      s.shortName.toLowerCase() === clean ||
      clean.includes(s.name.toLowerCase())
    ) {
      return s.code;
    }
  }

  if (clean.includes('estafet') && clean.includes('ganti')) return 'RELAY_MEDLEY';
  if (clean.includes('estafet') || clean.includes('relay')) return 'RELAY_FREESTYLE';
  if (clean.includes('ganti') || clean.includes('medley') || clean === 'im') return 'INDIVIDUAL_MEDLEY';
  if (clean.includes('punggung') || clean.includes('back')) return 'BACKSTROKE';
  if (clean.includes('dada') || clean.includes('breast')) return 'BREASTSTROKE';
  if (clean.includes('kupu') || clean.includes('fly') || clean.includes('butter')) return 'BUTTERFLY';
  return 'FREESTYLE';
}

/**
 * Match age group label/letter text back into AgeGroupCode(s)
 */
function matchAgeGroupCodes(label: string, customAgeGroups: CustomAgeGroupConfig[]): string[] {
  const clean = (label || '').trim();
  if (!clean || clean === '-' || clean.toLowerCase().includes('terbuka') || clean.toLowerCase().includes('open')) {
    return ['OPEN'];
  }

  const letterToCode: Record<string, string> = {
    A: 'AGE_6_UNDER',
    B: 'AGE_7',
    C: 'AGE_8',
    D: 'AGE_9',
    E: 'AGE_10',
    F: 'AGE_11',
    G: 'AGE_12',
    H: 'AGE_13',
    I: 'AGE_14_ABOVE',
  };

  const tokens = clean
    .split(/[,/&+]+/)
    .map(t => t.trim())
    .filter(Boolean);

  const result: string[] = [];
  for (const token of tokens) {
    const upper = token.toUpperCase();
    const kuMatch = upper.match(/^(?:KU\s*)?([A-I])$/);
    if (kuMatch && letterToCode[kuMatch[1]]) {
      result.push(letterToCode[kuMatch[1]]);
      continue;
    }

    const foundCustom = customAgeGroups.find(
      ag =>
        ag.code.toUpperCase() === upper ||
        ag.name.toUpperCase() === upper ||
        (ag.label && ag.label.toUpperCase() === upper)
    );
    if (foundCustom) {
      result.push(foundCustom.code);
      continue;
    }

    if (upper.includes('SENIOR') || upper.includes('19+')) result.push('AGE_19_ABOVE');
    else if (upper.includes('16-18')) result.push('AGE_16_18');
    else if (upper.includes('14+')) result.push('AGE_14_ABOVE');
  }

  return result.length > 0 ? Array.from(new Set(result)) : ['OPEN'];
}

/**
 * Reconstructs ChampionshipRawDatabase from readable spreadsheet tables (Sheets 1-8).
 * Useful when users edited cells directly in Google Sheets or imported an older sheet without 9_DB_BACKUP_JSON.
 */
export function parseSheetsToChampionshipData(
  sheets: Partial<ChampionshipSpreadsheetSheets>,
  currentDefaults: {
    championship: ChampionshipInfo;
    officialMinutes: OfficialMinutes;
    customStrokes: StrokeConfig[];
    customAgeGroups: CustomAgeGroupConfig[];
  }
): ChampionshipRawDatabase {
  // 1. Parse 1_INFO_KEJUARAAN
  const championship: ChampionshipInfo = { ...currentDefaults.championship };
  const infoRows = sheets.infoKejuaraan || [];
  infoRows.forEach(row => {
    const key = String(row[0] ?? '').trim().toLowerCase();
    const val = String(row[1] ?? '').trim();
    if (!key || !val || val === '-') return;

    if (key.includes('nama kejuaraan')) championship.name = val;
    else if (key.includes('penyelenggara')) championship.organizer = val;
    else if (key.includes('lokasi') || key.includes('venue')) championship.venue = val;
    else if (key.includes('kota')) championship.city = val;
    else if (key.includes('spesifikasi kolam')) {
      const m25 = val.match(/25\s*m[^|]*?\((\d+)\s*lintasan\)/i);
      const m50 = val.match(/50\s*m[^|]*?\((\d+)\s*lintasan\)/i);
      if (m25 && m50) {
        const l25 = parseInt(m25[1], 10);
        const l50 = parseInt(m50[1], 10);
        if (l25 >= 1 && l25 <= 12 && l50 >= 1 && l50 <= 12) {
          championship.useDualPoolLanes = true;
          championship.poolLanes25m = l25;
          championship.poolLanes50m = l50;
          championship.poolLanes = l50;
        }
      } else {
        championship.poolLength = val.includes('25') ? '25m' : '50m';
        const lanesMatch = val.match(/(\d+)\s*lintasan/i);
        if (lanesMatch) {
          const lanesNum = parseInt(lanesMatch[1], 10);
          if (lanesNum >= 1 && lanesNum <= 12) {
            championship.poolLanes = lanesNum;
          }
        }
      }
    } else if (key.includes('tanggal mulai')) {
      championship.startDate = normalizeDateToYMD(val, championship.startDate);
    } else if (key.includes('tanggal selesai')) {
      championship.endDate = normalizeDateToYMD(val, championship.endDate);
    } else if (key.includes('sistem timing')) {
      const lower = val.toLowerCase();
      if (lower.includes('semi')) championship.timingDeviceType = 'SEMI_AUTOMATIC';
      else if (lower.includes('manual') || lower.includes('stopwatch')) championship.timingDeviceType = 'MANUAL_STOPWATCH';
      else championship.timingDeviceType = 'AUTOMATIC_TOUCHPAD';
    } else if (key.includes('kunci data')) {
      championship.isLocked = val.toLowerCase().includes('terkunci');
    }
  });

  // 2. Parse 2_DATA_KLUB
  const clubs: Club[] = [];
  const clubByCode = new Map<string, Club>();
  const clubByName = new Map<string, Club>();
  const klubRows = (sheets.dataKlub || []).slice(1);
  klubRows.forEach((row, idx) => {
    const code = String(row[1] ?? '').trim();
    const name = String(row[2] ?? '').trim();
    if (!code && !name) return;

    const club: Club = {
      id: `club-sheet-${idx + 1}-${(code || name).toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 12)}`,
      code: code || `KLB${idx + 1}`,
      name: name || code,
      coach: String(row[3] ?? '-').trim() === '-' ? '' : String(row[3] ?? '').trim(),
      contactNumber: String(row[4] ?? '-').trim() === '-' ? '' : String(row[4] ?? '').trim(),
      city: String(row[5] ?? '-').trim(),
      province: String(row[6] ?? '-').trim(),
    };
    clubs.push(club);
    clubByCode.set(club.code.toUpperCase(), club);
    clubByName.set(club.name.toUpperCase(), club);
  });

  const ensureClub = (codeRaw: string, nameRaw: string): Club => {
    const cleanCode = (codeRaw || '').trim().toUpperCase();
    const cleanName = (nameRaw || '').trim();
    if (cleanCode && clubByCode.has(cleanCode)) return clubByCode.get(cleanCode)!;
    if (cleanName && clubByName.has(cleanName.toUpperCase())) return clubByName.get(cleanName.toUpperCase())!;

    const newClub: Club = {
      id: `club-sheet-auto-${clubs.length + 1}`,
      code: cleanCode || 'IND',
      name: cleanName || cleanCode || 'Independen',
      city: '-',
      province: '-',
      coach: '',
      contactNumber: '',
    };
    clubs.push(newClub);
    clubByCode.set(newClub.code.toUpperCase(), newClub);
    clubByName.set(newClub.name.toUpperCase(), newClub);
    return newClub;
  };

  // 3. Parse 3_DATA_ATLET
  const athletes: Athlete[] = [];
  const athleteByReg = new Map<string, Athlete>();
  const athleteByName = new Map<string, Athlete>();
  const atletRows = (sheets.dataAtlet || []).slice(1);
  atletRows.forEach((row, idx) => {
    const regNumberRaw = String(row[1] ?? '').trim();
    const nikRaw = String(row[2] ?? '').trim();
    const name = String(row[3] ?? '').trim();
    if (!name) return;

    const genderStr = String(row[4] ?? '').trim().toLowerCase();
    const gender: 'MALE' | 'FEMALE' =
      genderStr.startsWith('p') && !genderStr.includes('putra') && genderStr !== 'pa'
        ? 'FEMALE'
        : genderStr.includes('putri') || genderStr === 'pi' || genderStr === 'f' || genderStr === 'female'
        ? 'FEMALE'
        : 'MALE';

    const kuStr = String(row[5] ?? '').trim();
    const birthDate = normalizeDateToYMD(row[6], '2012-01-01');
    const ageVal = parseInt(String(row[7] ?? ''), 10);
    const computedAge = !isNaN(ageVal) && ageVal > 0 ? ageVal : calculateAge(birthDate, championship.cutoffDate);
    const matchedAgeCodes = kuStr ? matchAgeGroupCodes(kuStr, currentDefaults.customAgeGroups) : [];
    const ageGroup =
      matchedAgeCodes.length > 0 && matchedAgeCodes[0] !== 'OPEN'
        ? matchedAgeCodes[0]
        : determineAgeGroup(computedAge);

    const clubCode = String(row[8] ?? '').trim();
    const clubName = String(row[9] ?? '').trim();
    const club = ensureClub(clubCode, clubName);

    const regNumber = regNumberRaw && regNumberRaw !== '-' ? regNumberRaw : generateRegisterNumber(name, idx + 1);
    const athlete: Athlete = {
      id: `ath-sheet-${idx + 1}`,
      regNumber,
      nik: nikRaw && nikRaw !== '-' ? nikRaw : undefined,
      name,
      gender,
      birthDate,
      clubId: club.id,
      age: computedAge,
      ageGroup,
      registeredEvents: [],
    };
    athletes.push(athlete);
    athleteByReg.set(regNumber.toUpperCase(), athlete);
    athleteByName.set(name.toUpperCase(), athlete);
  });

  // 4. Parse 4_NOMOR_LOMBA
  const events: SwimEvent[] = [];
  const eventByNumber = new Map<number, SwimEvent>();
  const lombaRows = (sheets.nomorLomba || []).slice(1);
  lombaRows.forEach((row, idx) => {
    const eventNumber = parseInt(String(row[0] ?? ''), 10);
    const title = String(row[1] ?? '').trim();
    if (isNaN(eventNumber) && !title) return;

    const num = isNaN(eventNumber) ? idx + 101 : eventNumber;
    const session = parseInt(String(row[2] ?? '1'), 10) || 1;
    const distance = parseInt(String(row[3] ?? '50'), 10) || 50;
    const stroke = matchStrokeCode(String(row[4] ?? ''), currentDefaults.customStrokes);
    const genderStr = String(row[5] ?? '').trim().toLowerCase();
    const gender: 'MALE' | 'FEMALE' | 'MIXED' = genderStr.includes('campur') || genderStr.includes('mix')
      ? 'MIXED'
      : genderStr.includes('putri') || genderStr === 'pi' || genderStr === 'p' || genderStr === 'female'
      ? 'FEMALE'
      : 'MALE';

    const ageGroups = matchAgeGroupCodes(String(row[6] ?? ''), currentDefaults.customAgeGroups);
    const roundStr = String(row[7] ?? '').trim().toLowerCase();
    const round: EventRound = roundStr.includes('penyisihan') || roundStr.includes('prelim')
      ? 'PRELIM'
      : roundStr === 'final'
      ? 'FINAL'
      : 'TIMED_FINAL';

    const statusRaw = String(row[10] ?? '').trim().toUpperCase();
    const status: EventStatus =
      statusRaw === 'COMPLETED' || statusRaw === 'IN_PROGRESS' || statusRaw === 'SEEDED' || statusRaw === 'NOT_SEEDED'
        ? (statusRaw as EventStatus)
        : 'NOT_SEEDED';

    const ev: SwimEvent = {
      id: `evt-sheet-${num}`,
      eventNumber: num,
      title: title || `Acara ${num}`,
      distance,
      stroke,
      gender,
      ageGroup: ageGroups[0] || 'OPEN',
      ageGroups,
      round,
      session,
      status,
      heats: [],
    };
    events.push(ev);
    eventByNumber.set(num, ev);
  });

  // Helper to resolve or create athlete from starting list / result rows
  const resolveAthlete = (regNo: string, name: string, genderRaw: string, kuRaw: string, clubRaw: string): Athlete => {
    const cleanReg = (regNo || '').trim().toUpperCase();
    const cleanName = (name || '').trim();
    if (cleanReg && cleanReg !== '-' && athleteByReg.has(cleanReg)) return athleteByReg.get(cleanReg)!;
    if (cleanName && athleteByName.has(cleanName.toUpperCase())) return athleteByName.get(cleanName.toUpperCase())!;

    // Extract club code from "Club Name (CODE)"
    let parsedClubName = clubRaw || 'Independen';
    let parsedClubCode = 'IND';
    const matchClub = String(clubRaw || '').match(/^(.+?)\s*\(([^)]+)\)$/);
    if (matchClub) {
      parsedClubName = matchClub[1].trim();
      parsedClubCode = matchClub[2].trim();
    }
    const club = ensureClub(parsedClubCode, parsedClubName);
    const isFemale = String(genderRaw || '').trim().toUpperCase() === 'P' || String(genderRaw || '').toLowerCase().includes('putri');
    const ageCodes = matchAgeGroupCodes(kuRaw, currentDefaults.customAgeGroups);
    const newAth: Athlete = {
      id: `ath-sheet-auto-${athletes.length + 1}`,
      regNumber: cleanReg && cleanReg !== '-' ? cleanReg : generateRegisterNumber(cleanName || 'Atlet', athletes.length + 1),
      name: cleanName || 'Tanpa Nama',
      gender: isFemale ? 'FEMALE' : 'MALE',
      birthDate: '2012-01-01',
      clubId: club.id,
      age: 12,
      ageGroup: ageCodes[0] || 'OPEN',
      registeredEvents: [],
    };
    athletes.push(newAth);
    if (newAth.regNumber) athleteByReg.set(newAth.regNumber.toUpperCase(), newAth);
    athleteByName.set(newAth.name.toUpperCase(), newAth);
    return newAth;
  };

  // 5. Parse 5_STARTING_LIST_SERI
  const startRows = (sheets.startingListSeri || []).slice(1);
  startRows.forEach(row => {
    const evNum = parseInt(String(row[0] ?? ''), 10);
    if (isNaN(evNum)) return;
    let ev = eventByNumber.get(evNum);
    if (!ev) {
      ev = {
        id: `evt-sheet-${evNum}`,
        eventNumber: evNum,
        title: String(row[1] ?? `Acara ${evNum}`).trim(),
        distance: 50,
        stroke: 'FREESTYLE',
        gender: 'MALE',
        ageGroup: 'OPEN',
        ageGroups: ['OPEN'],
        round: 'TIMED_FINAL',
        session: parseInt(String(row[2] ?? '1'), 10) || 1,
        status: 'SEEDED',
        heats: [],
      };
      events.push(ev);
      eventByNumber.set(evNum, ev);
    }

    const heatNumber = parseInt(String(row[3] ?? '1'), 10) || 1;
    const laneNumber = parseInt(String(row[5] ?? '1'), 10) || 1;
    const ath = resolveAthlete(
      String(row[6] ?? ''),
      String(row[7] ?? ''),
      String(row[8] ?? ''),
      String(row[9] ?? ''),
      String(row[10] ?? '')
    );
    const seedTime = String(row[11] ?? 'NT').trim() || 'NT';
    const seedTimeMs = parseTimeToMs(seedTime);
    const statusRaw = String(row[12] ?? 'PENDING').trim().toUpperCase();
    const status: SwimmerStatus =
      statusRaw === 'OK' || statusRaw === 'DQ' || statusRaw === 'DNS' || statusRaw === 'DNF' || statusRaw === 'PENDING'
        ? (statusRaw as SwimmerStatus)
        : 'PENDING';

    if (!ath.registeredEvents.some(r => r.eventId === ev!.id)) {
      ath.registeredEvents.push({
        eventId: ev.id,
        seedTime,
        seedTimeMs,
      });
    }

    let heat: Heat | undefined = ev.heats.find(h => h.heatNumber === heatNumber);
    if (!heat) {
      heat = { heatNumber, isCompleted: false, lanes: [] };
      ev.heats.push(heat);
    }

    if (!heat.lanes.some(l => l.laneNumber === laneNumber)) {
      const laneAlloc: LaneAllocation = {
        heatNumber,
        laneNumber,
        athleteId: ath.id,
        seedTime,
        seedTimeMs,
        finalTime: null,
        finalTimeMs: null,
        status,
      };
      heat.lanes.push(laneAlloc);
    }
  });

  // 6. Parse 6_HASIL_LOMBA (merge final times, rankings, points, status, records)
  const hasilRows = (sheets.hasilLomba || []).slice(1);
  hasilRows.forEach(row => {
    const evNum = parseInt(String(row[0] ?? ''), 10);
    if (isNaN(evNum)) return;
    const ev = eventByNumber.get(evNum);
    if (!ev) return;

    const rankVal = parseInt(String(row[3] ?? ''), 10);
    const heatNumber = parseInt(String(row[4] ?? '1'), 10) || 1;
    const laneNumber = parseInt(String(row[5] ?? '1'), 10) || 1;
    const finalTimeStr = String(row[11] ?? '').trim();
    const finalTime = finalTimeStr && finalTimeStr !== '-' ? finalTimeStr : null;
    const finalTimeMs = finalTime ? parseTimeToMs(finalTime) : null;
    const pointsVal = parseFloat(String(row[13] ?? '0'));
    const statusRaw = String(row[14] ?? 'PENDING').trim().toUpperCase();
    const status: SwimmerStatus =
      statusRaw === 'OK' || statusRaw === 'DQ' || statusRaw === 'DNS' || statusRaw === 'DNF' || statusRaw === 'PENDING'
        ? (statusRaw as SwimmerStatus)
        : finalTime
        ? 'OK'
        : 'PENDING';
    const isNewRecord = String(row[15] ?? '').toUpperCase().includes('REKOR');

    let heat = ev.heats.find(h => h.heatNumber === heatNumber);
    if (!heat) {
      heat = { heatNumber, isCompleted: false, lanes: [] };
      ev.heats.push(heat);
    }

    let lane = heat.lanes.find(l => l.laneNumber === laneNumber);
    if (!lane) {
      const ath = resolveAthlete(
        String(row[6] ?? ''),
        String(row[7] ?? ''),
        String(row[8] ?? ''),
        String(row[9] ?? ''),
        String(row[10] ?? '')
      );
      if (!ath.registeredEvents.some(r => r.eventId === ev.id)) {
        ath.registeredEvents.push({
          eventId: ev.id,
          seedTime: 'NT',
          seedTimeMs: 99999999,
        });
      }
      lane = {
        heatNumber,
        laneNumber,
        athleteId: ath.id,
        seedTime: 'NT',
        seedTimeMs: 99999999,
        finalTime: null,
        finalTimeMs: null,
        status,
      };
      heat.lanes.push(lane);
    }

    lane.finalTime = finalTime;
    lane.finalTimeMs = finalTimeMs;
    lane.status = status;
    lane.rankInEvent = !isNaN(rankVal) ? rankVal : null;
    lane.points = !isNaN(pointsVal) ? pointsVal : 0;
    lane.isNewRecord = isNewRecord;

    if (finalTime || status === 'DQ' || status === 'DNS' || status === 'DNF') {
      heat.isCompleted = true;
    }
  });

  // Sort heats and lanes nicely
  events.forEach(ev => {
    ev.heats.sort((a, b) => a.heatNumber - b.heatNumber);
    ev.heats.forEach(h => h.lanes.sort((a, b) => a.laneNumber - b.laneNumber));
    if (ev.heats.length > 0 && ev.status === 'NOT_SEEDED') {
      const allDone = ev.heats.every(h => h.isCompleted);
      ev.status = allDone ? 'COMPLETED' : 'SEEDED';
    }
  });
  events.sort((a, b) => a.eventNumber - b.eventNumber);

  // 8. Parse 8_CATATAN_KASUS_DQ
  const incidents: IncidentReport[] = [];
  const kasusRows = (sheets.catatanKasusDQ || []).slice(1);
  kasusRows.forEach((row, idx) => {
    const reason = String(row[10] ?? '').trim();
    const athleteName = String(row[7] ?? '').trim();
    if (!reason && !athleteName) return;

    const idVal = String(row[1] ?? '').trim();
    const signedStr = String(row[12] ?? '').trim().toLowerCase();
    incidents.push({
      id: idVal && idVal !== '-' ? idVal : `inc-sheet-${idx + 1}`,
      timestamp: new Date().toISOString(),
      eventNumber: parseInt(String(row[3] ?? '0'), 10) || 0,
      eventTitle: String(row[4] ?? '-').trim(),
      heatNumber: parseInt(String(row[5] ?? '1'), 10) || 1,
      laneNumber: parseInt(String(row[6] ?? '1'), 10) || 1,
      athleteName: athleteName || '-',
      clubName: String(row[8] ?? '-').trim(),
      ruleCode: String(row[9] ?? 'DQ').trim(),
      reason: reason || '-',
      refereeDecision: String(row[11] ?? 'Diskualifikasi Ditetapkan').trim(),
      signedByRef: signedStr.includes('ya') || signedStr.includes('disahkan'),
    });
  });

  return {
    version: '1.0',
    exportedAt: new Date().toISOString(),
    championship,
    clubs,
    athletes,
    events,
    incidents,
    officialMinutes: currentDefaults.officialMinutes,
    customStrokes: currentDefaults.customStrokes,
    customAgeGroups: currentDefaults.customAgeGroups,
  };
}

/**
 * Reads an uploaded Excel (.xlsx / .xls) workbook and produces a SpreadsheetPullResponse
 */
export async function parseExcelFileToPullResponse(file: File): Promise<SpreadsheetPullResponse> {
  const buffer = await file.arrayBuffer();
  const wb = XLSX.read(buffer, { type: 'array' });

  const readSheet = (name: string): (string | number)[][] => {
    const ws = wb.Sheets[name];
    if (!ws) return [];
    return XLSX.utils.sheet_to_json<(string | number)[]>(ws, { header: 1, defval: '' });
  };

  const backupRows = readSheet('9_DB_BACKUP_JSON');
  const rawDatabase = parseChunkedRawDatabase(backupRows);

  const sheets: Partial<ChampionshipSpreadsheetSheets> = {
    infoKejuaraan: readSheet('1_INFO_KEJUARAAN'),
    dataKlub: readSheet('2_DATA_KLUB'),
    dataAtlet: readSheet('3_DATA_ATLET'),
    nomorLomba: readSheet('4_NOMOR_LOMBA'),
    startingListSeri: readSheet('5_STARTING_LIST_SERI'),
    hasilLomba: readSheet('6_HASIL_LOMBA'),
    klasemenMedali: readSheet('7_KLASEMEN_MEDALI'),
    catatanKasusDQ: readSheet('8_CATATAN_KASUS_DQ'),
  };

  const hasAnyTableData = Object.values(sheets).some(rows => rows && rows.length > 1);
  if (!rawDatabase && !hasAnyTableData) {
    return {
      success: false,
      message: 'Berkas Excel tidak memiliki lembar kerja standar SwimRace (1_INFO_KEJUARAAN s/d 8_CATATAN_KASUS_DQ atau 9_DB_BACKUP_JSON).',
    };
  }

  return {
    success: true,
    spreadsheetName: file.name,
    pulledAt: new Date().toISOString(),
    hasRawBackup: !!rawDatabase,
    rawDatabase,
    sheets,
  };
}

/**
 * Downloads a complete multi-sheet Excel (.xlsx) file containing all championship data
 */
export function downloadChampionshipExcel(data: ChampionshipSpreadsheetData, customFileName?: string) {
  const wb = XLSX.utils.book_new();

  // Helper to add sheet
  const addSheet = (rows: (string | number)[][], sheetName: string) => {
    const ws = XLSX.utils.aoa_to_sheet(rows);
    XLSX.utils.book_append_sheet(wb, ws, sheetName.slice(0, 31)); // Excel max sheet name is 31 chars
  };

  addSheet(data.sheets.infoKejuaraan, '1_INFO_KEJUARAAN');
  addSheet(data.sheets.dataKlub, '2_DATA_KLUB');
  addSheet(data.sheets.dataAtlet, '3_DATA_ATLET');
  addSheet(data.sheets.nomorLomba, '4_NOMOR_LOMBA');
  addSheet(data.sheets.startingListSeri, '5_STARTING_LIST_SERI');
  addSheet(data.sheets.hasilLomba, '6_HASIL_LOMBA');
  addSheet(data.sheets.klasemenMedali, '7_KLASEMEN_MEDALI');
  addSheet(data.sheets.catatanKasusDQ, '8_CATATAN_KASUS_DQ');

  // Include lossless chunked JSON backup sheet (max 30,000 chars per cell for Excel 32,767 limit)
  if (data.rawDatabase) {
    const jsonStr = JSON.stringify(data.rawDatabase);
    const chunkSize = 30000;
    const backupRows: (string | number)[][] = [['RAW_DATABASE_JSON_CHUNK', 'UPDATED_AT', new Date().toISOString()]];
    for (let i = 0; i < jsonStr.length; i += chunkSize) {
      backupRows.push([jsonStr.slice(i, i + chunkSize)]);
    }
    addSheet(backupRows, '9_DB_BACKUP_JSON');
  }

  const fileName = customFileName || `Data_Lengkap_Kejuaraan_${data.summaryInfo.name.replace(/[^a-zA-Z0-9]/g, '_')}_${new Date().toISOString().slice(0, 10)}.xlsx`;
  XLSX.writeFile(wb, fileName);
}

/**
 * Generates the complete, production-ready Google Apps Script Code.gs (2-Way Sync: Push & Pull)
 */
export function getGoogleAppsScriptCode(): string {
  return `/**
 * =========================================================================
 * GOOGLE APPS SCRIPT: SINKRONISASI 2 ARAH KEJUARAAN RENANG (SWIMRACE)
 * =========================================================================
 * Mendukung SIMPAN KE SPREADSHEET (POST) dan TARIK KE APLIKASI (GET ?action=pull).
 *
 * LEMBAR KERJA YANG DIKELOLA:
 * 1. 1_INFO_KEJUARAAN     - Detail kejuaraan, spesifikasi kolam, dan ringkasan
 * 2. 2_DATA_KLUB          - Seluruh data master klub & kontingen renang
 * 3. 3_DATA_ATLET         - Seluruh atlet terdaftar lengkap dengan KU (A-I)
 * 4. 4_NOMOR_LOMBA        - Daftar nomor perlombaan, sesi, dan status
 * 5. 5_STARTING_LIST_SERI - Susunan lintasan (heats & lanes) seluruh seri
 * 6. 6_HASIL_LOMBA        - Hasil akhir perlombaan, ranking, waktu, dan poin
 * 7. 7_KLASEMEN_MEDALI    - Rekap perolehan medali dan poin tim
 * 8. 8_CATATAN_KASUS_DQ   - Rekap laporan kasus insiden dan diskualifikasi
 * 9. 9_DB_BACKUP_JSON     - Snapshot database utuh (untuk tarik data 100% akurat)
 *
 * =========================================================================
 * PANDUAN PENERAPAN (DEPLOYMENT):
 * 1. Buka spreadsheet baru/lama di Google Sheets (sheets.google.com).
 * 2. Klik menu 'Ekstensi' (Extensions) > 'Apps Script'.
 * 3. Hapus seluruh isi editor, lalu tempelkan (paste) kode ini & tekan Ctrl+S.
 * 4. Jika BARU PERTAMA KALI:
 *    - Klik 'Terapkan' (Deploy) > 'Deployment baru' (New deployment).
 *    - Pilih jenis 'Aplikasi Web' (Web app).
 *    - Execute as: 'Saya' (Me) | Who has access: 'Siapa saja' (Anyone).
 * 5. Jika MEMPERBARUI SKRIP LAMA (agar fitur Tarik Data aktif):
 *    - Klik 'Terapkan' (Deploy) > 'Kelola deployment' (Manage deployments).
 *    - Klik ikon pensil (Edit) > pilih Versi: 'Versi baru' (New version) > 'Terapkan'.
 * 6. Salin URL Web App (/exec) ke aplikasi SwimRace Anda.
 * =========================================================================
 */

/**
 * Handle HTTP GET:
 * - Jika ?action=pull -> Mengirimkan seluruh data Spreadsheet kembali ke Aplikasi SwimRace (JSON)
 * - Jika dibuka biasa di browser -> Menampilkan halaman status Web App
 */
function doGet(e) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var action = (e && e.parameter && e.parameter.action) ? String(e.parameter.action).toLowerCase() : '';
  var callback = (e && e.parameter && e.parameter.callback) ? String(e.parameter.callback) : '';

  // MODE TARIK DATA (PULL) KE APLIKASI
  if (action === 'pull') {
    try {
      if (!ss) {
        return createJsonResponse({
          success: false,
          message: 'Tidak dapat menemukan Spreadsheet aktif.'
        }, callback);
      }

      // 1. Baca snapshot database utuh dari sheet 9_DB_BACKUP_JSON (jika tersedia)
      var rawDatabase = readRawBackupJson(ss);

      // 2. Baca seluruh 8 lembar kerja tabel (sebagai fallback atau baca editan manual)
      var sheets = {
        infoKejuaraan: readSheetValues(ss, '1_INFO_KEJUARAAN'),
        dataKlub: readSheetValues(ss, '2_DATA_KLUB'),
        dataAtlet: readSheetValues(ss, '3_DATA_ATLET'),
        nomorLomba: readSheetValues(ss, '4_NOMOR_LOMBA'),
        startingListSeri: readSheetValues(ss, '5_STARTING_LIST_SERI'),
        hasilLomba: readSheetValues(ss, '6_HASIL_LOMBA'),
        klasemenMedali: readSheetValues(ss, '7_KLASEMEN_MEDALI'),
        catatanKasusDQ: readSheetValues(ss, '8_CATATAN_KASUS_DQ')
      };

      return createJsonResponse({
        success: true,
        spreadsheetName: ss.getName(),
        spreadsheetUrl: ss.getUrl(),
        pulledAt: new Date().toISOString(),
        hasRawBackup: rawDatabase !== null,
        rawDatabase: rawDatabase,
        sheets: sheets,
        message: 'Data berhasil ditarik dari Google Spreadsheet!'
      }, callback);
    } catch (error) {
      return createJsonResponse({
        success: false,
        error: error.toString(),
        message: 'Gagal membaca data Spreadsheet: ' + error.message
      }, callback);
    }
  }

  // HALAMAN STATUS DEFAULT (JIKA DIBUKA DI TAB BROWSER)
  var html = '<!DOCTYPE html>' +
    '<html><head><meta charset="utf-8"><title>SwimRace Google Apps Script Web App</title>' +
    '<style>body{font-family:Arial,sans-serif;padding:40px;background:#f8fafc;color:#0f172a;line-height:1.6;}' +
    '.card{max-width:640px;margin:0 auto;background:#fff;border-radius:12px;padding:32px;box-shadow:0 4px 6px -1px rgba(0,0,0,0.1);border:1px solid #e2e8f0;}' +
    'h1{color:#0284c7;margin-top:0;font-size:22px;display:flex;align-items:center;gap:10px;}' +
    '.badge{display:inline-block;padding:4px 10px;border-radius:9999px;font-size:12px;font-weight:700;background:#dcfce7;color:#166534;}' +
    'code{background:#f1f5f9;padding:2px 6px;border-radius:4px;font-family:Arial,sans-serif;font-weight:700;font-size:13px;}' +
    '</style></head><body>' +
    '<div class="card">' +
    '<h1>🏊 SwimRace Manager - Sinkronisasi 2 Arah</h1>' +
    '<p><span class="badge">STATUS: AKTIF (SIMPAN &amp; TARIK DATA SIAP)</span></p>' +
    '<p>Web App ini terhubung ke Google Spreadsheet: <strong>' + (ss ? ss.getName() : 'Spreadsheet Aktif') + '</strong>.</p>' +
    '<p>Mendukung <strong>Simpan ke Spreadsheet (POST)</strong> dan <strong>Tarik Data ke Aplikasi (GET ?action=pull)</strong>.</p>' +
    '<hr style="border:none;border-top:1px solid #e2e8f0;margin:20px 0;">' +
    '<small style="color:#64748b;">Standar World Aquatics &amp; PB Akuatik Indonesia</small>' +
    '</div></body></html>';
  return HtmlService.createHtmlOutput(html).setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

/**
 * Handle HTTP POST: Menerima data kejuaraan dan memperbarui spreadsheet
 */
function doPost(e) {
  var lock = LockService.getScriptLock();
  lock.tryLock(30000);

  try {
    if (!e || !e.postData || !e.postData.contents) {
      return createJsonResponse({
        success: false,
        message: 'Tidak ada payload data yang diterima.'
      });
    }

    var payload = JSON.parse(e.postData.contents);
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    if (!ss) {
      return createJsonResponse({
        success: false,
        message: 'Tidak dapat menemukan Spreadsheet aktif.'
      });
    }

    var sheetsData = payload.sheets || {};
    var summaryInfo = payload.summaryInfo || {};

    // 1-8. Simpan lembar kerja yang rapi & mudah dibaca
    if (sheetsData.infoKejuaraan && sheetsData.infoKejuaraan.length > 0) {
      writeAndFormatSheet(ss, '1_INFO_KEJUARAAN', sheetsData.infoKejuaraan, '#0369a1', true);
    }
    if (sheetsData.dataKlub && sheetsData.dataKlub.length > 0) {
      writeAndFormatSheet(ss, '2_DATA_KLUB', sheetsData.dataKlub, '#047857');
    }
    if (sheetsData.dataAtlet && sheetsData.dataAtlet.length > 0) {
      writeAndFormatSheet(ss, '3_DATA_ATLET', sheetsData.dataAtlet, '#0284c7');
    }
    if (sheetsData.nomorLomba && sheetsData.nomorLomba.length > 0) {
      writeAndFormatSheet(ss, '4_NOMOR_LOMBA', sheetsData.nomorLomba, '#b91c1c');
    }
    if (sheetsData.startingListSeri && sheetsData.startingListSeri.length > 0) {
      writeAndFormatSheet(ss, '5_STARTING_LIST_SERI', sheetsData.startingListSeri, '#4338ca');
    }
    if (sheetsData.hasilLomba && sheetsData.hasilLomba.length > 0) {
      writeAndFormatSheet(ss, '6_HASIL_LOMBA', sheetsData.hasilLomba, '#15803d');
    }
    if (sheetsData.klasemenMedali && sheetsData.klasemenMedali.length > 0) {
      writeAndFormatSheet(ss, '7_KLASEMEN_MEDALI', sheetsData.klasemenMedali, '#b45309');
    }
    if (sheetsData.catatanKasusDQ && sheetsData.catatanKasusDQ.length > 0) {
      writeAndFormatSheet(ss, '8_CATATAN_KASUS_DQ', sheetsData.catatanKasusDQ, '#be123c');
    }

    // 9. Simpan Snapshot Database JSON Utuh (dipecah per 40.000 karakter agar aman dari batas sel Google Sheets)
    if (payload.rawDatabase) {
      writeRawBackupJson(ss, payload.rawDatabase);
    }

    // Ubah nama spreadsheet jika nama kejuaraan tersedia
    if (summaryInfo.name) {
      ss.setName('SwimRace - ' + summaryInfo.name);
    }

    return createJsonResponse({
      success: true,
      timestamp: new Date().toISOString(),
      spreadsheetName: ss.getName(),
      spreadsheetUrl: ss.getUrl(),
      message: 'Seluruh data kejuaraan berhasil disimpan ke Google Spreadsheet (termasuk backup 2 arah)!'
    });

  } catch (error) {
    return createJsonResponse({
      success: false,
      error: error.toString(),
      message: 'Gagal memproses data kejuaraan: ' + error.message
    });
  } finally {
    lock.releaseLock();
  }
}

/**
 * Menyimpan database utuh dalam format JSON terpecah (chunked) ke sheet 9_DB_BACKUP_JSON
 */
function writeRawBackupJson(ss, rawDatabaseObj) {
  var sheetName = '9_DB_BACKUP_JSON';
  var sheet = ss.getSheetByName(sheetName);
  if (!sheet) {
    sheet = ss.insertSheet(sheetName);
  } else {
    sheet.clear();
  }

  var jsonString = JSON.stringify(rawDatabaseObj);
  var chunkSize = 40000; // Batas aman di bawah limit 50.000 karakter/sel Google Sheets
  var rows = [['RAW_DATABASE_JSON_CHUNK (JANGAN DIEDIT MANUAL)', 'DISIMPAN_PADA', new Date().toISOString()]];

  for (var i = 0; i < jsonString.length; i += chunkSize) {
    rows.push([jsonString.substring(i, i + chunkSize), '', '']);
  }

  sheet.getRange(1, 1, rows.length, 3).setValues(rows);
  sheet.getRange(1, 1, 1, 3)
    .setBackground('#334155')
    .setFontColor('#ffffff')
    .setFontWeight('bold');
}

/**
 * Membaca kembali JSON database utuh dari sheet 9_DB_BACKUP_JSON
 */
function readRawBackupJson(ss) {
  var sheet = ss.getSheetByName('9_DB_BACKUP_JSON');
  if (!sheet) return null;

  var lastRow = sheet.getLastRow();
  if (lastRow < 2) return null;

  var values = sheet.getRange(2, 1, lastRow - 1, 1).getValues();
  var chunks = [];
  for (var i = 0; i < values.length; i++) {
    var val = values[i][0];
    if (val !== null && val !== undefined && String(val).length > 0) {
      chunks.push(String(val));
    }
  }
  if (chunks.length === 0) return null;

  try {
    return JSON.parse(chunks.join(''));
  } catch (err) {
    return null;
  }
}

/**
 * Membaca seluruh nilai tampilan (display values) dari suatu lembar kerja
 */
function readSheetValues(ss, sheetName) {
  var sheet = ss.getSheetByName(sheetName);
  if (!sheet) return [];
  var lastRow = sheet.getLastRow();
  var lastCol = sheet.getLastColumn();
  if (lastRow === 0 || lastCol === 0) return [];
  return sheet.getRange(1, 1, lastRow, lastCol).getDisplayValues();
}

/**
 * Menulis dan memformat lembar kerja (sheet) secara otomatis
 */
function writeAndFormatSheet(ss, sheetName, dataArray, headerColorHex, isSummary) {
  var sheet = ss.getSheetByName(sheetName);
  if (!sheet) {
    sheet = ss.insertSheet(sheetName);
  } else {
    sheet.clear();
  }

  if (!dataArray || dataArray.length === 0) return;

  var numRows = dataArray.length;
  var numCols = 0;
  for (var i = 0; i < dataArray.length; i++) {
    if (dataArray[i].length > numCols) {
      numCols = dataArray[i].length;
    }
  }

  // Normalisasi panjang baris agar simetris
  var normalizedData = [];
  for (var r = 0; r < numRows; r++) {
    var row = [];
    for (var c = 0; c < numCols; c++) {
      var val = dataArray[r][c];
      row.push(val !== undefined && val !== null ? val : '');
    }
    normalizedData.push(row);
  }

  // Tulis data ke sheet
  var range = sheet.getRange(1, 1, numRows, numCols);
  range.setValues(normalizedData);
  range.setFontFamily('Arial');
  range.setFontSize(10);
  range.setVerticalAlignment('middle');

  if (isSummary) {
    sheet.getRange(1, 1, 1, numCols)
      .setBackground(headerColorHex)
      .setFontColor('#ffffff')
      .setFontWeight('bold')
      .setFontSize(12)
      .setHorizontalAlignment('center');
    
    sheet.getRange(4, 1, 1, numCols)
      .setBackground('#f1f5f9')
      .setFontColor('#0f172a')
      .setFontWeight('bold');

    sheet.getRange(14, 1, 1, numCols)
      .setBackground('#f1f5f9')
      .setFontColor('#0f172a')
      .setFontWeight('bold');

    sheet.setFrozenRows(1);
  } else {
    var headerRange = sheet.getRange(1, 1, 1, numCols);
    headerRange
      .setBackground(headerColorHex)
      .setFontColor('#ffffff')
      .setFontWeight('bold')
      .setFontSize(10.5)
      .setHorizontalAlignment('center');

    sheet.setFrozenRows(1);

    if (numRows > 1) {
      for (var rowIdx = 2; rowIdx <= numRows; rowIdx++) {
        if (rowIdx % 2 === 0) {
          sheet.getRange(rowIdx, 1, 1, numCols).setBackground('#f8fafc');
        }
      }
    }
  }

  range.setBorder(true, true, true, true, true, true, '#cbd5e1', SpreadsheetApp.BorderStyle.SOLID);

  for (var colIdx = 1; colIdx <= numCols; colIdx++) {
    sheet.autoResizeColumn(colIdx);
    var currentWidth = sheet.getColumnWidth(colIdx);
    if (currentWidth < 70) {
      sheet.setColumnWidth(colIdx, 70);
    } else if (currentWidth > 350) {
      sheet.setColumnWidth(colIdx, 350);
    }
  }
}

/**
 * Helper JSON / JSONP Response (mendukung fetch CORS maupun fallback JSONP)
 */
function createJsonResponse(data, callback) {
  var json = JSON.stringify(data);
  if (callback) {
    var safeCb = String(callback).replace(/[^a-zA-Z0-9_$.]/g, '');
    if (safeCb) {
      return ContentService.createTextOutput(safeCb + '(' + json + ');')
        .setMimeType(ContentService.MimeType.JAVASCRIPT);
    }
  }
  return ContentService.createTextOutput(json)
    .setMimeType(ContentService.MimeType.JSON);
}
`;
}
