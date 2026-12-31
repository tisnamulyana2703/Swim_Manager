/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { createContext, useContext, useEffect, useState, useMemo } from 'react';
import { 
  AppUserRole, 
  Athlete, 
  BestSwimmer, 
  ChampionshipInfo, 
  Club, 
  ClubMedalTally, 
  CustomAgeGroupConfig,
  Heat, 
  IncidentReport, 
  LaneAllocation, 
  OfficialMinutes, 
  StrokeConfig,
  SwimEvent, 
  SwimmerStatus 
} from '../types/swim';
import { 
  INITIAL_ATHLETES, 
  INITIAL_CHAMPIONSHIP, 
  INITIAL_CLUBS, 
  INITIAL_CUSTOM_AGE_GROUPS,
  INITIAL_EVENTS, 
  INITIAL_INCIDENTS, 
  INITIAL_OFFICIAL_MINUTES,
  INITIAL_STROKES,
  PRESET_AGE_GROUPS_A_I,
  PRESET_AGE_GROUPS_PER_AGE,
  PRESET_AGE_GROUPS_PRSI_KU
} from '../data/sampleData';
import { autoSeedEvent, manualLaneReassign, resolvePoolConfigForEvent, SeedingSummary } from '../utils/seeding';
import { calculateBestSwimmers, calculateClubMedalTally, calculateEventResults } from '../utils/scoring';
import { calculateAge, determineAgeGroup, generateRegisterNumber, parseTimeToMs, formatAgeGroupLabel, getEventAgeGroupCodes } from '../utils/timeUtils';
import { 
  collection, 
  doc, 
  setDoc, 
  updateDoc, 
  deleteDoc, 
  onSnapshot, 
  writeBatch,
  getDocs 
} from 'firebase/firestore';
import type { ChampionshipRawDatabase } from '../utils/spreadsheetExport';
import { 
  db, 
  auth, 
  googleProvider, 
  signInWithPopup, 
  signOut, 
  onAuthStateChanged, 
  handleFirestoreError, 
  OperationType,
  type User 
} from '../lib/firebase';

const STORAGE_KEY = 'swimrace_manager_state_v1';

export type ActiveTab = 
  | 'dashboard' 
  | 'athletes' 
  | 'events' 
  | 'entry_list'
  | 'nomor_list'
  | 'seeding' 
  | 'timekeeper' 
  | 'results' 
  | 'buku_acara'
  | 'incidents'
  | 'scoreboard'
  | 'spreadsheet'
  | 'settings';

export type PrintDocumentType = 
  | 'entry_list'
  | 'nomor_list'
  | 'start_list' 
  | 'start_list_all'
  | 'buku_acara'
  | 'result_sheet' 
  | 'certificate_handover'
  | 'medal_tally' 
  | 'best_swimmer' 
  | 'incident_report'
  | null;

interface SwimDataContextType {
  // Navigation & Role
  activeTab: ActiveTab;
  setActiveTab: (tab: ActiveTab) => void;
  userRole: AppUserRole;
  setUserRole: (role: AppUserRole) => void;
  selectedEventId: string | null;
  setSelectedEventId: (id: string | null) => void;
  
  // Print Modal
  activePrintDoc: PrintDocumentType;
  openPrintModal: (docType: PrintDocumentType, targetEventId?: string, targetClubId?: string, targetAgeGroup?: string) => void;
  closePrintModal: () => void;
  printTargetEventId: string | null;
  printTargetClubId: string | null;
  setPrintTargetClubId: (clubId: string | null) => void;
  printTargetAgeGroup: string | null;

  // Data
  championship: ChampionshipInfo;
  updateChampionship: (info: Partial<ChampionshipInfo>) => void;
  clubs: Club[];
  athletes: Athlete[];
  events: SwimEvent[];
  incidents: IncidentReport[];
  officialMinutes: OfficialMinutes;

  // Club & Athlete Operations
  addClub: (club: Omit<Club, 'id'>) => void;
  updateClub: (id: string, updates: Partial<Omit<Club, 'id'>>) => void;
  deleteClub: (id: string) => void;
  addAthlete: (athleteData: {
    nik?: string;
    regNumber?: string;
    name: string;
    gender: 'MALE' | 'FEMALE';
    birthDate: string;
    clubId: string;
    registeredEvents?: { eventId: string; seedTime: string }[];
  }) => void;
  updateAthlete: (id: string, updates: Partial<Athlete>) => void;
  deleteAthlete: (id: string) => void;
  addEventsToExistingAthlete: (
    athleteId: string,
    placements: {
      eventId: string;
      seedTime: string;
      heatNumber?: number;
      laneNumber?: number;
    }[]
  ) => { ok: boolean; error?: string };
  addLateAthlete: (
    athleteData: {
      nik?: string;
      regNumber?: string;
      name: string;
      gender: 'MALE' | 'FEMALE';
      birthDate: string;
      clubId: string;
    },
    placements: {
      eventId: string;
      seedTime: string;
      heatNumber?: number;
      laneNumber?: number;
    }[]
  ) => { ok: boolean; error?: string };
  deleteAllAthletes: (clearClubsToo?: boolean) => void;
  importBulkAthletes: (newRows: {
    nik?: string;
    regNumber?: string;
    name: string;
    gender: 'MALE' | 'FEMALE';
    birthDate: string;
    clubCode?: string;
    clubName?: string;
    clubCity?: string;
    clubCoach?: string;
    clubContact?: string;
    eventNumbers?: number[];
    seedTimes?: Record<number, string>;
  }[]) => { count: number; newClubsCount: number };

  // Event Operations
  addEvent: (eventData: Omit<SwimEvent, 'id' | 'heats' | 'status'>) => void;
  updateEvent: (id: string, updates: Partial<SwimEvent>) => void;
  deleteEvent: (id: string) => void;
  
  // Seeding Operations
  runAutoSeedingForEvent: (eventId: string) => void;
  runAutoSeedingForAllEvents: (options?: { includeCompleted?: boolean }) => SeedingSummary;
  reassignLane: (eventId: string, fromHeat: number, fromLane: number, toHeat: number, toLane: number) => void;

  // Timekeeper & Results Operations
  saveHeatResults: (
    eventId: string, 
    heatNumber: number, 
    laneResults: {
      laneNumber: number;
      finalTime: string | null;
      status: SwimmerStatus;
      dqReason?: string | null;
      dqRuleCode?: string | null;
    }[]
  ) => void;

  // Official Minutes & Incidents
  addIncident: (incident: Omit<IncidentReport, 'id' | 'timestamp'>) => void;
  updateIncident: (id: string, updates: Partial<IncidentReport>) => void;
  deleteIncident: (id: string) => void;
  updateOfficialMinutes: (updates: Partial<OfficialMinutes>) => void;

  // Computed Aggregations
  clubMedalTally: ClubMedalTally[];
  bestSwimmers: BestSwimmer[];
  recordBreakers: { eventTitle: string; athleteName: string; clubName: string; oldRecord: string; newTime: string }[];

  // Custom Strokes & Age Groups
  customStrokes: StrokeConfig[];
  customAgeGroups: CustomAgeGroupConfig[];
  addCustomStroke: (stroke: StrokeConfig) => void;
  updateCustomStroke: (code: string, updates: Partial<StrokeConfig>) => void;
  deleteCustomStroke: (code: string) => void;
  resetDefaultStrokes: () => void;
  addCustomAgeGroup: (ageGroup: CustomAgeGroupConfig) => void;
  updateCustomAgeGroup: (code: string, updates: Partial<CustomAgeGroupConfig>) => void;
  deleteCustomAgeGroup: (code: string) => void;
  resetDefaultAgeGroups: (preset?: 'A_I' | 'PRSI_KU' | 'PER_AGE') => void;
  getStrokeLabel: (code: string) => string;
  getAgeGroupLabel: (code: string, age?: number) => string;
  getEventAgeGroupsLabel: (event: { ageGroup?: string; ageGroups?: string[] }) => string;

  // Data persistence
  resetToDefaultData: () => void;
  exportDatabaseJSON: () => void;
  importDatabaseJSON: (jsonString: string) => boolean;

