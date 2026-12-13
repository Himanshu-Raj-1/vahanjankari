import { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Mail, Phone, Send, X } from 'lucide-react';
import { usePortal } from '../context/PortalContext';

const DEFAULT_WHATSAPP_DIGITS = '919110179556';

function toWhatsAppNumber(phone: string | undefined): string {
  const digits = (phone || '').replace(/\D/g, '');
  if (digits.length === 10) return `91${digits}`;
  if (digits.length >= 11 && digits.length <= 15) return digits;
  return DEFAULT_WHATSAPP_DIGITS;
}

function WhatsAppIcon({ className = 'w-5 h-5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className}>
      <path d="M20.52 3.48A11.86 11.86 0 0 0 12.06 0C5.48 0 .12 5.36.12 11.94c0 2.1.55 4.16 1.6 5.97L0 24l6.27-1.64a11.9 11.9 0 0 0 5.79 1.48h.01c6.58 0 11.94-5.36 11.94-11.94 0-3.19-1.24-6.19-3.49-8.42ZM12.07 21.82h-.01a9.89 9.89 0 0 1-5.04-1.38l-.36-.21-3.72.98.99-3.63-.24-.37a9.86 9.86 0 0 1-1.52-5.27c0-5.46 4.44-9.9 9.9-9.9 2.64 0 5.13 1.03 7 2.9a9.84 9.84 0 0 1 2.9 7c0 5.46-4.44 9.88-9.9 9.88Zm5.43-7.42c-.3-.15-1.76-.87-2.03-.97-.27-.1-.47-.15-.67.15-.2.3-.77.97-.94 1.17-.17.2-.35.22-.65.07-.3-.15-1.26-.46-2.4-1.48-.89-.79-1.49-1.77-1.66-2.07-.17-.3-.02-.46.13-.61.13-.13.3-.35.45-.52.15-.17.2-.3.3-.5.1-.2.05-.37-.02-.52-.08-.15-.67-1.62-.92-2.22-.24-.58-.49-.5-.67-.51h-.57c-.2 0-.52.08-.8.37-.27.3-1.04 1.02-1.04 2.48 0 1.46 1.07 2.88 1.22 3.08.15.2 2.1 3.21 5.09 4.5.71.31 1.27.49 1.7.63.71.23 1.36.2 1.88.12.57-.09 1.76-.72 2.01-1.41.25-.7.25-1.29.17-1.41-.07-.13-.27-.2-.57-.35Z" />
    </svg>
  );
}

const QUICK_TOPICS_EN = [
  'Need help with RC Download',
  'Need help with DL Download',
  'Cashfree payment verification status',
  'PDF report download issue',
];

const QUICK_TOPICS_HI = [
  'RC डाउनलोड में मदद चाहिए',
  'DL डाउनलोड में मदद चाहिए',
  'Cashfree पेमेंट वेरिफिकेशन स्टेटस',
  'PDF रिपोर्ट डाउनलोड समस्या',
];

