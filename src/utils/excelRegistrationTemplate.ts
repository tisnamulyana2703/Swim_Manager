/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import XLSXStyle from 'xlsx-js-style';
import * as XLSX from 'xlsx';
import { ChampionshipInfo, Club, CustomAgeGroupConfig, Gender, SwimEvent } from '../types/swim';
import {
  AGE_GROUPS,
  calculateAge,
  determineAgeGroup,
  getCategoryLetter,
  getEventAgeGroupCodes,
  INDONESIAN_MONTHS,
} from './timeUtils';

export interface MatrixEventColumn {
  distance: number;
  strokeCode: string;
  strokeLabel: string;
  allowedKUs: string; // e.g., "A,B,C" or "D,E,F,G,H,I"
  eventNumbers?: number[];
  genders?: Gender[];
}

export interface MatrixDistanceGroup {
  distance: number;
  cols: MatrixEventColumn[];
}

export interface MatrixClubMetadata {
  clubName: string;
  city: string;
  coach: string;
  whatsapp: string;
  email: string;
}

export interface UnmatchedEventDetail {
  label: string;
  colLabel: string;
  rawValue: string;
  seedTime: string;
  reason: string;
  suggestedEventNumbers: number[];
}

export interface MatrixParsedAthlete {
  no: string;
  name: string;
  gender: 'MALE' | 'FEMALE';
  clubName: string;
  clubCode: string;
  clubCity?: string;
  clubCoach?: string;
  clubContact?: string;
  birthDate: string;
  faseKelas: string;
  calculatedAge: number;
  calculatedKU: string;
  kuLetter: string;
  eventNumbers: number[];
  seedTimes: Record<number, string>;
  eventSources?: Record<number, { colLabel: string; rawValue: string }>;
  markedLabels: string[];
  unmatchedLabels: string[];
  unmatchedDetails?: UnmatchedEventDetail[];
}

export interface MatrixParseResult {
  isMatrixFormat: boolean;
  metadata: MatrixClubMetadata;
  athletes: MatrixParsedAthlete[];
}

const INDONESIAN_DAYS = ['MINGGU', 'SENIN', 'SELASA', 'RABU', 'KAMIS', 'JUMAT', 'SABTU'];

const MONTH_NAME_MAP: Record<string, number> = {
  jan: 1, januari: 1, january: 1,
  feb: 2, februari: 2, february: 2, peb: 2, pebruari: 2,
  mar: 3, maret: 3, march: 3,
  apr: 4, april: 4,
  mei: 5, may: 5,
  jun: 6, juni: 6, june: 6,
  jul: 7, juli: 7, july: 7,
  agu: 8, agt: 8, agustus: 8, aug: 8, august: 8,
  sep: 9, sept: 9, september: 9,
  okt: 10, oktober: 10, oct: 10, october: 10,
  nov: 11, nop: 11, november: 11, nopember: 11,
  des: 12, desember: 12, dec: 12, december: 12,
};

/**
 * Format YYYY-MM-DD into uppercase Indonesian day & date: e.g., "SABTU, 16 JANUARI 2027"
 */
function formatUpperDayDate(dateStr?: string): string {
  if (!dateStr) return '';
  const match = dateStr.trim().match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (!match) return dateStr.toUpperCase();
  const year = parseInt(match[1], 10);
  const monthIdx = parseInt(match[2], 10) - 1;
  const day = parseInt(match[3], 10);
  const dt = new Date(year, monthIdx, day);
  if (isNaN(dt.getTime())) return dateStr.toUpperCase();
  const dayName = INDONESIAN_DAYS[dt.getDay()];
  const monthName = (INDONESIAN_MONTHS[monthIdx] || '').toUpperCase();
  return `${dayName}, ${String(day).padStart(2, '0')} ${monthName} ${year}`;
}

/**
 * Fallback preset when championship has no events created yet
 */
export const PRESET_MATRIX_COLUMNS_25_50: MatrixEventColumn[] = [
  // JARAK 25M
  { distance: 25, strokeCode: 'PAPAN_DADA', strokeLabel: 'PAPAN KAKI DADA', allowedKUs: 'A,B,C' },
  { distance: 25, strokeCode: 'PAPAN_BEBAS', strokeLabel: 'PAPAN KAKI BEBAS', allowedKUs: 'A,B,C' },
  { distance: 25, strokeCode: 'PAPAN_BEBAS_FINS', strokeLabel: 'PAPAN KAKI BEBAS FINS', allowedKUs: 'A,B,C' },
  { distance: 25, strokeCode: 'FREESTYLE_FINS', strokeLabel: 'GAYA BEBAS FINS', allowedKUs: 'A,B,C,D,E,F,G,H,I' },
  { distance: 25, strokeCode: 'BUTTERFLY_FINS', strokeLabel: 'GAYA KUPU FINS', allowedKUs: 'C,D,E,F,G,H,I' },
  { distance: 25, strokeCode: 'BUTTERFLY', strokeLabel: 'GAYA KUPU', allowedKUs: 'E,F,G,H,I' },
  { distance: 25, strokeCode: 'BACKSTROKE', strokeLabel: 'GAYA PUNGGUNG', allowedKUs: 'E,F,G,H,I' },
  { distance: 25, strokeCode: 'BREASTSTROKE', strokeLabel: 'GAYA DADA', allowedKUs: 'D,E,F,G,H,I' },
  { distance: 25, strokeCode: 'FREESTYLE', strokeLabel: 'GAYA BEBAS', allowedKUs: 'C,D,E,F,G,H,I' },
  // JARAK 50M
  { distance: 50, strokeCode: 'FREESTYLE_FINS', strokeLabel: 'GAYA BEBAS FINS', allowedKUs: 'D,E,F,G,H,I' },
  { distance: 50, strokeCode: 'BUTTERFLY_FINS', strokeLabel: 'GAYA KUPU FINS', allowedKUs: 'G,H,I' },
  { distance: 50, strokeCode: 'BREASTSTROKE', strokeLabel: 'GAYA DADA', allowedKUs: 'G,H,I' },
  { distance: 50, strokeCode: 'FREESTYLE', strokeLabel: 'GAYA BEBAS', allowedKUs: 'D,E,F,G,H,I' },
  { distance: 50, strokeCode: 'BUTTERFLY', strokeLabel: 'GAYA KUPU', allowedKUs: 'G,H,I' },
  { distance: 50, strokeCode: 'BACKSTROKE', strokeLabel: 'GAYA PUNGGUNG', allowedKUs: 'D,E,F,G,H,I' },
];

/**
 * Normalize stroke text to compare matrix column headers against active SwimEvents
 */
function normalizeStrokeText(text: string): string {
  return (text || '')
    .toUpperCase()
    .replace(/[\r\n]+/g, ' ')
    .replace(/PAPAK/g, 'PAPAN') // tolerate common typo "PAPAK KAKI BEBAS"
    .replace(/PUNGG\s*UNG/g, 'PUNGGUNG') // tolerate wrapped word "PUNGG UNG" / "PUNGGUN G"
    .replace(/PUNGGUN\s+G/g, 'PUNGGUNG')
    .replace(/KUPU-KUPU/g, 'KUPU')
    .replace(/\s+/g, ' ')
    .trim();
}

function getStrokeSignature(text: string): {
  isPapan: boolean;
  isFins: boolean;
  baseStroke: 'FREESTYLE' | 'BREASTSTROKE' | 'BUTTERFLY' | 'BACKSTROKE' | 'IM' | 'RELAY' | 'OTHER';
} {
  const norm = normalizeStrokeText(text);
  const isPapan =
    norm.includes('PAPAN') || norm.includes('KAKI') || norm.includes('KICKBOARD') || norm.includes('SELUNCUR');
  const isFins = norm.includes('FINS') || /\bFIN\b/.test(norm) || norm.includes('BI-FIN') || norm.includes('MONOFIN');
  let baseStroke: 'FREESTYLE' | 'BREASTSTROKE' | 'BUTTERFLY' | 'BACKSTROKE' | 'IM' | 'RELAY' | 'OTHER' = 'OTHER';

  if (norm.includes('ESTAFET') || norm.includes('RELAY')) baseStroke = 'RELAY';
  else if (norm.includes('GANTI') || norm.includes('MEDLEY') || /\bIM\b/.test(norm)) baseStroke = 'IM';
  else if (norm.includes('DADA') || norm.includes('BREAST')) baseStroke = 'BREASTSTROKE';
  else if (norm.includes('KUPU') || norm.includes('BUTTER') || norm.includes('FLY')) baseStroke = 'BUTTERFLY';
  else if (norm.includes('PUNGGUNG') || norm.includes('BACK')) baseStroke = 'BACKSTROKE';
  else if (norm.includes('BEBAS') || norm.includes('FREE')) baseStroke = 'FREESTYLE';

  return { isPapan, isFins, baseStroke };
}

/**
 * Extracts a clean, uppercase stroke column header from a SwimEvent, respecting:
 * - Custom strokes created in Settings (e.g., "Papan Kaki Dada", "Gaya Bebas Fins")
 * - Custom qualifiers typed into event titles (e.g., "25m Gaya Bebas Fins Putra KU A-I" even if stroke code is FREESTYLE)
 */
