import React from 'react';
import {
  Activity,
  BarChart3,
  BookOpen,
  ChevronDown,
  Code2,
  Cpu,
  Download,
  FileText,
  Film,
  FlaskConical,
  GitCompare,
  GlobeLock,
  Home,
  Sliders,
  Sparkles,
  Upload,
  Users,
} from 'lucide-react';
import type { ActorRole, PageId } from '../../types';

interface SidebarNavProps {
  page: PageId;
  actorRole: ActorRole;
  seed: number;
  nTrials: number;
  taskMode: '2afc' | 'yes_no';
  mobileOpen: boolean;
  onSelectPage: (page: PageId) => void;
  onChangeActorRole: (role: ActorRole) => void;
  onChangeSeed: (seed: number) => void;
  onChangeNTrials: (n: number) => void;
  onChangeTaskMode: (mode: '2afc' | 'yes_no') => void;
}

interface NavGroupItem {
  id: PageId;
  label: React.ReactNode;
  icon: React.ComponentType<{ className?: string }>;
}

const OVERVIEW_ITEMS: NavGroupItem[] = [
  { id: 'dashboard', label: 'نمای کلی و شروع سریع', icon: Home },
  { id: 'guide', label: 'راهنمای کامل استفاده', icon: BookOpen },
];

const STUDY_ITEMS: NavGroupItem[] = [
  { id: 'study_participants', label: 'مدیریت کوهورت و بیماران', icon: Users },
  { id: 'study_stimuli', label: 'کتابخانه ویدیوهای نقطه‌نورانی', icon: Film },
  { id: 'study_experiment', label: 'اجرای آزمون تعاملی فرد', icon: FlaskConical },
  { id: 'study_analysis', label: 'تحلیل رفتار و مقایسه گروه‌ها', icon: BarChart3 },
  { id: 'study_comparison', label: 'مقایسه افراد با مدل ریاضی', icon: GitCompare },
  { id: 'study_settings', label: 'خروجی گزارش‌ها و تنظیمات', icon: Download },
];

const OPTIONAL_AI_ITEMS: NavGroupItem[] = [
  {
    id: 'study_ai_q1',
    label: (
      <span>
        سوال اول (<bdi dir="ltr">VPN / آفلاین</bdi>)
      </span>
    ),
    icon: GlobeLock,
  },
];

const SIM_ITEMS: NavGroupItem[] = [
  {
    id: 'pdd_rithm',
    label: (
      <span>
        منطق کد و فرمول‌ها:{' '}
        <bdi dir="ltr" className="font-mono font-bold">
          pdd rithm
        </bdi>
      </span>
    ),
    icon: Code2,
  },
  { id: 'upload', label: 'ورودی ویدیو یا CSV', icon: Upload },
  { id: 'motion', label: 'تحلیل سرعت و حرکت', icon: Activity },
  { id: 'manipulations', label: 'دست‌کاری کنترل‌شده محرک', icon: Sparkles },
  { id: 'observers', label: 'تنظیم مدل سالم و PDD', icon: Sliders },
  { id: 'simulation', label: 'اجرای شبیه‌سازی محاسباتی', icon: Cpu },
  { id: 'statistics', label: 'نمودارها و روان‌سنجی', icon: BarChart3 },
  { id: 'answers', label: 'پاسخ‌نامه علمی (Q1–Q9)', icon: FileText },
  { id: 'export', label: 'خروجی فایل‌های مدل', icon: Download },
];

