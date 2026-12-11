import React, { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowRight,
  BookOpen,
  Check,
  ChevronDown,
  FileText,
  Lock,
  Mail,
  Phone,
  ReceiptText,
  Search,
  Send,
  ShieldCheck,
  Zap,
} from 'lucide-react';
import { usePortal } from '../context/PortalContext';
import { submitPublicContact } from '../lib/apiClient';
import { createSupportTicket } from '../lib/firestoreService';
import { SeoHead } from '../components/SeoHead';
import { PageTransition, RevealSection } from '../components/ui/MotionPrimitives';
import {
  buildFaqSchema,
  buildOrganizationSchema,
  buildWebApplicationSchema,
} from '../../shared/seoConfig';

const HERO_IMG = '/src/assets/images/hero_indian_highway_mobility_1796488621945.jpg';
const VEHICLE_IMG = '/src/assets/images/card_vehicle_rc_inspection_1796488622675.jpg';
const DL_IMG = '/src/assets/images/card_driving_licence_desk_1796488623626.jpg';
const ECHALLAN_IMG = '/src/assets/images/card_echallan_traffic_compliance_1796638643316.jpg';
const FASTAG_IMG = '/src/assets/images/card_fastag_highway_toll_1796638646267.jpg';

const HOME_GUIDE_LINKS = [
  {
    to: '/rc-verification-online',
    title: 'RC Verification Online',
    desc: 'Check Indian vehicle RC status, insurance, PUC & PDF report.',
  },
  {
    to: '/driving-licence-verification',
    title: 'Driving Licence Verification',
    desc: 'Verify DL validity, COV classes & issuing RTO using DOB.',
  },
  {
    to: '/vehicle-information',
    title: 'Vehicle Information Lookup',
    desc: 'Inspect maker, model, fuel norm, registration year & hypothecation.',
  },
  {
    to: '/rto-code-list-india',
    title: 'RTO Code List India',
    desc: 'Searchable state & district RTO codes across India including BH series.',
  },
  {
    to: '/rc-status-check-guide',
    title: 'RC Status Check Guide',
    desc: 'Step-by-step guide to verifying vehicle RC before buying used cars.',
  },
  {
    to: '/dl-status-check-guide',
    title: 'DL Status Check Guide',
    desc: 'How to read Sarathi DL validity, renewal dates & transport endorsements.',
  },
];