  // Cloud & Firebase Realtime
  currentUser: User | null;
  isCloudConnected: boolean;
  isSyncing: boolean;
  loginWithGoogle: () => Promise<void>;
  logoutGoogle: () => Promise<void>;
  syncAllToCloud: () => Promise<boolean>;
  restoreFullDatabase: (data: ChampionshipRawDatabase, syncToCloud?: boolean) => Promise<boolean>;

  // Google Apps Script Spreadsheet Sync
  googleAppsScriptUrl: string;
  setGoogleAppsScriptUrl: (url: string) => void;
  lastSpreadsheetSync: string | null;
  setLastSpreadsheetSync: (time: string | null) => void;
  lastSpreadsheetPull: string | null;
  setLastSpreadsheetPull: (time: string | null) => void;
}

const SwimDataContext = createContext<SwimDataContextType | undefined>(undefined);

export const SwimDataProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [activeTab, setActiveTab] = useState<ActiveTab>('dashboard');
  const [userRole, setUserRole] = useState<AppUserRole>('TECHNICAL_DELEGATE');
  const [selectedEventId, setSelectedEventId] = useState<string | null>('evt-101');
  const [activePrintDoc, setActivePrintDoc] = useState<PrintDocumentType>(null);
  const [printTargetEventId, setPrintTargetEventId] = useState<string | null>(null);
  const [printTargetClubId, setPrintTargetClubId] = useState<string | null>(null);
  const [printTargetAgeGroup, setPrintTargetAgeGroup] = useState<string | null>(null);

  // Cloud & Firebase Realtime State
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [isCloudConnected, setIsCloudConnected] = useState<boolean>(false);
  const [isSyncing, setIsSyncing] = useState<boolean>(false);

  // Google Apps Script Spreadsheet State
  const [googleAppsScriptUrl, setGoogleAppsScriptUrlState] = useState<string>(() => {
    return localStorage.getItem(`${STORAGE_KEY}_gas_url`) || '';
  });
  const [lastSpreadsheetSync, setLastSpreadsheetSyncState] = useState<string | null>(() => {
    return localStorage.getItem(`${STORAGE_KEY}_last_gas_sync`) || null;
  });
  const [lastSpreadsheetPull, setLastSpreadsheetPullState] = useState<string | null>(() => {
    return localStorage.getItem(`${STORAGE_KEY}_last_gas_pull`) || null;
  });

  const setGoogleAppsScriptUrl = (url: string) => {
    setGoogleAppsScriptUrlState(url);
    localStorage.setItem(`${STORAGE_KEY}_gas_url`, url);
  };

  const setLastSpreadsheetSync = (time: string | null) => {
    setLastSpreadsheetSyncState(time);
    if (time) {
      localStorage.setItem(`${STORAGE_KEY}_last_gas_sync`, time);
    } else {
      localStorage.removeItem(`${STORAGE_KEY}_last_gas_sync`);
    }
  };

  const setLastSpreadsheetPull = (time: string | null) => {
    setLastSpreadsheetPullState(time);
    if (time) {
      localStorage.setItem(`${STORAGE_KEY}_last_gas_pull`, time);
    } else {
      localStorage.removeItem(`${STORAGE_KEY}_last_gas_pull`);
    }
  };

  // Auth State Listener
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (user) => {
      setCurrentUser(user);
      setIsCloudConnected(!!user);
    });
    return () => unsubscribe();
  }, []);

  // Helper to sanitize payload for Firestore (strips undefined values)
  const cleanForFirestore = <T,>(obj: T): T => {
    return JSON.parse(JSON.stringify(obj));
  };

  // Core Data States
  const [championship, setChampionship] = useState<ChampionshipInfo>(() => {
    const saved = localStorage.getItem(`${STORAGE_KEY}_championship`);
    return saved ? { ...INITIAL_CHAMPIONSHIP, ...JSON.parse(saved) } : INITIAL_CHAMPIONSHIP;
  });

  const [clubs, setClubs] = useState<Club[]>(() => {
    const saved = localStorage.getItem(`${STORAGE_KEY}_clubs`);
    if (saved !== null) {
      try {
        return JSON.parse(saved);
      } catch (err) {
        console.error('Failed to parse saved clubs:', err);
      }
    }
    return INITIAL_CLUBS;
  });

  const [athletes, setAthletes] = useState<Athlete[]>(() => {
    const saved = localStorage.getItem(`${STORAGE_KEY}_athletes`);
    if (saved !== null) {
      try {
        const list: Athlete[] = JSON.parse(saved);
        return list.map((a, idx) => ({
          ...a,
          regNumber: a.regNumber || generateRegisterNumber(a.name, idx + 1),
        }));
      } catch (err) {
        console.error('Failed to parse saved athletes:', err);
      }
    }
    return INITIAL_ATHLETES;
  });

  const [events, setEvents] = useState<SwimEvent[]>(() => {
    const saved = localStorage.getItem(`${STORAGE_KEY}_events`);
    return saved ? JSON.parse(saved) : INITIAL_EVENTS;
  });

  const [incidents, setIncidents] = useState<IncidentReport[]>(() => {
    const saved = localStorage.getItem(`${STORAGE_KEY}_incidents`);
    return saved ? JSON.parse(saved) : INITIAL_INCIDENTS;
  });

  const [officialMinutes, setOfficialMinutes] = useState<OfficialMinutes>(() => {
    const saved = localStorage.getItem(`${STORAGE_KEY}_minutes`);
    return saved ? JSON.parse(saved) : INITIAL_OFFICIAL_MINUTES;
  });

  const [customStrokes, setCustomStrokes] = useState<StrokeConfig[]>(() => {
    const saved = localStorage.getItem(`${STORAGE_KEY}_strokes`);
    return saved ? JSON.parse(saved) : INITIAL_STROKES;
  });

  const [customAgeGroups, setCustomAgeGroups] = useState<CustomAgeGroupConfig[]>(() => {
    const saved = localStorage.getItem(`${STORAGE_KEY}_age_groups`);
    return saved ? JSON.parse(saved) : INITIAL_CUSTOM_AGE_GROUPS;
  });

  // Real-time Firestore synchronization listeners (active directly without requiring login)
  useEffect(() => {
    setIsCloudConnected(true);

    // 1. Listen to Championship
    const unsubChamp = onSnapshot(doc(db, 'championships', 'main'), (snapshot) => {
      if (snapshot.exists()) {
        setChampionship(snapshot.data() as ChampionshipInfo);
      }
    }, (err) => {
      console.warn('Firestore Championship snapshot:', err);
    });

    // 2. Listen to Clubs
    const unsubClubs = onSnapshot(collection(db, 'clubs'), (snapshot) => {
      if (!snapshot.empty) {
        const cloudClubs: Club[] = [];
        snapshot.forEach(docSnap => cloudClubs.push(docSnap.data() as Club));
        setClubs(cloudClubs);
      }
    }, (err) => {
      console.warn('Firestore Clubs snapshot:', err);
    });

    // 3. Listen to Athletes (Live Registrants)
    const unsubAthletes = onSnapshot(collection(db, 'athletes'), (snapshot) => {
      if (!snapshot.empty) {
        const cloudAthletes: Athlete[] = [];
        snapshot.forEach(docSnap => cloudAthletes.push(docSnap.data() as Athlete));
        setAthletes(cloudAthletes);
      }
    }, (err) => {
      console.warn('Firestore Athletes snapshot:', err);
    });

    // 4. Listen to Events
    const unsubEvents = onSnapshot(collection(db, 'events'), (snapshot) => {
      if (!snapshot.empty) {
        const cloudEvents: SwimEvent[] = [];
        snapshot.forEach(docSnap => cloudEvents.push(docSnap.data() as SwimEvent));
        cloudEvents.sort((a, b) => a.eventNumber - b.eventNumber);
        setEvents(cloudEvents);
      }
    }, (err) => {
      console.warn('Firestore Events snapshot:', err);
    });

    // 5. Listen to Incidents
    const unsubIncidents = onSnapshot(collection(db, 'incidents'), (snapshot) => {
      if (!snapshot.empty) {
        const cloudIncidents: IncidentReport[] = [];
        snapshot.forEach(docSnap => cloudIncidents.push(docSnap.data() as IncidentReport));
        setIncidents(cloudIncidents);
      }
    }, (err) => {
      console.warn('Firestore Incidents snapshot:', err);
    });

    // 6. Listen to Official Minutes
    const unsubMinutes = onSnapshot(doc(db, 'officialMinutes', 'main'), (snapshot) => {
      if (snapshot.exists()) {
        setOfficialMinutes(snapshot.data() as OfficialMinutes);
      }
    }, (err) => {
      console.warn('Firestore OfficialMinutes snapshot:', err);
    });

    // 7. Listen to Settings
    const unsubSettings = onSnapshot(doc(db, 'settings', 'config'), (snapshot) => {
      if (snapshot.exists()) {
        const data = snapshot.data();
        if (data?.customStrokes) setCustomStrokes(data.customStrokes);
        if (data?.customAgeGroups) setCustomAgeGroups(data.customAgeGroups);
      }
    }, (err) => {
      console.warn('Firestore Settings snapshot:', err);
    });

    return () => {
      unsubChamp();
      unsubClubs();
      unsubAthletes();
      unsubEvents();
      unsubIncidents();
      unsubMinutes();
      unsubSettings();
    };
  }, []);

  // Persist to local storage
  useEffect(() => {
    localStorage.setItem(`${STORAGE_KEY}_championship`, JSON.stringify(championship));
  }, [championship]);

  useEffect(() => {
    localStorage.setItem(`${STORAGE_KEY}_clubs`, JSON.stringify(clubs));
  }, [clubs]);

  useEffect(() => {
    localStorage.setItem(`${STORAGE_KEY}_athletes`, JSON.stringify(athletes));
  }, [athletes]);

  useEffect(() => {
    localStorage.setItem(`${STORAGE_KEY}_events`, JSON.stringify(events));
  }, [events]);

  useEffect(() => {
    localStorage.setItem(`${STORAGE_KEY}_incidents`, JSON.stringify(incidents));
  }, [incidents]);

  useEffect(() => {
    localStorage.setItem(`${STORAGE_KEY}_minutes`, JSON.stringify(officialMinutes));
  }, [officialMinutes]);

  useEffect(() => {
    localStorage.setItem(`${STORAGE_KEY}_strokes`, JSON.stringify(customStrokes));
  }, [customStrokes]);

  useEffect(() => {
    localStorage.setItem(`${STORAGE_KEY}_age_groups`, JSON.stringify(customAgeGroups));
  }, [customAgeGroups]);

  // Custom stroke handlers
  const addCustomStroke = (stroke: StrokeConfig) => {
    setCustomStrokes(prev => {
      const idx = prev.findIndex(s => s.code.toUpperCase() === stroke.code.toUpperCase());
      if (idx >= 0) {
        const copy = [...prev];
        copy[idx] = stroke;
        return copy;
      }
      return [...prev, stroke];
    });
  };

  const updateCustomStroke = (code: string, updates: Partial<StrokeConfig>) => {
    setCustomStrokes(prev => prev.map(s => s.code === code ? { ...s, ...updates } : s));
  };

  const deleteCustomStroke = (code: string) => {
    setCustomStrokes(prev => prev.filter(s => s.code !== code));
  };

  const resetDefaultStrokes = () => {
    setCustomStrokes(INITIAL_STROKES);
    localStorage.removeItem(`${STORAGE_KEY}_strokes`);
  };

  // Custom age group handlers
  const addCustomAgeGroup = (ageGroup: CustomAgeGroupConfig) => {
    setCustomAgeGroups(prev => {
      const idx = prev.findIndex(a => a.code.toUpperCase() === ageGroup.code.toUpperCase());
      if (idx >= 0) {
        const copy = [...prev];
        copy[idx] = ageGroup;
        return copy;
      }
      return [...prev, ageGroup];
    });
  };

  const updateCustomAgeGroup = (code: string, updates: Partial<CustomAgeGroupConfig>) => {
    setCustomAgeGroups(prev => prev.map(a => a.code === code ? { ...a, ...updates } : a));
  };

  const deleteCustomAgeGroup = (code: string) => {
    setCustomAgeGroups(prev => prev.filter(a => a.code !== code));
  };

  const resetDefaultAgeGroups = (preset: 'A_I' | 'PRSI_KU' | 'PER_AGE' = 'A_I') => {
    if (preset === 'PRSI_KU') {
      setCustomAgeGroups(PRESET_AGE_GROUPS_PRSI_KU);
    } else if (preset === 'PER_AGE') {
      setCustomAgeGroups(PRESET_AGE_GROUPS_PER_AGE);
    } else {
      setCustomAgeGroups(PRESET_AGE_GROUPS_A_I);
    }
    localStorage.removeItem(`${STORAGE_KEY}_age_groups`);
  };

  const getStrokeLabel = (code: string): string => {
    const s = customStrokes.find(st => st.code === code);
    return s ? s.name : code;
  };

  const getAgeGroupLabel = (code: string, age?: number): string => {
    if (!code) return '-';
    if (code.includes(',')) {
      return code
        .split(',')
        .map(c => getAgeGroupLabel(c.trim()))
        .filter(Boolean)
        .join(', ');
    }
    const ag = customAgeGroups.find(a => a.code === code);
    if (ag) return ag.name;
    if (age !== undefined && age > 0) return `Usia ${age} Thn`;
    return formatAgeGroupLabel(code, age);
  };

  const getEventAgeGroupsLabel = (event: { ageGroup?: string; ageGroups?: string[] }): string => {
    const codes = getEventAgeGroupCodes(event);
    if (codes.length === 0) return '-';
    if (codes.length === 1) return getAgeGroupLabel(codes[0]);

    const activeCustom = customAgeGroups.filter(a => a.isActive);
    if (activeCustom.length > 0 && activeCustom.every(a => codes.includes(a.code))) {
      return 'Semua Kelompok Usia (Terbuka)';
    }

    return codes.map(c => {
      const match = customAgeGroups.find(a => a.code === c);
      return match ? (match.label || match.name) : formatAgeGroupLabel(c);
    }).join(', ');
  };

  const openPrintModal = (docType: PrintDocumentType, targetEventId?: string, targetClubId?: string, targetAgeGroup?: string) => {
    setActivePrintDoc(docType);
    setPrintTargetEventId(targetEventId || selectedEventId || events[0]?.id || null);
    if (targetClubId !== undefined) {
      setPrintTargetClubId(targetClubId || null);
    }
    if (targetAgeGroup !== undefined) {
      setPrintTargetAgeGroup(targetAgeGroup || null);
    } else if (docType !== 'best_swimmer') {
      setPrintTargetAgeGroup(null);
    }
  };

  const closePrintModal = () => {
    setActivePrintDoc(null);
    setPrintTargetEventId(null);
    setPrintTargetClubId(null);
    setPrintTargetAgeGroup(null);
  };

  const updateChampionship = (info: Partial<ChampionshipInfo>) => {
    setChampionship(prev => {
      const updated = { ...prev, ...info };
      setDoc(doc(db, 'championships', 'main'), cleanForFirestore(updated))
        .catch(err => console.warn('Firestore updateChampionship:', err));
      return updated;
    });
  };

  // Club Operations
  const addClub = (clubData: Omit<Club, 'id'>) => {
    const newClub: Club = {
      ...clubData,
      id: `club-${Date.now()}`,
    };
    setClubs(prev => [...prev, newClub]);
    setDoc(doc(db, 'clubs', newClub.id), cleanForFirestore(newClub))
      .catch(err => console.warn('Firestore addClub:', err));
  };

  const updateClub = (id: string, updates: Partial<Omit<Club, 'id'>>) => {
    setClubs(prev => prev.map(club => {
      if (club.id !== id) return club;
      const updated: Club = {
        ...club,
        ...updates,
        id: club.id,
      };
      setDoc(doc(db, 'clubs', id), cleanForFirestore(updated))
        .catch(err => console.warn('Firestore updateClub:', err));
      return updated;
    }));
  };

  const deleteClub = (id: string) => {
    setClubs(prev => prev.filter(c => c.id !== id));
    deleteDoc(doc(db, 'clubs', id))
      .catch(err => console.warn('Firestore deleteClub:', err));
  };

  // Athlete Operations
  const addAthlete = (data: {
    nik?: string;
    regNumber?: string;
    name: string;
    gender: 'MALE' | 'FEMALE';
    birthDate: string;
    clubId: string;
    registeredEvents?: { eventId: string; seedTime: string }[];
  }) => {
    const age = calculateAge(data.birthDate, championship.cutoffDate);
    const ageGroup = determineAgeGroup(age);

    const regEvents = (data.registeredEvents || []).map(r => {
      const cleanTime = (!r.seedTime || r.seedTime.trim() === '' || r.seedTime.trim() === '00:00.00' || r.seedTime.trim() === '0') ? 'NT' : r.seedTime.trim();
      return {
        eventId: r.eventId,
        seedTime: cleanTime,
        seedTimeMs: parseTimeToMs(cleanTime),
      };
    });

    const regNumber = data.regNumber || generateRegisterNumber(data.name, athletes.length + 1);

    const newAthlete: Athlete = {
      id: `ath-${Date.now()}`,
      regNumber,
      nik: data.nik || regNumber,
      name: data.name,
      gender: data.gender,
      birthDate: data.birthDate,
      clubId: data.clubId,
      age,
      ageGroup,
      registeredEvents: regEvents,
    };

    setAthletes(prev => [...prev, newAthlete]);
    setDoc(doc(db, 'athletes', newAthlete.id), cleanForFirestore(newAthlete))
      .catch(err => console.warn('Firestore addAthlete:', err));
  };

  const updateAthlete = (id: string, updates: Partial<Athlete>) => {
    let updatedAthlete: Athlete | null = null;
    setAthletes(prev => prev.map(a => {
      if (a.id !== id) return a;
      const updated = { ...a, ...updates };
      if (updates.birthDate) {
        updated.age = calculateAge(updates.birthDate, championship.cutoffDate);
        updated.ageGroup = determineAgeGroup(updated.age);
      }
      if (updates.registeredEvents) {
        updated.registeredEvents = updates.registeredEvents.map(r => {
          const cleanTime = (!r.seedTime || r.seedTime.trim() === '' || r.seedTime.trim() === '00:00.00' || r.seedTime.trim() === '0') ? 'NT' : r.seedTime.trim();
          return {
            ...r,
            seedTime: cleanTime,
            seedTimeMs: parseTimeToMs(cleanTime),
          };
        });
      }
      updatedAthlete = updated;
      return updated;
    }));
    if (updatedAthlete) {
      setDoc(doc(db, 'athletes', id), cleanForFirestore(updatedAthlete))
        .catch(err => console.warn('Firestore updateAthlete:', err));
    }
  };

  const deleteAthlete = (id: string) => {
    setAthletes(prev => prev.filter(a => a.id !== id));
    deleteDoc(doc(db, 'athletes', id))
      .catch(err => console.warn('Firestore deleteAthlete:', err));
  };

  // Helper: normalize seed time string
  const normalizeSeedEntry = (rawSeed: string) => {
    const trimmed = (rawSeed || '').trim();
    const isZeroOrEmpty = !trimmed || trimmed.toUpperCase() === 'NT' || /^0{1,2}:00[.:]00$/.test(trimmed) || trimmed === '0';
    const seedTime = isZeroOrEmpty ? 'NT' : trimmed;
    const seedTimeMs = isZeroOrEmpty ? 0 : parseTimeToMs(seedTime);
    return {
      seedTime: seedTimeMs > 0 ? seedTime : 'NT',
      seedTimeMs: seedTimeMs > 0 ? seedTimeMs : 0,
    };
  };

  // Helper: insert an athlete into an explicit heat/lane without touching any existing swimmer's draw
  const applyManualHeatInsertion = (
    event: SwimEvent,
    athleteId: string,
    seedTime: string,
    seedTimeMs: number,
    heatNumber: number,
    laneNumber: number
  ): { ok: boolean; event?: SwimEvent; error?: string } => {
    if (!Number.isInteger(heatNumber) || heatNumber < 1) {
      return { ok: false, error: `Nomor seri tidak valid pada acara #${event.eventNumber}.` };
    }
    const eventPool = resolvePoolConfigForEvent(championship, event);
    if (!Number.isInteger(laneNumber) || laneNumber < 1 || laneNumber > eventPool.poolLanes) {
      return {
        ok: false,
        error: `Nomor lintasan harus antara 1–${eventPool.poolLanes} (${eventPool.courseLabel}) pada acara #${event.eventNumber}.`,
      };
    }

    const clonedHeats = JSON.parse(JSON.stringify(event.heats || [])) as Heat[];

    // Check if this athlete already occupies another lane in the event
    const existingLoc = clonedHeats
      .flatMap(h => h.lanes.map(l => ({ heatNumber: h.heatNumber, laneNumber: l.laneNumber, athleteId: l.athleteId })))
      .find(l => l.athleteId === athleteId);
    if (existingLoc && (existingLoc.heatNumber !== heatNumber || existingLoc.laneNumber !== laneNumber)) {
      return {
        ok: false,
        error: `Atlet sudah ditempatkan di Acara #${event.eventNumber} (Seri ${existingLoc.heatNumber} / Lintasan ${existingLoc.laneNumber}).`,
      };
    }

    let targetHeat = clonedHeats.find(h => h.heatNumber === heatNumber);
    if (!targetHeat) {
      targetHeat = {
        heatNumber,
        isCompleted: false,
        lanes: [],
      };
      clonedHeats.push(targetHeat);
      clonedHeats.sort((a, b) => a.heatNumber - b.heatNumber);
    }

    const occupant = targetHeat.lanes.find(l => l.laneNumber === laneNumber);
    if (occupant && occupant.athleteId !== athleteId) {
      const occAthlete = athletes.find(a => a.id === occupant.athleteId);
      return {
        ok: false,
        error: `Acara #${event.eventNumber} Seri ${heatNumber} Lintasan ${laneNumber} sudah terisi oleh ${occAthlete?.name || 'peserta lain'}. Pilih lintasan kosong atau buat seri baru.`,
      };
    }

    if (occupant && occupant.athleteId === athleteId) {
      occupant.seedTime = seedTime;
      occupant.seedTimeMs = seedTimeMs;
    } else {
      targetHeat.lanes.push({
        heatNumber,
        laneNumber,
        athleteId,
        seedTime,
        seedTimeMs,
        finalTime: null,
        finalTimeMs: null,
        status: 'PENDING',
        rankInHeat: null,
        rankInEvent: null,
        points: 0,
        isNewRecord: false,
      });
      targetHeat.lanes.sort((a, b) => a.laneNumber - b.laneNumber);
    }

    const updatedEvent: SwimEvent = {
      ...event,
      heats: clonedHeats,
      status: event.status === 'NOT_SEEDED' ? 'SEEDED' : event.status,
    };
    return { ok: true, event: updatedEvent };
  };

  // Add one or more new events to an already-registered athlete without altering existing heats/lanes
  const addEventsToExistingAthlete = (
    athleteId: string,
    placements: {
      eventId: string;
      seedTime: string;
      heatNumber?: number;
      laneNumber?: number;
    }[]
  ): { ok: boolean; error?: string } => {
    const athlete = athletes.find(a => a.id === athleteId);
    if (!athlete) return { ok: false, error: 'Data atlet tidak ditemukan.' };
    if (placements.length === 0) return { ok: false, error: 'Pilih minimal satu nomor lomba baru.' };

    const updatedRegisteredEvents = [...(athlete.registeredEvents || [])];
    const modifiedEventsMap = new Map<string, SwimEvent>();

    for (const p of placements) {
      const ev = modifiedEventsMap.get(p.eventId) || events.find(e => e.id === p.eventId);
      if (!ev) return { ok: false, error: 'Nomor lomba tidak ditemukan.' };

      if (updatedRegisteredEvents.some(r => r.eventId === p.eventId)) {
        return { ok: false, error: `Atlet sudah terdaftar pada Acara #${ev.eventNumber}.` };
      }

      const { seedTime, seedTimeMs } = normalizeSeedEntry(p.seedTime);

      if (p.heatNumber !== undefined && p.laneNumber !== undefined) {
        const res = applyManualHeatInsertion(ev, athleteId, seedTime, seedTimeMs, p.heatNumber, p.laneNumber);
        if (!res.ok || !res.event) return { ok: false, error: res.error || 'Gagal menempatkan lintasan.' };
        modifiedEventsMap.set(ev.id, res.event);
      }

      updatedRegisteredEvents.push({
        eventId: p.eventId,
        seedTime,
        seedTimeMs,
      });
    }

    const updatedAthlete: Athlete = {
      ...athlete,
      registeredEvents: updatedRegisteredEvents,
    };

    setAthletes(prev => prev.map(a => a.id === athleteId ? updatedAthlete : a));
    if (modifiedEventsMap.size > 0) {
      setEvents(prev => prev.map(ev => modifiedEventsMap.get(ev.id) || ev));
    }

    const batch = writeBatch(db);
    batch.set(doc(db, 'athletes', athleteId), cleanForFirestore(updatedAthlete));
    modifiedEventsMap.forEach((ev, evId) => {
      batch.set(doc(db, 'events', evId), cleanForFirestore(ev));
    });
    batch.commit().catch(err => console.warn('Firestore addEventsToExistingAthlete:', err));

    return { ok: true };
  };

  // Register a late athlete and place them manually into selected heats/lanes without touching existing draws
  const addLateAthlete = (
    athleteData: {
      nik?: string;
      regNumber?: string;
      name: string;
      gender: 'MALE' | 'FEMALE';
      birthDate: string;
      clubId: string;
    },
    placements: {
      eventId: string;
      seedTime: string;
      heatNumber?: number;
      laneNumber?: number;
    }[]
  ): { ok: boolean; error?: string } => {
    const cleanName = (athleteData.name || '').trim().slice(0, 150);
    const cleanClubId = (athleteData.clubId || '').trim().slice(0, 100);
    if (!cleanName || !cleanClubId) {
      return { ok: false, error: 'Nama atlet dan asal klub wajib diisi.' };
    }

    const newAthleteId = `ath-${Date.now()}`;
    const age = calculateAge(athleteData.birthDate, championship.cutoffDate);
    const ageGroup = determineAgeGroup(age);
    const regNumber = (athleteData.regNumber?.trim() || generateRegisterNumber(cleanName, athletes.length + 1)).slice(0, 50);
    const nik = (athleteData.nik?.trim() || regNumber).slice(0, 50);

    const registeredEvents: Athlete['registeredEvents'] = [];
    const modifiedEventsMap = new Map<string, SwimEvent>();

    for (const p of placements) {
      const ev = modifiedEventsMap.get(p.eventId) || events.find(e => e.id === p.eventId);
      if (!ev) return { ok: false, error: 'Nomor lomba tidak ditemukan.' };
      if (registeredEvents.some(r => r.eventId === p.eventId)) continue;

      const { seedTime, seedTimeMs } = normalizeSeedEntry(p.seedTime);

      if (p.heatNumber !== undefined && p.laneNumber !== undefined) {
        const res = applyManualHeatInsertion(ev, newAthleteId, seedTime, seedTimeMs, p.heatNumber, p.laneNumber);
        if (!res.ok || !res.event) return { ok: false, error: res.error || 'Gagal menempatkan lintasan.' };
        modifiedEventsMap.set(ev.id, res.event);
      }

      registeredEvents.push({
        eventId: p.eventId,
        seedTime,
        seedTimeMs,
      });
    }

    const newAthlete: Athlete = {
      id: newAthleteId,
      regNumber,
      nik,
      name: cleanName,
      gender: athleteData.gender,
      birthDate: athleteData.birthDate.slice(0, 20),
      clubId: cleanClubId,
      age,
      ageGroup,
      registeredEvents,
    };

    setAthletes(prev => [...prev, newAthlete]);
    if (modifiedEventsMap.size > 0) {
      setEvents(prev => prev.map(ev => modifiedEventsMap.get(ev.id) || ev));
    }

    const batch = writeBatch(db);
    batch.set(doc(db, 'athletes', newAthleteId), cleanForFirestore(newAthlete));
    modifiedEventsMap.forEach((ev, evId) => {
      batch.set(doc(db, 'events', evId), cleanForFirestore(ev));
    });
    batch.commit().catch(err => console.warn('Firestore addLateAthlete:', err));

    return { ok: true };
  };

  const deleteAllAthletes = async (clearClubsToo: boolean = false) => {
    setAthletes([]);
    setEvents(prev => prev.map(ev => ({
      ...ev,
      status: 'NOT_SEEDED',
      heats: [],
    })));
    if (clearClubsToo) {
      setClubs([]);
    }

    try {
      const batch = writeBatch(db);
      const snap = await getDocs(collection(db, 'athletes'));
      snap.forEach(d => batch.delete(d.ref));

      const evSnap = await getDocs(collection(db, 'events'));
      evSnap.forEach(d => batch.update(d.ref, { status: 'NOT_SEEDED', heats: [] }));

      if (clearClubsToo) {
        const clubSnap = await getDocs(collection(db, 'clubs'));
        clubSnap.forEach(d => batch.delete(d.ref));
      }
      await batch.commit();
    } catch (err) {
      console.warn('Firestore deleteAllAthletes:', err);
    }
  };

  const importBulkAthletes = (newRows: {
    nik?: string;
    regNumber?: string;
    name: string;
    gender: 'MALE' | 'FEMALE';
    birthDate: string;
    clubCode?: string;
    clubName?: string;
    clubCity?: string;
    clubCoach?: string;
    clubContact?: string;
    eventNumbers?: number[];
    seedTimes?: Record<number, string>;
  }[]) => {
    let newClubsCreated = 0;
    const currentClubs = [...clubs];
    const touchedClubs: Club[] = [];
    const clubCodeMap = new Map<string, Club>();
    currentClubs.forEach(c => {
      clubCodeMap.set(c.code.toUpperCase(), c);
      clubCodeMap.set(c.name.toLowerCase(), c);
    });

    const getOrCreateClub = (
      code?: string,
      name?: string,
      city?: string,
      coach?: string,
      contact?: string
    ): string => {
      const cleanCode = (code || 'IND').toUpperCase().trim();
      const cleanName = (name || cleanCode).trim();
      
      if (clubCodeMap.has(cleanCode)) {
        return clubCodeMap.get(cleanCode)!.id;
      }
      if (clubCodeMap.has(cleanName.toLowerCase())) {
        return clubCodeMap.get(cleanName.toLowerCase())!.id;
      }

      const newClubId = `club-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
      const newClub: Club = {
        id: newClubId,
        code: cleanCode,
        name: cleanName,
        city: city?.trim() || 'Indonesia',
        province: 'Indonesia',
        coach: coach?.trim() || '-',
        contactNumber: contact?.trim() || '-',
      };
      currentClubs.push(newClub);
      touchedClubs.push(newClub);
      clubCodeMap.set(cleanCode, newClub);
      clubCodeMap.set(cleanName.toLowerCase(), newClub);
      newClubsCreated++;
      return newClubId;
    };

    let athletesImported = 0;
    const currentAthletes = [...athletes];
    const touchedAthletes: Athlete[] = [];

    newRows.forEach((row, idx) => {
      if (!row.name || !row.name.trim()) return;

      const clubId = getOrCreateClub(row.clubCode, row.clubName, row.clubCity, row.clubCoach, row.clubContact);
      const birthDate = row.birthDate || '2010-01-01';
      const age = calculateAge(birthDate, championship.cutoffDate);
      const ageGroup = determineAgeGroup(age);

      const registeredEvents: { eventId: string; seedTime: string; seedTimeMs: number }[] = [];
      if (row.eventNumbers && row.eventNumbers.length > 0) {
        row.eventNumbers.forEach(evNum => {
          const matchEv = events.find(e => e.eventNumber === evNum);
          if (matchEv) {
            const seed = (row.seedTimes && row.seedTimes[evNum]) || '00:00.00';
            registeredEvents.push({
              eventId: matchEv.id,
              seedTime: seed,
              seedTimeMs: parseTimeToMs(seed),
            });
          }
        });
      }

      const regNum = row.regNumber || generateRegisterNumber(row.name, currentAthletes.length + idx + 1);
      const cleanNik = row.nik ? row.nik.trim() : regNum;
      const existingIdx = currentAthletes.findIndex(a => 
        (a.regNumber && a.regNumber.toUpperCase() === regNum.toUpperCase()) || 
        (a.nik && a.nik === cleanNik) ||
        (a.name.toLowerCase().trim() === row.name.toLowerCase().trim() && a.birthDate === birthDate)
      );

      if (existingIdx !== -1) {
        const existing = currentAthletes[existingIdx];
        const mergedEvents = [...existing.registeredEvents];
        registeredEvents.forEach(r => {
          if (!mergedEvents.some(m => m.eventId === r.eventId)) {
            mergedEvents.push(r);
          }
        });

        const updatedAth: Athlete = {
          ...existing,
          regNumber: existing.regNumber || regNum,
          name: row.name.trim(),
          gender: row.gender,
          birthDate,
          clubId,
          age,
          ageGroup,
          registeredEvents: mergedEvents,
        };
        currentAthletes[existingIdx] = updatedAth;
        touchedAthletes.push(updatedAth);
      } else {
        const newAth: Athlete = {
          id: `ath-${Date.now()}-${idx}`,
          regNumber: regNum,
          nik: cleanNik,
          name: row.name.trim(),
          gender: row.gender,
          birthDate,
          clubId,
          age,
          ageGroup,
          registeredEvents,
        };
        currentAthletes.push(newAth);
        touchedAthletes.push(newAth);
      }

      athletesImported++;
    });

    setClubs(currentClubs);
    setAthletes(currentAthletes);

    // Sync imported clubs and athletes to Firestore realtime
    if (touchedClubs.length > 0 || touchedAthletes.length > 0) {
      const ops: Array<{ type: 'set'; path: [string, string]; data: unknown }> = [
        ...touchedClubs.map(c => ({ type: 'set' as const, path: ['clubs', c.id] as [string, string], data: c })),
        ...touchedAthletes.map(a => ({ type: 'set' as const, path: ['athletes', a.id] as [string, string], data: a })),
      ];
      commitFirestoreOperations(ops).catch(err => console.warn('Firestore importBulkAthletes:', err));
    }

    return { count: athletesImported, newClubsCount: newClubsCreated };
  };

  // Event Operations
  const addEvent = (eventData: Omit<SwimEvent, 'id' | 'heats' | 'status'>) => {
    const newEvent: SwimEvent = {
      ...eventData,
      id: `evt-${Date.now()}`,
      heats: [],
      status: 'NOT_SEEDED',
    };
    setEvents(prev => [...prev, newEvent].sort((a, b) => a.eventNumber - b.eventNumber));
    setDoc(doc(db, 'events', newEvent.id), cleanForFirestore(newEvent))
      .catch(err => console.warn('Firestore addEvent:', err));
  };

  const updateEvent = (id: string, updates: Partial<SwimEvent>) => {
    setEvents(prev => {
      const next = prev.map(e => e.id === id ? { ...e, ...updates } : e);
      const ev = next.find(e => e.id === id);
      if (ev) {
        setDoc(doc(db, 'events', id), cleanForFirestore(ev))
          .catch(err => console.warn('Firestore updateEvent:', err));
      }
      return next;
    });
  };

  const deleteEvent = (id: string) => {
    setEvents(prev => prev.filter(e => e.id !== id));
    deleteDoc(doc(db, 'events', id))
      .catch(err => console.warn('Firestore deleteEvent:', err));
  };

  // Seeding Operations
  const buildEventSeedEntries = (eventId: string) => {
    return athletes
      .filter(a => a.registeredEvents.some(r => r.eventId === eventId))
      .map(athlete => {
        const reg = athlete.registeredEvents.find(r => r.eventId === eventId);
        const rawSeed = (reg?.seedTime || '').trim();
        const isZeroOrEmpty = !rawSeed || rawSeed.toUpperCase() === 'NT' || /^0{1,2}:00[.:]00$/.test(rawSeed);
        const resolvedMs =
          reg?.seedTimeMs && reg.seedTimeMs > 0
            ? reg.seedTimeMs
            : !isZeroOrEmpty
              ? parseTimeToMs(rawSeed)
              : 0;
        return {
          athlete,
          seedTime: resolvedMs > 0 ? rawSeed : 'NT',
          seedTimeMs: resolvedMs,
        };
      });
  };

  const runAutoSeedingForEvent = (eventId: string) => {
    const event = events.find(e => e.id === eventId);
    if (!event) return;

    const entries = buildEventSeedEntries(eventId);
    const eventPool = resolvePoolConfigForEvent(championship, event);
    const heats = autoSeedEvent(
      event, 
      entries, 
      eventPool.poolLanes, 
      eventPool.activeLanes, 
      eventPool.customLaneOrder
    );

    setEvents(prev => prev.map(e => {
      if (e.id === eventId) {
        const updated = {
          ...e,
          heats,
          status: heats.length > 0 ? ('SEEDED' as const) : ('NOT_SEEDED' as const),
        };
        setDoc(doc(db, 'events', eventId), cleanForFirestore(updated))
          .catch(err => console.warn('Firestore runAutoSeedingForEvent:', err));
        return updated;
      }
      return e;
    }));
  };

  const runAutoSeedingForAllEvents = (options?: { includeCompleted?: boolean }): SeedingSummary => {
    const includeCompleted = Boolean(options?.includeCompleted);
    let seededEvents = 0;
    let skippedCompletedEvents = 0;
    let totalHeats = 0;
    let totalSwimmers = 0;
    const updatedDocs: SwimEvent[] = [];

    const seeded = events.map(event => {
      if (!includeCompleted && event.status === 'COMPLETED') {
        skippedCompletedEvents += 1;
        return event;
      }

      const entries = buildEventSeedEntries(event.id);
      const eventPool = resolvePoolConfigForEvent(championship, event);
      const heats = autoSeedEvent(
        event,
        entries,
        eventPool.poolLanes,
        eventPool.activeLanes,
        eventPool.customLaneOrder
      );

      if (heats.length > 0) {
        seededEvents += 1;
        totalHeats += heats.length;
        totalSwimmers += entries.length;
      }

      const updated: SwimEvent = {
        ...event,
        heats,
        status:
          heats.length > 0
            ? event.status === 'COMPLETED'
              ? 'COMPLETED'
              : 'SEEDED'
            : 'NOT_SEEDED',
      };
      updatedDocs.push(updated);
      return updated;
    });

    setEvents(seeded);

    try {
      const CHUNK_SIZE = 400;
      for (let i = 0; i < updatedDocs.length; i += CHUNK_SIZE) {
        const chunk = updatedDocs.slice(i, i + CHUNK_SIZE);
        const batch = writeBatch(db);
        chunk.forEach(ev => batch.set(doc(db, 'events', ev.id), cleanForFirestore(ev)));
        batch.commit().catch(err => console.warn('Firestore all events seeding:', err));
      }
    } catch (err) {
      console.warn(err);
    }

    return { seededEvents, skippedCompletedEvents, totalHeats, totalSwimmers };
  };

  const reassignLane = (
    eventId: string, 
    fromHeat: number, 
    fromLane: number, 
    toHeat: number, 
    toLane: number
  ) => {
    setEvents(prev => prev.map(e => {
      if (e.id === eventId) {
        const updatedHeats = manualLaneReassign(e.heats, fromHeat, fromLane, toHeat, toLane);
        const updated = {
          ...e,
          heats: updatedHeats,
        };
        setDoc(doc(db, 'events', eventId), cleanForFirestore(updated))
          .catch(err => console.warn('Firestore reassignLane:', err));
        return updated;
      }
      return e;
    }));
  };

  // Timekeeper Operations
  const saveHeatResults = (
    eventId: string,
    heatNumber: number,
    laneResults: {
      laneNumber: number;
      finalTime: string | null;
      status: SwimmerStatus;
      dqReason?: string | null;
      dqRuleCode?: string | null;
    }[]
  ) => {
    const event = events.find(e => e.id === eventId);
    if (!event) return;

    const clonedHeats = JSON.parse(JSON.stringify(event.heats)) as Heat[];
    const targetHeat = clonedHeats.find(h => h.heatNumber === heatNumber);
    if (!targetHeat) return;

    // Update lane results in target heat
    laneResults.forEach(res => {
      const lane = targetHeat.lanes.find(l => l.laneNumber === res.laneNumber);
      if (lane) {
        lane.finalTime = res.finalTime;
        lane.finalTimeMs = parseTimeToMs(res.finalTime);
        lane.status = res.status;
        lane.dqReason = res.dqReason || null;
        lane.dqRuleCode = res.dqRuleCode || null;

        // If DQ, also auto-add an incident record if rule code provided and not already present
        if (res.status === 'DQ' && res.dqRuleCode) {
          const athlete = athletes.find(a => a.id === lane.athleteId);
          const club = clubs.find(c => c.id === athlete?.clubId);
          const existingIncident = incidents.find(
            inc => inc.eventNumber === event.eventNumber && inc.heatNumber === heatNumber && inc.laneNumber === res.laneNumber
          );
          if (!existingIncident && athlete) {
            const isStart = res.dqRuleCode.startsWith('SW 4');
            const isTurn = res.dqRuleCode.includes('6.4') || res.dqRuleCode.includes('7.6') || res.dqRuleCode.includes('8.4') || res.dqRuleCode.toLowerCase().includes('turn') || res.dqRuleCode.toLowerCase().includes('balik');
            const isFinish = res.dqRuleCode.toLowerCase().includes('finis') || res.dqRuleCode.includes('6.5');
            const category = isStart ? 'START' : isTurn ? 'TURN' : isFinish ? 'FINISH' : 'STROKE';

            const newInc: IncidentReport = {
              id: `inc-${Date.now()}-${res.laneNumber}`,
              timestamp: new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }),
              eventNumber: event.eventNumber,
              eventTitle: event.title,
              heatNumber,
              laneNumber: res.laneNumber,
              athleteName: athlete.name,
              clubName: club?.name || 'Independen',
              ruleCode: res.dqRuleCode,
              reason: res.dqReason || 'Pelanggaran aturan gaya World Aquatics',
              refereeDecision: `Diskualifikasi (DQ) disahkan berdasarkan laporan Juri Lintasan ${res.laneNumber}`,
              signedByRef: true,
              category,
              reportedBy: `Juri Pembalikan / Lintasan ${res.laneNumber}`,
              status: 'CONFIRMED_DQ',
            };
            setIncidents(prevInc => {
              const next = [newInc, ...prevInc];
              setDoc(doc(db, 'incidents', newInc.id), cleanForFirestore(newInc))
                .catch(err => console.warn('Firestore add incident:', err));
              return next;
            });
          }
        }
      }
    });

    // Run scoring calculation across all heats in this event
    const updatedEventObject = {
      ...event,
      heats: clonedHeats,
    };

    const { updatedHeats, isCompleted } = calculateEventResults(updatedEventObject);

    setEvents(prev => prev.map(e => {
      if (e.id === eventId) {
        const updated = {
          ...e,
          heats: updatedHeats,
          status: isCompleted ? ('COMPLETED' as const) : ('IN_PROGRESS' as const),
        };
        setDoc(doc(db, 'events', eventId), cleanForFirestore(updated))
          .catch(err => console.warn('Firestore saveHeatResults:', err));
        return updated;
      }
      return e;
    }));
  };

  // Official Minutes & Incidents
  const addIncident = (incident: Omit<IncidentReport, 'id' | 'timestamp'>) => {
    const newInc: IncidentReport = {
      ...incident,
      id: `inc-${Date.now()}`,
      timestamp: new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }),
    };
    setIncidents(prev => [newInc, ...prev]);
    setDoc(doc(db, 'incidents', newInc.id), cleanForFirestore(newInc))
      .catch(err => console.warn('Firestore addIncident:', err));
  };

  const updateIncident = (id: string, updates: Partial<IncidentReport>) => {
    setIncidents(prev => {
      const next = prev.map(inc => (inc.id === id ? { ...inc, ...updates } : inc));
      const target = next.find(inc => inc.id === id);
      if (target) {
        setDoc(doc(db, 'incidents', id), cleanForFirestore(target))
          .catch(err => console.warn('Firestore updateIncident:', err));
      }
      return next;
    });
  };

  const deleteIncident = (id: string) => {
    setIncidents(prev => prev.filter(i => i.id !== id));
    deleteDoc(doc(db, 'incidents', id))
      .catch(err => console.warn('Firestore deleteIncident:', err));
  };

  const updateOfficialMinutes = (updates: Partial<OfficialMinutes>) => {
    setOfficialMinutes(prev => {
      const next = { ...prev, ...updates };
      setDoc(doc(db, 'officialMinutes', 'main'), cleanForFirestore(next))
        .catch(err => console.warn('Firestore updateOfficialMinutes:', err));
      return next;
    });
  };

  // Cloud Actions
  const loginWithGoogle = async () => {
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err: any) {
      if (err?.code === 'auth/unauthorized-domain') {
        alert(
          `Domain ${window.location.hostname} belum dimasukkan ke Authorized Domains Firebase Auth.\n\n` +
          `Namun sinkronisasi Realtime Cloud Firestore SUDAH AKTIF secara otomatis tanpa perlu login!\n` +
          `Semua perubahan pendaftar, hasil, dan nomor lomba langsung tersinkronkan antar perangkat.`
        );
      } else {
        console.warn('Google Sign In:', err);
      }
    }
  };

  const logoutGoogle = async () => {
    try {
      await signOut(auth);
    } catch (err: any) {
      console.warn('Google Sign Out:', err);
    }
  };

  // Helper to commit Firestore batch writes/deletes safely in chunks (< 500 ops limit)
  const commitFirestoreOperations = async (
    ops: Array<{ type: 'set'; path: [string, string]; data: unknown } | { type: 'delete'; path: [string, string] }>
  ) => {
    const CHUNK_SIZE = 400;
    for (let i = 0; i < ops.length; i += CHUNK_SIZE) {
      const batch = writeBatch(db);
      const chunk = ops.slice(i, i + CHUNK_SIZE);
      chunk.forEach(op => {
        const ref = doc(db, op.path[0], op.path[1]);
        if (op.type === 'set') {
          batch.set(ref, cleanForFirestore(op.data));
        } else {
          batch.delete(ref);
        }
      });
      await batch.commit();
    }
  };

  const syncAllToCloud = async (): Promise<boolean> => {
    setIsSyncing(true);
    try {
      const ops: Array<{ type: 'set'; path: [string, string]; data: unknown } | { type: 'delete'; path: [string, string] }> = [
        { type: 'set', path: ['championships', 'main'], data: championship },
        ...clubs.map(c => ({ type: 'set' as const, path: ['clubs', c.id] as [string, string], data: c })),
        ...athletes.map(a => ({ type: 'set' as const, path: ['athletes', a.id] as [string, string], data: a })),
        ...events.map(e => ({ type: 'set' as const, path: ['events', e.id] as [string, string], data: e })),
        ...incidents.map(inc => ({ type: 'set' as const, path: ['incidents', inc.id] as [string, string], data: inc })),
        { type: 'set', path: ['officialMinutes', 'main'], data: officialMinutes },
        { type: 'set', path: ['settings', 'config'], data: { customStrokes, customAgeGroups } },
      ];
      await commitFirestoreOperations(ops);
      setIsSyncing(false);
      return true;
    } catch (err) {
      setIsSyncing(false);
      console.warn('Firestore syncAllToCloud error:', err);
      return false;
    }
  };

  const restoreFullDatabase = async (
    data: ChampionshipRawDatabase,
    syncToCloud: boolean = true
  ): Promise<boolean> => {
    try {
      const nextChampionship: ChampionshipInfo = {
        ...INITIAL_CHAMPIONSHIP,
        ...data.championship,
      };
      const nextClubs: Club[] = Array.isArray(data.clubs) ? data.clubs : [];
      const nextAthletes: Athlete[] = Array.isArray(data.athletes) ? data.athletes : [];
      const nextEvents: SwimEvent[] = Array.isArray(data.events)
        ? [...data.events].sort((a, b) => a.eventNumber - b.eventNumber)
        : [];
      const nextIncidents: IncidentReport[] = Array.isArray(data.incidents) ? data.incidents : [];
      const nextMinutes: OfficialMinutes = data.officialMinutes || INITIAL_OFFICIAL_MINUTES;
      const nextStrokes: StrokeConfig[] =
        Array.isArray(data.customStrokes) && data.customStrokes.length > 0 ? data.customStrokes : customStrokes;
      const nextAgeGroups: CustomAgeGroupConfig[] =
        Array.isArray(data.customAgeGroups) && data.customAgeGroups.length > 0 ? data.customAgeGroups : customAgeGroups;

      // Update local React state immediately
      setChampionship(nextChampionship);
      setClubs(nextClubs);
      setAthletes(nextAthletes);
      setEvents(nextEvents);
      setIncidents(nextIncidents);
      setOfficialMinutes(nextMinutes);
      setCustomStrokes(nextStrokes);
      setCustomAgeGroups(nextAgeGroups);
      if (nextEvents.length > 0) {
        setSelectedEventId(nextEvents[0].id);
      }

      if (syncToCloud) {
        setIsSyncing(true);
        try {
          const ops: Array<{ type: 'set'; path: [string, string]; data: unknown } | { type: 'delete'; path: [string, string] }> = [];

          // Remove stale documents in Firestore collections so cloud matches pulled spreadsheet cleanly
          const collectionsToPrune: Array<{ name: string; keepIds: Set<string> }> = [
            { name: 'clubs', keepIds: new Set(nextClubs.map(c => c.id)) },
            { name: 'athletes', keepIds: new Set(nextAthletes.map(a => a.id)) },
            { name: 'events', keepIds: new Set(nextEvents.map(e => e.id)) },
            { name: 'incidents', keepIds: new Set(nextIncidents.map(inc => inc.id)) },
          ];

          for (const col of collectionsToPrune) {
            const snap = await getDocs(collection(db, col.name));
            snap.forEach(docSnap => {
              if (!col.keepIds.has(docSnap.id)) {
                ops.push({ type: 'delete', path: [col.name, docSnap.id] });
              }
            });
          }

          // Upsert all restored documents
          ops.push({ type: 'set', path: ['championships', 'main'], data: nextChampionship });
          nextClubs.forEach(c => ops.push({ type: 'set', path: ['clubs', c.id], data: c }));
          nextAthletes.forEach(a => ops.push({ type: 'set', path: ['athletes', a.id], data: a }));
          nextEvents.forEach(e => ops.push({ type: 'set', path: ['events', e.id], data: e }));
          nextIncidents.forEach(inc => ops.push({ type: 'set', path: ['incidents', inc.id], data: inc }));
          ops.push({ type: 'set', path: ['officialMinutes', 'main'], data: nextMinutes });
          ops.push({
            type: 'set',
            path: ['settings', 'config'],
            data: { customStrokes: nextStrokes, customAgeGroups: nextAgeGroups },
          });

          await commitFirestoreOperations(ops);
        } catch (cloudErr) {
          console.warn('Firestore sync after restoreFullDatabase error:', cloudErr);
        } finally {
          setIsSyncing(false);
        }
      }

      return true;
    } catch (err) {
      console.error('restoreFullDatabase error:', err);
      return false;
    }
  };

  // Computations
  const clubMedalTally = useMemo(() => {
    return calculateClubMedalTally(clubs, events, athletes);
  }, [clubs, events, athletes]);

  const bestSwimmers = useMemo(() => {
    return calculateBestSwimmers(athletes, events, clubs);
  }, [athletes, events, clubs]);

  const recordBreakers = useMemo(() => {
    const list: { eventTitle: string; athleteName: string; clubName: string; oldRecord: string; newTime: string }[] = [];
    const athleteMap = new Map(athletes.map(a => [a.id, a]));
    const clubMap = new Map(clubs.map(c => [c.id, c]));

    events.forEach(evt => {
      evt.heats.forEach(h => {
        h.lanes.forEach(l => {
          if (l.isNewRecord && l.finalTime && evt.meetRecord) {
            const ath = athleteMap.get(l.athleteId);
            const clb = ath ? clubMap.get(ath.clubId) : undefined;
            list.push({
              eventTitle: evt.title,
              athleteName: ath ? ath.name : 'Unknown Swimmer',
              clubName: clb ? clb.name : 'Independen',
              oldRecord: evt.meetRecord.time,
              newTime: l.finalTime,
            });
          }
        });
      });
    });
    return list;
  }, [events, athletes, clubs]);

  // Reset to default data
  const resetToDefaultData = () => {
    setChampionship(INITIAL_CHAMPIONSHIP);
    setClubs(INITIAL_CLUBS);
    setAthletes(INITIAL_ATHLETES);
    setEvents(INITIAL_EVENTS);
    setIncidents(INITIAL_INCIDENTS);
    setOfficialMinutes(INITIAL_OFFICIAL_MINUTES);
    setSelectedEventId('evt-101');
    localStorage.removeItem(`${STORAGE_KEY}_championship`);
    localStorage.removeItem(`${STORAGE_KEY}_clubs`);
    localStorage.removeItem(`${STORAGE_KEY}_athletes`);
    localStorage.removeItem(`${STORAGE_KEY}_events`);
    localStorage.removeItem(`${STORAGE_KEY}_incidents`);
    localStorage.removeItem(`${STORAGE_KEY}_minutes`);
    localStorage.removeItem(`${STORAGE_KEY}_strokes`);
    localStorage.removeItem(`${STORAGE_KEY}_age_groups`);
    setCustomStrokes(INITIAL_STROKES);
    setCustomAgeGroups(INITIAL_CUSTOM_AGE_GROUPS);
  };

  const exportDatabaseJSON = () => {
    const data = {
      version: '1.0',
      exportDate: new Date().toISOString(),
      championship,
      clubs,
      athletes,
      events,
      incidents,
      officialMinutes,
      customStrokes,
      customAgeGroups,
    };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const titleClean = (championship.name || 'Kejuaraan').replace(/[^a-zA-Z0-9]/g, '_').slice(0, 30);
    a.download = `SwimRace_${titleClean}_${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const importDatabaseJSON = (jsonString: string): boolean => {
    try {
      const data = JSON.parse(jsonString);
      if (data.championship && Array.isArray(data.athletes) && Array.isArray(data.events)) {
        setChampionship(data.championship);
        setClubs(data.clubs || []);
        setAthletes(data.athletes || []);
        setEvents(data.events || []);
        setIncidents(data.incidents || []);
        setOfficialMinutes(data.officialMinutes || INITIAL_OFFICIAL_MINUTES);
        if (Array.isArray(data.customStrokes)) setCustomStrokes(data.customStrokes);
        if (Array.isArray(data.customAgeGroups)) setCustomAgeGroups(data.customAgeGroups);
        return true;
      }
      return false;
    } catch {
      return false;
    }
  };

  return (
    <SwimDataContext.Provider
      value={{
        activeTab,
        setActiveTab,
        userRole,
        setUserRole,
        selectedEventId,
        setSelectedEventId,
        activePrintDoc,
        openPrintModal,
        closePrintModal,
        printTargetEventId,
        printTargetClubId,
        setPrintTargetClubId,
        printTargetAgeGroup,
        championship,
        updateChampionship,
        clubs,
        athletes,
        events,
        incidents,
        officialMinutes,
        addClub,
        updateClub,
        deleteClub,
        addAthlete,
        updateAthlete,
        deleteAthlete,
        addEventsToExistingAthlete,
        addLateAthlete,
        deleteAllAthletes,
        importBulkAthletes,
        addEvent,
        updateEvent,
        deleteEvent,
        runAutoSeedingForEvent,
        runAutoSeedingForAllEvents,
        reassignLane,
        saveHeatResults,
        addIncident,
        updateIncident,
        deleteIncident,
        updateOfficialMinutes,
        clubMedalTally,
        bestSwimmers,
        recordBreakers,
        customStrokes,
        customAgeGroups,
        addCustomStroke,
        updateCustomStroke,
        deleteCustomStroke,
        resetDefaultStrokes,
        addCustomAgeGroup,
        updateCustomAgeGroup,
        deleteCustomAgeGroup,
        resetDefaultAgeGroups,
        getStrokeLabel,
        getAgeGroupLabel,
        getEventAgeGroupsLabel,
        resetToDefaultData,
        exportDatabaseJSON,
        importDatabaseJSON,
        currentUser,
        isCloudConnected,
        isSyncing,
        loginWithGoogle,
        logoutGoogle,
        syncAllToCloud,
        restoreFullDatabase,
        googleAppsScriptUrl,
        setGoogleAppsScriptUrl,
        lastSpreadsheetSync,
        setLastSpreadsheetSync,
        lastSpreadsheetPull,
        setLastSpreadsheetPull,
      }}
    >
      {children}
    </SwimDataContext.Provider>
  );
};

export const useSwimData = () => {
  const context = useContext(SwimDataContext);
  if (!context) {
    throw new Error('useSwimData must be used within a SwimDataProvider');
  }
  return context;
};