export function extractMatrixStrokeLabel(ev: SwimEvent, getStrokeLabel: (code: string) => string): string {
  const rawBase = normalizeStrokeText(getStrokeLabel(ev.stroke));
  const rawTitle = (ev.title || '').trim();

  // Extract stroke core from title by removing leading distance, gender suffix, and KU suffix
  let titleCore = rawTitle
    .replace(/^(?:jarak\s+)?\d+\s*m\b\s*/i, '')
    .replace(/^4\s*x\s*\d+\s*m\b\s*/i, 'ESTAFET ')
    .trim();

  // Check if FINS / BI-FINS / MONOFIN appears anywhere in title (even after gender)
  const titleHasFins = /\b(BI-?FINS?|MONOFINS?|FINS?)\b/i.test(titleCore);

  // Strip from gender token onwards (standard format: "[Distance] [Stroke] [Gender] [KU]")
  titleCore = titleCore
    .replace(/\b(PUTRA\s*\/\s*PUTRI|PA\s*\/\s*PI|PUTRA|PUTRI|CAMPURAN|MIXED|LAKI-LAKI|PEREMPUAN|PA|PI)\b.*$/i, '')
    .replace(/\b(KU\b|KELOMPOK\s+USIA|TERBUKA|SEMUA\s+USIA|OPEN\b|USIA\s+[≤<]?\s*\d+|SENIOR\b|TIMED\s+FINAL|FINAL\b|PENYISIHAN).*$/i, '')
    .replace(/[-–—:/]+\s*$/, '')
    .trim();

  // Strip stray trailing KU letter sequences like "A,B,C" or single trailing "A"
  titleCore = titleCore
    .replace(/\s+\(?[A-I](?:\s*[-,/&]\s*[A-I])+\)?\s*$/i, '')
    .replace(/\s+\(?[A-I]\)?\s*$/i, '')
    .replace(/[-–—:/]+\s*$/, '')
    .trim();

  let normTitleCore = normalizeStrokeText(titleCore);
  if (titleHasFins && normTitleCore && !normTitleCore.includes('FIN')) {
    normTitleCore = `${normTitleCore} FINS`;
  }

  // Decide whether titleCore gives more accurate/specific stroke info than rawBase
  const hasMeaningfulStrokeWord = (s: string) =>
    /(GAYA|PAPAN|KAKI|BEBAS|DADA|KUPU|PUNGGUNG|GANTI|ESTAFET|RELAY|FINS|FIN|KICKBOARD|SELUNCUR|MEDLEY|FREE|BACK|BREAST|FLY|SNORKEL)/i.test(
      s
    );

  if (normTitleCore && hasMeaningfulStrokeWord(normTitleCore)) {
    const baseSig = getStrokeSignature(rawBase);
    const titleSig = getStrokeSignature(normTitleCore);

    // Prefer titleCore when:
    // - title adds FINS / PAPAN qualifier not in base stroke label
    // - stroke is KICKBOARD (generic default label) and title specifies "PAPAN KAKI DADA" / "PAPAN KAKI BEBAS"
    // - base stroke was raw code fallback
    if (
      titleSig.isFins !== baseSig.isFins ||
      titleSig.isPapan !== baseSig.isPapan ||
      titleSig.baseStroke !== baseSig.baseStroke ||
      ev.stroke === 'KICKBOARD' ||
      rawBase === ev.stroke.toUpperCase()
    ) {
      return normTitleCore;
    }
  }

  return rawBase || normTitleCore || 'NOMOR LOMBA';
}

/**
 * Formats a compact KU label for Row 14 of the matrix header (e.g. "A", "B", "KU V", "≤6")
 */
function formatCompactKULabel(code: string, customAgeGroups: CustomAgeGroupConfig[]): string {
  const ag = customAgeGroups.find(a => a.code === code);
  if (ag) {
    const cleanName = (ag.name || '').trim();
    // Keep short names like "A", "B", "KU I", "KU V", "Senior" as-is
    if (cleanName.length <= 8) return cleanName;
    // Shorten "Usia ≤6 Tahun" -> "≤6", "Usia 7 Tahun" -> "7", "Usia 16-18 Tahun" -> "16-18"
    const usiaMatch = cleanName.match(/usia\s*([≤<]?\s*\d+(?:\s*[-+]\s*\d*|\+)?)/i);
    if (usiaMatch) return usiaMatch[1].replace(/\s+/g, '');
    return cleanName.split(/\s+/)[0] || cleanName;
  }
  const letter = getCategoryLetter(code);
  if (letter && letter !== '-') return letter;
  return code;
}

/**
 * Build dynamic matrix columns strictly from the championship's active SwimEvents,
 * grouped by distance (ascending) and ordered by eventNumber within each distance.
 */
export function buildMatrixColumnsFromEvents(
  events: SwimEvent[],
  getStrokeLabel: (code: string) => string,
  customAgeGroups: CustomAgeGroupConfig[] = []
): MatrixEventColumn[] {
  if (!events || events.length === 0) {
    return [];
  }

  const activeNonOpenKUs = customAgeGroups
    .filter(ag => ag.isActive && ag.code !== 'OPEN')
    .slice()
    .sort((a, b) => a.minAge - b.minAge || a.maxAge - b.maxAge);

  const kuRankMap = new Map<string, number>();
  const defaultOrder = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I'];
  if (activeNonOpenKUs.length > 0) {
    activeNonOpenKUs.forEach((ag, idx) => {
      kuRankMap.set(formatCompactKULabel(ag.code, customAgeGroups).toUpperCase(), idx);
    });
  } else {
    defaultOrder.forEach((l, idx) => kuRankMap.set(l, idx));
  }

  const groupMap = new Map<
    string,
    {
      distance: number;
      strokeCode: string;
      strokeLabel: string;
      kuSet: Set<string>;
      maleKuSet: Set<string>;
      femaleKuSet: Set<string>;
      hasMale: boolean;
      hasFemale: boolean;
      eventNumbers: number[];
      genders: Set<Gender>;
      firstOrder: number;
    }
  >();

  const sorted = [...events].sort((a, b) => a.distance - b.distance || a.eventNumber - b.eventNumber);

  sorted.forEach((ev, idx) => {
    const strokeLabel = extractMatrixStrokeLabel(ev, getStrokeLabel);
    const key = `${ev.distance}__${strokeLabel}`;

    let entry = groupMap.get(key);
    if (!entry) {
      entry = {
        distance: ev.distance,
        strokeCode: ev.stroke,
        strokeLabel,
        kuSet: new Set<string>(),
        maleKuSet: new Set<string>(),
        femaleKuSet: new Set<string>(),
        hasMale: false,
        hasFemale: false,
        eventNumbers: [],
        genders: new Set<Gender>(),
        firstOrder: idx,
      };
      groupMap.set(key, entry);
    }

    if (!entry.eventNumbers.includes(ev.eventNumber)) {
      entry.eventNumbers.push(ev.eventNumber);
    }
    entry.genders.add(ev.gender);

    const addLabels = (target: Set<string>, labels: string[]) => {
      labels.forEach(l => target.add(l));
    };

    const codes = getEventAgeGroupCodes(ev);
    const resolvedLabels: string[] = [];
    if (codes.length === 0 || codes.includes('OPEN')) {
      if (activeNonOpenKUs.length > 0) {
        activeNonOpenKUs.forEach(ag => resolvedLabels.push(formatCompactKULabel(ag.code, customAgeGroups)));
      } else {
        defaultOrder.forEach(l => resolvedLabels.push(l));
      }
    } else {
      codes.forEach(c => {
        const label = formatCompactKULabel(c, customAgeGroups);
        if (label && label !== '-') resolvedLabels.push(label);
      });
    }

    addLabels(entry.kuSet, resolvedLabels);
    const normGender = normalizeEventGender(ev.gender);
    if (normGender === 'MALE' || normGender === 'MIXED') {
      entry.hasMale = true;
      addLabels(entry.maleKuSet, resolvedLabels);
    }
    if (normGender === 'FEMALE' || normGender === 'MIXED') {
      entry.hasFemale = true;
      addLabels(entry.femaleKuSet, resolvedLabels);
    }
  });

  const sortKUs = (set: Set<string>) =>
    Array.from(set).sort((a, b) => {
      const ra = kuRankMap.get(a.toUpperCase());
      const rb = kuRankMap.get(b.toUpperCase());
      if (ra !== undefined && rb !== undefined) return ra - rb;
      if (ra !== undefined) return -1;
      if (rb !== undefined) return 1;
      const ia = defaultOrder.indexOf(a.toUpperCase());
      const ib = defaultOrder.indexOf(b.toUpperCase());
      if (ia !== -1 && ib !== -1) return ia - ib;
      return a.localeCompare(b);
    });

  return Array.from(groupMap.values())
    .sort((a, b) => a.distance - b.distance || a.firstOrder - b.firstOrder)
    .map(item => {
      const allStr = sortKUs(item.kuSet).join(',');
      const maleStr = sortKUs(item.maleKuSet).join(',');
      const femaleStr = sortKUs(item.femaleKuSet).join(',');
      const allowedKUs =
        item.hasMale && item.hasFemale && maleStr !== femaleStr
          ? `PA:${maleStr || '-'} / PI:${femaleStr || '-'}`
          : allStr || 'OPEN';

      return {
        distance: item.distance,
        strokeCode: item.strokeCode,
        strokeLabel: item.strokeLabel,
        allowedKUs,
        eventNumbers: item.eventNumbers.sort((a, b) => a - b),
        genders: Array.from(item.genders),
      };
    });
}

/**
 * Groups MatrixEventColumns by consecutive distance (for both Excel rendering and UI preview)
 */
export function groupMatrixColumnsByDistance(cols: MatrixEventColumn[]): MatrixDistanceGroup[] {
  const groups: MatrixDistanceGroup[] = [];
  cols.forEach(col => {
    const last = groups[groups.length - 1];
    if (last && last.distance === col.distance) {
      last.cols.push(col);
    } else {
      groups.push({ distance: col.distance, cols: [col] });
    }
  });
  return groups;
}

/**
 * Helper: convert 0-based column index to Excel column letters (0 -> A, 25 -> Z, 26 -> AA)
 */
function colIndexToLetter(col: number): string {
  let letter = '';
  let n = col;
  while (n >= 0) {
    letter = String.fromCharCode((n % 26) + 65) + letter;
    n = Math.floor(n / 26) - 1;
  }
  return letter;
}

const THIN_BORDER = {
  top: { style: 'thin', color: { rgb: '000000' } },
  bottom: { style: 'thin', color: { rgb: '000000' } },
  left: { style: 'thin', color: { rgb: '000000' } },
  right: { style: 'thin', color: { rgb: '000000' } },
};

