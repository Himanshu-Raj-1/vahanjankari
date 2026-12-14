import { lazy, Suspense, useEffect, type ComponentType } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { ErrorBoundary } from './components/ErrorBoundary';
import { PortalProvider } from './context/PortalContext';
import { Navbar } from './components/Navbar';
import { Footer, UtilityBar } from './components/LayoutChrome';
import { AuthModal } from './components/AuthModal';
import { WhatsAppSupportWidget } from './components/WhatsAppSupportWidget';
import { HomePage } from './pages/HomePage';

function isChunkLoadError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err || '');
  return (
    msg.includes('Failed to fetch dynamically imported module') ||
    msg.includes('Importing a module script failed') ||
    msg.includes('Loading chunk') ||
    msg.includes('error loading dynamically imported module')
  );
}

function lazyWithRetry<T extends ComponentType<any>>(
  loader: () => Promise<{ default: T }>,
) {
  return lazy(async () => {
    const delays = [450, 1000];
    let lastError: unknown;

    for (let attempt = 0; attempt <= delays.length; attempt++) {
      try {
        const mod = await loader();
        try {
          sessionStorage.removeItem('vj_chunk_reload_path');
        } catch {
          // Ignore storage restrictions
        }
        return mod;
      } catch (err) {
        lastError = err;
        if (!isChunkLoadError(err) || attempt === delays.length) {
          break;
        }
        await new Promise((resolve) => setTimeout(resolve, delays[attempt]));
      }
    }

    // If the server just restarted or deployed new chunk hashes, reload once cleanly
    if (isChunkLoadError(lastError) && typeof window !== 'undefined') {
      try {
        const currentPath = window.location.pathname;
        const alreadyReloaded = sessionStorage.getItem('vj_chunk_reload_path');
        if (alreadyReloaded !== currentPath) {
          sessionStorage.setItem('vj_chunk_reload_path', currentPath);
          window.location.reload();
          return new Promise<{ default: T }>(() => {});
        }
      } catch {
        // Fall through to ErrorBoundary if sessionStorage is unavailable
      }
    }

    throw lastError;
  });
}

const VehicleCheckPage = lazyWithRetry(() =>
  import('./pages/VehicleCheckPage').then((m) => ({ default: m.VehicleCheckPage })),
);
const DrivingLicencePage = lazyWithRetry(() =>
  import('./pages/DrivingLicencePage').then((m) => ({ default: m.DrivingLicencePage })),
);
const PaymentOrderPage = lazyWithRetry(() =>
  import('./pages/PaymentOrderPage').then((m) => ({ default: m.PaymentOrderPage })),
);
const UserDashboardPage = lazyWithRetry(() =>
  import('./pages/UserDashboardPage').then((m) => ({ default: m.UserDashboardPage })),
);
const AdminDashboardPage = lazyWithRetry(() =>
  import('./pages/AdminDashboardPage').then((m) => ({ default: m.AdminDashboardPage })),
);
const LegalPage = lazyWithRetry(() =>
  import('./pages/LegalPage').then((m) => ({ default: m.LegalPage })),
);
const SeoLandingPage = lazyWithRetry(() =>
  import('./pages/SeoLandingPage').then((m) => ({ default: m.SeoLandingPage })),
);
const BlogListPage = lazyWithRetry(() =>
  import('./pages/BlogListPage').then((m) => ({ default: m.BlogListPage })),
);
const BlogPostPage = lazyWithRetry(() =>
  import('./pages/BlogPostPage').then((m) => ({ default: m.BlogPostPage })),
);
const PartnerLandingPage = lazyWithRetry(() =>
  import('./pages/PartnerLandingPage').then((m) => ({ default: m.PartnerLandingPage })),
);
const PartnerRegisterPage = lazyWithRetry(() =>
  import('./pages/PartnerRegisterPage').then((m) => ({ default: m.PartnerRegisterPage })),
);
const PartnerLoginPage = lazyWithRetry(() =>
  import('./pages/PartnerLoginPage').then((m) => ({ default: m.PartnerLoginPage })),
);
const PartnerStatusPage = lazyWithRetry(() =>
  import('./pages/PartnerStatusPage').then((m) => ({ default: m.PartnerStatusPage })),
);
const PartnerLegalPage = lazyWithRetry(() =>
  import('./pages/PartnerLegalPage').then((m) => ({ default: m.PartnerLegalPage })),
);
const PartnerPanelPage = lazyWithRetry(() =>
  import('./pages/PartnerPanelPage').then((m) => ({ default: m.PartnerPanelPage })),
);
const AuthCallbackPage = lazyWithRetry(() =>
  import('./pages/AuthCallbackPage').then((m) => ({ default: m.AuthCallbackPage })),
);
const ResetPasswordPage = lazyWithRetry(() =>
  import('./pages/ResetPasswordPage').then((m) => ({ default: m.ResetPasswordPage })),
);

function RouteLoadingFallback() {
  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-20 flex items-center justify-center">
      <div className="flex items-center gap-3 text-sm font-medium text-slate-600 dark:text-slate-300">
        <span className="h-4 w-4 rounded-full border-2 border-royal-600 border-t-transparent animate-spin" />
        <span>Loading VahanJankari...</span>
      </div>
    </div>
  );
}

function ScrollToTop() {
  const { pathname, search, hash } = useLocation();

  useEffect(() => {
    if (hash) {
      const target = document.getElementById(hash.slice(1));
      if (target) {
        target.scrollIntoView({ behavior: 'smooth' });
        return;
      }
    }
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' as ScrollBehavior });
  }, [pathname, search, hash]);

  return null;
}

