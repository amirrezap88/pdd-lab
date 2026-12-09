import React, { useEffect, useState } from 'react';
import { CheckCircle2, GlobeLock, RefreshCw, ShieldCheck, Sparkles, Wifi, WifiOff } from 'lucide-react';
import {
  apiGenerateAiQ1Responses,
  apiGetAiQ1Status,
  apiStudyAction,
  type AiQ1SampleRow,
  type AiQ1StatusResponse,
} from '../../utils/apiClient';
import { resolveInitialSyntheticScope } from '../../utils/studyRules';
import type { ActorRole } from '../../types';

interface Props {
  actorRole: ActorRole;
}

export function AiQ1IsolatedPanel({ actorRole }: Props) {
  const [aiStatus, setAiStatus] = useState<AiQ1StatusResponse | null>(null);
  const [includeSynthetic, setIncludeSynthetic] = useState(true);
  const [includePractice, setIncludePractice] = useState(true);
  const [loadingOnline, setLoadingOnline] = useState(false);
  const [loadingOffline, setLoadingOffline] = useState(false);
  const [notice, setNotice] = useState<{ tone: 'ok' | 'vpn'; text: string } | null>(null);
  const [samples, setSamples] = useState<AiQ1SampleRow[]>([]);
  const [q1RowsCount, setQ1RowsCount] = useState<number>(0);

  async function refreshPreview() {
    void apiGetAiQ1Status()
      .then((statusRes) => setAiStatus(statusRes))
      .catch(() => {});

    try {
      const sRes = await apiStudyAction<any>('settings_get', {}, actorRole);
      const useSyn = resolveInitialSyntheticScope(sRes.recruitment);
      setIncludeSynthetic(useSyn);

      const behav = await apiStudyAction<any>(
        'behavioral_analysis',
        { group_type: 'ALL', is_biological: 'ALL', rt_mode: 'primary_all_valid', include_synthetic: useSyn },
        actorRole
      );
      setQ1RowsCount(behav?.q1_qualitative_rows?.length ?? 0);
      if (behav?.q1_qualitative_rows?.length) {
        setSamples((prev) => (prev.length === 0 ? behav.q1_qualitative_rows.slice(0, 8) : prev));
      }
    } catch {
      // Remain calm if initial fetch encounters transient hiccup
    }
  }

  useEffect(() => {
    void refreshPreview();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [actorRole]);

  async function handleRunGeminiOnline() {
    setLoadingOnline(true);
    setNotice(null);
    try {
      const res = await apiGenerateAiQ1Responses(
        {
          includeSynthetic,
          includePractice,
        },
        actorRole
      );
      if (!res.ok) {
        setNotice({
          tone: 'vpn',
          text:
            res.message ||
            'در حال حاضر ارتباط با Gemini برقرار نشد. اگر فیلترشکن وصل نیست، تمام بخش‌های دیگر و دکمه «تولید آفلاین سوال اول» بدون نیاز به VPN کار می‌کنند.',
        });
        return;
      }
      if (res.samples) {
        setSamples(res.samples);
      }
      setNotice({
        tone: 'ok',
        text: `${res.updated_count} پاسخ تشریحی سوال اول (Q1) برای ${res.participant_count} شرکت‌کننده توسط هوش مصنوعی (${res.model}) تولید و ذخیره شد.`,
      });
    } catch {
      setNotice({
        tone: 'vpn',
        text: 'سرور هوش مصنوعی در دسترس نبود (احتمالاً نیاز به فیلترشکن). می‌توانید از حالت آفلاین در کنار همین دکمه استفاده کنید.',
      });
    } finally {
      setLoadingOnline(false);
    }
  }

  async function handleRunOfflineQ1() {
    setLoadingOffline(true);
    setNotice(null);
    try {
      const res = await apiStudyAction<any>(
        'q1_generate_offline',
        {
          include_synthetic: includeSynthetic,
          include_practice: includePractice,
          seed: 42,
        },
        actorRole
      );
      if (res.samples) {
        setSamples(res.samples);
      }
      setQ1RowsCount(res.updated_count || q1RowsCount);
      setNotice({
        tone: 'ok',
        text: `${res.updated_count} پاسخ تشریحی فارسی سوال اول (Q1) به‌صورت ۱۰۰٪ آفلاین (بدون فیلترشکن و بر اساس نمره شناختی، مرحله بیماری و پاسخ‌های Q2–Q5 هر فرد) تولید و ذخیره شد.`,
      });
    } catch (e: any) {
      setNotice({
        tone: 'vpn',
        text: e?.message || 'خطا در تولید آفلاین پاسخ‌ها',
      });
    } finally {
      setLoadingOffline(false);
    }
  }

  return (
    <div className="space-y-6">
      <section className="glass-card rounded-2xl p-6 lg:p-7 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-2 text-xs font-semibold text-indigo-800">
              <GlobeLock className="w-4 h-4" />
              <span>ماژول ایزوله‌شده سوال اول (<bdi dir="ltr">Q1</bdi>) · جدا از بخش‌های اصلی پژوهش</span>
            </div>
            <h1 className="text-xl lg:text-2xl font-bold text-slate-900">
              تولید پاسخ تشریحی سوال اول (حالت آنلاین نیازمند <bdi dir="ltr">VPN</bdi> + حالت آفلاین داخلی)
            </h1>
            <p className="text-xs lg:text-sm text-slate-600 leading-relaxed max-w-3xl">
              این بخش عمداً از بقیه نرم‌افزار جدا شده است تا اگر در ایران یا بدون فیلترشکن کار می‌کنید، هیچ اروری در مسیر پژوهش، آزمون ویدیویی، آمار یا تولید گزارش‌های <bdi dir="ltr">PDF</bdi> ایجاد نشود.
            </p>
          </div>

          <div className="glass-subtle rounded-xl px-4 py-2.5 text-xs flex items-center gap-2.5">
            {aiStatus?.key_configured ? (
              <Wifi className="w-4 h-4 text-teal-700 shrink-0" />
            ) : (
              <WifiOff className="w-4 h-4 text-amber-700 shrink-0" />
            )}
            <div>
              <div className="font-semibold text-slate-800">
                وضعیت کلید آنلاین: {aiStatus?.key_configured ? 'پیکربندی‌شده' : 'تنظیم‌نشده'}
              </div>
              <div className="text-[11px] text-slate-500">حالت آفلاین همیشه آماده است</div>
            </div>
          </div>
        </div>
      </section>

      {/* Isolated 2-Column Mode Chooser */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Mode A: Online Gemini (Requires VPN in restricted networks) */}
        <div className="glass-card rounded-2xl p-6 flex flex-col justify-between space-y-4">
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-2 text-sm font-bold text-indigo-950">
                <Sparkles className="w-4 h-4 text-indigo-700" />
                حالت آنلاین با <bdi dir="ltr">Gemini API</bdi>
              </span>
              <span className="text-[11px] font-semibold text-amber-800">نیازمند دسترسی بین‌الملل / VPN</span>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              پاسخ‌های تشریحی متنوع و طبیعی فارسی سوال اول را با توجه به سن، تحصیلات، نمره شناختی (<bdi dir="ltr">MoCA/MMSE</bdi>)، مرحله بیماری و ادراک ثبت‌شده هر آزمودنی تولید می‌کند. در صورت نبود فیلترشکن، پیام راهنمای آرام نمایش می‌دهد و بقیه برنامه مختل نمی‌شود.
            </p>
          </div>

          <div className="space-y-3 pt-2 border-t border-slate-200/70">
            <div className="flex flex-wrap gap-4 text-xs text-slate-700">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeSynthetic}
                  onChange={(e) => setIncludeSynthetic(e.target.checked)}
                  className="accent-indigo-700"
                />
                شامل کوهورت شبیه‌سازی‌شده
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includePractice}
                  onChange={(e) => setIncludePractice(e.target.checked)}
                  className="accent-indigo-700"
                />
                شامل محرک‌های تمرینی
              </label>
            </div>
            <button
              type="button"
              disabled={loadingOnline || loadingOffline}
              onClick={() => void handleRunGeminiOnline()}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold bg-indigo-700 text-white rounded-xl hover:bg-indigo-800 disabled:opacity-60 transition-colors"
            >
              <Sparkles className={`w-4 h-4 ${loadingOnline ? 'opacity-80' : ''}`} />
              {loadingOnline ? 'در حال ارتباط با Gemini...' : 'تولید سوال اول با هوش مصنوعی (نیازمند VPN)'}
            </button>
          </div>
        </div>

        {/* Mode B: Offline Built-in Clinical Synthesizer (Zero VPN) */}
        <div className="glass-tint-teal rounded-2xl p-6 flex flex-col justify-between space-y-4">
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-2 text-sm font-bold text-teal-950">
                <ShieldCheck className="w-4 h-4 text-teal-700" />
                حالت آفلاین داخلی (بدون نیاز به فیلترشکن)
              </span>
              <span className="text-[11px] font-semibold text-teal-800">همیشه فعال روی سیستم شما</span>
            </div>
            <p className="text-xs text-teal-900/90 leading-relaxed">
              اگر فیلترشکن وصل نیست یا کلید <bdi dir="ltr">API</bdi> ندارید، با یک کلیک همین موتور محلی متناسب با شدت بیماری (<bdi dir="ltr">severity</bdi>)، نمره شناختی و ادراک واقعی ثبت‌شده هر شرکت‌کننده، جملات تشریحی فارسی سوال اول را بازتولید و در دیتابیس و گزارش‌ها ذخیره می‌کند.
            </p>
          </div>

          <div className="pt-2 border-t border-teal-200/80 space-y-2">
            <div className="text-[11px] text-teal-900">
              تعداد کل رکوردهای سوال اول در کوهورت فعلی:{' '}
              <bdi dir="ltr" className="font-mono font-bold">
                {q1RowsCount}
              </bdi>
            </div>
            <button
              type="button"
              disabled={loadingOffline || loadingOnline}
              onClick={() => void handleRunOfflineQ1()}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold bg-teal-700 text-white rounded-xl hover:bg-teal-800 disabled:opacity-60 transition-colors"
            >
              <RefreshCw className={`w-4 h-4 ${loadingOffline ? 'animate-spin' : ''}`} />
              {loadingOffline ? 'در حال تولید آفلاین...' : 'تولید آفلاین سوال اول (بدون نیاز به VPN)'}
            </button>
          </div>
        </div>
      </section>

      {notice && (
        <div
          className={`rounded-2xl p-4 text-xs leading-relaxed flex items-start gap-2.5 ${
            notice.tone === 'ok' ? 'glass-tint-teal text-teal-950' : 'glass-tint-amber text-amber-950'
          }`}
        >
          {notice.tone === 'ok' ? (
            <CheckCircle2 className="w-4 h-4 text-teal-700 shrink-0 mt-0.5" />
          ) : (
            <WifiOff className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
          )}
          <span>{notice.text}</span>
        </div>
      )}

      {/* Preview Table of Sample Q1 Texts */}
      {samples.length > 0 && (
        <section className="glass-card rounded-2xl p-5 space-y-3">
          <h2 className="text-sm font-bold text-slate-900">
            پیش‌نمایش پاسخ‌های تشریحی سوال اول (<bdi dir="ltr">Q1</bdi>) در دیتابیس
          </h2>
          <div className="overflow-x-auto">
            <table className="min-w-full text-xs tabular-nums">
              <thead className="bg-slate-100/70 border-b border-slate-200/80 text-slate-700">
                <tr>
                  <th className="text-right px-3 py-2">شناسه</th>
                  <th className="text-right px-3 py-2">گروه و وضعیت بالینی</th>
                  <th className="text-right px-3 py-2">محرک</th>
                  <th className="text-right px-3 py-2">پاسخ تشریحی ثبت‌شده</th>
                  <th className="text-right px-3 py-2">روش تولید</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/60">
                {samples.map((s) => (
                  <tr key={s.response_id} className="hover:bg-white/60">
                    <td className="px-3 py-2 font-mono font-semibold" dir="ltr">
                      {s.participant_id}
                    </td>
                    <td className="px-3 py-2 text-slate-600">
                      <bdi dir="ltr">{s.group_type}</bdi> · {s.age ?? '—'}س ·{' '}
                      <bdi dir="ltr">
                        {s.cognitive_test_name}={s.cognitive_score ?? '—'}
                      </bdi>
                      {s.disease_stage ? ` · ${s.disease_stage}` : ''}
                    </td>
                    <td className="px-3 py-2 font-mono text-slate-700" dir="ltr">
                      {s.stimulus_id}
                    </td>
                    <td className="px-3 py-2 text-slate-900">{s.free_text_raw}</td>
                    <td className="px-3 py-2 font-mono text-[11px] text-slate-500" dir="ltr">
                      {s.timing_method || 'simulated'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
