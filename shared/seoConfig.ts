export type SeoChangeFreq = 'daily' | 'weekly' | 'monthly' | 'yearly';

export interface SeoPageConfig {
  pageKey: string;
  path: string;
  label?: string;
  title: string;
  description: string;
  keywords: string;
  canonicalPath?: string;
  ogImage?: string;
  indexable: boolean;
  priority: string;
  changefreq: SeoChangeFreq;
  pageType?: 'website' | 'article';
  updatedAt?: string | null;
}

export interface SeoGlobalSettings {
  siteName: string;
  defaultOgImage: string;
  siteUrlOverride: string;
  googleSiteVerification: string;
  googleAnalyticsId: string;
  updatedBy?: string;
}

export interface BlogArticleRecord {
  articleId: string;
  slug: string;
  title: string;
  description: string;
  content: string;
  featuredImage: string;
  featuredImageAlt: string;
  keywords: string;
  category: string;
  author: string;
  readingTimeMinutes: number;
  status: 'published' | 'draft';
  faqs: Array<{ question: string; answer: string }>;
  publishedAtIso: string;
  updatedAtIso: string;
}

export const PRIMARY_CANONICAL_ORIGIN = 'https://vahanjankari.com';
export const DEFAULT_OG_IMAGE = '/images/vahanjankari-og-cover.jpg';
export const DEFAULT_LOGO_IMAGE = '/android-chrome-512x512.png';

export const PRIVATE_NOINDEX_PREFIXES = [
  '/admin',
  '/dashboard',
  '/payment',
  '/payment-order',
  '/auth',
  '/login',
  '/api',
  '/partner/dashboard',
  '/partner/status',
  '/partner/rc',
  '/partner/dl',
  '/partner/downloads',
  '/partner/payments',
  '/partner/profile',
  '/partner/notifications',
  '/partner/support',
  '/partner/login',
  '/partner/register',
];

export const DEFAULT_SEO_GLOBAL_SETTINGS: SeoGlobalSettings = {
  siteName: 'VahanJankari',
  defaultOgImage: DEFAULT_OG_IMAGE,
  siteUrlOverride: PRIMARY_CANONICAL_ORIGIN,
  googleSiteVerification: '',
  googleAnalyticsId: '',
  updatedBy: 'system',
};

