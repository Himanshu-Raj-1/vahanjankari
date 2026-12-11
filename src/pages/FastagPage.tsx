import React, { useMemo } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { usePortal } from '../context/PortalContext';
import { SeoHead } from '../components/SeoHead';
import { Breadcrumbs } from '../components/Breadcrumbs';
import { BbpsServiceFlow } from '../components/BbpsServiceFlow';
import { PageTransition } from '../components/ui/MotionPrimitives';
import { buildBreadcrumbSchema } from '../../shared/seoConfig';

export function FastagPage() {
  const { language, portalSettings } = usePortal();
  const [searchParams] = useSearchParams();
  const initialReg = searchParams.get('reg') || '';
  const fastagFee = portalSettings.fastagPaymentFee ?? 0;
  const echallanFetchFee = portalSettings.echallanFetchingFee ?? 0;
  const echallanReportPrice = portalSettings.echallanReportPrice ?? 10;

  const breadcrumbItems = useMemo(
    () => [
      { name: 'Home', path: '/' },
      { name: 'FASTag Recharge', path: '/fastag' },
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
      <SeoHead pageKey="fastag" jsonLd={breadcrumbJsonLd} />
      <Breadcrumbs items={breadcrumbItems} />

      <div className="mb-8">
        <p className="text-xs font-semibold text-royal-600 dark:text-blue-400 mb-1.5">
          VahanJankari BBPS FASTag Recharge · Service Fee: ₹{fastagFee} · Confirmed PDF Receipt
        </p>
        <h1 className="font-display text-2xl sm:text-3xl font-bold text-ink dark:text-white tracking-tight">
          {language === 'hi' ? 'वाहन FASTag रिचार्ज (BBPS)' : 'Vehicle FASTag Recharge (BBPS)'}
        </h1>
        <p className="text-sm text-muted dark:text-slate-300 mt-2 max-w-2xl leading-relaxed">
          {language === 'hi'
            ? `लाइव VahanJankari BBPS FASTag बैंक चुनें, वाहन विवरण सत्यापित करें और ₹${fastagFee} सेवा शुल्क पर रिचार्ज कर पुष्टि के बाद PDF रसीद डाउनलोड करें।`
            : `Choose your FASTag bank on VahanJankari BBPS, verify account details or enter a valid recharge amount, and download your PDF receipt after confirmed success with ₹${fastagFee} service fee.`}
        </p>
      </div>

      <BbpsServiceFlow
        serviceCategory="fastag"
        kwikServiceFilter="FASTag"
        initialNumber={initialReg}
      />

      <section className="mt-10 pt-8 border-t border-hairline dark:border-slate-800">
        <h2 className="font-display text-base font-bold text-ink dark:text-white mb-3">
          Other VahanJankari Verification Services
        </h2>
        <div className="flex flex-wrap gap-x-6 gap-y-2 text-xs font-semibold text-royal-600 dark:text-blue-400">
          <Link to="/echallan" className="hover:underline">
            {echallanFetchFee === 0
              ? `eChallan Check (Free · ₹${echallanReportPrice} PDF Report)`
              : `eChallan Check (₹${echallanFetchFee} Fetch)`}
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
