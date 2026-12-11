import { initializeApp } from 'firebase/app';
import {
  browserLocalPersistence,
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  setPersistence,
  signInWithPopup,
  type User,
} from 'firebase/auth';
import {
  doc,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
  type Firestore,
} from 'firebase/firestore';
import { getStorage } from 'firebase/storage';
import firebaseConfig from '../../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);

function createFirestoreInstance(): Firestore {
  try {
    // Force HTTP long-polling to avoid WebChannel streaming stalls behind proxies,
    // mobile ISPs, antivirus HTTPS scanners, and embedded iframes that cause
    // "Backend didn't respond within 10 seconds" / offline errors.
    return initializeFirestore(
      app,
      {
        experimentalForceLongPolling: true,
        experimentalLongPollingOptions: { timeoutSeconds: 10 },
        ignoreUndefinedProperties: true,
      },
      firebaseConfig.firestoreDatabaseId,
    );
  } catch {
    return getFirestore(app, firebaseConfig.firestoreDatabaseId);
  }
}

export const db = createFirestoreInstance();
export const auth = getAuth(app);
export const storage = getStorage(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

// Ensure fast local persistence without blocking initial module evaluation
void setPersistence(auth, browserLocalPersistence).catch(() => {});

let activePopupCancel: (() => void) | null = null;

export function cancelPendingGooglePopup(): void {
  if (activePopupCancel) {
    const cancel = activePopupCancel;
    activePopupCancel = null;
    cancel();
  }
}

/**
 * Resilient Google sign-in wrapper around Firebase `signInWithPopup`:
 * 1. Short-circuits immediately if `onAuthStateChanged` emits a verified user
 *    before the popup window finishes tearing down (eliminates lingering "Connecting...").
 * 2. Enforces a clean timeout so blocked/orphaned popups never trap the UI forever.
 * 3. Supports instant manual cancellation via `cancelPendingGooglePopup()`.
 */
export async function signInWithGoogleFast(timeoutMs = 25000): Promise<User> {
  // Cancel any stale in-flight attempt before opening a fresh popup
  cancelPendingGooglePopup();

  return new Promise<User>((resolve, reject) => {
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let unsubAuth: (() => void) | null = null;

    const cleanup = () => {
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      if (unsubAuth) {
        unsubAuth();
        unsubAuth = null;
      }
      if (activePopupCancel === cancelSelf) {
        activePopupCancel = null;
      }
    };

    const settleResolve = (u: User) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(u);
    };

    const settleReject = (err: Error & { code?: string }) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(err);
    };

    const cancelSelf = () => {
      const err = new Error('Google sign-in was cancelled.') as Error & { code?: string };
      err.code = 'auth/popup-cancelled-by-app';
      settleReject(err);
    };

    activePopupCancel = cancelSelf;

    // Watch auth state directly so we resolve the instant Firebase signs the user in
    const initialUid = auth.currentUser?.uid || null;
    unsubAuth = onAuthStateChanged(auth, (u) => {
      if (u && u.emailVerified && u.uid !== initialUid) {
        settleResolve(u);
      }
    });

    timer = setTimeout(() => {
      const err = new Error(
        'Google sign-in is taking too long. Check if a Google popup window is open behind this tab or blocked by your browser, then click Retry.',
      ) as Error & { code?: string };
      err.code = 'auth/popup-timeout';
      settleReject(err);
    }, timeoutMs);

    signInWithPopup(auth, googleProvider)
      .then((cred) => {
        settleResolve(cred.user);
      })
      .catch((rawErr: unknown) => {
        const err =
          rawErr instanceof Error
            ? (rawErr as Error & { code?: string })
            : (new Error('Google sign-in failed. Please try again.') as Error & { code?: string });
        // If Firebase already signed the user in despite a COOP popup-close warning, treat as success!
        if (auth.currentUser && auth.currentUser.emailVerified && auth.currentUser.uid !== initialUid) {
          settleResolve(auth.currentUser);
          return;
        }
        settleReject(err);
      });
  });
}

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

export function isFirestoreOfflineError(error: unknown): boolean {
  const code =
    error && typeof error === 'object' && 'code' in error ? String((error as { code?: unknown }).code) : '';
  const msg = error instanceof Error ? error.message.toLowerCase() : String(error || '').toLowerCase();
  return (
    code === 'unavailable' ||
    msg.includes('client is offline') ||
    msg.includes('could not reach cloud firestore') ||
    msg.includes('failed to get document because the client is offline')
  );
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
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
  if (isFirestoreOfflineError(error)) {
    console.warn('Firestore transient offline state:', JSON.stringify(errInfo));
  } else {
    console.error('Firestore Error:', JSON.stringify(errInfo));
  }
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.warn('Firestore connection check timed out (network or proxy delay). Will reconnect automatically.');
    }
  }
}

void testConnection();