export const DEFAULT_SEO_PAGES: SeoPageConfig[] = [
  {
    pageKey: 'home',
    path: '/',
    label: 'Homepage',
    title: 'VahanJankari – RC Verification & Driving Licence Check India',
    description:
      'Check Indian vehicle RC details, registration status, RTO codes, and driving licence validity online with free masked previews and downloadable PDF summaries.',
    keywords:
      'VahanJankari, RC verification online India, RC download online, vehicle check online, driving licence check online, DL download online, RTO code list India, गाड़ी नंबर से जानकारी, गाड़ी की जानकारी, वाहन की जानकारी, आरसी डाउनलोड, आरसी स्टेटस चेक, ड्राइविंग लाइसेंस चेक, वाहन रजिस्ट्रेशन चेक',
    ogImage: DEFAULT_OG_IMAGE,
    canonicalPath: '/',
    indexable: true,
    priority: '1.0',
    changefreq: 'daily',
    pageType: 'website',
  },
  {
    pageKey: 'vehicle-check',
    path: '/vehicle-check',
    label: 'RC Download & Vehicle Check Tool',
    title: 'RC Download & Vehicle Registration Check Online | VahanJankari',
    description:
      'Enter any Indian vehicle number to view a free masked RC preview including RTO, fuel type, insurance status, and unlock a downloadable RC PDF summary online.',
    keywords:
      'RC download online, vehicle check online, vehicle registration check India, RC status check online, गाड़ी नंबर से जानकारी, आरसी डाउनलोड, वाहन रजिस्ट्रेशन चेक',
    ogImage: '/images/vahanjankari-rc-verification.jpg',
    canonicalPath: '/vehicle-check',
    indexable: true,
    priority: '0.95',
    changefreq: 'daily',
    pageType: 'website',
  },
  {
    pageKey: 'driving-licence',
    path: '/driving-licence',
    label: 'DL Download & Driving Licence Check Tool',
    title: 'DL Download & Driving Licence Check Online | VahanJankari',
    description:
      'Verify Indian Driving Licence validity, issuing RTO, vehicle classes (MCWG, LMV, Transport), and licence status online with DL number and date of birth.',
    keywords:
      'DL download online, driving licence check online, driving licence verification India, DL status check by number, ड्राइविंग लाइसेंस चेक, ड्राइविंग लाइसेंस डाउनलोड',
    ogImage: '/images/vahanjankari-dl-verification.jpg',
    canonicalPath: '/driving-licence',
    indexable: true,
    priority: '0.95',
    changefreq: 'daily',
    pageType: 'website',
  },
  {
    pageKey: 'rc-verification-online',
    path: '/rc-verification-online',
    label: 'RC Verification Online India',
    title: 'RC Verification Online India – Check Vehicle RC Status & PDF',
    description:
      'Verify Indian vehicle RC status online by registration number. Review RTO office, fitness, hypothecation, and insurance indicators before unlocking a PDF report.',
    keywords:
      'RC verification online India, check vehicle RC status online, RC download PDF online, used car RC verification, आरसी स्टेटस चेक, गाड़ी का आरसी चेक',
    ogImage: '/images/vahanjankari-rc-verification.jpg',
    canonicalPath: '/rc-verification-online',
    indexable: true,
    priority: '0.9',
    changefreq: 'weekly',
    pageType: 'website',
  },
  {
    pageKey: 'driving-licence-verification',
    path: '/driving-licence-verification',
    label: 'Driving Licence Verification Online',
    title: 'Driving Licence Verification Online India – Check DL Validity',
    description:
      'Run online Driving Licence verification in India using DL number and DOB. Check active status, transport or non-transport validity, vehicle classes, and RTO.',
    keywords:
      'driving licence verification online India, check DL validity online, Indian DL verification PDF, driver licence check for employers, ड्राइविंग लाइसेंस चेक ऑनलाइन',
    ogImage: '/images/vahanjankari-dl-verification.jpg',
    canonicalPath: '/driving-licence-verification',
    indexable: true,
    priority: '0.9',
    changefreq: 'weekly',
    pageType: 'website',
  },
  {
    pageKey: 'vehicle-information',
    path: '/vehicle-information',
    label: 'Vehicle Information by Registration Number',
    title: 'Vehicle Information by Registration Number India | VahanJankari',
    description:
      'Find Indian vehicle details by registration number online—maker, model, fuel type, registration year, RTO city, insurance validity, and masked RC preview.',
    keywords:
      'vehicle information by registration number, car details by number plate India, bike information by registration number, गाड़ी नंबर से जानकारी, गाड़ी की जानकारी, वाहन की जानकारी',
    ogImage: DEFAULT_OG_IMAGE,
    canonicalPath: '/vehicle-information',
    indexable: true,
    priority: '0.9',
    changefreq: 'weekly',
    pageType: 'website',
  },
  {
    pageKey: 'rto-code-list-india',
    path: '/rto-code-list-india',
    label: 'RTO Code List India',
    title: 'RTO Code List India – State-Wise Vehicle Registration Codes',
    description:
      'Explore the state-wise Indian RTO code list for MH, DL, KA, UP, HR, GJ, TN, WB, RJ, MP, BR, and BH series plates. Decode any vehicle number prefix fast.',
    keywords:
      'RTO code list India, state wise RTO codes India, vehicle number plate state codes, Indian RTO office code directory, आरटीओ कोड लिस्ट भारत',
    ogImage: DEFAULT_OG_IMAGE,
    canonicalPath: '/rto-code-list-india',
    indexable: true,
    priority: '0.88',
    changefreq: 'monthly',
    pageType: 'website',
  },
  {
    pageKey: 'rc-status-check-guide',
    path: '/rc-status-check-guide',
    label: 'RC Status Check Guide India',
    title: 'RC Status Check Guide India – Step-by-Step Verification',
    description:
      'Step-by-step guide to checking Indian RC status online, verifying hypothecation, fitness validity, NOC readiness, and downloading an RC summary PDF.',
    keywords:
      'RC status check guide India, how to check RC status online, RC active status check, आरसी स्टेटस कैसे चेक करें, वाहन रजिस्ट्रेशन चेक',
    ogImage: '/images/vahanjankari-rc-verification.jpg',
    canonicalPath: '/rc-status-check-guide',
    indexable: true,
    priority: '0.85',
    changefreq: 'monthly',
    pageType: 'website',
  },
  {
    pageKey: 'dl-status-check-guide',
    path: '/dl-status-check-guide',
    label: 'DL Status Check Guide India',
    title: 'DL Status Check Guide India – How to Check Driving Licence',
    description:
      'Learn how to check Driving Licence status online in India, verify NT and TR expiry dates, decode vehicle classes, and download an informational DL PDF summary.',
    keywords:
      'DL status check guide India, how to check driving licence status, driving licence expiry check online, ड्राइविंग लाइसेंस स्टेटस चेक',
    ogImage: '/images/vahanjankari-dl-verification.jpg',
    canonicalPath: '/dl-status-check-guide',
    indexable: true,
    priority: '0.85',
    changefreq: 'monthly',
    pageType: 'website',
  },
  {
    pageKey: 'vehicle-registration-information',
    path: '/vehicle-registration-information',
    label: 'Vehicle Registration Information India',
    title: 'Vehicle Registration Information India – RC Rules & Format',
    description:
      'Understand Indian vehicle registration numbers, state RTO codes, BH series rules, 15-year private RC validity, fitness renewals, and ownership transfer steps.',
    keywords:
      'vehicle registration information India, Indian RC rules and format, BH series registration number rules, वाहन पंजीकरण जानकारी भारत',
    ogImage: DEFAULT_OG_IMAGE,
    canonicalPath: '/vehicle-registration-information',
    indexable: true,
    priority: '0.85',
    changefreq: 'monthly',
    pageType: 'website',
  },
  {
    pageKey: 'blog',
    path: '/blog',
    label: 'VahanJankari Blog',
    title: 'VahanJankari Blog – RC, Driving Licence & RTO Guides',
    description:
      'Read practical Indian guides on RC download online, vehicle registration status checks, driving licence validity, RTO code lists, and used car inspection.',
    keywords:
      'VahanJankari blog, RC verification guides India, driving licence guides India, RTO rules blog India, वाहन जानकारी ब्लॉग',
    ogImage: DEFAULT_OG_IMAGE,
    canonicalPath: '/blog',
    indexable: true,
    priority: '0.85',
    changefreq: 'weekly',
    pageType: 'website',
  },
  {
    pageKey: 'partners',
    path: '/partners',
    label: 'Dealer Partner Program',
    title: 'Dealer Partner Program – Bulk RC & DL Check | VahanJankari',
    description:
      'Join the VahanJankari Partner Program for Indian used car dealers and showrooms. One-time lifetime registration with discounted ₹20 RC and DL PDF reports.',
    keywords:
      'VahanJankari partner program, used car dealer RC verification India, bulk RC check for dealers, car showroom vehicle verification',
    ogImage: '/images/vahanjankari-rc-verification.jpg',
    canonicalPath: '/partners',
    indexable: true,
    priority: '0.75',
    changefreq: 'monthly',
    pageType: 'website',
  },
  {
    pageKey: 'partner-terms',
    path: '/partner/terms',
    label: 'Partner Program Terms & Conditions',
    title: 'Partner Program Terms & Conditions | VahanJankari',
    description:
      'Read the VahanJankari Partner Program terms covering dealer eligibility, one-time registration fee, lifetime access, and lawful RC/DL verification usage.',
    keywords: 'VahanJankari partner terms, dealer verification policy India',
    ogImage: DEFAULT_OG_IMAGE,
    canonicalPath: '/partner/terms',
    indexable: true,
    priority: '0.4',
    changefreq: 'yearly',
    pageType: 'website',
  },
  {
    pageKey: 'partner-privacy',
    path: '/partner/privacy',
    label: 'Partner Program Privacy Policy',
    title: 'Partner Privacy & Data Security Policy | VahanJankari',
    description:
      'Learn how VahanJankari protects dealer partner KYC documents, account credentials, and RC/DL verification history with strict access controls.',
    keywords: 'VahanJankari partner privacy, dealer KYC privacy policy',
    ogImage: DEFAULT_OG_IMAGE,
    canonicalPath: '/partner/privacy',
    indexable: true,
    priority: '0.4',
    changefreq: 'yearly',
    pageType: 'website',
  },
  {
    pageKey: 'legal-about',
    path: '/legal/about',
    label: 'About Us',
    title: 'About Us | VahanJankari India',
    description:
      'Learn about VahanJankari, an independent private portal providing fast online vehicle registration (RC) and driving licence (DL) verification and PDF reports.',
    keywords: 'about VahanJankari, vehicle RC verification portal India, driving licence check online',
    ogImage: DEFAULT_OG_IMAGE,
    canonicalPath: '/legal/about',
    indexable: true,
    priority: '0.5',
    changefreq: 'yearly',
    pageType: 'website',
  },
  {
    pageKey: 'legal-contact',
    path: '/legal/contact',
    label: 'Contact Us',
    title: 'Contact Us & Grievance Officer | VahanJankari',
    description:
      'Contact VahanJankari customer support or our Grievance Officer for RC and DL verification orders, payments, report downloads, and assistance.',
    keywords: 'contact VahanJankari, VahanJankari support email, VahanJankari grievance officer',
    ogImage: DEFAULT_OG_IMAGE,
    canonicalPath: '/legal/contact',
    indexable: true,
    priority: '0.5',
    changefreq: 'yearly',
    pageType: 'website',
  },
  {
    pageKey: 'legal-terms',
    path: '/legal/terms',
    label: 'Terms & Conditions',
    title: 'Terms & Conditions | VahanJankari India',
    description:
      'Read VahanJankari Terms & Conditions covering nature of service, lawful use, free previews, payments, accuracy, liability, and grievance redressal.',
    keywords: 'VahanJankari terms and conditions, RC verification terms India',
    ogImage: DEFAULT_OG_IMAGE,
    canonicalPath: '/legal/terms',
    indexable: true,
    priority: '0.4',
    changefreq: 'yearly',
    pageType: 'website',
  },
  {
    pageKey: 'legal-privacy',
    path: '/legal/privacy',
    label: 'Privacy Policy',
    title: 'Privacy Policy | VahanJankari',
    description:
      'Read VahanJankari Privacy Policy detailing information collected, usage, retention, sharing, user rights, children policy, and Grievance Officer contact.',
    keywords: 'VahanJankari privacy policy, vehicle lookup privacy India',
    ogImage: DEFAULT_OG_IMAGE,
    canonicalPath: '/legal/privacy',
    indexable: true,
    priority: '0.4',
    changefreq: 'yearly',
    pageType: 'website',
  },
  {
    pageKey: 'legal-refund',
    path: '/legal/refund',
    label: 'Refund & Cancellation Policy',
    title: 'Refund & Cancellation Policy | VahanJankari',
    description:
      'Read VahanJankari Refund & Cancellation Policy covering unavailable records, unconfirmed debits, delivered reports, duplicate payments, and refund timelines.',
    keywords: 'VahanJankari refund policy, VahanJankari cancellation policy',
    ogImage: DEFAULT_OG_IMAGE,
    canonicalPath: '/legal/refund',
    indexable: true,
    priority: '0.4',
    changefreq: 'yearly',
    pageType: 'website',
  },
  {
    pageKey: 'legal-disclaimer',
    path: '/legal/disclaimer',
    label: 'Disclaimer',
    title: 'Disclaimer | VahanJankari',
    description:
      'VahanJankari is a private information service and is not a government website affiliated with MoRTH, Parivahan, or any RTO. Read our full disclaimer.',
    keywords: 'VahanJankari disclaimer, independent vehicle information portal',
    ogImage: DEFAULT_OG_IMAGE,
    canonicalPath: '/legal/disclaimer',
    indexable: true,
    priority: '0.4',
    changefreq: 'yearly',
    pageType: 'website',
  },
];

