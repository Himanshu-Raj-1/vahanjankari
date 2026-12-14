import React, { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, CheckCircle2, ChevronDown, FileText, Search, ShieldCheck } from 'lucide-react';
import {
  buildBreadcrumbSchema,
  buildFaqSchema,
  buildWebPageSchema,
  getCanonicalOrigin,
} from '../../shared/seoConfig';
import { Breadcrumbs } from '../components/Breadcrumbs';
import { SeoHead } from '../components/SeoHead';
import { PageTransition } from '../components/ui/MotionPrimitives';
import { usePortal } from '../context/PortalContext';

export type SeoLandingSlug =
  | 'rc-verification-online'
  | 'driving-licence-verification'
  | 'vehicle-information'
  | 'rto-code-list-india'
  | 'rc-status-check-guide'
  | 'dl-status-check-guide'
  | 'vehicle-registration-information';

interface LandingSection {
  heading: string;
  body: string;
  bullets?: string[];
}

interface LandingConfig {
  pageKey: SeoLandingSlug;
  path: string;
  breadcrumbLabel: string;
  kicker: string;
  h1: string;
  intro: string;
  ctaType: 'rc' | 'dl';
  sections: LandingSection[];
  faqs: Array<{ question: string; answer: string }>;
  relatedLinks: Array<{ to: string; label: string; desc: string }>;
}

interface RtoStateRow {
  code: string;
  state: string;
  majorRtos: string;
}

const INDIA_RTO_CODES: RtoStateRow[] = [
  { code: 'DL', state: 'Delhi (NCT)', majorRtos: 'DL01 North Mall Road, DL02 Tilak Marg, DL03 Sheikh Sarai, DL04 Janakpuri, DL07 Mayur Vihar, DL08 Wazirpur, DL10 Raja Garden' },
  { code: 'MH', state: 'Maharashtra', majorRtos: 'MH01 Mumbai South, MH02 Mumbai West, MH03 Mumbai East, MH04 Thane, MH12 Pune, MH14 Pimpri-Chinchwad, MH31 Nagpur, MH43 Navi Mumbai' },
  { code: 'BR', state: 'Bihar', majorRtos: 'BR01 Patna, BR02 Gaya, BR04 Chapra (Saran), BR06 Muzaffarpur, BR07 Darbhanga, BR10 Bhagalpur, BR24 Rohtas (Sasaram), BR37 Kishanganj' },
  { code: 'UP', state: 'Uttar Pradesh', majorRtos: 'UP14 Ghaziabad, UP16 Noida (Gautam Buddha Nagar), UP32 Lucknow, UP53 Gorakhpur, UP65 Varanasi, UP70 Prayagraj, UP78 Kanpur, UP80 Agra' },
  { code: 'KA', state: 'Karnataka', majorRtos: 'KA01 Koramangala Bengaluru, KA02 Rajajinagar, KA03 Indiranagar, KA04 Yeshwanthpur, KA05 Jayanagar, KA09 Mysuru, KA19 Mangaluru, KA51 Electronic City' },
  { code: 'TN', state: 'Tamil Nadu', majorRtos: 'TN01 Chennai Central, TN02 Anna Nagar, TN07 Thiruvanmiyur, TN09 KK Nagar, TN22 Meenambakkam, TN37 Coimbatore South, TN58 Madurai South' },
  { code: 'GJ', state: 'Gujarat', majorRtos: 'GJ01 Ahmedabad, GJ03 Rajkot, GJ05 Surat, GJ06 Vadodara, GJ18 Gandhinagar, GJ27 Ahmedabad East' },
  { code: 'RJ', state: 'Rajasthan', majorRtos: 'RJ14 Jaipur South, RJ19 Jodhpur, RJ20 Kota, RJ27 Udaipur, RJ45 Jaipur North, RJ01 Ajmer' },
  { code: 'WB', state: 'West Bengal', majorRtos: 'WB01/02 Kolkata Beltala, WB04/06 Kasba, WB12 Howrah, WB20 Alipore, WB24 Barrackpore, WB74 Siliguri' },
  { code: 'TS / TG', state: 'Telangana', majorRtos: 'TS07 Kondapur, TS08 Medchal, TS09 Hyderabad Central, TS10 Secunderabad, TS11 East Zone, TG09 Updated Telangana Series' },
  { code: 'AP', state: 'Andhra Pradesh', majorRtos: 'AP16 Vijayawada, AP31 Visakhapatnam, AP03 Tirupati, AP07 Guntur, AP39 Unified State Series' },
  { code: 'HR', state: 'Haryana', majorRtos: 'HR26 Gurugram, HR51 Faridabad, HR03 Panchkula, HR05 Karnal, HR10 Sonipat, HR55 Gurugram Commercial' },
  { code: 'PB', state: 'Punjab', majorRtos: 'PB02 Amritsar, PB08 Jalandhar, PB10 Ludhiana, PB11 Patiala, PB65 Mohali (SAS Nagar)' },
  { code: 'MP', state: 'Madhya Pradesh', majorRtos: 'MP04 Bhopal, MP07 Gwalior, MP09 Indore, MP20 Jabalpur, MP13 Ujjain' },
  { code: 'KL', state: 'Kerala', majorRtos: 'KL01 Thiruvananthapuram, KL02 Kollam, KL07 Ernakulam (Kochi), KL08 Thrissur, KL11 Kozhikode' },
  { code: 'OD / OR', state: 'Odisha', majorRtos: 'OD02 Bhubaneswar, OD05 Cuttack, OD07 Ganjam, OD14 Rourkela, OD33 Bhubaneswar-II' },
  { code: 'JH', state: 'Jharkhand', majorRtos: 'JH01 Ranchi, JH02 Hazaribagh, JH05 Jamshedpur, JH10 Dhanbad, JH09 Bokaro' },
  { code: 'CG', state: 'Chhattisgarh', majorRtos: 'CG04 Raipur, CG07 Durg, CG10 Bilaspur, CG12 Korba' },
  { code: 'UK', state: 'Uttarakhand', majorRtos: 'UK07 Dehradun, UK04 Haldwani (Nainital), UK08 Haridwar, UK06 Rudrapur' },
  { code: 'HP', state: 'Himachal Pradesh', majorRtos: 'HP01/02 Tourist, HP03 Shimla, HP38 Nurpur, HP52 Shimla Rural, HP63 Shimla' },
  { code: 'AS', state: 'Assam', majorRtos: 'AS01 Kamrup (Guwahati), AS03 Jorhat, AS06 Dibrugarh, AS11 Silchar' },
  { code: 'GA', state: 'Goa', majorRtos: 'GA01 Panaji, GA03 Mapusa, GA07 Panaji, GA08 Margao, GA06 Vasco' },
  { code: 'CH', state: 'Chandigarh', majorRtos: 'CH01 Chandigarh Private, CH02 Commercial, CH03/04 Chandigarh' },
  { code: 'BH', state: 'Bharat Series (All-India)', majorRtos: 'YY BH #### XX — Pan-India transferable registration for eligible government, PSU, defence & multi-state private staff' },
];

