import React from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  BadgeCheck,
  Building2,
  CheckCircle2,
  ClipboardCheck,
  FileSearch,
  Headphones,
  IdCard,
  IndianRupee,
  Lock,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { usePortal } from '../context/PortalContext';

export function PartnerLandingPage() {
  const { portalSettings, isApprovedPartner, partnerApplication, partnerProfile } = usePortal();
  const normalPrice = portalSettings.reportPrice ?? 40;
  const partnerPrice = portalSettings.partnerReportPrice ?? 20;
  const regFee = portalSettings.partnerRegistrationFee ?? 255;
  const echallanFetchFee = portalSettings.echallanFetchingFee ?? 0;
  const echallanReportPrice = portalSettings.echallanReportPrice ?? 10;

  return (
    <div className="min-h-screen bg-[#F8FAFC] dark:bg-slate-950">
      {/* Hero Banner */}
      <section className="border-b border-[#E2E8F0] dark:border-slate-800 bg-[#142B4A] text-white">
        <div className="mx-auto max-w-6xl px-4 py-14 sm:px-6 lg:px-8 lg:py-20">
          <div className="grid gap-10 lg:grid-cols-12 lg:items-center">
            <div className="lg:col-span-7">
              <div className="mb-4 inline-flex items-center gap-2 rounded-md border border-white/15 bg-white/10 px-3 py-1 text-xs font-semibold tracking-wide text-amber-300">
                <Building2 className="h-3.5 w-3.5" />
                USED CAR DEALER PARTNER PROGRAM
              </div>
              <h1 className="text-3xl font-extrabold tracking-tight text-white sm:text-4xl lg:text-5xl">
                Become a VahanJankari Partner
              </h1>
              <p className="mt-4 max-w-2xl text-base leading-relaxed text-slate-200 sm:text-lg">
                Purpose-built for Used Car Dealers, Multi-brand Showrooms, and Individual Car Dealers across India. Verify RC ownership, insurance, hypothecation, and Driving Licence details at exclusive partner rates — with one-time lifetime registration.
              </p>

              <div className="mt-8 flex flex-wrap items-center gap-3">
                {isApprovedPartner ? (
                  <Link
                    to="/partner/dashboard"
                    className="inline-flex items-center gap-2 rounded-lg bg-[#F59E0B] px-6 py-3 text-sm font-bold text-[#142B4A] hover:bg-amber-400 transition-colors"
                  >
                    Open Partner Panel ({partnerProfile?.partnerId})
                    <ArrowRight className="h-4 w-4" />
                  </Link>
                ) : partnerApplication ? (
                  <Link
                    to="/partner/status"
                    className="inline-flex items-center gap-2 rounded-lg bg-[#F59E0B] px-6 py-3 text-sm font-bold text-[#142B4A] hover:bg-amber-400 transition-colors"
                  >
                    Track Application ({partnerApplication.applicationRef})
                    <ArrowRight className="h-4 w-4" />
                  </Link>
                ) : (
                  <Link
                    to="/partner/register"
                    className="inline-flex items-center gap-2 rounded-lg bg-[#F59E0B] px-6 py-3 text-sm font-bold text-[#142B4A] hover:bg-amber-400 transition-colors"
                  >
                    Register Now — ₹{regFee} One-Time
                    <ArrowRight className="h-4 w-4" />
                  </Link>
                )}

                <Link
                  to="/partner/login"
                  className="inline-flex items-center gap-2 rounded-lg border border-white/25 bg-white/10 px-5 py-3 text-sm font-semibold text-white hover:bg-white/15 transition-colors"
                >
                  Existing Partner Login
                </Link>

                <Link
                  to="/partner/status"
                  className="inline-flex items-center gap-2 rounded-lg border border-white/15 px-4 py-3 text-sm font-medium text-slate-200 hover:bg-white/10 transition-colors"
                >
                  Application Status
                </Link>
              </div>
            </div>

            {/* One-Time Lifetime Fee Card */}
            <div className="lg:col-span-5">
              <div className="rounded-xl border border-white/15 bg-white text-[#172033] shadow-xl dark:bg-slate-900 dark:text-slate-100 dark:border-slate-700 p-6">
                <div className="flex items-center justify-between border-b border-[#E2E8F0] dark:border-slate-800 pb-4">
                  <div>
                    <p className="text-xs font-bold uppercase tracking-wider text-[#2563EB] dark:text-blue-400">
                      Lifetime Dealer Access
                    </p>
                    <h2 className="mt-1 text-lg font-bold text-[#142B4A] dark:text-white">
                      One-Time Registration Fee
                    </h2>
                  </div>
                  <div className="text-right">
                    <span className="text-3xl font-extrabold tabular-nums text-[#142B4A] dark:text-white">
                      ₹{regFee}
                    </span>
                    <p className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                      Pay Once • Lifetime
                    </p>
                  </div>
                </div>

                <ul className="mt-4 space-y-2.5 text-sm text-[#172033] dark:text-slate-200">
                  {[
                    'Lifetime Partner Panel access after Admin verification',
                    'Zero monthly subscription or yearly renewal charges',
                    'Zero commission charged on individual downloads',
                    `Exclusive ₹${partnerPrice} RC & DL download rate (50% off ₹${normalPrice})`,
                    'Unique permanent Partner ID (VJ-PART-XXXX)',
                    'Dedicated Partner Helpdesk & downloadable PDF receipts',
                  ].map((item) => (
                    <li key={item} className="flex items-start gap-2.5">
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>

                <div className="mt-5 rounded-lg border border-amber-200 bg-amber-50 dark:border-amber-900/40 dark:bg-amber-950/30 p-3 text-xs text-amber-900 dark:text-amber-200">
                  <strong>Transparent Notice:</strong> ₹{regFee} is a one-time partner onboarding &amp; verification registration fee (not a wallet deposit). Partner benefits activate immediately once Admin approves your dealership details.
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Role-Based Pricing Comparison */}
      <section className="mx-auto max-w-6xl px-4 py-14 sm:px-6 lg:px-8">
        <div className="mb-8 max-w-2xl">
          <h2 className="text-2xl font-extrabold tracking-tight text-[#142B4A] dark:text-white sm:text-3xl">
            Partner vs Normal User Pricing
          </h2>
          <p className="mt-2 text-sm text-[#64748B] dark:text-slate-400">
            Approved active partners automatically receive discounted dealer pricing across both the Partner Panel and the main VahanJankari portal.
          </p>
        </div>

        <div className="overflow-hidden rounded-xl border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-[#E2E8F0] dark:border-slate-800 bg-[#F8FAFC] dark:bg-slate-800/60 text-xs font-bold uppercase tracking-wider text-[#64748B] dark:text-slate-400">
                  <th className="px-6 py-4">Service</th>
                  <th className="px-6 py-4">Normal User</th>
                  <th className="px-6 py-4 text-[#2563EB] dark:text-blue-400">Approved Active Partner</th>
                  <th className="px-6 py-4">Partner Savings</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0] dark:divide-slate-800">
                <tr>
                  <td className="px-6 py-4 font-semibold text-[#172033] dark:text-slate-100">
                    RC Download Verification Report
                  </td>
                  <td className="px-6 py-4 tabular-nums text-[#64748B] dark:text-slate-400">
                    ₹{normalPrice} / report
                  </td>
                  <td className="px-6 py-4 font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
                    ₹{partnerPrice} / report
                  </td>
                  <td className="px-6 py-4 font-semibold tabular-nums text-[#142B4A] dark:text-slate-200">
                    Save ₹{Math.max(0, normalPrice - partnerPrice)} per RC
                  </td>
                </tr>
                <tr>
                  <td className="px-6 py-4 font-semibold text-[#172033] dark:text-slate-100">
                    DL Download Verification Report
                  </td>
                  <td className="px-6 py-4 tabular-nums text-[#64748B] dark:text-slate-400">
                    ₹{normalPrice} / report
                  </td>
                  <td className="px-6 py-4 font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
                    ₹{partnerPrice} / report
                  </td>
                  <td className="px-6 py-4 font-semibold tabular-nums text-[#142B4A] dark:text-slate-200">
                    Save ₹{Math.max(0, normalPrice - partnerPrice)} per DL
                  </td>
                </tr>
                <tr>
                  <td className="px-6 py-4 font-semibold text-[#172033] dark:text-slate-100">
                    eChallan Live Fetch &amp; PDF Report
                  </td>
                  <td className="px-6 py-4 tabular-nums text-[#64748B] dark:text-slate-400">
                    {echallanFetchFee === 0 ? `FREE Fetch · ₹${echallanReportPrice} Report` : `₹${echallanFetchFee}`}
                  </td>
                  <td className="px-6 py-4 font-semibold tabular-nums text-[#172033] dark:text-slate-200">
                    {echallanFetchFee === 0 ? `FREE Fetch · ₹${echallanReportPrice} Report` : `₹${echallanFetchFee}`}
                  </td>
                  <td className="px-6 py-4 text-[#64748B] dark:text-slate-400">Standard rate</td>
                </tr>
                <tr>
                  <td className="px-6 py-4 font-semibold text-[#172033] dark:text-slate-100">
                    FASTag Check &amp; Recharge Service Fee
                  </td>
                  <td className="px-6 py-4 font-semibold text-emerald-700 dark:text-emerald-400">
                    FREE (₹0)
                  </td>
                  <td className="px-6 py-4 font-semibold text-emerald-700 dark:text-emerald-400">
                    FREE (₹0)
                  </td>
                  <td className="px-6 py-4 text-[#64748B] dark:text-slate-400">Zero platform fee</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {/* Benefits Grid */}
      <section className="border-t border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-slate-900/60 py-14">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
          <h2 className="text-2xl font-extrabold tracking-tight text-[#142B4A] dark:text-white">
            Why Used Car Dealers Choose VahanJankari
          </h2>
          <div className="mt-8 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {[
              {
                icon: FileSearch,
                title: 'Fast RC Ownership & Hypothecation Checks',
                desc: 'Inspect vehicle registration status, owner serial number, insurance, fitness, PUC, and financier details before buying inventory.',
              },
              {
                icon: IdCard,
                title: 'Driving Licence Verification',
                desc: 'Verify test-drive buyer or driver licence validity, authorized vehicle classes, and issuing RTO records cleanly.',
              },
              {
                icon: IndianRupee,
                title: 'One-Time ₹' + regFee + ' — No Renewals',
                desc: 'Pay ₹' + regFee + ' once during onboarding. Never worry about monthly plans, expiry dates, or hidden commissions.',
              },
              {
                icon: ClipboardCheck,
                title: 'Complete Download & Payment History',
                desc: 'Access every RC/DL report, request status, and downloadable payment receipt inside your dedicated Partner Panel.',
              },
              {
                icon: Lock,
                title: 'Simple Business Verification',
                desc: 'Upload only your shop front photo and one business proof (Trade Licence, GST, or Udyam). Aadhaar/PAN is not required.',
              },
              {
                icon: Headphones,
                title: 'Dedicated Partner Support Desk',
                desc: 'Raise categorized support tickets directly from your Partner Panel with screenshot attachments and Admin reply tracking.',
              },
            ].map((card) => {
              const Icon = card.icon;
              return (
                <div
                  key={card.title}
                  className="rounded-xl border border-[#E2E8F0] dark:border-slate-800 bg-[#F8FAFC] dark:bg-slate-900 p-6"
                >
                  <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-[#142B4A] text-white dark:bg-[#2563EB]">
                    <Icon className="h-5 w-5" />
                  </div>
                  <h3 className="mt-4 text-base font-bold text-[#172033] dark:text-white">
                    {card.title}
                  </h3>
                  <p className="mt-2 text-sm leading-relaxed text-[#64748B] dark:text-slate-400">
                    {card.desc}
                  </p>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* Onboarding Steps */}
      <section className="mx-auto max-w-6xl px-4 py-14 sm:px-6 lg:px-8">
        <h2 className="text-2xl font-extrabold tracking-tight text-[#142B4A] dark:text-white">
          How Partner Onboarding Works
        </h2>
        <div className="mt-8 grid gap-5 md:grid-cols-4">
          {[
            {
              step: '01',
              title: 'Submit Dealership Details',
              desc: 'Complete the 4-step registration form with owner info, showroom address, shop photo, and business proof.',
            },
            {
              step: '02',
              title: `Pay ₹${regFee} One-Time Fee`,
              desc: 'Complete your one-time lifetime registration payment via VahanJankari UPI QR and submit your UTR reference.',
            },
            {
              step: '03',
              title: 'Admin Verification',
              desc: 'Our Admin team reviews your business documents and payment. Track every status update live online.',
            },
            {
              step: '04',
              title: 'Get Partner ID & ₹' + partnerPrice + ' Rate',
              desc: 'Receive your unique VJ-PART-XXXX ID and unlock lifetime Partner Panel access with ₹' + partnerPrice + ' RC & DL downloads.',
            },
          ].map((s) => (
            <div
              key={s.step}
              className="rounded-xl border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-slate-900 p-5"
            >
              <span className="text-xs font-extrabold tracking-widest text-[#2563EB] dark:text-blue-400">
                STEP {s.step}
              </span>
              <h3 className="mt-2 text-base font-bold text-[#172033] dark:text-white">{s.title}</h3>
              <p className="mt-2 text-sm text-[#64748B] dark:text-slate-400">{s.desc}</p>
            </div>
          ))}
        </div>

        {/* Bottom CTA + Legal Links */}
        <div className="mt-12 flex flex-col items-start justify-between gap-6 rounded-xl border border-[#E2E8F0] dark:border-slate-800 bg-[#142B4A] p-7 text-white sm:flex-row sm:items-center">
          <div>
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-amber-300">
              <Sparkles className="h-4 w-4" />
              Ready to Join?
            </div>
            <h3 className="mt-1 text-xl font-bold">
              Start saving ₹{Math.max(0, normalPrice - partnerPrice)} on every RC &amp; DL verification report.
            </h3>
            <div className="mt-2 flex flex-wrap gap-4 text-xs text-slate-300">
              <Link to="/partner/terms" className="underline hover:text-white">
                Partner Terms &amp; Conditions
              </Link>
              <Link to="/partner/privacy" className="underline hover:text-white">
                Partner Privacy Policy
              </Link>
              <Link to="/partner/status" className="underline hover:text-white">
                Track Existing Application
              </Link>
            </div>
          </div>
          <div className="flex flex-wrap gap-3">
            <Link
              to="/partner/register"
              className="inline-flex items-center gap-2 rounded-lg bg-[#F59E0B] px-5 py-2.5 text-sm font-bold text-[#142B4A] hover:bg-amber-400 transition-colors"
            >
              <BadgeCheck className="h-4 w-4" />
              Register Now
            </Link>
            <Link
              to="/partner/login"
              className="inline-flex items-center gap-2 rounded-lg border border-white/25 bg-white/10 px-5 py-2.5 text-sm font-semibold text-white hover:bg-white/15 transition-colors"
            >
              <ShieldCheck className="h-4 w-4" />
              Partner Login
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
}