export const DEFAULT_BLOG_ARTICLES: BlogArticleRecord[] = [
  {
    articleId: 'POST-RC-DOWNLOAD-INDIA',
    slug: 'how-to-download-rc-online-india',
    title: 'How to Download RC Online in India (Step-by-Step Guide)',
    description:
      'Step-by-step guide to checking vehicle registration records and downloading an informational RC summary PDF online in India using your registration number.',
    category: 'RC Download',
    keywords:
      'how to download RC online in India, RC download online, आरसी डाउनलोड ऑनलाइन, vehicle RC PDF summary India',
    featuredImage: '/images/vahanjankari-rc-verification.jpg',
    featuredImageAlt: 'Vehicle Registration Certificate RC download online guide for India',
    author: 'VahanJankari Editorial Desk',
    readingTimeMinutes: 5,
    status: 'published',
    publishedAtIso: '2026-12-10T09:00:00.000Z',
    updatedAtIso: '2026-12-14T09:00:00.000Z',
    faqs: [
      {
        question: 'What information do I need to check and download an RC summary online?',
        answer:
          'You only need the Indian vehicle registration number (such as DL3CAB1234, MH12DE1433, or a Bharat Series plate like 22BH4821AA). You can view a free masked preview before paying for a full PDF summary.',
      },
      {
        question: 'Is an RC PDF summary from VahanJankari an official government smart card?',
        answer:
          'No. VahanJankari is an independent private portal providing informational RC summaries for reference and verification. Official government digital RCs are issued through DigiLocker and Parivahan Sewa.',
      },
    ],
    content: `## Why Keep a Digital RC Copy Accessible?
Every registered motor vehicle in India carries a Registration Certificate (RC) issued by the local Regional Transport Office (RTO). Having an up-to-date digital summary helps during used vehicle inspections, insurance policy renewals, loan closure checks, and fleet documentation reviews.

## What You Need Before Checking Your RC Online
All you need is the exact Indian vehicle registration number printed on the number plate—either a standard state format such as MH12DE1433 or DL3CAB1234, or a Bharat Series plate such as 22BH4821AA. No paperwork upload is required to view the initial masked preview.

## Step-by-Step Process on VahanJankari
- Open the RC Download & Vehicle Check page and enter your registration number without spaces or hyphens.
- Review the free masked preview immediately—confirming the vehicle manufacturer, model, fuel type, registration status, and registering RTO office.
- If you need a structured informational PDF summary for your records, sign in and complete secure online checkout via UPI, Card, or Net Banking.
- Once payment is verified server-side, your downloadable RC PDF summary unlocks automatically inside your dashboard.

## Independent Portal Disclaimer
VahanJankari is an independent private portal and is not affiliated with MoRTH, Parivahan, NIC, or any RTO. Informational PDF summaries are designed for convenient verification and reference.`,
  },
  {
    articleId: 'POST-VEHICLE-REG-STATUS',
    slug: 'how-to-check-vehicle-registration-status-india',
    title: 'How to Check Vehicle Registration Status Online in India',
    description:
      'Check whether an Indian vehicle RC is active, expired, or suspended online. Learn what registration status fields mean and how to verify vehicle details accurately.',
    category: 'RC Status',
    keywords:
      'how to check vehicle registration status India, वाहन रजिस्ट्रेशन चेक, आरसी स्टेटस चेक, vehicle status by registration number',
    featuredImage: '/images/vahanjankari-hero-indian-highway.jpg',
    featuredImageAlt: 'Checking vehicle registration status online across Indian highways and RTOs',
    author: 'VahanJankari Editorial Desk',
    readingTimeMinutes: 5,
    status: 'published',
    publishedAtIso: '2026-12-09T09:00:00.000Z',
    updatedAtIso: '2026-12-14T09:00:00.000Z',
    faqs: [
      {
        question: 'What does an ACTIVE vehicle registration status indicate?',
        answer:
          'ACTIVE confirms that the vehicle registration is currently valid in the transport registry and has not been cancelled or suspended by the registering RTO.',
      },
      {
        question: 'Can I check vehicle registration status for bikes and commercial vehicles too?',
        answer:
          'Yes. Standard state plates and BH-series plates for two-wheelers, private cars, and commercial vehicles across India are all supported.',
      },
    ],
    content: `## What Does Vehicle Registration Status Tell You?
A vehicle's registration status confirms whether the car, motorcycle, or commercial vehicle is legally active under its assigned RTO record. Common statuses include ACTIVE, SUSPENDED, CANCELLED, or EXPIRED when a 15-year private registration has not completed fitness renewal.

## Key Details to Cross-Check During an RC Status Lookup
When checking vehicle information by registration number (गाड़ी नंबर से जानकारी), always compare these details against the physical vehicle and seller paperwork:
- Registration Status: Confirm it shows ACTIVE with no unexplained RTO remarks.
- Registration Date & Fitness Upto: Private petrol/diesel vehicles carry 15-year initial validity in most states (with NCR regional rules applying separately).
- Fuel Type & Emission Norm: Verify BS-IV / BS-VI and whether a CNG or LPG retrofit is officially endorsed on the RC.
- Registering RTO Office: Confirm the RTO city matches the first four characters of the registration plate.

## How to Run a Quick Check Online
Enter the registration number on the VahanJankari Vehicle Check page to inspect the free masked preview before paying anything. This confirms the exact vehicle record exists before you choose to unlock a complete downloadable PDF summary.`,
  },
  {
    articleId: 'POST-USED-CAR-RC',
    slug: 'how-to-verify-rc-before-buying-used-car-india',
    title: 'How to Verify RC Details Online Before Buying a Used Vehicle in India',
    description:
      'Verify RC status, hypothecation, insurance, fuel type, and registration date online before purchasing a used car or two-wheeler anywhere in India.',
    category: 'Used Vehicle Verification',
    keywords:
      'how to verify RC details online, used car RC check India, RC verification online India, गाड़ी की जानकारी नंबर से',
    featuredImage: '/images/vahanjankari-rc-verification.jpg',
    featuredImageAlt: 'Inspecting RC details before buying a pre-owned car in India',
    author: 'VahanJankari Editorial Desk',
    readingTimeMinutes: 6,
    status: 'published',
    publishedAtIso: '2026-12-08T09:00:00.000Z',
    updatedAtIso: '2026-12-14T09:00:00.000Z',
    faqs: [
      {
        question: 'Why should I check hypothecation before buying a used car?',
        answer:
          'If a vehicle still has an active bank hypothecation endorsement on the RC, the lender holds a legal lien and the RTO will not transfer ownership without a loan closure NOC and Form 35.',
      },
      {
        question: 'Can I preview vehicle RC details before unlocking the PDF report?',
        answer:
          'Yes. VahanJankari provides a free masked preview showing manufacturer, model, fuel type, registration status, and RTO before you decide to unlock the full report.',
      },
    ],
    content: `## Why Online RC Verification Matters Before Paying a Token
Buying a pre-owned car or two-wheeler in India without checking its Registration Certificate (RC) can expose buyers to active bank loans, lapsed insurance, unendorsed CNG kits, or mismatched ownership claims. Running an independent online RC check takes under a minute and protects both individual buyers and used car dealers.

## 5 Critical RC Details Every Buyer Should Inspect
- Active Registration & RTO Jurisdiction: Verify the registration status is ACTIVE and confirm the registering RTO matches the seller's paperwork.
- Hypothecation / Bank Financer Status: If a vehicle was financed, confirm whether hypothecation has been officially terminated via Form 35 and the bank NOC.
- Registration Date & Fitness Validity: Check vehicle age and fitness expiry—especially for vehicles approaching 10 or 15 years in NCR or metro cities.
- Fuel Type & Body Configuration: Ensure aftermarket CNG/LPG conversions are endorsed on the RC, otherwise motor insurance claims can be denied.
- Insurance & PUCC Indicators: Check whether third-party or comprehensive coverage is active before driving the vehicle home.

## Preview First, Then Unlock Your Structured PDF Summary
VahanJankari shows a free masked preview first so you can confirm the make, model, fuel type, and RTO immediately. When you need a downloadable PDF summary for buyer records or dealership files, complete secure online checkout and download directly from your dashboard.`,
  },
  {
    articleId: 'POST-DL-DOWNLOAD-INDIA',
    slug: 'how-to-download-driving-licence-online-india',
    title: 'How to Download Driving Licence Online in India (Complete Guide)',
    description:
      'Learn how to check Indian Driving Licence details with your DL number and DOB, verify authorised vehicle classes, and download an informational DL PDF summary.',
    category: 'Driving Licence',
    keywords:
      'how to download driving licence online India, DL download online, ड्राइविंग लाइसेंस डाउनलोड ऑनलाइन, driving licence PDF summary',
    featuredImage: '/images/vahanjankari-dl-verification.jpg',
    featuredImageAlt: 'Downloading Driving Licence informational PDF summary online in India',
    author: 'VahanJankari Editorial Desk',
    readingTimeMinutes: 5,
    status: 'published',
    publishedAtIso: '2026-12-07T09:00:00.000Z',
    updatedAtIso: '2026-12-14T09:00:00.000Z',
    faqs: [
      {
        question: 'Why is Date of Birth required for Driving Licence download and verification?',
        answer:
          'Indian registry verification requires both the Driving Licence number and the licence holder Date of Birth together to match the correct record and protect personal privacy.',
      },
      {
        question: 'Where can I get an official government digital Driving Licence?',
        answer:
          'VahanJankari provides informational DL PDF summaries for verification and reference. Official government digital licences are issued via DigiLocker and mParivahan.',
      },
    ],
    content: `## What You Need for Online Driving Licence Lookup
Unlike vehicle registration checks that only require a number plate, Driving Licence lookups in India require two inputs for privacy and accuracy:
- Your complete Indian Driving Licence number without spaces or hyphens (for example MH0320140001234 or DL0420180012345).
- The exact Date of Birth (DOB) recorded on the Driving Licence card.

## How to Preview and Download an Informational DL Summary
- Visit the Driving Licence Check page on VahanJankari.
- Enter your Indian DL number and select your Date of Birth carefully.
- Inspect the free masked preview displaying licence status, issuing RTO, authorised vehicle classes, and validity indicators.
- Unlock and download the structured informational PDF summary after verified online payment whenever you need a verification copy for onboarding, rentals, or personal records.

## Important Independent Portal Notice
VahanJankari is a private third-party information service and is not affiliated with MoRTH, Parivahan, Sarathi, or any RTO. Informational PDF summaries assist with convenient verification and reference.`,
  },
  {
    articleId: 'POST-DL-VALIDITY-COV',
    slug: 'check-driving-licence-validity-cov-classes-india',
    title: 'How to Check Driving Licence Validity & Vehicle Classes Online in India',
    description:
      'Verify Indian Driving Licence active status, NT and TR expiry dates, issuing RTO, and authorised vehicle classes (MCWG, LMV, Transport) online with DL number and DOB.',
    category: 'Driving Licence',
    keywords:
      'how to check driving licence validity India, driving licence check online, LMV MCWG TRANS DL classes, ड्राइविंग लाइसेंस चेक',
    featuredImage: '/images/vahanjankari-dl-verification.jpg',
    featuredImageAlt: 'Checking Indian Driving Licence validity and vehicle classes online',
    author: 'VahanJankari Editorial Desk',
    readingTimeMinutes: 5,
    status: 'published',
    publishedAtIso: '2026-12-06T09:00:00.000Z',
    updatedAtIso: '2026-12-14T09:00:00.000Z',
    faqs: [
      {
        question: 'What is the difference between Non-Transport (NT) and Transport (TR) DL validity?',
        answer:
          'Non-Transport validity covers private motorcycles and private passenger cars (MCWG, LMV), while Transport validity covers commercial taxis, goods carriers, and passenger buses with shorter renewal intervals.',
      },
      {
        question: 'What does MCWG and LMV mean on an Indian Driving Licence?',
        answer:
          'MCWG stands for Motorcycle With Gear and LMV stands for Light Motor Vehicle (private cars, jeeps, and light utility vehicles).',
      },
    ],
    content: `## Why Checking Driving Licence Validity Is Essential
Driving with an expired or suspended licence can invalidate motor insurance claims and trigger penalties under the Motor Vehicles Act. Fleet operators, logistics businesses, families hiring a chauffeur, and individual drivers should verify DL validity periodically.

## Non-Transport (NT) vs Transport (TR) Validity Dates
Indian Driving Licences can carry two separate validity periods:
- Non-Transport (NT) Validity: Applies to private motorcycles and private passenger cars (MCWG, MCWOG, LMV). Renewal milestones depend on the holder's age under Motor Vehicles Rules.
- Transport (TR) Validity: Applies to commercial taxis, goods carriers, buses, and hazardous cargo vehicles, carrying shorter renewal cycles and periodic medical fitness checks.

## Common Indian Driving Licence Class Codes (COV)
- MCWOG: Motorcycle Without Gear (scooters and gearless two-wheelers)
- MCWG: Motorcycle With Gear (standard geared motorcycles)
- LMV: Light Motor Vehicle (private cars, jeeps, small vans)
- TRANS / LMV-TR / HMV: Commercial transport and heavy goods or passenger vehicles

## Verify Online Before Hiring or Renewing
Use the VahanJankari Driving Licence Check tool with the DL number and Date of Birth to inspect active status, issuing RTO, and authorised vehicle classes in seconds.`,
  },
  {
    articleId: 'POST-RTO-CODES-INDIA',
    slug: 'how-to-find-rto-codes-in-india-state-wise',
    title: 'How to Find RTO Codes in India (State-Wise Number Plate Directory Guide)',
    description:
      'Find any Indian state and district RTO code quickly. Understand MH, DL, KA, UP, HR, GJ, TN, WB, RJ, BR, and BH series prefixes and how RTO numbers work.',
    category: 'RTO Codes',
    keywords:
      'how to find RTO codes in India, RTO code list India, state wise RTO codes, आरटीओ कोड लिस्ट भारत',
    featuredImage: '/images/vahanjankari-hero-indian-highway.jpg',
    featuredImageAlt: 'Indian highway representing state-wise RTO registration codes across India',
    author: 'VahanJankari Editorial Desk',
    readingTimeMinutes: 5,
    status: 'published',
    publishedAtIso: '2026-12-05T09:00:00.000Z',
    updatedAtIso: '2026-12-14T09:00:00.000Z',
    faqs: [
      {
        question: 'How do I identify which city registered a vehicle from its number plate?',
        answer:
          'Read the first two letters for the State or Union Territory (e.g., MH for Maharashtra, KA for Karnataka) and the next two digits for the district RTO office (e.g., MH12 for Pune, KA01 for Bengaluru Central).',
      },
      {
        question: 'Does a Bharat Series (BH) plate belong to a specific RTO code?',
        answer:
          'No. BH-series plates start with the two-digit registration year followed by BH (such as 22BH4821AA) and are valid across India without state re-registration.',
      },
    ],
    content: `## How Indian State & District RTO Codes Work
Every standard Indian vehicle registration number begins with a two-letter state or union territory code followed by a two-digit district Regional Transport Office (RTO) or Regional Transport Authority (RTA) code. For example, in MH12DE1433, "MH" indicates Maharashtra and "12" identifies the Pune RTO.

## Major Indian State RTO Prefixes at a Glance
- Maharashtra (MH): MH-01 Mumbai South, MH-02 Mumbai West, MH-03 Mumbai East, MH-12 Pune, MH-14 Pimpri-Chinchwad, MH-31 Nagpur
- Delhi (DL): DL-01 North, DL-02 New Delhi, DL-03 South, DL-04 West, DL-08 North West, DL-10 West Delhi
- Karnataka (KA): KA-01 Bengaluru Central, KA-03 Bengaluru East, KA-05 Bengaluru South, KA-51 Electronics City
- Uttar Pradesh (UP): UP-14 Ghaziabad, UP-16 Noida, UP-32 Lucknow, UP-70 Prayagraj, UP-80 Agra
- Haryana (HR): HR-26 Gurugram, HR-51 Faridabad, HR-01 Ambala
- Gujarat (GJ): GJ-01 Ahmedabad, GJ-05 Surat, GJ-06 Vadodara, GJ-03 Rajkot
- Tamil Nadu (TN): TN-01 Chennai Central, TN-07 Chennai South, TN-38 Coimbatore North
- Bihar (BR): BR-01 Patna, BR-02 Gaya, BR-06 Muzaffarpur, BR-24 Rohtas

## Checking the Exact RTO for Any Vehicle
Visit our searchable RTO Code List India page to filter by city or prefix, or run a free Vehicle Check lookup to confirm the exact registering authority linked to any registration number.`,
  },
  {
    articleId: 'POST-REG-NUMBER-BH',
    slug: 'bharat-series-bh-number-plate-rules-eligibility-india',
    title: 'How to Understand Indian Vehicle Registration Numbers & BH Series Plates',
    description:
      'Decode all four parts of an Indian vehicle registration number, Bharat Series (BH) plate format, and colour-coded number plates for private, commercial, and EV vehicles.',
    category: 'Vehicle Registration',
    keywords:
      'how to understand vehicle registration numbers India, BH series number plate rules, Indian number plate format, वाहन रजिस्ट्रेशन नंबर का मतलब',
    featuredImage: '/images/vahanjankari-hero-indian-highway.jpg',
    featuredImageAlt: 'Understanding Indian vehicle registration number format and BH series plates',
    author: 'VahanJankari Editorial Desk',
    readingTimeMinutes: 5,
    status: 'published',
    publishedAtIso: '2026-12-04T09:00:00.000Z',
    updatedAtIso: '2026-12-14T09:00:00.000Z',
    faqs: [
      {
        question: 'Who is eligible for a Bharat Series (BH) registration plate in India?',
        answer:
          'Defence personnel, Central and State Government employees, PSU staff, and private-sector employees whose companies have offices in four or more Indian states or union territories are eligible.',
      },
      {
        question: 'What does a green number plate mean in India?',
        answer:
          'Green number plates identify battery electric vehicles (EVs)—white lettering for private EVs and yellow lettering for commercial EVs.',
      },
    ],
    content: `## The 4 Parts of a Standard Indian Registration Number
Take a typical plate such as DL3CAB1234:
- State / UT Code (DL): Two letters identifying the state or union territory.
- District RTO Code (03 or 3): Two digits pointing to the specific Regional Transport Office.
- Series Letters (CAB): One to three alphabetic characters assigned sequentially by the RTO.
- Unique 4-Digit Number (1234): A unique number from 0001 to 9999 within that series.

## Bharat Series (BH) Registration Format
Introduced for transferable government employees and eligible multi-state corporate staff, a BH plate follows YY BH #### XX (for example 22BH4821AA):
- First 2 digits (22): Year of first registration.
- BH: Bharat Series national identifier.
- 4 digits (4821): Randomised unique number.
- Last 2 letters (AA): Alphabetic series letters.

## What Indian Number Plate Colours Mean
- White background with black letters: Private non-commercial vehicle.
- Yellow background with black letters: Commercial passenger or goods transport vehicle.
- Green background with white letters: Private electric vehicle (EV).
- Green background with yellow letters: Commercial electric vehicle.
- Black background with yellow letters: Self-drive rental vehicle.

## Verify Any Plate Online
You can check vehicle details by registration number for both standard state plates and BH-series vehicles directly on VahanJankari.`,
  },
  {
    articleId: 'POST-RC-VS-DL',
    slug: 'difference-between-rc-and-driving-licence-india',
    title: 'Difference Between RC and Driving Licence in India (Complete Comparison)',
    description:
      'Understand the exact difference between a Vehicle Registration Certificate (RC) and Driving Licence (DL) in India, validity rules, required inputs, and online checks.',
    category: 'RTO Guides',
    keywords:
      'difference between RC and driving licence India, RC vs DL meaning India, RC और ड्राइविंग लाइसेंस में अंतर, vehicle documents India',
    featuredImage: '/images/vahanjankari-dl-verification.jpg',
    featuredImageAlt: 'Comparison of Indian Registration Certificate RC and Driving Licence DL documents',
    author: 'VahanJankari Editorial Desk',
    readingTimeMinutes: 4,
    status: 'published',
    publishedAtIso: '2026-12-03T09:00:00.000Z',
    updatedAtIso: '2026-12-14T09:00:00.000Z',
    faqs: [
      {
        question: 'Can a Registration Certificate (RC) be transferred to another person?',
        answer:
          'Yes. When a vehicle is sold, the RC is transferred to the buyer at the RTO using Form 29 and Form 30. A Driving Licence, however, belongs to an individual and can never be transferred.',
      },
      {
        question: 'Do I need Date of Birth to check a vehicle RC?',
        answer:
          'No. Checking a vehicle RC requires only the vehicle registration number, whereas checking a Driving Licence requires both the DL number and Date of Birth.',
      },
    ],
    content: `## RC vs Driving Licence: The Core Difference
While both documents are issued by Regional Transport Offices (RTOs) under India's Motor Vehicles Act, they certify two completely different things:
- Registration Certificate (RC) belongs to the vehicle. It proves that a specific car, bike, or commercial vehicle is legally registered and records its specifications, fuel type, RTO office, hypothecation, and fitness validity.
- Driving Licence (DL) belongs to the person. It certifies that an individual is legally qualified and authorised to drive specific vehicle classes (such as MCWG, LMV, or Transport) on Indian public roads.

## Key Differences at a Glance
- Linked Entity: RC is tied to one vehicle registration number; DL is tied to one individual driver.
- Transferability: An RC can be transferred to a new buyer when a vehicle is sold; a Driving Licence is strictly non-transferable.
- Required Inputs for Online Verification: RC verification requires only the vehicle registration number; DL verification requires both the Driving Licence number and the holder's Date of Birth.
- Validity Rules: Private RCs are generally valid for 15 years initially (subject to regional rules), while Non-Transport DLs are renewed based on age milestones and Transport DLs require more frequent renewals.

## When Should You Verify Both?
When hiring a driver or inspecting a pre-owned fleet vehicle, verifying both the vehicle's RC status and the driver's DL validity ensures complete compliance. Use VahanJankari's Vehicle Check and Driving Licence Check tools to preview both records online.`,
  },
];

