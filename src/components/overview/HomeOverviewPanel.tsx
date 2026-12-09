import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  Code2,
  Cpu,
  Download,
  FlaskConical,
  GlobeLock,
  Play,
  Users,
} from 'lucide-react';
import { PointLightPlayer } from '../PointLightPlayer';
import { apiStudyAction } from '../../utils/apiClient';
import type {
  ActorRole,
  PageId,
  RecruitmentProgress,
  SimulationReport,
  StimulusProperties,
  TrackingQuality,
} from '../../types';

interface HomeOverviewPanelProps {
  actorRole: ActorRole;
  sourceLabel: string;
  trackingQuality: TrackingQuality | null;
  stimulusProps: StimulusProperties | null;
  previewFrames: number[][][];
  report: SimulationReport | null;
  runningSim: boolean;
  onNavigate: (page: PageId) => void;
  onRunSimulation: () => void;
}

export function HomeOverviewPanel({
  actorRole,
  sourceLabel,
  trackingQuality,
  stimulusProps,
  previewFrames,
  report,
  runningSim,
  onNavigate,
  onRunSimulation,
}: HomeOverviewPanelProps) {
  const [recruitment, setRecruitment] = useState<RecruitmentProgress | null>(null);

  useEffect(() => {
    let active = true;
    void apiStudyAction<{ recruitment?: RecruitmentProgress }>('settings_get', {}, actorRole)
      .then((res) => {
        if (active && res.recruitment) {
          setRecruitment(res.recruitment);
        }
      })
      .catch(() => {
        // Non-blocking summary fetch
      });
    return () => {
      active = false;
    };
  }, [actorRole]);

  const targetHc = recruitment?.target_hc ?? 5;
  const targetPdd = recruitment?.target_pdd ?? 25;
  const totalSubjectsInStudy = recruitment
    ? recruitment.enrolled_total + recruitment.synthetic_test_count
    : targetHc + targetPdd;

  return (
    <div className="space-y-7">
      {/* Modern Glassmorphism Hero + Interactive Point-Light Stimulus Stage */}
      <section className="glass-card rounded-2xl p-6 lg:p-8">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
          <div className="lg:col-span-7 space-y-5">
            <div className="space-y-2.5">
              <p className="text-xs font-semibold text-teal-800 tracking-wide">
                میز کار پژوهش ادراک حرکت بیولوژیک (<bdi dir="ltr">HC</bdi> و <bdi dir="ltr">PDD</bdi>)
              </p>
              <h1 className="text-2xl lg:text-[28px] font-bold text-slate-900 leading-snug text-balance">
                ارزیابی و مقایسه گروه بیمار <bdi dir="ltr">PDD</bdi> و افراد سالم با گزارش‌های همه‌فهم
              </h1>
              <p className="text-sm text-slate-600 leading-relaxed max-w-2xl">
                اندازه نمونه پژوهش کاملاً قابل تنظیم است (هدف فعلی:{' '}
                <bdi dir="ltr" className="font-mono font-semibold text-slate-800">
                  {targetPdd} PDD / {targetHc} HC
                </bdi>
                ). تمام تحلیل‌های رفتاری، شبیه‌ساز ریاضی <bdi dir="ltr" className="font-mono font-semibold">pdd rithm</bdi> و خروجی‌های <bdi dir="ltr">PDF</bdi> به‌صورت ۱۰۰٪ آفلاین کار می‌کنند و بخش <bdi dir="ltr">AI</bdi> سوال اول به‌شکل جداگانه قرار گرفته است.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <button
                type="button"
                onClick={() => onNavigate('study_analysis')}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-teal-700 rounded-xl hover:bg-teal-800 shadow-sm shadow-teal-900/15 transition-colors"
              >
                مشاهده نتایج مقایسه گروه‌ها
                <ArrowLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => onNavigate('pdd_rithm')}
                className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold glass-tint-sky text-sky-950 rounded-xl hover:bg-sky-50 transition-colors"
              >
                <Code2 className="w-4 h-4 text-sky-700" />
                <span>منطق الگوریتم</span>
                <bdi dir="ltr" className="font-mono">
                  pdd rithm
                </bdi>
              </button>
              <button
                type="button"
                onClick={() => onNavigate('study_settings')}
                className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium glass-subtle text-slate-800 rounded-xl hover:bg-white transition-colors"
              >
                <Download className="w-4 h-4 text-teal-700" />
                گزارش‌های <bdi dir="ltr">PDF</bdi> و اکسل
              </button>
              <button
                type="button"
                onClick={() => onNavigate('guide')}
                className="inline-flex items-center gap-2 px-3.5 py-2.5 text-sm font-medium text-slate-700 hover:text-teal-800 hover:bg-white/70 rounded-xl transition-colors"
              >
                <BookOpen className="w-4 h-4" />
                راهنما
              </button>
            </div>

            {/* Clean Frosted Metric Strip */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-3 border-t border-slate-200/70 tabular-nums">
              <div className="p-3 rounded-xl glass-subtle">
                <span className="text-[11px] text-slate-500 block">آزمودنی‌های فعلی</span>
                <span className="text-lg font-bold text-slate-900 mt-0.5 block font-mono" dir="ltr">
                  {totalSubjectsInStudy}
                </span>
              </div>
              <div className="p-3 rounded-xl glass-subtle">
                <span className="text-[11px] text-slate-500 block">نقاط ردیابی‌شده</span>
                <span className="text-lg font-bold text-slate-900 mt-0.5 block font-mono" dir="ltr">
                  {trackingQuality ? trackingQuality.n_points_tracked : '13'}
                </span>
              </div>
              <div className="p-3 rounded-xl glass-subtle">
                <span className="text-[11px] text-slate-500 block">بسامد چرخه گام</span>
                <span className="text-lg font-bold text-slate-900 mt-0.5 block font-mono" dir="ltr">
                  {stimulusProps ? `${stimulusProps.gait_frequency_hz.toFixed(2)} Hz` : '—'}
                </span>
              </div>
              <div className="p-3 rounded-xl glass-subtle">
                <span className="text-[11px] text-slate-500 block">محرک پایه فعال</span>
                <span className="text-xs font-semibold font-mono text-slate-800 mt-1.5 block truncate" dir="ltr">
                  {sourceLabel}
                </span>
              </div>
            </div>
          </div>

          <div className="lg:col-span-5">
            <PointLightPlayer
              frames={previewFrames}
              fps={trackingQuality?.fps ?? 30}
              title="پیش‌نمایش محرک نقطه‌نورانی"
              heightPx={290}
            />
          </div>
        </div>
      </section>

      {/* Organized 3-Card Workflow Launchpad + Isolated Q1 Module Card */}
      <section className="grid grid-cols-1 md:grid-cols-3 gap-5">
        <div className="glass-card rounded-2xl p-5 flex flex-col justify-between space-y-4">
          <div className="space-y-2">
            <div className="w-9 h-9 rounded-xl glass-tint-teal text-teal-800 flex items-center justify-center">
              <Users className="w-5 h-5" />
            </div>
            <h2 className="text-base font-bold text-slate-900">۱. تنظیم حجم نمونه و شرکت‌کنندگان</h2>
            <p className="text-xs text-slate-600 leading-relaxed">
              تعداد بیماران <bdi dir="ltr">PDD</bdi> و افراد سالم (<bdi dir="ltr">HC</bdi>) را کاملاً متناسب با طرح پژوهشی خود تعیین کنید، به‌صورت خودکار و آفلاین بسازید، یا بیمار واقعی ثبت و آزمایش را اجرا نمایید.
            </p>
            {recruitment && (
              <p className="text-[11px] text-slate-500 font-mono pt-1" dir="ltr">
                Real HC={recruitment.enrolled_hc}/{recruitment.target_hc} · Real PDD={recruitment.enrolled_pdd}/{recruitment.target_pdd} · Virtual={recruitment.synthetic_test_count}
              </p>
            )}
          </div>
          <div className="flex flex-wrap gap-2 pt-2 border-t border-slate-200/70">
            <button
              type="button"
              onClick={() => onNavigate('study_participants')}
              className="px-3.5 py-2 text-xs font-semibold bg-teal-700 text-white rounded-xl hover:bg-teal-800"
            >
              تنظیم تعداد و شرکت‌کنندگان
            </button>
            <button
              type="button"
              onClick={() => onNavigate('study_experiment')}
              className="px-3.5 py-2 text-xs font-medium glass-subtle text-slate-700 rounded-xl hover:bg-white inline-flex items-center gap-1.5"
            >
              <FlaskConical className="w-3.5 h-3.5" />
              اجرای آزمون فردی
            </button>
          </div>
        </div>

        <div className="glass-card rounded-2xl p-5 flex flex-col justify-between space-y-4">
          <div className="space-y-2">
            <div className="w-9 h-9 rounded-xl glass-tint-sky text-sky-800 flex items-center justify-center">
              <GlobeLock className="w-5 h-5" />
            </div>
            <h2 className="text-base font-bold text-slate-900">۲. سوال اول (ماژول مجزای VPN / آفلاین)</h2>
            <p className="text-xs text-slate-600 leading-relaxed">
              تولید پاسخ تشریحی سوال اول با هوش مصنوعی (<bdi dir="ltr">Gemini API</bdi>) در این صفحه جدا شده است تا نبود فیلترشکن هیچ خللی در بقیه بخش‌ها ایجاد نکند؛ همچنین گزینه تولید آفلاین داخلی همیشه در دسترس است.
            </p>
          </div>
          <div className="flex flex-wrap gap-2 pt-2 border-t border-slate-200/70">
            <button
              type="button"
              onClick={() => onNavigate('study_ai_q1')}
              className="px-3.5 py-2 text-xs font-semibold bg-indigo-700 text-white rounded-xl hover:bg-indigo-800"
            >
              مدیریت سوال اول (AI / آفلاین)
            </button>
            <button
              type="button"
              onClick={() => onNavigate('study_settings')}
              className="px-3.5 py-2 text-xs font-medium glass-subtle text-slate-700 rounded-xl hover:bg-white"
            >
              خروجی گزارش‌ها
            </button>
          </div>
        </div>

        <div className="glass-card rounded-2xl p-5 flex flex-col justify-between space-y-4">
          <div className="space-y-2">
            <div className="w-9 h-9 rounded-xl glass-tint-amber text-amber-800 flex items-center justify-center">
              <Cpu className="w-5 h-5" />
            </div>
            <h2 className="text-base font-bold text-slate-900">
              ۳. شبیه‌ساز و <bdi dir="ltr" className="font-mono">pdd rithm</bdi>
            </h2>
            <p className="text-xs text-slate-600 leading-relaxed">
              در بخش <bdi dir="ltr" className="font-mono font-semibold">pdd rithm</bdi> ببینید هر پارامتر بالینی چگونه در کد فرمول‌بندی شده و روی <bdi dir="ltr">d-prime</bdi> و زمان واکنش اثر می‌گذارد، یا شبیه‌ساز <bdi dir="ltr">Q1–Q9</bdi> را اجرا کنید.
            </p>
            {report && (
              <div className="grid grid-cols-2 gap-2 pt-1 text-[11px] tabular-nums">
                <div className="rounded-xl glass-tint-teal px-2.5 py-1.5">
                  <span className="text-slate-600 block">دقت مدل سالم</span>
                  <span className="font-mono font-semibold text-teal-900" dir="ltr">
                    {(report.healthy_baseline_sdt.accuracy * 100).toFixed(1)}%
                  </span>
                </div>
                <div className="rounded-xl glass-tint-amber px-2.5 py-1.5">
                  <span className="text-slate-600 block">دقت مدل <bdi dir="ltr">PDD</bdi> (فرضی)</span>
                  <span className="font-mono font-semibold text-amber-900" dir="ltr">
                    {(report.pdd_baseline_sdt.accuracy * 100).toFixed(1)}%
                  </span>
                </div>
              </div>
            )}
          </div>
          <div className="flex flex-wrap gap-2 pt-2 border-t border-slate-200/70">
            <button
              type="button"
              disabled={runningSim}
              onClick={onRunSimulation}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-amber-700 text-white rounded-xl hover:bg-amber-800 disabled:opacity-60"
            >
              <Play className="w-3.5 h-3.5" />
              {runningSim ? 'در حال اجرا...' : 'اجرای تحلیل Q1–Q9'}
            </button>
            <button
              type="button"
              onClick={() => onNavigate('pdd_rithm')}
              className="px-3.5 py-2 text-xs font-medium glass-subtle text-slate-700 rounded-xl hover:bg-white"
            >
              صفحه <bdi dir="ltr" className="font-mono">pdd rithm</bdi>
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