export function WhatsAppSupportWidget() {
  const { language, portalSettings } = usePortal();
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState('');

  const whatsappDigits = toWhatsAppNumber(portalSettings.supportPhone);
  const displayPhone = portalSettings.supportPhone || '+91 91101 79556';
  const supportEmail = portalSettings.supportEmail || 'support.vahanjankari@gmail.com';
  const quickTopics = language === 'hi' ? QUICK_TOPICS_HI : QUICK_TOPICS_EN;

  const finalMessage =
    message.trim() ||
    (language === 'hi'
      ? 'नमस्ते VahanJankari Support, मुझे अपने RC/DL रिपोर्ट ऑर्डर में सहायता चाहिए।'
      : 'Hello VahanJankari Support, I need assistance with my RC/DL report order.');

  const waHref = `https://wa.me/${whatsappDigits}?text=${encodeURIComponent(finalMessage)}`;

  return (
    <div className="fixed bottom-5 right-5 z-40 flex flex-col items-end gap-3">
      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: 12, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.97 }}
            transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
            role="dialog"
            aria-label="WhatsApp Support"
            className="w-[336px] max-w-[calc(100vw-2.5rem)] rounded-2xl bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 shadow-2xl overflow-hidden"
          >
            {/* Header */}
            <div className="bg-navy-900 text-white px-4 py-3.5 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-emerald-600 flex items-center justify-center shrink-0">
                  <WhatsAppIcon className="w-5 h-5 text-white" />
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-bold leading-tight truncate font-display">
                    {language === 'hi' ? 'VahanJankari व्हाट्सएप सपोर्ट' : 'VahanJankari Support'}
                  </p>
                  <p className="text-[11px] text-slate-300 tabular-nums mt-0.5">{displayPhone}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Close WhatsApp support popup"
                className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 transition-colors shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Body */}
            <div className="p-4 space-y-3.5 bg-[#F8FAFC] dark:bg-slate-950/60">
              <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-3 text-xs text-[#172033] dark:text-slate-300 leading-relaxed">
                {language === 'hi'
                  ? 'नमस्ते! RC डाउनलोड, DL डाउनलोड या Cashfree पेमेंट वेरिफिकेशन से जुड़ी किसी भी मदद के लिए नीचे टॉपिक चुनें या संदेश लिखें।'
                  : 'Hello! Need help with RC Download, DL Download, or Cashfree payment verification? Pick a topic or write your query below.'}
              </div>

              <div className="flex flex-wrap gap-1.5">
                {quickTopics.map((topic) => (
                  <button
                    key={topic}
                    type="button"
                    onClick={() => setMessage(topic)}
                    className={`text-[11px] px-2.5 py-1.5 rounded-lg border text-left transition-colors ${
                      message === topic
                        ? 'bg-royal-50 dark:bg-royal-600/20 border-royal-600 text-royal-700 dark:text-blue-300 font-semibold'
                        : 'bg-white dark:bg-slate-900 border-[#E2E8F0] dark:border-slate-800 text-[#172033] dark:text-slate-300 hover:border-royal-500'
                    }`}
                  >
                    {topic}
                  </button>
                ))}
              </div>

              <div>
                <label htmlFor="wa-support-msg" className="sr-only">
                  Your WhatsApp Message
                </label>
                <textarea
                  id="wa-support-msg"
                  rows={2}
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  placeholder={
                    language === 'hi'
                      ? 'अपना संदेश या Order ID लिखें...'
                      : 'Type your message or Order ID (optional)...'
                  }
                  className="vj-input px-3 py-2 text-xs resize-none"
                />
              </div>

              <a
                href={waHref}
                target="_blank"
                rel="noopener noreferrer"
                className="btn-press w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-xl shadow-xs"
              >
                <Send className="w-3.5 h-3.5" />
                {language === 'hi' ? 'WhatsApp पर चैट शुरू करें' : 'Chat on WhatsApp'}
              </a>

              <div className="pt-2 border-t border-[#E2E8F0] dark:border-slate-800 flex flex-col gap-1.5 text-[11px] text-[#64748B] dark:text-slate-400">
                <a
                  href={`mailto:${supportEmail}`}
                  className="inline-flex items-center gap-1.5 hover:text-navy-900 dark:hover:text-white truncate"
                >
                  <Mail className="w-3 h-3 shrink-0" />
                  <span className="truncate">{supportEmail}</span>
                </a>
                <a
                  href={`tel:+${whatsappDigits}`}
                  className="inline-flex items-center gap-1.5 hover:text-navy-900 dark:hover:text-white tabular-nums"
                >
                  <Phone className="w-3 h-3 shrink-0" />
                  <span>{displayPhone}</span>
                </a>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Floating Toggle Button */}
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-label={open ? 'Close WhatsApp Support' : 'Open WhatsApp Support'}
        aria-expanded={open}
        className="btn-press inline-flex items-center gap-2 px-4 py-3 rounded-full bg-emerald-600 hover:bg-emerald-700 text-white shadow-lg hover:shadow-xl focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:ring-offset-2 dark:focus:ring-offset-slate-950"
      >
        {open ? <X className="w-5 h-5" /> : <WhatsAppIcon className="w-5 h-5" />}
        <span className="text-xs font-semibold hidden sm:inline whitespace-nowrap">
          {language === 'hi' ? 'WhatsApp सपोर्ट' : 'WhatsApp Support'}
        </span>
      </button>
    </div>
  );
}
