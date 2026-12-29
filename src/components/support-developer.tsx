'use client';

import { Coffee, ExternalLink, Heart } from 'lucide-react';

/**
 * Voluntary "support the developer" feature (Razorpay page).
 *
 * Deliberately unobtrusive: it never blocks or interrupts a download, never
 * collects payment data (everything happens on Razorpay's page), never fakes a
 * success state and never redirects automatically.
 */
export const SUPPORT_URL = 'https://pages.razorpay.com/steeve';

export function SupportLink({ label = 'Support the Developer', className = '' }: { label?: string; className?: string }) {
  return (
    <a
      href={SUPPORT_URL}
      target="_blank"
      rel="noopener noreferrer"
      title="Opens the developer's Razorpay support page in a new tab"
      className={`group inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 transition hover:text-rose-500 dark:text-slate-400 dark:hover:text-rose-300 ${className}`}
    >
      <Heart className="h-3.5 w-3.5 transition group-hover:scale-125 group-hover:fill-current" />
      {label}
      <ExternalLink className="h-3 w-3 opacity-0 transition group-hover:opacity-70" />
    </a>
  );
}

export function SupportCoffeeButton({ className = '' }: { className?: string }) {
  return (
    <a
      href={SUPPORT_URL}
      target="_blank"
      rel="noopener noreferrer"
      className={`inline-flex items-center gap-2 rounded-xl border border-amber-400/40 bg-amber-400/10 px-3 py-1.5 text-xs font-semibold text-amber-700 transition hover:-translate-y-0.5 hover:bg-amber-400/20 dark:text-amber-300 ${className}`}
    >
      <Coffee className="h-3.5 w-3.5" />
      Buy me a coffee
    </a>
  );
}

export function SupportCard() {
  return (
    <section className="card rounded-2xl border border-slate-200/80 p-6 dark:border-white/10">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="max-w-xl">
          <h3 className="flex items-center gap-2 text-base font-semibold text-slate-900 dark:text-white">
            Enjoying the application?
            <Heart className="h-4 w-4 fill-rose-500 text-rose-500" />
          </h3>
          <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
            This project takes time and effort to build and maintain. If you find it useful, consider supporting its
            development. Every contribution is appreciated!
          </p>
          <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
            Completely optional — every feature of this app stays free and unrestricted. Payments are handled entirely on
            Razorpay&apos;s page; no payment details ever touch this app.
          </p>
        </div>
        <div className="flex shrink-0 flex-col items-start gap-3 sm:items-end">
          <a
            href={SUPPORT_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="group inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-rose-500 to-rose-400 px-4 py-2.5 text-sm font-semibold text-white shadow-lg shadow-rose-500/25 transition hover:-translate-y-0.5 hover:shadow-rose-500/40"
          >
            <Heart className="h-4 w-4 transition group-hover:scale-125" />
            ❤️ Support the Developer
          </a>
          <SupportCoffeeButton />
        </div>
      </div>
      <p className="mt-4 border-t border-slate-200/70 pt-3 text-xs text-slate-500 dark:border-white/10 dark:text-slate-400">
        Thank you for helping keep this project maintained ❤️ —{' '}
        <a href={SUPPORT_URL} target="_blank" rel="noopener noreferrer" className="font-medium text-indigo-500 hover:underline dark:text-indigo-300">
          {SUPPORT_URL}
        </a>
      </p>
    </section>
  );
}