function LegacyPaymentOrderRedirect() {
  const { search } = useLocation();
  const params = new URLSearchParams(search);
  const orderId = params.get('orderId') || params.get('order_id') || '';
  const cfOrderId = params.get('cf_order_id') || '';
  if (!orderId) {
    return <Navigate to="/dashboard" replace />;
  }
  const suffix = cfOrderId ? `?cf_order_id=${encodeURIComponent(cfOrderId)}` : '';
  return <Navigate to={`/payment/${encodeURIComponent(orderId)}${suffix}`} replace />;
}

export default function App() {
  return (
    <ErrorBoundary>
      <BrowserRouter>
        <ScrollToTop />
        <PortalProvider>
          <div className="min-h-screen flex flex-col bg-[#F8FAFC] dark:bg-slate-950 text-[#172033] dark:text-slate-100 transition-colors overflow-x-clip">
            <UtilityBar />
            <Navbar />
            <main className="flex-1">
              <Suspense fallback={<RouteLoadingFallback />}>
                <Routes>
                  <Route path="/" element={<HomePage />} />
                  <Route path="/vehicle-check" element={<VehicleCheckPage />} />
                  <Route path="/driving-licence" element={<DrivingLicencePage />} />

                {/* Dedicated SEO Landing Pages */}
                <Route
                  path="/rc-verification-online"
                  element={<SeoLandingPage slug="rc-verification-online" />}
                />
                <Route
                  path="/driving-licence-verification"
                  element={<SeoLandingPage slug="driving-licence-verification" />}
                />
                <Route
                  path="/vehicle-information"
                  element={<SeoLandingPage slug="vehicle-information" />}
                />
                <Route
                  path="/rto-code-list-india"
                  element={<SeoLandingPage slug="rto-code-list-india" />}
                />
                <Route
                  path="/rc-status-check-guide"
                  element={<SeoLandingPage slug="rc-status-check-guide" />}
                />
                <Route
                  path="/dl-status-check-guide"
                  element={<SeoLandingPage slug="dl-status-check-guide" />}
                />
                <Route
                  path="/vehicle-registration-information"
                  element={<SeoLandingPage slug="vehicle-registration-information" />}
                />

                {/* Editorial RTO & Verification Blog */}
                <Route path="/blog" element={<BlogListPage />} />
                <Route path="/blog/:slug" element={<BlogPostPage />} />

                {/* Public Partner Program Pages */}
                <Route path="/partners" element={<PartnerLandingPage />} />
                <Route path="/partner/register" element={<PartnerRegisterPage />} />
                <Route path="/partner/login" element={<PartnerLoginPage />} />
                <Route path="/partner/status" element={<PartnerStatusPage />} />
                <Route path="/partner/terms" element={<PartnerLegalPage type="terms" />} />
                <Route path="/partner/privacy" element={<PartnerLegalPage type="privacy" />} />

                {/* Private Partner Panel Workspace (Strictly Access-Controlled) */}
                <Route path="/partner/dashboard" element={<PartnerPanelPage />} />
                <Route path="/partner/rc" element={<PartnerPanelPage />} />
                <Route path="/partner/dl" element={<PartnerPanelPage />} />
                <Route path="/partner/downloads" element={<PartnerPanelPage />} />
                <Route path="/partner/payments" element={<PartnerPanelPage />} />
                <Route path="/partner/profile" element={<PartnerPanelPage />} />
                <Route path="/partner/notifications" element={<PartnerPanelPage />} />
                <Route path="/partner/support" element={<PartnerPanelPage />} />

                {/* Authentication Callback & Password Recovery Routes */}
                <Route path="/auth/callback" element={<AuthCallbackPage />} />
                <Route path="/auth/reset-password" element={<ResetPasswordPage />} />

                {/* Private / Account Routes (noindex enforced) */}
                <Route path="/payment/:orderId" element={<PaymentOrderPage />} />
                <Route path="/payment-order" element={<LegacyPaymentOrderRedirect />} />
                <Route path="/dashboard" element={<UserDashboardPage />} />
                <Route path="/admin" element={<AdminDashboardPage />} />

                {/* Legal & Company Info Pages */}
                <Route path="/legal/:docType" element={<LegalPage />} />
                <Route path="/about" element={<Navigate to="/legal/about" replace />} />
                <Route path="/about-us" element={<Navigate to="/legal/about" replace />} />
                <Route path="/contact" element={<Navigate to="/legal/contact" replace />} />
                <Route path="/contact-us" element={<Navigate to="/legal/contact" replace />} />
                <Route path="/terms" element={<Navigate to="/legal/terms" replace />} />
                <Route path="/terms-and-conditions" element={<Navigate to="/legal/terms" replace />} />
                <Route path="/privacy" element={<Navigate to="/legal/privacy" replace />} />
                <Route path="/privacy-policy" element={<Navigate to="/legal/privacy" replace />} />
                <Route path="/refund" element={<Navigate to="/legal/refund" replace />} />
                <Route path="/refund-policy" element={<Navigate to="/legal/refund" replace />} />
                <Route path="/disclaimer" element={<Navigate to="/legal/disclaimer" replace />} />
                <Route path="*" element={<Navigate to="/" replace />} />
              </Routes>
              </Suspense>
            </main>
            <Footer />
            <AuthModal />
            <WhatsAppSupportWidget />
          </div>
        </PortalProvider>
      </BrowserRouter>
    </ErrorBoundary>
  );
}
