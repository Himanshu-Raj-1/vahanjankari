import React, { useMemo } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { SeoHead } from '../components/SeoHead';
import { Breadcrumbs } from '../components/Breadcrumbs';
import { PageTransition } from '../components/ui/MotionPrimitives';
import {
  buildBreadcrumbSchema,
  buildWebPageSchema,
  getCanonicalOrigin,
} from '../../shared/seoConfig';
import { usePortal } from '../context/PortalContext';

type InlinePart =
  | string
  | { bold: string }
  | { email: string };

interface BulletItem {
  label?: string;
  parts: InlinePart[];
}

interface LegalSection {
  heading?: string;
  paragraphs?: InlinePart[][];
  bullets?: BulletItem[];
  afterBullets?: InlinePart[][];
}

interface LegalDocConfig {
  key: 'about' | 'contact' | 'terms' | 'privacy' | 'refund' | 'disclaimer';
  title: string;
  showUpdated?: string;
  intro?: InlinePart[][];
  sections: LegalSection[];
  footerNote?: InlinePart[];
}

const SUPPORT_EMAIL = 'support.vahanjankari@gmail.com';

const LEGAL_DOCS: Record<string, LegalDocConfig> = {
  about: {
    key: 'about',
    title: 'About Us',
    showUpdated: '14 December 2026',
    sections: [
      {
        paragraphs: [
          [
            { bold: 'VahanJankari' },
            ' helps you access vehicle registration (RC) and driving licence (DL) information online in seconds, without unnecessary delays or standing in queues.',
          ],
          [
            'We source information from authorized third-party data providers and make available verification results and downloadable PDF reports through our platform. Our aim is to make accessing vehicle and driving licence information simple, convenient, and transparent.',
          ],
          [
            'VahanJankari is an independent private service. We are ',
            { bold: 'not' },
            ' affiliated with, endorsed by, or operated on behalf of the Ministry of Road Transport and Highways (MoRTH), Parivahan Sewa, the National Informatics Centre (NIC), any Regional Transport Office (RTO), or any other government department or authority.',
          ],
          ['Questions? ', { email: SUPPORT_EMAIL }],
        ],
      },
    ],
  },

  contact: {
    key: 'contact',
    title: 'Contact Us',
    showUpdated: '14 December 2026',
    intro: [
      [
        'We are happy to help with RC and DL verification orders, payments, report downloads, and other service-related issues.',
      ],
    ],
    sections: [
      {
        bullets: [
          {
            label: 'Email:',
            parts: [{ email: SUPPORT_EMAIL }],
          },
          {
            label: 'WhatsApp:',
            parts: [
              'For assistance with an existing order, open your order from your VahanJankari Dashboard and use the WhatsApp support option, if available. Please mention your order number so we can assist you faster.',
            ],
          },
          {
            label: 'Hours:',
            parts: ['Mon–Sat, 10:00 AM – 7:00 PM IST'],
          },
          {
            label: 'Address:',
            parts: ['India'],
          },
        ],
      },
      {
        heading: 'Grievance Officer',
        bullets: [
          {
            label: 'Name:',
            parts: ['VahanJankari Grievance Officer'],
          },
          {
            label: 'Email:',
            parts: [{ email: SUPPORT_EMAIL }],
          },
          {
            label: 'Address:',
            parts: ['India'],
          },
        ],
        afterBullets: [
          [
            'We acknowledge every complaint within 12 hours and aim to resolve it within one month, subject to applicable legal requirements.',
          ],
          [
            'For unresolved complaints, you may contact our Grievance Officer using the details provided above.',
          ],
        ],
      },
    ],
  },

  terms: {
    key: 'terms',
    title: 'Terms & Conditions',
    showUpdated: '14 December 2026',
    intro: [['By using VahanJankari ("we", "us", "our"), you agree to these terms.']],
    sections: [
      {
        heading: '1. Nature of Service',
        paragraphs: [
          [
            'We provide vehicle registration certificate (RC) and driving licence (DL) information and verification services through authorized third-party data providers.',
          ],
          [
            'The reports and PDF documents we deliver are informational copies for reference purposes only and are not official government-issued certificates or statutory legal documents.',
          ],
          [
            'VahanJankari is an independent private service and is not affiliated with any government department, MoRTH, Parivahan Sewa, NIC, or RTO.',
          ],
        ],
      },
      {
        heading: '2. Lawful Use',
        paragraphs: [
          [
            'You confirm that you are the owner of the information requested or have appropriate authorization, consent, and a lawful purpose to access it.',
          ],
          [
            'You must not use our services for harassment, stalking, fraud, identity theft, unauthorized surveillance, or any unlawful purpose.',
          ],
          [
            'We reserve the right to restrict or block access and report suspected misuse where appropriate.',
          ],
        ],
      },
      {
        heading: '3. Free Preview and Fair Use',
        paragraphs: [
          [
            'VahanJankari may provide limited free or partially masked previews of available information.',
          ],
          [
            'Usage limits may apply to prevent automated access, scraping, excessive searches, or attempts to bypass platform restrictions.',
          ],
          ['Users must not interfere with the normal operation of our services.'],
        ],
      },
      {
        heading: '4. Payments and Delivery',
        paragraphs: [
          [
            'Service prices are displayed before payment confirmation, along with applicable charges and taxes, where relevant.',
          ],
          ['Payments are processed through the payment methods available on our platform.'],
          [
            "After successful payment verification and report generation, the purchased details and available PDF report are provided through the user's dashboard or other supported delivery channels.",
          ],
          [
            'Report availability depends on the response received from third-party data providers. Successful payment does not guarantee that every requested field or PDF document will be available.',
          ],
        ],
      },
      {
        heading: '5. Accuracy',
        paragraphs: [
          ['Information is provided as received from authorized third-party data providers.'],
          ['We do not guarantee that all information will be complete, current, accurate, or error-free.'],
          [
            'For official or legal purposes, users should rely on records and documents issued by the relevant government authorities, RTO, Parivahan, or DigiLocker.',
          ],
        ],
      },
      {
        heading: '6. Liability',
        paragraphs: [
          [
            'To the extent permitted by applicable law, our liability for an eligible paid order shall not exceed the amount paid for that particular order.',
          ],
          [
            'We are not responsible for indirect losses arising from third-party data availability, incomplete records, or temporary service interruptions, subject to applicable law.',
          ],
          ['Nothing in these terms excludes liability that cannot legally be excluded.'],
        ],
      },
      {
        heading: '7. Grievance Redressal',
        paragraphs: [
          ['For complaints or service-related issues, contact our Grievance Officer:'],
          [{ bold: 'VahanJankari Grievance Officer' }],
          ['Email: ', { email: SUPPORT_EMAIL }],
          [
            'We acknowledge complaints within 12 hours and aim to resolve them within one month, subject to applicable legal requirements.',
          ],
        ],
      },
      {
        heading: '8. Governing Law',
        paragraphs: [
          [
            'These terms are governed by the laws of India. Subject to applicable law, disputes shall be subject to the jurisdiction of competent courts at the place of our registered office.',
          ],
        ],
      },
      {
        heading: '9. Changes',
        paragraphs: [
          [
            'We may update these terms from time to time. Updated terms will be published on this page. Continued use of our services after changes become effective constitutes acceptance of the revised terms, to the extent permitted by law.',
          ],
        ],
      },
    ],
    footerNote: [{ bold: 'Contact:' }, ' ', { email: SUPPORT_EMAIL }],
  },

  privacy: {
    key: 'privacy',
    title: 'Privacy Policy',
    showUpdated: '14 December 2026',
    sections: [
      {
        heading: 'What We Collect',
        bullets: [
          {
            label: 'Contact Information:',
            parts: [
              'Mobile number and email address you provide for account login, communication, and report delivery.',
            ],
          },
          {
            label: 'Search Information:',
            parts: [
              'Vehicle registration (RC) numbers and driving licence (DL) numbers, including date of birth where required for DL verification.',
            ],
          },
          {
            label: 'Technical Information:',
            parts: [
              'Information such as IP address, device details, and browser information, which may be collected for security, fraud prevention, and fair-use limits.',
            ],
          },
          {
            label: 'Cookies and Usage Information:',
            parts: [
              'Cookies or similar technologies may be used to keep you logged in, remember preferences, and support essential website functionality. If analytics or advertising tools are used, they may collect website visit and usage information in accordance with their respective privacy policies and applicable consent requirements.',
            ],
          },
          {
            label: 'Order Information:',
            parts: [
              'Order numbers, selected services, payment status, transaction references, and report delivery status.',
            ],
          },
          {
            label: 'Payment Information:',
            parts: [
              'Payment confirmation and transaction-related information received from our payment partner. We do not intentionally collect or store your card PIN, CVV, UPI PIN, or other sensitive payment credentials.',
            ],
          },
        ],
      },
      {
        heading: 'How We Use It',
        paragraphs: [
          [
            'To provide requested vehicle and driving licence information, process verification requests, generate and deliver PDF reports, process payments, maintain order records, prevent fraud and misuse, provide customer support, and send important service-related messages through email or WhatsApp where applicable.',
          ],
        ],
      },
      {
        heading: 'Storage and Retention',
        paragraphs: [
          [
            'Search information and generated PDF reports may be retained for a limited period to allow you to access your purchased reports and order history.',
          ],
          ['Search history entries may be deleted through your dashboard where this feature is available.'],
          [
            'Order records, payment references, and financial verification logs are retained as necessary for accounting, taxation, fraud prevention, dispute resolution, and applicable legal requirements.',
          ],
          [
            'Personal information is retained only for as long as reasonably necessary to provide our services or comply with applicable legal obligations.',
          ],
        ],
      },
      {
        heading: 'Sharing',
        paragraphs: [
          [
            'We share relevant information only with service providers required to operate our services, including authorized vehicle information providers, payment processing providers, and email or WhatsApp delivery providers.',
          ],
          [
            'We may also disclose information when required by applicable law, regulatory authorities, or valid legal requests.',
          ],
          ['We do not intentionally sell your personal information to third parties.'],
        ],
      },
      {
        heading: 'Your Rights',
        paragraphs: [
          [
            'You may request access to, correction of, or deletion of your personal information, or withdraw your consent where applicable, by writing to:',
          ],
          [{ bold: SUPPORT_EMAIL }],
          [
            'Withdrawing consent may affect our ability to continue providing certain services. It does not reverse orders or services already delivered, or remove records that must be retained for legal, accounting, or dispute-resolution purposes.',
          ],
        ],
      },
      {
        heading: 'Children',
        paragraphs: [
          [
            'Our services are intended for adults aged 18 years and above. Please do not use VahanJankari if you are under 18.',
          ],
        ],
      },
      {
        heading: 'Grievance Officer',
        paragraphs: [
          [{ bold: 'VahanJankari Grievance Officer' }],
          ['Email: ', { email: SUPPORT_EMAIL }],
          [
            'We acknowledge complaints within 12 hours and aim to resolve them within one month, subject to applicable legal requirements.',
          ],
          [
            'If you are not satisfied with the handling of your privacy complaint, you may exercise the remedies available under applicable Indian data protection laws.',
          ],
        ],
      },
    ],
  },

  refund: {
    key: 'refund',
    title: 'Refund & Cancellation Policy',
    showUpdated: '14 December 2026',
    sections: [
      {
        heading: 'Record Not Available',
        paragraphs: [
          [
            'If we are unable to retrieve the requested RC or DL information after payment due to an unavailable record, unsuccessful verification, or third-party data provider issues, your refund request may be reviewed.',
          ],
          [
            'If the requested report cannot be generated due to a technical or provider-side failure, the eligible amount will be refunded to the original payment method after verification.',
          ],
        ],
      },
      {
        heading: 'Payment Debited but Order Not Confirmed',
        paragraphs: [
          ['Payments are verified through our payment partner.'],
          [
            'If money has been debited from your account but your order is not confirmed, please allow time for payment verification and bank processing.',
          ],
          [
            'If the transaction remains unsuccessful, the amount will be reversed or refunded by the payment partner or bank, subject to the applicable transaction status and processing timelines.',
          ],
          [
            'Contact our support team with your payment reference and Order ID if you need assistance.',
          ],
        ],
      },
      {
        heading: 'After Delivery',
        paragraphs: [
          [
            'Since RC and DL reports are digital services, orders cannot generally be cancelled or refunded once the requested information and purchased PDF report have been successfully delivered.',
          ],
          [
            'Exceptions may be considered in cases of duplicate charges, technical errors, or other valid circumstances, subject to verification and applicable consumer protection laws.',
          ],
        ],
      },
      {
        heading: 'Duplicate Payments',
        paragraphs: [
          [
            'If you are charged more than once for the same order, the duplicate payment will be reviewed and, after verification, refunded to the original payment method.',
          ],
        ],
      },
      {
        heading: 'Refund Processing',
        paragraphs: [
          ['Approved refunds are processed through the original payment method wherever possible.'],
          [
            'Please note that ',
            { bold: 'refund requests may take up to 24 hours to be reviewed and verified' },
            '. Once approved, the time taken for the refunded amount to appear in your account depends on the payment provider and your bank.',
          ],
        ],
      },
      {
        heading: 'Contact for Refund Queries',
        paragraphs: [
          ['For refund requests, payment issues, or order-related assistance, write to:'],
          [{ bold: 'Email:' }, ' ', { email: SUPPORT_EMAIL }],
          [
            'Please include your ',
            { bold: 'Order ID' },
            ' and payment reference so we can investigate your request faster.',
          ],
        ],
      },
    ],
  },

  disclaimer: {
    key: 'disclaimer',
    title: 'Disclaimer',
    showUpdated: '14 December 2026',
    sections: [
      {
        paragraphs: [
          [
            { bold: 'VahanJankari is a private information service and is not a government website.' },
            ' We are not affiliated with, endorsed by, or connected to the Ministry of Road Transport & Highways (MoRTH), Parivahan, any State Transport Department or RTO. Their names are used only to describe the vehicle records and information we help users find.',
          ],
          [
            'Information is obtained from third-party data providers and is displayed "as is". Documents provided by VahanJankari are information copies for reference only and are not a substitute for official documents issued by the authorities or available on DigiLocker / mParivahan.',
          ],
          [
            'Users are responsible for using the information lawfully and only with appropriate consent.',
          ],
        ],
      },
    ],
  },
};