export function SidebarNav({
  page,
  actorRole,
  seed,
  nTrials,
  taskMode,
  mobileOpen,
  onSelectPage,
  onChangeActorRole,
  onChangeSeed,
  onChangeNTrials,
  onChangeTaskMode,
}: SidebarNavProps) {
  const isSimGroupActive = SIM_ITEMS.some((i) => i.id === page);
  const [simExpanded, setSimExpanded] = React.useState<boolean>(isSimGroupActive);

  React.useEffect(() => {
    if (isSimGroupActive) setSimExpanded(true);
  }, [isSimGroupActive]);

  const renderGroup = (title: string, items: NavGroupItem[], tone: 'teal' | 'slate' | 'indigo') => (
    <div className="space-y-1">
      <p className="text-xs font-semibold text-slate-500 px-2.5 pb-1">{title}</p>
      {items.map((item) => {
        const Icon = item.icon;
        const active = page === item.id;
        return (
          <button
            key={item.id}
            type="button"
            onClick={() => onSelectPage(item.id)}
            className={`w-full flex items-center gap-2.5 text-right px-3 py-2 text-[13px] font-medium rounded-xl transition-all whitespace-nowrap truncate ${
              active
                ? tone === 'teal'
                  ? 'bg-teal-700 text-white shadow-sm shadow-teal-900/15'
                  : tone === 'indigo'
                    ? 'bg-indigo-700 text-white shadow-sm shadow-indigo-900/15'
                    : 'bg-slate-900 text-white shadow-sm shadow-slate-900/15'
                : 'text-slate-700 hover:bg-white/75 hover:text-slate-950'
            }`}
          >
            <Icon className="w-4 h-4 shrink-0 opacity-85" />
            <span className="truncate">{item.label}</span>
          </button>
        );
      })}
    </div>
  );

  return (
    <aside
      className={`${
        mobileOpen ? 'block' : 'hidden'
      } lg:block w-full lg:w-72 border-b lg:border-b-0 lg:border-l glass-sidebar p-4 space-y-5 shrink-0`}
    >
      {renderGroup('شروع و آموزش', OVERVIEW_ITEMS, 'teal')}

      <div className="border-t border-slate-200/70 pt-4 space-y-3">
        {renderGroup('بخش ۱: پژوهش بالینی (آفلاین)', STUDY_ITEMS, 'teal')}
        <div className="px-1 pt-1">
          <label htmlFor="actor-role-select" className="block text-xs text-slate-600 mb-1">
            نقش کاربری پژوهشگر
          </label>
          <select
            id="actor-role-select"
            value={actorRole}
            onChange={(e) => onChangeActorRole(e.target.value as ActorRole)}
            className="w-full px-2.5 py-1.5 text-xs border border-slate-300/80 rounded-lg bg-white/80 text-slate-800"
          >
            <option value="researcher">پژوهشگر (Researcher)</option>
            <option value="experimenter">مجری آزمون (Experimenter)</option>
            <option value="analyst">تحلیل‌گر (Analyst)</option>
            <option value="principal_investigator">مجری طرح (PI - دسترسی مرجع)</option>
          </select>
        </div>
      </div>

      <div className="border-t border-slate-200/70 pt-4 space-y-2">
        {renderGroup('ماژول مجزا (سوال تشریحی Q1)', OPTIONAL_AI_ITEMS, 'indigo')}
      </div>

      <div className="border-t border-slate-200/70 pt-4 space-y-2">
        <button
          type="button"
          aria-expanded={simExpanded}
          onClick={() => setSimExpanded((prev) => !prev)}
          className="w-full flex items-center justify-between px-2.5 py-1.5 text-xs font-semibold text-slate-600 hover:text-slate-900 rounded-lg hover:bg-white/70"
        >
          <span>بخش ۲: شبیه‌ساز و pdd rithm</span>
          <ChevronDown className={`w-4 h-4 transition-transform ${simExpanded ? 'rotate-180' : ''}`} />
        </button>

        {simExpanded && (
          <div className="space-y-4 pt-1">
            {renderGroup('آزمایشگاه ریاضی مدل', SIM_ITEMS, 'slate')}
            <div className="border-t border-slate-200/60 pt-3 px-1 space-y-3">
              <p className="text-xs font-semibold text-slate-600">تنظیمات مدل محاسباتی</p>
              <div className="space-y-1">
                <label htmlFor="global-seed" className="block text-xs text-slate-600">
                  بذر تصادفی قطعی (Seed)
                </label>
                <input
                  id="global-seed"
                  type="number"
                  dir="ltr"
                  value={seed}
                  onChange={(e) => onChangeSeed(Math.max(0, Number(e.target.value)))}
                  className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums border border-slate-300/80 rounded-lg bg-white/80"
                />
              </div>
              <div className="space-y-1">
                <div className="flex justify-between text-xs text-slate-600">
                  <label htmlFor="global-trials">آزمایش در هر شرط</label>
                  <span className="font-mono tabular-nums text-slate-900" dir="ltr">
                    {nTrials}
                  </span>
                </div>
                <input
                  id="global-trials"
                  type="range"
                  min={40}
                  max={400}
                  step={20}
                  value={nTrials}
                  onChange={(e) => onChangeNTrials(Number(e.target.value))}
                  className="w-full accent-teal-700"
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="global-task" className="block text-xs text-slate-600">
                  پارادایم تکلیف ادراکی
                </label>
                <select
                  id="global-task"
                  value={taskMode}
                  onChange={(e) => onChangeTaskMode(e.target.value as '2afc' | 'yes_no')}
                  className="w-full px-2.5 py-1.5 text-xs border border-slate-300/80 rounded-lg bg-white/80"
                >
                  <option value="2afc">2AFC (سالم در برابر درهم‌ریخته)</option>
                  <option value="yes_no">بله / خیر (تشخیص حرکت)</option>
                </select>
              </div>
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}
