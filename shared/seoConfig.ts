export interface SeoPageConfig {
  pageKey: string;
  path: string;
  title: string;
  description: string;
  keywords: string;
  canonicalPath: string;
  ogImage: string;
  indexable: boolean;
  priority: string;
  changefreq: 'daily' | 'weekly' | 'monthly';
  pageType: 'website' | 'article' | 'guide' | 'tool' | 'legal' | 'private';
}

export interface SeoGlobalSettings {
  siteName: string;
  defaultOgImage: string;
  siteUrlOverride: string;
  googleSiteVerification: string;
  googleAnalyticsId: string;
  updatedBy: string;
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

export const DEFAULT_SITE_NAME = 'VahanJankari';
export const DEFAULT_OG_IMAGE = '/src/assets/images/hero_indian_highway_mobility_1796488621945.jpg';

export const DEFAULT_SEO_GLOBAL_SETTINGS: SeoGlobalSettings = {
  siteName: DEFAULT_SITE_NAME,
  defaultOgImage: DEFAULT_OG_IMAGE,
  siteUrlOverride: '',
  googleSiteVerification: '',
  googleAnalyticsId: '',
  updatedBy: 'system',
};

export const PRIVATE_NOINDEX_PREFIXES = ['/admin', '/dashboard', '/payment', '/api', '/login'];

export const DEFAULT_SEO_PAGES: SeoPageConfig[] = [
  {
    pageKey: 'home',
    path: '/',
    title: 'VahanJankari — RC Verification & Driving Licence Check India',
    description:
      'Check Indian vehicle RC registration details and Driving Licence status online with instant free masked previews and downloadable PDF reports at VahanJankari.',
    keywords:
      'VahanJankari, RC verification online, driving licence verification India, vehicle information by number, RTO check India',
    canonicalPath: '/',
    ogImage: DEFAULT_OG_IMAGE,
    indexable: true,
    priority: '1.0',
    changefreq: 'daily',
    pageType: 'website',
  },
  {
    pageKey: 'vehicle-check',
    path: '/vehicle-check',
    title: 'RC Download & Vehicle Registration Check Online | VahanJankari',
    description:
      'Enter any Indian vehicle registration or Bharat Series (BH) number to view an instant free RC preview and unlock a complete downloadable RC PDF report.',
    keywords:
      'RC download online, vehicle registration check, RC details by vehicle number, BH series RC check, Indian RTO vehicle lookup',
    canonicalPath: '/vehicle-check',
    ogImage: '/src/assets/images/card_vehicle_rc_inspection_1796488622675.jpg',
    indexable: true,
    priority: '0.95',
    changefreq: 'daily',
    pageType: 'tool',
  },
  {
    pageKey: 'driving-licence',
    path: '/driving-licence',
    title: 'DL Download & Driving Licence Check Online | VahanJankari',
    description:
      'Verify Indian Driving Licence validity, authorised vehicle classes (COV), issuing RTO, and licence status online using DL number and date of birth.',
    keywords:
      'DL download online, driving licence check India, verify DL number and DOB, Sarathi DL status, Indian driving licence PDF',
    canonicalPath: '/driving-licence',
    ogImage: '/src/assets/images/card_driving_licence_desk_1796488623626.jpg',
    indexable: true,
    priority: '0.95',
    changefreq: 'daily',
    pageType: 'tool',
  },
  {
    pageKey: 'echallan',
    path: '/echallan',
    title: 'eChallan Check Online India — Traffic Challan Status & PDF | VahanJankari',
    description:
      'Check pending Indian traffic eChallans by vehicle registration number with an instant masked preview and unlock full challan details and PDF for ₹5.',
    keywords:
      'eChallan check online, traffic challan status by vehicle number, pending challan India, vehicle challan PDF, VahanJankari eChallan',
    canonicalPath: '/echallan',
    ogImage: '/src/assets/images/card_vehicle_rc_inspection_1796488622675.jpg',
    indexable: true,
    priority: '0.95',
    changefreq: 'daily',
    pageType: 'tool',
  },
  {
    pageKey: 'fastag',
    path: '/fastag',
    title: 'FASTag Status Check Online India — Tag Bank & NPCI Details | VahanJankari',
    description:
      'Verify Indian vehicle FASTag status, issuer bank, vehicle class, and KYC details online by vehicle number for ₹5 on VahanJankari.',
    keywords:
      'FASTag check online, FASTag status by vehicle number, FASTag issuer bank check, NPCI FASTag verification India, VahanJankari FASTag',
    canonicalPath: '/fastag',
    ogImage: DEFAULT_OG_IMAGE,
    indexable: true,
    priority: '0.95',
    changefreq: 'daily',
    pageType: 'tool',
  },
  {
    pageKey: 'rc-verification-online',
    path: '/rc-verification-online',
    title: 'RC Verification Online India — Check Vehicle RC Status & PDF',
    description:
      'Complete guide and online tool for RC verification in India. Check vehicle make, model, fuel type, RTO office, insurance, PUC, fitness, and RC PDF report.',
    keywords:
      'RC verification online, online RC check India, vehicle RC status, verify registration certificate, used car RC verification',
    canonicalPath: '/rc-verification-online',
    ogImage: '/src/assets/images/card_vehicle_rc_inspection_1796488622675.jpg',
    indexable: true,
    priority: '0.9',
    changefreq: 'weekly',
    pageType: 'guide',
  },
  {
    pageKey: 'driving-licence-verification',
    path: '/driving-licence-verification',
    title: 'Driving Licence Verification Online India — Check DL Validity',
    description:
      'Verify Indian Driving Licence authenticity, transport and non-transport validity dates, COV vehicle categories, and issuing RTO online with VahanJankari.',
    keywords:
      'driving licence verification, DL verification India, check driving licence online, verify driver licence validity, COV vehicle classes',
    canonicalPath: '/driving-licence-verification',
    ogImage: '/src/assets/images/card_driving_licence_desk_1796488623626.jpg',
    indexable: true,
    priority: '0.9',
    changefreq: 'weekly',
    pageType: 'guide',
  },
  {
    pageKey: 'vehicle-information',
    path: '/vehicle-information',
    title: 'Vehicle Information by Registration Number India | VahanJankari',
    description:
      'Look up Indian vehicle information by registration number including manufacturer, model, registration year, fuel norms, insurance status, PUC, and RTO details.',
    keywords:
      'vehicle information India, car details by number plate, bike registration details, vehicle info check, Vahan vehicle details',
    canonicalPath: '/vehicle-information',
    ogImage: DEFAULT_OG_IMAGE,
    indexable: true,
    priority: '0.9',
    changefreq: 'weekly',
    pageType: 'guide',
  },
  {
    pageKey: 'rto-code-list-india',
    path: '/rto-code-list-india',
    title: 'RTO Code List India (State-Wise Vehicle Registration Codes)',
    description:
      'Searchable Indian state-wise RTO code list covering MH, DL, UP, BR, KA, TN, GJ, RJ, WB, TS, HR, PB, MP and Bharat Series (BH) registration prefixes.',
    keywords:
      'RTO code list India, Indian vehicle state codes, RTO number lookup, DL MH BR UP KA RTO codes, BH series code',
    canonicalPath: '/rto-code-list-india',
    ogImage: DEFAULT_OG_IMAGE,
    indexable: true,
    priority: '0.9',
    changefreq: 'weekly',
    pageType: 'guide',
  },
  {
    pageKey: 'rc-status-check-guide',
    path: '/rc-status-check-guide',
    title: 'RC Status Check Guide India — Step-by-Step Verification Help',
    description:
      'Step-by-step guide to checking vehicle RC status, understanding active vs expired fitness, hypothecation checks, and downloading verified RC reports.',
    keywords:
      'RC status check guide, how to check RC status online, vehicle RC verification steps, hypothecation status check, RC active check',
    canonicalPath: '/rc-status-check-guide',
    ogImage: '/src/assets/images/card_vehicle_rc_inspection_1796488622675.jpg',
    indexable: true,
    priority: '0.85',
    changefreq: 'weekly',
    pageType: 'guide',
  },
  {
    pageKey: 'dl-status-check-guide',
    path: '/dl-status-check-guide',
    title: 'DL Status Check Guide India — How to Check Driving Licence',
    description:
      'Learn how to check Indian Driving Licence status using your DL number and date of birth, understand COV categories, and verify transport validity dates.',
    keywords:
      'DL status check guide, how to verify driving licence India, DL number format India, check DL validity online, Sarathi guide',
    canonicalPath: '/dl-status-check-guide',
    ogImage: '/src/assets/images/card_driving_licence_desk_1796488623626.jpg',
    indexable: true,
    priority: '0.85',
    changefreq: 'weekly',
    pageType: 'guide',
  },
  {
    pageKey: 'vehicle-registration-information',
    path: '/vehicle-registration-information',
    title: 'Vehicle Registration Information India — RC Rules & Format',
    description:
      'Understand Indian vehicle registration number formats, state RTO codes, Bharat Series (BH) plates, road tax, fitness validity, and RC verification essentials.',
    keywords:
      'vehicle registration information, Indian number plate format, RC registration rules India, road tax and fitness validity, vehicle registration guide',
    canonicalPath: '/vehicle-registration-information',
    ogImage: DEFAULT_OG_IMAGE,
    indexable: true,
    priority: '0.85',
    changefreq: 'weekly',
    pageType: 'guide',
  },
  {
    pageKey: 'blog',
    path: '/blog',
    title: 'VahanJankari Blog — RC, Driving Licence & Indian RTO Guides',
    description:
      'Practical guides on Indian vehicle RC verification, used car checks, Driving Licence renewal rules, Bharat Series (BH) plates, insurance, and PUC compliance.',
    keywords:
      'VahanJankari blog, Indian RTO guides, RC verification tips, driving licence rules India, vehicle compliance guides',
    canonicalPath: '/blog',
    ogImage: DEFAULT_OG_IMAGE,
    indexable: true,
    priority: '0.85',
    changefreq: 'weekly',
    pageType: 'website',
  },
  {
    pageKey: 'legal-disclaimer',
    path: '/legal/disclaimer',
    title: 'Third-Party Disclaimer | VahanJankari Verification Portal',
    description:
      'Read VahanJankari third-party disclaimer clarifying independent informational vehicle RC and Driving Licence report services.',
    keywords: 'VahanJankari disclaimer, third-party vehicle report notice',
    canonicalPath: '/legal/disclaimer',
    ogImage: DEFAULT_OG_IMAGE,
    indexable: true,
    priority: '0.3',
    changefreq: 'monthly',
    pageType: 'legal',
  },
  {
    pageKey: 'legal-privacy',
    path: '/legal/privacy',
    title: 'Privacy & Data Retention Policy | VahanJankari',
    description:
      'Learn how VahanJankari protects user accounts, masks sensitive vehicle and licence fields, and isolates private report orders from search engines.',
    keywords: 'VahanJankari privacy policy, vehicle data privacy India',
    canonicalPath: '/legal/privacy',
    ogImage: DEFAULT_OG_IMAGE,
    indexable: true,
    priority: '0.3',
    changefreq: 'monthly',
    pageType: 'legal',
  },
  {
    pageKey: 'legal-terms',
    path: '/legal/terms',
    title: 'Terms of Service | VahanJankari Verification Portal',
    description:
      'Review VahanJankari terms of service covering lawful RC and Driving Licence lookup usage, report pricing, and verification policies.',
    keywords: 'VahanJankari terms of service, RC check terms',
    canonicalPath: '/legal/terms',
    ogImage: DEFAULT_OG_IMAGE,
    indexable: true,
    priority: '0.3',
    changefreq: 'monthly',
    pageType: 'legal',
  },
  {
    pageKey: 'legal-refund',
    path: '/legal/refund',
    title: 'Refund & UPI UTR Verification Policy | VahanJankari',
    description:
      'Understand VahanJankari manual UPI QR verification, duplicate payment protection, and refund eligibility for RC and DL PDF reports.',
    keywords: 'VahanJankari refund policy, UPI UTR verification policy',
    canonicalPath: '/legal/refund',
    ogImage: DEFAULT_OG_IMAGE,
    indexable: true,
    priority: '0.3',
    changefreq: 'monthly',
    pageType: 'legal',
  },
  // Strictly private routes — NEVER indexable
  {
    pageKey: 'dashboard',
    path: '/dashboard',
    title: 'Customer Dashboard | VahanJankari',
    description: 'Private VahanJankari customer dashboard for orders, UTR status, and unlocked PDF reports.',
    keywords: '',
    canonicalPath: '/dashboard',
    ogImage: DEFAULT_OG_IMAGE,
    indexable: false,
    priority: '0.0',
    changefreq: 'monthly',
    pageType: 'private',
  },
  {
    pageKey: 'admin',
    path: '/admin',
    title: 'Admin Console | VahanJankari',
    description: 'Private VahanJankari administrative operations console.',
    keywords: '',
    canonicalPath: '/admin',
    ogImage: DEFAULT_OG_IMAGE,
    indexable: false,
    priority: '0.0',
    changefreq: 'monthly',
    pageType: 'private',
  },
  {
    pageKey: 'payment',
    path: '/payment',
    title: 'Order Verification | VahanJankari',
    description: 'Private VahanJankari UPI payment and unlocked report order page.',
    keywords: '',
    canonicalPath: '/payment',
    ogImage: DEFAULT_OG_IMAGE,
    indexable: false,
    priority: '0.0',
    changefreq: 'monthly',
    pageType: 'private',
  },
];

export const DEFAULT_BLOG_ARTICLES: BlogArticleRecord[] = [
  {
    articleId: 'seed-used-car-rc-verification',
    slug: 'how-to-verify-rc-before-buying-used-car-india',
    title: 'How to Verify Vehicle RC Details Before Buying a Used Car in India',
    description:
      'A practical pre-purchase checklist for verifying vehicle RC registration status, hypothecation, chassis match, insurance validity, and ownership count in India.',
    keywords:
      'used car RC verification India, check hypothecation before buying car, RC owner serial number, chassis number match',
    category: 'RC Verification',
    author: 'VahanJankari Editorial Desk',
    featuredImage: '/src/assets/images/card_vehicle_rc_inspection_1796488622675.jpg',
    featuredImageAlt: 'Vehicle Registration Certificate inspection before buying a used car in India',
    readingTimeMinutes: 5,
    status: 'published',
    publishedAtIso: '2026-11-18T09:00:00.000Z',
    updatedAtIso: '2026-12-01T09:00:00.000Z',
    content: `Buying a pre-owned car or two-wheeler in India without checking its Registration Certificate (RC) history can expose you to unpaid bank loans, mismatched engine numbers, or expired fitness records. Before paying any token advance, run a quick online RC verification and cross-check every physical detail on the vehicle.

## 1. Confirm Registration Status & Issuing RTO
Check whether the RC status is ACTIVE and verify that the registered RTO matches the seller's documentation. Vehicles registered in another state may require a No Objection Certificate (NOC) and state road tax re-registration if moved permanently.

## 2. Inspect Ownership Serial Number
The ownership serial count shows whether the vehicle is first-owner, second-owner, or higher. Resale value and maintenance expectations change sharply between a 1st-owner car and a 3rd-owner vehicle, so confirm the serial count directly in the RC report rather than relying on verbal claims.

## 3. Check Hypothecation (Financier) Status
If the previous owner bought the vehicle on an auto loan, the financier name appears under hypothecation. Never complete full payment until the seller provides a valid Bank NOC (Form 35) or confirms hypothecation termination has already been updated on the RC record.

## 4. Match Chassis and Engine Numbers Physically
Compare the chassis number stamped on the vehicle's firewall or B-pillar and the engine number on the block against the unlocked RC report. Even a single digit mismatch is a serious red flag.

## 5. Verify Insurance, PUC & Fitness Validity
Confirm active third-party or comprehensive motor insurance, Pollution Under Control (PUC) status, and fitness validity—especially for vehicles older than 15 years (or 10 years for diesel vehicles in NCR). You can start with a free masked RC preview on VahanJankari and unlock the complete PDF summary whenever you need full compliance dates.`,
    faqs: [
      {
        question: 'Can I check if a used car still has an active bank loan on its RC?',
        answer:
          'Yes. Checking the financier / hypothecation field in a complete RC verification report shows whether a bank or NBFC lien is currently recorded against the vehicle.',
      },
      {
        question: 'Why should I match the physical chassis number with the RC report?',
        answer:
          'Matching the physical chassis and engine numbers stamped on the vehicle against the RC record ensures the vehicle identity has not been altered or cloned.',
      },
    ],
  },
  {
    articleId: 'seed-bh-series-plate-guide',
    slug: 'bharat-series-bh-number-plate-rules-eligibility-india',
    title: 'Bharat Series (BH) Number Plate: Format, Eligibility & RC Check Guide',
    description:
      'Everything Indian motorists need to know about Bharat Series (BH) vehicle registration numbers, format breakdown (YY BH #### XX), eligibility, and RC verification.',
    keywords:
      'Bharat Series BH number plate, BH registration format India, BH RC verification, BH series eligibility',
    category: 'RTO & Registration',
    author: 'VahanJankari Editorial Desk',
    featuredImage: '/src/assets/images/hero_indian_highway_mobility_1796488621945.jpg',
    featuredImageAlt: 'Indian expressway vehicles carrying standard state and Bharat Series registration plates',
    readingTimeMinutes: 4,
    status: 'published',
    publishedAtIso: '2026-11-22T09:00:00.000Z',
    updatedAtIso: '2026-12-01T09:00:00.000Z',
    content: `Introduced by the Ministry of Road Transport and Highways (MoRTH), the Bharat Series (BH) registration mark allows eligible vehicle owners to relocate across Indian states without applying for re-registration and a fresh state number plate.

## Understanding the BH Registration Number Format
A Bharat Series number follows the pattern YY BH #### XX (for example, 22BH4821AA):
- YY: Last two digits of the year of first registration (e.g., 22 for 2022, 24 for 2024).
- BH: Code denoting Bharat Series.
- ####: Four-digit random numeric sequence from 0001 to 9999.
- XX: One or two alphabetic letters (excluding I and O to avoid visual confusion).

## Who Is Eligible for a BH Number Plate?
Eligibility generally covers Defence personnel, Central and State Government employees, Public Sector Undertaking (PSU) staff, and private-sector employees whose organisations maintain offices in four or more Indian states or Union Territories (verified via Form 60).

## Road Tax Structure for BH Vehicles
Unlike conventional state registrations that collect 15 years of lump-sum road tax upfront, BH-series road tax is paid in two-year blocks (or multiples of two) electronically, making interstate relocation significantly simpler.

## Verifying a BH Series Vehicle Online
VahanJankari automatically validates both traditional state RTO numbers (such as DL3CAB1234 or BR24AE5008) and Bharat Series numbers (such as 22BH4821AA) during RC verification so you can inspect registration status, manufacturer, fuel type, insurance, and full RC PDF details seamlessly.`,
    faqs: [
      {
        question: 'Does VahanJankari support Bharat Series (BH) RC verification?',
        answer:
          'Yes. Enter the BH registration number without spaces (for example 22BH4821AA) on the RC Download page to run a live lookup.',
      },
      {
        question: 'Can a BH-series vehicle be sold to a buyer who is not eligible for BH?',
        answer:
          'If transferred to a buyer who does not meet BH eligibility criteria, the vehicle must be re-registered under the buyer state RTO with applicable state road tax.',
      },
    ],
  },
  {
    articleId: 'seed-dl-validity-cov-guide',
    slug: 'check-driving-licence-validity-cov-classes-india',
    title: 'Understanding Indian Driving Licence Validity, COV Codes & Verification',
    description:
      'Learn what MCWG, LMV, TRANS, and other COV codes mean on an Indian Driving Licence, how transport vs non-transport validity works, and how to verify a DL online.',
    keywords:
      'Indian driving licence COV codes, MCWG LMV meaning, DL validity check India, transport driving licence validity',
    category: 'Driving Licence',
    author: 'VahanJankari Editorial Desk',
    featuredImage: '/src/assets/images/card_driving_licence_desk_1796488623626.jpg',
    featuredImageAlt: 'Indian Driving Licence verification desk and compliance review',
    readingTimeMinutes: 5,
    status: 'published',
    publishedAtIso: '2026-11-26T09:00:00.000Z',
    updatedAtIso: '2026-12-01T09:00:00.000Z',
    content: `Whether you are onboarding a commercial driver, hiring a personal chauffeur, or checking your own renewal deadline, reading the Class of Vehicle (COV) and validity fields on an Indian Driving Licence (DL) is essential.

## Common Indian Driving Licence COV Codes
- MCWOG / FVG: Motorcycle Without Gear (scooters and gearless mopeds).
- MCWG: Motorcycle With Gear (all two-wheelers including geared bikes).
- LMV: Light Motor Vehicle (private passenger cars, SUVs, jeeps).
- LMV-TR / TRANS: Transport / Commercial vehicle authorisation (cabs, light commercial goods carriers).
- HMV / HGMV / HPMV: Heavy Motor / Goods / Passenger Vehicles.

## Non-Transport vs Transport Validity Dates
Private (Non-Transport) licences issued in India are typically valid for 20 years or until the holder turns 40, followed by scheduled renewal slabs. Commercial (Transport) endorsements carry shorter renewal cycles (commonly 5 years, or 3 years for hazardous goods) and require periodic medical fitness certification.

## Why Both DL Number and Date of Birth Are Required
To protect licence holder privacy and confirm identity accurately against central Sarathi records, Indian DL verification always requires both the exact Driving Licence number (without spaces or hyphens) and the Date of Birth printed on the card in DD/MM/YYYY format.`,
    faqs: [
      {
        question: 'Why does DL verification fail even when the licence number is correct?',
        answer:
          'The most common cause is a Date of Birth mismatch (such as swapped day and month) or extra spaces/hyphens. Always confirm the exact DD/MM/YYYY birth date printed on the physical licence.',
      },
      {
        question: 'Does LMV cover driving a commercial taxi?',
        answer:
          'Rules depend on vehicle gross weight and state transport guidelines; for commercial fleet onboarding, always verify whether a Transport (TR/TRANS) endorsement is active on the DL record.',
      },
    ],
  },
  {
    articleId: 'seed-insurance-puc-fitness-guide',
    slug: 'how-to-check-vehicle-insurance-puc-fitness-status-online',
    title: 'How to Check Vehicle Insurance, PUC & Fitness Validity Using Your RC Number',
    description:
      'Avoid traffic e-challans in India by verifying motor insurance expiry, Pollution Under Control (PUC) validity, road tax, and fitness dates using your vehicle number.',
    keywords:
      'check vehicle insurance by RC number, PUC validity check online, vehicle fitness expiry India, avoid traffic challan India',
    category: 'Compliance & Safety',
    author: 'VahanJankari Editorial Desk',
    featuredImage: '/src/assets/images/hero_indian_highway_mobility_1796488621945.jpg',
    featuredImageAlt: 'Checking Indian vehicle insurance, PUC, and fitness validity online',
    readingTimeMinutes: 4,
    status: 'published',
    publishedAtIso: '2026-12-01T09:00:00.000Z',
    updatedAtIso: '2026-12-04T09:00:00.000Z',
    content: `Under the amended Motor Vehicles Act in India, driving with lapsed third-party motor insurance, an expired Pollution Under Control (PUC) certificate, or an expired fitness certificate can lead to steep penalties and rejected accident claims.

## 1. Motor Insurance Validity
At minimum, third-party liability insurance is mandatory for every motor vehicle on Indian roads. Checking your RC record helps you confirm the insurer name, policy number, and exact expiry date before a lapse occurs.

## 2. PUC (Pollution Under Control) Certificate
New BS-VI vehicles usually carry a 1-year PUC exemption from the date of registration, after which periodic emission testing is required every 6 to 12 months depending on the state and fuel norm.

## 3. Fitness & Road Tax Validity
Private vehicles receive an initial 15-year registration validity, after which fitness renewal (Green Tax / re-registration) is mandatory. Commercial vehicles require periodic fitness inspections every 1 to 2 years. Keeping a downloadable RC PDF report on hand makes renewal tracking straightforward.`,
    faqs: [
      {
        question: 'Can I see my insurance and PUC status in the free RC preview?',
        answer:
          'Yes. The free masked RC preview on VahanJankari displays basic registration status, vehicle make/model, RTO, and high-level insurance/PUC status, while the unlocked PDF report includes policy number and full compliance validity dates where available from the registry.',
      },
    ],
  },
];

export function normalizeSeoPath(rawPath: string): string {
  const clean = (rawPath || '/').split('?')[0].split('#')[0].trim();
  if (!clean || clean === '/') return '/';
  const withSlash = clean.startsWith('/') ? clean : `/${clean}`;
  return withSlash.replace(/\/+$/, '');
}

export function isPrivateRoute(pathname: string, search = ''): boolean {
  const cleanPath = normalizeSeoPath(pathname).toLowerCase();
  if (PRIVATE_NOINDEX_PREFIXES.some((prefix) => cleanPath === prefix || cleanPath.startsWith(`${prefix}/`))) {
    return true;
  }
  // Never index parameterised citizen lookup URLs (e.g. /vehicle-check?reg=BR24AE5008)
  if (
    (cleanPath === '/vehicle-check' ||
      cleanPath === '/driving-licence' ||
      cleanPath === '/echallan' ||
      cleanPath === '/fastag') &&
    search.trim().length > 1
  ) {
    return true;
  }
  return false;
}

export function getDefaultSeoForPath(pathname: string): SeoPageConfig {
  const clean = normalizeSeoPath(pathname);
  const direct = DEFAULT_SEO_PAGES.find((p) => p.path === clean);
  if (direct) return direct;

  if (clean.startsWith('/payment/')) {
    return DEFAULT_SEO_PAGES.find((p) => p.pageKey === 'payment') || DEFAULT_SEO_PAGES[0];
  }

  if (clean.startsWith('/blog/')) {
    const slug = clean.slice('/blog/'.length);
    const seedPost = DEFAULT_BLOG_ARTICLES.find((a) => a.slug === slug);
    if (seedPost) {
      return {
        pageKey: `blog-${seedPost.slug}`,
        path: clean,
        title: `${seedPost.title} | VahanJankari`,
        description: seedPost.description,
        keywords: seedPost.keywords,
        canonicalPath: clean,
        ogImage: seedPost.featuredImage || DEFAULT_OG_IMAGE,
        indexable: seedPost.status === 'published',
        priority: '0.8',
        changefreq: 'monthly',
        pageType: 'article',
      };
    }
  }

  return DEFAULT_SEO_PAGES[0];
}

export function resolveAbsoluteUrl(origin: string, pathOrUrl: string): string {
  const cleanOrigin = origin.replace(/\/+$/, '');
  const trimmed = (pathOrUrl || '').trim();
  if (!trimmed) return cleanOrigin;
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `${cleanOrigin}${trimmed.startsWith('/') ? trimmed : `/${trimmed}`}`;
}

export function safeJsonLdStringify(data: unknown): string {
  return JSON.stringify(data)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

export function buildOrganizationSchema(origin: string) {
  const base = origin.replace(/\/+$/, '');
  return {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    name: 'VahanJankari',
    url: base,
    logo: resolveAbsoluteUrl(base, DEFAULT_OG_IMAGE),
    email: 'support.vahanjankari@gmail.com',
    telephone: '+91-9110179556',
    areaServed: 'IN',
    contactPoint: [
      {
        '@type': 'ContactPoint',
        telephone: '+91-9110179556',
        email: 'support.vahanjankari@gmail.com',
        contactType: 'customer support',
        areaServed: 'IN',
        availableLanguage: ['English', 'Hindi'],
      },
    ],
  };
}

export function buildWebApplicationSchema(origin: string) {
  const base = origin.replace(/\/+$/, '');
  return {
    '@context': 'https://schema.org',
    '@type': 'WebApplication',
    name: 'VahanJankari — RC & Driving Licence Verification Portal',
    url: base,
    applicationCategory: 'UtilitiesApplication',
    operatingSystem: 'All',
    inLanguage: ['en-IN', 'hi-IN'],
    description:
      'Independent Indian Vehicle Registration (RC) and Driving Licence (DL) verification portal with free masked previews and downloadable PDF reports.',
    offers: {
      '@type': 'Offer',
      price: '40',
      priceCurrency: 'INR',
    },
  };
}

export function buildBreadcrumbSchema(
  origin: string,
  items: Array<{ name: string; path: string }>,
) {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map((item, idx) => ({
      '@type': 'ListItem',
      position: idx + 1,
      name: item.name,
      item: resolveAbsoluteUrl(origin, item.path),
    })),
  };
}

export function buildFaqSchema(faqs: Array<{ question: string; answer: string }>) {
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

export function buildArticleSchema(origin: string, article: BlogArticleRecord) {
  const articleUrl = resolveAbsoluteUrl(origin, `/blog/${article.slug}`);
  return {
    '@context': 'https://schema.org',
    '@type': 'Article',
    headline: article.title,
    description: article.description,
    image: resolveAbsoluteUrl(origin, article.featuredImage || DEFAULT_OG_IMAGE),
    author: {
      '@type': 'Organization',
      name: article.author || 'VahanJankari Editorial Desk',
    },
    publisher: {
      '@type': 'Organization',
      name: 'VahanJankari',
      logo: {
        '@type': 'ImageObject',
        url: resolveAbsoluteUrl(origin, DEFAULT_OG_IMAGE),
      },
    },
    datePublished: article.publishedAtIso,
    dateModified: article.updatedAtIso || article.publishedAtIso,
    mainEntityOfPage: {
      '@type': 'WebPage',
      '@id': articleUrl,
    },
    inLanguage: 'en-IN',
  };
}