export const DISTANCE_PALETTES = [
  // Group 1 (e.g., 25M) — matches screenshot: Amber header/dist/KU, Yellow stroke
  { groupBg: 'FFC000', strokeBg: 'FFFF00', distBg: 'FFC000', kuBg: 'FFC000', groupFont: '000000', kuFont: '000000' },
  // Group 2 (e.g., 50M) — matches screenshot: Red header/KU, Light Blue stroke & dist
  { groupBg: 'FF0000', strokeBg: '9BC2E6', distBg: '9BC2E6', kuBg: 'FF0000', groupFont: '000000', kuFont: '000000' },
  // Group 3 (e.g., 100M) — Green header/KU, Light Green stroke & dist
  { groupBg: '70AD47', strokeBg: 'C6E0B4', distBg: 'C6E0B4', kuBg: '70AD47', groupFont: '000000', kuFont: '000000' },
  // Group 4 (e.g., 200M) — Cyan header/KU, Pale Blue stroke & dist
  { groupBg: '00B0F0', strokeBg: 'D9E1F2', distBg: 'D9E1F2', kuBg: '00B0F0', groupFont: '000000', kuFont: '000000' },
  // Group 5+ (e.g., 400M+) — Soft Purple header/KU, Lavender stroke & dist
  { groupBg: 'B4A7D6', strokeBg: 'EAD1DC', distBg: 'EAD1DC', kuBg: 'B4A7D6', groupFont: '000000', kuFont: '000000' },
];

/**
 * Generates and downloads the styled Matrix Registration Form (.xlsx)
 * dynamically matching the active championship's Nomor Lomba (or preset fallback if no events exist).
 */