export function HomePage() {
  const { user, language, t, portalSettings, blogArticles } = usePortal();
  const navigate = useNavigate();

  const homeJsonLd = useMemo(() => {
    const origin = typeof window !== 'undefined' ? window.location.origin : 'https://vahanjankari.in';
    return [
      buildOrganizationSchema(origin),
      buildWebApplicationSchema(origin),
      buildFaqSchema(t.home.faqs.map((f) => ({ question: f.q, answer: f.a }))),
    ];
  }, [t.home.faqs]);

  const [quickReg, setQuickReg] = useState('');
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const [heroImgFailed, setHeroImgFailed] = useState(false);
  const [vehicleImgFailed, setVehicleImgFailed] = useState(false);
  const [dlImgFailed, setDlImgFailed] = useState(false);
  const [echallanImgFailed, setEchallanImgFailed] = useState(false);
  const [fastagImgFailed, setFastagImgFailed] = useState(false);

  const [contactForm, setContactForm] = useState({
    name: '',
    contact: '',
    orderId: '',
    subject: '',
    message: '',
  });
  const [contactSubmitting, setContactSubmitting] = useState(false);
  const [contactFeedback, setContactFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(
    null,
  );

  const handleQuickVehicleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = quickReg.replace(/[\s\-]+/g, '').toUpperCase().trim();
    if (cleaned) {
      navigate(`/vehicle-check?reg=${encodeURIComponent(cleaned)}`);
    } else {
      navigate('/vehicle-check');
    }
  };

  const handleContactSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setContactFeedback(null);
    setContactSubmitting(true);
    try {
      const apiRes = await submitPublicContact(contactForm);
      if (user && user.emailVerified) {
        await createSupportTicket({
          userId: user.uid,
          name: contactForm.name,
          contact: contactForm.contact,
          orderId: contactForm.orderId,
          subject: contactForm.subject,
          message: contactForm.message,
        }).catch(() => {});
      }
      setContactFeedback({
        type: 'ok',
        text: `${apiRes.message} Reference: ${apiRes.referenceId}`,
      });
      setContactForm({ name: '', contact: '', orderId: '', subject: '', message: '' });
    } catch (err) {
      setContactFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to send message right now.',
      });
    } finally {
      setContactSubmitting(false);
    }
  };

  const reportPrice = portalSettings.reportPrice || 40;
  const fastagFee = portalSettings.fastagPaymentFee ?? 0;
  const echallanFetchFee = portalSettings.echallanFetchingFee ?? 0;
  const echallanReportPrice = portalSettings.echallanReportPrice ?? 10;
  const cleanPhoneDigits = portalSettings.supportPhone.replace(/\D/g, '').slice(-10) || '9110179556';

  return (
    <PageTransition>
      <SeoHead pageKey="home" jsonLd={homeJsonLd} />

      {/* 1. Executive Hero Section */}
      <section className="relative bg-white dark:bg-slate-900 border-b border-[#E2E8F0] dark:border-slate-800 overflow-hidden">
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-architectural-dots opacity-70 pointer-events-none"
        />
        <div className="relative max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-12 pb-12 lg:pt-16 lg:pb-16">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-stretch">
            <div className="lg:col-span-6 flex flex-col justify-center">
              <div className="flex items-center gap-2.5 text-xs font-semibold text-royal-600 dark:text-blue-400 mb-4">
                <span className="w-6 h-0.5 bg-accent-500 rounded-full" aria-hidden="true" />
                <span>{t.home.heroKicker}</span>
              </div>

              <h1
                className="font-extrabold text-navy-900 dark:text-white tracking-tight leading-[1.1] mb-5"
                style={{ fontSize: 'clamp(2.2rem, 3.8vw, 3.4rem)' }}
              >
                {t.home.heroTitle}
              </h1>

              <p className="text-base text-[#64748B] dark:text-slate-300 leading-relaxed max-w-xl mb-8">
                {t.home.heroSubtitle}
              </p>

              {/* Elevated Quick RC Lookup Bar */}
              <form
                onSubmit={handleQuickVehicleSearch}
                className="bg-[#F8FAFC] dark:bg-slate-800/80 p-2 rounded-2xl border border-[#E2E8F0] dark:border-slate-700 shadow-sm flex flex-col sm:flex-row gap-2 max-w-xl mb-5"
              >
                <div className="relative flex-1">
                  <Search className="w-4 h-4 text-[#64748B] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={quickReg}
                    onChange={(e) => setQuickReg(e.target.value.toUpperCase())}
                    placeholder={t.vehicle.placeholder}
                    aria-label={t.vehicle.inputLabel}
                    className="w-full pl-10 pr-4 py-3 text-sm font-mono font-medium uppercase tracking-wider text-[#172033] dark:text-white bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-700 rounded-xl focus:border-royal-600 focus:ring-2 focus:ring-royal-600/15 outline-none transition-all"
                  />
                </div>
                <button
                  type="submit"
                  className="btn-press inline-flex items-center justify-center gap-2 px-6 py-3 text-sm font-semibold text-white bg-royal-600 hover:bg-royal-700 rounded-xl shadow-xs whitespace-nowrap shrink-0"
                >
                  <span>{t.home.primaryCta}</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </form>

              {/* Clean Unboxed Quick Action Links */}
              <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-[#64748B] dark:text-slate-400">
                <Link
                  to="/driving-licence"
                  className="font-semibold text-navy-900 dark:text-blue-400 hover:text-royal-600 dark:hover:text-blue-300 inline-flex items-center gap-1 transition-colors"
                >
                  <span>{t.home.secondaryCta}</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </Link>
                <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">·</span>
                <Link
                  to="/fastag"
                  className="font-semibold text-navy-900 dark:text-slate-200 hover:text-royal-600 dark:hover:text-blue-400 transition-colors"
                >
                  {language === 'hi'
                    ? `FASTag रिचार्ज (₹${fastagFee} शुल्क)`
                    : `FASTag Recharge (₹${fastagFee} Fee)`}
                </Link>
                <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">·</span>
                <Link
                  to="/echallan"
                  className="font-semibold text-navy-900 dark:text-slate-200 hover:text-royal-600 dark:hover:text-blue-400 transition-colors"
                >
                  {language === 'hi'
                    ? echallanFetchFee === 0
                      ? `eChallan जांच (मुफ़्त · रिपोर्ट ₹${echallanReportPrice})`
                      : `eChallan जांच (₹${echallanFetchFee} फेचिंग)`
                    : echallanFetchFee === 0
                      ? `eChallan Check (Free · ₹${echallanReportPrice} Report)`
                      : `eChallan Check (₹${echallanFetchFee} Fetch)`}
                </Link>
              </div>
            </div>

            {/* Hero Visual Frame */}
            <div className="lg:col-span-6">
              <div className="relative h-64 sm:h-80 lg:h-full min-h-[340px] rounded-2xl overflow-hidden border border-[#E2E8F0] dark:border-slate-800 bg-navy-900 shadow-md">
                {!heroImgFailed ? (
                  <img
                    src={HERO_IMG}
                    alt="Modern Indian multi-lane highway infrastructure at morning daylight"
                    width={960}
                    height={640}
                    fetchPriority="high"
                    decoding="async"
                    referrerPolicy="no-referrer"
                    onError={() => setHeroImgFailed(true)}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full bg-navy-900 flex items-center justify-center p-8 text-white">
                    <ShieldCheck className="w-12 h-12 opacity-80" />
                  </div>
                )}
                <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-navy-950/90 via-navy-950/55 to-transparent p-6 sm:p-7 text-white">
                  <div className="flex items-center gap-2 text-xs font-semibold text-accent-400 mb-1">
                    <span>{language === 'hi' ? 'अखिल भारतीय वाहन एवं BBPS पोर्टल' : 'Pan-India Vehicle & BBPS Portal'}</span>
                  </div>
                  <p className="text-xs sm:text-sm text-slate-200 leading-relaxed">
                    {language === 'hi'
                      ? 'व्यक्तिगत UPI QR सत्यापन · PDFKit डाउनलोड रिपोर्ट · हिंदी और अंग्रेज़ी समर्थन'
                      : 'Verified UPI QR Checkout · Structured PDFKit Reports · Bilingual English & Hindi'}
                  </p>
                </div>
              </div>
            </div>
          </div>

          {/* Grounded 4-Column Enterprise Summary Strip */}
          <div className="mt-12 pt-8 border-t border-[#E2E8F0] dark:border-slate-800 grid grid-cols-2 lg:grid-cols-4 gap-6 lg:gap-8">
            <div>
              <div className="text-2xl font-extrabold text-navy-900 dark:text-white tabular-nums font-display">
                ₹0
              </div>
              <div className="text-xs font-medium text-[#64748B] dark:text-slate-400 mt-1">
                {language === 'hi' ? 'निःशुल्क मास्क्ड प्रीव्यू जांच' : 'Free Masked Preview Lookup'}
              </div>
            </div>
            <div>
              <div className="text-2xl font-extrabold text-royal-600 dark:text-blue-400 tabular-nums font-display">
                ₹{reportPrice}
              </div>
              <div className="text-xs font-medium text-[#64748B] dark:text-slate-400 mt-1">
                {language === 'hi' ? 'एकबारगी पूर्ण RC / DL PDF रिपोर्ट' : 'One-Time Full RC / DL PDF Report'}
              </div>
            </div>
            <div>
              <div className="text-2xl font-extrabold text-accent-600 dark:text-accent-400 tabular-nums font-display">
                ₹{fastagFee}
              </div>
              <div className="text-xs font-medium text-[#64748B] dark:text-slate-400 mt-1">
                {language === 'hi' ? 'FASTag बिल जांच एवं रिचार्ज सेवा शुल्क' : 'FASTag Fetch & Payment Service Fee'}
              </div>
            </div>
            <div>
              <div className="text-2xl font-extrabold text-navy-900 dark:text-white font-display">
                All-India RTO
              </div>
              <div className="text-xs font-medium text-[#64748B] dark:text-slate-400 mt-1">
                {language === 'hi' ? 'सभी राज्य RTO एवं BH सीरीज़ समर्थित' : 'State RTOs, BH Series & 37 BBPS Billers'}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 2. Marquee Verification & BBPS Services Grid */}
      <RevealSection className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16 lg:py-20">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-10">
          <div className="max-w-2xl">
            <p className="text-xs font-semibold text-royal-600 dark:text-blue-400 mb-2">
              {language === 'hi' ? 'प्रमुख सेवाएं' : 'Core Verification & BBPS Services'}
            </p>
            <h2 className="text-2xl sm:text-3xl font-extrabold text-navy-900 dark:text-white tracking-tight">
              {t.home.servicesHeading}
            </h2>
            <p className="text-sm sm:text-base text-[#64748B] dark:text-slate-300 mt-2.5 leading-relaxed">
              {t.home.servicesSubheading}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-7">
          {/* Card 1: RC Download */}
          <article className="group surface-card surface-card-hover rounded-2xl overflow-hidden flex flex-col">
            <div className="aspect-[16/9] bg-slate-100 dark:bg-slate-800 overflow-hidden border-b border-[#E2E8F0] dark:border-slate-800">
              {!vehicleImgFailed ? (
                <img
                  src={VEHICLE_IMG}
                  alt="Modern dark navy passenger sedan inside clean architectural inspection courtyard"
                  width={640}
                  height={360}
                  loading="lazy"
                  decoding="async"
                  referrerPolicy="no-referrer"
                  onError={() => setVehicleImgFailed(true)}
                  className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
                />
              ) : (
                <div className="w-full h-full bg-navy-900 flex items-center justify-center text-white">
                  <FileText className="w-10 h-10 opacity-80" />
                </div>
              )}
            </div>
            <div className="p-7 flex-1 flex flex-col">
              <div className="text-xs font-medium text-[#64748B] dark:text-slate-400 mb-2">
                <span>RTO &amp; Bharat Series</span>
                <span className="mx-2" aria-hidden="true">·</span>
                <span>RC / Insurance / PUC / Fitness</span>
                <span className="mx-2" aria-hidden="true">·</span>
                <span className="font-semibold text-navy-900 dark:text-slate-200 tabular-nums">₹{reportPrice} PDF</span>
              </div>
              <h3 className="text-xl font-bold text-navy-900 dark:text-white mb-2.5">
                {t.home.vehicleCardTitle}
              </h3>
              <p className="text-sm text-[#64748B] dark:text-slate-300 leading-relaxed mb-6 flex-1">
                {t.home.vehicleCardDesc}
              </p>
              <Link
                to="/vehicle-check"
                className="btn-press inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-navy-900 dark:bg-royal-600 hover:bg-royal-600 dark:hover:bg-royal-500 rounded-xl w-full sm:w-fit whitespace-nowrap"
              >
                <span>{t.home.vehicleCardCta}</span>
                <ArrowRight className="w-4 h-4" />
              </Link>
            </div>
          </article>

          {/* Card 2: DL Download */}
          <article className="group surface-card surface-card-hover rounded-2xl overflow-hidden flex flex-col">
            <div className="aspect-[16/9] bg-slate-100 dark:bg-slate-800 overflow-hidden border-b border-[#E2E8F0] dark:border-slate-800">
              {!dlImgFailed ? (
                <img
                  src={DL_IMG}
                  alt="Navy verification portfolio folder and clean summary documents on stone desk"
                  width={640}
                  height={360}
                  loading="lazy"
                  decoding="async"
                  referrerPolicy="no-referrer"
                  onError={() => setDlImgFailed(true)}
                  className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
                />
              ) : (
                <div className="w-full h-full bg-navy-900 flex items-center justify-center text-white">
                  <ShieldCheck className="w-10 h-10 opacity-80" />
                </div>
              )}
            </div>
            <div className="p-7 flex-1 flex flex-col">
              <div className="text-xs font-medium text-[#64748B] dark:text-slate-400 mb-2">
                <span>DL Number + DOB</span>
                <span className="mx-2" aria-hidden="true">·</span>
                <span>Validity / COV Classes / RTO</span>
                <span className="mx-2" aria-hidden="true">·</span>
                <span className="font-semibold text-navy-900 dark:text-slate-200 tabular-nums">₹{reportPrice} PDF</span>
              </div>
              <h3 className="text-xl font-bold text-navy-900 dark:text-white mb-2.5">
                {t.home.dlCardTitle}
              </h3>
              <p className="text-sm text-[#64748B] dark:text-slate-300 leading-relaxed mb-6 flex-1">
                {t.home.dlCardDesc}
              </p>
              <Link
                to="/driving-licence"
                className="btn-press inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold text-navy-900 dark:text-slate-100 bg-navy-50 dark:bg-slate-800 hover:bg-navy-100 dark:hover:bg-slate-700 border border-[#E2E8F0] dark:border-slate-700 rounded-xl w-full sm:w-fit whitespace-nowrap"
              >
                <span>{t.home.dlCardCta}</span>
                <ArrowRight className="w-4 h-4" />
              </Link>
            </div>
          </article>

          {/* Card 3: eChallan BBPS */}
          <article className="group surface-card surface-card-hover rounded-2xl overflow-hidden flex flex-col">
            <div className="aspect-[16/9] bg-slate-100 dark:bg-slate-800 overflow-hidden border-b border-[#E2E8F0] dark:border-slate-800">
              {!echallanImgFailed ? (
                <img
                  src={ECHALLAN_IMG}
                  alt="Modern Indian urban intersection traffic monitoring gantry in morning daylight"
                  width={640}
                  height={360}
                  loading="lazy"
                  decoding="async"
                  referrerPolicy="no-referrer"
                  onError={() => setEchallanImgFailed(true)}
                  className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
                />
              ) : (
                <div className="w-full h-full bg-navy-900 flex items-center justify-center text-white">
                  <ReceiptText className="w-10 h-10 opacity-80" />
                </div>
              )}
            </div>
            <div className="p-7 flex-1 flex flex-col">
              <div className="text-xs font-medium text-[#64748B] dark:text-slate-400 mb-2">
                <span>VahanJankari BBPS</span>
                <span className="mx-2" aria-hidden="true">·</span>
                <span>Traffic eChallan</span>
                <span className="mx-2" aria-hidden="true">·</span>
                <span className="font-semibold text-accent-600 dark:text-accent-400 tabular-nums">
                  {echallanFetchFee === 0
                    ? `FREE Fetch · ₹${echallanReportPrice} PDF Report`
                    : `₹${echallanFetchFee} Fetch · ₹${echallanReportPrice} Report`}
                </span>
              </div>
              <h3 className="text-xl font-bold text-navy-900 dark:text-white mb-2.5">
                {language === 'hi' ? 'eChallan जांच और PDF रिपोर्ट' : 'eChallan Check & PDF Report'}
              </h3>
              <p className="text-sm text-[#64748B] dark:text-slate-300 leading-relaxed mb-6 flex-1">
                {language === 'hi'
                  ? `लाइव VahanJankari BBPS बिलर चुनें, मुफ़्त में वास्तविक चालान विवरण जांचें और मात्र ₹${echallanReportPrice} भुगतान व एडमिन स्वीकृति के बाद PDF रिपोर्ट डाउनलोड करें।`
                  : `Select an active eChallan biller, fetch live challan details for FREE, and download your verified PDF Report for just ₹${echallanReportPrice} after Admin approval.`}
              </p>
              <Link
                to="/echallan"
                className="btn-press inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-navy-900 dark:bg-royal-600 hover:bg-royal-600 dark:hover:bg-royal-500 rounded-xl w-full sm:w-fit whitespace-nowrap"
              >
                <span>{language === 'hi' ? 'eChallan जांचें' : 'Check eChallan'}</span>
                <ArrowRight className="w-4 h-4" />
              </Link>
            </div>
          </article>

          {/* Card 4: FASTag BBPS */}
          <article className="group surface-card surface-card-hover rounded-2xl overflow-hidden flex flex-col">
            <div className="aspect-[16/9] bg-slate-100 dark:bg-slate-800 overflow-hidden border-b border-[#E2E8F0] dark:border-slate-800">
              {!fastagImgFailed ? (
                <img
                  src={FASTAG_IMG}
                  alt="Modern Indian expressway electronic FASTag toll plaza at sunrise"
                  width={640}
                  height={360}
                  loading="lazy"
                  decoding="async"
                  referrerPolicy="no-referrer"
                  onError={() => setFastagImgFailed(true)}
                  className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
                />
              ) : (
                <div className="w-full h-full bg-navy-900 flex items-center justify-center text-white">
                  <Zap className="w-10 h-10 opacity-80" />
                </div>
              )}
            </div>
            <div className="p-7 flex-1 flex flex-col">
              <div className="text-xs font-medium text-[#64748B] dark:text-slate-400 mb-2">
                <span>32+ FASTag Issuer Banks</span>
                <span className="mx-2" aria-hidden="true">·</span>
                <span>NPCI BBPS</span>
                <span className="mx-2" aria-hidden="true">·</span>
                <span className="font-semibold text-emerald-700 dark:text-emerald-400 tabular-nums">
                  ₹{fastagFee} Service Fee
                </span>
              </div>
              <h3 className="text-xl font-bold text-navy-900 dark:text-white mb-2.5">
                {language === 'hi' ? 'FASTag रिचार्ज और बैंक जांच' : 'FASTag Recharge & Issuer Check'}
              </h3>
              <p className="text-sm text-[#64748B] dark:text-slate-300 leading-relaxed mb-6 flex-1">
                {language === 'hi'
                  ? `सभी प्रमुख बैंकों के लिए FASTag खाता सत्यापित करें और ₹${fastagFee} सेवा शुल्क पर तुरंत रिचार्ज कर पुष्टि के बाद PDF रसीद डाउनलोड करें।`
                  : `Verify your FASTag account across major Indian issuing banks, recharge cleanly with ₹${fastagFee} service fee, and download your confirmed PDF receipt.`}
              </p>
              <Link
                to="/fastag"
                className="btn-press inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold text-navy-900 dark:text-slate-100 bg-navy-50 dark:bg-slate-800 hover:bg-navy-100 dark:hover:bg-slate-700 border border-[#E2E8F0] dark:border-slate-700 rounded-xl w-full sm:w-fit whitespace-nowrap"
              >
                <span>{language === 'hi' ? 'FASTag रिचार्ज करें' : 'Recharge FASTag'}</span>
                <ArrowRight className="w-4 h-4" />
              </Link>
            </div>
          </article>
        </div>
      </RevealSection>

      {/* 3. Free Preview vs Full Report Comparison */}
      <section className="bg-white dark:bg-slate-900 border-y border-[#E2E8F0] dark:border-slate-800 py-16 lg:py-20">
        <RevealSection className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-start">
            <div className="lg:col-span-5">
              <p className="text-xs font-semibold text-royal-600 dark:text-blue-400 mb-2">
                {language === 'hi' ? 'पारदर्शी सत्यापन' : 'Preview Before You Pay'}
              </p>
              <h2 className="text-2xl sm:text-3xl font-extrabold text-navy-900 dark:text-white tracking-tight mb-3">
                {t.home.freePreviewHeading}
              </h2>
              <p className="text-sm sm:text-base text-[#64748B] dark:text-slate-300 leading-relaxed mb-7">
                {t.home.freePreviewBody}
              </p>
              <ul className="space-y-3.5">
                {t.home.freePreviewPoints.map((pt, idx) => (
                  <li key={idx} className="flex items-start gap-3 text-sm text-[#172033] dark:text-slate-300">
                    <span className="w-5 h-5 rounded-md bg-royal-50 dark:bg-royal-600/20 text-royal-600 dark:text-blue-400 inline-flex items-center justify-center shrink-0 mt-0.5">
                      <Check className="w-3.5 h-3.5" />
                    </span>
                    <span className="leading-relaxed">{pt}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="lg:col-span-7">
              <div className="border border-[#E2E8F0] dark:border-slate-800 rounded-2xl overflow-hidden bg-white dark:bg-slate-900 shadow-xs">
                <div className="px-6 py-4 bg-navy-900 dark:bg-navy-950 text-white flex items-center justify-between gap-4">
                  <span className="text-sm font-bold font-display">
                    {language === 'hi' ? 'प्रीव्यू बनाम पूर्ण रिपोर्ट तुलना' : 'Preview vs. Full Report Field Comparison'}
                  </span>
                  <span className="text-xs text-accent-400 font-mono font-semibold">RC &amp; DL</span>
                </div>
                <div className="hidden sm:grid sm:grid-cols-12 gap-2 px-6 py-2.5 bg-[#F8FAFC] dark:bg-slate-800/70 border-b border-[#E2E8F0] dark:border-slate-800 text-xs font-semibold text-[#64748B] dark:text-slate-400">
                  <div className="sm:col-span-5">Record Field</div>
                  <div className="sm:col-span-3">Free Preview</div>
                  <div className="sm:col-span-4">Unlocked Report</div>
                </div>
                <div className="divide-y divide-[#E2E8F0] dark:divide-slate-800 text-sm">
                  {[
                    ['Registration / Licence Status', 'Visible (Free)', 'Visible + Full Date'],
                    ['Maker, Model, Fuel & Class / COV', 'Visible (Free)', 'Visible'],
                    ['Registering / Issuing RTO Office', 'Visible (Free)', 'Visible + State'],
                    ['Permitted Owner / Holder Name', 'Masked (e.g. R***** K****)', 'Full Authorized Value'],
                    ['Insurance, PUC, Fitness & Tax Expiry', 'Status Only (Dates Locked)', 'Exact Validity Dates'],
                    ['Chassis, Engine & Financier Details', 'Masked / Locked', 'Full Available Record'],
                    ['Formatted PDFKit Downloadable Report', 'Not Included', `Included (₹${reportPrice})`],
                  ].map(([field, previewVal, fullVal]) => (
                    <div
                      key={field}
                      className="grid grid-cols-1 sm:grid-cols-12 gap-1.5 sm:gap-2 px-6 py-3.5 items-center hover:bg-[#F8FAFC] dark:hover:bg-slate-800/40 transition-colors"
                    >
                      <div className="sm:col-span-5 font-semibold text-[#172033] dark:text-slate-100 text-xs sm:text-sm">
                        {field}
                      </div>
                      <div className="sm:col-span-3 text-xs text-[#64748B] dark:text-slate-400">
                        {previewVal}
                      </div>
                      <div className="sm:col-span-4 text-xs font-semibold text-royal-600 dark:text-blue-400">
                        {fullVal}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </RevealSection>
      </section>

      {/* 4. Pricing Section */}
      <RevealSection className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16 lg:py-20">
        <div id="pricing" className="max-w-2xl mb-10">
          <p className="text-xs font-semibold text-royal-600 dark:text-blue-400 mb-2">
            {language === 'hi' ? 'स्पष्ट और पारदर्शी शुल्क' : 'Simple, Transparent Pricing'}
          </p>
          <h2 className="text-2xl sm:text-3xl font-extrabold text-navy-900 dark:text-white tracking-tight">
            {t.home.pricingHeading}
          </h2>
          <p className="text-sm sm:text-base text-[#64748B] dark:text-slate-300 mt-2.5 leading-relaxed">
            {t.home.pricingSubheading}
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-8 items-stretch">
          <div className="surface-card rounded-2xl p-8 flex flex-col">
            <p className="text-xs font-semibold text-[#64748B] dark:text-slate-400 mb-1">
              {t.home.freeTierAudience}
            </p>
            <h3 className="text-xl font-bold text-navy-900 dark:text-white">{t.home.freeTierTitle}</h3>
            <div className="mt-5 pb-6 border-b border-[#E2E8F0] dark:border-slate-800 flex items-baseline gap-2">
              <span className="text-4xl font-extrabold text-navy-900 dark:text-white tabular-nums font-display">
                ₹0
              </span>
              <span className="text-xs font-medium text-[#64748B] dark:text-slate-400">/ lookup</span>
            </div>
            <ul className="mt-6 space-y-3.5 text-sm text-[#172033] dark:text-slate-300 flex-1">
              <li className="flex items-start gap-3">
                <Check className="w-4 h-4 text-royal-600 dark:text-blue-400 shrink-0 mt-0.5" />
                <span>Registration or Licence active status confirmation</span>
              </li>
              <li className="flex items-start gap-3">
                <Check className="w-4 h-4 text-royal-600 dark:text-blue-400 shrink-0 mt-0.5" />
                <span>Vehicle manufacturer, model, fuel type &amp; RTO name</span>
              </li>
              <li className="flex items-start gap-3">
                <Check className="w-4 h-4 text-royal-600 dark:text-blue-400 shrink-0 mt-0.5" />
                <span>Privacy-masked holder/owner preview before paying</span>
              </li>
              <li className="flex items-start gap-3 text-[#64748B] dark:text-slate-400">
                <Lock className="w-4 h-4 text-slate-400 dark:text-slate-500 shrink-0 mt-0.5" />
                <span>Full expiry dates &amp; PDF download require ₹{reportPrice} unlock</span>
              </li>
            </ul>
            <Link
              to="/vehicle-check"
              className="btn-press mt-8 inline-flex items-center justify-center px-5 py-3 text-sm font-semibold text-navy-900 dark:text-slate-100 bg-navy-50 dark:bg-slate-800 hover:bg-navy-100 dark:hover:bg-slate-700 border border-[#E2E8F0] dark:border-slate-700 rounded-xl"
            >
              {t.home.vehicleCardCta}
            </Link>
          </div>

          <div className="relative bg-navy-900 dark:bg-slate-900 text-white border border-navy-800 dark:border-royal-600/50 rounded-2xl p-8 flex flex-col shadow-lg overflow-hidden">
            <div aria-hidden="true" className="absolute inset-x-0 top-0 h-1 bg-accent-500" />
            <p className="text-xs font-semibold text-accent-400 mb-1">{t.home.fullTierAudience}</p>
            <h3 className="text-xl font-bold text-white">{t.home.fullTierTitle}</h3>
            <div className="mt-5 pb-6 border-b border-white/10 flex items-baseline gap-2">
              <span className="text-4xl font-extrabold text-white tabular-nums font-display">
                ₹{reportPrice}
              </span>
              <span className="text-xs text-slate-300">/ single report (UPI)</span>
            </div>
            <ul className="mt-6 space-y-3.5 text-sm text-slate-200 flex-1">
              <li className="flex items-start gap-3">
                <Check className="w-4 h-4 text-accent-400 shrink-0 mt-0.5" />
                <span>Complete available RC or Driving Licence fields</span>
              </li>
              <li className="flex items-start gap-3">
                <Check className="w-4 h-4 text-accent-400 shrink-0 mt-0.5" />
                <span>Insurance, PUC, fitness, road tax &amp; validity dates</span>
              </li>
              <li className="flex items-start gap-3">
                <Check className="w-4 h-4 text-accent-400 shrink-0 mt-0.5" />
                <span>Clean print-ready A4 PDFKit report with unique reference ID</span>
              </li>
              <li className="flex items-start gap-3">
                <Check className="w-4 h-4 text-accent-400 shrink-0 mt-0.5" />
                <span>Saved permanently in your Dashboard for instant re-download</span>
              </li>
            </ul>
            <Link
              to="/vehicle-check"
              className="btn-press mt-8 inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-semibold text-white bg-royal-600 hover:bg-royal-500 rounded-xl shadow-xs"
            >
              <span>{language === 'hi' ? 'प्रीव्यू के साथ शुरू करें' : 'Start Free Preview First'}</span>
              <ArrowRight className="w-4 h-4" />
            </Link>
          </div>
        </div>
      </RevealSection>

      {/* 5. How It Works */}
      <section className="bg-white dark:bg-slate-900 border-y border-[#E2E8F0] dark:border-slate-800 py-16 lg:py-20">
        <RevealSection className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="max-w-2xl mb-12">
            <p className="text-xs font-semibold text-royal-600 dark:text-blue-400 mb-2">
              {language === 'hi' ? 'चार सरल चरण' : 'Four-Step Verification Workflow'}
            </p>
            <h2 className="text-2xl sm:text-3xl font-extrabold text-navy-900 dark:text-white tracking-tight">
              {t.home.howItWorksHeading}
            </h2>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-8">
            {t.home.steps.map((step) => (
              <div
                key={step.num}
                className="pt-5 border-t-2 border-[#E2E8F0] dark:border-slate-800 hover:border-royal-600 dark:hover:border-royal-500 transition-colors"
              >
                <div className="text-sm font-mono font-bold text-royal-600 dark:text-blue-400 mb-2.5 tabular-nums">
                  {step.num}
                </div>
                <h3 className="text-base font-bold text-navy-900 dark:text-white mb-2">{step.title}</h3>
                <p className="text-sm text-[#64748B] dark:text-slate-300 leading-relaxed">{step.desc}</p>
              </div>
            ))}
          </div>
        </RevealSection>
      </section>

      {/* 6. Indian RTO Guides & Blog */}
      <RevealSection className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-16 lg:pt-20">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-10">
          <div className="max-w-2xl">
            <p className="text-xs font-semibold text-royal-600 dark:text-blue-400 mb-2">
              {language === 'hi' ? 'ज्ञान केंद्र' : 'Knowledge Directory'}
            </p>
            <h2 className="text-2xl sm:text-3xl font-extrabold text-navy-900 dark:text-white tracking-tight">
              {language === 'hi' ? 'भारतीय RTO और सत्यापन गाइड' : 'Indian RTO & Verification Guides'}
            </h2>
            <p className="text-sm text-[#64748B] dark:text-slate-300 mt-2">
              {language === 'hi'
                ? 'RC सत्यापन, ड्राइविंग लाइसेंस जांच, राज्य RTO कोड और वाहन पंजीकरण की पूरी जानकारी पढ़ें।'
                : 'Explore practical resources on RC verification, Driving Licence checks, state RTO codes, and used-vehicle due diligence.'}
            </p>
          </div>
          <Link
            to="/blog"
            className="inline-flex items-center gap-1.5 text-sm font-semibold text-royal-600 dark:text-blue-400 hover:text-royal-700 dark:hover:text-blue-300 whitespace-nowrap"
          >
            <BookOpen className="w-4 h-4" />
            <span>{language === 'hi' ? 'सभी ब्लॉग लेख पढ़ें' : 'Read All Blog Guides'}</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {HOME_GUIDE_LINKS.map((item) => (
            <Link
              key={item.to}
              to={item.to}
              className="group surface-card surface-card-hover rounded-xl p-6 flex flex-col justify-between"
            >
              <div>
                <h3 className="text-base font-bold text-navy-900 dark:text-white group-hover:text-royal-600 dark:group-hover:text-blue-400 flex items-center justify-between gap-2 transition-colors">
                  <span>{item.title}</span>
                  <ArrowRight className="w-4 h-4 text-[#64748B] group-hover:text-royal-600 dark:group-hover:text-blue-400 group-hover:translate-x-0.5 transition-all shrink-0" />
                </h3>
                <p className="text-xs text-[#64748B] dark:text-slate-300 mt-2.5 leading-relaxed">
                  {item.desc}
                </p>
              </div>
            </Link>
          ))}
        </div>

        {blogArticles.filter((a) => a.status === 'published').length > 0 && (
          <div className="mt-7 pt-6 border-t border-[#E2E8F0] dark:border-slate-800 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-[#64748B] dark:text-slate-400">
            <span className="font-bold text-navy-900 dark:text-white">Latest Articles:</span>
            {blogArticles
              .filter((a) => a.status === 'published')
              .slice(0, 3)
              .map((post) => (
                <Link
                  key={post.slug}
                  to={`/blog/${post.slug}`}
                  className="hover:text-royal-600 dark:hover:text-blue-400 underline underline-offset-4 transition-colors"
                >
                  {post.title}
                </Link>
              ))}
          </div>
        )}
      </RevealSection>

      {/* 7. Frequently Asked Questions */}
      <RevealSection className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-16 lg:py-20">
        <div className="mb-8">
          <p className="text-xs font-semibold text-royal-600 dark:text-blue-400 mb-2">
            {language === 'hi' ? 'अक्सर पूछे जाने वाले प्रश्न' : 'Frequently Asked Questions'}
          </p>
          <h2 className="text-2xl sm:text-3xl font-extrabold text-navy-900 dark:text-white tracking-tight">
            {t.home.faqHeading}
          </h2>
        </div>

        <div className="surface-card divide-y divide-[#E2E8F0] dark:divide-slate-800 rounded-2xl px-6 sm:px-8">
          {t.home.faqs.map((faq, idx) => {
            const expanded = openFaq === idx;
            return (
              <div key={faq.q} className="py-5">
                <button
                  type="button"
                  onClick={() => setOpenFaq(expanded ? null : idx)}
                  aria-expanded={expanded}
                  className="w-full flex items-center justify-between gap-4 text-left group"
                >
                  <span className="text-sm sm:text-base font-bold text-navy-900 dark:text-white group-hover:text-royal-600 dark:group-hover:text-blue-400 transition-colors">
                    {faq.q}
                  </span>
                  <ChevronDown
                    className={`w-4 h-4 text-[#64748B] dark:text-slate-400 shrink-0 transition-transform duration-200 ${
                      expanded ? 'rotate-180 text-royal-600 dark:text-blue-400' : ''
                    }`}
                  />
                </button>
                <AnimatePresence initial={false}>
                  {expanded && (
                    <motion.div
                      initial={{ opacity: 0, height: 0 }}
                      animate={{ opacity: 1, height: 'auto' }}
                      exit={{ opacity: 0, height: 0 }}
                      transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
                      className="overflow-hidden"
                    >
                      <p className="mt-3 text-sm text-[#64748B] dark:text-slate-300 leading-relaxed pr-6">
                        {faq.a}
                      </p>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            );
          })}
        </div>
      </RevealSection>

      {/* 8. Contact & Support Desk */}
      <RevealSection className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pb-6">
        <div
          id="contact"
          className="surface-card rounded-2xl p-8 lg:p-10 grid grid-cols-1 lg:grid-cols-12 gap-10"
        >
          <div className="lg:col-span-5 flex flex-col justify-between space-y-6">
            <div>
              <p className="text-xs font-semibold text-royal-600 dark:text-blue-400 mb-2">
                {language === 'hi' ? 'ग्राहक सहायता डेस्क' : 'Customer Verification Desk'}
              </p>
              <h2 className="text-2xl font-extrabold text-navy-900 dark:text-white tracking-tight mb-3">
                {t.home.contactHeading}
              </h2>
              <p className="text-sm text-[#64748B] dark:text-slate-300 leading-relaxed">
                {t.home.contactSubtitle}
              </p>
            </div>

            <dl className="space-y-4 text-sm pt-4 border-t border-[#E2E8F0] dark:border-slate-800">
              <div>
                <dt className="text-xs font-medium text-[#64748B] dark:text-slate-400">Support Email</dt>
                <dd className="font-semibold text-navy-900 dark:text-slate-100 mt-0.5">
                  <a
                    href={`mailto:${portalSettings.supportEmail}`}
                    className="inline-flex items-center gap-2 hover:text-royal-600 dark:hover:text-blue-400 transition-colors"
                  >
                    <Mail className="w-4 h-4 text-royal-600 dark:text-blue-400" />
                    <span>{portalSettings.supportEmail}</span>
                  </a>
                </dd>
              </div>
              <div>
                <dt className="text-xs font-medium text-[#64748B] dark:text-slate-400">
                  Verification Desk Phone &amp; WhatsApp
                </dt>
                <dd className="font-semibold text-navy-900 dark:text-slate-100 tabular-nums flex flex-wrap items-center gap-3 mt-1">
                  <a
                    href={`tel:+91${cleanPhoneDigits}`}
                    className="inline-flex items-center gap-2 hover:text-royal-600 dark:hover:text-blue-400 transition-colors"
                  >
                    <Phone className="w-4 h-4 text-royal-600 dark:text-blue-400" />
                    <span>{portalSettings.supportPhone}</span>
                  </a>
                  <a
                    href={`https://wa.me/91${cleanPhoneDigits}?text=${encodeURIComponent('Hello VahanJankari Support, I need assistance.')}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn-press inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg"
                  >
                    {language === 'hi' ? 'WhatsApp चैट' : 'WhatsApp Chat'}
                  </a>
                </dd>
              </div>
              <div>
                <dt className="text-xs font-medium text-[#64748B] dark:text-slate-400">Working Hours</dt>
                <dd className="font-semibold text-navy-900 dark:text-slate-100 mt-0.5">
                  {portalSettings.supportHours}
                </dd>
              </div>
            </dl>
          </div>

          <form onSubmit={handleContactSubmit} className="lg:col-span-7 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="c-name" className="block text-xs font-semibold text-[#172033] dark:text-slate-300 mb-1.5">
                  Full Name
                </label>
                <input
                  id="c-name"
                  type="text"
                  required
                  value={contactForm.name}
                  onChange={(e) => setContactForm((p) => ({ ...p, name: e.target.value }))}
                  className="vj-input px-3.5 py-2.5 text-sm"
                />
              </div>
              <div>
                <label htmlFor="c-contact" className="block text-xs font-semibold text-[#172033] dark:text-slate-300 mb-1.5">
                  Mobile Number or Email
                </label>
                <input
                  id="c-contact"
                  type="text"
                  required
                  value={contactForm.contact}
                  onChange={(e) => setContactForm((p) => ({ ...p, contact: e.target.value }))}
                  className="vj-input px-3.5 py-2.5 text-sm"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="c-order" className="block text-xs font-semibold text-[#172033] dark:text-slate-300 mb-1.5">
                  Order ID (optional)
                </label>
                <input
                  id="c-order"
                  type="text"
                  value={contactForm.orderId}
                  onChange={(e) => setContactForm((p) => ({ ...p, orderId: e.target.value }))}
                  placeholder="VS-ORD-..."
                  className="vj-input px-3.5 py-2.5 text-sm font-mono"
                />
              </div>
              <div>
                <label htmlFor="c-subject" className="block text-xs font-semibold text-[#172033] dark:text-slate-300 mb-1.5">
                  Subject
                </label>
                <input
                  id="c-subject"
                  type="text"
                  required
                  value={contactForm.subject}
                  onChange={(e) => setContactForm((p) => ({ ...p, subject: e.target.value }))}
                  placeholder="UTR verification or report query"
                  className="vj-input px-3.5 py-2.5 text-sm"
                />
              </div>
            </div>

            <div>
              <label htmlFor="c-message" className="block text-xs font-semibold text-[#172033] dark:text-slate-300 mb-1.5">
                Message
              </label>
              <textarea
                id="c-message"
                rows={3}
                required
                value={contactForm.message}
                onChange={(e) => setContactForm((p) => ({ ...p, message: e.target.value }))}
                className="vj-input px-3.5 py-2.5 text-sm"
              />
            </div>

            {contactFeedback && (
              <div
                className={`p-3.5 rounded-xl text-xs border ${
                  contactFeedback.type === 'ok'
                    ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-900 text-emerald-800 dark:text-emerald-300'
                    : 'bg-red-50 dark:bg-red-950/50 border-red-200 dark:border-red-900 text-red-800 dark:text-red-300'
                }`}
              >
                {contactFeedback.text}
              </div>
            )}

            <button
              type="submit"
              disabled={contactSubmitting}
              className="btn-press inline-flex items-center gap-2 px-6 py-2.5 text-sm font-semibold text-white bg-royal-600 hover:bg-royal-700 disabled:opacity-60 rounded-xl shadow-xs"
            >
              <Send className="w-4 h-4" />
              <span>{contactSubmitting ? 'Sending...' : language === 'hi' ? 'संदेश भेजें' : 'Submit Inquiry'}</span>
            </button>
          </form>
        </div>
      </RevealSection>
    </PageTransition>
  );
}
