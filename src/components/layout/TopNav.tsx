import React from 'react';
import { Menu, Play, X } from 'lucide-react';
import type { PageId } from '../../types';

interface TopNavProps {
  page: PageId;
  runningSim: boolean;
  mobileMenuOpen: boolean;
  onToggleMobileMenu: () => void;
  onNavigate: (page: PageId) => void;
  onRunSimulation: () => void;
}

const TOP_LINKS: Array<{
  id: PageId;
  label: React.ReactNode;
  activeGroup: (p: PageId) => boolean;
}> = [
  { id: 'dashboard', label: 'نمای کلی', activeGroup: (p) => p === 'dashboard' },
  {
    id: 'study_participants',
    label: 'کوهورت و آزمون',
    activeGroup: (p) =>
      p === 'study_participants' || p === 'study_stimuli' || p === 'study_experiment' || p === 'study_ai_q1',
  },
  {
    id: 'study_analysis',
    label: 'تحلیل و گزارش‌ها',
    activeGroup: (p) => p === 'study_analysis' || p === 'study_comparison' || p === 'study_settings',
  },
  {
    id: 'pdd_rithm',
    label: (
      <bdi dir="ltr" className="font-mono tracking-tight">
        pdd rithm
      </bdi>
    ),
    activeGroup: (p) => p === 'pdd_rithm',
  },
  {
    id: 'guide',
    label: 'راهنمای کامل',
    activeGroup: (p) => p === 'guide',
  },
];

export function TopNav({
  page,
  runningSim,
  mobileMenuOpen,
  onToggleMobileMenu,
  onNavigate,
  onRunSimulation,
}: TopNavProps) {
  return (
    <header className="sticky top-0 z-30 glass-header px-4 lg:px-8 h-16 flex items-center justify-between gap-6">
      {/* Zone 1: Single-line Brand Title */}
      <div className="flex items-center gap-3 shrink-0">
        <button
          type="button"
          onClick={onToggleMobileMenu}
          aria-label={mobileMenuOpen ? 'بستن منو' : 'باز کردن منو'}
          className="lg:hidden p-2 -mr-1 text-slate-700 hover:bg-white/70 rounded-lg"
        >
          {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
        </button>
        <button
          type="button"
          onClick={() => onNavigate('dashboard')}
          className="text-base lg:text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
        >
          پایشگر ادراک حرکت <bdi dir="ltr">PDD</bdi>
        </button>
      </div>

      {/* Zone 2: Clean single-line text navigation links */}
      <nav aria-label="ناوبری اصلی" className="hidden md:flex items-center gap-6 lg:gap-7 text-sm font-medium text-slate-600">
        {TOP_LINKS.map((item) => {
          const isActive = item.activeGroup(page);
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onNavigate(item.id)}
              className={`py-1 transition-colors whitespace-nowrap shrink-0 border-b-2 ${
                isActive
                  ? 'text-teal-800 border-teal-700 font-semibold'
                  : 'border-transparent hover:text-slate-950 hover:border-slate-300'
              }`}
            >
              {item.label}
            </button>
          );
        })}
      </nav>

      {/* Zone 3: Single primary action button */}
      <div className="shrink-0">
        <button
          type="button"
          disabled={runningSim}
          onClick={onRunSimulation}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs lg:text-sm font-semibold text-white bg-teal-700 rounded-xl hover:bg-teal-800 disabled:opacity-60 whitespace-nowrap shrink-0 shadow-sm shadow-teal-900/15 transition-colors"
        >
          <Play className="w-3.5 h-3.5" />
          {runningSim ? 'در حال تحلیل...' : 'اجرای شبیه‌سازی'}
        </button>
      </div>
    </header>
  );
}