function renderInlineParts(parts: InlinePart[]): React.ReactNode {
  return parts.map((part, idx) => {
    if (typeof part === 'string') {
      return <React.Fragment key={idx}>{part}</React.Fragment>;
    }
    if ('bold' in part) {
      return (
        <strong key={idx} className="font-semibold text-ink dark:text-white">
          {part.bold}
        </strong>
      );
    }
    return (
      <a
        key={idx}
        href={`mailto:${part.email}`}
        className="text-royal-600 dark:text-blue-400 hover:underline font-medium"
      >
        {part.email}
      </a>
    );
  });
}

export function LegalPage() {
  const { docType } = useParams<{ docType: string }>();
  const { seoSettings } = usePortal();
  const safeKey = docType && LEGAL_DOCS[docType] ? docType : 'disclaimer';
  const doc = LEGAL_DOCS[safeKey];

  const breadcrumbItems = useMemo(
    () => [
      { name: 'Home', path: '/' },
      { name: doc.title, path: `/legal/${safeKey}` },
    ],
    [doc.title, safeKey],
  );

  const jsonLd = useMemo(() => {
    const origin = getCanonicalOrigin(seoSettings.siteUrlOverride);
    return [
      buildWebPageSchema(origin, {
        path: `/legal/${safeKey}`,
        title: `${doc.title} | VahanJankari`,
        description: `${doc.title} for VahanJankari RC and Driving Licence verification portal.`,
      }),
      buildBreadcrumbSchema(origin, breadcrumbItems),
    ];
  }, [breadcrumbItems, doc.title, safeKey, seoSettings.siteUrlOverride]);

  return (
    <PageTransition className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
      <SeoHead pageKey={`legal-${safeKey}`} jsonLd={jsonLd} />
      <Breadcrumbs items={breadcrumbItems} />

      <Link
        to="/"
        className="inline-flex items-center gap-1.5 text-xs font-semibold text-royal-600 dark:text-blue-400 hover:underline mb-6"
      >
        <ArrowLeft className="w-3.5 h-3.5" />
        Back to Home
      </Link>

      <article className="surface-card p-8 sm:p-10 space-y-6">
        <div className="border-b border-hairline dark:border-slate-800 pb-5">
          {doc.showUpdated && (
            <p className="text-xs font-medium text-muted dark:text-slate-400 mb-1">
              Last Updated: {doc.showUpdated}
            </p>
          )}
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-ink dark:text-white">
            {doc.title}
          </h1>
          {doc.intro && doc.intro.length > 0 && (
            <div className="mt-3 space-y-2.5 text-sm text-muted dark:text-slate-300 leading-relaxed">
              {doc.intro.map((para, idx) => (
                <p key={idx}>{renderInlineParts(para)}</p>
              ))}
            </div>
          )}
        </div>

        <div className="space-y-6">
          {doc.sections.map((section, sIdx) => (
            <section key={section.heading || `section-${sIdx}`} className="space-y-3">
              {section.heading && (
                <h2 className="font-display text-base sm:text-lg font-bold text-ink dark:text-white">
                  {section.heading}
                </h2>
              )}

              {section.paragraphs &&
                section.paragraphs.map((para, pIdx) => (
                  <p
                    key={pIdx}
                    className="text-sm text-muted dark:text-slate-300 leading-relaxed"
                  >
                    {renderInlineParts(para)}
                  </p>
                ))}

              {section.bullets && section.bullets.length > 0 && (
                <ul className="list-disc pl-5 space-y-2 text-sm text-muted dark:text-slate-300 leading-relaxed">
                  {section.bullets.map((item, bIdx) => (
                    <li key={bIdx}>
                      {item.label && (
                        <strong className="font-semibold text-ink dark:text-white">
                          {item.label}{' '}
                        </strong>
                      )}
                      {renderInlineParts(item.parts)}
                    </li>
                  ))}
                </ul>
              )}

              {section.afterBullets &&
                section.afterBullets.map((para, aIdx) => (
                  <p
                    key={aIdx}
                    className="text-sm text-muted dark:text-slate-300 leading-relaxed"
                  >
                    {renderInlineParts(para)}
                  </p>
                ))}
            </section>
          ))}
        </div>

        {doc.footerNote && (
          <div className="pt-5 border-t border-hairline dark:border-slate-800 text-sm text-muted dark:text-slate-300">
            {renderInlineParts(doc.footerNote)}
          </div>
        )}
      </article>
    </PageTransition>
  );
}
