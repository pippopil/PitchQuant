import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import {
  Bell,
  Database,
  Download,
  Moon,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Search,
  Sun,
  X,
} from 'lucide-react';
import { auth, googleProvider } from './firebase';
import { INITIAL_MATCHES } from './data/matchesData';
import {
  analyzeMatch,
  filterAlertsByMinRoi,
  roundTo,
  simulateMatchTick,
} from './ml/goalModel';
import { resolveSignalOutcome } from './ml/signalStats';
import {
  getAggregatedMatches,
  mergeExternalBookmakerEvents,
  recheckSingleMatch,
  type ImportedFeedBundle,
} from '../server/parsers/aggregator';
import type { ParsedMatchEvent } from '../server/parsers/types';
import { fetchFlashscoreMatchStats } from '../server/parsers/flashscore';
import {
  compareXgGapWithLeagueBaseline,
  validateScoreVsStats,
} from '../server/parsers/scoreValidator';
import {
  DEFAULT_PREFERENCES,
  acknowledgeAlertInCloud,
  deletePickFromCloud,
  ensureUserPreferences,
  saveAlertToCloud,
  savePickToCloud,
  subscribeSavedPicks,
  subscribeSignalAlerts,
  subscribeUserPreferences,
  updatePickStatusInCloud,
  updateUserPreferencesInCloud,
} from './services/syncService';
import {
  configureBackgroundMonitor,
  dispatchValuePushNotification,
  getNotificationPermissionState,
  requestPushPermission,
  type NotificationPermissionState,
} from './services/notificationService';
import type {
  FootballMatch,
  MarketSide,
  MatchAnalysis,
  SavedPick,
  SignalAlert,
  SourceConnectorStatus,
  UserPreferences,
} from './types/analytics';
import { MatchDetailPanel } from './components/MatchDetailPanel';
import { SignalsView } from './components/SignalsView';
import { SavedPicksView } from './components/SavedPicksView';
import { ModelBacktestView } from './components/ModelBacktestView';
import { DataSourcesView } from './components/DataSourcesView';
import { CustomMatchModal } from './components/CustomMatchModal';
import { PWAInstallButton } from './components/PWAInstallButton';
import { OfflineIndicator } from './components/OfflineIndicator';
import { XgGapBar } from './components/XgGapBar';

type ActiveTab = 'matches' | 'signals' | 'picks' | 'sources' | 'model';
type MatchFilter = 'all' | 'live' | 'prematch' | 'value';

const LS_PREFS_KEY = 'pitchquant_prefs_v1';
const LS_PICKS_KEY = 'pitchquant_picks_v1';
const LS_ALERTS_KEY = 'pitchquant_alerts_v1';
const LS_OVER_FOCUS_KEY = 'pitchquant_over_focus_v1';
const LS_IMPORTED_FEEDS_KEY = 'pitchquant_imported_feeds_v1';
const LS_CUSTOM_URLS_KEY = 'pitchquant_custom_feed_urls_v1';

