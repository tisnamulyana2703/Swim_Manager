/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useRef, useMemo } from 'react';
import * as XLSX from 'xlsx';
import { useSwimData } from '../context/SwimDataContext';
import { calculateAge, determineAgeGroup, generateRegisterNumber } from '../utils/timeUtils';
import {
  buildMatrixColumnsFromEvents,
  DISTANCE_PALETTES,
  downloadMatrixRegistrationTemplate,
  groupMatrixColumnsByDistance,
  parseMatrixRegistrationSheet,
  type MatrixClubMetadata,
  type UnmatchedEventDetail,
} from '../utils/excelRegistrationTemplate';
import { 
  FileSpreadsheet, 
  Upload, 
  Download, 
  Check, 
  AlertCircle, 
  X,
  Building2
} from 'lucide-react';

interface ParsedAthleteRow {
  nik: string;
  regNumber: string;
  name: string;
  gender: 'MALE' | 'FEMALE';
  birthDate: string;
  faseKelas?: string;
  customKU?: string;
  clubCode: string;
  clubName: string;
  clubCity?: string;
  clubCoach?: string;
  clubContact?: string;
  eventNumbers: number[];
  seedTimes: Record<number, string>;
  eventSources?: Record<number, { colLabel: string; rawValue: string }>;
  markedLabels?: string[];
  unmatchedLabels?: string[];
  unmatchedDetails?: UnmatchedEventDetail[];
  calculatedAge: number;
  calculatedKU: string;
  isValid: boolean;
  validationError?: string;
  isExistingClub: boolean;
}

interface ExcelImportModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const ExcelImportModal: React.FC<ExcelImportModalProps> = ({ isOpen, onClose }) => {
  const { 
    championship, 
    clubs, 
    events, 
    customAgeGroups, 
    getAgeGroupLabel, 
    getEventAgeGroupsLabel,
    getStrokeLabel, 
    importBulkAthletes 
  } = useSwimData();

