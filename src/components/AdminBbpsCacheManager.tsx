import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertCircle,
  CheckCircle2,
  Clock,
  Code2,
  Copy,
  Database,
  History,
  Layers,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  X,
} from 'lucide-react';
import { usePortal } from '../context/PortalContext';
import {
  adminHydrateBbpsServerCache,
  adminSyncAllBbpsCache,
  adminSyncMissingBbpsDetailsApi,
  adminSyncSingleBbpsBillerApi,
  fetchAdminBbpsCacheSummary,
  type BbpsActiveSyncState,
  type BbpsApiMetricKey,
  type BbpsApiStatRecord,
  type BbpsQuotaInfo,
  type BbpsSyncRunRecord,
  type PermanentBillerRecord,
  type PermanentCacheMeta,
  type PermanentCacheSnapshot,
  type PermanentCategoryRecord,
  type PermanentOperatorDetailRecord,
} from '../lib/apiClient';
import {
  adminPersistBbpsCacheSnapshotToDb,
  adminPersistSingleBbpsBillerToDb,
  getAllPermanentBbpsCacheFromDb,
  verifyPermanentBbpsFirestoreState,
  type FirestoreBbpsVerificationReport,
} from '../lib/firestoreService';

const METRIC_ORDER: Array<{
  key: BbpsApiMetricKey;
  label: string;
  kind: 'reference' | 'live';
}> = [
  { key: 'fastag_biller_list', label: 'FASTag Biller List', kind: 'reference' },
  { key: 'fastag_biller_details', label: 'FASTag Biller Details', kind: 'reference' },
  { key: 'echallan_biller_list', label: 'eChallan Biller List', kind: 'reference' },
  { key: 'echallan_biller_details', label: 'eChallan Biller Details', kind: 'reference' },
  { key: 'live_bill_enquiry', label: 'Live Bill Enquiry', kind: 'live' },
  { key: 'payment', label: 'Live BBPS Payment', kind: 'live' },
  { key: 'transaction_status', label: 'Transaction Status Check', kind: 'live' },
];

const SYNC_TYPE_LABELS: Record<BbpsSyncRunRecord['syncType'], string> = {
  initial_all: 'Initial Sync All Billers',
  missing_details: 'Sync Missing Details',
  individual_opid: 'Sync Individual OPID',
  update_biller: 'Manual Biller Update',
};

