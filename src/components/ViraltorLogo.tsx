"use client";

import { useId } from "react";

export function ViraltorLogo({ compact = false }: { compact?: boolean }) {
  const gradId = useId();
  return (
    <div className="inline-flex items-center gap-2.5 select-none">
      <span className="relative flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-[#2563EB] to-[#0EA5E9] shadow-[0_6px_18px_rgba(37,99,235,0.32)]">
        <svg viewBox="0 0 28 28" className="h-5 w-5" fill="none" aria-hidden="true">
          <defs>
            <linearGradient id={gradId} x1="0" y1="0" x2="28" y2="28" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#FFFFFF" />
              <stop offset="100%" stopColor="#E0F2FE" />
            </linearGradient>
          </defs>
          <path
            d="M5 7L12.5 22L23 6.5"
            stroke={`url(#${gradId})`}
            strokeWidth="3.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle cx="22.5" cy="6.5" r="2.2" fill="#FDE047" />
        </svg>
      </span>
      {!compact && (
        <div className="leading-none">
          <span className="font-display text-lg font-extrabold tracking-tight text-slate-900 dark:text-white">
            Viral<span className="text-[#2563EB] dark:text-[#38BDF8]">tor</span>
          </span>
          <span className="ml-1.5 rounded-full border border-slate-200 bg-slate-100 px-1.5 py-0.5 font-mono text-[9px] font-semibold uppercase tracking-wider text-slate-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400">
            by Olikartor
          </span>
        </div>
      )}
    </div>
  );
}
