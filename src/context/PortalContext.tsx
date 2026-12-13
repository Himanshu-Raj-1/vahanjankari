import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  mapSupabaseUser,
  signOutSupabase,
  supabase,
  type AppAuthUser,
} from '../lib/supabase';
import {
  DEFAULT_PORTAL_SETTINGS,
  ensureUserProfile,
  getPortalSettings,
  getSeoGlobalSettings,
  getSeoPagesMap,
  listPublishedBlogPosts,
  type PortalSettingsDoc,
  type UserProfileDoc,
} from '../lib/firestoreService';
import {
  getPartnerApplication,
  getPartnerProfile,
  subscribePartnerApplication,
  subscribePartnerProfile,
  type PartnerApplicationDoc,
  type PartnerProfileDoc,
} from '../lib/partnerFirestoreService';
import {
  DEFAULT_BLOG_ARTICLES,
  DEFAULT_SEO_GLOBAL_SETTINGS,
  DEFAULT_SEO_PAGES,
  type BlogArticleRecord,
  type SeoGlobalSettings,
  type SeoPageConfig,
} from '../../shared/seoConfig';
import { fetchPortalHealth, verifySessionWithServer } from '../lib/apiClient';
import { TRANSLATIONS, type Language, type Translations } from '../i18n/translations';

export type ThemeMode = 'light' | 'dark';

interface AuthModalRequest {
  open: boolean;
  reason?: string;
  onSuccess?: () => void;
}

interface PortalContextValue {
  user: AppAuthUser | null;
  profile: UserProfileDoc | null;
  partnerApplication: PartnerApplicationDoc | null;
  partnerProfile: PartnerProfileDoc | null;
  partnerLoading: boolean;
  isApprovedPartner: boolean;
  isSuspendedPartner: boolean;
  effectiveReportPrice: number;
  authReady: boolean;
  isAdmin: boolean;
  language: Language;
  setLanguage: (lang: Language) => void;
  theme: ThemeMode;
  setTheme: (mode: ThemeMode) => void;
  toggleTheme: () => void;
  t: Translations;
  portalMode: 'demo' | 'production';
  portalSettings: PortalSettingsDoc;
  seoPages: Record<string, SeoPageConfig>;
  seoSettings: SeoGlobalSettings;
  blogArticles: BlogArticleRecord[];
  refreshPortalSettings: () => Promise<void>;
  refreshSeoData: () => Promise<void>;
  refreshProfile: () => Promise<{ isAdmin: boolean }>;
  refreshPartnerState: () => Promise<void>;
  authModal: AuthModalRequest;
  openAuthModal: (reason?: string, onSuccess?: () => void) => void;
  closeAuthModal: () => void;
  logout: () => Promise<void>;
}

const PortalContext = createContext<PortalContextValue | null>(null);

