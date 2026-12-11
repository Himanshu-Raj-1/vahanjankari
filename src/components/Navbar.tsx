import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'motion/react';
import { Menu, Moon, Sun, X } from 'lucide-react';
import { usePortal } from '../context/PortalContext';

export function Navbar() {
  const {
    user,
    isAdmin,
    isApprovedPartner,
    partnerApplication,
    language,
    setLanguage,
    theme,
    toggleTheme,
    t,
    openAuthModal,
    logout,
  } = usePortal();
  const [mobileOpen, setMobileOpen] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();

  const partnerTarget = isApprovedPartner
    ? '/partner/dashboard'
    : partnerApplication
      ? '/partner/status'
      : '/partners';

  // Guides moved to Footer; Dashboard shown ONLY after user signs in / signs up
  const navLinks = [
    { to: '/vehicle-check', label: t.nav.vehicleCheck },
    { to: '/driving-licence', label: t.nav.dlCheck },
    { to: '/echallan', label: 'eChallan' },
    { to: '/fastag', label: 'FASTag' },
    { to: partnerTarget, label: isApprovedPartner ? 'Partner Panel' : 'Partner' },
    ...(user ? [{ to: '/dashboard', label: t.nav.dashboard }] : []),
    ...(isAdmin ? [{ to: '/admin', label: t.nav.admin }] : []),
  ];

  const isActive = (path: string) => {
    if (path.startsWith('/#')) return false;
    if (path.startsWith('/partner')) {
      return location.pathname === '/partners' || location.pathname.startsWith('/partner/');
    }
    return location.pathname === path;
  };

  const handleNavClick = () => {
    setMobileOpen(false);
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' as ScrollBehavior });
  };

  return (
    <header className="sticky top-0 z-40 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-[#E2E8F0] dark:border-slate-800 transition-colors">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4 lg:gap-6">
        {/* Zone 1: Single-line Brand Wordmark */}
        <Link
          to="/"
          onClick={handleNavClick}
          className="inline-flex items-center gap-2.5 text-xl font-extrabold tracking-tight text-navy-900 dark:text-white whitespace-nowrap shrink-0 group"
        >
          <span
            aria-hidden="true"
            className="w-8 h-8 rounded-lg bg-navy-900 dark:bg-royal-600 text-white inline-flex items-center justify-center font-display text-sm font-extrabold shadow-xs group-hover:bg-royal-600 dark:group-hover:bg-royal-500 transition-colors"
          >
            VJ
          </span>
          <span>{t.brandName}</span>
        </Link>

        {/* Zone 2: Clean single-line text navigation links */}
        <nav
          aria-label="Primary Navigation"
          className="hidden lg:flex items-center gap-5 xl:gap-6 text-sm font-medium text-[#64748B] dark:text-slate-300"
        >
          {navLinks.map((item) => (
            <Link
              key={item.to}
              to={item.to}
              onClick={handleNavClick}
              className={`relative py-2 transition-colors whitespace-nowrap shrink-0 ${
                isActive(item.to)
                  ? 'text-navy-900 dark:text-white font-semibold'
                  : 'hover:text-navy-900 dark:hover:text-white'
              }`}
            >
              {item.label}
              {isActive(item.to) && (
                <motion.span
                  layoutId="nav-active-underline"
                  transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
                  className="absolute inset-x-0 -bottom-[1px] h-0.5 rounded-full bg-royal-600 dark:bg-royal-500"
                />
              )}
            </Link>
          ))}
        </nav>

        {/* Zone 3: Dark, English, हिंदी, Sign In / Sign Up — ALL 4 IN ONE SINGLE LINE */}
        <div className="hidden md:flex items-center gap-2 flex-nowrap shrink-0">
          <button
            type="button"
            onClick={toggleTheme}
            aria-label={theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
            className="btn-press inline-flex items-center gap-1.5 px-2.5 py-2 text-xs font-semibold rounded-lg bg-slate-100 dark:bg-slate-800 text-[#172033] dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700 border border-[#E2E8F0] dark:border-slate-700 transition-colors whitespace-nowrap shrink-0"
          >
            {theme === 'dark' ? (
              <>
                <Sun className="w-3.5 h-3.5 text-accent-500" />
                <span>{language === 'hi' ? 'लाइट' : 'Light'}</span>
              </>
            ) : (
              <>
                <Moon className="w-3.5 h-3.5 text-navy-900 dark:text-sky-300" />
                <span>{language === 'hi' ? 'डार्क' : 'Dark'}</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={() => setLanguage('en')}
            className={`btn-press px-2.5 py-2 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
              language === 'en'
                ? 'bg-navy-900 dark:bg-royal-600 text-white border-navy-900 dark:border-royal-600'
                : 'bg-white dark:bg-slate-800 text-[#172033] dark:text-slate-200 border-[#E2E8F0] dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700'
            }`}
          >
            English
          </button>

          <button
            type="button"
            onClick={() => setLanguage('hi')}
            className={`btn-press px-2.5 py-2 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
              language === 'hi'
                ? 'bg-navy-900 dark:bg-royal-600 text-white border-navy-900 dark:border-royal-600'
                : 'bg-white dark:bg-slate-800 text-[#172033] dark:text-slate-200 border-[#E2E8F0] dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700'
            }`}
          >
            हिंदी
          </button>

          {user ? (
            <button
              type="button"
              onClick={async () => {
                await logout();
                navigate('/');
              }}
              className="btn-press px-3.5 py-2 text-xs font-semibold text-navy-900 dark:text-slate-100 bg-navy-50 dark:bg-slate-800 hover:bg-navy-100 dark:hover:bg-slate-700 border border-[#E2E8F0] dark:border-slate-700 rounded-lg whitespace-nowrap shrink-0"
            >
              {t.nav.signOut}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => openAuthModal()}
              className="btn-press px-4 py-2 text-xs font-semibold text-white bg-royal-600 hover:bg-royal-700 rounded-lg shadow-xs whitespace-nowrap shrink-0"
            >
              {t.nav.signIn}
            </button>
          )}
        </div>

        {/* Mobile menu trigger */}
        <button
          type="button"
          onClick={() => setMobileOpen((prev) => !prev)}
          aria-label="Toggle navigation menu"
          aria-expanded={mobileOpen}
          className="lg:hidden p-2.5 min-w-[44px] min-h-[44px] inline-flex items-center justify-center text-navy-900 dark:text-slate-100 rounded-lg hover:bg-navy-50 dark:hover:bg-slate-800 transition-colors"
        >
          {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
        </button>
      </div>

      {/* Animated Mobile Drawer */}
      <AnimatePresence initial={false}>
        {mobileOpen && (
          <motion.div
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
            className="lg:hidden bg-white dark:bg-slate-900 border-t border-[#E2E8F0] dark:border-slate-800 px-4 py-4 space-y-3 shadow-lg"
          >
            <div className="flex flex-col space-y-1">
              <Link
                to="/"
                onClick={handleNavClick}
                className={`px-3.5 py-2.5 min-h-[44px] flex items-center text-sm font-medium rounded-lg transition-colors ${
                  location.pathname === '/'
                    ? 'bg-royal-50 dark:bg-royal-600/20 text-royal-600 dark:text-blue-400 font-semibold'
                    : 'text-[#172033] dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                }`}
              >
                {t.nav.home}
              </Link>
              {navLinks.map((item) => (
                <Link
                  key={item.to}
                  to={item.to}
                  onClick={handleNavClick}
                  className={`px-3.5 py-2.5 min-h-[44px] flex items-center text-sm font-medium rounded-lg transition-colors ${
                    isActive(item.to)
                      ? 'bg-royal-50 dark:bg-royal-600/20 text-royal-600 dark:text-blue-400 font-semibold'
                      : 'text-[#172033] dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  {item.label}
                </Link>
              ))}
            </div>

            {/* Single-line mobile action strip: Dark, English, हिंदी, Sign In / Sign Up */}
            <div className="md:hidden pt-3 border-t border-[#E2E8F0] dark:border-slate-800 flex items-center gap-1.5 overflow-x-auto no-scrollbar">
              <button
                type="button"
                onClick={toggleTheme}
                aria-label="Toggle light and dark theme"
                className="inline-flex items-center gap-1 px-2.5 py-2 text-xs font-semibold text-[#172033] dark:text-slate-200 bg-slate-100 dark:bg-slate-800 border border-[#E2E8F0] dark:border-slate-700 rounded-lg whitespace-nowrap shrink-0"
              >
                {theme === 'dark' ? (
                  <Sun className="w-3.5 h-3.5 text-accent-500" />
                ) : (
                  <Moon className="w-3.5 h-3.5 text-navy-900 dark:text-sky-300" />
                )}
                <span>{theme === 'dark' ? 'Light' : 'Dark'}</span>
              </button>

              <button
                type="button"
                onClick={() => setLanguage('en')}
                className={`px-2.5 py-2 text-xs font-semibold rounded-lg border whitespace-nowrap shrink-0 ${
                  language === 'en'
                    ? 'bg-navy-900 dark:bg-royal-600 text-white border-navy-900 dark:border-royal-600'
                    : 'bg-white dark:bg-slate-800 text-[#172033] dark:text-slate-200 border-[#E2E8F0] dark:border-slate-700'
                }`}
              >
                English
              </button>

              <button
                type="button"
                onClick={() => setLanguage('hi')}
                className={`px-2.5 py-2 text-xs font-semibold rounded-lg border whitespace-nowrap shrink-0 ${
                  language === 'hi'
                    ? 'bg-navy-900 dark:bg-royal-600 text-white border-navy-900 dark:border-royal-600'
                    : 'bg-white dark:bg-slate-800 text-[#172033] dark:text-slate-200 border-[#E2E8F0] dark:border-slate-700'
                }`}
              >
                हिंदी
              </button>

              {user ? (
                <button
                  type="button"
                  onClick={async () => {
                    setMobileOpen(false);
                    await logout();
                    navigate('/');
                  }}
                  className="btn-press ml-auto px-3 py-2 text-xs font-semibold text-navy-900 dark:text-slate-100 bg-navy-50 dark:bg-slate-800 border border-[#E2E8F0] dark:border-slate-700 rounded-lg whitespace-nowrap shrink-0"
                >
                  {t.nav.signOut}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setMobileOpen(false);
                    openAuthModal();
                  }}
                  className="btn-press ml-auto px-3 py-2 text-xs font-semibold text-white bg-royal-600 rounded-lg whitespace-nowrap shrink-0"
                >
                  {t.nav.signIn}
                </button>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </header>
  );
}
