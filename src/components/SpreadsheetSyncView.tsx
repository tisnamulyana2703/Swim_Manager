/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useMemo, useRef } from 'react';
import { useSwimData } from '../context/SwimDataContext';
import { 
  buildChampionshipSpreadsheetData, 
  downloadChampionshipExcel, 
  getGoogleAppsScriptCode,
  parseExcelFileToPullResponse,
  parseSheetsToChampionshipData,
  type ChampionshipRawDatabase,
  type SpreadsheetPullResponse
} from '../utils/spreadsheetExport';
import { 
  CloudUpload, 
  CloudDownload,
  Copy, 
  Check, 
  Download, 
  Upload,
  ExternalLink, 
  CheckCircle2, 
  AlertCircle, 
  RefreshCw, 
  Table, 
  Info, 
  HelpCircle,
  FileCode,
  Database,
  ArrowLeftRight,
  X
} from 'lucide-react';

export const SpreadsheetSyncView: React.FC = () => {
  const { 
    championship, 
    clubs, 
    athletes, 
    events, 
    incidents, 
    officialMinutes,
    customStrokes,
    customAgeGroups,
    clubMedalTally, 
    getStrokeLabel, 
    getEventAgeGroupsLabel,
    googleAppsScriptUrl,
    setGoogleAppsScriptUrl,
    lastSpreadsheetSync,
    setLastSpreadsheetSync,
    lastSpreadsheetPull,
    setLastSpreadsheetPull,
    restoreFullDatabase
  } = useSwimData();

  const [inputUrl, setInputUrl] = useState<string>(googleAppsScriptUrl || '');
  const [isSyncing, setIsSyncing] = useState<boolean>(false);
  const [isPulling, setIsPulling] = useState<boolean>(false);
  const [isApplyingPull, setIsApplyingPull] = useState<boolean>(false);
  const [syncStatus, setSyncStatus] = useState<'IDLE' | 'SUCCESS' | 'ERROR'>('IDLE');
  const [statusMessage, setStatusMessage] = useState<string>('');
  const [copiedCode, setCopiedCode] = useState<boolean>(false);
  const [copiedTable, setCopiedTable] = useState<string | null>(null);
  const [activePreviewSheet, setActivePreviewSheet] = useState<
    'infoKejuaraan' | 'dataKlub' | 'dataAtlet' | 'nomorLomba' | 'startingListSeri' | 'hasilLomba' | 'klasemenMedali' | 'catatanKasusDQ'
  >('dataAtlet');

  // Pull preview modal state
  const [pullPreview, setPullPreview] = useState<SpreadsheetPullResponse | null>(null);
  const [pullMode, setPullMode] = useState<'RAW_BACKUP' | 'PARSE_SHEETS'>('RAW_BACKUP');
  const [syncCloudAfterPull, setSyncCloudAfterPull] = useState<boolean>(true);
  const [showManualJsonPull, setShowManualJsonPull] = useState<boolean>(false);
  const [manualJsonText, setManualJsonText] = useState<string>('');
  const excelInputRef = useRef<HTMLInputElement>(null);

  // Helper: Fallback JSONP loader for Google Apps Script Web App when browser/iframe blocks fetch CORS
  const fetchSpreadsheetViaJsonp = (baseUrl: string): Promise<SpreadsheetPullResponse> => {
    return new Promise((resolve, reject) => {
      const cbName = `__swimrace_pull_${Date.now()}_${Math.floor(Math.random() * 10000)}`;
      const separator = baseUrl.includes('?') ? '&' : '?';
      const scriptUrl = `${baseUrl}${separator}action=pull&callback=${encodeURIComponent(cbName)}&_t=${Date.now()}`;
      const script = document.createElement('script');
      let settled = false;

      const cleanup = () => {
        if (script.parentNode) script.parentNode.removeChild(script);
        try {
          delete (window as unknown as Record<string, unknown>)[cbName];
        } catch {
          (window as unknown as Record<string, unknown>)[cbName] = undefined;
        }
      };

      const timeoutId = window.setTimeout(() => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(new Error('Waktu tunggu habis (timeout) saat menghubungi Web App Spreadsheet.'));
      }, 12000);

      (window as unknown as Record<string, unknown>)[cbName] = (data: SpreadsheetPullResponse) => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timeoutId);
        cleanup();
        resolve(data);
      };

      script.src = scriptUrl;
      script.async = true;
      script.onerror = () => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timeoutId);
        cleanup();
        reject(new Error('Web App tidak merespons format JSON/JSONP (kemungkinan Code.gs belum diperbarui atau akses belum "Siapa saja / Anyone").'));
      };

      document.head.appendChild(script);
    });
  };

  // Build the complete dataset (including lossless rawDatabase for 2-way sync)
  const spreadsheetData = useMemo(() => {
    return buildChampionshipSpreadsheetData(
      championship,
      clubs,
      athletes,
      events,
      incidents,
      clubMedalTally,
      getStrokeLabel,
      getEventAgeGroupsLabel,
      officialMinutes,
      customStrokes,
      customAgeGroups
    );
  }, [
    championship,
    clubs,
    athletes,
    events,
    incidents,
    clubMedalTally,
    getStrokeLabel,
    getEventAgeGroupsLabel,
    officialMinutes,
    customStrokes,
    customAgeGroups
  ]);

  const gasCode = useMemo(() => getGoogleAppsScriptCode(), []);

  // Compute previewed database object based on selected pullMode
  const resolvedPullDatabase = useMemo<ChampionshipRawDatabase | null>(() => {
    if (!pullPreview) return null;
    if (pullMode === 'RAW_BACKUP' && pullPreview.rawDatabase) {
      return pullPreview.rawDatabase;
    }
    if (pullPreview.sheets) {
      return parseSheetsToChampionshipData(pullPreview.sheets, {
        championship,
        officialMinutes,
        customStrokes,
        customAgeGroups,
      });
    }
    return pullPreview.rawDatabase || null;
  }, [pullPreview, pullMode, championship, officialMinutes, customStrokes, customAgeGroups]);

  // Save URL
  const handleSaveUrl = () => {
    const trimmed = inputUrl.trim();
    setGoogleAppsScriptUrl(trimmed);
    setSyncStatus('IDLE');
    setStatusMessage('URL Google Apps Script berhasil disimpan.');
    setTimeout(() => setStatusMessage(''), 3000);
  };

  // Copy Google Apps Script code to clipboard
  const handleCopyCode = async () => {
    try {
      await navigator.clipboard.writeText(gasCode);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 2500);
    } catch (err) {
      console.error('Failed to copy code:', err);
    }
  };

  // Download Code.gs file
  const handleDownloadCodeFile = () => {
    const element = document.createElement('a');
    const file = new Blob([gasCode], { type: 'text/plain;charset=utf-8' });
    element.href = URL.createObjectURL(file);
    element.download = 'Code.gs';
    document.body.appendChild(element);
    element.click();
    document.body.removeChild(element);
  };

  // Download complete Excel (.xlsx) file
  const handleDownloadExcel = () => {
    downloadChampionshipExcel(spreadsheetData);
  };

  // Sync directly to Google Spreadsheet via Apps Script Web App
  const handleSyncToSpreadsheet = async () => {
    const url = inputUrl.trim() || googleAppsScriptUrl.trim();
    if (!url) {
      setSyncStatus('ERROR');
      setStatusMessage('Silakan masukkan URL Aplikasi Web Google Apps Script terlebih dahulu.');
      return;
    }

    if (!url.startsWith('https://script.google.com/macros/s/') || !url.includes('/exec')) {
      setSyncStatus('ERROR');
      setStatusMessage('Format URL tidak valid. Pastikan URL berasal dari deployment Google Apps Script yang berakhiran /exec.');
      return;
    }

    setIsSyncing(true);
    setSyncStatus('IDLE');
    setStatusMessage('Sedang mengirim seluruh data kejuaraan ke Google Spreadsheet...');

    try {
      // Send payload
      // Using mode: 'no-cors' + credentials: 'omit' avoids CORS preflight blocks and multi-account Google redirects
      await fetch(url, {
        method: 'POST',
        mode: 'no-cors',
        credentials: 'omit',
        headers: {
          'Content-Type': 'text/plain;charset=utf-8',
        },
        body: JSON.stringify(spreadsheetData),
      });

      const now = new Date().toLocaleString('id-ID', {
        dateStyle: 'medium',
        timeStyle: 'short',
      });

      setGoogleAppsScriptUrl(url);
      setLastSpreadsheetSync(now);
      setSyncStatus('SUCCESS');
      setShowManualJsonPull(false);
      setStatusMessage(`Data kejuaraan berhasil dikirim dan disimpan ke seluruh lembar kerja Google Spreadsheet (termasuk backup 2 arah) pada ${now}.`);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Terjadi kesalahan jaringan';
      setSyncStatus('ERROR');
      setStatusMessage(`Gagal menyinkronkan data: ${msg}. Periksa koneksi internet dan izin deployment Web App (Pastikan: Siapa saja / Anyone).`);
    } finally {
      setIsSyncing(false);
    }
  };

  // Validate and open preview modal from a parsed SpreadsheetPullResponse
  const openPullPreviewFromResponse = (parsed: SpreadsheetPullResponse, sourceUrl?: string) => {
    if (!parsed || !parsed.success) {
      setSyncStatus('ERROR');
      setStatusMessage(parsed?.message || 'Gagal membaca data dari Google Spreadsheet.');
      return;
    }

    const hasSheetRows =
      parsed.sheets && Object.values(parsed.sheets).some(rows => Array.isArray(rows) && rows.length > 1);
    if (!parsed.hasRawBackup && !hasSheetRows) {
      setSyncStatus('ERROR');
      setStatusMessage('Spreadsheet terhubung, tetapi belum berisi data kejuaraan SwimRace. Simpan data terlebih dahulu atau pastikan lembar kerja 1–8 terisi.');
      return;
    }

    if (sourceUrl) {
      setGoogleAppsScriptUrl(sourceUrl);
    }
    setShowManualJsonPull(false);
    setManualJsonText('');
    setPullMode(parsed.hasRawBackup && parsed.rawDatabase ? 'RAW_BACKUP' : 'PARSE_SHEETS');
    setPullPreview(parsed);
    setStatusMessage('');
  };

  // Pull data from Google Spreadsheet via Apps Script Web App (GET ?action=pull with automatic JSONP fallback)
  const handlePullFromSpreadsheet = async () => {
    const url = inputUrl.trim() || googleAppsScriptUrl.trim();
    if (!url) {
      setSyncStatus('ERROR');
      setStatusMessage('Silakan masukkan URL Aplikasi Web Google Apps Script terlebih dahulu sebelum menarik data.');
      return;
    }

    if (!url.startsWith('https://script.google.com/macros/s/') || !url.includes('/exec')) {
      setSyncStatus('ERROR');
      setStatusMessage('Format URL tidak valid. Pastikan URL berasal dari deployment Google Apps Script yang berakhiran /exec.');
      return;
    }

    setIsPulling(true);
    setSyncStatus('IDLE');
    setStatusMessage('Sedang mengambil data dari Google Spreadsheet...');

    try {
      const separator = url.includes('?') ? '&' : '?';
      const pullEndpoint = `${url}${separator}action=pull&_t=${Date.now()}`;

      let parsed: SpreadsheetPullResponse | null = null;

      try {
        const response = await fetch(pullEndpoint, {
          method: 'GET',
          mode: 'cors',
          credentials: 'omit',
          redirect: 'follow',
          cache: 'no-store',
        });

        if (!response.ok) {
          throw new Error(`HTTP ${response.status} (${response.statusText})`);
        }

        const rawText = await response.text();

        // Detect if the user still has an old Code.gs deployed (which returns HTML instead of JSON)
        if (rawText.trim().startsWith('<')) {
          setSyncStatus('ERROR');
          setStatusMessage(
            'Web App Google Apps Script Anda masih menggunakan versi Code.gs lama (mengembalikan halaman HTML, bukan JSON). ' +
            'Salin kode Code.gs terbaru di panel kanan, tempel ke editor Apps Script, lalu klik Terapkan > Kelola deployment > Edit > pilih Versi Baru > Terapkan.'
          );
          return;
        }

        parsed = JSON.parse(rawText) as SpreadsheetPullResponse;
      } catch {
        // Direct fetch blocked by CORS / Google redirect -> automatically try JSONP fallback
        parsed = await fetchSpreadsheetViaJsonp(url);
      }

      if (parsed) {
        openPullPreviewFromResponse(parsed, url);
      }
    } catch {
      setSyncStatus('ERROR');
      setStatusMessage(
        'Tidak dapat menarik data langsung dari URL Web App (diblokir CORS / Code.gs lama / akses belum "Siapa saja"). ' +
        'Pastikan: (1) Kode Code.gs terbaru sudah di-deploy ulang ke "Versi Baru", dan (2) Akses Web App disetel ke "Siapa saja (Anyone)". ' +
        'Anda juga dapat memeriksa respons lewat tombol "Buka Data di Tab Baru" di bawah atau mengimpor dari berkas Excel (.xlsx).'
      );
    } finally {
      setIsPulling(false);
    }
  };

  // Manual JSON paste handler (backup option if browser/network strictly blocks Google Apps Script cross-origin requests)
  const handleParseManualJson = () => {
    const trimmed = manualJsonText.trim();
    if (!trimmed) {
      setSyncStatus('ERROR');
      setStatusMessage('Tempelkan teks JSON yang disalin dari tab URL Web App (?action=pull) terlebih dahulu.');
      return;
    }
    try {
      const parsed = JSON.parse(trimmed) as SpreadsheetPullResponse;
      openPullPreviewFromResponse(parsed);
    } catch {
      setSyncStatus('ERROR');
      setStatusMessage('Format teks bukan JSON yang valid. Pastikan Anda menyalin seluruh teks JSON dari halaman ?action=pull.');
    }
  };

  // Import data directly from a local Excel (.xlsx) workbook
  const handleExcelFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setIsPulling(true);
    setSyncStatus('IDLE');
    setStatusMessage(`Sedang membaca berkas Excel "${file.name}"...`);

    try {
      const parsed = await parseExcelFileToPullResponse(file);
      if (!parsed.success) {
        setSyncStatus('ERROR');
        setStatusMessage(parsed.message || 'Format berkas Excel tidak sesuai.');
        return;
      }
      setPullMode(parsed.hasRawBackup && parsed.rawDatabase ? 'RAW_BACKUP' : 'PARSE_SHEETS');
      setPullPreview(parsed);
      setStatusMessage('');
    } catch (err: any) {
      setSyncStatus('ERROR');
      setStatusMessage(`Gagal membaca file Excel: ${err.message || 'Berkas rusak atau format tidak didukung.'}`);
    } finally {
      setIsPulling(false);
    }
  };

  // Confirm and apply pulled data into the application (and optionally Firebase Cloud)
  const handleConfirmApplyPull = async () => {
    if (!resolvedPullDatabase) return;
    setIsApplyingPull(true);
    try {
      const ok = await restoreFullDatabase(resolvedPullDatabase, syncCloudAfterPull);
      if (ok) {
        const now = new Date().toLocaleString('id-ID', {
          dateStyle: 'medium',
          timeStyle: 'short',
        });
        setLastSpreadsheetPull(now);
        setSyncStatus('SUCCESS');
        setStatusMessage(
          `Data dari "${pullPreview?.spreadsheetName || 'Spreadsheet'}" berhasil ditarik ke aplikasi ` +
          `(${resolvedPullDatabase.clubs.length} klub, ${resolvedPullDatabase.athletes.length} atlet, ${resolvedPullDatabase.events.length} nomor lomba)` +
          `${syncCloudAfterPull ? ' dan disinkronkan ke Cloud Realtime' : ''} pada ${now}.`
        );
        setPullPreview(null);
      } else {
        setSyncStatus('ERROR');
        setStatusMessage('Gagal menerapkan data yang ditarik ke aplikasi.');
      }
    } catch (err: any) {
      setSyncStatus('ERROR');
      setStatusMessage(`Terjadi kesalahan saat menerapkan data: ${err.message || err}`);
    } finally {
      setIsApplyingPull(false);
    }
  };

  // Copy current active preview table as TSV (can be pasted directly into Excel / Google Sheets)
  const handleCopyActiveTable = async (sheetKey: typeof activePreviewSheet) => {
    const rows = spreadsheetData.sheets[sheetKey];
    if (!rows || rows.length === 0) return;
    const tsv = rows.map(r => r.join('\t')).join('\n');
    try {
      await navigator.clipboard.writeText(tsv);
      setCopiedTable(sheetKey);
      setTimeout(() => setCopiedTable(null), 2000);
    } catch (err) {
      console.error('Failed to copy table:', err);
    }
  };

  return (
    <div className="space-y-6">
      {/* Hidden Excel File Input for Direct Import */}
      <input
        ref={excelInputRef}
        type="file"
        accept=".xlsx,.xls"
        onChange={handleExcelFileChange}
        className="hidden"
      />

      {/* Top Banner / Hero Header */}
      <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <span className="px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wider bg-emerald-100 text-emerald-800 rounded-md inline-flex items-center gap-1">
              <ArrowLeftRight className="w-3.5 h-3.5" />
              Sinkronisasi 2 Arah Spreadsheet
            </span>
            <span className="text-xs text-slate-400 font-mono">
              Simpan (Push) &amp; Tarik Data (Pull) · 8+1 Lembar Kerja
            </span>
          </div>
          <h1 className="text-xl font-bold text-slate-900 mt-1">
            Simpan &amp; Tarik Data Kejuaraan dari Spreadsheet
          </h1>
          <p className="text-xs text-slate-500 mt-0.5 max-w-3xl">
            Simpan seluruh database kejuaraan ke Google Spreadsheet atau tarik kembali data dari Google Spreadsheet / berkas Excel (.xlsx) langsung ke aplikasi dengan pratinjau sebelum diterapkan.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => excelInputRef.current?.click()}
            disabled={isPulling || isSyncing}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 shadow-2xs transition-colors cursor-pointer"
            title="Impor kembali data dari file Excel (.xlsx) yang pernah diunduh"
          >
            <Upload className="w-4 h-4 text-sky-600" />
            <span>Impor Excel (.xlsx)</span>
          </button>

          <button
            type="button"
            onClick={handleDownloadExcel}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 shadow-2xs transition-colors cursor-pointer"
            title="Unduh seluruh database kejuaraan ke file Excel (.xlsx) dengan lembar kerja terformat"
          >
            <Download className="w-4 h-4 text-emerald-600" />
            <span>Unduh Excel (.xlsx)</span>
          </button>

          <button
            type="button"
            onClick={handlePullFromSpreadsheet}
            disabled={isPulling || isSyncing}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold rounded-lg bg-sky-600 hover:bg-sky-700 disabled:bg-sky-400 text-white shadow-xs transition-colors cursor-pointer"
            title="Tarik data kejuaraan dari Google Spreadsheet ke dalam aplikasi"
          >
            {isPulling ? (
              <>
                <RefreshCw className="w-4 h-4 animate-spin" />
                <span>Menarik Data...</span>
              </>
            ) : (
              <>
                <CloudDownload className="w-4 h-4" />
                <span>Tarik dari Spreadsheet</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={handleSyncToSpreadsheet}
            disabled={isSyncing || isPulling}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:bg-emerald-400 text-white shadow-xs transition-colors cursor-pointer"
          >
            {isSyncing ? (
              <>
                <RefreshCw className="w-4 h-4 animate-spin" />
                <span>Menyimpan...</span>
              </>
            ) : (
              <>
                <CloudUpload className="w-4 h-4" />
                <span>Simpan ke Spreadsheet</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Status Alert if available */}
      {statusMessage && (
        <div className={`p-4 rounded-xl border flex items-start gap-3 transition-all ${
          syncStatus === 'SUCCESS' 
            ? 'bg-emerald-50 border-emerald-200 text-emerald-900' 
            : syncStatus === 'ERROR'
            ? 'bg-rose-50 border-rose-200 text-rose-900'
            : 'bg-sky-50 border-sky-200 text-sky-900'
        }`}>
          {syncStatus === 'SUCCESS' ? (
            <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
          ) : syncStatus === 'ERROR' ? (
            <AlertCircle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
          ) : (
            <Info className="w-5 h-5 text-sky-600 shrink-0 mt-0.5" />
          )}
          <div className="flex-1 text-xs space-y-2">
            <p className="font-semibold leading-relaxed">{statusMessage}</p>

            {syncStatus === 'ERROR' && (inputUrl.trim() || googleAppsScriptUrl.trim()).includes('/exec') && (
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <a
                  href={`${(inputUrl.trim() || googleAppsScriptUrl.trim())}${(inputUrl.trim() || googleAppsScriptUrl.trim()).includes('?') ? '&' : '?'}action=pull`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-white border border-rose-300 text-rose-800 hover:bg-rose-100 font-semibold text-[11px] transition-colors"
                >
                  <ExternalLink className="w-3 h-3" />
                  <span>Buka Data di Tab Baru (?action=pull)</span>
                </a>
                <button
                  type="button"
                  onClick={() => setShowManualJsonPull(prev => !prev)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-rose-700 hover:bg-rose-800 text-white font-semibold text-[11px] transition-colors cursor-pointer"
                >
                  <span>{showManualJsonPull ? 'Tutup Tempel JSON' : 'Tempel JSON Hasil Pull'}</span>
                </button>
              </div>
            )}

            {showManualJsonPull && (
              <div className="mt-2 p-3 rounded-lg bg-white border border-rose-200 space-y-2">
                <p className="text-[11px] text-slate-600">
                  Klik <strong>Buka Data di Tab Baru</strong> di atas, salin seluruh teks JSON yang muncul (<code>Ctrl+A</code> lalu <code>Ctrl+C</code>), lalu tempelkan di bawah ini:
                </p>
                <textarea
                  rows={3}
                  value={manualJsonText}
                  onChange={(e) => setManualJsonText(e.target.value)}
                  placeholder='{"success":true,"spreadsheetName":"...","rawDatabase":{...}}'
                  className="w-full px-2.5 py-2 text-[11px] font-mono bg-slate-50 border border-slate-300 rounded-md focus:outline-hidden focus:border-sky-500 text-slate-800"
                />
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={handleParseManualJson}
                    className="px-3 py-1.5 rounded-md bg-sky-600 hover:bg-sky-700 text-white font-bold text-[11px] cursor-pointer"
                  >
                    Muat &amp; Pratinjau Data JSON
                  </button>
                </div>
              </div>
            )}

            <div className="flex flex-wrap gap-x-4 gap-y-0.5">
              {lastSpreadsheetSync && (
                <p className="text-[11px] text-slate-600">
                  Terakhir Disimpan: <strong>{lastSpreadsheetSync}</strong>
                </p>
              )}
              {lastSpreadsheetPull && (
                <p className="text-[11px] text-slate-600">
                  Terakhir Ditarik: <strong>{lastSpreadsheetPull}</strong>
                </p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* 8 Sheets Summary Cards */}
      <div>
        <div className="flex items-center justify-between mb-2.5">
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500">
            Daftar 8 Lembar Kerja (Sheets) yang Dibuat Otomatis
          </h2>
          <span className="text-xs text-slate-400">
            Terstruktur &amp; Otomatis Diformat Rapi
          </span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-2xs hover:border-sky-300 transition-colors">
            <div className="text-[11px] font-mono font-bold text-sky-600">1_INFO_KEJUARAAN</div>
            <div className="text-base font-bold text-slate-900 mt-1">Detail Kejuaraan</div>
            <div className="text-[11px] text-slate-500 mt-0.5">Venue, Kolam &amp; Ringkasan</div>
          </div>

          <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-2xs hover:border-emerald-300 transition-colors">
            <div className="text-[11px] font-mono font-bold text-emerald-600">2_DATA_KLUB</div>
            <div className="text-base font-bold text-slate-900 mt-1">{clubs.length} Klub Renang</div>
            <div className="text-[11px] text-slate-500 mt-0.5">Kode, Pelatih &amp; Kontak</div>
          </div>

          <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-2xs hover:border-blue-300 transition-colors">
            <div className="text-[11px] font-mono font-bold text-blue-600">3_DATA_ATLET</div>
            <div className="text-base font-bold text-slate-900 mt-1">{athletes.length} Atlet</div>
            <div className="text-[11px] text-slate-500 mt-0.5">KU A-I, No. Reg &amp; Tgl Lahir</div>
          </div>

          <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-2xs hover:border-red-300 transition-colors">
            <div className="text-[11px] font-mono font-bold text-red-600">4_NOMOR_LOMBA</div>
            <div className="text-base font-bold text-slate-900 mt-1">{events.length} Nomor Lomba</div>
            <div className="text-[11px] text-slate-500 mt-0.5">Sesi, Jarak, Gaya &amp; Kategori</div>
          </div>

          <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-2xs hover:border-indigo-300 transition-colors">
            <div className="text-[11px] font-mono font-bold text-indigo-600">5_STARTING_LIST_SERI</div>
            <div className="text-base font-bold text-slate-900 mt-1">Susunan Lintasan</div>
            <div className="text-[11px] text-slate-500 mt-0.5">Seri, Lintasan &amp; Seed Time</div>
          </div>

          <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-2xs hover:border-emerald-300 transition-colors">
            <div className="text-[11px] font-mono font-bold text-emerald-600">6_HASIL_LOMBA</div>
            <div className="text-base font-bold text-slate-900 mt-1">Hasil &amp; Peringkat</div>
            <div className="text-[11px] text-slate-500 mt-0.5">Waktu Akhir, Selisih &amp; Poin</div>
          </div>

          <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-2xs hover:border-amber-300 transition-colors">
            <div className="text-[11px] font-mono font-bold text-amber-600">7_KLASEMEN_MEDALI</div>
            <div className="text-base font-bold text-slate-900 mt-1">Klasemen Medali</div>
            <div className="text-[11px] text-slate-500 mt-0.5">Emas, Perak, Perunggu &amp; Poin</div>
          </div>

          <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-2xs hover:border-rose-300 transition-colors">
            <div className="text-[11px] font-mono font-bold text-rose-600">8_CATATAN_KASUS_DQ</div>
            <div className="text-base font-bold text-slate-900 mt-1">{incidents.length} Laporan Kasus</div>
            <div className="text-[11px] text-slate-500 mt-0.5">Insiden, Pelanggaran &amp; Wasit</div>
          </div>
        </div>
      </div>

      {/* Main Two-Column Layout: Web App Configuration & Code.gs Display */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        
        {/* Left Column: Configuration & Step-by-Step Guide */}
        <div className="lg:col-span-6 space-y-6">
          
          {/* Card: URL Connection Form */}
          <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs space-y-4">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-lg bg-emerald-100 flex items-center justify-center text-emerald-700">
                <CloudUpload className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  URL Web App Google Apps Script
                </h3>
                <p className="text-[11px] text-slate-500">
                  Masukkan URL deployment Aplikasi Web dari skrip Google Spreadsheet Anda
                </p>
              </div>
            </div>

            <div className="space-y-2">
              <label className="block text-xs font-semibold text-slate-700">
                Web App URL (berakhiran <code>/exec</code>):
              </label>
              <div className="flex gap-2">
                <input
                  type="url"
                  value={inputUrl}
                  onChange={(e) => setInputUrl(e.target.value)}
                  placeholder="https://script.google.com/macros/s/.../exec"
                  className="flex-1 px-3 py-2 text-xs font-mono bg-slate-50 border border-slate-300 rounded-lg focus:outline-hidden focus:border-emerald-500 focus:bg-white"
                />
                <button
                  type="button"
                  onClick={handleSaveUrl}
                  className="px-3 py-2 text-xs font-semibold bg-slate-800 hover:bg-slate-900 text-white rounded-lg transition-colors cursor-pointer"
                >
                  Simpan URL
                </button>
              </div>
              <p className="text-[11px] text-slate-400">
                URL akan disimpan otomatis di browser agar Anda tidak perlu mengetiknya ulang.
              </p>
            </div>

            <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs">
                <span className="text-slate-500">Status Endpoint: </span>
                {googleAppsScriptUrl ? (
                  <span className="font-semibold text-emerald-600 inline-flex items-center gap-1">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    URL Terpasang
                  </span>
                ) : (
                  <span className="font-semibold text-amber-600">
                    Belum Dikonfigurasi
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {googleAppsScriptUrl && (
                  <a
                    href={googleAppsScriptUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-xs text-sky-600 hover:text-sky-800 underline inline-flex items-center gap-1 mr-1"
                  >
                    <span>Uji URL</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                )}

                <button
                  type="button"
                  onClick={handlePullFromSpreadsheet}
                  disabled={isPulling || isSyncing}
                  className="px-3 py-1.5 text-xs font-bold rounded-lg bg-sky-600 hover:bg-sky-700 disabled:bg-sky-400 text-white shadow-2xs inline-flex items-center gap-1.5 cursor-pointer"
                >
                  {isPulling ? (
                    <>
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                      <span>Menarik...</span>
                    </>
                  ) : (
                    <>
                      <CloudDownload className="w-3.5 h-3.5" />
                      <span>Tarik ke Aplikasi</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={handleSyncToSpreadsheet}
                  disabled={isSyncing || isPulling}
                  className="px-3 py-1.5 text-xs font-bold rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:bg-emerald-400 text-white shadow-2xs inline-flex items-center gap-1.5 cursor-pointer"
                >
                  {isSyncing ? (
                    <>
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                      <span>Menyimpan...</span>
                    </>
                  ) : (
                    <>
                      <CloudUpload className="w-3.5 h-3.5" />
                      <span>Simpan ke Sheet</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>

          {/* Card: Step-by-Step Instructions */}
          <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs space-y-4">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-lg bg-sky-100 flex items-center justify-center text-sky-700">
                <HelpCircle className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  Panduan Menghubungkan ke Google Spreadsheet (Hanya 3 Menit)
                </h3>
                <p className="text-[11px] text-slate-500">
                  Ikuti langkah mudah di bawah ini untuk mengaktifkan koneksi otomatis
                </p>
              </div>
            </div>

            <ol className="space-y-3 text-xs text-slate-700">
              <li className="flex items-start gap-2.5">
                <span className="w-5 h-5 rounded-full bg-slate-900 text-white flex items-center justify-center font-bold text-[11px] shrink-0 mt-0.5">
                  1
                </span>
                <div>
                  <strong className="text-slate-900 font-semibold">Buat Spreadsheet Baru di Google:</strong>
                  <p className="text-slate-500 mt-0.5">
                    Buka <a href="https://sheets.new" target="_blank" rel="noopener noreferrer" className="text-sky-600 underline font-medium inline-flex items-center gap-0.5">sheets.new <ExternalLink className="w-2.5 h-2.5" /></a> di browser Anda dan beri nama dokumen (misal: <em>Kejuaraan Renang 2026</em>).
                  </p>
                </div>
              </li>

              <li className="flex items-start gap-2.5">
                <span className="w-5 h-5 rounded-full bg-slate-900 text-white flex items-center justify-center font-bold text-[11px] shrink-0 mt-0.5">
                  2
                </span>
                <div>
                  <strong className="text-slate-900 font-semibold">Buka Apps Script:</strong>
                  <p className="text-slate-500 mt-0.5">
                    Di Google Spreadsheet, klik menu <strong>Ekstensi (Extensions)</strong> &gt; <strong>Apps Script</strong>. Jendela editor kode akan terbuka.
                  </p>
                </div>
              </li>

              <li className="flex items-start gap-2.5">
                <span className="w-5 h-5 rounded-full bg-slate-900 text-white flex items-center justify-center font-bold text-[11px] shrink-0 mt-0.5">
                  3
                </span>
                <div>
                  <strong className="text-slate-900 font-semibold">Salin &amp; Tempel Kode <code>Code.gs</code>:</strong>
                  <p className="text-slate-500 mt-0.5">
                    Hapus kode bawaan di editor Apps Script, lalu klik tombol <strong>"Salin Seluruh Kode .gs"</strong> di panel kanan, dan tempelkan (paste) ke editor. Tekan <strong>Ctrl+S / Cmd+S</strong> untuk menyimpan.
                  </p>
                </div>
              </li>

              <li className="flex items-start gap-2.5">
                <span className="w-5 h-5 rounded-full bg-slate-900 text-white flex items-center justify-center font-bold text-[11px] shrink-0 mt-0.5">
                  4
                </span>
                <div>
                  <strong className="text-slate-900 font-semibold">Terapkan sebagai Aplikasi Web (Web App):</strong>
                  <div className="text-slate-600 mt-1 bg-slate-50 p-2.5 rounded-lg border border-slate-200 space-y-1 text-[11.5px]">
                    <p>• Klik tombol biru <strong>Terapkan (Deploy)</strong> &gt; <strong>Deployment baru (New deployment)</strong>.</p>
                    <p>• Klik ikon gerigi (Pilih jenis) &gt; pilih <strong>Aplikasi Web (Web app)</strong>.</p>
                    <p>• <em>Jalankan sebagai (Execute as)</em>: <strong>Saya (Me)</strong>.</p>
                    <p>• <em>Akses (Who has access)</em>: <strong className="text-emerald-700">Siapa saja (Anyone)</strong> <span className="text-red-600 font-bold">*Wajib agar bisa menerima data</span>.</p>
                    <p>• Klik <strong>Terapkan (Deploy)</strong>, izinkan akses akun Google Anda jika diminta.</p>
                  </div>
                </div>
              </li>

              <li className="flex items-start gap-2.5">
                <span className="w-5 h-5 rounded-full bg-emerald-600 text-white flex items-center justify-center font-bold text-[11px] shrink-0 mt-0.5">
                  5
                </span>
                <div>
                  <strong className="text-slate-900 font-semibold">Simpan &amp; Tarik Data 2 Arah:</strong>
                  <p className="text-slate-500 mt-0.5">
                    Tempelkan URL <code>/exec</code> di atas. Klik <strong>Simpan ke Spreadsheet</strong> untuk mengirim 8 lembar kerja + backup utuh (<code>9_DB_BACKUP_JSON</code>), atau klik <strong>Tarik dari Spreadsheet</strong> kapan saja untuk memulihkan data ke aplikasi ini.
                  </p>
                  <p className="text-[11px] text-amber-700 bg-amber-50 border border-amber-200 rounded-md px-2.5 py-1.5 mt-1.5">
                    <strong>Sudah pernah deploy skrip lama?</strong> Perbarui kode <code>Code.gs</code> di Apps Script lalu klik <strong>Terapkan &gt; Kelola deployment &gt; Edit &gt; pilih Versi baru &gt; Terapkan</strong> agar fitur <em>Tarik Data</em> aktif.
                  </p>
                </div>
              </li>
            </ol>
          </div>
        </div>

        {/* Right Column: Interactive Code.gs Viewer & One-Click Copy */}
        <div className="lg:col-span-6 space-y-4">
          <div className="bg-slate-900 text-slate-100 rounded-xl border border-slate-800 shadow-md overflow-hidden flex flex-col h-full max-h-[700px]">
            
            {/* Code Box Header */}
            <div className="px-4 py-3 bg-slate-950 border-b border-slate-800 flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2">
                <FileCode className="w-4 h-4 text-emerald-400" />
                <span className="font-mono font-bold text-xs text-slate-200">
                  Code.gs (Google Apps Script)
                </span>
                <span className="text-[10px] bg-slate-800 text-slate-400 px-1.5 py-0.5 rounded font-mono">
                  doPost &amp; doGet
                </span>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleDownloadCodeFile}
                  className="px-2.5 py-1 text-xs font-medium text-slate-300 hover:text-white bg-slate-800 hover:bg-slate-700 rounded-md transition-colors inline-flex items-center gap-1 cursor-pointer"
                  title="Unduh berkas Code.gs"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Unduh .gs</span>
                </button>

                <button
                  type="button"
                  onClick={handleCopyCode}
                  className={`px-3 py-1 text-xs font-bold rounded-md transition-all inline-flex items-center gap-1.5 cursor-pointer shadow-xs ${
                    copiedCode
                      ? 'bg-emerald-600 text-white'
                      : 'bg-emerald-500 hover:bg-emerald-600 text-slate-950 hover:text-white'
                  }`}
                >
                  {copiedCode ? (
                    <>
                      <Check className="w-3.5 h-3.5" />
                      <span>Kode Disalin!</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      <span>Salin Seluruh Kode .gs</span>
                    </>
                  )}
                </button>
              </div>
            </div>

            {/* Code Editor Body */}
            <div className="p-4 overflow-y-auto flex-1 font-mono text-[11px] leading-relaxed text-slate-300 select-all bg-slate-900/90 scrollbar-thin">
              <pre className="whitespace-pre">
                <code>{gasCode}</code>
              </pre>
            </div>

            {/* Code Footer Notice */}
            <div className="px-4 py-2 bg-slate-950 border-t border-slate-800 text-[11px] text-slate-400 flex items-center justify-between shrink-0">
              <span>Siap pakai · Format otomatis &amp; Anti Overlap</span>
              <span className="text-emerald-400 font-semibold font-mono">Standar Google Sheets v4 API</span>
            </div>
          </div>
        </div>
      </div>

      {/* Preview Section: Tabular Sheet Preview & Quick Copy */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-xs p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100">
          <div>
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <Table className="w-4 h-4 text-emerald-600" />
              Pratinjau Struktur Data Setiap Lembar Kerja
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Lihat susunan kolom dan baris yang akan tersimpan ke dalam spreadsheet Anda
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => handleCopyActiveTable(activePreviewSheet)}
              className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 transition-colors inline-flex items-center gap-1.5 cursor-pointer"
              title="Salin isi tabel ini dalam format Tab-Separated (bisa langsung di-paste ke Excel / Google Sheets)"
            >
              {copiedTable === activePreviewSheet ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-600" />
                  <span className="text-emerald-700 font-bold">Tabel Berhasil Disalin!</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5 text-slate-500" />
                  <span>Salin Tabel Ini (Copy-Paste)</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* Tab Buttons to Switch Preview Sheet */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-2 scrollbar-none">
          {[
            { id: 'dataAtlet', label: '3_DATA_ATLET' },
            { id: 'dataKlub', label: '2_DATA_KLUB' },
            { id: 'nomorLomba', label: '4_NOMOR_LOMBA' },
            { id: 'startingListSeri', label: '5_STARTING_LIST_SERI' },
            { id: 'hasilLomba', label: '6_HASIL_LOMBA' },
            { id: 'klasemenMedali', label: '7_KLASEMEN_MEDALI' },
            { id: 'catatanKasusDQ', label: '8_CATATAN_KASUS_DQ' },
            { id: 'infoKejuaraan', label: '1_INFO_KEJUARAAN' },
          ].map(tab => (
            <button
              key={tab.id}
              onClick={() => setActivePreviewSheet(tab.id as typeof activePreviewSheet)}
              className={`px-3 py-1.5 text-xs font-mono font-semibold rounded-lg whitespace-nowrap transition-colors cursor-pointer ${
                activePreviewSheet === tab.id
                  ? 'bg-slate-900 text-white'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Table Viewer */}
        <div className="overflow-x-auto border border-slate-200 rounded-lg max-h-80">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-100 border-b border-slate-200 text-slate-700 font-bold uppercase tracking-wider text-[11px] sticky top-0 z-10">
                {spreadsheetData.sheets[activePreviewSheet][0]?.map((colName, cIdx) => (
                  <th key={cIdx} className="py-2.5 px-3 whitespace-nowrap border-r border-slate-200 last:border-r-0">
                    {colName}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 font-mono text-[11.5px]">
              {spreadsheetData.sheets[activePreviewSheet].slice(1, 15).map((row, rIdx) => (
                <tr key={rIdx} className="hover:bg-slate-50 transition-colors">
                  {row.map((cell, cIdx) => (
                    <td key={cIdx} className="py-2 px-3 border-r border-slate-100 last:border-r-0 text-slate-800 whitespace-nowrap">
                      {cell}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="text-[11px] text-slate-400 flex items-center justify-between">
          <span>Menampilkan hingga 15 baris pertama pratinjau dari total {spreadsheetData.sheets[activePreviewSheet].length} baris.</span>
          <span>Seluruh baris lengkap akan otomatis terisi saat disinkronkan ke Spreadsheet.</span>
        </div>
      </div>

      {/* Preview & Confirmation Modal for Pulling Data from Spreadsheet / Excel */}
      {pullPreview && resolvedPullDatabase && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-2xl w-full overflow-hidden">
            {/* Modal Header */}
            <div className="px-6 py-4 bg-slate-900 text-white flex items-start justify-between gap-4">
              <div>
                <div className="flex items-center gap-2 text-sky-400 text-[11px] font-bold uppercase tracking-wider">
                  <CloudDownload className="w-3.5 h-3.5" />
                  <span>Konfirmasi Tarik Data ke Aplikasi</span>
                </div>
                <h3 className="text-base font-bold text-white mt-0.5">
                  {pullPreview.spreadsheetName || 'Google Spreadsheet'}
                </h3>
                {pullPreview.pulledAt && (
                  <p className="text-[11px] text-slate-400 mt-0.5">
                    Diambil pada {new Date(pullPreview.pulledAt).toLocaleString('id-ID')}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => setPullPreview(null)}
                disabled={isApplyingPull}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Modal Body */}
            <div className="p-6 space-y-5 max-h-[75vh] overflow-y-auto">
              {/* Source Mode Selector */}
              <div className="space-y-2">
                <label className="text-xs font-bold text-slate-700 uppercase tracking-wider block">
                  Sumber Pembacaan Data
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <button
                    type="button"
                    disabled={!pullPreview.hasRawBackup}
                    onClick={() => setPullMode('RAW_BACKUP')}
                    className={`p-3 rounded-xl border text-left transition-all ${
                      pullMode === 'RAW_BACKUP' && pullPreview.hasRawBackup
                        ? 'border-sky-500 bg-sky-50 ring-1 ring-sky-500'
                        : !pullPreview.hasRawBackup
                        ? 'border-slate-200 bg-slate-50 opacity-50 cursor-not-allowed'
                        : 'border-slate-200 hover:border-slate-300 cursor-pointer'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                        <Database className="w-3.5 h-3.5 text-sky-600" />
                        Database Utuh (Sheet 9)
                      </span>
                      {pullPreview.hasRawBackup ? (
                        <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-700">
                          100% Akurat
                        </span>
                      ) : (
                        <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-slate-200 text-slate-500">
                          Tidak Ada
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-500 mt-1">
                      Memulihkan seluruh data lengkap termasuk seri, lintasan, hasil, berita acara, &amp; pengaturan KU.
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => setPullMode('PARSE_SHEETS')}
                    className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                      pullMode === 'PARSE_SHEETS'
                        ? 'border-sky-500 bg-sky-50 ring-1 ring-sky-500'
                        : 'border-slate-200 hover:border-slate-300'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                        <Table className="w-3.5 h-3.5 text-emerald-600" />
                        Baca Tabel Sheet 1–8
                      </span>
                      <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-100 text-amber-800">
                        Edit Manual
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500 mt-1">
                      Membaca ulang langsung dari sel tabel lembar 1–8 (pilih ini jika Anda mengedit data langsung di Google Sheets).
                    </p>
                  </button>
                </div>
              </div>

              {/* Comparison Summary Table */}
              <div className="border border-slate-200 rounded-xl overflow-hidden">
                <div className="bg-slate-50 px-4 py-2.5 border-b border-slate-200 text-xs font-bold text-slate-700">
                  Perbandingan Data: Aplikasi Saat Ini vs Data Spreadsheet
                </div>
                <table className="w-full text-xs text-left">
                  <thead>
                    <tr className="border-b border-slate-100 text-[11px] uppercase text-slate-500 bg-white">
                      <th className="py-2 px-4">Komponen Data</th>
                      <th className="py-2 px-4">Aplikasi Saat Ini</th>
                      <th className="py-2 px-4 text-sky-700">Akan Diterapkan (Spreadsheet)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    <tr>
                      <td className="py-2 px-4 font-medium text-slate-600">Nama Kejuaraan</td>
                      <td className="py-2 px-4 text-slate-700 max-w-[180px] truncate">{championship.name}</td>
                      <td className="py-2 px-4 font-bold text-sky-800 max-w-[200px] truncate">{resolvedPullDatabase.championship.name}</td>
                    </tr>
                    <tr>
                      <td className="py-2 px-4 font-medium text-slate-600">Jumlah Klub</td>
                      <td className="py-2 px-4 font-mono text-slate-700">{clubs.length}</td>
                      <td className="py-2 px-4 font-mono font-bold text-sky-800">{resolvedPullDatabase.clubs.length}</td>
                    </tr>
                    <tr>
                      <td className="py-2 px-4 font-medium text-slate-600">Jumlah Atlet</td>
                      <td className="py-2 px-4 font-mono text-slate-700">{athletes.length}</td>
                      <td className="py-2 px-4 font-mono font-bold text-sky-800">{resolvedPullDatabase.athletes.length}</td>
                    </tr>
                    <tr>
                      <td className="py-2 px-4 font-medium text-slate-600">Nomor Lomba</td>
                      <td className="py-2 px-4 font-mono text-slate-700">{events.length}</td>
                      <td className="py-2 px-4 font-mono font-bold text-sky-800">{resolvedPullDatabase.events.length}</td>
                    </tr>
                    <tr>
                      <td className="py-2 px-4 font-medium text-slate-600">Catatan Kasus / DQ</td>
                      <td className="py-2 px-4 font-mono text-slate-700">{incidents.length}</td>
                      <td className="py-2 px-4 font-mono font-bold text-sky-800">{resolvedPullDatabase.incidents.length}</td>
                    </tr>
                  </tbody>
                </table>
              </div>

              {/* Cloud Sync Option */}
              <label className="flex items-start gap-2.5 p-3 rounded-xl bg-emerald-50 border border-emerald-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={syncCloudAfterPull}
                  onChange={e => setSyncCloudAfterPull(e.target.checked)}
                  className="mt-0.5 rounded border-emerald-400 text-emerald-600 focus:ring-emerald-500"
                />
                <div className="text-xs">
                  <div className="font-bold text-emerald-900">
                    Sinkronkan otomatis ke Cloud Realtime (Firebase)
                  </div>
                  <p className="text-[11px] text-emerald-700 mt-0.5">
                    Data hasil tarikan akan langsung disebarkan secara real-time ke seluruh perangkat lain dan papan skor publik.
                  </p>
                </div>
              </label>

              {/* Warning Note */}
              <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-[11px] text-amber-800 flex items-start gap-2">
                <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <span>
                  Data di aplikasi saat ini akan diganti dengan data yang ditarik dari Spreadsheet di atas. Pastikan data pratinjau sudah benar sebelum melanjutkan.
                </span>
              </div>
            </div>

            {/* Modal Footer */}
            <div className="px-6 py-4 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setPullPreview(null)}
                disabled={isApplyingPull}
                className="px-4 py-2 text-xs font-semibold rounded-lg bg-white border border-slate-300 hover:bg-slate-100 text-slate-700 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleConfirmApplyPull}
                disabled={isApplyingPull}
                className="px-4 py-2 text-xs font-bold rounded-lg bg-sky-600 hover:bg-sky-700 disabled:bg-sky-400 text-white shadow-xs inline-flex items-center gap-1.5 cursor-pointer"
              >
                {isApplyingPull ? (
                  <>
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    <span>Menerapkan Data...</span>
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>Terapkan Data ke Aplikasi</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