export function downloadMatrixRegistrationTemplate(params: {
  championship: ChampionshipInfo;
  events: SwimEvent[];
  clubs: Club[];
  customAgeGroups: CustomAgeGroupConfig[];
  getStrokeLabel: (code: string) => string;
  getEventAgeGroupsLabel: (ev: SwimEvent) => string;
  mode?: 'ACTIVE_EVENTS' | 'PRESET_25_50';
}) {
  const {
    championship,
    events,
    clubs,
    customAgeGroups,
    getStrokeLabel,
    getEventAgeGroupsLabel,
    mode = 'ACTIVE_EVENTS',
  } = params;

  const dynamicCols = buildMatrixColumnsFromEvents(events, getStrokeLabel, customAgeGroups);
  const matrixCols: MatrixEventColumn[] =
    mode === 'PRESET_25_50' || dynamicCols.length === 0 ? PRESET_MATRIX_COLUMNS_25_50 : dynamicCols;

  // Group columns consecutively by distance
  const distanceGroups: { distance: number; startCol: number; endCol: number; cols: MatrixEventColumn[] }[] = [];
  const MATRIX_START_COL = 8; // Column I (0-based: 0=A..7=H, 8=I)

  let cursorCol = MATRIX_START_COL;
  matrixCols.forEach(col => {
    const lastGroup = distanceGroups[distanceGroups.length - 1];
    if (lastGroup && lastGroup.distance === col.distance) {
      lastGroup.cols.push(col);
      lastGroup.endCol = cursorCol;
    } else {
      distanceGroups.push({
        distance: col.distance,
        startCol: cursorCol,
        endCol: cursorCol,
        cols: [col],
      });
    }
    cursorCol++;
  });

  const JUMLAH_COL = cursorCol; // Column right after last event column
  const TOTAL_COLS = JUMLAH_COL + 1;
  const HEADER_TOP_ROW = 10; // Excel Row 11 (0-based index 10)
  const DATA_START_ROW = 14; // Excel Row 15 (0-based index 14)
  const DATA_ROW_COUNT = 30; // 30 ready-to-fill athlete rows (Rows 15..44)
  const FOOTER_ROW = DATA_START_ROW + DATA_ROW_COUNT; // Excel Row 45 (0-based index 44)

  const ws: XLSXStyle.WorkSheet = {};
  const merges: XLSXStyle.Range[] = [];

  const setCell = (r: number, c: number, cell: XLSXStyle.CellObject) => {
    const addr = XLSXStyle.utils.encode_cell({ r, c });
    ws[addr] = cell;
  };

  // --- 1. TITLE BLOCK (Rows 1–3, centered across the whole table) ---
  const titleDate = formatUpperDayDate(championship.startDate) || 'TANGGAL KEJUARAAN';
  const titleLines = [
    'FORMULIR PENDAFTARAN',
    (championship.name || 'KEJUARAAN RENANG').toUpperCase(),
    titleDate,
  ];
  titleLines.forEach((text, idx) => {
    setCell(idx, 0, {
      v: text,
      t: 's',
      s: {
        font: { name: 'Arial', sz: idx === 0 ? 11 : 10, bold: true, color: { rgb: '000000' } },
        alignment: { horizontal: 'center', vertical: 'center' },
      },
    });
    merges.push({ s: { r: idx, c: 0 }, e: { r: idx, c: JUMLAH_COL } });
  });

  // --- 2. CLUB / SCHOOL METADATA BLOCK (Rows 5–9, 0-based 4..8) ---
  const metaLabels = [
    'NAMA SEKOLAH / KLUB / PERKUMPULAN',
    'DAERAH',
    'NAMA PEMBIMBING',
    'NO. WHATSAPP',
    'EMAIL',
  ];
  const metaValueEndCol = Math.max(8, Math.min(JUMLAH_COL, 11));
  metaLabels.forEach((label, idx) => {
    const r = 4 + idx;
    setCell(r, 0, {
      v: label,
      t: 's',
      s: {
        font: { name: 'Arial', sz: 9, bold: false, color: { rgb: '000000' } },
        alignment: { horizontal: 'left', vertical: 'center' },
      },
    });
    merges.push({ s: { r, c: 0 }, e: { r, c: 3 } });

    setCell(r, 4, {
      v: ':',
      t: 's',
      s: {
        font: { name: 'Arial', sz: 9, bold: false, color: { rgb: '000000' } },
        alignment: { horizontal: 'center', vertical: 'center' },
      },
    });

    setCell(r, 5, {
      v: '',
      t: 's',
      s: {
        font: { name: 'Arial', sz: 9, bold: true, color: { rgb: '000000' } },
        alignment: { horizontal: 'left', vertical: 'center' },
      },
    });
    merges.push({ s: { r, c: 5 }, e: { r, c: metaValueEndCol } });
  });

  // --- 3. TABLE HEADER BLOCK (Rows 11–14, 0-based 10..13) ---
  const baseHeaderStyle = (bgRgb?: string, fontRgb = '000000', bold = true, sz = 8.5) => ({
    font: { name: 'Arial', sz, bold, color: { rgb: fontRgb } },
    alignment: { horizontal: 'center', vertical: 'center', wrapText: true },
    border: THIN_BORDER,
    ...(bgRgb ? { fill: { fgColor: { rgb: bgRgb } } } : {}),
  });

  // Helper to apply border to every cell inside a merged region so Excel renders clean boxes
  const fillMergedRegion = (
    rStart: number,
    cStart: number,
    rEnd: number,
    cEnd: number,
    value: string,
    style: Record<string, unknown>
  ) => {
    for (let r = rStart; r <= rEnd; r++) {
      for (let c = cStart; c <= cEnd; c++) {
        setCell(r, c, {
          v: r === rStart && c === cStart ? value : '',
          t: 's',
          s: style,
        });
      }
    }
    if (rStart !== rEnd || cStart !== cEnd) {
      merges.push({ s: { r: rStart, c: cStart }, e: { r: rEnd, c: cEnd } });
    }
  };

  // Left fixed headers
  fillMergedRegion(HEADER_TOP_ROW, 0, HEADER_TOP_ROW + 3, 0, 'NO', baseHeaderStyle(undefined, '000000', false, 8.5));
  fillMergedRegion(HEADER_TOP_ROW, 1, HEADER_TOP_ROW + 3, 1, 'NAMA ATLET', baseHeaderStyle(undefined, '000000', false, 8.5));
  fillMergedRegion(HEADER_TOP_ROW, 2, HEADER_TOP_ROW + 3, 2, 'PA/\nPI', baseHeaderStyle(undefined, '000000', false, 8.5));
  fillMergedRegion(
    HEADER_TOP_ROW,
    3,
    HEADER_TOP_ROW + 3,
    3,
    'NAMA SEKOLAH / KLUB /\nPERKUMPULAN',
    baseHeaderStyle(undefined, '000000', false, 8.5)
  );

  // TANGGAL LAHIR -> TGL | BLN | THN
  fillMergedRegion(HEADER_TOP_ROW, 4, HEADER_TOP_ROW + 1, 6, 'TANGGAL LAHIR', baseHeaderStyle(undefined, '000000', false, 8.5));
  fillMergedRegion(HEADER_TOP_ROW + 2, 4, HEADER_TOP_ROW + 3, 4, 'TGL', baseHeaderStyle(undefined, '000000', false, 8.5));
  fillMergedRegion(HEADER_TOP_ROW + 2, 5, HEADER_TOP_ROW + 3, 5, 'BLN', baseHeaderStyle(undefined, '000000', false, 8.5));
  fillMergedRegion(HEADER_TOP_ROW + 2, 6, HEADER_TOP_ROW + 3, 6, 'THN', baseHeaderStyle(undefined, '000000', false, 8.5));

  // FASE/KELAS
  fillMergedRegion(HEADER_TOP_ROW, 7, HEADER_TOP_ROW + 3, 7, 'FASE/KELAS', baseHeaderStyle(undefined, '000000', false, 8.5));

  // Distance groups & individual event columns (strictly following Nomor Lomba)
  distanceGroups.forEach((group, gIdx) => {
    const palette = DISTANCE_PALETTES[gIdx % DISTANCE_PALETTES.length];

    // Row 11 (HEADER_TOP_ROW): JARAK XXM
    fillMergedRegion(
      HEADER_TOP_ROW,
      group.startCol,
      HEADER_TOP_ROW,
      group.endCol,
      `JARAK ${group.distance}M`,
      baseHeaderStyle(palette.groupBg, palette.groupFont, true, 8.5)
    );

    group.cols.forEach((colDef, offset) => {
      const c = group.startCol + offset;

      // Row 12 (HEADER_TOP_ROW + 1): Stroke Name
      setCell(HEADER_TOP_ROW + 1, c, {
        v: colDef.strokeLabel,
        t: 's',
        s: baseHeaderStyle(palette.strokeBg, '000000', false, 8),
      });

      // Row 13 (HEADER_TOP_ROW + 2): Distance e.g. 25M
      setCell(HEADER_TOP_ROW + 2, c, {
        v: `${colDef.distance}M`,
        t: 's',
        s: baseHeaderStyle(palette.distBg, '000000', false, 8),
      });

      // Row 14 (HEADER_TOP_ROW + 3): Allowed KU e.g. A,B,C,D,E,F,G,H,I
      setCell(HEADER_TOP_ROW + 3, c, {
        v: colDef.allowedKUs,
        t: 's',
        s: baseHeaderStyle(palette.kuBg, palette.kuFont, false, 7.5),
      });
    });
  });

  // Rightmost column: JUMLAH
  fillMergedRegion(HEADER_TOP_ROW, JUMLAH_COL, HEADER_TOP_ROW + 3, JUMLAH_COL, 'JUMLAH', baseHeaderStyle('FFC000', '000000', true, 8.5));

  // --- 4. DATA ENTRY ROWS (30 clean bordered rows with automatic COUNTA formula) ---
  const firstEventColLetter = colIndexToLetter(MATRIX_START_COL);
  const lastEventColLetter = colIndexToLetter(JUMLAH_COL - 1);
  const jumlahColLetter = colIndexToLetter(JUMLAH_COL);

  const cellTextStyle = {
    font: { name: 'Arial', sz: 9, color: { rgb: '000000' } },
    alignment: { horizontal: 'left', vertical: 'center' },
    border: THIN_BORDER,
  };
  const cellCenterStyle = {
    font: { name: 'Arial', sz: 9, color: { rgb: '000000' } },
    alignment: { horizontal: 'center', vertical: 'center' },
    border: THIN_BORDER,
  };

  for (let i = 0; i < DATA_ROW_COUNT; i++) {
    const r = DATA_START_ROW + i;
    const excelRowNum = r + 1;

    for (let c = 0; c < JUMLAH_COL; c++) {
      const isLeftAligned = c === 1 || c === 3;
      setCell(r, c, {
        v: '',
        t: 's',
        s: isLeftAligned ? cellTextStyle : cellCenterStyle,
      });
    }

    // JUMLAH formula counts marked event cells on that row when athlete name is filled
    setCell(r, JUMLAH_COL, {
      t: 'n',
      f: `IF(B${excelRowNum}="","",COUNTA(${firstEventColLetter}${excelRowNum}:${lastEventColLetter}${excelRowNum}))`,
      s: {
        font: { name: 'Arial', sz: 9, bold: true, color: { rgb: '000000' } },
        alignment: { horizontal: 'center', vertical: 'center' },
        border: THIN_BORDER,
      },
    });
  }

  // --- 5. FOOTER TOTAL ROW ---
  fillMergedRegion(FOOTER_ROW, 0, FOOTER_ROW, JUMLAH_COL - 1, 'TOTAL', {
    font: { name: 'Arial', sz: 9, bold: true, color: { rgb: '000000' } },
    alignment: { horizontal: 'center', vertical: 'center' },
    border: THIN_BORDER,
  });

  setCell(FOOTER_ROW, JUMLAH_COL, {
    t: 'n',
    v: 0,
    f: `SUM(${jumlahColLetter}${DATA_START_ROW + 1}:${jumlahColLetter}${DATA_START_ROW + DATA_ROW_COUNT})`,
    s: {
      font: { name: 'Arial', sz: 9, bold: true, color: { rgb: '000000' } },
      alignment: { horizontal: 'center', vertical: 'center' },
      border: THIN_BORDER,
    },
  });

  // Set Sheet Reference Range, Merges, Column Widths & Row Heights
  ws['!ref'] = XLSXStyle.utils.encode_range({
    s: { r: 0, c: 0 },
    e: { r: FOOTER_ROW, c: TOTAL_COLS - 1 },
  });
  ws['!merges'] = merges;

  const colWidths: XLSXStyle.ColInfo[] = [
    { wch: 4.5 },  // A: NO
    { wch: 28 },   // B: NAMA ATLET
    { wch: 5.5 },  // C: PA/PI
    { wch: 25 },   // D: NAMA SEKOLAH / KLUB
    { wch: 5 },    // E: TGL
    { wch: 5 },    // F: BLN
    { wch: 6.5 },  // G: THN
    { wch: 15 },   // H: FASE/KELAS
  ];
  for (let c = MATRIX_START_COL; c < JUMLAH_COL; c++) {
    colWidths.push({ wch: 10.5 });
  }
  colWidths.push({ wch: 9.5 }); // JUMLAH
  ws['!cols'] = colWidths;

  const rowHeights: XLSXStyle.RowInfo[] = [];
  rowHeights[0] = { hpt: 18 };
  rowHeights[1] = { hpt: 17 };
  rowHeights[2] = { hpt: 17 };
  rowHeights[3] = { hpt: 8 };
  for (let r = 4; r <= 8; r++) rowHeights[r] = { hpt: 16 };
  rowHeights[9] = { hpt: 8 };
  rowHeights[HEADER_TOP_ROW] = { hpt: 18 };
  rowHeights[HEADER_TOP_ROW + 1] = { hpt: 44 };
  rowHeights[HEADER_TOP_ROW + 2] = { hpt: 18 };
  rowHeights[HEADER_TOP_ROW + 3] = { hpt: 34 };
  for (let r = DATA_START_ROW; r <= FOOTER_ROW; r++) {
    rowHeights[r] = { hpt: 19 };
  }
  ws['!rows'] = rowHeights;

  // Build workbook with main form + helpful reference tabs
  const wb = XLSXStyle.utils.book_new();
  XLSXStyle.utils.book_append_sheet(wb, ws, 'Formulir_Pendaftaran');

  // Sheet 2: Panduan_Pengisian
  const guideRows = [
    ['PANDUAN PENGISIAN FORMULIR PENDAFTARAN ATLET'],
    [''],
    ['Bagian', 'Cara Pengisian'],
    ['Identitas Klub / Sekolah (Baris 5-9)', 'Isi Nama Sekolah/Klub, Daerah, Pembimbing, No. WhatsApp, dan Email. Jika kolom klub di tabel atlet dikosongkan, sistem otomatis memakai nama klub di bagian atas ini.'],
    ['PA / PI', 'Isi "PA" (atau L / Putra) untuk Putra, dan "PI" (atau P / Putri) untuk Putri.'],
    ['TANGGAL LAHIR (TGL / BLN / THN)', 'Isi terpisah di masing-masing kolom. Contoh: TGL = 15, BLN = 8 (atau Agustus), THN = 2016.'],
    ['FASE / KELAS', 'Opsional, boleh diisi kelas sekolah (misal: Kelas 4 / Fase B) atau dikosongkan.'],
    ['Kolom Nomor Lomba (Otomatis sesuai daftar lomba kejuaraan)', 'Isi angka "1" atau tanda "X" / "✓" pada gaya & jarak yang diikuti atlet. Anda juga BOLEH langsung menuliskan Seed Time (contoh: 00:24.50 atau 24.50) di sel tersebut!'],
    ['JUMLAH & TOTAL', 'Terisi otomatis oleh rumus Excel, tidak perlu diubah manual.'],
    [''],
    ['DAFTAR KELOMPOK USIA (KU) RESMI KEJUARAAN (Cutoff: ' + championship.cutoffDate + ')'],
    ['Kode KU', 'Nama / Huruf KU', 'Rentang Usia'],
    ...customAgeGroups
      .filter(ag => ag.isActive)
      .map(ag => [
        ag.code,
        ag.label || ag.name,
        ag.maxAge >= 90 ? `${ag.minAge}+ Tahun` : ag.minAge === ag.maxAge ? `${ag.minAge} Tahun` : `${ag.minAge} - ${ag.maxAge} Tahun`,
      ]),
  ];
  const wsGuide = XLSXStyle.utils.aoa_to_sheet(guideRows);
  wsGuide['!cols'] = [{ wch: 42 }, { wch: 80 }, { wch: 24 }];
  XLSXStyle.utils.book_append_sheet(wb, wsGuide, 'Panduan_Pengisian');

  // Sheet 3: Daftar_Nomor_Lomba
  if (events.length > 0) {
    const evRows = [
      ['No. Lomba', 'Nama Nomor Acara', 'Jarak', 'Gaya Renang', 'Gender', 'Kelompok Usia (KU)', 'Sesi'],
      ...events
        .slice()
        .sort((a, b) => a.eventNumber - b.eventNumber)
        .map(e => [
          e.eventNumber,
          e.title,
          `${e.distance}m`,
          extractMatrixStrokeLabel(e, getStrokeLabel),
          e.gender === 'MALE' ? 'Putra (PA)' : e.gender === 'FEMALE' ? 'Putri (PI)' : 'Campuran',
          getEventAgeGroupsLabel(e),
          `Sesi ${e.session}`,
        ]),
    ];
    const wsEvents = XLSXStyle.utils.aoa_to_sheet(evRows);
    wsEvents['!cols'] = [{ wch: 11 }, { wch: 42 }, { wch: 9 }, { wch: 24 }, { wch: 13 }, { wch: 24 }, { wch: 10 }];
    XLSXStyle.utils.book_append_sheet(wb, wsEvents, 'Daftar_Nomor_Lomba');
  }

  // Sheet 4: Daftar_Klub (if any exist)
  if (clubs.length > 0) {
    const clubRows = [
      ['Kode Klub', 'Nama Sekolah / Klub / Perkumpulan', 'Daerah / Kota', 'Pembimbing / Pelatih', 'No. WhatsApp'],
      ...clubs.map(c => [c.code, c.name, c.city || '-', c.coach || '-', c.contactNumber || '-']),
    ];
    const wsClubs = XLSXStyle.utils.aoa_to_sheet(clubRows);
    wsClubs['!cols'] = [{ wch: 14 }, { wch: 34 }, { wch: 18 }, { wch: 22 }, { wch: 18 }];
    XLSXStyle.utils.book_append_sheet(wb, wsClubs, 'Daftar_Klub');
  }

  const safeName = (championship.name || 'Kejuaraan').replace(/[^a-zA-Z0-9]/g, '_').slice(0, 40);
  XLSXStyle.writeFile(wb, `Formulir_Pendaftaran_${safeName}.xlsx`);
}

/**
 * Remove standard and invisible Unicode whitespace characters (NBSP, zero-width spaces, BOM, etc.)
 */