const LANDING_CONFIGS: Record<SeoLandingSlug, LandingConfig> = {
  'rc-verification-online': {
    pageKey: 'rc-verification-online',
    path: '/rc-verification-online',
    breadcrumbLabel: 'RC Verification Online',
    kicker: 'Vehicle Registration Verification · India',
    h1: 'RC Verification Online India — Check Vehicle RC Details & PDF',
    intro:
      'Verify any Indian car, bike, commercial vehicle, or Bharat Series (BH) Registration Certificate online (आरसी स्टेटस चेक). Start with an instant free masked RC preview showing make, model, fuel type, and RTO, then unlock the complete PDF verification summary via secure Cashfree online checkout (UPI, Cards, Net Banking).',
    ctaType: 'rc',
    sections: [
      {
        heading: 'What Details Can You Verify in an Online RC Check?',
        body: 'An Indian Registration Certificate (RC) contains vehicle specifications and compliance indicators. VahanJankari protects privacy by masking sensitive fields during the free preview and unlocking the structured informational PDF summary only for verified orders.',
        bullets: [
          'Free Masked Preview: Registration status, manufacturer, model, fuel type, vehicle class, registration year, issuing RTO, high-level insurance/PUC status, and masked owner/chassis identifiers.',
          'Full Unlocked RC PDF Summary: Available owner name, ownership serial count, financier/hypothecation status, insurance provider & policy validity, PUC number & expiry, fitness validity, road tax status, and downloadable PDF summary where provided.',
        ],
      },
      {
        heading: 'Required Information & Limitations',
        body: 'You only need the Indian vehicle registration number (such as DL3CAB1234, MH12DE1433, or 22BH4821AA). VahanJankari is an independent private portal—not affiliated with MoRTH, Parivahan, NIC, or any RTO—and displays only permissible upstream data without accessing private government databases.',
        bullets: [
          'Before buying a second-hand car or two-wheeler to check ownership count, fitness, and bank hypothecation.',
          'Before renewing motor insurance or PUC to verify exact policy dates and emission norms (BS-IV / BS-VI).',
          'For dealership inventory checks, fleet onboarding, and vehicle documentation reviews.',
        ],
      },
      {
        heading: 'How VahanJankari RC Verification Works',
        body: 'Enter the vehicle number without spaces (for example DL3CAB1234, MH12DE1433, or 22BH4821AA). Review the free masked preview immediately. If you need the downloadable PDF summary, sign in, complete secure ₹40 Cashfree online checkout (UPI, Card, Net Banking, or Wallet), and download your report automatically from your dashboard once payment is verified.',
      },
    ],
    faqs: [
      {
        question: 'Is RC verification free on VahanJankari?',
        answer:
          'Yes. Every user receives a free masked RC preview showing registration status, vehicle manufacturer, model, fuel type, registration year, and RTO. A ₹40 fee applies only when you choose to unlock the complete PDF summary.',
      },
      {
        question: 'Does online RC verification work for Bharat Series (BH) vehicles?',
        answer:
          'Yes. VahanJankari validates both standard state RTO registration numbers and pan-India Bharat Series (BH) registration plates such as 22BH4821AA.',
      },
      {
        question: 'Is the VahanJankari RC PDF an official government document?',
        answer:
          'No. VahanJankari is an independent third-party informational portal. Generated reports are informational summaries compiled from authorized API records and are not official MoRTH or Parivahan government certificates.',
      },
    ],
    relatedLinks: [
      { to: '/vehicle-check', label: 'Open RC Download Tool', desc: 'Run a live RC lookup now' },
      { to: '/rc-status-check-guide', label: 'RC Status Check Guide', desc: 'Step-by-step RC guide' },
      { to: '/rto-code-list-india', label: 'RTO Code List India', desc: 'Browse all Indian state RTO codes' },
      { to: '/blog/how-to-download-rc-online-india', label: 'How to Download RC Online', desc: 'Complete step-by-step RC PDF guide' },
    ],
  },
  'driving-licence-verification': {
    pageKey: 'driving-licence-verification',
    path: '/driving-licence-verification',
    breadcrumbLabel: 'Driving Licence Verification',
    kicker: 'DL Verification & Compliance · India',
    h1: 'Driving Licence Verification Online India — Check DL Status & Validity',
    intro:
      'Verify Indian Driving Licence (DL) status, authorised Class of Vehicle (COV) categories, issuing RTO, and validity status using the DL number and Date of Birth. Preview masked licence records free and unlock the full downloadable DL PDF report for ₹40.',
    ctaType: 'dl',
    sections: [
      {
        heading: 'Information Available in Driving Licence Verification',
        body: 'Driving Licence verification helps individuals, fleet operators, and employers confirm whether a licence is active and valid for the right vehicle category.',
        bullets: [
          'Free Masked DL Preview: Licence status (Active/Expired), issuing RTO & state, masked holder name, and authorised vehicle classes (MCWG, LMV, TRANS, HMV).',
          'Full Unlocked DL PDF Report: Full holder name, father/guardian name, exact initial issue date, non-transport validity dates, transport/commercial validity dates, blood group, endorsements, registered address, and downloadable DL PDF where available.',
        ],
      },
      {
        heading: 'Required Inputs for Indian DL Check',
        body: 'To verify a Driving Licence accurately, keep two exact details ready from the licence card:',
        bullets: [
          'Driving Licence Number (13–18 alphanumeric characters without spaces or hyphens, e.g., MH0320140001234 or BR3720210000733).',
          'Exact Date of Birth printed on the Driving Licence (automatically converted to DD/MM/YYYY for registry lookup).',
        ],
      },
    ],
    faqs: [
      {
        question: 'Why is Date of Birth mandatory for Driving Licence verification?',
        answer:
          'Date of Birth is required by Indian registry APIs to match the correct licence record and protect licence holder privacy against unauthorised bulk queries.',
      },
      {
        question: 'Can I check both private (LMV/MCWG) and commercial (Transport) DL validity?',
        answer:
          'Yes. Unlocked DL reports show both Non-Transport (private) and Transport (commercial) validity periods whenever recorded by the issuing RTO.',
      },
    ],
    relatedLinks: [
      { to: '/driving-licence', label: 'Open DL Download Tool', desc: 'Verify a Driving Licence now' },
      { to: '/dl-status-check-guide', label: 'DL Status Check Guide', desc: 'Troubleshooting DOB & DL format' },
      { to: '/blog/check-driving-licence-validity-cov-classes-india', label: 'COV Codes Explained', desc: 'MCWG, LMV, TRANS meanings' },
    ],
  },
  'vehicle-information': {
    pageKey: 'vehicle-information',
    path: '/vehicle-information',
    breadcrumbLabel: 'Vehicle Information',
    kicker: 'Vehicle Lookup India',
    h1: 'Vehicle Information by Registration Number in India',
    intro:
      'Find accurate Indian vehicle information using any car, motorcycle, scooter, or commercial vehicle registration number. Inspect manufacturer, model, fuel type, registration year, RTO jurisdiction, insurance status, and PUC validity in seconds.',
    ctaType: 'rc',
    sections: [
      {
        heading: 'Key Vehicle Specifications Covered',
        body: 'Whether you are checking a passenger car, two-wheeler, three-wheeler, or goods carrier, VahanJankari organizes raw registry fields into a clean, easy-to-read dashboard and printable PDF report.',
        bullets: [
          'Vehicle Identity: Manufacturer (Maker), Model description, Vehicle Class, Body/Colour, Manufacturing Date, Cubic Capacity (CC), and Seating Capacity.',
          'Compliance & Validity: Registration Date, Fitness Valid Upto, Motor Insurance Company & Expiry, PUC Number & Validity, and Road Tax Paid Upto.',
          'Ownership & Finance: Masked owner name in free preview; complete owner name, ownership serial, and hypothecation/financier in the unlocked report.',
        ],
      },
      {
        heading: 'Privacy-First Vehicle Lookup Architecture',
        body: 'VahanJankari never publishes individual citizen RC reports to search engines. All customer report orders are stored privately per authenticated user account and strictly blocked from search engine indexing.',
      },
    ],
    faqs: [
      {
        question: 'Can I check bike and scooter details by registration number?',
        answer:
          'Yes. Two-wheelers (M-Cycle/Scooter), four-wheelers (LMV/Motor Car), and commercial transport vehicles registered across Indian RTOs are all supported.',
      },
      {
        question: 'What if PUC or Insurance shows Not Available?',
        answer:
          'Some older state records or recently renewed policies take time to sync with central registry databases. VahanJankari displays exact upstream values without fabricating missing data.',
      },
    ],
    relatedLinks: [
      { to: '/vehicle-check', label: 'Check Vehicle Number Now', desc: 'Free masked vehicle preview (गाड़ी नंबर से जानकारी)' },
      { to: '/vehicle-registration-information', label: 'Vehicle Registration Rules', desc: 'Number plates, fitness & road tax' },
      { to: '/blog/how-to-check-vehicle-registration-status-india', label: 'Check Vehicle Status Guide', desc: 'Active status, fuel & fitness details' },
    ],
  },
  'rto-code-list-india': {
    pageKey: 'rto-code-list-india',
    path: '/rto-code-list-india',
    breadcrumbLabel: 'RTO Code List India',
    kicker: 'State-Wise RTO Directory',
    h1: 'RTO Code List India — State & District Vehicle Registration Codes',
    intro:
      'Every Indian vehicle registration number starts with a two-letter State or Union Territory code followed by a two-digit Regional Transport Office (RTO) district code. Use our searchable Indian RTO code directory below to identify any number plate prefix and verify its RC online.',
    ctaType: 'rc',
    sections: [
      {
        heading: 'How to Read an Indian Vehicle Number Plate',
        body: 'Standard Indian registration marks contain four parts (for example, MH 12 DE 1433 or BR 24 AE 5008):',
        bullets: [
          'First 2 Letters (State / UT Code): Identifies the state or union territory (e.g., DL for Delhi, MH for Maharashtra, BR for Bihar, UP for Uttar Pradesh).',
          'Next 2 Digits (RTO District Code): Identifies the specific Regional Transport Office (e.g., BR24 = Rohtas, MH12 = Pune, DL03 = South Delhi).',
          '1–3 Series Letters + 4 Unique Digits: Sequential registration series allotted by that RTO.',
          'Bharat Series (YY BH #### XX): Pan-India transferable registration introduced by MoRTH for eligible owners.',
        ],
      },
    ],
    faqs: [
      {
        question: 'Which state does the BH vehicle code belong to?',
        answer:
          'BH stands for Bharat Series, a pan-India registration code rather than a single state. It allows eligible vehicle owners to move across Indian states without re-registering their vehicle.',
      },
      {
        question: 'Why does Telangana have both TS and TG RTO codes?',
        answer:
          'Telangana initially issued TS series registrations after state formation and later transitioned new registrations to the TG prefix. Both prefixes represent Telangana RTOs.',
      },
    ],
    relatedLinks: [
      { to: '/vehicle-check', label: 'Verify Any RTO Number', desc: 'Check live RC details by plate' },
      { to: '/blog/bharat-series-bh-number-plate-rules-eligibility-india', label: 'Bharat Series (BH) Guide', desc: 'BH format & eligibility explained' },
      { to: '/vehicle-registration-information', label: 'Vehicle Registration Info', desc: 'Complete RC & road tax guide' },
    ],
  },
  'rc-status-check-guide': {
    pageKey: 'rc-status-check-guide',
    path: '/rc-status-check-guide',
    breadcrumbLabel: 'RC Status Check Guide',
    kicker: 'Step-by-Step Verification Guide',
    h1: 'RC Status Check Guide India — How to Verify Vehicle RC Online',
    intro:
      'Follow this clear step-by-step guide to check your vehicle Registration Certificate (RC) status online, verify whether your RC is active or expired, inspect hypothecation, and download a structured PDF summary.',
    ctaType: 'rc',
    sections: [
      {
        heading: 'Step 1: Format Your Registration Number Correctly',
        body: 'Remove spaces, hyphens, or dots before searching. Standard numbers such as DL 3C AB 1234 should be entered as DL3CAB1234, and Bharat Series numbers as 22BH4821AA.',
      },
      {
        heading: 'Step 2: Inspect the Free Masked RC Preview',
        body: 'Confirm that the manufacturer, model, fuel type, registration year, and RTO match the physical vehicle before spending money on a full report. If a typo was entered, correct the number immediately at zero cost.',
      },
      {
        heading: 'Step 3: Unlock the Full RC PDF Summary via Secure Online Checkout',
        body: 'When you need full compliance dates (Insurance policy expiry, PUC validity, Fitness valid upto, Road Tax, Financier/Hypothecation, and downloadable PDF), generate a tracked order, complete ₹40 payment via Cashfree checkout (UPI, Cards, Net Banking, or Wallets), and download your unlocked PDF summary automatically from your dashboard.',
      },
    ],
    faqs: [
      {
        question: 'What does RC Status ACTIVE vs EXPIRED mean?',
        answer:
          'ACTIVE means the vehicle registration is currently valid in the transport registry. EXPIRED or fitness lapsed indicates the 15-year private validity (or commercial fitness period) has ended and requires RTO renewal.',
      },
      {
        question: 'How quickly does my RC PDF unlock after payment?',
        answer:
          'Once Cashfree confirms your payment status server-side as PAID, VahanJankari automatically unlocks both the on-screen summary and downloadable PDF inside your Dashboard.',
      },
    ],
    relatedLinks: [
      { to: '/vehicle-check', label: 'Start RC Status Check', desc: 'Check your RC number now' },
      { to: '/rc-verification-online', label: 'RC Verification Online', desc: 'Full RC verification overview' },
      { to: '/blog/how-to-verify-rc-before-buying-used-car-india', label: 'Used Car RC Guide', desc: 'Pre-purchase inspection checklist' },
    ],
  },
  'dl-status-check-guide': {
    pageKey: 'dl-status-check-guide',
    path: '/dl-status-check-guide',
    breadcrumbLabel: 'DL Status Check Guide',
    kicker: 'Step-by-Step Driving Licence Guide',
    h1: 'DL Status Check Guide India — Verify Driving Licence & Avoid Errors',
    intro:
      'Checking an Indian Driving Licence status online is fast when you use the exact DL number format and Date of Birth. Follow this step-by-step guide to verify licence validity, vehicle classes (COV), and issuing RTO without lookup errors.',
    ctaType: 'dl',
    sections: [
      {
        heading: 'Step 1: Enter Your 15-Character Indian DL Number Without Spaces',
        body: 'Indian Driving Licences typically start with the 2-letter state code, 2-digit RTO code, 4-digit issue year, and 7-digit serial number (for example MH0320140001234 or BR3720210000733). Remove any spaces or slashes.',
      },
      {
        heading: 'Step 2: Double-Check Date of Birth (DD/MM/YYYY)',
        body: 'Most failed DL lookups happen because the Day and Month get swapped in browser date pickers (for example entering 06/05 instead of 05/06). VahanJankari displays a live "DOB sent: DD Mon YYYY" confirmation right under the date field so you can confirm accuracy before submitting.',
      },
      {
        heading: 'Step 3: Review COV Classes & Validity Dates',
        body: 'Inspect the free preview for issuing RTO, active status, and vehicle classes (MCWG, LMV, TRANS). Unlock the full DL PDF report whenever you need exact non-transport/transport validity dates, endorsements, and full holder particulars.',
      },
    ],
    faqs: [
      {
        question: 'Why did my DL check say Verification Failed?',
        answer:
          'Verify that your Date of Birth matches the exact DOB printed on your physical Driving Licence card (not Aadhaar if they differ), and ensure there are no spaces or typos in the DL number.',
      },
      {
        question: 'Can older laminated Driving Licences be checked online?',
        answer:
          'Only Driving Licences digitised into the central Sarathi database return online records. Very old manual booklet licences that were never backlog-entered by the local RTO may not appear until digitised.',
      },
    ],
    relatedLinks: [
      { to: '/driving-licence', label: 'Start DL Status Check', desc: 'Check DL validity online' },
      { to: '/driving-licence-verification', label: 'Driving Licence Verification', desc: 'All DL report fields explained' },
      { to: '/blog/check-driving-licence-validity-cov-classes-india', label: 'COV Vehicle Classes Guide', desc: 'MCWG, LMV & TRANS explained' },
    ],
  },
  'vehicle-registration-information': {
    pageKey: 'vehicle-registration-information',
    path: '/vehicle-registration-information',
    breadcrumbLabel: 'Vehicle Registration Information',
    kicker: 'Indian Motor Vehicles Compliance',
    h1: 'Vehicle Registration Information India — RC Rules, Road Tax & Fitness',
    intro:
      'Learn how Indian vehicle registration works under the Motor Vehicles Act—from temporary and permanent registration numbers to 15-year private RC validity, road tax, hypothecation, emission norms, and online RC verification.',
    ctaType: 'rc',
    sections: [
      {
        heading: 'Essential Components of Indian Vehicle Registration',
        body: 'Every motor vehicle driven on public roads in India must hold a valid Registration Certificate issued by an authorised RTO.',
        bullets: [
          'Permanent Registration Validity: 15 years for private (non-transport) petrol/CNG cars and two-wheelers, renewable in 5-year blocks subject to fitness inspection and state rules.',
          'Emission & Fuel Norms: Modern Indian vehicles follow BS-IV or BS-VI emission standards recorded on the RC.',
          'Hypothecation & Ownership Transfer: Financed vehicles carry a financier endorsement until loan closure (Form 35); ownership transfer requires Forms 29 & 30 at the RTO.',
          'Interstate Re-Registration vs BH Series: Moving a standard state-registered vehicle permanently to another state requires an NOC (Form 28), while BH-series plates remain valid nationwide.',
        ],
      },
    ],
    faqs: [
      {
        question: 'How long is a private vehicle Registration Certificate valid in India?',
        answer:
          'Private (non-transport) vehicle registrations are initially valid for 15 years from the date of registration, after which fitness renewal is required (subject to specific NCR 10-year diesel / 15-year petrol rules).',
      },
      {
        question: 'Where can I check my vehicle registration details online?',
        answer:
          'You can enter your vehicle registration number on VahanJankari RC Download page to view an instant free masked preview and optionally download a complete RC PDF summary.',
      },
    ],
    relatedLinks: [
      { to: '/vehicle-check', label: 'Check RC Details Online', desc: 'Instant free RC preview' },
      { to: '/rto-code-list-india', label: 'Indian RTO Code List', desc: 'Find your RTO district code' },
      { to: '/vehicle-information', label: 'Vehicle Information Lookup', desc: 'Specs, insurance & PUC details' },
    ],
  },
};