  const [activeTab, setActiveTab] = useState<'upload' | 'paste'>('upload');
  const [pasteText, setPasteText] = useState('');
  const [fileName, setFileName] = useState('');
  const [parsedRows, setParsedRows] = useState<ParsedAthleteRow[]>([]);
  const [detectedFormat, setDetectedFormat] = useState<'MATRIX' | 'FLAT' | null>(null);
  const [detectedMetadata, setDetectedMetadata] = useState<MatrixClubMetadata | null>(null);
  const [selectedIndices, setSelectedIndices] = useState<Set<number>>(new Set());
  const [importStatusMessage, setImportStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const activeMatrixColumns = useMemo(
    () => buildMatrixColumnsFromEvents(events, getStrokeLabel, customAgeGroups),
    [events, getStrokeLabel, customAgeGroups]
  );

  const activeDistanceGroups = useMemo(
    () => groupMatrixColumnsByDistance(activeMatrixColumns),
    [activeMatrixColumns]
  );

  if (!isOpen) return null;

  const existingClubCodes = new Set(clubs.map(c => c.code.toUpperCase()));
  const existingClubNames = new Set(clubs.map(c => c.name.toLowerCase()));

  // Normalize column names
  const findColumnKey = (row: Record<string, unknown>, possibleNames: string[]): string | undefined => {
    const keys = Object.keys(row);
    for (const name of possibleNames) {
      const found = keys.find(k => k.trim().toLowerCase() === name.toLowerCase());
      if (found) return found;
    }
    return undefined;
  };

  // Helper to parse raw object records
  const processRawRecords = (records: Record<string, unknown>[]) => {
    const processed: ParsedAthleteRow[] = [];

    records.forEach((r, idx) => {
      // Find Name
      const nameKey = findColumnKey(r, [
        'nama', 'nama lengkap', 'nama perenang', 'name', 'atlet', 'nama atlet', 'swimmer', 'athlete name'
      ]);
      const nameVal = nameKey ? String(r[nameKey] || '').trim() : '';
      if (!nameVal) return; // skip empty rows

      // Find Register Number (optional / auto-generated)
      const regKey = findColumnKey(r, [
        'no. register', 'no register', 'nomor register', 'register', 'reg number', 'reg no', 'no reg', 'kode register', 'id register', 'no_register'
      ]);
      const regVal = regKey && r[regKey] ? String(r[regKey]).trim() : '';

      // Find NIK
      const nikKey = findColumnKey(r, [
        'nik', 'id', 'no identitas', 'nomor identitas', 'nik/id', 'ktp', 'nisn', 'no ktp', 'nik atlet'
      ]);
      const nikVal = nikKey && r[nikKey] ? String(r[nikKey]).trim() : '';

      // Find Gender
      const genderKey = findColumnKey(r, [
        'gender', 'jenis kelamin', 'jk', 'sex', 'l/p', 'kategori', 'kategori gender'
      ]);
      const genderRaw = genderKey ? String(r[genderKey] || '').trim().toLowerCase() : '';
      const gender: 'MALE' | 'FEMALE' = 
        genderRaw.startsWith('p') && !genderRaw.startsWith('pu') && genderRaw.length <= 2 
          ? 'FEMALE'
          : genderRaw.includes('putri') || genderRaw.includes('female') || genderRaw.includes('wanita') || genderRaw === 'f'
          ? 'FEMALE'
          : 'MALE';

      // Find Birth Date
      const birthKey = findColumnKey(r, [
        'tanggal lahir', 'tgl lahir', 'birthdate', 'birth date', 'dob', 'lahir', 'tgl_lahir'
      ]);
      let birthDateVal = '2016-01-01';
      if (birthKey && r[birthKey]) {
        const rawDate = r[birthKey];
        if (typeof rawDate === 'number') {
          // Excel serial date number
          const jsDate = new Date(Math.round((rawDate - 25569) * 86400 * 1000));
          birthDateVal = jsDate.toISOString().slice(0, 10);
        } else {
          const strDate = String(rawDate).trim();
          // Check DD/MM/YYYY or DD-MM-YYYY
          if (strDate.includes('/') || strDate.includes('-')) {
            const separator = strDate.includes('/') ? '/' : '-';
            const parts = strDate.split(separator);
            if (parts.length === 3) {
              if (parts[2].length === 4) {
                // DD/MM/YYYY
                const day = parts[0].padStart(2, '0');
                const month = parts[1].padStart(2, '0');
                const year = parts[2];
                birthDateVal = `${year}-${month}-${day}`;
              } else if (parts[0].length === 4) {
                // YYYY/MM/DD
                birthDateVal = `${parts[0]}-${parts[1].padStart(2, '0')}-${parts[2].padStart(2, '0')}`;
              }
            }
          }
        }
      }

      // Calculate Age & KU
      const age = calculateAge(birthDateVal, championship.cutoffDate);
      const ageGroup = determineAgeGroup(age);

      // Custom KU column if present
      const customKUKey = findColumnKey(r, [
        'kelompok usia', 'kelompok umur', 'ku', 'age group', 'kategori usia', 'kelompok_usia'
      ]);
      const customKUVal = customKUKey && r[customKUKey] ? String(r[customKUKey]).trim() : undefined;

      // Club
      const clubCodeKey = findColumnKey(r, [
        'kode klub', 'kode perkumpulan', 'kode', 'club code', 'id klub', 'kode_klub'
      ]);
      const clubNameKey = findColumnKey(r, [
        'nama klub', 'klub', 'club', 'perkumpulan', 'asal klub', 'kontingen', 'nama perkumpulan'
      ]);
      const clubCode = clubCodeKey ? String(r[clubCodeKey] || '').toUpperCase().trim() : (clubNameKey ? String(r[clubNameKey] || '').slice(0, 8).toUpperCase().trim() : 'IND');
      const clubName = clubNameKey ? String(r[clubNameKey] || '').trim() : clubCode;

      const isExisting = existingClubCodes.has(clubCode) || existingClubNames.has(clubName.toLowerCase());

      // Events & Seed Time
      const eventKey = findColumnKey(r, [
        'nomor lomba', 'nomor acara', 'event', 'events', 'no lomba', 'lomba', 'no acara', 'nomor_lomba'
      ]);
      const seedKey = findColumnKey(r, [
        'seed time', 'seed', 'entry time', 'waktu terbaik', 'best time', 'waktu', 'seed times', 'catatan waktu', 'seed_time'
      ]);
      
      const eventNumbers: number[] = [];
      const seedTimes: Record<number, string> = {};

      if (eventKey && r[eventKey]) {
        const rawEvent = String(r[eventKey]);
        const matches = rawEvent.match(/\d+/g);
        if (matches) {
          matches.forEach(m => {
            const num = parseInt(m, 10);
            if (!isNaN(num) && !eventNumbers.includes(num)) {
              eventNumbers.push(num);
            }
          });
        }
      }

      // Split multiple seed times if multiple events were entered
      const rawSeed = seedKey && r[seedKey] ? String(r[seedKey]).trim() : '';
      const parsedSeedList = rawSeed
        ? rawSeed.split(/[,;\n]+/).map(s => s.trim()).filter(Boolean)
        : [];

      if (eventNumbers.length > 0) {
        eventNumbers.forEach((evNum, evIdx) => {
          let sTime = parsedSeedList[evIdx] || parsedSeedList[0] || '00:00.00';
          if (/^\d{1,2}\.\d{2}$/.test(sTime)) {
            sTime = `00:${sTime.padStart(5, '0')}`;
          }
          seedTimes[evNum] = sTime;
        });
      }

      const finalReg = regVal || `REG-${nameVal.slice(0, 3).toUpperCase()}-${Math.floor(100 + Math.random() * 899)}`;
      const finalNik = nikVal || finalReg;

      processed.push({
        nik: finalNik,
        regNumber: finalReg,
        name: nameVal,
        gender,
        birthDate: birthDateVal,
        customKU: customKUVal,
        clubCode: clubCode || 'IND',
        clubName: clubName || 'Independen',
        eventNumbers,
        seedTimes,
        calculatedAge: age,
        calculatedKU: ageGroup,
        isValid: Boolean(nameVal),
        isExistingClub: isExisting,
      });
    });

    setDetectedFormat('FLAT');
    setDetectedMetadata(null);
    setParsedRows(processed);
    setSelectedIndices(new Set(processed.map((_, i) => i)));
    setImportStatusMessage(null);
    setErrorMessage(null);
  };

  // Handle Excel/CSV file upload (supports BOTH Matrix Registration Form and Legacy Flat Table)
  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setFileName(file.name);
    setErrorMessage(null);
    setImportStatusMessage(null);
    const reader = new FileReader();

    reader.onload = (evt) => {
      try {
        const data = new Uint8Array(evt.target?.result as ArrayBuffer);
        const workbook = XLSX.read(data, { type: 'array' });
        const targetSheetName = workbook.SheetNames.find(n => 
          n.toLowerCase().includes('formulir') || n.toLowerCase().includes('pendaftar') || n.toLowerCase().includes('atlet')
        ) || workbook.SheetNames[0];

        const worksheet = workbook.Sheets[targetSheetName];

        // 1. Try Matrix Registration Form layout first (matching the Formulir Pendaftaran template)
        const matrixResult = parseMatrixRegistrationSheet(
          worksheet,
          events,
          championship.cutoffDate,
          getStrokeLabel,
          customAgeGroups
        );

        if (matrixResult.isMatrixFormat) {
          if (matrixResult.athletes.length === 0) {
            setParsedRows([]);
            setSelectedIndices(new Set());
            setDetectedFormat('MATRIX');
            setDetectedMetadata(matrixResult.metadata);
            setErrorMessage('Format Formulir Pendaftaran terdeteksi, tetapi belum ada baris nama atlet yang terisi.');
            return;
          }

          const mapped: ParsedAthleteRow[] = matrixResult.athletes.map((ath, idx) => {
            const regNum = generateRegisterNumber(ath.name, idx + 1);
            const isExisting =
              existingClubCodes.has(ath.clubCode.toUpperCase()) ||
              existingClubNames.has(ath.clubName.toLowerCase());

            return {
              nik: regNum,
              regNumber: regNum,
              name: ath.name,
              gender: ath.gender,
              birthDate: ath.birthDate,
              faseKelas: ath.faseKelas,
              customKU: ath.kuLetter,
              clubCode: ath.clubCode,
              clubName: ath.clubName,
              clubCity: ath.clubCity,
              clubCoach: ath.clubCoach,
              clubContact: ath.clubContact,
              eventNumbers: ath.eventNumbers,
              seedTimes: ath.seedTimes,
              eventSources: ath.eventSources,
              markedLabels: ath.markedLabels,
              unmatchedLabels: ath.unmatchedLabels,
              unmatchedDetails: ath.unmatchedDetails,
              calculatedAge: ath.calculatedAge,
              calculatedKU: ath.calculatedKU,
              isValid: Boolean(ath.name),
              isExistingClub: isExisting,
            };
          });

          setDetectedFormat('MATRIX');
          setDetectedMetadata(matrixResult.metadata);
          setParsedRows(mapped);
          setSelectedIndices(new Set(mapped.map((_, i) => i)));
          setErrorMessage(null);
          return;
        }

        // 2. Fallback to flat table format (.xlsx / .csv)
        const json = XLSX.utils.sheet_to_json<Record<string, unknown>>(worksheet);

        if (json.length === 0) {
          setErrorMessage('Berkas Excel kosong atau tidak memiliki baris data pada lembar formulir.');
          return;
        }

        processRawRecords(json);
      } catch {
        setErrorMessage('Gagal membaca berkas Excel. Pastikan format berkas valid (.xlsx, .xls, .csv).');
      }
    };

    reader.readAsArrayBuffer(file);
    e.target.value = '';
  };