function stripInvisibleChars(str: string): string {
  return str
    .replace(/[\u00A0\u1680\u180E\u2000-\u200F\u2028-\u202F\u205F\u2060\u3000\uFEFF]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Returns true if a normalized text string represents a zero time (e.g., 00:00, 0:00.00, 00:00:00)
 */
function isZeroTimeText(str: string): boolean {
  const s = str.replace(',', '.').trim();
  return /^0{1,2}:00(?::00)?(?:[.:]0+)?$/.test(s) || /^0+(?:\.0+)?$/.test(s);
}

/**
 * Formats total seconds into MM:SS.ss
 */
function formatSecondsToSeedTime(totalSeconds: number): string | null {
  if (!isFinite(totalSeconds) || totalSeconds <= 0) return null;
  const totalCs = Math.round(totalSeconds * 100);
  if (totalCs <= 0) return null;
  const mins = Math.floor(totalCs / 6000);
  const secs = Math.floor((totalCs % 6000) / 100);
  const cs = totalCs % 100;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
}

/**
 * Parse a cell value or XLSX CellObject in an event matrix column.
 * Returns null if unmarked/blank/zero/placeholder/error, or normalized seedTime string ("00:00.00" for NT or "MM:SS.ss").
 */
function parseMatrixEventMark(raw: unknown, cell?: XLSX.CellObject): string | null {
  // Ignore blank cells and Excel error cells (#N/A, #VALUE!, #REF!, etc.)
  if (cell) {
    if (cell.t === 'z' || cell.t === 'e') return null;
    if (cell.t === 'b') return cell.v === true ? '00:00.00' : null;
    if (cell.t === 'd') return null;
  }

  // Handle numeric Excel cells carefully (including Excel time serial fractions like 00:50.21)
  if (cell && cell.t === 'n' && typeof cell.v === 'number') {
    const num = cell.v;
    if (!isFinite(num) || num <= 0) return null;

    // Standard checkbox number "1" means register with NT
    if (Math.abs(num - 1) < 1e-9) {
      return '00:00.00';
    }

    // Check formatted text if available (e.g., "00:50.21" or "0:00:00")
    const formatted = cell.w ? stripInvisibleChars(String(cell.w)) : '';
    if (formatted) {
      if (isZeroTimeText(formatted)) return null;
      const fromFormatted = parseSeedTimeString(formatted);
      if (fromFormatted) return fromFormatted;
    }

    // Fractional Excel day serial (0 < num < 1) stored as Excel time format
    if (num > 0 && num < 1) {
      // Only treat as time if formatted with ':' or clearly a sub-10-minute swim time (> 1s)
      const totalSeconds = num * 86400;
      if ((formatted && formatted.includes(':')) || (totalSeconds >= 5 && totalSeconds <= 1800)) {
        return formatSecondsToSeedTime(totalSeconds);
      }
      return null;
    }

    // Positive numeric seconds entered directly (e.g. 36.22 or 50.2)
    if (num >= 5 && num <= 1800) {
      return formatSecondsToSeedTime(num);
    }

    return null;
  }

  const candidateRaw = cell && cell.v !== undefined ? cell.v : raw;
  if (candidateRaw === null || candidateRaw === undefined || candidateRaw === false) return null;
  if (candidateRaw === true) return '00:00.00';

  if (typeof candidateRaw === 'number') {
    if (!isFinite(candidateRaw) || candidateRaw <= 0) return null;
    if (Math.abs(candidateRaw - 1) < 1e-9) return '00:00.00';
    if (candidateRaw > 0 && candidateRaw < 1) {
      const totalSeconds = candidateRaw * 86400;
      return totalSeconds >= 5 && totalSeconds <= 1800 ? formatSecondsToSeedTime(totalSeconds) : null;
    }
    return candidateRaw >= 5 && candidateRaw <= 1800 ? formatSecondsToSeedTime(candidateRaw) : null;
  }

  const str = stripInvisibleChars(String(candidateRaw));
  if (!str) return null;

  const lower = str.toLowerCase();

  // Reject dashes, punctuation placeholders, and negative/empty markers
  if (/^[-–—−_./\\~?:;,|()]+$/.test(str)) return null;
  if (isZeroTimeText(str)) return null;
  if (
    /^(0|no|n|tidak|tdk|bukan|batal|kosong|none|null|nil|n\/a|na|n\.a\.?|false|skip|tbd|off|tidak ikut|tidak ada|#n\/a|#value!|#ref!|#div\/0!|#name\?|#num!)$/.test(
      lower
    )
  ) {
    return null;
  }

  // Try parsing valid seed time strings
  const parsedTime = parseSeedTimeString(str);
  if (parsedTime) return parsedTime;

  // Accept ONLY explicit registration marks for NT (00:00.00)
  const explicitMarkRegex = /^(1|x+|✓|✔|☑|√|v|y|ya|yes|ikut|ok|ada|daftar|hadir|nt|n\.t\.?|no\s*time|notime|●|•|\*|p|i)$/i;
  if (explicitMarkRegex.test(str)) {
    return '00:00.00';
  }

  return null;
}

function parseSeedTimeString(str: string): string | null {
  const normalized = stripInvisibleChars(str).replace(',', '.');
  if (!normalized || isZeroTimeText(normalized)) return null;

  // Format: MM:SS.ss or M:SS.s
  const mmssCs = normalized.match(/^(\d{1,2}):(\d{2})\.(\d{1,2})$/);
  if (mmssCs) {
    const mins = parseInt(mmssCs[1], 10);
    const secs = parseInt(mmssCs[2], 10);
    const cs = parseInt(mmssCs[3].padEnd(2, '0'), 10);
    if (mins === 0 && secs === 0 && cs === 0) return null;
    if (secs >= 60) return null;
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
  }

  // Format: HH:MM:SS.ss or 00:50:21 (Indonesian Excel entry for MM:SS.cs)
  const hms = normalized.match(/^(\d{1,2}):(\d{2}):(\d{1,2})(?:\.(\d{1,2}))?$/);
  if (hms) {
    const a = parseInt(hms[1], 10);
    const b = parseInt(hms[2], 10);
    const c = parseInt(hms[3], 10);
    const frac = hms[4] ? parseInt(hms[4].padEnd(2, '0'), 10) : null;
    if (a === 0 && b === 0 && c === 0 && !frac) return null;
    // If fractional centiseconds provided (HH:MM:SS.ss)
    if (frac !== null && a === 0 && b < 60 && c < 60) {
      return `${String(b).padStart(2, '0')}:${String(c).padStart(2, '0')}.${String(frac).padStart(2, '0')}`;
    }
    // If formatted as 00:50:21 (a===0 and c is centiseconds) treat as MM:SS.cs
    if (a === 0 && b > 0 && b < 60) {
      return `00:${String(b).padStart(2, '0')}.${String(c).padStart(2, '0')}`;
    }
    if (b < 60 && c < 60) {
      const totalMins = a * 60 + b;
      return `${String(totalMins).padStart(2, '0')}:${String(c).padStart(2, '0')}.00`;
    }
    return null;
  }

  // Format: MM:SS (e.g. 0:50 or 1:05)
  const mmss = normalized.match(/^(\d{1,2}):(\d{2})$/);
  if (mmss) {
    const mins = parseInt(mmss[1], 10);
    const secs = parseInt(mmss[2], 10);
    if (mins === 0 && secs === 0) return null;
    if (secs >= 60) return null;
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.00`;
  }

  // Format: SS.ss or SS.s (e.g. 36.22 or 50.2)
  const ssCs = normalized.match(/^(\d{1,2})\.(\d{1,2})$/);
  if (ssCs) {
    const val = parseFloat(normalized);
    if (!isFinite(val) || val <= 0) return null;
    if (Math.abs(val - 1) < 1e-9) return '00:00.00';
    if (val < 5) return null;
    const secs = parseInt(ssCs[1], 10);
    const cs = parseInt(ssCs[2].padEnd(2, '0'), 10);
    return formatSecondsToSeedTime(secs + cs / 100);
  }

  return null;
}

/**
 * Returns true if a header cell text clearly belongs to metadata/summary columns rather than a swim event
 */
function isNonEventHeaderText(text: string): boolean {
  const u = stripInvisibleChars(text).toUpperCase();
  if (!u) return true;
  if (
    /^(NO|NO\.|NAMA|NAMA ATLET|NAMA PESERTA|NAMA PERENANG|PA\s*\/?\s*PI|JK|GENDER|JENIS KELAMIN|TGL|BLN|THN|TANGGAL|TANGGAL LAHIR|FASE|KELAS|FASE\s*\/\s*KELAS|KELAS\s*\/\s*FASE|JUMLAH|TOTAL|SUBTOTAL|KU|KELOMPOK USIA|KELOMPOK UMUR|UMUR|USIA|KETERANGAN|CATATAN|BIAYA|HARGA|WA|NO\.?\s*WA|WHATSAPP|EMAIL|HP|TELP|NO\.?\s*HP|DAERAH|KOTA|KLUB|CLUB|SEKOLAH|PERKUMPULAN)$/.test(
      u
    )
  ) {
    return true;
  }
  if (/^JARAK\s*\d*\s*M?$/.test(u) || /^\d+\s*M$/.test(u)) return true;
  return false;
}

/**
 * Normalize event gender string from any source (app, Firestore, spreadsheet import)
 */
function normalizeEventGender(raw?: string | null): 'MALE' | 'FEMALE' | 'MIXED' {
  const u = stripInvisibleChars(String(raw || '')).toUpperCase();
  if (u === 'MIXED' || u.includes('CAMPUR') || u.includes('MIX')) return 'MIXED';
  if (u === 'FEMALE' || u === 'PUTRI' || u === 'PI' || u === 'P' || u.includes('PEREMPUAN') || u.includes('WANITA')) {
    return 'FEMALE';
  }
  return 'MALE';
}

const KU_LETTERS_ORDER = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I'];

function expandKULetterRange(startLetter: string, endLetter: string): string[] {
  const i1 = KU_LETTERS_ORDER.indexOf(startLetter.toUpperCase());
  const i2 = KU_LETTERS_ORDER.indexOf(endLetter.toUpperCase());
  if (i1 === -1 || i2 === -1) return [];
  const [lo, hi] = i1 <= i2 ? [i1, i2] : [i2, i1];
  return KU_LETTERS_ORDER.slice(lo, hi + 1);
}

/**
 * Extract KU letters, open flag, and explicit age ranges from an event title or ageGroup string
 * e.g. "50 M GAYA DADA PUTRA KU F,G,H,I" -> letters: {F,G,H,I}
 *      "50 M GAYA BEBAS PUTRA E-I" -> letters: {E,F,G,H,I}
 *      "50 M GAYA BEBAS PUTRA 14+" -> ageRanges: [[14,99]]
 */
function extractKUInfoFromText(text?: string | null): {
  letters: Set<string>;
  ageRanges: Array<[number, number]>;
  isOpen: boolean;
} {
  const letters = new Set<string>();
  const ageRanges: Array<[number, number]> = [];
  const raw = stripInvisibleChars(String(text || '')).toUpperCase();
  if (!raw) return { letters, ageRanges, isOpen: false };

  const isOpen = /\b(OPEN|TERBUKA|SEMUA\s+USIA|ALL\s+AGES?)\b/.test(raw);

  // Explicit range after KU / KAT / KATEGORI or standalone comma-separated letter lists
  const kuSectionMatches = raw.matchAll(
    /(?:\bKU\b|\bKAT\.?|\bKATEGORI\b)\s*[:.]?\s*([A-I](?:\s*(?:[-–—,/&+]|S\/D)\s*[A-I])*)/g
  );
  for (const m of kuSectionMatches) {
    const seg = m[1];
    const rangeM = seg.match(/^([A-I])\s*(?:[-–—]|S\/D)\s*([A-I])$/);
    if (rangeM) {
      expandKULetterRange(rangeM[1], rangeM[2]).forEach(l => letters.add(l));
    } else {
      seg.split(/[\s,/&+]+/).forEach(tok => {
        if (/^[A-I]$/.test(tok)) letters.add(tok);
      });
    }
  }

  // Standalone comma / ampersand / slash / "dan" separated KU sequences anywhere in title, e.g. "E, F, G, H, I"
  const listMatches = raw.matchAll(/\b([A-I](?:\s*(?:,|&|\/|\bDAN\b)\s*[A-I])+)\b/g);
  for (const m of listMatches) {
    m[1].split(/[,&/]|\bDAN\b/).forEach(tok => {
      const t = tok.trim();
      if (/^[A-I]$/.test(t)) letters.add(t);
    });
  }

  // Standalone hyphen letter range like "F-I" or "G-I" (excluding common words)
  const hyphenMatches = raw.matchAll(/(?:^|[\s(,])([A-I])\s*[-–—]\s*([A-I])(?=$|[\s),])/g);
  for (const m of hyphenMatches) {
    expandKULetterRange(m[1], m[2]).forEach(l => letters.add(l));
  }

  // Explicit age ranges like "14+", "≥14", "14-15", "12 - 18"
  const plusMatches = raw.matchAll(/(?:≥|>=|USIA\s*)?(\d{1,2})\s*(?:\+|KE\s*ATAS|ABOVE)/g);
  for (const m of plusMatches) {
    const min = parseInt(m[1], 10);
    if (!isNaN(min) && min >= 0 && min <= 99) ageRanges.push([min, 99]);
  }
  const underMatches = raw.matchAll(/(?:≤|<=|<)\s*(\d{1,2})/g);
  for (const m of underMatches) {
    const max = parseInt(m[1], 10);
    if (!isNaN(max) && max >= 0 && max <= 99) ageRanges.push([0, max]);
  }
  const betweenMatches = raw.matchAll(/\b(\d{1,2})\s*[-–—]\s*(\d{1,2})\s*(?:THN|TAHUN)?\b/g);
  for (const m of betweenMatches) {
    const a = parseInt(m[1], 10);
    const b = parseInt(m[2], 10);
    if (!isNaN(a) && !isNaN(b) && a <= 25 && b <= 99 && a <= b) ageRanges.push([a, b]);
  }

  return { letters, ageRanges, isOpen };
}

/**
 * Evaluate whether a SwimEvent matches an athlete's age / KU (checking codes, customAgeGroups, standard AGE_GROUPS, and title)
 */
function checkEventKUMatch(
  ev: SwimEvent,
  athleteAge: number,
  athleteAgeGroupCode: string,
  kuLetter: string,
  customAgeGroups: CustomAgeGroupConfig[]
): { matchType: 'EXACT' | 'OPEN' | 'NONE'; availableLabel: string } {
  const evCodes = getEventAgeGroupCodes(ev);
  const titleInfo = extractKUInfoFromText(ev.title);
  const normalizedKULetter = kuLetter.toUpperCase().trim();

  const evLetters = new Set<string>();
  const evCompactLabels = new Set<string>();

  let isOpenEvent = evCodes.length === 0 || titleInfo.isOpen;
  let matchesAgeOrCode = false;

  evCodes.forEach(rawCode => {
    const code = stripInvisibleChars(rawCode).toUpperCase();
    if (!code) return;
    if (code === 'OPEN' || code.includes('TERBUKA') || code.includes('SEMUA')) {
      isOpenEvent = true;
      return;
    }

    if (code === athleteAgeGroupCode.toUpperCase()) {
      matchesAgeOrCode = true;
    }

    // Check letter / compact label
    const letter = getCategoryLetter(code);
    if (letter && letter !== '-') evLetters.add(letter.toUpperCase());
    if (/^[A-I]$/.test(code)) evLetters.add(code);

    const compact = formatCompactKULabel(code, customAgeGroups).toUpperCase();
    if (compact && compact !== '-') evCompactLabels.add(compact);

    // Check customAgeGroups min/max
    const customAg = customAgeGroups.find(a => a.code.toUpperCase() === code || a.name.toUpperCase() === code);
    if (customAg && athleteAge >= customAg.minAge && athleteAge <= customAg.maxAge) {
      matchesAgeOrCode = true;
    }

    // Check built-in standard AGE_GROUPS min/max (covers AGE_14_ABOVE, AGE_14, KU_II, SENIOR, etc.)
    const stdAg = AGE_GROUPS.find(a => a.code.toUpperCase() === code);
    if (stdAg && athleteAge >= stdAg.minAge && athleteAge <= stdAg.maxAge) {
      matchesAgeOrCode = true;
    }

    // Check range / letter list inside code string itself (e.g. "F-I" or "F,G,H,I")
    const codeInfo = extractKUInfoFromText(code);
    if (codeInfo.isOpen) isOpenEvent = true;
    codeInfo.letters.forEach(l => evLetters.add(l));
    codeInfo.ageRanges.forEach(([min, max]) => {
      if (athleteAge >= min && athleteAge <= max) matchesAgeOrCode = true;
    });
  });

  // Also check KU letters and age ranges embedded inside event title
  titleInfo.letters.forEach(l => evLetters.add(l));
  titleInfo.ageRanges.forEach(([min, max]) => {
    if (athleteAge >= min && athleteAge <= max) matchesAgeOrCode = true;
  });

  if (
    matchesAgeOrCode ||
    (normalizedKULetter && normalizedKULetter !== '-' && evLetters.has(normalizedKULetter)) ||
    (normalizedKULetter && normalizedKULetter !== '-' && evCompactLabels.has(normalizedKULetter))
  ) {
    return { matchType: 'EXACT', availableLabel: '' };
  }

  if (isOpenEvent) {
    return { matchType: 'OPEN', availableLabel: 'Terbuka' };
  }

  const labelTokens = Array.from(evLetters).sort();
  const fallbackLabel =
    labelTokens.length > 0
      ? labelTokens.join(', ')
      : evCodes.map(c => formatCompactKULabel(c, customAgeGroups)).filter(Boolean).join(', ') || '-';
  return { matchType: 'NONE', availableLabel: fallbackLabel };
}

/**
 * Match a matrix column (distance + strokeLabel) with an athlete's gender, age & KU against active championship events,
 * returning both the matched event (if any) and diagnostic info explaining why a marked cell didn't match.
 */
function findMatchingEventWithDiagnostic(
  events: SwimEvent[],
  distance: number,
  strokeLabel: string,
  gender: 'MALE' | 'FEMALE',
  athleteAge: number,
  athleteAgeGroupCode: string,
  kuLetter: string,
  getStrokeLabel: (code: string) => string,
  customAgeGroups: CustomAgeGroupConfig[] = []
): { matched?: SwimEvent; reason?: string; suggestedEventNumbers: number[] } {
  const colNorm = normalizeStrokeText(strokeLabel);
  const colSig = getStrokeSignature(colNorm);

  const labelDisplay = `${distance > 0 ? `${distance}M ` : ''}${colNorm}`;

  // Helper to check if an event matches distance + stroke (ignoring gender & KU for diagnostics)
  const matchesDistanceAndStroke = (ev: SwimEvent): { ok: boolean; exactLabel: boolean } => {
    const evDist = Number(ev.distance);
    if (distance > 0 && evDist !== distance) return { ok: false, exactLabel: false };

    const evMatrixLabel = extractMatrixStrokeLabel(ev, getStrokeLabel);
    const evBaseStrokeNorm = normalizeStrokeText(getStrokeLabel(ev.stroke));
    const evStrokeText = `${getStrokeLabel(ev.stroke)} ${ev.title}`;
    const evSig = getStrokeSignature(evMatrixLabel || evStrokeText);

    const exactMatrixLabelMatch = evMatrixLabel === colNorm;
    const strokeMatches =
      exactMatrixLabelMatch ||
      (colSig.baseStroke !== 'OTHER' && colSig.baseStroke === evSig.baseStroke) ||
      (colNorm.length >= 4 && evBaseStrokeNorm.length >= 4 && colNorm.includes(evBaseStrokeNorm));

    if (!strokeMatches) return { ok: false, exactLabel: false };

    if (!exactMatrixLabelMatch) {
      if (colSig.isPapan !== evSig.isPapan) return { ok: false, exactLabel: false };
      if (colSig.isFins !== evSig.isFins) return { ok: false, exactLabel: false };
    }

    return { ok: true, exactLabel: exactMatrixLabelMatch };
  };

  // All events matching distance + stroke (any gender)
  const sameStrokeEvents = events
    .map(ev => ({ ev, check: matchesDistanceAndStroke(ev) }))
    .filter(item => item.check.ok);

  if (sameStrokeEvents.length === 0) {
    return {
      reason: `Tidak ada nomor ${labelDisplay} di menu Nomor Lomba`,
      suggestedEventNumbers: [],
    };
  }

  // Filter by gender compatibility
  const genderMatched = sameStrokeEvents.filter(({ ev }) => {
    const evGender = normalizeEventGender(ev.gender);
    return evGender === 'MIXED' || evGender === gender;
  });

  if (genderMatched.length === 0) {
    const genderLabel = gender === 'MALE' ? 'Putra (PA)' : 'Putri (PI)';
    const otherNums = sameStrokeEvents.map(({ ev }) => `#${ev.eventNumber}`).join(', ');
    return {
      reason: `Tidak ada nomor ${labelDisplay} untuk ${genderLabel} (yang ada: ${otherNums})`,
      suggestedEventNumbers: [],
    };
  }

  // Score gender-compatible candidates by stroke precision + KU match
  let bestEvent: SwimEvent | undefined;
  let bestScore = -1;
  const kuMismatchInfo: string[] = [];

  for (const { ev, check } of genderMatched) {
    const kuCheck = checkEventKUMatch(ev, athleteAge, athleteAgeGroupCode, kuLetter, customAgeGroups);
    let score = check.exactLabel ? 25 : 10;

    if (kuCheck.matchType === 'EXACT') {
      score += 20;
    } else if (kuCheck.matchType === 'OPEN') {
      score += 10;
    } else {
      kuMismatchInfo.push(`#${ev.eventNumber} (KU: ${kuCheck.availableLabel})`);
      score -= 25;
    }

    if (score > bestScore) {
      bestScore = score;
      bestEvent = ev;
    }
  }

  if (bestScore > 0 && bestEvent) {
    return { matched: bestEvent, suggestedEventNumbers: [] };
  }

  const otherGenderMatchingKU = sameStrokeEvents
    .filter(({ ev }) => {
      const evGender = normalizeEventGender(ev.gender);
      if (evGender === 'MIXED' || evGender === gender) return false;
      const kuCheck = checkEventKUMatch(ev, athleteAge, athleteAgeGroupCode, kuLetter, customAgeGroups);
      return kuCheck.matchType === 'EXACT';
    })
    .map(({ ev }) => `#${ev.eventNumber} (${normalizeEventGender(ev.gender) === 'MALE' ? 'PA' : 'PI'})`);

  const hint =
    otherGenderMatchingKU.length > 0
      ? ` — Cek nomor gender lain yang cocok KU: ${otherGenderMatchingKU.join(', ')}`
      : '';

  const suggested = genderMatched.map(({ ev }) => ev.eventNumber);
  return {
    reason: `KU ${kuLetter || athleteAgeGroupCode} (${athleteAge} thn) tidak termasuk di ${kuMismatchInfo.join(', ')}${hint}`,
    suggestedEventNumbers: suggested,
  };
}

/**
 * Generates a short club code from a school/club name
 */
function makeClubCodeFromName(name: string): string {
  const clean = (name || '').trim();
  if (!clean) return 'IND';
  const words = clean
    .replace(/[^a-zA-Z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(
      w =>
        w.length > 0 &&
        !['SD', 'SDN', 'SMP', 'SMA', 'SC', 'SWIMMING', 'CLUB', 'AQUATIC', 'PERKUMPULAN', 'SEKOLAH'].includes(
          w.toUpperCase()
        )
    );
  if (words.length >= 2) {
    return words.slice(0, 3).map(w => w[0]).join('').toUpperCase() + words[0].slice(1, 3).toUpperCase();
  }
  return clean.replace(/[^a-zA-Z0-9]/g, '').slice(0, 6).toUpperCase() || 'IND';
}

/**
 * Parses an Excel worksheet in the Matrix Registration Form layout (like Formulir Pendaftaran).
 * Returns `{ isMatrixFormat: false }` if the worksheet does not match the matrix layout so legacy flat parsing can run.
 */
export function parseMatrixRegistrationSheet(
  worksheet: XLSX.WorkSheet,
  events: SwimEvent[],
  cutoffDate: string,
  getStrokeLabel: (code: string) => string,
  customAgeGroups: CustomAgeGroupConfig[] = []
): MatrixParseResult {
  // Anchor sheet range at A1 so rawGrid[r][c], grid[r][c], and worksheet['!merges'] ALWAYS share identical coordinates
  const sheetRef = worksheet['!ref'];
  const decodedRange = sheetRef ? XLSX.utils.decode_range(sheetRef) : { s: { r: 0, c: 0 }, e: { r: 0, c: 0 } };
  const normalizedRange: XLSX.Range = {
    s: { r: 0, c: 0 },
    e: { r: decodedRange.e.r, c: decodedRange.e.c },
  };
  const rawGrid = XLSX.utils.sheet_to_json<unknown[]>(worksheet, {
    header: 1,
    defval: '',
    raw: true,
    range: normalizedRange,
  });
  if (!rawGrid || rawGrid.length < 5) {
    return {
      isMatrixFormat: false,
      metadata: { clubName: '', city: '', coach: '', whatsapp: '', email: '' },
      athletes: [],
    };
  }

  // Expand merged cells into a virtual grid for header detection (especially JARAK 25M / JARAK 50M)
  const maxCols = rawGrid.reduce((m, row) => Math.max(m, row.length), 0);
  const grid: string[][] = rawGrid.map(row => {
    const out: string[] = [];
    for (let c = 0; c < maxCols; c++) {
      out.push(row[c] !== undefined && row[c] !== null ? stripInvisibleChars(String(row[c])) : '');
    }
    return out;
  });

  const merges = worksheet['!merges'] || [];
  merges.forEach(merge => {
    const topVal = grid[merge.s.r]?.[merge.s.c] || '';
    if (!topVal) return;
    for (let r = merge.s.r; r <= merge.e.r; r++) {
      for (let c = merge.s.c; c <= merge.e.c; c++) {
        if (grid[r] && !grid[r][c]) {
          grid[r][c] = topVal;
        }
      }
    }
  });

  // Detect the top header row containing "NAMA ATLET" and either "TANGGAL LAHIR" or "JARAK"
  let headerTopRow = -1;
  let colNo = 0;
  let colName = -1;
  let colGender = -1;
  let colClub = -1;
  let colTgl = -1;
  let colBln = -1;
  let colThn = -1;
  let colFase = -1;
  let colJumlah = -1;

  for (let r = 0; r < Math.min(25, grid.length); r++) {
    const row = grid[r];
    const nameIdx = row.findIndex(cell => {
      const u = cell.toUpperCase().replace(/\s+/g, ' ');
      return u === 'NAMA ATLET' || u === 'NAMA PESERTA' || u === 'NAMA PERENANG';
    });
    if (nameIdx !== -1) {
      // Confirm matrix indicators exist in this row or the next 3 rows (JARAK or TGL/BLN/THN)
      const bandText = grid
        .slice(r, Math.min(r + 4, grid.length))
        .flat()
        .join(' ')
        .toUpperCase();
      if (bandText.includes('JARAK') || (bandText.includes('TGL') && bandText.includes('BLN') && bandText.includes('THN'))) {
        headerTopRow = r;
        colName = nameIdx;
        break;
      }
    }
  }

  if (headerTopRow === -1) {
    return {
      isMatrixFormat: false,
      metadata: { clubName: '', city: '', coach: '', whatsapp: '', email: '' },
      athletes: [],
    };
  }

  // Extract metadata block from rows above headerTopRow (handles both standalone ":" cell AND ": Value" in one cell)
  const metadata: MatrixClubMetadata = { clubName: '', city: '', coach: '', whatsapp: '', email: '' };
  for (let r = 0; r < headerTopRow; r++) {
    const rawRow = rawGrid[r] || [];
    const labelCol = rawRow.findIndex(cell => String(cell ?? '').trim().length > 0);
    if (labelCol === -1) continue;
    const labelCell = String(rawRow[labelCol] ?? '').trim().toUpperCase();

    let value = '';
    // Case 1: Standalone ":" cell after labelCol
    const colonIdx = rawRow.findIndex((cell, idx) => idx > labelCol && String(cell ?? '').trim() === ':');
    if (colonIdx !== -1) {
      for (let c = colonIdx + 1; c < rawRow.length; c++) {
        const txt = String(rawRow[c] ?? '').trim();
        if (txt) {
          value = txt.replace(/^:\s*/, '').trim();
          break;
        }
      }
    } else {
      // Case 2: Value cell after labelCol starting with ":" (e.g. ": Lembang swimming Club" or ":Lembang")
      const prefixedIdx = rawRow.findIndex(
        (cell, idx) => idx > labelCol && String(cell ?? '').trim().startsWith(':')
      );
      if (prefixedIdx !== -1) {
        value = String(rawRow[prefixedIdx] ?? '')
          .trim()
          .replace(/^:\s*/, '')
          .trim();
      } else {
        // Case 3: Inline ":" inside labelCell or plain value in later column
        const splitColon = String(rawRow[labelCol] ?? '').split(':');
        if (splitColon.length > 1 && splitColon.slice(1).join(':').trim()) {
          value = splitColon.slice(1).join(':').trim();
        } else {
          for (let c = labelCol + 1; c < rawRow.length; c++) {
            const txt = String(rawRow[c] ?? '').trim();
            if (txt && txt !== ':') {
              value = txt.replace(/^:\s*/, '').trim();
              break;
            }
          }
        }
      }
    }

    if (labelCell.includes('NAMA SEKOLAH') || labelCell.includes('KLUB') || labelCell.includes('PERKUMPULAN')) {
      metadata.clubName = value;
    } else if (labelCell.includes('DAERAH') || labelCell.includes('KOTA')) {
      metadata.city = value;
    } else if (labelCell.includes('PEMBIMBING') || labelCell.includes('PELATIH') || labelCell.includes('COACH')) {
      metadata.coach = value;
    } else if (labelCell.includes('WHATSAPP') || labelCell.includes('WA') || labelCell.includes('HP') || labelCell.includes('TELP')) {
      metadata.whatsapp = value;
    } else if (labelCell.includes('EMAIL')) {
      metadata.email = value;
    }
  }

  // Determine how many header rows the table has (typically 4 rows: 0=JARAK, 1=STROKE, 2=25M, 3=A,B,C)
  let headerRowCount = 4;
  const headerBand = grid.slice(headerTopRow, Math.min(headerTopRow + 4, grid.length));

  let colKu = -1;
  for (let c = 0; c < maxCols; c++) {
    const colCells = headerBand.map(r => (r[c] || '').toUpperCase().replace(/\s+/g, ' ').trim());
    const joined = colCells.join(' ');
    if (colCells[0] === 'NO') colNo = c;
    if (joined.includes('PA') && joined.includes('PI')) colGender = c;
    if (joined.includes('NAMA SEKOLAH') || joined.includes('KLUB') || joined.includes('PERKUMPULAN')) colClub = c;
    if (colCells.some(v => v === 'TGL')) colTgl = c;
    if (colCells.some(v => v === 'BLN')) colBln = c;
    if (colCells.some(v => v === 'THN')) colThn = c;
    if (joined.includes('FASE') || joined.includes('KELAS')) colFase = c;
    if (colCells.some(v => v === 'KU' || v === 'KELOMPOK UMUR' || v === 'KELOMPOK USIA')) colKu = c;
    if (colCells[0] === 'JUMLAH' || colCells.some(v => v === 'JUMLAH')) colJumlah = c;
  }

  const eventCols: { colIdx: number; distance: number; strokeLabel: string; allowedKUs: string }[] = [];
  const startEventCol = Math.max(colKu, colFase, colThn, colClub, colGender, colName) + 1;
  const endEventCol = colJumlah !== -1 ? colJumlah : maxCols;

  for (let c = startEventCol; c < endEventCol; c++) {
    const r0 = headerBand[0]?.[c] || '';
    const r1 = headerBand[1]?.[c] || '';
    const r2 = headerBand[2]?.[c] || '';
    const r3 = headerBand[3]?.[c] || '';

    const r0Upper = stripInvisibleChars(r0).toUpperCase();
    if (r0Upper === 'JUMLAH' || r0Upper === 'TOTAL' || r0Upper === 'KETERANGAN' || r0Upper === 'CATATAN') {
      break;
    }

    // Stroke name is typically in r1 (or r0 only for 2-row headers where r0 is not a JARAK banner or non-event header)
    const rawStrokeCandidate = r1 && !isNonEventHeaderText(r1) ? r1 : !isNonEventHeaderText(r0) ? r0 : '';
    const strokeLabel = normalizeStrokeText(rawStrokeCandidate);
    if (!strokeLabel || isNonEventHeaderText(strokeLabel)) continue;

    // Extract distance from r2 (e.g. "25M"), then r0 (e.g. "JARAK 25M"), then r1
    const distMatch = `${r2} ${r0} ${r1}`.match(/(\d+)\s*M\b/i);
    const distance = distMatch ? parseInt(distMatch[1], 10) : 0;

    // Skip columns with neither a recognized stroke nor a distance
    const sig = getStrokeSignature(strokeLabel);
    if (distance === 0 && sig.baseStroke === 'OTHER' && !sig.isPapan && !sig.isFins) continue;

    eventCols.push({
      colIdx: c,
      distance,
      strokeLabel,
      allowedKUs: r3,
    });
  }

  // Check if row headerTopRow + 3 is actually data instead of KU row (for 3-row headers)
  const row3NameCell = rawGrid[headerTopRow + 3]?.[colName];
  if (row3NameCell && String(row3NameCell).trim() !== '' && String(row3NameCell).trim().toUpperCase() !== 'NAMA ATLET') {
    headerRowCount = 3;
  }

  const dataStartRow = headerTopRow + headerRowCount;
  const athletes: MatrixParsedAthlete[] = [];
  const activeCustomKUs = customAgeGroups.filter(ag => ag.isActive && ag.code !== 'OPEN');

  for (let r = dataStartRow; r < rawGrid.length; r++) {
    const rawRow = rawGrid[r] || [];
    const nameVal = String(rawRow[colName] ?? '').trim();

    // Stop at TOTAL footer row
    const firstNonEmpty = rawRow.map(v => String(v ?? '').trim().toUpperCase()).find(Boolean) || '';
    if (firstNonEmpty === 'TOTAL' || nameVal.toUpperCase() === 'TOTAL') break;
    if (!nameVal) continue;

    // Gender (PA/PI)
    const genderRaw = colGender !== -1 ? String(rawRow[colGender] ?? '').trim().toUpperCase() : '';
    const gender: 'MALE' | 'FEMALE' =
      genderRaw === 'PI' ||
      genderRaw === 'P' ||
      genderRaw === 'F' ||
      genderRaw.includes('PUTRI') ||
      genderRaw.includes('FEMALE') ||
      genderRaw.includes('WANITA')
        ? 'FEMALE'
        : 'MALE';

    // Club name (row cell or top metadata fallback)
    const rowClub = colClub !== -1 ? String(rawRow[colClub] ?? '').trim() : '';
    const clubName = rowClub || metadata.clubName || 'Independen';
    const clubCode = makeClubCodeFromName(clubName);

    // Birth date from TGL / BLN / THN
    let dayNum = 1;
    let monthNum = 1;
    let yearNum = 2016;

    if (colTgl !== -1 && rawRow[colTgl] !== undefined && rawRow[colTgl] !== '') {
      const parsedDay = parseInt(String(rawRow[colTgl]).trim(), 10);
      if (!isNaN(parsedDay) && parsedDay >= 1 && parsedDay <= 31) dayNum = parsedDay;
    }
    if (colBln !== -1 && rawRow[colBln] !== undefined && rawRow[colBln] !== '') {
      const blnStr = String(rawRow[colBln]).trim().toLowerCase();
      const parsedMonth = parseInt(blnStr, 10);
      if (!isNaN(parsedMonth) && parsedMonth >= 1 && parsedMonth <= 12) {
        monthNum = parsedMonth;
      } else if (MONTH_NAME_MAP[blnStr]) {
        monthNum = MONTH_NAME_MAP[blnStr];
      }
    }
    if (colThn !== -1 && rawRow[colThn] !== undefined && rawRow[colThn] !== '') {
      const parsedYear = parseInt(String(rawRow[colThn]).trim(), 10);
      if (!isNaN(parsedYear)) {
        yearNum = parsedYear < 100 ? (parsedYear >= 50 ? 1900 + parsedYear : 2000 + parsedYear) : parsedYear;
      }
    }

    const birthDate = `${yearNum}-${String(monthNum).padStart(2, '0')}-${String(dayNum).padStart(2, '0')}`;
    const age = calculateAge(birthDate, cutoffDate);
    const matchedCustomAg = activeCustomKUs.find(ag => age >= ag.minAge && age <= ag.maxAge);
    const ageGroup = matchedCustomAg?.code || determineAgeGroup(age);
    const rawSheetKU = colKu !== -1 ? stripInvisibleChars(String(rawRow[colKu] ?? '')).toUpperCase() : '';
    const kuLetter = matchedCustomAg
      ? formatCompactKULabel(matchedCustomAg.code, customAgeGroups)
      : rawSheetKU && /^[A-I]$/.test(rawSheetKU)
      ? rawSheetKU
      : getCategoryLetter(ageGroup, age);
    const faseKelas = colFase !== -1 ? String(rawRow[colFase] ?? '').trim() : '';

    // Inspect marked matrix event columns directly via XLSX CellObject for maximum accuracy
    const eventNumbers: number[] = [];
    const seedTimes: Record<number, string> = {};
    const eventSources: Record<number, { colLabel: string; rawValue: string }> = {};
    const markedLabels: string[] = [];
    const unmatchedLabels: string[] = [];
    const unmatchedDetails: UnmatchedEventDetail[] = [];

    eventCols.forEach(ec => {
      const cellAddr = XLSX.utils.encode_cell({ r, c: ec.colIdx });
      const cellObj = worksheet[cellAddr] as XLSX.CellObject | undefined;
      const mark = parseMatrixEventMark(rawRow[ec.colIdx], cellObj);
      if (!mark) return;

      const labelText = `${ec.distance > 0 ? `${ec.distance}M ` : ''}${ec.strokeLabel}`;
      const rawDisplay = cellObj?.w
        ? stripInvisibleChars(String(cellObj.w))
        : cellObj?.v !== undefined
        ? stripInvisibleChars(String(cellObj.v))
        : stripInvisibleChars(String(rawRow[ec.colIdx] ?? ''));
      markedLabels.push(labelText);

      const { matched: matchedEvent, reason, suggestedEventNumbers } = findMatchingEventWithDiagnostic(
        events,
        ec.distance,
        ec.strokeLabel,
        gender,
        age,
        ageGroup,
        rawSheetKU && /^[A-I]$/.test(rawSheetKU) ? rawSheetKU : kuLetter,
        getStrokeLabel,
        customAgeGroups
      );
      if (matchedEvent) {
        if (!eventNumbers.includes(matchedEvent.eventNumber)) {
          eventNumbers.push(matchedEvent.eventNumber);
        }
        // If another column already matched the same event with an actual seed time, don't overwrite it with NT
        const existingSeed = seedTimes[matchedEvent.eventNumber];
        if (!existingSeed || existingSeed === '00:00.00' || mark !== '00:00.00') {
          seedTimes[matchedEvent.eventNumber] = mark;
          eventSources[matchedEvent.eventNumber] = { colLabel: labelText, rawValue: rawDisplay || mark };
        }
      } else {
        unmatchedLabels.push(labelText);
        unmatchedDetails.push({
          label: labelText,
          colLabel: labelText,
          rawValue: rawDisplay || mark,
          seedTime: mark,
          reason: reason || `Belum cocok dengan Nomor Lomba aktif`,
          suggestedEventNumbers,
        });
      }
    });

    athletes.push({
      no: String(rawRow[colNo] ?? athletes.length + 1),
      name: nameVal,
      gender,
      clubName,
      clubCode,
      clubCity: metadata.city || undefined,
      clubCoach: metadata.coach || undefined,
      clubContact: metadata.whatsapp || undefined,
      birthDate,
      faseKelas,
      calculatedAge: age,
      calculatedKU: ageGroup,
      kuLetter,
      eventNumbers,
      seedTimes,
      eventSources,
      markedLabels,
      unmatchedLabels,
      unmatchedDetails,
    });
  }

  return {
    isMatrixFormat: true,
    metadata,
    athletes,
  };
}