export function SeoLandingPage({ slug }: { slug: SeoLandingSlug }) {
  const config = LANDING_CONFIGS[slug];
  const navigate = useNavigate();
  const { portalSettings, seoSettings } = usePortal();

  const [quickReg, setQuickReg] = useState('');
  const [rtoFilter, setRtoFilter] = useState('');
  const [openFaq, setOpenFaq] = useState<number | null>(0);

  const origin = getCanonicalOrigin(seoSettings.siteUrlOverride);

  const breadcrumbItems = useMemo(
    () => [
      { name: 'Home', path: '/' },
      { name: config.breadcrumbLabel, path: config.path },
    ],
    [config.breadcrumbLabel, config.path],
  );

  const jsonLd = useMemo(
    () => [
      buildWebPageSchema(origin, {
        path: config.path,
        title: config.h1,
        description: config.intro,
      }),
      buildBreadcrumbSchema(origin, breadcrumbItems),
      buildFaqSchema(config.faqs),
    ],
    [origin, config.path, config.h1, config.intro, breadcrumbItems, config.faqs],
  );

  const filteredRtos = useMemo(() => {
    const q = rtoFilter.trim().toLowerCase();
    if (!q) return INDIA_RTO_CODES;
    return INDIA_RTO_CODES.filter(
      (row) =>
        row.code.toLowerCase().includes(q) ||
        row.state.toLowerCase().includes(q) ||
        row.majorRtos.toLowerCase().includes(q),
    );
  }, [rtoFilter]);

  const handleQuickRcSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = quickReg.replace(/[\s\-]+/g, '').toUpperCase().trim();
    if (cleaned) {
      navigate(`/vehicle-check?reg=${encodeURIComponent(cleaned)}`);
    } else {
      navigate('/vehicle-check');
    }
  };

  return (
    <PageTransition className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
      <SeoHead pageKey={config.pageKey} jsonLd={jsonLd} />
      <Breadcrumbs items={breadcrumbItems} />

      {/* Hero Header */}
      <section className="surface-card p-6 sm:p-10 mb-8">
        <p className="text-xs font-semibold text-royal-600 dark:text-blue-400 mb-2">
          {config.kicker}
        </p>
        <h1 className="font-display text-2xl sm:text-4xl font-bold text-ink dark:text-white tracking-tight leading-tight">
          {config.h1}
        </h1>
        <p className="text-sm sm:text-base text-muted dark:text-slate-300 mt-4 leading-relaxed max-w-3xl">
          {config.intro}
        </p>

        {/* Action Box */}
        <div className="mt-6 pt-6 border-t border-hairline dark:border-slate-800">
          {config.ctaType === 'rc' ? (
            <form onSubmit={handleQuickRcSubmit} className="flex flex-col sm:flex-row gap-3 max-w-2xl">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={quickReg}
                  onChange={(e) => setQuickReg(e.target.value.toUpperCase())}
                  placeholder="Enter Vehicle Number (e.g. DL3CAB1234 or 22BH4821AA)"
                  aria-label="Vehicle Registration Number"
                  className="vj-input w-full pl-10 pr-4 py-3 text-sm font-mono uppercase"
                />
              </div>
              <button
                type="submit"
                className="btn-press inline-flex items-center justify-center gap-2 px-6 py-3 text-sm font-semibold text-white bg-royal-600 hover:bg-royal-700 rounded-lg transition-colors whitespace-nowrap"
              >
                Check RC Free
                <ArrowRight className="w-4 h-4" />
              </button>
            </form>
          ) : (
            <div className="flex flex-wrap items-center gap-3">
              <Link
                to="/driving-licence"
                className="btn-press inline-flex items-center gap-2 px-6 py-3 text-sm font-semibold text-white bg-royal-600 hover:bg-royal-700 rounded-lg transition-colors"
              >
                <FileText className="w-4 h-4" />
                Open Driving Licence Verification Tool
                <ArrowRight className="w-4 h-4" />
              </Link>
              <span className="text-xs text-muted dark:text-slate-400">
                Free masked preview · ₹{portalSettings.reportPrice} complete DL PDF report
              </span>
            </div>
          )}
        </div>
      </section>

      {/* Interactive RTO Directory Table specifically for /rto-code-list-india */}
      {slug === 'rto-code-list-india' && (
        <section className="surface-card p-6 sm:p-8 mb-8">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-5">
            <div>
              <h2 className="font-display text-xl font-bold text-ink dark:text-white">
                Searchable Indian State &amp; UT RTO Codes
              </h2>
              <p className="text-xs text-muted dark:text-slate-400 mt-1">
                Filter by state name, 2-letter code (e.g. BR, MH, DL, UP, BH), or district RTO city.
              </p>
            </div>
            <div className="relative sm:w-72">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={rtoFilter}
                onChange={(e) => setRtoFilter(e.target.value)}
                placeholder="Search state, city, or code..."
                aria-label="Filter Indian RTO codes"
                className="vj-input w-full pl-9 pr-3 py-2 text-xs"
              />
            </div>
          </div>

          <div className="overflow-x-auto border border-hairline dark:border-slate-800 rounded-xl">
            <table className="w-full text-left border-collapse text-xs sm:text-sm">
              <thead className="bg-slate-50 dark:bg-slate-800/80 text-muted dark:text-slate-300 border-b border-hairline dark:border-slate-800">
                <tr>
                  <th className="py-3 px-4 font-semibold w-24">Code</th>
                  <th className="py-3 px-4 font-semibold w-44">State / UT</th>
                  <th className="py-3 px-4 font-semibold">Major RTO Districts &amp; Series</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredRtos.map((row) => (
                  <tr key={row.code} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="py-3 px-4 font-mono font-bold text-royal-600 dark:text-blue-400">
                      {row.code}
                    </td>
                    <td className="py-3 px-4 font-semibold text-ink dark:text-white">
                      {row.state}
                    </td>
                    <td className="py-3 px-4 text-muted dark:text-slate-300 leading-relaxed">
                      {row.majorRtos}
                    </td>
                  </tr>
                ))}
                {filteredRtos.length === 0 && (
                  <tr>
                    <td colSpan={3} className="py-6 text-center text-muted dark:text-slate-400">
                      No RTO code matched &ldquo;{rtoFilter}&rdquo;.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Detailed Structured Content Sections */}
      <div className="space-y-6 mb-10">
        {config.sections.map((section) => (
          <section
            key={section.heading}
            className="surface-card p-6 sm:p-8"
          >
            <h2 className="font-display text-lg sm:text-xl font-bold text-ink dark:text-white mb-3">
              {section.heading}
            </h2>
            <p className="text-sm text-muted dark:text-slate-300 leading-relaxed">
              {section.body}
            </p>
            {section.bullets && section.bullets.length > 0 && (
              <ul className="mt-4 space-y-2.5">
                {section.bullets.map((bullet) => (
                  <li
                    key={bullet}
                    className="flex items-start gap-2.5 text-sm text-slate-700 dark:text-slate-300 leading-relaxed"
                  >
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                    <span>{bullet}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        ))}
      </div>

      {/* FAQs */}
      <section className="surface-card p-6 sm:p-8 mb-10">
        <h2 className="font-display text-lg sm:text-xl font-bold text-ink dark:text-white mb-4">
          Frequently Asked Questions
        </h2>
        <div className="divide-y divide-hairline dark:divide-slate-800">
          {config.faqs.map((faq, idx) => {
            const isOpen = openFaq === idx;
            return (
              <div key={faq.question} className="py-3.5 first:pt-0 last:pb-0">
                <button
                  type="button"
                  onClick={() => setOpenFaq(isOpen ? null : idx)}
                  aria-expanded={isOpen}
                  className="w-full flex items-center justify-between gap-4 text-left"
                >
                  <h3 className="text-sm font-semibold text-ink dark:text-white">
                    {faq.question}
                  </h3>
                  <ChevronDown
                    className={`w-4 h-4 text-slate-400 shrink-0 transition-transform ${
                      isOpen ? 'rotate-180 text-royal-600 dark:text-blue-400' : ''
                    }`}
                  />
                </button>
                {isOpen && (
                  <p className="text-sm text-muted dark:text-slate-300 mt-2.5 leading-relaxed">
                    {faq.answer}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* Related Guides & Internal Links */}
      <section className="surface-card p-6 sm:p-8 bg-slate-50/70 dark:bg-slate-900/70">
        <div className="flex items-center gap-2 mb-4">
          <ShieldCheck className="w-4 h-4 text-royal-600 dark:text-blue-400" />
          <h2 className="font-display text-base font-bold text-ink dark:text-white">
            Related VahanJankari Tools &amp; Guides
          </h2>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
          {config.relatedLinks.map((item) => (
            <Link
              key={item.to}
              to={item.to}
              className="group surface-card surface-card-hover p-4"
            >
              <div className="text-sm font-semibold text-ink dark:text-white group-hover:text-royal-600 dark:group-hover:text-blue-400 flex items-center justify-between gap-2 transition-colors">
                <span>{item.label}</span>
                <ArrowRight className="w-3.5 h-3.5 shrink-0" />
              </div>
              <p className="text-xs text-muted dark:text-slate-400 mt-1">{item.desc}</p>
            </Link>
          ))}
        </div>
      </section>
    </PageTransition>
  );
}
