import React, { useMemo } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { usePortal } from '../context/PortalContext';
import { SeoHead } from '../components/SeoHead';
import { Breadcrumbs } from '../components/Breadcrumbs';
import { BbpsServiceFlow } from '../components/BbpsServiceFlow';
import { PageTransition } from '../components/ui/MotionPrimitives';
import { buildBreadcrumbSchema } from '../../shared/seoConfig';

export function EChallanPage() {
  const { language, portalSettings } = usePortal();
  const [searchParams] = useSearchParams();
  const initialReg = searchParams.get('reg') || '';
  const echallanFetchFee = portalSettings.echallanFetchingFee ?? 0;
  const echallanReportPrice = portalSettings.echallanReportPrice ?? 10;
  const fastagFee = portalSettings.fastagPaymentFee ?? 0;

  const breadcrumbItems = useMemo(
    () => [
      { name: 'Home', path: '/' },
      { name: 'eChallan Check & Report', path: '/echallan' },
    ],
    [],
  );

  const breadcrumbJsonLd = useMemo(() => {
    const origin =
      typeof window !== 'undefined' ? window.location.origin : 'https://vahanjankari.in';
    return buildBreadcrumbSchema(origin, breadcrumbItems);
  }, [breadcrumbItems]);

  return (
    <PageTransition className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
      <SeoHead pageKey="echallan" jsonLd={breadcrumbJsonLd} />
      <Breadcrumbs items={breadcrumbItems} />

      <div className="mb-8">
        <p className="text-xs font-semibold text-royal-600 dark:text-blue-400 mb-1.5">
          VahanJankari BBPS eChallan · {echallanFetchFee === 0 ? 'FREE Live Fetch (₹0)' : `Fetching Fee: ₹${echallanFetchFee}`} · PDF Report Download: ₹{echallanReportPrice}
        </p>
        <h1 className="font-display text-2xl sm:text-3xl font-bold text-ink dark:text-white tracking-tight">
          {language === 'hi'
            ? 'वाहन eChallan जांच (मुफ़्त) एवं PDF रिपोर्ट डाउनलोड'
            : 'Free Vehicle eChallan Check & PDF Report Download'}
        </h1>
        <p className="text-sm text-muted dark:text-slate-300 mt-2 max-w-2xl leading-relaxed">
          {language === 'hi'
            ? `लाइव VahanJankari BBPS बिलर चुनें और बिना किसी शुल्क के वास्तविक चालान विवरण देखें। यदि आप सत्यापित PDF रिपोर्ट डाउनलोड करना चाहते हैं, तो मात्र ₹${echallanReportPrice} भुगतान करें और एडमिन स्वीकृति के बाद तुरंत डाउनलोड करें।`
            : `Select a live VahanJankari BBPS eChallan biller and fetch actual challan details for FREE. To download your formatted VahanJankari PDF Report, pay ₹${echallanReportPrice} via UPI and download immediately after Admin approval.`}
        </p>
      </div>

      <BbpsServiceFlow
        serviceCategory="echallan"
        kwikServiceFilter="eChallan"
        initialNumber={initialReg}
      />

      <section className="mt-10 pt-8 border-t border-hairline dark:border-slate-800">
        <h2 className="font-display text-base font-bold text-ink dark:text-white mb-3">
          Other VahanJankari Verification Services
        </h2>
        <div className="flex flex-wrap gap-x-6 gap-y-2 text-xs font-semibold text-royal-600 dark:text-blue-400">
          <Link to="/fastag" className="hover:underline">
            FASTag Recharge (₹{fastagFee} Fee)
          </Link>
          <Link to="/vehicle-check" className="hover:underline">
            RC Download &amp; Vehicle Check
          </Link>
          <Link to="/driving-licence" className="hover:underline">
            Driving Licence Check
          </Link>
          <Link to="/rto-code-list-india" className="hover:underline">
            Indian RTO Code List
          </Link>
        </div>
      </section>
    </PageTransition>
  );
}
