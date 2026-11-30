import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import { auth, db } from '../firebase';
import type { SavedPick, SignalAlert, UserPreferences } from '../types/analytics';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

const VALID_ID_REGEX = /^[a-zA-Z0-9_-]+$/;

function sanitizeId(raw: string, maxLen = 128): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, maxLen);
  return cleaned.length > 0 && VALID_ID_REGEX.test(cleaned) ? cleaned : 'id_0';
}

function clampNum(v: number, min: number, max: number): number {
  if (!Number.isFinite(v)) return min;
  return Math.max(min, Math.min(max, v));
}

function truncateStr(s: string, minLen: number, maxLen: number, fallback: string): string {
  const trimmed = s.trim().slice(0, maxLen);
  return trimmed.length >= minLen ? trimmed : fallback;
}

export const DEFAULT_PREFERENCES: Omit<UserPreferences, 'ownerId'> = {
  theme: 'dark',
  valueThreshold: 4.5,
  minConfidence: 58,
  minRoiThreshold: 0,
  backgroundMonitor: true,
  pushEnabled: false,
};

export async function ensureUserPreferences(
  uid: string,
  seedPrefs?: Partial<UserPreferences>
): Promise<void> {
  const safeUid = sanitizeId(uid, 128);
  const path = `users/${safeUid}`;
  const ref = doc(db, 'users', safeUid);
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        ownerId: safeUid,
        theme: seedPrefs?.theme === 'light' ? 'light' : 'dark',
        valueThreshold: clampNum(seedPrefs?.valueThreshold ?? DEFAULT_PREFERENCES.valueThreshold, 0, 50),
        minConfidence: clampNum(seedPrefs?.minConfidence ?? DEFAULT_PREFERENCES.minConfidence, 30, 99),
        minRoiThreshold: clampNum(seedPrefs?.minRoiThreshold ?? DEFAULT_PREFERENCES.minRoiThreshold, -50, 150),
        backgroundMonitor: seedPrefs?.backgroundMonitor ?? DEFAULT_PREFERENCES.backgroundMonitor,
        pushEnabled: seedPrefs?.pushEnabled ?? DEFAULT_PREFERENCES.pushEnabled,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function updateUserPreferencesInCloud(
  uid: string,
  prefs: Omit<UserPreferences, 'ownerId'>
): Promise<void> {
  const safeUid = sanitizeId(uid, 128);
  const path = `users/${safeUid}`;
  await ensureUserPreferences(safeUid, prefs);
  try {
    await updateDoc(doc(db, 'users', safeUid), {
      theme: prefs.theme === 'light' ? 'light' : 'dark',
      valueThreshold: clampNum(prefs.valueThreshold, 0, 50),
      minConfidence: clampNum(prefs.minConfidence, 30, 99),
      minRoiThreshold: clampNum(prefs.minRoiThreshold, -50, 150),
      backgroundMonitor: Boolean(prefs.backgroundMonitor),
      pushEnabled: Boolean(prefs.pushEnabled),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export function subscribeUserPreferences(
  uid: string,
  onData: (prefs: UserPreferences) => void
): Unsubscribe {
  const safeUid = sanitizeId(uid, 128);
  const path = `users/${safeUid}`;
  return onSnapshot(
    doc(db, 'users', safeUid),
    (snap) => {
      if (!snap.exists()) return;
      const d = snap.data();
      onData({
        ownerId: safeUid,
        theme: d.theme === 'light' ? 'light' : 'dark',
        valueThreshold: typeof d.valueThreshold === 'number' ? d.valueThreshold : DEFAULT_PREFERENCES.valueThreshold,
        minConfidence: typeof d.minConfidence === 'number' ? d.minConfidence : DEFAULT_PREFERENCES.minConfidence,
        minRoiThreshold:
          typeof d.minRoiThreshold === 'number'
            ? clampNum(d.minRoiThreshold, -50, 150)
            : DEFAULT_PREFERENCES.minRoiThreshold,
        backgroundMonitor: Boolean(d.backgroundMonitor),
        pushEnabled: Boolean(d.pushEnabled),
      });
    },
    (error) => {
      handleFirestoreError(error, OperationType.GET, path);
    }
  );
}

export function subscribeSavedPicks(
  uid: string,
  onData: (picks: SavedPick[]) => void
): Unsubscribe {
  const safeUid = sanitizeId(uid, 128);
  const path = `users/${safeUid}/picks`;
  const q = query(
    collection(db, 'users', safeUid, 'picks'),
    where('ownerId', '==', safeUid),
    orderBy('createdAt', 'desc')
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const items: SavedPick[] = snapshot.docs.map((docSnap) => {
        const d = docSnap.data();
        const createdIso =
          d.createdAt && typeof d.createdAt.toDate === 'function'
            ? d.createdAt.toDate().toISOString()
            : new Date().toISOString();
        return {
          id: docSnap.id,
          ownerId: safeUid,
          matchId: String(d.matchId ?? ''),
          matchLabel: String(d.matchLabel ?? ''),
          league: String(d.league ?? ''),
          marketType: d.marketType === 'under' ? 'under' : 'over',
          line: Number(d.line ?? 2.5),
          modelProbability: Number(d.modelProbability ?? 50),
          fairOdds: Number(d.fairOdds ?? 2.0),
          bookmakerOdds: Number(d.bookmakerOdds ?? 2.0),
          valueEdge: Number(d.valueEdge ?? 0),
          status:
            d.status === 'won' || d.status === 'lost' || d.status === 'void' ? d.status : 'active',
          isLiveSnapshot: Boolean(d.isLiveSnapshot),
          minuteAtPick: Number(d.minuteAtPick ?? 0),
          scoreAtPick: String(d.scoreAtPick ?? '0:0'),
          createdAtIso: createdIso,
        };
      });
      onData(items);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export async function savePickToCloud(uid: string, pick: SavedPick): Promise<void> {
  const safeUid = sanitizeId(uid, 128);
  const safePickId = sanitizeId(pick.id, 128);
  const path = `users/${safeUid}/picks/${safePickId}`;
  await ensureUserPreferences(safeUid);
  try {
    await setDoc(doc(db, 'users', safeUid, 'picks', safePickId), {
      ownerId: safeUid,
      matchId: sanitizeId(pick.matchId, 64),
      matchLabel: truncateStr(pick.matchLabel, 3, 120, 'Матч'),
      league: truncateStr(pick.league, 2, 80, 'Лига'),
      marketType: pick.marketType === 'under' ? 'under' : 'over',
      line: clampNum(pick.line, 0.5, 6.5),
      modelProbability: clampNum(pick.modelProbability, 1, 99.9),
      fairOdds: clampNum(pick.fairOdds, 1.01, 100),
      bookmakerOdds: clampNum(pick.bookmakerOdds, 1.01, 100),
      valueEdge: clampNum(pick.valueEdge, -50, 200),
      status: pick.status === 'won' || pick.status === 'lost' || pick.status === 'void' ? pick.status : 'active',
      isLiveSnapshot: Boolean(pick.isLiveSnapshot),
      minuteAtPick: clampNum(pick.minuteAtPick, 0, 130),
      scoreAtPick: truncateStr(pick.scoreAtPick, 3, 16, '0:0'),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updatePickStatusInCloud(
  uid: string,
  pickId: string,
  status: 'won' | 'lost' | 'void'
): Promise<void> {
  const safeUid = sanitizeId(uid, 128);
  const safePickId = sanitizeId(pickId, 128);
  const path = `users/${safeUid}/picks/${safePickId}`;
  try {
    await updateDoc(doc(db, 'users', safeUid, 'picks', safePickId), {
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deletePickFromCloud(uid: string, pickId: string): Promise<void> {
  const safeUid = sanitizeId(uid, 128);
  const safePickId = sanitizeId(pickId, 128);
  const path = `users/${safeUid}/picks/${safePickId}`;
  try {
    await deleteDoc(doc(db, 'users', safeUid, 'picks', safePickId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export function subscribeSignalAlerts(
  uid: string,
  onData: (alerts: SignalAlert[]) => void
): Unsubscribe {
  const safeUid = sanitizeId(uid, 128);
  const path = `users/${safeUid}/alerts`;
  const q = query(
    collection(db, 'users', safeUid, 'alerts'),
    where('ownerId', '==', safeUid),
    orderBy('createdAt', 'desc')
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const alerts: SignalAlert[] = snapshot.docs.map((docSnap) => {
        const d = docSnap.data();
        const createdIso =
          d.createdAt && typeof d.createdAt.toDate === 'function'
            ? d.createdAt.toDate().toISOString()
            : new Date().toISOString();
        return {
          id: docSnap.id,
          ownerId: safeUid,
          matchId: String(d.matchId ?? ''),
          matchLabel: String(d.matchLabel ?? ''),
          marketLabel: String(d.marketLabel ?? ''),
          valueEdge: Number(d.valueEdge ?? 0),
          bookmakerOdds: Number(d.bookmakerOdds ?? 1.8),
          modelProbability: Number(d.modelProbability ?? 50),
          acknowledged: Boolean(d.acknowledged),
          createdAtIso: createdIso,
        };
      });
      onData(alerts);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export async function saveAlertToCloud(uid: string, alert: SignalAlert): Promise<void> {
  const safeUid = sanitizeId(uid, 128);
  const safeAlertId = sanitizeId(alert.id, 128);
  const path = `users/${safeUid}/alerts/${safeAlertId}`;
  await ensureUserPreferences(safeUid);
  try {
    await setDoc(doc(db, 'users', safeUid, 'alerts', safeAlertId), {
      ownerId: safeUid,
      matchId: sanitizeId(alert.matchId, 64),
      matchLabel: truncateStr(alert.matchLabel, 3, 120, 'Матч'),
      marketLabel: truncateStr(alert.marketLabel, 2, 32, 'ТБ 2.5'),
      valueEdge: clampNum(alert.valueEdge, -50, 200),
      bookmakerOdds: clampNum(alert.bookmakerOdds, 1.01, 100),
      modelProbability: clampNum(alert.modelProbability, 1, 99.9),
      acknowledged: Boolean(alert.acknowledged),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function acknowledgeAlertInCloud(uid: string, alertId: string): Promise<void> {
  const safeUid = sanitizeId(uid, 128);
  const safeAlertId = sanitizeId(alertId, 128);
  const path = `users/${safeUid}/alerts/${safeAlertId}`;
  try {
    await updateDoc(doc(db, 'users', safeUid, 'alerts', safeAlertId), {
      acknowledged: true,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}
