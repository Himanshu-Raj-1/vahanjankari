import React, { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, FileText, ShieldCheck } from 'lucide-react';
import { usePortal } from '../context/PortalContext';
import { SeoHead } from '../components/SeoHead';
import {
  buildBreadcrumbSchema,
  buildWebPageSchema,
  getCanonicalOrigin,
} from '../../shared/seoConfig';

interface PartnerLegalPageProps {
  type: 'terms' | 'privacy';
}

export function PartnerLegalPage({ type }: PartnerLegalPageProps) {
  const { portalSettings, seoSettings } = usePortal();
  const regFee = portalSettings.partnerRegistrationFee ?? 255;
  const partnerPrice = portalSettings.partnerReportPrice ?? 20;
  const normalPrice = portalSettings.reportPrice ?? 40;

  const pagePath = type === 'terms' ? '/partner/terms' : '/partner/privacy';
  const pageTitle = type === 'terms' ? 'Partner Terms & Conditions' : 'Partner Privacy Policy';
  const jsonLd = useMemo(() => {
    const origin = getCanonicalOrigin(seoSettings.siteUrlOverride);
    return [
      buildWebPageSchema(origin, {
        path: pagePath,
        title: `${pageTitle} | VahanJankari`,
        description: `${pageTitle} for the VahanJankari Used Car Dealer Partner Program.`,
      }),
      buildBreadcrumbSchema(origin, [
        { name: 'Home', path: '/' },
        { name: 'Partner Program', path: '/partners' },
        { name: pageTitle, path: pagePath },
      ]),
    ];
  }, [pagePath, pageTitle, seoSettings.siteUrlOverride]);

  return (
    <div className="min-h-screen bg-[#F8FAFC] dark:bg-slate-950 py-10">
      <SeoHead
        pageKey={type === 'terms' ? 'partner-terms' : 'partner-privacy'}
        canonicalPath={pagePath}
        noindex={false}
        jsonLd={jsonLd}
      />
      <div className="mx-auto max-w-4xl px-4 sm:px-6">
        <div className="mb-6 flex items-center justify-between gap-4">
          <Link
            to="/partners"
            className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#2563EB] hover:underline"
          >
            <ArrowLeft className="h-4 w-4" />
            Back to Partner Program
          </Link>
          <div className="flex gap-3 text-xs font-semibold">
            <Link
              to="/partner/terms"
              className={
                type === 'terms'
                  ? 'text-[#142B4A] dark:text-white underline'
                  : 'text-[#64748B] hover:text-[#142B4A] dark:text-slate-400'
              }
            >
              Partner Terms
            </Link>
            <Link
              to="/partner/privacy"
              className={
                type === 'privacy'
                  ? 'text-[#142B4A] dark:text-white underline'
                  : 'text-[#64748B] hover:text-[#142B4A] dark:text-slate-400'
              }
            >
              Partner Privacy Policy
            </Link>
          </div>
        </div>

        <article className="rounded-xl border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-slate-900 p-6 sm:p-10 shadow-xs">
          <div className="flex items-center gap-3 border-b border-[#E2E8F0] dark:border-slate-800 pb-6">
            <div className="flex h-11 w-11 items-center justify-center rounded-lg bg-[#142B4A] text-white dark:bg-[#2563EB]">
              {type === 'terms' ? <FileText className="h-5 w-5" /> : <ShieldCheck className="h-5 w-5" />}
            </div>
            <div>
              <h1 className="text-2xl font-extrabold text-[#142B4A] dark:text-white">
                {type === 'terms' ? 'Partner Terms & Conditions' : 'Partner Privacy Policy'}
              </h1>
              <p className="text-xs text-[#64748B] dark:text-slate-400">
                VahanJankari Used Car Dealer Partner Program • Effective 2026
              </p>
            </div>
          </div>

          {type === 'terms' ? (
            <div className="mt-6 space-y-6 text-sm leading-relaxed text-[#172033] dark:text-slate-200">
              <section>
                <h2 className="text-base font-bold text-[#142B4A] dark:text-white">
                  1. Independent Private Information Service
                </h2>
                <p className="mt-1.5 text-[#64748B] dark:text-slate-300">
                  VahanJankari is a private information service. We are not affiliated with, endorsed by, or connected to MoRTH, Parivahan, any RTO, or any government body. All vehicle RC and Driving Licence informational reports are sourced from authorized third-party data providers strictly for verification assistance.
                </p>
              </section>

              <section>
                <h2 className="text-base font-bold text-[#142B4A] dark:text-white">
                  2. One-Time ₹{regFee} Lifetime Registration Fee
                </h2>
                <p className="mt-1.5 text-[#64748B] dark:text-slate-300">
                  The ₹{regFee} Partner Registration Fee is a one-time onboarding and dealership verification charge providing lifetime Partner Panel access upon Admin approval. There is no monthly subscription, no annual renewal charge, and no commission charged on individual downloads. The ₹{regFee} fee is NOT a wallet deposit or prepaid credit balance.
                </p>
              </section>

              <section>
                <h2 className="text-base font-bold text-[#142B4A] dark:text-white">
                  3. Verification, Approval &amp; Partner Pricing
                </h2>
                <p className="mt-1.5 text-[#64748B] dark:text-slate-300">
                  Partner pricing (₹{partnerPrice} per RC or DL download vs ₹{normalPrice} for normal users) applies exclusively after Admin verifies your business proof, shop photo, and ₹{regFee} payment, assigns your permanent Partner ID (VJ-PART-XXXX), and sets your account status to Active. Pending, under review, correction required, rejected, or suspended accounts are not eligible for partner pricing.
                </p>
              </section>

              <section>
                <h2 className="text-base font-bold text-[#142B4A] dark:text-white">
                  4. Correction Resubmission &amp; Rejection Refund Policy
                </h2>
                <p className="mt-1.5 text-[#64748B] dark:text-slate-300">
                  If Admin requests document or form corrections, applicants may resubmit updated details at zero additional cost. If an application is rejected, Admin will specify the rejection reason and mark the refund status (Eligible, Processed, Under Review, or Non-Refundable in cases of fraudulent documents) according to VahanJankari&apos;s verification policy.
                </p>
              </section>

              <section>
                <h2 className="text-base font-bold text-[#142B4A] dark:text-white">
                  5. Permitted Use &amp; Account Suspension
                </h2>
                <p className="mt-1.5 text-[#64748B] dark:text-slate-300">
                  Partners must use RC and DL reports strictly for lawful vehicle dealership due diligence and must not misrepresent informational summaries as government-issued originals, share credentials with unauthorized third parties, or attempt automated scraping or price tampering. VahanJankari reserves the right to suspend any partner account with a documented reason for policy violations.
                </p>
              </section>
            </div>
          ) : (
            <div className="mt-6 space-y-6 text-sm leading-relaxed text-[#172033] dark:text-slate-200">
              <section>
                <h2 className="text-base font-bold text-[#142B4A] dark:text-white">
                  1. Information We Collect from Partners
                </h2>
                <p className="mt-1.5 text-[#64748B] dark:text-slate-300">
                  During Partner Registration we collect Owner Name, Mobile Number, WhatsApp Number, Email Address, Dealership/Shop Name, Business Type, Business Address, Shop Front Photo, and one Business Proof document (Shop/Trade Licence, GST Certificate, Udyam Registration, or Other Business Proof). We do not require Aadhaar or PAN cards for dealer onboarding.
                </p>
              </section>

              <section>
                <h2 className="text-base font-bold text-[#142B4A] dark:text-white">
                  2. Document Security &amp; Access Isolation
                </h2>
                <p className="mt-1.5 text-[#64748B] dark:text-slate-300">
                  All uploaded shop photos, business proof PDFs/images, payment receipts, and support screenshots are stored behind authenticated server endpoints. Only the authenticated partner who owns the document and authorized VahanJankari Administrators can view or download them. Other users and partners have zero access to your records.
                </p>
              </section>

              <section>
                <h2 className="text-base font-bold text-[#142B4A] dark:text-white">
                  3. Transaction &amp; Activity Audit Logs
                </h2>
                <p className="mt-1.5 text-[#64748B] dark:text-slate-300">
                  We retain partner payment references (UTR numbers), RC/DL verification order logs, and administrative status actions to provide transparent billing receipts, prevent duplicate deductions, and resolve support disputes.
                </p>
              </section>

              <section>
                <h2 className="text-base font-bold text-[#142B4A] dark:text-white">
                  4. Contact &amp; Data Requests
                </h2>
                <p className="mt-1.5 text-[#64748B] dark:text-slate-300">
                  For profile corrections, dealership document updates, or privacy questions, submit a request from the Partner Panel or email{' '}
                  <span className="font-semibold text-[#142B4A] dark:text-white">
                    {portalSettings.supportEmail}
                  </span>{' '}
                  or call {portalSettings.supportPhone}.
                </p>
              </section>
            </div>
          )}

          <div className="mt-8 flex flex-wrap items-center justify-between gap-4 border-t border-[#E2E8F0] dark:border-slate-800 pt-6">
            <Link
              to="/partner/register"
              className="rounded-lg bg-[#142B4A] dark:bg-[#2563EB] px-5 py-2.5 text-sm font-semibold text-white hover:opacity-90"
            >
              Proceed to Partner Registration
            </Link>
            <Link to="/partner/login" className="text-sm font-semibold text-[#2563EB] hover:underline">
              Existing Partner Login →
            </Link>
          </div>
        </article>
      </div>
    </div>
  );
}