  // Handle direct paste from Excel / Google Sheets
  const handleProcessPaste = () => {
    if (!pasteText.trim()) return;
    setErrorMessage(null);

    try {
      const lines = pasteText.trim().split('\n');
      if (lines.length < 2) {
        setErrorMessage('Data yang ditempelkan minimal harus memiliki 1 baris header dan 1 baris atlet.');
        return;
      }

      const firstLine = lines[0];
      const separator = firstLine.includes('\t') ? '\t' : firstLine.includes(';') ? ';' : ',';

      const headers = firstLine.split(separator).map(h => h.trim().replace(/^["']|["']$/g, ''));
      const records: Record<string, unknown>[] = [];

      for (let i = 1; i < lines.length; i++) {
        const line = lines[i].trim();
        if (!line) continue;
        const values = line.split(separator).map(v => v.trim().replace(/^["']|["']$/g, ''));
        const row: Record<string, unknown> = {};
        headers.forEach((header, colIdx) => {
          row[header] = values[colIdx] || '';
        });
        records.push(row);
      }

      setFileName('Salinan Spreadsheet');
      processRawRecords(records);
    } catch {
      setErrorMessage('Gagal mengurai teks yang disalin. Pastikan format kolom sesuai.');
    }
  };

  // Download Styled Matrix Registration Template strictly following active championship events
  const handleDownloadTemplate = () => {
    downloadMatrixRegistrationTemplate({
      championship,
      events,
      clubs,
      customAgeGroups,
      getStrokeLabel,
      getEventAgeGroupsLabel,
      mode: events.length > 0 ? 'ACTIVE_EVENTS' : 'PRESET_25_50',
    });
  };

  const toggleSelectRow = (idx: number) => {
    setSelectedIndices(prev => {
      const next = new Set(prev);
      if (next.has(idx)) next.delete(idx);
      else next.add(idx);
      return next;
    });
  };

  const toggleSelectAll = () => {
    if (selectedIndices.size === parsedRows.length) {
      setSelectedIndices(new Set());
    } else {
      setSelectedIndices(new Set(parsedRows.map((_, i) => i)));
    }
  };

  const handleAssignSuggestedEvent = (rowIdx: number, detail: UnmatchedEventDetail, eventNumber: number) => {
    setParsedRows(prev =>
      prev.map((row, idx) => {
        if (idx !== rowIdx) return row;
        const nextEventNumbers = row.eventNumbers.includes(eventNumber)
          ? row.eventNumbers
          : [...row.eventNumbers, eventNumber].sort((a, b) => a - b);
        const nextSeedTimes = {
          ...row.seedTimes,
          [eventNumber]: detail.seedTime || '00:00.00',
        };
        const nextSources = {
          ...(row.eventSources || {}),
          [eventNumber]: { colLabel: detail.colLabel, rawValue: detail.rawValue },
        };
        const nextDetails = (row.unmatchedDetails || []).filter(d => d.label !== detail.label);
        const nextLabels = (row.unmatchedLabels || []).filter(l => l !== detail.label);
        return {
          ...row,
          eventNumbers: nextEventNumbers,
          seedTimes: nextSeedTimes,
          eventSources: nextSources,
          unmatchedDetails: nextDetails,
          unmatchedLabels: nextLabels,
        };
      })
    );
  };

  const handleExecuteImport = () => {
    const rowsToImport = parsedRows.filter((_, idx) => selectedIndices.has(idx));
    if (rowsToImport.length === 0) {
      setErrorMessage('Pilih setidaknya 1 baris atlet untuk diimpor.');
      return;
    }

    const result = importBulkAthletes(rowsToImport.map(r => ({
      nik: r.nik,
      regNumber: r.regNumber,
      name: r.name,
      gender: r.gender,
      birthDate: r.birthDate,
      clubCode: r.clubCode,
      clubName: r.clubName,
      clubCity: r.clubCity,
      clubCoach: r.clubCoach,
      clubContact: r.clubContact,
      eventNumbers: r.eventNumbers,
      seedTimes: r.seedTimes,
    })));

    setErrorMessage(null);
    setImportStatusMessage(`Berhasil mengimpor ${result.count} atlet! (${result.newClubsCount} perkumpulan baru didaftarkan)`);
    setTimeout(() => {
      onClose();
    }, 1200);
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4 overflow-y-auto">
      <div className={`bg-white rounded-2xl w-full shadow-2xl border border-slate-200 overflow-hidden my-2 max-h-[94vh] flex flex-col transition-all ${
        parsedRows.length > 0 ? 'max-w-[97vw]' : 'max-w-4xl'
      }`}>
        
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between bg-slate-50 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-emerald-600 text-white flex items-center justify-center shadow-xs">
              <FileSpreadsheet className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900">
                Impor Data Atlet dari Excel / Spreadsheet
              </h3>
              <p className="text-xs text-slate-500">
                Otomatisasi pengelompokan umur (KU), verifikasi klub, dan pendaftaran nomor lomba
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleDownloadTemplate}
              className="flex items-center gap-1.5 px-3.5 py-1.5 bg-amber-50 hover:bg-amber-100 text-amber-950 text-xs font-bold rounded-lg border border-amber-300 transition-colors cursor-pointer"
              title="Unduh Formulir Pendaftaran Excel (.xlsx) dengan kolom jarak, gaya, dan KU mengikuti seluruh Nomor Lomba yang dibuat"
            >
              <Download className="w-3.5 h-3.5 text-amber-700" />
              <span>
                Unduh Template Excel
                {activeMatrixColumns.length > 0 ? ` (${activeMatrixColumns.length} Kolom Lomba)` : ''}
              </span>
            </button>

            <button 
              type="button"
              onClick={onClose}
              className="text-slate-400 hover:text-slate-600 p-1 cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Modal Body */}
        <div className="p-6 overflow-y-auto space-y-5">
          
          {/* Method Selector Tabs */}
          <div className="flex items-center justify-between border-b border-slate-200 pb-3">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setActiveTab('upload')}
                className={`px-3 py-1.5 text-xs font-bold rounded-lg transition-colors cursor-pointer ${
                  activeTab === 'upload'
                    ? 'bg-emerald-600 text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                Unggah Berkas (.xlsx, .xls, .csv)
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('paste')}
                className={`px-3 py-1.5 text-xs font-bold rounded-lg transition-colors cursor-pointer ${
                  activeTab === 'paste'
                    ? 'bg-emerald-600 text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                Salin &amp; Tempel (Copy-Paste Spreadsheet)
              </button>
            </div>

            <span className="text-[11px] text-slate-500">
              Cutoff KU: <strong>{championship.cutoffDate}</strong>
            </span>
          </div>

          {errorMessage && (
            <div className="p-3 bg-rose-50 border border-rose-200 text-rose-800 rounded-xl text-xs font-medium flex items-start gap-2">
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <span>{errorMessage}</span>
            </div>
          )}

          {/* TAB 1: Upload File */}
          {activeTab === 'upload' && (
            <div className="space-y-4">
              {/* Live Preview of Dynamic Template Columns Following Active Nomor Lomba */}
              <div className="border border-slate-200 rounded-xl bg-slate-50/70 overflow-hidden">
                <div className="px-3.5 py-2 border-b border-slate-200 bg-white flex flex-wrap items-center justify-between gap-2">
                  <div className="text-[11px] font-bold text-slate-800">
                    Pratinjau Header Template Excel (Otomatis Mengikuti {events.length} Nomor Lomba Aktif)
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {activeDistanceGroups.length > 0
                      ? activeDistanceGroups.map(g => `${g.distance}M (${g.cols.length} gaya)`).join(' · ')
                      : 'Belum ada Nomor Lomba — menggunakan contoh 25M & 50M'}
                  </div>
                </div>

                {activeDistanceGroups.length > 0 ? (
                  <div className="overflow-x-auto p-2.5 bg-white">
                    <table className="border-collapse text-[10px] text-black text-center min-w-max">
                      <thead>
                        <tr>
                          <th rowSpan={4} className="border border-slate-800 px-2 py-1 font-normal bg-white">NO</th>
                          <th rowSpan={4} className="border border-slate-800 px-3 py-1 font-normal bg-white">NAMA ATLET</th>
                          <th rowSpan={4} className="border border-slate-800 px-1.5 py-1 font-normal bg-white">PA/<br />PI</th>
                          <th rowSpan={4} className="border border-slate-800 px-2.5 py-1 font-normal bg-white">NAMA SEKOLAH /<br />KLUB</th>
                          <th colSpan={3} rowSpan={2} className="border border-slate-800 px-2 py-1 font-normal bg-white">TANGGAL LAHIR</th>
                          <th rowSpan={4} className="border border-slate-800 px-2 py-1 font-normal bg-white">FASE/KELAS</th>
                          {activeDistanceGroups.map((grp, gIdx) => {
                            const pal = DISTANCE_PALETTES[gIdx % DISTANCE_PALETTES.length];
                            return (
                              <th
                                key={grp.distance}
                                colSpan={grp.cols.length}
                                className="border border-slate-800 px-2 py-1 font-bold"
                                style={{ backgroundColor: `#${pal.groupBg}` }}
                              >
                                JARAK {grp.distance}M
                              </th>
                            );
                          })}
                          <th
                            rowSpan={4}
                            className="border border-slate-800 px-2 py-1 font-bold"
                            style={{ backgroundColor: '#FFC000' }}
                          >
                            JUMLAH
                          </th>
                        </tr>
                        <tr>
                          {activeDistanceGroups.flatMap((grp, gIdx) => {
                            const pal = DISTANCE_PALETTES[gIdx % DISTANCE_PALETTES.length];
                            return grp.cols.map((col, cIdx) => (
                              <th
                                key={`${grp.distance}-${cIdx}-stroke`}
                                className="border border-slate-800 px-1.5 py-1 font-normal leading-tight max-w-[82px]"
                                style={{ backgroundColor: `#${pal.strokeBg}` }}
                                title={col.eventNumbers ? `Nomor Lomba: #${col.eventNumbers.join(', #')}` : undefined}
                              >
                                {col.strokeLabel}
                              </th>
                            ));
                          })}
                        </tr>
                        <tr>
                          <th rowSpan={2} className="border border-slate-800 px-1.5 py-0.5 font-normal bg-white">TGL</th>
                          <th rowSpan={2} className="border border-slate-800 px-1.5 py-0.5 font-normal bg-white">BLN</th>
                          <th rowSpan={2} className="border border-slate-800 px-1.5 py-0.5 font-normal bg-white">THN</th>
                          {activeDistanceGroups.flatMap((grp, gIdx) => {
                            const pal = DISTANCE_PALETTES[gIdx % DISTANCE_PALETTES.length];
                            return grp.cols.map((col, cIdx) => (
                              <th
                                key={`${grp.distance}-${cIdx}-dist`}
                                className="border border-slate-800 px-1.5 py-0.5 font-normal"
                                style={{ backgroundColor: `#${pal.distBg}` }}
                              >
                                {col.distance}M
                              </th>
                            ));
                          })}
                        </tr>
                        <tr>
                          {activeDistanceGroups.flatMap((grp, gIdx) => {
                            const pal = DISTANCE_PALETTES[gIdx % DISTANCE_PALETTES.length];
                            return grp.cols.map((col, cIdx) => (
                              <th
                                key={`${grp.distance}-${cIdx}-ku`}
                                className="border border-slate-800 px-1.5 py-1 font-normal text-[9px] leading-tight max-w-[82px] break-words"
                                style={{ backgroundColor: `#${pal.kuBg}` }}
                              >
                                {col.allowedKUs}
                              </th>
                            ));
                          })}
                        </tr>
                      </thead>
                    </table>
                  </div>
                ) : (
                  <div className="px-3.5 py-2.5 text-xs text-amber-800 bg-amber-50/70">
                    Belum ada Nomor Lomba yang dibuat. Tambahkan Nomor Lomba terlebih dahulu di menu <strong>Nomor Lomba</strong> agar kolom template menyesuaikan secara otomatis.
                  </div>
                )}
              </div>

              <div 
                onClick={() => fileInputRef.current?.click()}
                className="border-2 border-dashed border-emerald-300 hover:border-emerald-500 bg-emerald-50/40 hover:bg-emerald-50/70 rounded-2xl p-6 text-center cursor-pointer transition-all"
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".xlsx,.xls,.csv"
                  onChange={handleFileUpload}
                  className="hidden"
                />
                <Upload className="w-8 h-8 text-emerald-600 mx-auto mb-2" />
                <div className="text-sm font-bold text-slate-800">
                  Klik atau Seret Formulir Pendaftaran Excel (.xlsx, .xls) ke sini
                </div>
                <p className="text-xs text-slate-500 mt-1 max-w-2xl mx-auto">
                  Mendukung penuh format <strong>Formulir Pendaftaran Matriks</strong> (Header Klub/Sekolah, <strong>NO</strong>, <strong>NAMA ATLET</strong>, <strong>PA/PI</strong>, <strong>TGL/BLN/THN</strong>, <strong>FASE/KELAS</strong>, kolom jarak/gaya dinamis, &amp; <strong>JUMLAH</strong>) maupun tabel standar.
                </p>
                <div className="mt-2.5 text-[11px] text-emerald-800 bg-emerald-100/80 py-1 px-3 rounded-md inline-block font-medium">
                  Isi angka <strong>1</strong> / tanda <strong>X</strong> / <strong>✓</strong> atau langsung tulis <strong>Seed Time</strong> (mis. 00:25.40) pada kolom gaya yang diikuti atlet
                </div>
                {fileName && (
                  <div className="mt-3 flex justify-center">
                    <div className="inline-flex items-center gap-1.5 px-3 py-1 bg-white border border-emerald-300 rounded-md text-xs font-mono text-emerald-800 font-bold">
                      <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" />
                      <span>{fileName}</span>
                      {detectedFormat && (
                        <span className="text-[10px] font-sans font-bold px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800">
                          {detectedFormat === 'MATRIX' ? 'Format Formulir Matriks' : 'Format Tabel Standar'}
                        </span>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB 2: Direct Paste */}
          {activeTab === 'paste' && (
            <div className="space-y-3">
              <label className="block text-xs font-semibold text-slate-700">
                Tempelkan baris data langsung dari Google Sheets atau Microsoft Excel:
              </label>
              <textarea
                rows={5}
                value={pasteText}
                onChange={e => setPasteText(e.target.value)}
                placeholder={"No. Register\tNama Lengkap\tJenis Kelamin\tTanggal Lahir\tKelompok Usia\tKode Klub\tNama Klub\tNIK\tNomor Lomba\tSeed Time\nREG-ALV-128\tDimas Alvaro Pratama\tPutra\t2018-05-12\tC\tMILL-JKT\tMillennium Aquatic Jakarta\t3171011205180001\t100\t00:18.50"}
                className="w-full p-3 text-xs font-mono border border-slate-300 rounded-xl focus:outline-hidden focus:border-emerald-500"
              />
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={handleProcessPaste}
                  className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-lg shadow-xs cursor-pointer transition-colors"
                >
                  Proses & Periksa Data
                </button>
              </div>
            </div>
          )}

          {/* Detected Club Metadata Banner (for Matrix Format) */}
          {detectedFormat === 'MATRIX' && detectedMetadata && (detectedMetadata.clubName || detectedMetadata.coach || detectedMetadata.city) && (
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 flex flex-wrap items-center gap-x-5 gap-y-1.5 text-xs">
              <div className="flex items-center gap-1.5 font-bold text-slate-800">
                <Building2 className="w-4 h-4 text-sky-600" />
                <span>Identitas Pengirim Formulir:</span>
              </div>
              {detectedMetadata.clubName && (
                <span className="text-slate-700">Klub/Sekolah: <strong>{detectedMetadata.clubName}</strong></span>
              )}
              {detectedMetadata.city && (
                <span className="text-slate-700">Daerah: <strong>{detectedMetadata.city}</strong></span>
              )}
              {detectedMetadata.coach && (
                <span className="text-slate-700">Pembimbing: <strong>{detectedMetadata.coach}</strong></span>
              )}
              {detectedMetadata.whatsapp && (
                <span className="text-slate-700">WA: <strong className="font-mono">{detectedMetadata.whatsapp}</strong></span>
              )}
            </div>
          )}

          {/* Live Preview Table */}
          {parsedRows.length > 0 && (
            <div className="space-y-3 border-t border-slate-200 pt-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-bold text-slate-900">
                    Pratinjau Data Terbaca ({parsedRows.length} Atlet)
                  </span>
                  <span className="text-[11px] text-slate-500">
                    · {selectedIndices.size} baris dipilih untuk diimpor
                  </span>
                </div>

                <button
                  type="button"
                  onClick={toggleSelectAll}
                  className="text-xs font-semibold text-sky-600 hover:underline cursor-pointer"
                >
                  {selectedIndices.size === parsedRows.length ? 'Batal Pilih Semua' : 'Pilih Semua'}
                </button>
              </div>

              <div className="border border-slate-200 rounded-xl overflow-auto max-h-[60vh]">
                <table className="w-full min-w-[1100px] text-left text-xs border-collapse">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold text-[11px] sticky top-0 z-10 shadow-2xs">
                    <tr>
                      <th className="py-2.5 px-2.5 w-9 text-center">✓</th>
                      <th className="py-2.5 px-2 w-10 text-center">No</th>
                      <th className="py-2.5 px-3 whitespace-nowrap w-32">No. Register</th>
                      <th className="py-2.5 px-3 min-w-[190px]">Nama Atlet</th>
                      <th className="py-2.5 px-2.5 text-center whitespace-nowrap w-14">PA/PI</th>
                      <th className="py-2.5 px-3 whitespace-nowrap w-28">Tgl Lahir</th>
                      <th className="py-2.5 px-2.5 text-center font-semibold w-14">KU</th>
                      <th className="py-2.5 px-3 min-w-[190px]">Sekolah / Klub</th>
                      <th className="py-2.5 px-3 min-w-[360px]">Nomor Lomba &amp; Seed</th>
                      <th className="py-2.5 px-3 text-center whitespace-nowrap w-24">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {parsedRows.map((row, idx) => {
                      const isSelected = selectedIndices.has(idx);
                      const displayKU = row.customKU || getAgeGroupLabel(row.calculatedKU, row.calculatedAge);

                      return (
                        <tr 
                          key={idx} 
                          onClick={() => toggleSelectRow(idx)}
                          className={`cursor-pointer transition-colors ${
                            isSelected ? 'bg-emerald-50/30' : 'hover:bg-slate-50'
                          }`}
                        >
                          <td className="py-2 px-2.5 text-center align-top">
                            <input
                              type="checkbox"
                              checked={isSelected}
                              onChange={() => toggleSelectRow(idx)}
                              className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500 mt-0.5"
                            />
                          </td>
                          <td className="py-2 px-2 text-center text-slate-400 font-mono text-[11px] align-top">
                            {idx + 1}
                          </td>
                          <td className="py-2 px-3 whitespace-nowrap align-top">
                            <span className="inline-block font-mono font-bold text-sky-800 bg-sky-50 px-2 py-0.5 rounded border border-sky-200 text-[11px] whitespace-nowrap">
                              {row.regNumber}
                            </span>
                          </td>
                          <td className="py-2 px-3 align-top">
                            <div className="font-bold text-slate-900">{row.name}</div>
                            {row.faseKelas ? (
                              <div className="text-[10px] text-slate-500">Fase/Kelas: {row.faseKelas}</div>
                            ) : row.nik && row.nik !== row.regNumber ? (
                              <div className="font-mono text-[10px] text-slate-400">NIK: {row.nik}</div>
                            ) : null}
                          </td>
                          <td className="py-2 px-2.5 text-center whitespace-nowrap align-top">
                            <span className={row.gender === 'MALE' ? 'text-sky-700 font-semibold' : 'text-pink-700 font-semibold'}>
                              {row.gender === 'MALE' ? 'PA' : 'PI'}
                            </span>
                          </td>
                          <td className="py-2 px-3 font-mono whitespace-nowrap align-top">
                            {row.birthDate}
                          </td>
                          <td className="py-2 px-2.5 text-center font-bold text-slate-800 align-top">
                            <span className="inline-block bg-slate-100 text-slate-800 px-2 py-0.5 rounded text-[11px] border border-slate-200">
                              {displayKU}
                            </span>
                          </td>
                          <td className="py-2 px-3 align-top">
                            <span className="font-bold text-slate-800">{row.clubCode}</span>
                            <span className="block text-[10px] text-slate-500 leading-snug">{row.clubName}</span>
                            {!row.isExistingClub && (
                              <span className="text-[9px] text-emerald-700 bg-emerald-50 px-1 py-0.2 rounded border border-emerald-200 inline-block mt-0.5">
                                Klub Baru
                              </span>
                            )}
                          </td>
                          <td className="py-2 px-3 align-top">
                            {row.eventNumbers.length > 0 ? (
                              <div className="space-y-0.5">
                                {row.eventNumbers.map(evNum => {
                                  const evMatch = events.find(e => e.eventNumber === evNum);
                                  const seed = row.seedTimes[evNum];
                                  const src = row.eventSources?.[evNum];
                                  return (
                                    <div
                                      key={evNum}
                                      className="text-[10.5px] text-slate-700 font-mono leading-snug"
                                      title={src ? `Sumber kolom: ${src.colLabel} • Isi sel: "${src.rawValue}"` : undefined}
                                    >
                                      <span className="font-bold text-sky-700">#{evNum}</span>{' '}
                                      {evMatch ? evMatch.title : ''}{' '}
                                      <span className="font-bold text-slate-900">({seed && seed !== '00:00.00' ? seed : 'NT'})</span>
                                    </div>
                                  );
                                })}
                              </div>
                            ) : (
                              <span className="text-slate-400 italic text-[11px]">-</span>
                            )}
                            {row.unmatchedDetails && row.unmatchedDetails.length > 0 ? (
                              <div className="mt-1 space-y-1">
                                {row.unmatchedDetails.map((detail, dIdx) => (
                                  <div
                                    key={`${detail.label}-${dIdx}`}
                                    className="text-[10px] text-amber-800 bg-amber-50 border border-amber-200 rounded px-1.5 py-1 space-y-0.5"
                                  >
                                    <div className="font-semibold">
                                      Belum cocok: {detail.label}{' '}
                                      <span className="font-mono font-normal text-amber-700">({detail.rawValue})</span>
                                    </div>
                                    <div className="text-[9.5px] text-amber-700">{detail.reason}</div>
                                    {detail.suggestedEventNumbers.length > 0 && (
                                      <div className="flex flex-wrap gap-1 pt-0.5">
                                        {detail.suggestedEventNumbers.map(evNum => (
                                          <button
                                            key={evNum}
                                            type="button"
                                            onClick={(e) => {
                                              e.stopPropagation();
                                              handleAssignSuggestedEvent(idx, detail, evNum);
                                            }}
                                            className="px-1.5 py-0.5 bg-white hover:bg-amber-100 text-amber-900 border border-amber-300 rounded font-bold text-[9.5px] cursor-pointer"
                                          >
                                            + Pasangkan ke #{evNum}
                                          </button>
                                        ))}
                                      </div>
                                    )}
                                  </div>
                                ))}
                              </div>
                            ) : row.unmatchedLabels && row.unmatchedLabels.length > 0 ? (
                              <div className="mt-1 text-[10px] text-amber-700 bg-amber-50 border border-amber-200 rounded px-1.5 py-0.5">
                                Belum cocok di Nomor Lomba: {row.unmatchedLabels.join(', ')}
                              </div>
                            ) : null}
                          </td>
                          <td className="py-2 px-3 text-center whitespace-nowrap align-top">
                            {row.isValid ? (
                              <span className="text-emerald-700 font-bold text-[11px] inline-flex items-center justify-center gap-1">
                                <Check className="w-3.5 h-3.5" /> Siap
                              </span>
                            ) : (
                              <span className="text-rose-600 font-bold text-[11px] inline-flex items-center justify-center gap-1">
                                <AlertCircle className="w-3.5 h-3.5" /> Tidak Lengkap
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {importStatusMessage && (
            <div className="p-3 bg-emerald-100 border border-emerald-300 text-emerald-900 rounded-xl text-xs font-bold flex items-center gap-2">
              <Check className="w-4 h-4 text-emerald-700" />
              <span>{importStatusMessage}</span>
            </div>
          )}

        </div>

        {/* Footer */}
        <div className="px-6 py-4 bg-slate-50 border-t border-slate-200 flex items-center justify-between shrink-0">
          <span className="text-xs text-slate-500">
            {parsedRows.length > 0 
              ? `${selectedIndices.size} dari ${parsedRows.length} atlet siap ditambahkan ke database kompetisi.`
              : 'Silakan pilih berkas Excel atau tempelkan data terlebih dahulu.'}
          </span>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-200 rounded-lg transition-colors cursor-pointer"
            >
              Tutup
            </button>
            <button
              type="button"
              disabled={selectedIndices.size === 0}
              onClick={handleExecuteImport}
              className="flex items-center gap-1.5 px-5 py-2 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 disabled:cursor-not-allowed rounded-lg shadow-xs transition-colors cursor-pointer"
            >
              <Check className="w-4 h-4" />
              <span>Simpan & Impor Data Atlet ({selectedIndices.size})</span>
            </button>
          </div>
        </div>

      </div>
    </div>
  );
};