export function PortalProvider({ children }: { children: React.ReactNode }) {
  const navigate = useNavigate();
  const [user, setUser] = useState<AppAuthUser | null>(null);
  const [profile, setProfile] = useState<UserProfileDoc | null>(null);
  const [partnerApplication, setPartnerApplication] = useState<PartnerApplicationDoc | null>(null);
  const [partnerProfile, setPartnerProfile] = useState<PartnerProfileDoc | null>(null);
  const [partnerLoading, setPartnerLoading] = useState(false);
  const [authReady, setAuthReady] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [language, setLanguageState] = useState<Language>(() => {
    try {
      const saved = localStorage.getItem('vahanjankari_lang');
      return saved === 'hi' ? 'hi' : 'en';
    } catch {
      return 'en';
    }
  });
  const [theme, setThemeState] = useState<ThemeMode>(() => {
    try {
      const saved = localStorage.getItem('vahanjankari_theme');
      if (saved === 'dark' || saved === 'light') return saved;
      return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    } catch {
      return 'light';
    }
  });
  const [portalMode, setPortalMode] = useState<'demo' | 'production'>('production');
  const [portalSettings, setPortalSettings] = useState<PortalSettingsDoc>(DEFAULT_PORTAL_SETTINGS);
  const [seoPages, setSeoPages] = useState<Record<string, SeoPageConfig>>(() =>
    Object.fromEntries(DEFAULT_SEO_PAGES.map((p) => [p.pageKey, p])),
  );
  const [seoSettings, setSeoSettings] = useState<SeoGlobalSettings>(DEFAULT_SEO_GLOBAL_SETTINGS);
  const [blogArticles, setBlogArticles] = useState<BlogArticleRecord[]>(DEFAULT_BLOG_ARTICLES);
  const [authModal, setAuthModal] = useState<AuthModalRequest>({ open: false });
  const languageRef = useRef<Language>(language);
  const syncSeqRef = useRef(0);

  useEffect(() => {
    languageRef.current = language;
  }, [language]);

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      localStorage.setItem('vahanjankari_theme', theme);
    } catch {
      // Ignore storage errors
    }
  }, [theme]);

  const setTheme = useCallback((mode: ThemeMode) => {
    setThemeState(mode);
  }, []);

  const toggleTheme = useCallback(() => {
    setThemeState((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  const setLanguage = useCallback((lang: Language) => {
    setLanguageState(lang);
    try {
      localStorage.setItem('vahanjankari_lang', lang);
    } catch {
      // Ignore storage errors
    }
  }, []);

  const refreshPortalSettings = useCallback(async () => {
    const [healthRes, firestoreSettings] = await Promise.all([
      fetchPortalHealth().catch(() => null),
      getPortalSettings().catch(() => DEFAULT_PORTAL_SETTINGS),
    ]);

    const normalizeSupportEmail = (email: string | undefined) => {
      const clean = (email || '').trim();
      if (!clean || /^support@(vahanjankari|vahansetu)\.in$/i.test(clean)) {
        return DEFAULT_PORTAL_SETTINGS.supportEmail;
      }
      return clean;
    };

    const normalizeSupportPhone = (phone: string | undefined) => {
      const clean = (phone || '').trim();
      const digits = clean.replace(/\D/g, '');
      if (!clean || digits.endsWith('9800000040')) {
        return DEFAULT_PORTAL_SETTINGS.supportPhone;
      }
      return clean;
    };

    const normalizedSettings: PortalSettingsDoc = {
      ...DEFAULT_PORTAL_SETTINGS,
      ...firestoreSettings,
      partnerReportPrice:
        typeof firestoreSettings.partnerReportPrice === 'number'
          ? firestoreSettings.partnerReportPrice
          : healthRes?.partnerReportPrice ?? DEFAULT_PORTAL_SETTINGS.partnerReportPrice,
      partnerRegistrationFee:
        typeof firestoreSettings.partnerRegistrationFee === 'number' &&
        firestoreSettings.partnerRegistrationFee !== 249
          ? firestoreSettings.partnerRegistrationFee
          : healthRes?.partnerRegistrationFee ?? DEFAULT_PORTAL_SETTINGS.partnerRegistrationFee,
      qrImageUrl: firestoreSettings.qrImageUrl?.trim() || DEFAULT_PORTAL_SETTINGS.qrImageUrl,
      supportEmail: normalizeSupportEmail(firestoreSettings.supportEmail),
      supportPhone: normalizeSupportPhone(firestoreSettings.supportPhone),
    };

    if (healthRes) {
      setPortalMode(healthRes.portalMode);
      const hasCustomSettings = firestoreSettings.updatedBy !== 'system';
      setPortalSettings(
        hasCustomSettings
          ? normalizedSettings
          : {
              ...DEFAULT_PORTAL_SETTINGS,
              reportPrice: healthRes.defaultReportPrice,
              partnerReportPrice:
                healthRes.partnerReportPrice ?? DEFAULT_PORTAL_SETTINGS.partnerReportPrice,
              partnerRegistrationFee:
                healthRes.partnerRegistrationFee ?? DEFAULT_PORTAL_SETTINGS.partnerRegistrationFee,
              upiId: DEFAULT_PORTAL_SETTINGS.upiId,
              upiPayeeName: DEFAULT_PORTAL_SETTINGS.upiPayeeName,
              qrImageUrl: DEFAULT_PORTAL_SETTINGS.qrImageUrl,
            },
      );
    } else {
      setPortalSettings(normalizedSettings);
    }
  }, []);

  const refreshSeoData = useCallback(async () => {
    const [pagesMap, globalSeo, posts] = await Promise.all([
      getSeoPagesMap(),
      getSeoGlobalSettings(),
      listPublishedBlogPosts(),
    ]);
    setSeoPages(pagesMap);
    setSeoSettings(globalSeo);
    setBlogArticles(posts);
  }, []);

  useEffect(() => {
    void refreshPortalSettings();
    void refreshSeoData();
  }, [refreshPortalSettings, refreshSeoData]);

  const loadPartnerForUid = useCallback(async (uid: string) => {
    setPartnerLoading(true);
    try {
      const [appDoc, profDoc] = await Promise.all([
        getPartnerApplication(uid).catch(() => null),
        getPartnerProfile(uid).catch(() => null),
      ]);
      setPartnerApplication(appDoc);
      setPartnerProfile(profDoc);
    } finally {
      setPartnerLoading(false);
    }
  }, []);

  const syncUserState = useCallback(
    async (authUser: AppAuthUser | null): Promise<{ isAdmin: boolean }> => {
      const seq = ++syncSeqRef.current;

      if (!authUser) {
        setUser(null);
        setProfile(null);
        setPartnerApplication(null);
        setPartnerProfile(null);
        setIsAdmin(false);
        setAuthReady(true);
        return { isAdmin: false };
      }

      setUser(authUser);

      if (!authUser.emailVerified) {
        setProfile(null);
        setPartnerApplication(null);
        setPartnerProfile(null);
        setIsAdmin(false);
        setAuthReady(true);
        return { isAdmin: false };
      }

      let serverAdmin = false;
      let sessionRejected = false;

      const verifyPromise = verifySessionWithServer(6000)
        .then((verified) => {
          serverAdmin = Boolean(verified.user?.isAdmin);
          return serverAdmin;
        })
        .catch((err: unknown) => {
          const status = (err as { status?: number })?.status;
          if (status === 401) {
            sessionRejected = true;
          }
          // Fail closed on admin checks — never trust frontend email/client flags
          return false;
        });

      const ensureProfileWithRetry = async (): Promise<UserProfileDoc | null> => {
        try {
          return await ensureUserProfile(authUser, false, languageRef.current);
        } catch (err) {
          const status = (err as { status?: number })?.status;
          if (status === 401) {
            sessionRejected = true;
            return null;
          }
          const msg = err instanceof Error ? err.message : String(err);
          const isTransientNetwork =
            msg.toLowerCase().includes('offline') ||
            msg.toLowerCase().includes('unavailable') ||
            msg.toLowerCase().includes('network');
          if (isTransientNetwork) {
            await new Promise((r) => setTimeout(r, 2000));
            if (seq !== syncSeqRef.current) return null;
            try {
              return await ensureUserProfile(authUser, false, languageRef.current);
            } catch {
              return null;
            }
          }
          return null;
        }
      };

      const [verifiedAdmin, userDoc] = await Promise.all([
        verifyPromise,
        ensureProfileWithRetry(),
      ]);

      if (seq !== syncSeqRef.current) {
        return { isAdmin: Boolean(verifiedAdmin) };
      }

      if (sessionRejected) {
        await signOutSupabase().catch(() => {});
        if (seq !== syncSeqRef.current) return { isAdmin: false };
        setUser(null);
        setProfile(null);
        setPartnerApplication(null);
        setPartnerProfile(null);
        setIsAdmin(false);
        setAuthReady(true);
        return { isAdmin: false };
      }

      if (userDoc) {
        setProfile(userDoc);
      }
      const resolvedAdmin = Boolean(verifiedAdmin);
      setIsAdmin(resolvedAdmin);
      setAuthReady(true);
      return { isAdmin: resolvedAdmin };
    },
    [],
  );

  useEffect(() => {
    if (!supabase) {
      setAuthReady(true);
      return;
    }

    let mounted = true;
    void supabase.auth.getSession().then(({ data }) => {
      if (!mounted) return;
      void syncUserState(mapSupabaseUser(data.session?.user));
    });

    const { data: subscriptionData } = supabase.auth.onAuthStateChange((event, session) => {
      if (!mounted) return;
      if (event === 'PASSWORD_RECOVERY') {
        navigate('/auth/reset-password', { replace: true });
        return;
      }
      if (event === 'SIGNED_OUT') {
        void syncUserState(null);
        return;
      }
      void syncUserState(mapSupabaseUser(session?.user));
    });

    return () => {
      mounted = false;
      subscriptionData.subscription.unsubscribe();
    };
  }, [navigate, syncUserState]);

  useEffect(() => {
    if (!user?.uid || !user.emailVerified) {
      setPartnerLoading(false);
      return;
    }
    const uid = user.uid;
    setPartnerLoading(true);
    let appReady = false;
    let profileReady = false;
    const finishIfReady = () => {
      if (appReady && profileReady) {
        setPartnerLoading(false);
      }
    };
    const safetyTimer = setTimeout(() => {
      setPartnerLoading(false);
    }, 6000);

    const unsubApp = subscribePartnerApplication(uid, (docData) => {
      setPartnerApplication(docData);
      appReady = true;
      finishIfReady();
    });
    const unsubProfile = subscribePartnerProfile(uid, (docData) => {
      setPartnerProfile(docData);
      profileReady = true;
      finishIfReady();
    });
    return () => {
      clearTimeout(safetyTimer);
      unsubApp();
      unsubProfile();
    };
  }, [user?.uid, user?.emailVerified]);

  useEffect(() => {
    if (!user?.emailVerified || profile) return;
    const handleOnline = () => {
      if (user) {
        void syncUserState(user);
      }
    };
    window.addEventListener('online', handleOnline);
    return () => window.removeEventListener('online', handleOnline);
  }, [user, profile, syncUserState]);

  const refreshProfile = useCallback(async (): Promise<{ isAdmin: boolean }> => {
    if (!supabase) return { isAdmin: false };
    const { data } = await supabase.auth.getUser();
    const mapped = mapSupabaseUser(data.user);
    if (mapped) {
      return syncUserState(mapped);
    }
    return { isAdmin: false };
  }, [syncUserState]);

  const refreshPartnerState = useCallback(async () => {
    if (user && user.emailVerified) {
      await loadPartnerForUid(user.uid);
    }
  }, [user, loadPartnerForUid]);

  const openAuthModal = useCallback((reason?: string, onSuccess?: () => void) => {
    setAuthModal({ open: true, reason, onSuccess });
  }, []);

  const closeAuthModal = useCallback(() => {
    setAuthModal({ open: false });
  }, []);

  const logout = useCallback(async () => {
    await signOutSupabase();
    setUser(null);
    setProfile(null);
    setPartnerApplication(null);
    setPartnerProfile(null);
    setIsAdmin(false);
  }, []);

  const isApprovedPartner = Boolean(
    partnerProfile &&
      partnerProfile.accountStatus === 'active' &&
      partnerProfile.applicationStatus === 'approved' &&
      partnerProfile.paymentStatus === 'paid' &&
      partnerProfile.partnerId,
  );

  const isSuspendedPartner = Boolean(
    partnerProfile && partnerProfile.accountStatus === 'suspended',
  );

  const effectiveReportPrice = isApprovedPartner
    ? (portalSettings.partnerReportPrice ?? 20)
    : (portalSettings.reportPrice ?? 40);

  return (
    <PortalContext.Provider
      value={{
        user,
        profile,
        partnerApplication,
        partnerProfile,
        partnerLoading,
        isApprovedPartner,
        isSuspendedPartner,
        effectiveReportPrice,
        authReady,
        isAdmin,
        language,
        setLanguage,
        theme,
        setTheme,
        toggleTheme,
        t: TRANSLATIONS[language],
        portalMode,
        portalSettings,
        seoPages,
        seoSettings,
        blogArticles,
        refreshPortalSettings,
        refreshSeoData,
        refreshProfile,
        refreshPartnerState,
        authModal,
        openAuthModal,
        closeAuthModal,
        logout,
      }}
    >
      {children}
    </PortalContext.Provider>
  );
}

export function usePortal(): PortalContextValue {
  const ctx = useContext(PortalContext);
  if (!ctx) {
    throw new Error('usePortal must be used inside PortalProvider');
  }
  return ctx;
}
