import React from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { CheckCircle2, Clock, XCircle, AlertTriangle, Info } from 'lucide-react';

const EASE_OUT: [number, number, number, number] = [0.16, 1, 0.3, 1];

export function PageTransition({
  children,
  className = '',
}: {
  children: React.ReactNode;
  className?: string;
}) {
  const prefersReduced = useReducedMotion();

  if (prefersReduced) {
    return <div className={className}>{children}</div>;
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.22, ease: EASE_OUT }}
      className={className}
    >
      {children}
    </motion.div>
  );
}

export function RevealSection({
  children,
  className = '',
  delay = 0,
}: {
  children: React.ReactNode;
  className?: string;
  delay?: number;
}) {
  const prefersReduced = useReducedMotion();

  if (prefersReduced) {
    return <div className={className}>{children}</div>;
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 14 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.1 }}
      transition={{ duration: 0.32, delay, ease: EASE_OUT }}
      className={className}
    >
      {children}
    </motion.div>
  );
}

export type SemanticTone = 'success' | 'warning' | 'danger' | 'info' | 'neutral';

export function StatusLabel({
  tone,
  label,
}: {
  tone: SemanticTone;
  label: string;
}) {
  const styles: Record<SemanticTone, { text: string; icon: React.ReactNode }> = {
    success: {
      text: 'text-emerald-700 dark:text-emerald-400',
      icon: <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />,
    },
    warning: {
      text: 'text-amber-700 dark:text-amber-400',
      icon: <Clock className="w-3.5 h-3.5 shrink-0" />,
    },
    danger: {
      text: 'text-red-700 dark:text-red-400',
      icon: <XCircle className="w-3.5 h-3.5 shrink-0" />,
    },
    info: {
      text: 'text-royal-600 dark:text-blue-400',
      icon: <Info className="w-3.5 h-3.5 shrink-0" />,
    },
    neutral: {
      text: 'text-slate-600 dark:text-slate-400',
      icon: <AlertTriangle className="w-3.5 h-3.5 shrink-0" />,
    },
  };

  const current = styles[tone];
  return (
    <span className={`inline-flex items-center gap-1.5 text-xs font-semibold whitespace-nowrap ${current.text}`}>
      {current.icon}
      <span>{label}</span>
    </span>
  );
}

export function SkeletonTableRows({ rows = 4 }: { rows?: number }) {
  return (
    <div className="divide-y divide-slate-100 dark:divide-slate-800 animate-pulse">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="px-6 py-4 flex items-center justify-between gap-4">
          <div className="space-y-2 flex-1">
            <div className="h-3.5 w-44 bg-slate-200 dark:bg-slate-800 rounded" />
            <div className="h-3 w-72 max-w-full bg-slate-100 dark:bg-slate-800/70 rounded" />
          </div>
          <div className="h-7 w-24 bg-slate-100 dark:bg-slate-800 rounded-lg shrink-0" />
        </div>
      ))}
    </div>
  );
}
