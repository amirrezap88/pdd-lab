import React, { useEffect, useState } from 'react';
import { GitCompare } from 'lucide-react';
import { apiStudyAction } from '../../utils/apiClient';
import { resolveInitialSyntheticScope } from '../../utils/studyRules';
import type { ActorRole } from '../../types';

interface Props {
  actorRole: ActorRole;
}

export function HumanVsModelPanel({ actorRole }: Props) {
  const [data, setData] = useState<any>(null);
  const [pddPreset, setPddPreset] = useState<'mild' | 'moderate' | 'strong'>('moderate');
  const [includeSynthetic, setIncludeSynthetic] = useState(false);
  const [scopeInitialized, setScopeInitialized] = useState(false);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function runCompare(
    runLoocv = false,
    targetPreset = pddPreset,
    targetSynthetic = includeSynthetic
  ) {
    setLoading(true);
    setErr(null);
    try {
      const res = await apiStudyAction(
        'compare_human_model',
        {
          pdd_preset: targetPreset,
          include_synthetic: targetSynthetic,
          run_loocv_fit: runLoocv,
          seed: 42,
        },
        actorRole
      );
      setData(res);
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void (async () => {
      try {
        const sRes = await apiStudyAction<any>('settings_get', {}, actorRole);
        if (resolveInitialSyntheticScope(sRes.recruitment)) {
          setIncludeSynthetic(true);
        }
      } catch {
        // Fallback to real-only filter if settings_get unavailable
      } finally {
        setScopeInitialized(true);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!scopeInitialized) return;
    void runCompare(false, pddPreset, includeSynthetic);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scopeInitialized, pddPreset, includeSynthetic]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-slate-900">مقایسه داده‌های رفتاری با مدل محاسباتی (تفکیک ۳ لایه)</h1>
        <p className="text-xs text-slate-600 mt-1 leading-relaxed">
          این صفحه به زبان ساده نشان می‌دهد پیش‌بینی کامپیوتری (لایه ۲) چقدر با پاسخ‌های ثبت‌شده برای گروه سالم (<bdi dir="ltr">HC</bdi>) و بیماران (<bdi dir="ltr">PDD</bdi>) در کوهورت فعلی (لایه ۳) هم‌خوانی دارد؛ ویژگی فیزیکی ویدیو (لایه ۱) نیز کاملاً جدا نگه داشته می‌شود.
        </p>
      </div>

      <div className="glass-card rounded-2xl p-4 flex flex-wrap items-center justify-between gap-4 text-xs">
        <div className="flex flex-wrap items-center gap-4">
          <div className="flex items-center gap-2">
            <span className="text-slate-600">شدت فرضی مدل <bdi dir="ltr">PDD</bdi>:</span>
            <select
              value={pddPreset}
              onChange={(e) => setPddPreset(e.target.value as 'mild' | 'moderate' | 'strong')}
              className="px-2.5 py-1.5 border border-slate-300/80 rounded-lg bg-white/80"
            >
              <option value="mild">خفیف (Mild)</option>
              <option value="moderate">متوسط (Moderate)</option>
              <option value="strong">شدید (Strong)</option>
            </select>
          </div>
          <label className="inline-flex items-center gap-2 font-medium text-amber-900 cursor-pointer">
            <input
              type="checkbox"
              checked={includeSynthetic}
              onChange={(e) => setIncludeSynthetic(e.target.checked)}
              className="accent-teal-700"
            />
            شامل کوهورت مجازی سفارشی (<bdi dir="ltr">TEST/SYNTHETIC</bdi>)
          </label>
        </div>

        <button
          type="button"
          disabled={loading || !scopeInitialized}
          onClick={() => void runCompare(true, pddPreset, includeSynthetic)}
          className="inline-flex items-center gap-2 px-4 py-2 font-semibold bg-teal-700 text-white rounded-xl hover:bg-teal-800 disabled:opacity-60 shadow-sm"
        >
          <GitCompare className="w-3.5 h-3.5" />
          {loading ? 'در حال تحلیل و برازش LOOCV...' : 'اجرای مقایسه + برازش اختیاری LOOCV'}
        </button>
      </div>

      {err && <div className="glass-card border-rose-300 bg-rose-50/80 text-rose-900 px-4 py-2.5 rounded-xl text-xs">{err}</div>}

      {data && (
        <div className="space-y-6">
          <div
            className={`rounded-2xl p-4 text-xs leading-relaxed ${
              data.data_sufficiency === 'insufficient'
                ? 'glass-tint-amber text-amber-950'
                : 'glass-tint-teal text-teal-950'
            }`}
          >
            <strong>وضعیت کفایت داده:</strong> {data.sufficiency_message}
          </div>

          {data.correlations && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 tabular-nums text-xs">
              <div className="glass-card rounded-2xl p-4 space-y-1">
                <div className="font-semibold text-teal-900">تطبیق مدل سالم در برابر گروه سالم (<bdi dir="ltr">HC</bdi>)</div>
                {data.correlations.hc ? (
                  <div className="font-mono text-slate-700" dir="ltr">
                    Stimuli={data.correlations.hc.n_stimuli} · MAE={data.correlations.hc.mae} · RMSE={data.correlations.hc.rmse} · r={data.correlations.hc.pearson_r ?? 'n/a'}
                  </div>
                ) : (
                  <div className="text-slate-500">داده <bdi dir="ltr">HC</bdi> کافی نیست.</div>
                )}
              </div>
              <div className="glass-card rounded-2xl p-4 space-y-1">
                <div className="font-semibold text-amber-900">تطبیق مدل فرضی <bdi dir="ltr">PDD</bdi> در برابر بیماران <bdi dir="ltr">PDD</bdi></div>
                {data.correlations.pdd ? (
                  <div className="font-mono text-slate-700" dir="ltr">
                    Stimuli={data.correlations.pdd.n_stimuli} · MAE={data.correlations.pdd.mae} · RMSE={data.correlations.pdd.rmse} · r={data.correlations.pdd.pearson_r ?? 'n/a'}
                  </div>
                ) : (
                  <div className="text-slate-500">داده <bdi dir="ltr">PDD</bdi> کافی نیست.</div>
                )}
              </div>
            </div>
          )}

          {data.loocv_fit && (
            <div className="glass-tint-teal rounded-2xl p-5 space-y-3 text-xs">
              <h2 className="text-sm font-semibold text-slate-900">
                نتایج برازش پارامتر با اعتبارسنجی متقابل (<bdi dir="ltr">LOOCV</bdi>)
              </h2>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3 tabular-nums">
                <div className="glass-subtle p-3 rounded-xl">
                  <span className="text-slate-600 block">خطای پیش از برازش (<bdi dir="ltr">Pre-Fit RMSE</bdi>)</span>
                  <span className="font-mono font-semibold text-slate-900" dir="ltr">{data.loocv_fit.pre_fit_rmse}</span>
                </div>
                <div className="glass-subtle p-3 rounded-xl">
                  <span className="text-slate-600 block">خطای درون‌نمونه‌ای پس از برازش</span>
                  <span className="font-mono font-semibold text-slate-900" dir="ltr">{data.loocv_fit.post_fit_in_sample_rmse}</span>
                </div>
                <div className="glass-subtle p-3 rounded-xl">
                  <span className="text-slate-600 block">خطای آزمون برون‌نمونه‌ای (<bdi dir="ltr">Held-Out LOOCV</bdi>)</span>
                  <span className="font-mono font-semibold text-teal-800" dir="ltr">{data.loocv_fit.held_out_loocv_rmse}</span>
                </div>
                <div className="glass-subtle p-3 rounded-xl">
                  <span className="text-slate-600 block">پارامترهای برازش‌یافته <bdi dir="ltr">PDD</bdi></span>
                  <span className="font-mono text-[11px] text-slate-800" dir="ltr">
                    noise={data.loocv_fit.fitted_params.sensory_noise}, spat={data.loocv_fit.fitted_params.spatial_integration}, att={data.loocv_fit.fitted_params.attention}
                  </span>
                </div>
              </div>
              <p className="text-amber-900">{data.loocv_fit.notice}</p>
            </div>
          )}

          {/* Stimulus-by-Stimulus Comparison Table */}
          <div className="glass-card rounded-2xl overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200/70 text-sm font-semibold text-slate-900">
              مقایسه محرک‌به‌محرک: پیش‌بینی مدل · پاسخ ثبت‌شده (تشخیص حرکت انسان <bdi dir="ltr">Q2</bdi>)
            </div>
            <div className="overflow-x-auto">
              <table className="min-w-full text-xs tabular-nums">
                <thead className="bg-slate-50 border-b border-slate-200">
                  <tr>
                    <th className="text-right px-3 py-2">محرک (لایه ۱)</th>
                    <th className="text-right px-3 py-2">مدل سالم (لایه ۲)</th>
                    <th className="text-right px-3 py-2">مدل PDD فرضی (لایه ۲)</th>
                    <th className="text-right px-3 py-2">انسان HC (لایه ۳)</th>
                    <th className="text-right px-3 py-2">انسان PDD (لایه ۳)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.combined_rows.map((r: any) => (
                    <tr key={r.stimulus_id}>
                      <td className="px-3 py-2 font-mono text-slate-900" dir="ltr">{r.stimulus_id}</td>
                      <td className="px-3 py-2 font-mono text-teal-800" dir="ltr">
                        {(r.model_healthy_q2_acc * 100).toFixed(1)}% (d&apos;={r.model_healthy_d_prime.toFixed(2)})
                      </td>
                      <td className="px-3 py-2 font-mono text-amber-800" dir="ltr">
                        {(r.model_pdd_q2_acc * 100).toFixed(1)}% (d&apos;={r.model_pdd_d_prime.toFixed(2)})
                      </td>
                      <td className="px-3 py-2 font-mono text-sky-800" dir="ltr">
                        {r.human_hc_q2_acc !== null ? `${(r.human_hc_q2_acc * 100).toFixed(1)}%` : '—'}
                      </td>
                      <td className="px-3 py-2 font-mono text-rose-800" dir="ltr">
                        {r.human_pdd_q2_acc !== null ? `${(r.human_pdd_q2_acc * 100).toFixed(1)}%` : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