export function normalizeSeoPath(rawPath: string): string {
  let clean = (rawPath || '/').split('?')[0].split('#')[0].trim();
  for (let i = 0; i < 3; i++) {
    const unprefixed = clean.replace(/^\/+(?=https?:\/\/)/i, '');
    if (!/^https?:\/\//i.test(unprefixed)) break;
    try {
      const parsed = new URL(unprefixed);
      clean = parsed.pathname || '/';
    } catch {
      return '/';
    }
  }
  if (!clean || clean === '/') return '/';
  const normalized = clean.startsWith('/') ? clean.replace(/\/+$/, '') : `/${clean.replace(/\/+$/, '')}`;
  return normalized || '/';
}

export function isPrivateRoute(pathname: string): boolean {
  const normalized = normalizeSeoPath(pathname);
  return PRIVATE_NOINDEX_PREFIXES.some(
    (prefix) => normalized === prefix || normalized.startsWith(`${prefix}/`),
  );
}

export function getCanonicalOrigin(siteUrlOverride?: string): string {
  const candidate = (siteUrlOverride || '').trim().replace(/\/+$/, '');
  if (candidate && /^https?:\/\//i.test(candidate)) {
    return candidate;
  }
  return PRIMARY_CANONICAL_ORIGIN;
}

export function resolveAbsoluteUrl(origin: string, assetPath: string): string {
  if (!assetPath) return `${origin.replace(/\/+$/, '')}${DEFAULT_OG_IMAGE}`;
  if (/^https?:\/\//i.test(assetPath)) return assetPath;
  const normalizedOrigin = origin.replace(/\/+$/, '');
  const normalizedAsset = assetPath.startsWith('/') ? assetPath : `/${assetPath}`;
  return `${normalizedOrigin}${normalizedAsset}`;
}

export function getDefaultSeoPageByKey(pageKey: string): SeoPageConfig | undefined {
  return DEFAULT_SEO_PAGES.find((p) => p.pageKey === pageKey);
}

export function getDefaultSeoPageByPath(pathname: string): SeoPageConfig | undefined {
  const normalized = normalizeSeoPath(pathname);
  return DEFAULT_SEO_PAGES.find((p) => normalizeSeoPath(p.path) === normalized);
}

export function buildOrganizationSchema(
  origin: string,
  siteName = 'VahanJankari',
): Record<string, unknown> {
  const siteUrl = getCanonicalOrigin(origin);
  return {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    '@id': `${siteUrl}/#organization`,
    name: `${siteName} Information Services`,
    alternateName: siteName,
    url: `${siteUrl}/`,
    logo: {
      '@type': 'ImageObject',
      url: resolveAbsoluteUrl(siteUrl, DEFAULT_LOGO_IMAGE),
      width: 512,
      height: 512,
    },
    email: 'support.vahanjankari@gmail.com',
    telephone: '+91 91101 79556',
    areaServed: {
      '@type': 'Country',
      name: 'India',
    },
    contactPoint: [
      {
        '@type': 'ContactPoint',
        contactType: 'customer support',
        telephone: '+91 91101 79556',
        email: 'support.vahanjankari@gmail.com',
        areaServed: 'IN',
        availableLanguage: ['English', 'Hindi'],
      },
    ],
  };
}

export function buildWebSiteSchema(
  origin: string,
  siteName = 'VahanJankari',
): Record<string, unknown> {
  const siteUrl = getCanonicalOrigin(origin);
  return {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    '@id': `${siteUrl}/#website`,
    url: `${siteUrl}/`,
    name: siteName,
    description:
      'Check Indian vehicle RC details, registration status, RTO codes, and driving licence validity online with free masked previews and downloadable PDF summaries.',
    inLanguage: ['en-IN', 'hi-IN'],
    publisher: {
      '@id': `${siteUrl}/#organization`,
    },
  };
}

export function buildWebApplicationSchema(
  origin: string,
  siteName = 'VahanJankari',
): Record<string, unknown> {
  const siteUrl = getCanonicalOrigin(origin);
  return {
    '@context': 'https://schema.org',
    '@type': 'WebApplication',
    name: `${siteName} RC & Driving Licence Verification Portal`,
    url: `${siteUrl}/`,
    applicationCategory: 'UtilitiesApplication',
    operatingSystem: 'Web',
    inLanguage: ['en-IN', 'hi-IN'],
    areaServed: 'IN',
    offers: {
      '@type': 'Offer',
      price: '0',
      priceCurrency: 'INR',
      description: 'Free masked RC and Driving Licence preview lookup',
    },
  };
}

export function buildWebPageSchema(
  origin: string,
  page: { path: string; title: string; description: string },
): Record<string, unknown> {
  const siteUrl = getCanonicalOrigin(origin);
  const normalizedPath = normalizeSeoPath(page.path);
  const fullUrl = normalizedPath === '/' ? `${siteUrl}/` : `${siteUrl}${normalizedPath}`;
  return {
    '@context': 'https://schema.org',
    '@type': 'WebPage',
    '@id': `${fullUrl}#webpage`,
    url: fullUrl,
    name: page.title,
    description: page.description,
    inLanguage: 'en-IN',
    isPartOf: {
      '@id': `${siteUrl}/#website`,
    },
  };
}

export function buildBreadcrumbSchema(
  origin: string,
  items: Array<{ name: string; path: string }>,
): Record<string, unknown> {
  const siteUrl = getCanonicalOrigin(origin);
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map((item, idx) => {
      const norm = normalizeSeoPath(item.path);
      return {
        '@type': 'ListItem',
        position: idx + 1,
        name: item.name,
        item: norm === '/' ? `${siteUrl}/` : `${siteUrl}${norm}`,
      };
    }),
  };
}

export function buildFaqSchema(
  faqs: Array<{ question: string; answer: string }>,
): Record<string, unknown> {
  return {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: faqs.map((faq) => ({
      '@type': 'Question',
      name: faq.question,
      acceptedAnswer: {
        '@type': 'Answer',
        text: faq.answer,
      },
    })),
  };
}

export function buildArticleSchema(
  origin: string,
  article: BlogArticleRecord,
  siteName = 'VahanJankari',
): Record<string, unknown> {
  const siteUrl = getCanonicalOrigin(origin);
  const articleUrl = `${siteUrl}/blog/${article.slug}`;
  const imageUrl = resolveAbsoluteUrl(siteUrl, article.featuredImage || DEFAULT_OG_IMAGE);
  const logoUrl = resolveAbsoluteUrl(siteUrl, DEFAULT_LOGO_IMAGE);

  return {
    '@context': 'https://schema.org',
    '@type': 'BlogPosting',
    mainEntityOfPage: {
      '@type': 'WebPage',
      '@id': articleUrl,
    },
    headline: article.title,
    description: article.description,
    image: [imageUrl],
    inLanguage: 'en-IN',
    author: {
      '@type': 'Organization',
      name: article.author || `${siteName} Editorial Desk`,
      url: `${siteUrl}/`,
    },
    publisher: {
      '@type': 'Organization',
      name: siteName,
      url: `${siteUrl}/`,
      logo: {
        '@type': 'ImageObject',
        url: logoUrl,
        width: 512,
        height: 512,
      },
    },
    datePublished: article.publishedAtIso,
    dateModified: article.updatedAtIso || article.publishedAtIso,
    keywords: article.keywords,
    articleSection: article.category,
  };
}