function loadLocal<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('matches');
  const [matchFilter, setMatchFilter] = useState<MatchFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [matches, setMatches] = useState<FootballMatch[]>([]);
  const [selectedMatchId, setSelectedMatchId] = useState<string>('');
  const [isInitialLoading, setIsInitialLoading] = useState<boolean>(true);
  const [liveStreamActive, setLiveStreamActive] = useState<boolean>(true);
  const [onlyCriticalXgGap, setOnlyCriticalXgGap] = useState<boolean>(false);
  const [isCustomModalOpen, setIsCustomModalOpen] = useState<boolean>(false);

  const [prefs, setPrefs] = useState<Omit<UserPreferences, 'ownerId'>>(() => ({
    ...DEFAULT_PREFERENCES,
    ...loadLocal<Partial<Omit<UserPreferences, 'ownerId'>>>(LS_PREFS_KEY, DEFAULT_PREFERENCES),
  }));
  const [savedPicks, setSavedPicks] = useState<SavedPick[]>(() =>
    loadLocal<SavedPick[]>(LS_PICKS_KEY, [])
  );
  const [alerts, setAlerts] = useState<SignalAlert[]>(() =>
    loadLocal<SignalAlert[]>(LS_ALERTS_KEY, [])
  );
  const [onlyOverFocus, setOnlyOverFocus] = useState<boolean>(() =>
    loadLocal<boolean>(LS_OVER_FOCUS_KEY, true)
  );

  const [user, setUser] = useState<User | null>(null);
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [permissionState, setPermissionState] = useState<NotificationPermissionState>(() =>
    getNotificationPermissionState()
  );
  const [bannerAlert, setBannerAlert] = useState<SignalAlert | null>(null);
  const [sources, setSources] = useState<SourceConnectorStatus[]>([]);
  const [fetchedAtIso, setFetchedAtIso] = useState<string | null>(null);
  const [isRefreshingParsers, setIsRefreshingParsers] = useState<boolean>(false);
  const [isRefreshingStats, setIsRefreshingStats] = useState<boolean>(false);
  const [isRecheckingScore, setIsRecheckingScore] = useState<boolean>(false);
  const [importedFeeds, setImportedFeeds] = useState<ImportedFeedBundle>(() =>
    loadLocal<ImportedFeedBundle>(LS_IMPORTED_FEEDS_KEY, {})
  );
  const [customUrls, setCustomUrls] = useState<Partial<Record<'betboom' | '1xstavka', string>>>(
    () => loadLocal<Partial<Record<'betboom' | '1xstavka', string>>>(LS_CUSTOM_URLS_KEY, {})
  );

  const alertedKeysRef = useRef<Set<string>>(new Set());
  const statsFetchedAtRef = useRef<Map<string, number>>(new Map());
  const scoreRecheckKeysRef = useRef<Set<string>>(new Set());
  const importedFeedsRef = useRef<ImportedFeedBundle>(importedFeeds);
  const rawSnapshotRef = useRef<{ matches: FootballMatch[]; sources: SourceConnectorStatus[] }>({
    matches: [],
    sources: [],
  });

  useEffect(() => {
    importedFeedsRef.current = importedFeeds;
    localStorage.setItem(LS_IMPORTED_FEEDS_KEY, JSON.stringify(importedFeeds));
  }, [importedFeeds]);

  useEffect(() => {
    localStorage.setItem(LS_CUSTOM_URLS_KEY, JSON.stringify(customUrls));
  }, [customUrls]);

  // Apply Dark / Light class to <html> root cleanly
  useEffect(() => {
    const root = document.documentElement;
    if (prefs.theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    localStorage.setItem(LS_PREFS_KEY, JSON.stringify(prefs));
  }, [prefs]);

  // Persist local guest copies
  useEffect(() => {
    if (!user) {
      localStorage.setItem(LS_PICKS_KEY, JSON.stringify(savedPicks));
    }
  }, [savedPicks, user]);

  useEffect(() => {
    if (!user) {
      localStorage.setItem(LS_ALERTS_KEY, JSON.stringify(alerts));
    }
  }, [alerts, user]);

  // Persist resolved won/lost outcomes onto recorded signals so past stats survive feed rotation
  useEffect(() => {
    if (alerts.length === 0) return;
    let changed = false;
    const nextAlerts = alerts.map((a) => {
      if (a.outcome === 'won' || a.outcome === 'lost') return a;
      const resolved = resolveSignalOutcome(a, matches, savedPicks);
      if (resolved === 'won' || resolved === 'lost') {
        changed = true;
        return { ...a, outcome: resolved };
      }
      return a;
    });
    if (changed) {
      setAlerts(nextAlerts);
    }
  }, [alerts, matches, savedPicks]);

  useEffect(() => {
    localStorage.setItem(LS_OVER_FOCUS_KEY, JSON.stringify(onlyOverFocus));
  }, [onlyOverFocus]);

  // Configure Service Worker background monitor whenever preference changes
  useEffect(() => {
    void configureBackgroundMonitor(prefs.backgroundMonitor, prefs.valueThreshold);
  }, [prefs.backgroundMonitor, prefs.valueThreshold]);

  // Firebase Auth listener & Firestore cross-device real-time subscriptions
  useEffect(() => {
    if (typeof window !== 'undefined' && window.location.protocol === 'file:') {
      return;
    }
    let unsubPrefs: (() => void) | undefined;
    let unsubPicks: (() => void) | undefined;
    let unsubAlerts: (() => void) | undefined;

    const unsubAuth = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      if (unsubPrefs) unsubPrefs();
      if (unsubPicks) unsubPicks();
      if (unsubAlerts) unsubAlerts();

      if (nextUser && nextUser.emailVerified) {
        try {
          await ensureUserPreferences(nextUser.uid, prefs);
          // Sync any locally saved picks into Firestore on login
          const localGuestPicks = loadLocal<SavedPick[]>(LS_PICKS_KEY, []);
          for (const gPick of localGuestPicks) {
            await savePickToCloud(nextUser.uid, { ...gPick, ownerId: nextUser.uid });
          }

          unsubPrefs = subscribeUserPreferences(nextUser.uid, (cloudPrefs) => {
            setPrefs({
              theme: cloudPrefs.theme,
              valueThreshold: cloudPrefs.valueThreshold,
              minConfidence: cloudPrefs.minConfidence,
              minRoiThreshold: cloudPrefs.minRoiThreshold,
              backgroundMonitor: cloudPrefs.backgroundMonitor,
              pushEnabled: cloudPrefs.pushEnabled,
            });
          });
          unsubPicks = subscribeSavedPicks(nextUser.uid, (cloudPicks) => {
            setSavedPicks(cloudPicks);
          });
          unsubAlerts = subscribeSignalAlerts(nextUser.uid, (cloudAlerts) => {
            setAlerts(cloudAlerts);
          });
        } catch (err) {
          setAuthError(err instanceof Error ? err.message : 'Ошибка синхронизации.');
        }
      }
    });

    return () => {
      unsubAuth();
      if (unsubPrefs) unsubPrefs();
      if (unsubPicks) unsubPicks();
      if (unsubAlerts) unsubAlerts();
    };
  }, []);

  // Compute ML analysis for all matches
  const analysesByMatch = useMemo(() => {
    const map = new Map<string, MatchAnalysis>();
    for (const m of matches) {
      map.set(m.id, analyzeMatch(m));
    }
    return map;
  }, [matches]);

  // Evaluate Value Edge signals across all matches (prioritizing ТБ markets and historical ROI)
  const scanForValueSignals = useCallback(
    async (matchList: FootballMatch[], threshold: number, minConf: number, minRoi: number) => {
      for (const m of matchList) {
        if (m.status === 'finished') continue;
        const analysis = analyzeMatch(m);
        const top = analysis.topRecommendation;
        if (!top || top.isSkip) continue;
        if (onlyOverFocus && top.marketType !== 'over') continue;
        if (top.valueEdge >= threshold && top.probability >= minConf && top.potentialRoi >= minRoi) {
          const dedupeKey = `${m.id}_${top.label}`;
          if (alertedKeysRef.current.has(dedupeKey)) continue;
          alertedKeysRef.current.add(dedupeKey);

          const alert: SignalAlert = {
            id: `sig_${m.id}_${Date.now()}`,
            ownerId: user?.uid ?? 'guest',
            matchId: m.id,
            matchLabel: `${m.homeTeam.name} — ${m.awayTeam.name}`,
            marketLabel: top.label,
            valueEdge: top.valueEdge,
            potentialRoi: top.potentialRoi,
            bookmakerOdds: top.bookmakerOdds,
            modelProbability: top.probability,
            acknowledged: false,
            createdAtIso: new Date().toISOString(),
          };

          setAlerts((prev) => [alert, ...prev].slice(0, 40));
          setBannerAlert(alert);

          if (prefs.pushEnabled || permissionState === 'granted') {
            void dispatchValuePushNotification(alert);
          }

          if (user && user.emailVerified) {
            void saveAlertToCloud(user.uid, alert);
          }
          break; // Trigger at most one fresh alert per tick to avoid flooding
        }
      }
    },
    [user, prefs.pushEnabled, permissionState, onlyOverFocus]
  );

  const loadLiveParsers = useCallback(
    async (forceRefresh = false) => {
      setIsRefreshingParsers(true);
      const isFileProtocol =
        typeof window !== 'undefined' && window.location.protocol === 'file:';

      const applySnapshot = (data: {
        matches?: FootballMatch[];
        sources?: SourceConnectorStatus[];
        fetchedAtIso?: string;
      }) => {
        const incomingMatches = Array.isArray(data.matches) ? data.matches : [];
        const incomingSources = Array.isArray(data.sources) ? data.sources : [];
        rawSnapshotRef.current = {
          matches: incomingMatches.length > 0 ? incomingMatches : rawSnapshotRef.current.matches,
          sources: incomingSources.length > 0 ? incomingSources : rawSnapshotRef.current.sources,
        };

        const merged = mergeExternalBookmakerEvents(
          rawSnapshotRef.current.matches,
          rawSnapshotRef.current.sources,
          importedFeedsRef.current
        );

        if (merged.sources.length > 0) {
          setSources(merged.sources);
        }
        if (data.fetchedAtIso) {
          setFetchedAtIso(data.fetchedAtIso);
        }
        if (merged.matches.length > 0) {
          setMatches((prev) => {
            const customMatches = prev.filter((m) => m.id.startsWith('custom-'));
            return [...customMatches, ...merged.matches];
          });
          setSelectedMatchId((prevId) => {
            if (!prevId) return '';
            if (prevId.startsWith('custom-')) return prevId;
            const stillExists = merged.matches.some((m) => m.id === prevId);
            return stillExists ? prevId : '';
          });
          void scanForValueSignals(
            merged.matches,
            prefs.valueThreshold,
            prefs.minConfidence,
            prefs.minRoiThreshold
          );
        }
      };

      try {
        if (!isFileProtocol) {
          try {
            const resp = await fetch(
              forceRefresh ? '/api/parsers/refresh' : '/api/matches/live',
              { method: forceRefresh ? 'POST' : 'GET' }
            );
            if (resp.ok) {
              const data = (await resp.json()) as {
                matches?: FootballMatch[];
                sources?: SourceConnectorStatus[];
                fetchedAtIso?: string;
              };
              applySnapshot(data);
              return;
            }
          } catch {
            // Fall through to direct browser parser mode if backend API is unavailable
          }
        }

        // Direct browser mode (no Node.js server required)
        const browserData = await getAggregatedMatches(forceRefresh);
        applySnapshot(browserData);
      } catch {
        // Offline or network blocked; keep current matches
      } finally {
        setIsRefreshingParsers(false);
        setIsInitialLoading(false);
      }
    },
    [prefs.valueThreshold, prefs.minConfidence, prefs.minRoiThreshold, scanForValueSignals]
  );

  const handleImportFeedEvents = useCallback(
    (sourceId: 'betboom' | '1xstavka', events: ParsedMatchEvent[], endpointHost: string) => {
      const nextBundle: ImportedFeedBundle = {
        ...importedFeedsRef.current,
        [sourceId]: {
          events,
          updatedAtIso: new Date().toISOString(),
          endpointHost,
        },
      };
      importedFeedsRef.current = nextBundle;
      setImportedFeeds(nextBundle);

      const merged = mergeExternalBookmakerEvents(
        rawSnapshotRef.current.matches,
        rawSnapshotRef.current.sources,
        nextBundle
      );
      if (merged.sources.length > 0) setSources(merged.sources);
      if (merged.matches.length > 0) {
        setMatches((prev) => {
          const customMatches = prev.filter((m) => m.id.startsWith('custom-'));
          return [...customMatches, ...merged.matches];
        });
      }
    },
    []
  );

  const handleSaveCustomUrl = useCallback((sourceId: 'betboom' | '1xstavka', url: string) => {
    setCustomUrls((prev) => ({
      ...prev,
      [sourceId]: url || undefined,
    }));
  }, []);

  const handleClearImportedFeed = useCallback(
    (sourceId: 'betboom' | '1xstavka') => {
      const nextBundle: ImportedFeedBundle = { ...importedFeedsRef.current };
      delete nextBundle[sourceId];
      importedFeedsRef.current = nextBundle;
      setImportedFeeds(nextBundle);

      const merged = mergeExternalBookmakerEvents(
        rawSnapshotRef.current.matches,
        rawSnapshotRef.current.sources,
        nextBundle
      );
      if (merged.sources.length > 0) setSources(merged.sources);
      if (merged.matches.length > 0) {
        setMatches((prev) => {
          const customMatches = prev.filter((m) => m.id.startsWith('custom-'));
          return [...customMatches, ...merged.matches];
        });
      }
      void loadLiveParsers(true);
    },
    [loadLiveParsers]
  );

  // Fetch real parser feeds on initial boot
  useEffect(() => {
    void loadLiveParsers(false);
  }, []);

  const handleRefreshFlashscoreStats = useCallback(
    async (matchId: string, flashscoreId: string) => {
      setIsRefreshingStats(true);
      const isFileProtocol =
        typeof window !== 'undefined' && window.location.protocol === 'file:';

      type LiveStatsPatch = {
        possessionHome?: number;
        shotsOnTargetHome?: number;
        shotsOnTargetAway?: number;
        cornersHome?: number;
        cornersAway?: number;
        dangerousAttacksHome?: number;
        dangerousAttacksAway?: number;
        xgHome?: number;
        xgAway?: number;
      };

      const applyStats = (stats: LiveStatsPatch) => {
        statsFetchedAtRef.current.set(flashscoreId, Date.now());
        setMatches((prev) =>
          prev.map((m) => {
            if (m.id !== matchId) return m;
            return {
              ...m,
              live: {
                ...m.live,
                homeXG: stats.xgHome ?? m.live.homeXG,
                awayXG: stats.xgAway ?? m.live.awayXG,
                homeShotsOnTarget: stats.shotsOnTargetHome ?? m.live.homeShotsOnTarget,
                awayShotsOnTarget: stats.shotsOnTargetAway ?? m.live.awayShotsOnTarget,
                homeCorners: stats.cornersHome ?? m.live.homeCorners,
                awayCorners: stats.cornersAway ?? m.live.awayCorners,
                homeDangerousAttacks: stats.dangerousAttacksHome ?? m.live.homeDangerousAttacks,
                awayDangerousAttacks: stats.dangerousAttacksAway ?? m.live.awayDangerousAttacks,
                possessionHome: stats.possessionHome ?? m.live.possessionHome,
              },
            };
          })
        );
      };

      try {
        if (!isFileProtocol) {
          try {
            const resp = await fetch(`/api/matches/stats/${encodeURIComponent(flashscoreId)}`);
            if (resp.ok) {
              const payload = (await resp.json()) as { stats?: LiveStatsPatch };
              if (payload.stats) {
                applyStats(payload.stats);
                return;
              }
            }
          } catch {
            // Fall through to direct Flashscore fetch
          }
        }

        const directStats = await fetchFlashscoreMatchStats(flashscoreId);
        if (directStats) {
          applyStats(directStats);
        }
      } catch {
        // Ignore transient network error on optional stats refresh
      } finally {
        setIsRefreshingStats(false);
      }
    },
    []
  );

  const handleRecheckScore = useCallback(async (targetMatch: FootballMatch) => {
    setIsRecheckingScore(true);
    const isFileProtocol =
      typeof window !== 'undefined' && window.location.protocol === 'file:';
    const recheckKey = `${targetMatch.id}_${targetMatch.live.homeGoals}:${targetMatch.live.awayGoals}`;
    scoreRecheckKeysRef.current.add(recheckKey);

    try {
      if (!isFileProtocol && !targetMatch.id.startsWith('custom-')) {
        try {
          const resp = await fetch('/api/matches/recheck', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ match: targetMatch }),
          });
          if (resp.ok) {
            const payload = (await resp.json()) as { match?: FootballMatch };
            if (payload.match) {
              setMatches((prev) =>
                prev.map((m) => (m.id === targetMatch.id ? payload.match! : m))
              );
              return;
            }
          }
        } catch {
          // Fall through to direct browser parser recheck
        }
      }

      const verified = await recheckSingleMatch(targetMatch);
      setMatches((prev) => prev.map((m) => (m.id === targetMatch.id ? verified : m)));
    } catch {
      // Preserve existing state if offline
    } finally {
      setIsRecheckingScore(false);
    }
  }, []);

  // Poll real live parser feed every 20s; never inject synthetic goals/odds into real parsed matches
  useEffect(() => {
    if (!liveStreamActive) return;
    const pollTimer = window.setInterval(() => {
      void loadLiveParsers(false);
    }, 20000);
    const tickTimer = window.setInterval(() => {
      setMatches((prev) => {
        const hasSandbox = prev.some(
          (m) =>
            m.status === 'live' &&
            (m.id.startsWith('custom-') || INITIAL_MATCHES.some((im) => im.id === m.id))
        );
        if (!hasSandbox) return prev;
        const next = prev.map((m) => {
          const isSandbox =
            m.id.startsWith('custom-') || INITIAL_MATCHES.some((im) => im.id === m.id);
          return isSandbox && m.status === 'live' ? simulateMatchTick(m).updated : m;
        });
        void scanForValueSignals(
          next,
          prefs.valueThreshold,
          prefs.minConfidence,
          prefs.minRoiThreshold
        );
        return next;
      });
    }, 10000);
    return () => {
      window.clearInterval(pollTimer);
      window.clearInterval(tickTimer);
    };
  }, [
    liveStreamActive,
    loadLiveParsers,
    prefs.valueThreshold,
    prefs.minConfidence,
    prefs.minRoiThreshold,
    scanForValueSignals,
  ]);

  // Listen to Service Worker background messages (heartbeat & notification click)
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
    const onMessage = (event: MessageEvent) => {
      const data = event.data;
      if (!data) return;
      if (data.type === 'BG_HEARTBEAT_CHECK') {
        void scanForValueSignals(
          matches,
          prefs.valueThreshold,
          prefs.minConfidence,
          prefs.minRoiThreshold
        );
      }
      if (data.type === 'OPEN_MATCH_FROM_NOTIFICATION' && data.matchId) {
        setSelectedMatchId(String(data.matchId));
        setActiveTab('matches');
      }
    };
    navigator.serviceWorker.addEventListener('message', onMessage);
    return () => navigator.serviceWorker.removeEventListener('message', onMessage);
  }, [
    matches,
    prefs.valueThreshold,
    prefs.minConfidence,
    prefs.minRoiThreshold,
    scanForValueSignals,
  ]);

  const handleUpdatePrefs = useCallback(
    (patch: Partial<Omit<UserPreferences, 'ownerId'>>) => {
      setPrefs((prev) => {
        const next = { ...prev, ...patch };
        if (user && user.emailVerified) {
          void updateUserPreferencesInCloud(user.uid, next);
        }
        return next;
      });
    },
    [user]
  );

  const handleSignIn = async () => {
    if (typeof window !== 'undefined' && window.location.protocol === 'file:') {
      setAuthError(
        'Облачная синхронизация Google работает при открытии по HTTP/HTTPS. В автономном файле прогнозы и настройки сохраняются локально в браузере.'
      );
      return;
    }
    setAuthBusy(true);
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Не удалось выполнить вход через Google.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleSignOut = async () => {
    setAuthBusy(true);
    try {
      await signOut(auth);
      setSavedPicks(loadLocal<SavedPick[]>(LS_PICKS_KEY, []));
      setAlerts(loadLocal<SignalAlert[]>(LS_ALERTS_KEY, []));
    } finally {
      setAuthBusy(false);
    }
  };

  const handleRequestPush = async () => {
    const res = await requestPushPermission();
    setPermissionState(res);
    if (res === 'granted') {
      handleUpdatePrefs({ pushEnabled: true, backgroundMonitor: true });
    }
  };

  const handleTestPush = async () => {
    const selected = matches.find((m) => m.id === selectedMatchId) ?? matches[0] ?? INITIAL_MATCHES[0];
    const analysis = analysesByMatch.get(selected.id) ?? analyzeMatch(selected);
    const openOver = analysis.markets
      .filter((mk) => mk.settledState === 'open')
      .sort((a, b) => b.overValueEdge - a.overValueEdge)[0];
    const top = analysis.topRecommendation;
    const useOverFallback = onlyOverFocus && top?.marketType !== 'over' && openOver;
    const testAlert: SignalAlert = {
      id: `test_${Date.now()}`,
      ownerId: user?.uid ?? 'guest',
      matchId: selected.id,
      matchLabel: `${selected.homeTeam.name} — ${selected.awayTeam.name}`,
      marketLabel: useOverFallback
        ? `ТБ ${openOver.line}`
        : top
          ? top.label
          : 'ТБ 2.5',
      valueEdge: useOverFallback
        ? openOver.overValueEdge
        : top
          ? top.valueEdge
          : 6.2,
      potentialRoi: useOverFallback
        ? openOver.overPotentialRoi
        : top
          ? top.potentialRoi
          : undefined,
      bookmakerOdds: useOverFallback
        ? openOver.overBookieOdds
        : top
          ? top.bookmakerOdds
          : 1.92,
      modelProbability: useOverFallback
        ? openOver.overProb
        : top
          ? top.probability
          : 55.4,
      acknowledged: false,
      createdAtIso: new Date().toISOString(),
    };
    setAlerts((prev) => [testAlert, ...prev].slice(0, 40));
    setBannerAlert(testAlert);
    await dispatchValuePushNotification(testAlert);
    if (user && user.emailVerified) {
      void saveAlertToCloud(user.uid, testAlert);
    }
  };

  const handleSavePick = (
    match: FootballMatch,
    analysis: MatchAnalysis,
    side: MarketSide,
    line: number
  ) => {
    const market = analysis.markets.find((m) => m.line === line);
    if (!market) return;
    const prob = side === 'over' ? market.overProb : market.underProb;
    const fair = side === 'over' ? market.overFairOdds : market.underFairOdds;
    const odds = side === 'over' ? market.overBookieOdds : market.underBookieOdds;
    const edge = side === 'over' ? market.overValueEdge : market.underValueEdge;

    const newPick: SavedPick = {
      id: `pick_${match.id}_${side}_${String(line).replace('.', '_')}_${Date.now()}`,
      ownerId: user?.uid ?? 'guest',
      matchId: match.id,
      matchLabel: `${match.homeTeam.name} — ${match.awayTeam.name}`,
      league: match.league,
      marketType: side,
      line,
      modelProbability: prob,
      fairOdds: fair,
      bookmakerOdds: odds,
      valueEdge: edge,
      status: 'active',
      isLiveSnapshot: match.status === 'live',
      minuteAtPick: match.live.minute,
      scoreAtPick: `${match.live.homeGoals}:${match.live.awayGoals}`,
      createdAtIso: new Date().toISOString(),
    };

    setSavedPicks((prev) => [newPick, ...prev]);
    if (user && user.emailVerified) {
      void savePickToCloud(user.uid, newPick);
    }
  };

  const handleUpdatePickStatus = (pickId: string, status: 'won' | 'lost' | 'void') => {
    setSavedPicks((prev) => prev.map((p) => (p.id === pickId ? { ...p, status } : p)));
    if (user && user.emailVerified) {
      void updatePickStatusInCloud(user.uid, pickId, status);
    }
  };

  const handleDeletePick = (pickId: string) => {
    setSavedPicks((prev) => prev.filter((p) => p.id !== pickId));
    if (user && user.emailVerified) {
      void deletePickFromCloud(user.uid, pickId);
    }
  };

  const handleAcknowledgeAlert = (alertId: string) => {
    setAlerts((prev) => prev.map((a) => (a.id === alertId ? { ...a, acknowledged: true } : a)));
    if (bannerAlert?.id === alertId) setBannerAlert(null);
    if (user && user.emailVerified) {
      void acknowledgeAlertInCloud(user.uid, alertId);
    }
  };

  const handleManualTick = (matchId: string) => {
    setMatches((prev) =>
      prev.map((m) => (m.id === matchId && m.status === 'live' ? simulateMatchTick(m).updated : m))
    );
  };

  const handleSimulateGoal = (matchId: string, team: 'home' | 'away') => {
    setMatches((prev) =>
      prev.map((m) => {
        if (m.id !== matchId || m.status !== 'live') return m;
        const nextLive = {
          ...m.live,
          homeGoals: team === 'home' ? m.live.homeGoals + 1 : m.live.homeGoals,
          awayGoals: team === 'away' ? m.live.awayGoals + 1 : m.live.awayGoals,
          homeXG: team === 'home' ? roundTo(m.live.homeXG + 0.42, 2) : m.live.homeXG,
          awayXG: team === 'away' ? roundTo(m.live.awayXG + 0.42, 2) : m.live.awayXG,
          homeShotsOnTarget:
            team === 'home' ? m.live.homeShotsOnTarget + 1 : m.live.homeShotsOnTarget,
          awayShotsOnTarget:
            team === 'away' ? m.live.awayShotsOnTarget + 1 : m.live.awayShotsOnTarget,
        };
        const updatedBase: FootballMatch = { ...m, live: nextLive };
        const evalAfter = analyzeMatch(updatedBase);
        const over25 = evalAfter.markets.find((mk) => mk.line === 2.5);
        const b25 = updatedBase.bookmakerLines.find((b) => b.line === 2.5);
        const nextTrend = [
          ...m.trendHistory,
          {
            minute: m.live.minute,
            modelOver25Prob: over25 ? over25.overProb : 99,
            marketOver25Implied: b25 ? roundTo((1 / b25.overOdds) * 100, 1) : 70,
            cumulativeXG: roundTo(nextLive.homeXG + nextLive.awayXG, 2),
            tempoIndex: evalAfter.momentumIndex,
            goalEvent: team,
          },
        ].slice(-24);
        return { ...updatedBase, trendHistory: nextTrend };
      })
    );
  };

  const handleAddCustomMatch = (newMatch: FootballMatch) => {
    setMatches((prev) => [newMatch, ...prev]);
    setSelectedMatchId(newMatch.id);
    setActiveTab('matches');
  };

  const leagueXgGapByMatch = useMemo(() => {
    const map = new Map<string, ReturnType<typeof compareXgGapWithLeagueBaseline>>();
    for (const m of matches) {
      map.set(
        m.id,
        compareXgGapWithLeagueBaseline({
          league: m.league,
          status: m.status,
          minute: m.live.minute,
          homeGoals: m.live.homeGoals,
          awayGoals: m.live.awayGoals,
          homeXG: m.live.homeXG,
          awayXG: m.live.awayXG,
          scoreValidationStatus: m.scoreValidation?.status,
        })
      );
    }
    return map;
  }, [matches]);

  const criticalAnomalyCount = useMemo(
    () =>
      matches.filter((m) => leagueXgGapByMatch.get(m.id)?.isCriticallyAnomalous).length,
    [matches, leagueXgGapByMatch]
  );

  const filteredMatches = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = matches.filter((m) => {
      const analysis = analysesByMatch.get(m.id);
      if (matchFilter === 'live' && m.status !== 'live') return false;
      if (matchFilter === 'prematch' && m.status !== 'prematch') return false;
      if (matchFilter === 'value') {
        const top = analysis?.topRecommendation;
        if (!top || top.isSkip || top.valueEdge < prefs.valueThreshold) return false;
        if (onlyOverFocus && top.marketType !== 'over') return false;
      }
      if (onlyCriticalXgGap && !leagueXgGapByMatch.get(m.id)?.isCriticallyAnomalous) {
        return false;
      }
      if (!q) return true;
      return (
        m.homeTeam.name.toLowerCase().includes(q) ||
        m.awayTeam.name.toLowerCase().includes(q) ||
        m.league.toLowerCase().includes(q)
      );
    });

    return [...list].sort((a, b) => {
      const aCustom = a.id.startsWith('custom-') ? 1 : 0;
      const bCustom = b.id.startsWith('custom-') ? 1 : 0;
      if (aCustom !== bCustom) return bCustom - aCustom;

      const anaA = analysesByMatch.get(a.id);
      const anaB = analysesByMatch.get(b.id);

      const getOverRank = (m: FootballMatch, ana?: MatchAnalysis) => {
        if (!ana) return -1000;
        const top = ana.topRecommendation;
        const openOver = ana.markets
          .filter((mk) => mk.settledState === 'open')
          .sort((x, y) => {
            const rankGrade = { A: 3, B: 2, C: 1, skip: 0 };
            const diff = rankGrade[y.overPassGrade] - rankGrade[x.overPassGrade];
            return diff !== 0 ? diff : y.overValueEdge - x.overValueEdge;
          })[0];
        const overEdge = openOver ? openOver.overValueEdge : -50;
        const overProb = openOver ? openOver.overProb : 0;
        const gradeBonus =
          top && !top.isSkip
            ? top.passGrade === 'A'
              ? 1200
              : top.passGrade === 'B'
                ? 700
                : 250
            : -300;
        const isOverTop = top && !top.isSkip && top.marketType === 'over' ? 220 : 0;
        const hasOverValue = overEdge >= prefs.valueThreshold && openOver?.overPassGrade !== 'skip' ? 400 : 0;
        const isLiveBonus = m.status === 'live' ? 24 : m.status === 'prematch' ? 4 : -800;
        return (
          gradeBonus +
          hasOverValue +
          isOverTop +
          overEdge * 5 +
          overProb * 0.6 +
          isLiveBonus
        );
      };

      return getOverRank(b, anaB) - getOverRank(a, anaA);
    });
  }, [matches, analysesByMatch, matchFilter, searchQuery, prefs.valueThreshold, onlyOverFocus]);

  const selectedMatch =
    matches.find((m) => m.id === selectedMatchId) ?? filteredMatches[0] ?? matches[0];
  const selectedAnalysis = selectedMatch
    ? analysesByMatch.get(selectedMatch.id) ?? analyzeMatch(selectedMatch)
    : undefined;

  // Auto-enrich selected live match from Flashscore stats endpoint (max once per 30s per match)
  useEffect(() => {
    const fsId = selectedMatch?.flashscoreId;
    if (!fsId || selectedMatch.status !== 'live') return;
    const lastTs = statsFetchedAtRef.current.get(fsId) ?? 0;
    if (Date.now() - lastTs < 30_000) return;
    void handleRefreshFlashscoreStats(selectedMatch.id, fsId);
  }, [selectedMatch?.id, selectedMatch?.flashscoreId, selectedMatch?.status, handleRefreshFlashscoreStats]);

  // Automatic forced recheck when client telemetry update exposes score-vs-xG impossibility
  useEffect(() => {
    if (!selectedMatch || selectedMatch.status !== 'live') return;
    if (selectedMatch.id.startsWith('custom-')) return;
    const validation = validateScoreVsStats({
      status: selectedMatch.status,
      minute: selectedMatch.live.minute,
      homeGoals: selectedMatch.live.homeGoals,
      awayGoals: selectedMatch.live.awayGoals,
      homeXG: selectedMatch.live.homeXG,
      awayXG: selectedMatch.live.awayXG,
      homeShotsOnTarget: selectedMatch.live.homeShotsOnTarget,
      awayShotsOnTarget: selectedMatch.live.awayShotsOnTarget,
      hasRealXGStats: selectedMatch.scoreValidation?.checkedSources.some((s) =>
        s.includes('Flashscore')
      ),
    });
    if (!validation.isAnomalous) return;
    const recheckKey = `${selectedMatch.id}_${selectedMatch.live.homeGoals}:${selectedMatch.live.awayGoals}`;
    if (scoreRecheckKeysRef.current.has(recheckKey)) return;
    if (
      selectedMatch.scoreValidation?.recheckTriggered &&
      selectedMatch.scoreValidation.status !== 'anomaly_flagged'
    ) {
      return;
    }
    void handleRecheckScore(selectedMatch);
  }, [
    selectedMatch,
    handleRecheckScore,
  ]);

  const unreadAlertsCount = filterAlertsByMinRoi(alerts, prefs.minRoiThreshold).filter(
    (a) => !a.acknowledged
  ).length;

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 dark:bg-[#090D16] dark:text-slate-100 transition-colors">
      {/* Top Bar Contract: Exactly 3 zones separated by gap-8 */}
      <header className="border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1321]">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Single text element wordmark */}
          <button
            type="button"
            onClick={() => setActiveTab('matches')}
            className="text-lg font-bold tracking-tight font-display text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0 cursor-pointer"
          >
            PitchQuant
          </button>

          {/* Zone 2: 4 concise single-line text links */}
          <nav
            aria-label="Основная навигация"
            className="hidden md:flex items-center gap-6 text-sm font-medium"
          >
            <button
              type="button"
              onClick={() => setActiveTab('matches')}
              className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === 'matches'
                  ? 'border-emerald-500 text-slate-900 dark:text-slate-100'
                  : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              Матчи и тоталы
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('signals')}
              className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === 'signals'
                  ? 'border-emerald-500 text-slate-900 dark:text-slate-100'
                  : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              Сигналы Value{unreadAlertsCount > 0 ? ` (${unreadAlertsCount})` : ''}
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('picks')}
              className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === 'picks'
                  ? 'border-emerald-500 text-slate-900 dark:text-slate-100'
                  : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              Мои прогнозы{savedPicks.length > 0 ? ` (${savedPicks.length})` : ''}
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('sources')}
              className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === 'sources'
                  ? 'border-emerald-500 text-slate-900 dark:text-slate-100'
                  : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              Источники
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('model')}
              className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === 'model'
                  ? 'border-emerald-500 text-slate-900 dark:text-slate-100'
                  : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              Модель ML
            </button>
          </nav>

          {/* Zone 3: 1 primary CTA */}
          <div className="shrink-0">
            {user ? (
              <button
                type="button"
                disabled={authBusy}
                onClick={handleSignOut}
                className="rounded-lg border border-slate-300 dark:border-slate-700 px-3.5 py-2 text-xs font-medium text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Выйти · {user.displayName?.split(' ')[0] ?? 'Профиль'}
              </button>
            ) : (
              <button
                type="button"
                disabled={authBusy}
                onClick={handleSignIn}
                className="rounded-lg bg-sky-600 px-4 py-2 text-xs font-medium text-white hover:bg-sky-500 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Синхронизация Google
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Mobile Nav Strip */}
      <div className="md:hidden border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1321] px-4 py-2 flex items-center gap-4 overflow-x-auto text-xs font-medium">
        {(
          [
            ['matches', 'Матчи'],
            ['signals', `Сигналы${unreadAlertsCount > 0 ? ` (${unreadAlertsCount})` : ''}`],
            ['picks', `Прогнозы (${savedPicks.length})`],
            ['sources', 'Источники'],
            ['model', 'Модель ML'],
          ] as Array<[ActiveTab, string]>
        ).map(([tab, label]) => (
          <button
            key={tab}
            type="button"
            onClick={() => setActiveTab(tab)}
            className={`py-1 border-b-2 whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === tab
                ? 'border-emerald-500 text-slate-900 dark:text-slate-100'
                : 'border-transparent text-slate-500 dark:text-slate-400'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Main Content */}
      <main className="max-w-[1440px] mx-auto px-4 sm:px-6 py-5 space-y-5">
        {/* Workspace Utility Toolbar (below header per Top Bar Contract) */}
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-200 dark:border-slate-800">
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => setLiveStreamActive((v) => !v)}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                liveStreamActive
                  ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                  : 'border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300'
              }`}
            >
              {liveStreamActive ? (
                <Pause className="w-3.5 h-3.5" />
              ) : (
                <Play className="w-3.5 h-3.5" />
              )}
              <span>{liveStreamActive ? 'Live-обновление: ВКЛ' : 'Live-обновление: ПАУЗА'}</span>
            </button>

            <button
              type="button"
              disabled={isRefreshingParsers}
              onClick={() => void loadLiveParsers(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] px-3 py-1.5 text-xs font-medium text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 text-emerald-500 ${isRefreshingParsers ? 'animate-spin' : ''}`} />
              <span>
                {isRefreshingParsers
                  ? 'Обновление линии...'
                  : `Парсеры: ${sources.filter((s) => s.status === 'online').length} актив.`}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('sources')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Database className="w-3.5 h-3.5 text-sky-500" />
              <span>Источники</span>
            </button>

            <button
              type="button"
              onClick={() => setIsCustomModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] px-3 py-1.5 text-xs font-medium text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Рассчитать свой матч</span>
            </button>

            <button
              type="button"
              onClick={permissionState === 'granted' ? () => setActiveTab('signals') : handleRequestPush}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Bell className="w-3.5 h-3.5 text-sky-500" />
              <span>
                {permissionState === 'granted' ? 'Push-сигналы активны' : 'Включить Push-сигналы'}
              </span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {typeof window !== 'undefined' && window.location.protocol !== 'file:' && (
              <a
                href="/pitchquant-standalone.html"
                download="PitchQuant.html"
                title="Скачать единый автономный HTML-файл (запуск локально без Node.js)"
                className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20 transition-colors whitespace-nowrap shrink-0"
              >
                <Download className="w-3.5 h-3.5 shrink-0" />
                <span>Скачать .html</span>
              </a>
            )}
            <PWAInstallButton />
            <button
              type="button"
              onClick={() =>
                handleUpdatePrefs({ theme: prefs.theme === 'dark' ? 'light' : 'dark' })
              }
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {prefs.theme === 'dark' ? (
                <>
                  <Sun className="w-3.5 h-3.5 text-amber-400" />
                  <span>Светлая тема</span>
                </>
              ) : (
                <>
                  <Moon className="w-3.5 h-3.5 text-slate-700" />
                  <span>Тёмная тема</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* Auth error feedback if popup blocked */}
        {authError && (
          <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-700 dark:text-rose-300 flex items-center justify-between gap-4">
            <span>{authError}</span>
            <button
              type="button"
              onClick={() => setAuthError(null)}
              aria-label="Скрыть ошибку входа"
              className="cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Live Value Signal Toast Banner */}
        {bannerAlert && (
          <div
            role="status"
            className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 flex flex-wrap items-center justify-between gap-3"
          >
            <div className="text-xs sm:text-sm text-slate-900 dark:text-slate-100 tabular-nums">
              <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                Обнаружен Value-сигнал{' '}
                {bannerAlert.valueEdge >= 0
                  ? `+${bannerAlert.valueEdge.toFixed(1)}%`
                  : `${bannerAlert.valueEdge.toFixed(1)}%`}
                :
              </span>{' '}
              {bannerAlert.matchLabel} ·{' '}
              <strong className="font-mono">{bannerAlert.marketLabel}</strong> по КФ{' '}
              <strong className="font-mono">{bannerAlert.bookmakerOdds.toFixed(2)}</strong> (модель{' '}
              {bannerAlert.modelProbability.toFixed(1)}%)
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setSelectedMatchId(bannerAlert.matchId);
                  setActiveTab('matches');
                  handleAcknowledgeAlert(bannerAlert.id);
                }}
                className="rounded-md bg-emerald-600 px-3 py-1 text-xs font-medium text-white hover:bg-emerald-500 cursor-pointer"
              >
                Открыть матч
              </button>
              <button
                type="button"
                onClick={() => handleAcknowledgeAlert(bannerAlert.id)}
                aria-label="Скрыть уведомление о сигнале"
                className="p-1 rounded text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        {/* Active View Routing */}
        {activeTab === 'matches' && (
          <div className="grid grid-cols-1 lg:grid-cols-[440px_1fr] gap-5 items-start">
            {/* Left Column: Filters + High-Density Match List */}
            <section
              aria-label="Список матчей"
              className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] overflow-hidden"
            >
              <div className="p-4 border-b border-slate-200 dark:border-slate-800 space-y-3">
                <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-900">
                  {(
                    [
                      ['all', 'Все'],
                      ['live', 'Live'],
                      ['prematch', 'Прематч'],
                      ['value', onlyOverFocus ? 'ТБ Value' : 'Value'],
                    ] as Array<[MatchFilter, string]>
                  ).map(([fKey, fLabel]) => (
                    <button
                      key={fKey}
                      type="button"
                      onClick={() => setMatchFilter(fKey)}
                      className={`flex-1 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                        matchFilter === fKey
                          ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                      }`}
                    >
                      {fLabel}
                    </button>
                  ))}
                </div>

                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Поиск команды или лиги..."
                    aria-label="Поиск матча по команде или лиге"
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 pl-9 pr-3 py-2 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400"
                  />
                </div>

                {(criticalAnomalyCount > 0 || onlyCriticalXgGap) && (
                  <button
                    type="button"
                    onClick={() => setOnlyCriticalXgGap((v) => !v)}
                    className={`w-full rounded-lg border px-3 py-1.5 text-xs font-medium flex items-center justify-between transition-colors cursor-pointer ${
                      onlyCriticalXgGap
                        ? 'border-rose-500/50 bg-rose-500/15 text-rose-700 dark:text-rose-300'
                        : 'border-rose-500/30 bg-rose-500/5 text-rose-700 dark:text-rose-300 hover:bg-rose-500/10'
                    }`}
                  >
                    <span>Крит. отклонения xG-разрыва от нормы лиги</span>
                    <span className="font-mono tabular-nums font-semibold">
                      {onlyCriticalXgGap ? `Фильтр ВКЛ (${criticalAnomalyCount})` : `${criticalAnomalyCount} матч.`}
                    </span>
                  </button>
                )}
              </div>

              {isInitialLoading && matches.length === 0 ? (
                <div className="p-8 text-center">
                  <p className="text-sm text-slate-600 dark:text-slate-300">
                    Загрузка реальных матчей с Фонбет и Flashscore...
                  </p>
                </div>
              ) : matches.length === 0 ? (
                <div className="p-8 text-center space-y-3">
                  <p className="text-sm text-slate-600 dark:text-slate-300">
                    Не удалось получить линию в реальном времени (сеть или прокси).
                  </p>
                  <div className="flex flex-wrap items-center justify-center gap-2">
                    <button
                      type="button"
                      onClick={() => void loadLiveParsers(true)}
                      className="rounded-lg border border-sky-500/40 bg-sky-500/10 px-3 py-1.5 text-xs font-medium text-sky-700 dark:text-sky-300 hover:bg-sky-500/20 cursor-pointer"
                    >
                      Повторить загрузку
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setMatches(INITIAL_MATCHES);
                        setSelectedMatchId(INITIAL_MATCHES[0].id);
                      }}
                      className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      Загрузить демо-матчи
                    </button>
                  </div>
                </div>
              ) : filteredMatches.length === 0 ? (
                <div className="p-8 text-center">
                  <p className="text-sm text-slate-600 dark:text-slate-300">
                    Матчи по выбранному фильтру не найдены.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setMatchFilter('all');
                      setSearchQuery('');
                    }}
                    className="mt-3 text-xs font-medium text-sky-600 dark:text-sky-400 hover:underline cursor-pointer"
                  >
                    Сбросить фильтры
                  </button>
                </div>
              ) : (
                <div className="divide-y divide-slate-200 dark:divide-slate-800">
                  {filteredMatches.map((m) => {
                    const analysis = analysesByMatch.get(m.id) ?? analyzeMatch(m);
                    const openOver = analysis.markets
                      .filter((mk) => mk.settledState === 'open')
                      .sort((a, b) => {
                        const rankGrade = { A: 3, B: 2, C: 1, skip: 0 };
                        const diff = rankGrade[b.overPassGrade] - rankGrade[a.overPassGrade];
                        return diff !== 0 ? diff : b.overValueEdge - a.overValueEdge;
                      })[0];
                    const top = analysis.topRecommendation;
                    const displayTop =
                      onlyOverFocus && top?.marketType !== 'over' && openOver
                        ? {
                            label: `ТБ ${openOver.line}`,
                            bookmakerOdds: openOver.overBookieOdds,
                            valueEdge: openOver.overValueEdge,
                            probability: openOver.overProb,
                            passGrade: openOver.overPassGrade,
                            isSkip: openOver.overPassGrade === 'skip',
                          }
                        : top;
                    const over25Market = analysis.markets.find((mk) => mk.line === 2.5);
                    const isSelected = selectedMatch?.id === m.id;
                    const isLive = m.status === 'live';
                    const leagueXg = leagueXgGapByMatch.get(m.id);
                    const isCriticalXg = Boolean(leagueXg?.isCriticallyAnomalous);

                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => setSelectedMatchId(m.id)}
                        className={`w-full text-left px-4 py-3.5 transition-colors cursor-pointer block ${
                          isCriticalXg
                            ? isSelected
                              ? 'bg-rose-500/15 dark:bg-rose-950/50 ring-1 ring-inset ring-rose-500/55'
                              : 'bg-rose-500/[0.06] dark:bg-rose-950/25 hover:bg-rose-500/10 dark:hover:bg-rose-950/40'
                            : isSelected
                              ? 'bg-sky-50/70 dark:bg-sky-950/30'
                              : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                          <span className="truncate">{m.league}</span>
                          <span
                            className={`font-mono tabular-nums font-medium shrink-0 ${
                              isCriticalXg
                                ? 'text-rose-600 dark:text-rose-400'
                                : isLive
                                  ? 'text-rose-600 dark:text-rose-400'
                                  : m.status === 'finished'
                                    ? 'text-slate-400'
                                    : 'text-slate-500 dark:text-slate-400'
                            }`}
                          >
                            {isCriticalXg ? 'Крит. xG · ' : ''}
                            {isLive
                              ? `Live ${m.live.minute}′`
                              : m.status === 'finished'
                                ? 'Завершён 90′'
                                : m.kickoffTime}
                          </span>
                        </div>

                        <div className="mt-1.5 flex items-center justify-between gap-3">
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                              {m.homeTeam.name} — {m.awayTeam.name}
                            </p>
                            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 font-mono tabular-nums">
                              λ {analysis.expectedTotalGoals.toFixed(2)} ·{' '}
                              {isLive
                                ? `xG ${(m.live.homeXG + m.live.awayXG).toFixed(2)}${
                                    openOver ? ` · ТБ ${openOver.line} ${openOver.overProb.toFixed(0)}%` : ''
                                  }`
                                : `ТБ 2.5 ${
                                    over25Market?.overProb.toFixed(0) ??
                                    openOver?.overProb.toFixed(0) ??
                                    '—'
                                  }%`}
                            </p>
                          </div>

                          <div className="text-right shrink-0">
                            {m.status !== 'prematch' && (
                              <p className="text-sm font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                                {m.live.homeGoals}:{m.live.awayGoals}
                                {m.scoreValidation?.status === 'anomaly_flagged' && (
                                  <span
                                    title={m.scoreValidation.reason}
                                    className="ml-1.5 text-[10px] font-medium text-amber-500"
                                  >
                                    !xG
                                  </span>
                                )}
                                {m.scoreValidation?.status === 'rechecked_corrected' && (
                                  <span
                                    title={m.scoreValidation.reason}
                                    className="ml-1.5 text-[10px] font-medium text-emerald-500"
                                  >
                                    ✓
                                  </span>
                                )}
                              </p>
                            )}
                            {displayTop && (
                              <p
                                className={`text-xs font-mono tabular-nums font-medium ${
                                  displayTop.isSkip
                                    ? 'text-slate-400 dark:text-slate-500'
                                    : displayTop.valueEdge >= prefs.valueThreshold
                                      ? 'text-emerald-600 dark:text-emerald-400'
                                      : 'text-slate-600 dark:text-slate-300'
                                }`}
                              >
                                {displayTop.isSkip
                                  ? `Пропуск · ${displayTop.label}`
                                  : `Кл.${displayTop.passGrade} · ${displayTop.label} · ${displayTop.bookmakerOdds.toFixed(2)} (${
                                      displayTop.valueEdge >= 0
                                        ? `+${displayTop.valueEdge}%`
                                        : `${displayTop.valueEdge}%`
                                    })`}
                              </p>
                            )}
                          </div>
                        </div>

                        <XgGapBar
                          league={m.league}
                          minute={m.live.minute}
                          status={m.status}
                          homeGoals={m.live.homeGoals}
                          awayGoals={m.live.awayGoals}
                          homeXG={m.live.homeXG}
                          awayXG={m.live.awayXG}
                          validationStatus={m.scoreValidation?.status}
                        />
                      </button>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Right Column: Focal Anchor Analytical Detail */}
            <section aria-label="Детальный разбор матча">
              {selectedMatch && selectedAnalysis ? (
                <MatchDetailPanel
                  match={selectedMatch}
                  analysis={selectedAnalysis}
                  savedPicks={savedPicks}
                  onlyOverFocus={onlyOverFocus}
                  onSavePick={handleSavePick}
                  onSimulateTick={handleManualTick}
                  onSimulateGoal={handleSimulateGoal}
                  onRefreshStats={handleRefreshFlashscoreStats}
                  isRefreshingStats={isRefreshingStats}
                  onRecheckScore={handleRecheckScore}
                  isRecheckingScore={isRecheckingScore}
                />
              ) : (
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-8 text-center">
                  <p className="text-sm text-slate-600 dark:text-slate-300">
                    {isInitialLoading
                      ? 'Синхронизация реальных матчей и тоталов...'
                      : 'Выберите матч из списка или обновите источники данных.'}
                  </p>
                </div>
              )}
            </section>
          </div>
        )}

        {activeTab === 'signals' && (
          <SignalsView
            alerts={alerts}
            matches={matches}
            savedPicks={savedPicks}
            prefs={prefs}
            permissionState={permissionState}
            onlyOverFocus={onlyOverFocus}
            onToggleOverFocus={() => setOnlyOverFocus((v) => !v)}
            onRequestPermission={handleRequestPush}
            onTestPush={handleTestPush}
            onUpdatePrefs={handleUpdatePrefs}
            onAcknowledgeAlert={handleAcknowledgeAlert}
            onOpenMatch={(matchId) => {
              setSelectedMatchId(matchId);
              setActiveTab('matches');
            }}
          />
        )}

        {activeTab === 'picks' && (
          <SavedPicksView
            picks={savedPicks}
            isSignedIn={Boolean(user)}
            userEmail={user?.email ?? null}
            onSignIn={handleSignIn}
            onUpdateStatus={handleUpdatePickStatus}
            onDeletePick={handleDeletePick}
            onOpenMatch={(matchId) => {
              setSelectedMatchId(matchId);
              setActiveTab('matches');
            }}
          />
        )}

        {activeTab === 'sources' && (
          <DataSourcesView
            sources={sources}
            fetchedAtIso={fetchedAtIso}
            isRefreshing={isRefreshingParsers}
            totalParsedMatches={matches.length}
            importedFeeds={importedFeeds}
            customUrls={customUrls}
            onRefresh={() => loadLiveParsers(true)}
            onImportFeedEvents={handleImportFeedEvents}
            onSaveCustomUrl={handleSaveCustomUrl}
            onClearImportedFeed={handleClearImportedFeed}
          />
        )}

        {activeTab === 'model' && (
          <ModelBacktestView
            minRoiThreshold={prefs.minRoiThreshold}
            onChangeMinRoi={(nextRoi) => handleUpdatePrefs({ minRoiThreshold: nextRoi })}
          />
        )}
      </main>

      <CustomMatchModal
        isOpen={isCustomModalOpen}
        onClose={() => setIsCustomModalOpen(false)}
        onAddMatch={handleAddCustomMatch}
      />

      <OfflineIndicator />
    </div>
  );
}