function formatIsoDate(iso?: string): string {
  if (!iso) return 'Never';
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

function createEmptyApiStats(): BbpsApiStatRecord[] {
  return METRIC_ORDER.map((m) => ({
    metricKey: m.key,
    label: m.label,
    totalRequests: 0,
    successCount: 0,
    failedCount: 0,
    lastRequestAtIso: '',
    lastStatus: 'idle',
    lastMessage: '',
  }));
}

export function AdminBbpsCacheManager() {
  const { user } = usePortal();

  const [loading, setLoading] = useState(true);
  const [syncingAll, setSyncingAll] = useState(false);
  const [syncingMissing, setSyncingMissing] = useState(false);
  const [syncingOpid, setSyncingOpid] = useState('');
  const [persistingDb, setPersistingDb] = useState(false);
  const [verifyingDb, setVerifyingDb] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [categories, setCategories] = useState<PermanentCategoryRecord[]>([]);
  const [billers, setBillers] = useState<PermanentBillerRecord[]>([]);
  const [operatorDetails, setOperatorDetails] = useState<
    Record<string, PermanentOperatorDetailRecord>
  >({});
  const [meta, setMeta] = useState<PermanentCacheMeta>({
    lastSuccessfulSyncIso: '',
    lastSyncStatus: 'idle',
    apiCallsMade: 0,
    failedSyncAttempts: 0,
    lastErrorMessage: '',
  });
  const [apiStats, setApiStats] = useState<BbpsApiStatRecord[]>(createEmptyApiStats());
  const [syncHistory, setSyncHistory] = useState<BbpsSyncRunRecord[]>([]);
  const [quotaInfo, setQuotaInfo] = useState<BbpsQuotaInfo>({
    limit: null,
    used: null,
    remaining: null,
    observedAtIso: '',
  });
  const [activeSync, setActiveSync] = useState<BbpsActiveSyncState>({
    inProgress: false,
    syncType: '',
    startedAtIso: '',
    progressMessage: '',
  });
  const [dbUnsyncedCount, setDbUnsyncedCount] = useState(0);
  const [serverMirrorCount, setServerMirrorCount] = useState(0);
  const [firestoreVerification, setFirestoreVerification] =
    useState<FirestoreBbpsVerificationReport | null>(null);
  const [environment, setEnvironment] = useState<'uat' | 'production'>('production');

  const autoMigrationAttemptedRef = useRef(false);

  // Batch Sync Missing Details Controls
  const [missingSyncScope, setMissingSyncScope] = useState<'all' | 'fastag' | 'echallan'>('all');
  const [missingBatchSize, setMissingBatchSize] = useState<number>(3);

  // Filter & Individual Sync Inputs
  const [categoryFilter, setCategoryFilter] = useState<'all' | 'fastag' | 'echallan'>('all');
  const [onlyMissingDetails, setOnlyMissingDetails] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [manualOpid, setManualOpid] = useState('');
  const [manualCategory, setManualCategory] = useState<'fastag' | 'echallan'>('fastag');

  // View Cached API Response Modal
  const [inspectOpid, setInspectOpid] = useState<string | null>(null);
  const [copiedJson, setCopiedJson] = useState(false);

  const runLiveFirestoreVerification = useCallback(async () => {
    setVerifyingDb(true);
    try {
      const report = await verifyPermanentBbpsFirestoreState();
      setFirestoreVerification(report);
      return report;
    } catch {
      return null;
    } finally {
      setVerifyingDb(false);
    }
  }, []);

  const loadPrimaryFirestoreAndMirror = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [dbData, serverSnap] = await Promise.all([
        getAllPermanentBbpsCacheFromDb(),
        fetchAdminBbpsCacheSummary().catch(() => null as PermanentCacheSnapshot | null),
      ]);

      setEnvironment(serverSnap?.environment === 'uat' ? 'uat' : 'production');
      setServerMirrorCount(serverSnap?.billers?.length || 0);
      if (serverSnap?.quotaInfo) {
        setQuotaInfo(serverSnap.quotaInfo);
      }
      if (serverSnap?.activeSync) {
        setActiveSync(serverSnap.activeSync);
      }

      // Requirement 1 & 2: Auto-migrate existing server JSON backup records into Firestore (0 KwikAPI calls)
      // when Firestore is empty and an authenticated Admin opens the console.
      const firestoreIsEmpty = dbData.billers.length === 0 && dbData.categories.length === 0;
      const serverHasSeedData = (serverSnap?.billers?.length || 0) > 0;
      if (
        firestoreIsEmpty &&
        serverHasSeedData &&
        serverSnap &&
        user &&
        !autoMigrationAttemptedRef.current
      ) {
        autoMigrationAttemptedRef.current = true;
        try {
          await adminPersistBbpsCacheSnapshotToDb({
            categories: serverSnap.categories,
            billers: serverSnap.billers,
            operatorDetails: Object.values(serverSnap.operatorDetails || {}),
            meta: serverSnap.meta,
            apiStats: serverSnap.apiStats,
            adminUid: user.uid,
            adminEmail: user.email || user.uid,
          });
          const verified = await verifyPermanentBbpsFirestoreState();
          setFirestoreVerification(verified);
          setNotice(
            `Migrated ${verified.categoriesCount} categories and ${verified.billersCount} billers (FASTag: ${verified.fastagBillersCount}, eChallan: ${verified.echallanBillersCount}) from server backup into Firestore with 0 VahanJankari API calls. Verified readable in Firestore (Details synced: ${verified.statusCounts.synced}, pending: ${verified.statusCounts.pending}).`,
          );
          // Reload fresh state strictly from Firestore now that migration succeeded
          const refreshedDb = await getAllPermanentBbpsCacheFromDb();
          dbData.categories = refreshedDb.categories;
          dbData.billers = refreshedDb.billers;
          dbData.operatorDetails = refreshedDb.operatorDetails;
          dbData.meta = refreshedDb.meta;
          dbData.apiStats = refreshedDb.apiStats;
          dbData.syncHistory = refreshedDb.syncHistory;
        } catch (migErr) {
          setError(
            migErr instanceof Error
              ? `Auto-migration into Firestore paused: ${migErr.message}. Click "Migrate Server Backup → Firestore" to retry.`
              : 'Auto-migration into Firestore paused. Click "Migrate Server Backup → Firestore" to retry.',
          );
        }
      }

      // Requirement 3: Firestore is PRIMARY source of truth once populated.
      // Server JSON backup only fills gaps when Firestore has not yet migrated those records.
      const firestoreHasData = dbData.billers.length > 0 || dbData.categories.length > 0;

      const catMap = new Map<string, PermanentCategoryRecord>();
      for (const c of dbData.categories) {
        catMap.set(c.categoryId, {
          categoryId: c.categoryId,
          name: c.name,
          serviceCategory: c.serviceCategory,
          billerCount: c.billerCount,
          syncStatus: c.syncStatus,
          fetchedAtIso: c.fetchedAtIso,
        });
      }
      if (!firestoreHasData) {
        for (const c of serverSnap?.categories || []) {
          if (!catMap.has(c.categoryId)) catMap.set(c.categoryId, c);
        }
      }

      const billerMap = new Map<string, PermanentBillerRecord>();
      for (const b of dbData.billers) {
        billerMap.set(b.opid, {
          opid: b.opid,
          serviceCategory: b.serviceCategory,
          operatorName: b.operatorName,
          serviceType: b.serviceType,
          description: b.description || '',
          bbpsEnabled: b.bbpsEnabled,
          billFetchSupported: b.billFetchSupported,
          minAmount: b.minAmount,
          maxAmount: b.maxAmount,
          status: b.status === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE',
          hasFullDetails: b.hasFullDetails,
          detailsSyncStatus: b.hasFullDetails
            ? 'synced'
            : b.detailsSyncStatus === 'failed'
              ? 'failed'
              : 'pending',
          detailsSyncedAtIso: b.detailsSyncedAtIso || '',
          lastApiStatus: b.lastApiStatus || 'SUCCESS',
          rawBiller: b.rawBiller || {},
          syncStatus: b.syncStatus,
          fetchedAtIso: b.fetchedAtIso,
        });
      }
      if (!firestoreHasData) {
        for (const b of serverSnap?.billers || []) {
          if (!billerMap.has(b.opid)) billerMap.set(b.opid, b);
        }
      } else {
        // Preserve any brand-new biller present in server mirror that hasn't been persisted to Firestore yet
        for (const b of serverSnap?.billers || []) {
          if (!billerMap.has(b.opid)) {
            billerMap.set(b.opid, b);
          }
        }
      }

      const detailMap: Record<string, PermanentOperatorDetailRecord> = {};
      for (const [opid, d] of Object.entries(dbData.operatorDetails)) {
        detailMap[opid] = {
          opid: d.opid,
          serviceCategory: d.serviceCategory,
          operatorName: d.operatorName,
          serviceType: d.serviceType,
          bbpsEnabled: d.bbpsEnabled,
          billFetchSupported: d.billFetchSupported,
          allowManualAmount: d.allowManualAmount,
          minAmount: d.minAmount,
          maxAmount: d.maxAmount,
          requiredParams: d.requiredParams || [],
          paymentModes: d.paymentModes || [],
          paymentChannels: d.paymentChannels || [],
          rawDetails: d.rawDetails || {},
          syncStatus: d.syncStatus,
          fetchedAtIso: d.fetchedAtIso,
        };
      }
      for (const [opid, d] of Object.entries(serverSnap?.operatorDetails || {})) {
        if (!detailMap[opid]) {
          detailMap[opid] = d;
        }
      }

      for (const [opid, d] of Object.entries(detailMap)) {
        const b = billerMap.get(opid);
        if (b) {
          b.hasFullDetails = true;
          b.detailsSyncStatus = 'synced';
          b.detailsSyncedAtIso = d.fetchedAtIso || b.detailsSyncedAtIso;
        }
      }

      // Merge 7-category API Stats (take highest request counts / newest timestamp per metricKey)
      const statsByKey = new Map<BbpsApiMetricKey, BbpsApiStatRecord>(
        createEmptyApiStats().map((s) => [s.metricKey, s]),
      );
      const mergeStat = (incoming: BbpsApiStatRecord) => {
        const current = statsByKey.get(incoming.metricKey);
        if (!current) return;
        const incomingNewer =
          (incoming.lastRequestAtIso || '') >= (current.lastRequestAtIso || '');
        statsByKey.set(incoming.metricKey, {
          metricKey: current.metricKey,
          label: current.label,
          totalRequests: Math.max(current.totalRequests, incoming.totalRequests || 0),
          successCount: Math.max(current.successCount, incoming.successCount || 0),
          failedCount: Math.max(current.failedCount, incoming.failedCount || 0),
          lastRequestAtIso: incomingNewer
            ? incoming.lastRequestAtIso || current.lastRequestAtIso
            : current.lastRequestAtIso,
          lastStatus: incomingNewer
            ? incoming.lastStatus || current.lastStatus
            : current.lastStatus,
          lastMessage: incomingNewer
            ? incoming.lastMessage || current.lastMessage
            : current.lastMessage,
        });
      };
      for (const s of dbData.apiStats || []) {
        mergeStat({
          metricKey: s.metricKey,
          label: s.label,
          totalRequests: s.totalRequests,
          successCount: s.successCount,
          failedCount: s.failedCount,
          lastRequestAtIso: s.lastRequestAtIso,
          lastStatus: s.lastStatus,
          lastMessage: s.lastMessage,
        });
      }
      for (const s of serverSnap?.apiStats || []) {
        mergeStat(s);
      }
      const mergedStats = METRIC_ORDER.map(
        (m) => statsByKey.get(m.key) as BbpsApiStatRecord,
      );

      // Merge Sync History (union by runId, newest first)
      const historyMap = new Map<string, BbpsSyncRunRecord>();
      for (const r of dbData.syncHistory || []) {
        historyMap.set(r.runId, {
          runId: r.runId,
          syncType: r.syncType,
          serviceCategory: r.serviceCategory,
          targetOpid: r.targetOpid || '',
          actorUid: r.actorUid || '',
          actorEmail: r.actorEmail || '',
          status: r.status,
          apiCallsMade: r.apiCallsMade || 0,
          recordsSaved: r.recordsSaved || 0,
          recordsFailed: r.recordsFailed || 0,
          quotaRemaining: typeof r.quotaRemaining === 'number' ? r.quotaRemaining : -1,
          message: r.message || '',
          startedAtIso: r.startedAtIso || '',
          completedAtIso: r.completedAtIso || '',
        });
      }
      for (const r of serverSnap?.syncHistory || []) {
        if (r?.runId && !historyMap.has(r.runId)) {
          historyMap.set(r.runId, r);
        }
      }
      const mergedHistory = Array.from(historyMap.values())
        .sort((a, b) => (b.startedAtIso || '').localeCompare(a.startedAtIso || ''))
        .slice(0, 60);

      // Meta (prefer Firestore primary if populated, else server)
      const mergedMeta: PermanentCacheMeta = {
        lastSuccessfulSyncIso:
          (dbData.meta?.lastSuccessfulSyncIso || '') >=
          (serverSnap?.meta?.lastSuccessfulSyncIso || '')
            ? dbData.meta?.lastSuccessfulSyncIso ||
              serverSnap?.meta?.lastSuccessfulSyncIso ||
              ''
            : serverSnap?.meta?.lastSuccessfulSyncIso || '',
        lastSyncStatus:
          dbData.meta?.lastSyncStatus && dbData.meta.lastSyncStatus !== 'idle'
            ? dbData.meta.lastSyncStatus
            : serverSnap?.meta?.lastSyncStatus || (billerMap.size > 0 ? 'synced' : 'idle'),
        apiCallsMade: Math.max(
          dbData.meta?.apiCallsMade || 0,
          serverSnap?.meta?.apiCallsMade || 0,
        ),
        failedSyncAttempts: Math.max(
          dbData.meta?.failedSyncAttempts || 0,
          serverSnap?.meta?.failedSyncAttempts || 0,
        ),
        lastErrorMessage:
          dbData.meta?.lastErrorMessage || serverSnap?.meta?.lastErrorMessage || '',
      };

      const mergedCategories = Array.from(catMap.values()).sort((a, b) =>
        a.name.localeCompare(b.name),
      );
      const mergedBillers = Array.from(billerMap.values()).sort((a, b) => {
        if (a.serviceCategory !== b.serviceCategory) {
          return a.serviceCategory.localeCompare(b.serviceCategory);
        }
        return a.operatorName.localeCompare(b.operatorName);
      });

      setCategories(mergedCategories);
      setBillers(mergedBillers);
      setOperatorDetails(detailMap);
      setMeta(mergedMeta);
      setApiStats(mergedStats);
      setSyncHistory(mergedHistory);

      // Compute live Firestore verification snapshot directly from dbData
      const dbDetailSet = new Set(Object.keys(dbData.operatorDetails));
      let fsSynced = 0;
      let fsPending = 0;
      let fsFailed = 0;
      for (const b of dbData.billers) {
        if (b.hasFullDetails && dbDetailSet.has(b.opid)) fsSynced += 1;
        else if (b.detailsSyncStatus === 'failed') fsFailed += 1;
        else fsPending += 1;
      }
      setFirestoreVerification({
        verifiedAtIso: new Date().toISOString(),
        categoriesCount: dbData.categories.length,
        billersCount: dbData.billers.length,
        fastagBillersCount: dbData.billers.filter((b) => b.serviceCategory === 'fastag').length,
        echallanBillersCount: dbData.billers.filter((b) => b.serviceCategory === 'echallan').length,
        operatorDetailsCount: dbDetailSet.size,
        statusCounts: { synced: fsSynced, pending: fsPending, failed: fsFailed },
        verifiedDetailOpids: Array.from(dbDetailSet).sort(
          (a, b) => Number(a) - Number(b) || a.localeCompare(b),
        ),
        readable: true,
      });

      // Count records present in server backup mirror but missing from Firestore
      const dbBillerOpids = new Set(dbData.billers.map((b) => b.opid));
      let unsaved = 0;
      for (const b of serverSnap?.billers || []) {
        if (!dbBillerOpids.has(b.opid)) unsaved += 1;
      }
      for (const opid of Object.keys(serverSnap?.operatorDetails || {})) {
        if (!dbDetailSet.has(opid)) unsaved += 1;
      }
      setDbUnsyncedCount(unsaved);

      // Keep server backup mirror hydrated strictly FROM Firestore primary (0 KwikAPI calls)
      if (firestoreHasData) {
        const serverBillerOpids = new Set((serverSnap?.billers || []).map((b) => b.opid));
        const serverDetailOpids = new Set(Object.keys(serverSnap?.operatorDetails || {}));
        const serverHistoryIds = new Set((serverSnap?.syncHistory || []).map((h) => h.runId));
        const mirrorLagging =
          dbData.billers.some((b) => !serverBillerOpids.has(b.opid)) ||
          Object.keys(dbData.operatorDetails).some((opid) => !serverDetailOpids.has(opid)) ||
          dbData.syncHistory.some((h) => !serverHistoryIds.has(h.runId));

        if (mirrorLagging) {
          void adminHydrateBbpsServerCache({
            categories: mergedCategories,
            billers: mergedBillers,
            operatorDetails: Object.values(detailMap),
            meta: mergedMeta,
            apiStats: mergedStats,
            syncHistory: mergedHistory,
          }).catch(() => {});
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load BBPS synchronization state.');
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    void loadPrimaryFirestoreAndMirror();
  }, [loadPrimaryFirestoreAndMirror]);

  const fastagCount = billers.filter((b) => b.serviceCategory === 'fastag').length;
  const echallanCount = billers.filter((b) => b.serviceCategory === 'echallan').length;
  const detailsCount = Object.keys(operatorDetails).length;
  const missingFastagCount = billers.filter(
    (b) => b.serviceCategory === 'fastag' && !operatorDetails[b.opid],
  ).length;
  const missingEchallanCount = billers.filter(
    (b) => b.serviceCategory === 'echallan' && !operatorDetails[b.opid],
  ).length;
  const missingTotalCount = missingFastagCount + missingEchallanCount;

  const missingInSelectedScope =
    missingSyncScope === 'fastag'
      ? missingFastagCount
      : missingSyncScope === 'echallan'
        ? missingEchallanCount
        : missingTotalCount;
  const plannedMissingCalls = Math.min(missingBatchSize, missingInSelectedScope);

  const manualOpidTrimmed = manualOpid.trim();
  const manualOpidAlreadySynced = Boolean(
    manualOpidTrimmed && operatorDetails[manualOpidTrimmed],
  );

  const anySyncBusy =
    syncingAll || syncingMissing || syncingOpid !== '' || activeSync.inProgress || persistingDb;

  const handleMigrateBackupToFirestore = async () => {
    if (!user) return;
    setPersistingDb(true);
    setError('');
    setNotice('');
    try {
      await adminPersistBbpsCacheSnapshotToDb({
        categories,
        billers,
        operatorDetails: Object.values(operatorDetails),
        meta,
        apiStats,
        adminUid: user.uid,
        adminEmail: user.email || user.uid,
      });
      const verified = await runLiveFirestoreVerification();
      setDbUnsyncedCount(0);
      setNotice(
        verified
          ? `Verified in Firestore (0 VahanJankari API calls): ${verified.categoriesCount} categories, ${verified.billersCount} billers (FASTag: ${verified.fastagBillersCount}, eChallan: ${verified.echallanBillersCount}), ${verified.operatorDetailsCount} complete OPID details. Status — Synced: ${verified.statusCounts.synced}, Pending: ${verified.statusCounts.pending}, Failed: ${verified.statusCounts.failed}.`
          : `Migrated ${categories.length} categories and ${billers.length} billers into Firestore with 0 VahanJankari API calls.`,
      );
      await loadPrimaryFirestoreAndMirror();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to migrate records to Firestore.');
    } finally {
      setPersistingDb(false);
    }
  };

  const handleInitialSyncAllBillers = async () => {
    if (!user) return;
    setSyncingAll(true);
    setError('');
    setNotice('');
    try {
      const res = await adminSyncAllBbpsCache();
      const snap = res.snapshot;

      await adminPersistBbpsCacheSnapshotToDb({
        categories: snap.categories,
        billers: snap.billers,
        operatorDetails: Object.values(snap.operatorDetails || {}),
        meta: snap.meta,
        apiStats: snap.apiStats,
        syncRun: res.run,
        adminUid: user.uid,
        adminEmail: user.email || user.uid,
      });

      const verified = await runLiveFirestoreVerification();

      if (res.warnings.length > 0) {
        setError(
          `Completed with warnings (existing Firestore records preserved): ${res.warnings.join(' | ')}`,
        );
      }
      if (res.syncedFastag > 0 || res.syncedEchallan > 0) {
        setNotice(
          `Synced FASTag (${res.syncedFastag}) & eChallan (${res.syncedEchallan}) in ${res.run.apiCallsMade} API call(s). Firestore verified: ${
            verified
              ? `${verified.billersCount} billers, ${verified.operatorDetailsCount} full details (Synced: ${verified.statusCounts.synced}, Pending: ${verified.statusCounts.pending}).`
              : 'saved.'
          }`,
        );
      }
      await loadPrimaryFirestoreAndMirror();
    } catch (err) {
      setError(
        err instanceof Error
          ? `${err.message} (Previously synced Firestore records remain untouched.)`
          : 'Initial biller sync failed. Previously synced Firestore records remain untouched.',
      );
    } finally {
      setSyncingAll(false);
    }
  };

  const handleSyncMissingDetails = async () => {
    if (!user || plannedMissingCalls <= 0) return;
    setSyncingMissing(true);
    setError('');
    setNotice('');
    try {
      const res = await adminSyncMissingBbpsDetailsApi({
        serviceCategory: missingSyncScope,
        maxBatch: missingBatchSize,
      });
      const snap = res.snapshot;

      await adminPersistBbpsCacheSnapshotToDb({
        categories: snap.categories,
        billers: snap.billers,
        operatorDetails: Object.values(snap.operatorDetails || {}),
        meta: snap.meta,
        apiStats: snap.apiStats,
        syncRun: res.run,
        adminUid: user.uid,
        adminEmail: user.email || user.uid,
      });

      const verified = await runLiveFirestoreVerification();

      if (res.failedOpids.length > 0 || res.stoppedForQuota) {
        const failedSummary = res.failedOpids
          .slice(0, 3)
          .map((f) => `OPID ${f.opid}: ${f.reason}`)
          .join(' | ');
        setError(
          `${res.stoppedForQuota ? 'Stopped early to protect VahanJankari daily quota. ' : ''}${
            failedSummary || res.run.message
          }`,
        );
      }
      if (res.syncedOpids.length > 0) {
        setNotice(
          `Saved ${res.syncedOpids.length} OPID detail(s) (${res.syncedOpids.join(', ')}) in ${res.run.apiCallsMade} API call(s). Firestore verified: ${
            verified
              ? `${verified.operatorDetailsCount}/${verified.billersCount} details synced (Synced: ${verified.statusCounts.synced}, Pending: ${verified.statusCounts.pending}, Failed: ${verified.statusCounts.failed}).`
              : `${res.remainingUnsynced} remaining.`
          }`,
        );
      } else if (!res.stoppedForQuota && res.failedOpids.length === 0) {
        setNotice(res.run.message || 'All biller details in this scope are already synced in Firestore.');
      }
      await loadPrimaryFirestoreAndMirror();
    } catch (err) {
      setError(
        err instanceof Error
          ? `${err.message} (Previously synced Firestore records remain untouched.)`
          : 'Unable to sync missing biller details.',
      );
    } finally {
      setSyncingMissing(false);
    }
  };

  const handleSyncIndividualBiller = async (
    targetOpid: string,
    hintCategory?: 'fastag' | 'echallan',
    isManualUpdate = false,
  ) => {
    if (!user) return;
    const cleanOpid = targetOpid.trim();
    if (!/^[A-Za-z0-9_\-]{1,32}$/.test(cleanOpid)) {
      setError('Enter a valid VahanJankari OPID (alphanumeric, e.g. 213).');
      return;
    }

    // Requirement 7: Client-side guard — never call upstream for an already-synced OPID unless explicit Force Update
    if (!isManualUpdate && operatorDetails[cleanOpid]) {
      setNotice(
        `OPID ${cleanOpid} (${operatorDetails[cleanOpid].operatorName}) already has complete details permanently stored in Firestore — 0 API calls made.`,
      );
      return;
    }

    setSyncingOpid(cleanOpid);
    setError('');
    setNotice('');
    try {
      const res = await adminSyncSingleBbpsBillerApi({
        opid: cleanOpid,
        serviceCategory: hintCategory,
        isManualUpdate,
      });

      if (res.skippedAlreadySynced) {
        // Ensure Firestore holds the already-synced record without spending any API call
        await adminPersistSingleBbpsBillerToDb({
          biller: res.biller,
          detail: res.detail,
          counts: {
            totalCategories: res.snapshot.counts.totalCategories,
            fastagBillers: res.snapshot.counts.fastagBillers,
            echallanBillers: res.snapshot.counts.echallanBillers,
            totalBillerDetails: res.snapshot.counts.totalBillerDetails,
          },
          meta: res.snapshot.meta,
          apiStats: res.snapshot.apiStats,
          syncRun: null,
          adminUid: user.uid,
          adminEmail: user.email || user.uid,
        });
        const verified = await runLiveFirestoreVerification();
        setNotice(
          `OPID ${res.detail.opid} already had complete details saved — skipped API call (0 API calls used). Firestore verified: ${
            verified ? `${verified.operatorDetailsCount}/${verified.billersCount} details synced.` : 'verified.'
          }`,
        );
        await loadPrimaryFirestoreAndMirror();
        return;
      }

      await adminPersistSingleBbpsBillerToDb({
        biller: res.biller,
        detail: res.detail,
        counts: {
          totalCategories: res.snapshot.counts.totalCategories,
          fastagBillers: res.snapshot.counts.fastagBillers,
          echallanBillers: res.snapshot.counts.echallanBillers,
          totalBillerDetails: res.snapshot.counts.totalBillerDetails,
        },
        meta: res.snapshot.meta,
        apiStats: res.snapshot.apiStats,
        syncRun: res.run,
        adminUid: user.uid,
        adminEmail: user.email || user.uid,
      });

      const verified = await runLiveFirestoreVerification();

      if (!isManualUpdate) setManualOpid('');
      setNotice(
        `${isManualUpdate ? 'Manually updated' : 'Permanently synced'} OPID ${res.detail.opid} (${
          res.detail.operatorName
        }) in 1 API call — bill_fetch=${res.detail.billFetchSupported ? 'YES' : 'NO'}, ${
          res.detail.requiredParams.length
        } param(s), ${res.detail.paymentModes.length} mode(s). Firestore verified: ${
          verified
            ? `${verified.operatorDetailsCount}/${verified.billersCount} details synced (Pending: ${verified.statusCounts.pending}).`
            : 'saved.'
        }`,
      );
      await loadPrimaryFirestoreAndMirror();
    } catch (err) {
      setError(
        err instanceof Error
          ? `${err.message} (Existing Firestore record for OPID ${cleanOpid} was preserved.)`
          : `Unable to sync OPID ${cleanOpid}.`,
      );
    } finally {
      setSyncingOpid('');
    }
  };

  const filteredBillers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return billers.filter((b) => {
      if (categoryFilter !== 'all' && b.serviceCategory !== categoryFilter) return false;
      if (onlyMissingDetails && operatorDetails[b.opid]) return false;
      if (!q) return true;
      return (
        b.opid.toLowerCase().includes(q) ||
        b.operatorName.toLowerCase().includes(q) ||
        b.serviceType.toLowerCase().includes(q)
      );
    });
  }, [billers, categoryFilter, onlyMissingDetails, operatorDetails, searchQuery]);

  const inspectPayload = useMemo(() => {
    if (!inspectOpid) return null;
    const biller = billers.find((b) => b.opid === inspectOpid) || null;
    const detail = operatorDetails[inspectOpid] || null;
    return {
      opid: inspectOpid,
      billerRecord: biller,
      operatorDetails: detail,
    };
  }, [inspectOpid, billers, operatorDetails]);

  const handleCopyJson = () => {
    if (!inspectPayload) return;
    navigator.clipboard.writeText(JSON.stringify(inspectPayload, null, 2)).catch(() => {});
    setCopiedJson(true);
    setTimeout(() => setCopiedJson(false), 1800);
  };

  return (
    <div className="space-y-6">
      {/* 0. Firestore Primary Source-of-Truth Verification Banner */}
      <div className="surface-card p-5 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <ShieldCheck
              className={`w-5 h-5 shrink-0 mt-0.5 ${
                firestoreVerification && firestoreVerification.billersCount > 0
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-amber-600 dark:text-amber-400'
              }`}
            />
            <div>
              <h3 className="text-sm font-bold text-navy-950 dark:text-white">
                Primary Source of Truth: Firebase Firestore
                <span className="ml-2 text-xs font-normal text-slate-500 dark:text-slate-400">
                  (Server JSON file = backup mirror only)
                </span>
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                {firestoreVerification ? (
                  <>
                    Verified live readback at{' '}
                    <span className="font-mono">
                      {formatIsoDate(firestoreVerification.verifiedAtIso)}
                    </span>
                    : <strong>{firestoreVerification.categoriesCount}</strong> categories ·{' '}
                    <strong>{firestoreVerification.billersCount}</strong> billers (FASTag:{' '}
                    {firestoreVerification.fastagBillersCount}, eChallan:{' '}
                    {firestoreVerification.echallanBillersCount}) ·{' '}
                    <strong>{firestoreVerification.operatorDetailsCount}</strong> complete OPID
                    details ·{' '}
                    <span className="text-emerald-700 dark:text-emerald-400 font-semibold">
                      Synced: {firestoreVerification.statusCounts.synced}
                    </span>{' '}
                    ·{' '}
                    <span className="text-amber-700 dark:text-amber-400 font-semibold">
                      Pending: {firestoreVerification.statusCounts.pending}
                    </span>
                    {firestoreVerification.statusCounts.failed > 0 && (
                      <>
                        {' '}
                        ·{' '}
                        <span className="text-red-600 dark:text-red-400 font-semibold">
                          Failed: {firestoreVerification.statusCounts.failed}
                        </span>
                      </>
                    )}{' '}
                    · Backup mirror: {serverMirrorCount} billers
                  </>
                ) : (
                  'Verifying live Firestore collections...'
                )}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={verifyingDb}
              onClick={() => void runLiveFirestoreVerification()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-navy-800 dark:text-sky-300 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${verifyingDb ? 'animate-spin' : ''}`} />
              {verifyingDb ? 'Verifying...' : 'Verify Firestore'}
            </button>
            {dbUnsyncedCount > 0 && (
              <button
                type="button"
                disabled={persistingDb}
                onClick={() => void handleMigrateBackupToFirestore()}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 rounded-lg"
              >
                <Database className="w-3.5 h-3.5" />
                {persistingDb
                  ? 'Migrating to Firestore...'
                  : `Migrate ${dbUnsyncedCount} Record(s) → Firestore (0 API calls)`}
              </button>
            )}
          </div>
        </div>
      </div>

      {/* 1. Primary Header, KPI Overview & One-Time Sync Controls */}
      <div className="surface-card p-6 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-hairline dark:border-slate-800 pb-4">
          <div>
            <h2 className="font-display text-base font-bold text-ink dark:text-white flex items-center gap-2">
              <Database className="w-4 h-4 text-royal-600 dark:text-blue-400" />
              FASTag &amp; eChallan One-Time Permanent Sync Console
            </h2>
            <p className="text-xs text-muted dark:text-slate-400 mt-1">
              Customer visits, refreshes, biller selections, and server restarts make{' '}
              <strong>0 VahanJankari reference API calls</strong>. Already-synced OPIDs are permanently
              skipped unless you explicitly run Force Update. Live bill enquiries, payments, and
              status checks always run live.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={anySyncBusy}
              onClick={() => void handleInitialSyncAllBillers()}
              className="btn-press inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-royal-600 hover:bg-royal-700 disabled:opacity-60 rounded-lg transition-colors"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncingAll ? 'animate-spin' : ''}`} />
              {syncingAll
                ? 'Syncing All Billers...'
                : 'Initial Sync All Billers (2 API calls)'}
            </button>
          </div>
        </div>

        {activeSync.inProgress && (
          <div className="p-3.5 rounded-lg bg-sky-50 dark:bg-sky-950/40 border border-sky-200 dark:border-sky-900 flex items-center gap-2.5 text-xs text-sky-900 dark:text-sky-200">
            <RefreshCw className="w-4 h-4 animate-spin shrink-0" />
            <span>
              <strong>Synchronization in progress:</strong>{' '}
              {activeSync.progressMessage || activeSync.syncType}
            </span>
          </div>
        )}

        {/* KPI Grid */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 text-xs">
          <div className="p-4 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-lg">
            <div className="text-slate-500 dark:text-slate-400">Stored Categories</div>
            <div className="text-xl font-bold font-mono tabular-nums text-navy-950 dark:text-white mt-1">
              {categories.length}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 uppercase font-mono">
              {environment}
            </div>
          </div>

          <div className="p-4 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-lg">
            <div className="text-slate-500 dark:text-slate-400">Stored Billers</div>
            <div className="text-xl font-bold font-mono tabular-nums text-navy-950 dark:text-white mt-1">
              {billers.length}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
              FASTag: {fastagCount} · eChallan: {echallanCount}
            </div>
          </div>

          <div className="p-4 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-lg">
            <div className="text-slate-500 dark:text-slate-400">OPID Details Synced</div>
            <div className="text-xl font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400 mt-1">
              {detailsCount}{' '}
              <span className="text-xs font-normal text-slate-500 dark:text-slate-400">
                / {billers.length}
              </span>
            </div>
            <div className="text-[11px] text-amber-700 dark:text-amber-400 mt-0.5 tabular-nums">
              {missingTotalCount} missing detail(s)
            </div>
          </div>

          <div className="p-4 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-lg">
            <div className="text-slate-500 dark:text-slate-400">Known Daily Quota</div>
            <div className="text-xl font-bold font-mono tabular-nums text-navy-950 dark:text-white mt-1">
              {quotaInfo.remaining !== null
                ? `${quotaInfo.remaining}${quotaInfo.limit !== null ? ` / ${quotaInfo.limit}` : ''}`
                : '—'}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 truncate">
              {quotaInfo.observedAtIso
                ? `Seen ${formatIsoDate(quotaInfo.observedAtIso)}`
                : 'Reported by VahanJankari BBPS'}
            </div>
          </div>

          <div className="p-4 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-lg">
            <div className="text-slate-500 dark:text-slate-400">Ref Calls / Failures</div>
            <div className="text-xl font-bold font-mono tabular-nums text-navy-950 dark:text-white mt-1">
              {meta.apiCallsMade}{' '}
              <span className="text-sm text-red-600 dark:text-red-400">
                / {meta.failedSyncAttempts}
              </span>
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
              Zero auto-refresh
            </div>
          </div>

          <div className="p-4 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-lg">
            <div className="text-slate-500 dark:text-slate-400">Last Successful Sync</div>
            <div className="text-xs font-semibold font-mono text-navy-950 dark:text-white mt-1.5 leading-snug">
              {formatIsoDate(meta.lastSuccessfulSyncIso)}
            </div>
          </div>
        </div>

        {/* Quota-Aware Batch Control: Sync Missing Biller Details */}
        <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h3 className="text-xs font-bold text-navy-950 dark:text-white flex items-center gap-1.5">
                <Layers className="w-3.5 h-3.5 text-navy-700 dark:text-sky-400" />
                Sync Missing Biller Details (Quota-Aware Resume)
              </h3>
              <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5">
                Resumes strictly unsynced OPIDs only — already-synced OPIDs in Firestore are never
                re-fetched, and stops immediately if VahanJankari daily quota is reached.
              </p>
            </div>
            <div className="text-[11px] font-mono text-slate-600 dark:text-slate-300 tabular-nums">
              Missing: FASTag ({missingFastagCount}) · eChallan ({missingEchallanCount})
            </div>
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-end gap-3">
            <div className="sm:w-44">
              <label
                htmlFor="missing-sync-scope"
                className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1"
              >
                Target Service
              </label>
              <select
                id="missing-sync-scope"
                value={missingSyncScope}
                onChange={(e) =>
                  setMissingSyncScope(e.target.value as 'all' | 'fastag' | 'echallan')
                }
                className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-900 text-navy-950 dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg"
              >
                <option value="all">All Missing ({missingTotalCount})</option>
                <option value="fastag">FASTag Missing ({missingFastagCount})</option>
                <option value="echallan">eChallan Missing ({missingEchallanCount})</option>
              </select>
            </div>

            <div className="sm:w-44">
              <label
                htmlFor="missing-batch-size"
                className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1"
              >
                Batch Limit (Max API Calls)
              </label>
              <select
                id="missing-batch-size"
                value={missingBatchSize}
                onChange={(e) => setMissingBatchSize(Number(e.target.value))}
                className="w-full px-3 py-2 text-xs font-mono bg-white dark:bg-slate-900 text-navy-950 dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg"
              >
                <option value={1}>1 OPID (1 call)</option>
                <option value={3}>3 OPIDs (up to 3 calls)</option>
                <option value={5}>5 OPIDs (up to 5 calls)</option>
                <option value={10}>10 OPIDs (up to 10 calls)</option>
              </select>
            </div>

            <div className="flex-1 text-xs text-slate-600 dark:text-slate-300 py-1.5">
              Expected API calls:{' '}
              <strong className="font-mono text-navy-950 dark:text-white tabular-nums">
                {plannedMissingCalls}
              </strong>{' '}
              (out of {missingInSelectedScope} unsynced)
              {quotaInfo.remaining !== null && plannedMissingCalls > quotaInfo.remaining && (
                <span className="ml-2 text-amber-700 dark:text-amber-400 font-semibold inline-flex items-center gap-1">
                  <ShieldAlert className="w-3.5 h-3.5" />
                  Exceeds last known remaining quota ({quotaInfo.remaining})
                </span>
              )}
            </div>

            <button
              type="button"
              disabled={anySyncBusy || plannedMissingCalls === 0}
              onClick={() => void handleSyncMissingDetails()}
              className="btn-press inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-navy-900 dark:bg-royal-600 hover:bg-navy-800 dark:hover:bg-royal-700 disabled:opacity-50 rounded-lg whitespace-nowrap transition-colors"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncingMissing ? 'animate-spin' : ''}`} />
              {syncingMissing
                ? 'Syncing Missing Details...'
                : `Sync Missing Biller Details (${plannedMissingCalls})`}
            </button>
          </div>
        </div>

        {/* Sync Individual OPID */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleSyncIndividualBiller(manualOpid, manualCategory, false);
          }}
          className="flex flex-col sm:flex-row items-stretch sm:items-end gap-3 pt-2 border-t border-slate-100 dark:border-slate-800"
        >
          <div className="flex-1">
            <label
              htmlFor="admin-sync-opid"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
            >
              Sync Individual OPID (Expected: {manualOpidAlreadySynced ? '0 calls — already synced' : '1 VahanJankari BBPS details call'})
            </label>
            <input
              id="admin-sync-opid"
              type="text"
              value={manualOpid}
              onChange={(e) => setManualOpid(e.target.value.replace(/[^A-Za-z0-9_-]/g, ''))}
              placeholder="Enter VahanJankari OPID (e.g. 213)"
              className="w-full px-3.5 py-2 text-xs font-mono bg-white dark:bg-slate-800 text-navy-950 dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg"
            />
          </div>
          <div className="sm:w-40">
            <label
              htmlFor="admin-sync-cat"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
            >
              Service Category
            </label>
            <select
              id="admin-sync-cat"
              value={manualCategory}
              onChange={(e) => setManualCategory(e.target.value as 'fastag' | 'echallan')}
              className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-800 text-navy-950 dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg"
            >
              <option value="fastag">FASTag</option>
              <option value="echallan">eChallan</option>
            </select>
          </div>
          <button
            type="submit"
            disabled={!manualOpidTrimmed || anySyncBusy || manualOpidAlreadySynced}
            className="px-4 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 rounded-lg whitespace-nowrap"
          >
            {manualOpidAlreadySynced
              ? 'Already Synced in DB'
              : syncingOpid && syncingOpid === manualOpidTrimmed
                ? `Syncing OPID ${syncingOpid}...`
                : 'Sync Individual OPID (1 call)'}
          </button>
        </form>

        {meta.lastErrorMessage && !error && (
          <div className="p-3 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 text-xs text-amber-900 dark:text-amber-200">
            <strong>Last recorded upstream warning:</strong> {meta.lastErrorMessage}
          </div>
        )}

        {error && (
          <div className="p-3.5 rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 flex items-start gap-2 text-xs text-red-800 dark:text-red-300">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {notice && (
          <div className="p-3.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 flex items-start gap-2 text-xs text-emerald-800 dark:text-emerald-300">
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{notice}</span>
          </div>
        )}
      </div>

      {/* 2. OPID-Wise Permanent Database Records Table */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                ['all', `All (${billers.length})`],
                ['fastag', `FASTag (${fastagCount})`],
                ['echallan', `eChallan (${echallanCount})`],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setCategoryFilter(key)}
                className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors ${
                  categoryFilter === key
                    ? 'bg-navy-900 dark:bg-sky-600 text-white border-navy-900 dark:border-sky-600'
                    : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
                }`}
              >
                {label}
              </button>
            ))}

            <button
              type="button"
              onClick={() => setOnlyMissingDetails((v) => !v)}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors ${
                onlyMissingDetails
                  ? 'bg-amber-600 text-white border-amber-600'
                  : 'bg-white dark:bg-slate-900 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800 hover:bg-amber-50 dark:hover:bg-amber-950/40'
              }`}
            >
              Missing Details ({missingTotalCount})
            </button>
          </div>

          <div className="relative sm:w-72">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter by OPID or biller name..."
              className="w-full pl-8 pr-3 py-1.5 text-xs bg-white dark:bg-slate-800 text-navy-950 dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg"
            />
          </div>
        </div>

        {loading ? (
          <div className="p-8 text-xs text-slate-500 dark:text-slate-400">
            Loading permanent Firestore BBPS records...
          </div>
        ) : filteredBillers.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
            No biller records match this filter. Use <strong>Initial Sync All Billers</strong> or{' '}
            <strong>Sync Individual OPID</strong> above to populate permanent database records.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300">
                <tr>
                  <th className="px-4 py-3 font-semibold">OPID</th>
                  <th className="px-4 py-3 font-semibold">Biller / Operator Name</th>
                  <th className="px-4 py-3 font-semibold">Service</th>
                  <th className="px-4 py-3 font-semibold">Bill Fetch</th>
                  <th className="px-4 py-3 font-semibold">Amount Limits</th>
                  <th className="px-4 py-3 font-semibold">Params / Modes</th>
                  <th className="px-4 py-3 font-semibold">Details Status</th>
                  <th className="px-4 py-3 font-semibold">Last Synced</th>
                  <th className="px-4 py-3 font-semibold text-right">Manual Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredBillers.map((b) => {
                  const detail = operatorDetails[b.opid];
                  const isBusy = syncingOpid === b.opid;
                  const detailsStatus = detail ? 'synced' : b.detailsSyncStatus || 'pending';
                  return (
                    <tr
                      key={b.opid}
                      className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
                    >
                      <td className="px-4 py-3 font-mono font-bold text-navy-950 dark:text-white">
                        {b.opid}
                      </td>
                      <td className="px-4 py-3 font-medium text-navy-950 dark:text-slate-100">
                        <div>{b.operatorName}</div>
                        {b.description && (
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate max-w-xs">
                            {b.description}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 uppercase font-mono text-[11px] text-slate-600 dark:text-slate-300">
                        {b.serviceCategory}
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`font-semibold ${
                            (detail?.billFetchSupported ?? b.billFetchSupported)
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-amber-700 dark:text-amber-400'
                          }`}
                        >
                          {(detail?.billFetchSupported ?? b.billFetchSupported)
                            ? 'Supported'
                            : 'Manual'}
                        </span>
                      </td>
                      <td className="px-4 py-3 font-mono tabular-nums text-slate-600 dark:text-slate-300">
                        ₹{detail?.minAmount ?? b.minAmount} – ₹
                        {(detail?.maxAmount ?? b.maxAmount).toLocaleString('en-IN')}
                      </td>
                      <td className="px-4 py-3 font-mono tabular-nums text-slate-600 dark:text-slate-300">
                        {detail
                          ? `${detail.requiredParams.length} field(s) · ${detail.paymentModes.length} mode(s)`
                          : '—'}
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`font-semibold ${
                            detailsStatus === 'synced'
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : detailsStatus === 'failed'
                                ? 'text-red-600 dark:text-red-400'
                                : 'text-amber-700 dark:text-amber-400'
                          }`}
                        >
                          {detailsStatus === 'synced'
                            ? 'Synced'
                            : detailsStatus === 'failed'
                              ? 'Failed (Retry)'
                              : 'Pending Details'}
                        </span>
                      </td>
                      <td className="px-4 py-3 font-mono text-[11px] text-slate-500 dark:text-slate-400 whitespace-nowrap">
                        {formatIsoDate(detail?.fetchedAtIso || b.fetchedAtIso)}
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            disabled={anySyncBusy}
                            onClick={() =>
                              void handleSyncIndividualBiller(
                                b.opid,
                                b.serviceCategory,
                                Boolean(detail),
                              )
                            }
                            className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold disabled:opacity-50 rounded-md ${
                              detail
                                ? 'text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700'
                                : 'text-white bg-navy-900 dark:bg-sky-600 hover:bg-navy-800 dark:hover:bg-sky-500'
                            }`}
                          >
                            <RefreshCw className={`w-3 h-3 ${isBusy ? 'animate-spin' : ''}`} />
                            {isBusy
                              ? 'Syncing...'
                              : detail
                                ? 'Force Update (1 call)'
                                : 'Sync Details (1 call)'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setInspectOpid(b.opid)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-md"
                          >
                            <Code2 className="w-3 h-3" />
                            View JSON
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* 3. Granular 7-Category VahanJankari BBPS Request Tracking */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-navy-950 dark:text-white flex items-center gap-2">
              <Activity className="w-4 h-4 text-navy-700 dark:text-sky-400" />
              VahanJankari BBPS Request Tracking (Reference vs. Live Transactions)
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Separate counters prove Biller List &amp; Biller Details remain frozen at 0 automatic
              calls while Live Bill Enquiry, Payment, and Status Check run live.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void loadPrimaryFirestoreAndMirror()}
            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-navy-800 dark:text-sky-300 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh Stats
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300">
              <tr>
                <th className="px-4 py-3 font-semibold">API Category</th>
                <th className="px-4 py-3 font-semibold">Mode</th>
                <th className="px-4 py-3 font-semibold text-right">Total</th>
                <th className="px-4 py-3 font-semibold text-right">Success</th>
                <th className="px-4 py-3 font-semibold text-right">Failed</th>
                <th className="px-4 py-3 font-semibold">Last Status</th>
                <th className="px-4 py-3 font-semibold">Last Request</th>
                <th className="px-4 py-3 font-semibold">Last Message</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {METRIC_ORDER.map((metaItem) => {
                const stat =
                  apiStats.find((s) => s.metricKey === metaItem.key) ||
                  ({
                    metricKey: metaItem.key,
                    label: metaItem.label,
                    totalRequests: 0,
                    successCount: 0,
                    failedCount: 0,
                    lastRequestAtIso: '',
                    lastStatus: 'idle',
                    lastMessage: '',
                  } as BbpsApiStatRecord);
                return (
                  <tr
                    key={metaItem.key}
                    className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
                  >
                    <td className="px-4 py-3 font-semibold text-navy-950 dark:text-white">
                      {metaItem.label}
                    </td>
                    <td className="px-4 py-3 text-[11px] font-mono">
                      <span
                        className={
                          metaItem.kind === 'reference'
                            ? 'text-slate-600 dark:text-slate-300'
                            : 'text-sky-700 dark:text-sky-400 font-semibold'
                        }
                      >
                        {metaItem.kind === 'reference' ? 'Manual Sync Only' : 'Always Live'}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right font-mono font-bold tabular-nums text-navy-950 dark:text-white">
                      {stat.totalRequests}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                      {stat.successCount}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-red-600 dark:text-red-400">
                      {stat.failedCount}
                    </td>
                    <td className="px-4 py-3 font-mono text-[11px]">
                      <span
                        className={
                          stat.lastStatus === 'SUCCESS'
                            ? 'text-emerald-700 dark:text-emerald-400 font-semibold'
                            : stat.lastStatus === 'FAILED' || stat.lastStatus === 'ERROR'
                              ? 'text-red-600 dark:text-red-400 font-semibold'
                              : 'text-slate-400'
                        }
                      >
                        {stat.lastStatus}
                      </span>
                    </td>
                    <td className="px-4 py-3 font-mono text-[11px] text-slate-500 dark:text-slate-400 whitespace-nowrap">
                      {formatIsoDate(stat.lastRequestAtIso)}
                    </td>
                    <td className="px-4 py-3 text-slate-600 dark:text-slate-300 max-w-xs truncate">
                      {stat.lastMessage || '—'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* 4. Synchronization History */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-navy-950 dark:text-white flex items-center gap-2">
              <History className="w-4 h-4 text-navy-700 dark:text-sky-400" />
              Synchronization History ({syncHistory.length})
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Immutable audit trail of every Admin-triggered FASTag &amp; eChallan reference sync.
            </p>
          </div>
        </div>

        {syncHistory.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400 flex flex-col items-center gap-1.5">
            <Clock className="w-4 h-4 text-slate-400" />
            <span>No manual synchronization runs recorded yet.</span>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300">
                <tr>
                  <th className="px-4 py-3 font-semibold">Timestamp</th>
                  <th className="px-4 py-3 font-semibold">Action</th>
                  <th className="px-4 py-3 font-semibold">Scope / OPID</th>
                  <th className="px-4 py-3 font-semibold">Triggered By</th>
                  <th className="px-4 py-3 font-semibold text-right">API Calls</th>
                  <th className="px-4 py-3 font-semibold text-right">Saved / Failed</th>
                  <th className="px-4 py-3 font-semibold text-right">Quota Left</th>
                  <th className="px-4 py-3 font-semibold">Status</th>
                  <th className="px-4 py-3 font-semibold">Summary</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {syncHistory.map((run) => (
                  <tr
                    key={run.runId}
                    className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
                  >
                    <td className="px-4 py-3 font-mono text-[11px] text-slate-500 dark:text-slate-400 whitespace-nowrap">
                      {formatIsoDate(run.completedAtIso || run.startedAtIso)}
                    </td>
                    <td className="px-4 py-3 font-semibold text-navy-950 dark:text-white whitespace-nowrap">
                      {SYNC_TYPE_LABELS[run.syncType] || run.syncType}
                    </td>
                    <td className="px-4 py-3 font-mono text-[11px] text-slate-600 dark:text-slate-300 uppercase">
                      {run.targetOpid ? `OPID ${run.targetOpid}` : run.serviceCategory}
                    </td>
                    <td className="px-4 py-3 text-slate-600 dark:text-slate-300">
                      {run.actorEmail || run.actorUid || 'Admin'}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums font-semibold text-navy-950 dark:text-white">
                      {run.apiCallsMade}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums">
                      <span className="text-emerald-700 dark:text-emerald-400 font-semibold">
                        {run.recordsSaved}
                      </span>{' '}
                      /{' '}
                      <span className="text-red-600 dark:text-red-400">{run.recordsFailed}</span>
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">
                      {run.quotaRemaining >= 0 ? run.quotaRemaining : '—'}
                    </td>
                    <td className="px-4 py-3 font-mono text-[11px] uppercase">
                      <span
                        className={
                          run.status === 'completed'
                            ? 'text-emerald-700 dark:text-emerald-400 font-semibold'
                            : run.status === 'partial'
                              ? 'text-amber-700 dark:text-amber-400 font-semibold'
                              : 'text-red-600 dark:text-red-400 font-semibold'
                        }
                      >
                        {run.status}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-slate-600 dark:text-slate-300 max-w-sm">
                      {run.message || '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* View Original API Response Modal */}
      {inspectOpid && inspectPayload && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label={`Original VahanJankari BBPS response for OPID ${inspectOpid}`}
        >
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl w-full max-w-3xl max-h-[85vh] flex flex-col overflow-hidden shadow-xl">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-navy-950 dark:text-white">
                  Original VahanJankari BBPS Response — OPID {inspectOpid}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {inspectPayload.billerRecord?.operatorName ||
                    inspectPayload.operatorDetails?.operatorName ||
                    'Biller Record'}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleCopyJson}
                  className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-navy-800 dark:text-sky-300 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg"
                >
                  <Copy className="w-3.5 h-3.5" />
                  {copiedJson ? 'Copied' : 'Copy JSON'}
                </button>
                <button
                  type="button"
                  onClick={() => setInspectOpid(null)}
                  className="p-1.5 text-slate-500 hover:text-navy-950 dark:hover:text-white rounded-lg"
                  aria-label="Close modal"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div className="p-5 overflow-auto flex-1 bg-slate-950 text-slate-100 font-mono text-xs leading-relaxed">
              <pre className="whitespace-pre-wrap break-words">
                {JSON.stringify(inspectPayload, null, 2)}
              </pre>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
