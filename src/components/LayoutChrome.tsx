import { Link } from 'react-router-dom';
import { Mail, Moon, Phone, Sun } from 'lucide-react';
import { usePortal } from '../context/PortalContext';

export function UtilityBar() {
  const { portalMode, t } = usePortal();

  // Live Verification Mode line removed completely; only show sandbox notice if in demo mode
  if (portalMode !== 'demo') {
    return null;
  }

  return (
    <div className="bg-navy-900 dark:bg-navy-950 text-slate-200 border-b border-navy-800 dark:border-slate-800">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-2 text-xs">
        <p className="text-slate-200/90 leading-snug tracking-wide">{t.common.demoBanner}</p>
      </div>
    </div>
  );
}

export function Footer() {
  const { user, language, setLanguage, theme, toggleTheme, portalSettings, t } = usePortal();
  const cleanPhoneDigits = portalSettings.supportPhone.replace(/\D/g, '').slice(-10) || '9110179556';
  const fastagFee = portalSettings.fastagPaymentFee ?? 0;
  const echallanFetchFee = portalSettings.echallanFetchingFee ?? 0;
  const echallanReportPrice = portalSettings.echallanReportPrice ?? 10;
  const partnerRegFee = portalSettings.partnerRegistrationFee ?? 255;

  return (
    <footer className="bg-navy-950 text-slate-300 border-t border-navy-800/80 mt-20">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-10 pb-12 border-b border-white/10">
          <div className="sm:col-span-2 lg:col-span-4 space-y-4">
            <div className="inline-flex items-center gap-2.5">
              <span
                aria-hidden="true"
                className="w-8 h-8 rounded-lg bg-royal-600 text-white inline-flex items-center justify-center font-display text-sm font-extrabold"
              >
                VJ
              </span>
              <span className="text-xl font-extrabold text-white tracking-tight font-display">
                {t.brandName}
              </span>
            </div>
            <p className="text-sm text-slate-400 max-w-sm leading-relaxed">
              {t.common.thirdPartyNoticeBody}
            </p>
            <div className="pt-2 space-y-2 text-xs text-slate-300">
              <a
                href={`mailto:${portalSettings.supportEmail}`}
                className="flex items-center gap-2 hover:text-white transition-colors"
              >
                <Mail className="w-3.5 h-3.5 text-accent-400 shrink-0" />
                <span>{portalSettings.supportEmail}</span>
              </a>
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                <a
                  href={`tel:+91${cleanPhoneDigits}`}
                  className="inline-flex items-center gap-2 tabular-nums hover:text-white transition-colors"
                >
                  <Phone className="w-3.5 h-3.5 text-accent-400 shrink-0" />
                  <span>{portalSettings.supportPhone}</span>
                </a>
                <span aria-hidden="true" className="text-slate-600">·</span>
                <a
                  href={`https://wa.me/91${cleanPhoneDigits}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-emerald-400 hover:text-emerald-300 font-semibold transition-colors"
                >
                  WhatsApp Support
                </a>
              </div>
              <p className="text-slate-400">{portalSettings.supportHours}</p>
            </div>
          </div>

          <div className="lg:col-span-2">
            <h3 className="text-sm font-bold text-white mb-4 font-display">
              {language === 'hi' ? 'सेवाएं' : 'Services'}
            </h3>
            <ul className="space-y-2.5 text-sm text-slate-400">
              <li>
                <Link to="/vehicle-check" className="hover:text-white transition-colors">
                  {t.nav.vehicleCheck}
                </Link>
              </li>
              <li>
                <Link to="/driving-licence" className="hover:text-white transition-colors">
                  {t.nav.dlCheck}
                </Link>
              </li>
              <li>
                <Link to="/echallan" className="hover:text-white transition-colors">
                  {language === 'hi'
                    ? echallanFetchFee === 0
                      ? `eChallan जांच (मुफ़्त · रिपोर्ट ₹${echallanReportPrice})`
                      : `eChallan जांच (₹${echallanFetchFee} फेचिंग)`
                    : echallanFetchFee === 0
                      ? `eChallan Check (Free · ₹${echallanReportPrice} Report)`
                      : `eChallan Check (₹${echallanFetchFee} Fetch)`}
                </Link>
              </li>
              <li>
                <Link to="/fastag" className="hover:text-white transition-colors">
                  {language === 'hi'
                    ? `FASTag रिचार्ज (₹${fastagFee} शुल्क)`
                    : `FASTag Recharge (₹${fastagFee} Fee)`}
                </Link>
              </li>
              <li>
                <Link to="/blog" className="hover:text-white transition-colors">
                  {language === 'hi' ? 'गाइड्स और ब्लॉग' : 'Guides & Blog'}
                </Link>
              </li>
              {user && (
                <li>
                  <Link to="/dashboard" className="hover:text-white transition-colors">
                    {t.nav.dashboard}
                  </Link>
                </li>
              )}
            </ul>
          </div>

          <div className="lg:col-span-3">
            <h3 className="text-sm font-bold text-white mb-4 font-display">
              {language === 'hi' ? 'RTO एवं सत्यापन गाइड' : 'RTO & Verification Guides'}
            </h3>
            <ul className="space-y-2.5 text-sm text-slate-400">
              <li>
                <Link to="/rc-verification-online" className="hover:text-white transition-colors">
                  RC Verification Online
                </Link>
              </li>
              <li>
                <Link to="/driving-licence-verification" className="hover:text-white transition-colors">
                  Driving Licence Verification
                </Link>
              </li>
              <li>
                <Link to="/vehicle-information" className="hover:text-white transition-colors">
                  Vehicle Information
                </Link>
              </li>
              <li>
                <Link to="/rto-code-list-india" className="hover:text-white transition-colors">
                  RTO Code List India
                </Link>
              </li>
              <li>
                <Link to="/rc-status-check-guide" className="hover:text-white transition-colors">
                  RC Status Check Guide
                </Link>
              </li>
              <li>
                <Link to="/dl-status-check-guide" className="hover:text-white transition-colors">
                  DL Status Check Guide
                </Link>
              </li>
              <li>
                <Link to="/vehicle-registration-information" className="hover:text-white transition-colors">
                  Vehicle Registration Info
                </Link>
              </li>
            </ul>
          </div>

          <div className="lg:col-span-3 space-y-6">
            <div>
              <h3 className="text-sm font-bold text-white mb-4 font-display">
                {language === 'hi' ? 'डीलर पार्टनर प्रोग्राम' : 'Partner Program'}
              </h3>
              <ul className="space-y-2.5 text-sm text-slate-400">
                <li>
                  <Link to="/partners" className="hover:text-white transition-colors">
                    {language === 'hi'
                      ? `पार्टनर बनें (₹${partnerRegFee} वन-टाइम)`
                      : `Become a Partner (₹${partnerRegFee} One-Time)`}
                  </Link>
                </li>
                <li>
                  <Link to="/partner/login" className="hover:text-white transition-colors">
                    {language === 'hi' ? 'पार्टनर लॉगिन' : 'Partner Login'}
                  </Link>
                </li>
                <li>
                  <Link to="/partner/status" className="hover:text-white transition-colors">
                    {language === 'hi' ? 'आवेदन स्थिति जांचें' : 'Check Application Status'}
                  </Link>
                </li>
                <li>
                  <Link to="/partner/terms" className="hover:text-white transition-colors">
                    Partner Terms &amp; Conditions
                  </Link>
                </li>
                <li>
                  <Link to="/partner/privacy" className="hover:text-white transition-colors">
                    Partner Privacy Policy
                  </Link>
                </li>
              </ul>
            </div>

            <div>
              <h3 className="text-sm font-bold text-white mb-4 font-display">
                {language === 'hi' ? 'कानूनी एवं नीतियां' : 'Legal & Compliance'}
              </h3>
              <ul className="space-y-2.5 text-sm text-slate-400">
                <li>
                  <Link to="/legal/disclaimer" className="hover:text-white transition-colors">
                    {language === 'hi' ? 'अस्वीकरण (Disclaimer)' : 'Third-Party Disclaimer'}
                  </Link>
                </li>
                <li>
                  <Link to="/legal/privacy" className="hover:text-white transition-colors">
                    {language === 'hi' ? 'गोपनीयता नीति' : 'Privacy & Data Retention'}
                  </Link>
                </li>
                <li>
                  <Link to="/legal/terms" className="hover:text-white transition-colors">
                    {language === 'hi' ? 'सेवा की शर्तें' : 'Terms of Service'}
                  </Link>
                </li>
                <li>
                  <Link to="/legal/refund" className="hover:text-white transition-colors">
                    {language === 'hi' ? 'रिफंड नीति' : 'Refund & UTR Policy'}
                  </Link>
                </li>
              </ul>
            </div>
          </div>
        </div>

        <div className="pt-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs text-slate-400">
          <p>© 2026 vahanjankari. All rights reserved.</p>
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={toggleTheme}
              className="hover:text-white transition-colors inline-flex items-center gap-1.5"
            >
              {theme === 'dark' ? (
                <Sun className="w-3.5 h-3.5 text-accent-400" />
              ) : (
                <Moon className="w-3.5 h-3.5 text-sky-300" />
              )}
              <span>{theme === 'dark' ? 'Light Mode' : 'Dark Mode'}</span>
            </button>
            <span aria-hidden="true" className="text-slate-600">·</span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setLanguage('en')}
                className={`hover:text-white transition-colors ${language === 'en' ? 'text-white font-semibold' : ''}`}
              >
                English
              </button>
              <span aria-hidden="true" className="text-slate-600">/</span>
              <button
                type="button"
                onClick={() => setLanguage('hi')}
                className={`hover:text-white transition-colors ${language === 'hi' ? 'text-white font-semibold' : ''}`}
              >
                हिंदी
              </button>
            </div>
          </div>
        </div>
      </div>
    </footer>
  );
}
