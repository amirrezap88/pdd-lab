import React, { useMemo, useState } from 'react';
import { ArrowLeft, Code2, Cpu, Eye, GitBranch, Sliders } from 'lucide-react';
import {
  evaluatePddRithmCascade,
  type ClinicalProfileInput,
} from '../../utils/pddRithmMath';

interface ParamFormulaSpec {
  key: keyof ReturnType<typeof evaluatePddRithmCascade>['observer'];
  titleFa: string;
  symbolEn: string;
  codeModule: string;
  hcTypical: string;
  pddRange: string;
  howComputedInCode: string;
  effectOnPerceptionFa: string;
}

const PARAM_EXPLANATIONS: ParamFormulaSpec[] = [
  {
    key: 'sensory_noise',
    titleFa: 'نویز حسی درون‌زا',
    symbolEn: 'sensory_noise',
    codeModule: 'models/observer.py : L123-124',
    hcTypical: '0.14',
    pddRange: '0.25 – 0.56',
    howComputedInCode:
      'noise_sigma_px = observer.sensory_noise * 0.11 * rms; noisy = attended + rng.normal(0, noise_sigma_px)',
    effectOnPerceptionFa:
      'روی تک‌تک نقاط دیده‌شده خطای تصادفی گوسی اضافه می‌کند؛ هرچه بیشتر شود، استخوان‌بندی نقاط (bone rigidity) و نرمی سرعت کاهش می‌یابد و فرد حرکت را پرش‌دار می‌بیند.',
  },
  {
    key: 'attention',
    titleFa: 'ظرفیت توجه انتخابی',
    symbolEn: 'attention',
    codeModule: 'models/observer.py : L107-120',
    hcTypical: '0.96',
    pddRange: '0.48 – 0.80',
    howComputedInCode:
      'mask = rng.random(n_pts) < clip(observer.attention, 0.12, 1.0); point_coverage = n_att / ref_n',
    effectOnPerceptionFa:
      'احتمال رصد شدن هر یک از ۱۳ نقطه مفصل را در هر آزمون تعیین می‌کند؛ افت توجه باعث می‌شود زیرمجموعه‌ای از نقاط از قلم بیفتند و spatial_cue به توان 0.48 افت کند.',
  },
  {
    key: 'spatial_integration',
    titleFa: 'یکپارچه‌سازی فضایی فرم',
    symbolEn: 'spatial_integration',
    codeModule: 'models/observer.py : L195-200',
    hcTypical: '0.95',
    pddRange: '0.40 – 0.78',
    howComputedInCode:
      'spatial_cue = spatial_raw * observer.spatial_integration * (point_coverage ** 0.48) * (0.35 + 0.65 * dur_factor)',
    effectOnPerceptionFa:
      'بیشترین وزن (۷۶٪) را در سیگنال تصمیم دارد و نشان می‌دهد مغز چقدر موفق می‌شود نقاط مجزا را به یک پیکربندی کامل انسانی (Global Form) پیوند دهد.',
  },
  {
    key: 'temporal_integration',
    titleFa: 'یکپارچه‌سازی زمانی گام',
    symbolEn: 'temporal_integration',
    codeModule: 'models/observer.py : L190-224',
    hcTypical: '0.94',
    pddRange: '0.38 – 0.74',
    howComputedInCode:
      'eff_tau = max(0.14, 0.34 / max(0.18, temporal_integration)); temporal_cue = (0.55*periodicity + 0.45*smoothness) * temporal_integration * dur_factor',
    effectOnPerceptionFa:
      'پنجره زمانی تجمیع اطلاعات بین فریم‌ها (eff_tau) را مشخص می‌کند؛ افت آن باعث می‌شود ریتم متناوب گام (FFT 0.4–4.0 Hz) ضعیف‌تر استخراج شود.',
  },
  {
    key: 'motion_sensitivity',
    titleFa: 'حساسیت به حرکت موضعی',
    symbolEn: 'motion_sensitivity',
    codeModule: 'models/observer.py : L143-145',
    hcTypical: '0.96',
    pddRange: '0.42 – 0.78',
    howComputedInCode:
      'motion_cue = clip((0.72 * smoothness + 0.28 * speed_stability) * observer.motion_sensitivity, 0.0, 1.5)',
    effectOnPerceptionFa:
      'حساسیت مسیرهای موضعی سرعت نقاط را تقویت یا تضعیف می‌کند و در دقت تشخیص جهت و سرعت حرکت (سوال ۳ و ۴) بازتاب پیدا می‌کند.',
  },
  {
    key: 'decision_uncertainty',
    titleFa: 'عدم قطعیت تصمیم‌گیری',
    symbolEn: 'decision_uncertainty',
    codeModule: 'models/observer.py : L255-256',
    hcTypical: '0.11',
    pddRange: '0.20 – 0.48',
    howComputedInCode:
      'decision_noise = rng.normal(0.0, observer.decision_uncertainty * 0.11); DV = internal_signal + decision_noise',
    effectOnPerceptionFa:
      'نویز مرحله نهایی قضاوت را کنترل می‌کند؛ حتی اگر سیگنال حسی خوب باشد، بالا بودن عدم قطعیت باعث خطای تصادفی در پاسخ بله/خیر و طولانی شدن زمان واکنش (RT) می‌شود.',
  },
];

export function PddRithmPanel() {
  const [clinical, setClinical] = useState<ClinicalProfileInput>({
    groupType: 'PDD',
    age: 73,
    cognitiveScore: 16,
    diseaseStage: 'H&Y Stage 3',
    medicationState: 'ON',
  });

  const breakdown = useMemo(() => evaluatePddRithmCascade(clinical), [clinical]);
  const hcRef = useMemo(
    () =>
      evaluatePddRithmCascade({
        groupType: 'HC',
        age: 66,
        cognitiveScore: 28,
        diseaseStage: 'H&Y Stage 1',
        medicationState: 'NA',
      }),
    []
  );

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <section className="glass-card rounded-2xl p-6 lg:p-7 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-2 text-xs font-semibold text-teal-800">
              <Cpu className="w-4 h-4" />
              <span>موتور توضیح الگوریتم شبیه‌سازی · </span>
              <bdi dir="ltr" className="font-mono font-bold text-slate-900">
                pdd rithm
              </bdi>
            </div>
            <h1 className="text-xl lg:text-2xl font-bold text-slate-900">
              معماری ریاضی و برنامه‌نویسی شبیه‌ساز{' '}
              <bdi dir="ltr" className="font-mono text-teal-800">
                pdd rithm
              </bdi>
            </h1>
            <p className="text-xs lg:text-sm text-slate-600 leading-relaxed max-w-4xl">
              این صفحه دقیقاً نشان می‌دهد که نرم‌افزار در کد <bdi dir="ltr" className="font-mono">Python</bdi> چگونه ویژگی‌های بالینی هر فرد (سن، نمره{' '}
              <bdi dir="ltr" className="font-mono">MoCA/MMSE</bdi>، مرحله <bdi dir="ltr" className="font-mono">H&amp;Y</bdi> و وضعیت دارو) را به پارامترهای عصب‌محاسباتی تبدیل می‌کند و هر پارامتر چگونه روی خروجی پاسخ‌ها و زمان واکنش اثر می‌گذارد.
            </p>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() =>
                setClinical({
                  groupType: 'HC',
                  age: 66,
                  cognitiveScore: 28,
                  diseaseStage: 'H&Y Stage 1',
                  medicationState: 'NA',
                })
              }
              className="px-3 py-1.5 text-xs font-semibold rounded-xl glass-subtle text-teal-900 hover:bg-white/90 transition-colors"
            >
              پیش‌تنظیم سالمند سالم (<bdi dir="ltr">HC</bdi>)
            </button>
            <button
              type="button"
              onClick={() =>
                setClinical({
                  groupType: 'PDD',
                  age: 74,
                  cognitiveScore: 14,
                  diseaseStage: 'H&Y Stage 3.5',
                  medicationState: 'OFF',
                })
              }
              className="px-3 py-1.5 text-xs font-semibold rounded-xl glass-tint-amber text-amber-950 hover:opacity-90 transition-opacity"
            >
              پیش‌تنظیم <bdi dir="ltr">PDD</bdi> شدید (<bdi dir="ltr">OFF</bdi>)
            </button>
          </div>
        </div>

        {/* 4-Stage Horizontal Execution Flow */}
        <div className="grid grid-cols-1 md:grid-cols-4 gap-3 pt-3 border-t border-slate-200/70 text-xs">
          {[
            {
              step: 'مرحله ۱ · پروفایل بالینی',
              fn: 'virtual_cohort.py',
              desc: 'ترکیب سن، نمره شناختی، مرحله بیماری و دارو به شاخص severity بین ۰ تا ۱.',
            },
            {
              step: 'مرحله ۲ · بردار مشاهده‌گر',
              fn: '_derive_observer_params',
              desc: 'درونی‌یابی خطی بین مدل خفیف و شدید برای ۶ پارامتر حسی و شناختی.',
            },
            {
              step: 'مرحله ۳ · استخراج نشانه‌های حرکتی',
              fn: 'models/observer.py',
              desc: 'اعمال توجه روی نقاط، افزودن نویز گوسی و وزن‌دهی ۷۶٪ فضایی + ۱۶٪ زمانی + ۸٪ حرکتی.',
            },
            {
              step: 'مرحله ۴ · تصمیم و زمان واکنش',
              fn: '_simulate_trial_responses',
              desc: 'تبدیل متغیر تصمیم DV به احتمال پاسخ درست، شاخص d-prime و زمان RT.',
            },
          ].map((stage, i) => (
            <div key={stage.step} className="glass-subtle rounded-xl p-3.5 space-y-1">
              <div className="flex items-center justify-between text-teal-900 font-bold">
                <span>{stage.step}</span>
                {i < 3 && <ArrowLeft className="w-3.5 h-3.5 hidden md:inline text-slate-400" />}
              </div>
              <div className="font-mono text-[11px] text-sky-800" dir="ltr">
                {stage.fn}
              </div>
              <p className="text-[11px] text-slate-600 leading-relaxed">{stage.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Interactive Parameter Sandbox */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Controls */}
        <div className="lg:col-span-5 glass-card rounded-2xl p-5 space-y-4">
          <div className="flex items-center gap-2 border-b border-slate-200/70 pb-3">
            <Sliders className="w-4 h-4 text-teal-700" />
            <h2 className="text-sm font-bold text-slate-900">آزمایشگاه زنده تغییر پارامترهای بالینی</h2>
          </div>

          <div className="grid grid-cols-2 gap-3 text-xs">
            <div>
              <label className="block text-slate-600 mb-1">گروه فرد</label>
              <select
                value={clinical.groupType}
                onChange={(e) => {
                  const g = e.target.value as 'HC' | 'PDD';
                  setClinical({
                    ...clinical,
                    groupType: g,
                    cognitiveScore: g === 'HC' ? Math.max(24, clinical.cognitiveScore) : Math.min(22, clinical.cognitiveScore),
                    medicationState: g === 'HC' ? 'NA' : 'ON',
                  });
                }}
                className="w-full px-2.5 py-1.5 border border-slate-300/80 rounded-lg bg-white/80"
              >
                <option value="HC">سالمند سالم (HC)</option>
                <option value="PDD">بیمار دمانس پارکینسون (PDD)</option>
              </select>
            </div>
            <div>
              <label className="block text-slate-600 mb-1">وضعیت دارو (<bdi dir="ltr">Medication</bdi>)</label>
              <select
                value={clinical.medicationState}
                disabled={clinical.groupType === 'HC'}
                onChange={(e) => setClinical({ ...clinical, medicationState: e.target.value as any })}
                className="w-full px-2.5 py-1.5 border border-slate-300/80 rounded-lg bg-white/80 disabled:opacity-50"
              >
                <option value="ON">ON (پاسخ دارویی پایدار)</option>
                <option value="ON (نوسان حرکتی)">ON (نوسان حرکتی · +0.05)</option>
                <option value="OFF">OFF (بدون دارو · +0.12)</option>
                <option value="NA">NA (سالمند سالم)</option>
              </select>
            </div>
          </div>

          <div className="space-y-3 text-xs pt-1">
            <div>
              <div className="flex justify-between mb-1">
                <label className="font-medium text-slate-700">
                  نمره شناختی (<bdi dir="ltr">MoCA / MMSE</bdi>)
                </label>
                <span className="font-mono font-bold text-slate-900" dir="ltr">
                  {clinical.cognitiveScore} / 30
                </span>
              </div>
              <input
                type="range"
                min={6}
                max={30}
                step={1}
                value={clinical.cognitiveScore}
                onChange={(e) => setClinical({ ...clinical, cognitiveScore: Number(e.target.value) })}
                className="w-full accent-teal-700"
              />
            </div>

            <div>
              <div className="flex justify-between mb-1">
                <label className="font-medium text-slate-700">سن فرد (سال)</label>
                <span className="font-mono font-bold text-slate-900" dir="ltr">
                  {clinical.age} yrs
                </span>
              </div>
              <input
                type="range"
                min={55}
                max={90}
                step={1}
                value={clinical.age}
                onChange={(e) => setClinical({ ...clinical, age: Number(e.target.value) })}
                className="w-full accent-sky-700"
              />
            </div>

            {clinical.groupType === 'PDD' && (
              <div>
                <label className="block font-medium text-slate-700 mb-1">
                  مرحله حرکتی بیماری (<bdi dir="ltr">H&amp;Y Stage</bdi>)
                </label>
                <select
                  value={clinical.diseaseStage}
                  onChange={(e) => setClinical({ ...clinical, diseaseStage: e.target.value as any })}
                  className="w-full px-2.5 py-1.5 border border-slate-300/80 rounded-lg bg-white/80 font-mono"
                  dir="ltr"
                >
                  <option value="H&Y Stage 1">H&amp;Y Stage 1 (stage_factor = 0.22)</option>
                  <option value="H&Y Stage 2">H&amp;Y Stage 2 (stage_factor = 0.34)</option>
                  <option value="H&Y Stage 2.5">H&amp;Y Stage 2.5 (stage_factor = 0.46)</option>
                  <option value="H&Y Stage 3">H&amp;Y Stage 3 (stage_factor = 0.62)</option>
                  <option value="H&Y Stage 3.5">H&amp;Y Stage 3.5 (stage_factor = 0.75)</option>
                  <option value="H&Y Stage 4">H&amp;Y Stage 4 (stage_factor = 0.88)</option>
                </select>
              </div>
            )}
          </div>

          {/* Code Equation Box */}
          <div className="rounded-xl bg-slate-900 text-slate-100 p-4 space-y-2 text-[11px] font-mono" dir="ltr">
            <div className="flex items-center gap-1.5 text-teal-300 font-semibold">
              <Code2 className="w-3.5 h-3.5" />
              <span>study_core/virtual_cohort.py (Active Formula)</span>
            </div>
            {clinical.groupType === 'HC' ? (
              <pre className="whitespace-pre-wrap leading-relaxed text-slate-200">{`cog_norm = clip(${clinical.cognitiveScore} / 30.0, 0.25, 1.0) = ${breakdown.cogNorm.toFixed(3)}
age_penalty = clip((${clinical.age} - 60) / 80, 0, 0.22) = ${breakdown.agePenalty.toFixed(3)}
severity = clip((1 - cog_norm)*0.4 + age_penalty*0.35, 0, 0.25)
         = ${breakdown.severity.toFixed(3)}`}</pre>
            ) : (
              <pre className="whitespace-pre-wrap leading-relaxed text-slate-200">{`cog_imp = clip((26 - ${clinical.cognitiveScore}) / 18, 0.10, 1.0) = ${breakdown.cogImpairment.toFixed(3)}
stage_f = ${breakdown.stageFactor.toFixed(2)} | age_p = ${breakdown.agePenalty.toFixed(3)} | med_p = ${breakdown.medPenalty.toFixed(2)}
severity = clip(0.45*cog_imp + 0.40*stage_f + 0.15*age_p + med_p)
         = ${breakdown.severity.toFixed(3)}`}</pre>
            )}
          </div>
        </div>

        {/* Right: Real-Time Calculated Outputs */}
        <div className="lg:col-span-7 space-y-4">
          <div className="glass-card rounded-2xl p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200/70 pb-3">
              <div className="flex items-center gap-2">
                <Eye className="w-4 h-4 text-teal-700" />
                <h2 className="text-sm font-bold text-slate-900">خروجی محاسبه‌شده در مدل (در لحظه)</h2>
              </div>
              <span className="font-mono text-xs font-bold text-slate-800" dir="ltr">
                severity = {breakdown.severity.toFixed(3)}
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 tabular-nums text-xs">
              <div className="glass-tint-teal rounded-xl p-3">
                <span className="text-teal-900/80 block">دقت پیش‌بینی <bdi dir="ltr">Q2</bdi></span>
                <span className="text-lg font-mono font-bold text-teal-950 block mt-0.5" dir="ltr">
                  {(breakdown.pQ2Biological * 100).toFixed(1)}%
                </span>
                <span className="text-[10px] font-mono text-teal-800" dir="ltr">
                  Ref HC: {(hcRef.pQ2Biological * 100).toFixed(1)}%
                </span>
              </div>
              <div className="glass-tint-sky rounded-xl p-3">
                <span className="text-sky-900/80 block">شاخص <bdi dir="ltr">d-prime</bdi></span>
                <span className="text-lg font-mono font-bold text-sky-950 block mt-0.5" dir="ltr">
                  {breakdown.estimatedDPrime.toFixed(2)}
                </span>
                <span className="text-[10px] font-mono text-sky-800" dir="ltr">
                  Ref HC: {hcRef.estimatedDPrime.toFixed(2)}
                </span>
              </div>
              <div className="glass-subtle rounded-xl p-3">
                <span className="text-slate-600 block">سیگنال درونی (<bdi dir="ltr">DV</bdi>)</span>
                <span className="text-lg font-mono font-bold text-slate-900 block mt-0.5" dir="ltr">
                  {breakdown.internalSignalMean.toFixed(3)}
                </span>
                <span className="text-[10px] font-mono text-slate-500" dir="ltr">
                  Scrambled: {breakdown.scrambledSignalMean.toFixed(3)}
                </span>
              </div>
              <div className="glass-tint-amber rounded-xl p-3">
                <span className="text-amber-900/80 block">زمان پایه (<bdi dir="ltr">RT</bdi>)</span>
                <span className="text-lg font-mono font-bold text-amber-950 block mt-0.5" dir="ltr">
                  {Math.round(breakdown.expectedBaseRtMs)} ms
                </span>
                <span className="text-[10px] font-mono text-amber-800" dir="ltr">
                  Ref HC: {Math.round(hcRef.expectedBaseRtMs)} ms
                </span>
              </div>
            </div>

            {/* 6 Interpolated Observer Parameters Progress Bars */}
            <div className="space-y-2.5 pt-2">
              <div className="text-xs font-semibold text-slate-800">مقدار ۶ پارامتر مدل پس از درونی‌یابی:</div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs tabular-nums">
                {PARAM_EXPLANATIONS.map((p) => {
                  const val = breakdown.observer[p.key];
                  const hcVal = hcRef.observer[p.key];
                  const pct = Math.min(100, Math.max(5, val * 100));
                  return (
                    <div key={p.key} className="glass-subtle rounded-xl p-3 space-y-1.5">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-slate-800">{p.titleFa}</span>
                        <span className="font-mono font-bold text-slate-900" dir="ltr">
                          {val.toFixed(3)}
                        </span>
                      </div>
                      <div className="h-2 rounded-md bg-slate-200/80 overflow-hidden">
                        <div
                          className={`h-full transition-all ${
                            p.key === 'sensory_noise' || p.key === 'decision_uncertainty'
                              ? 'bg-amber-600'
                              : 'bg-teal-700'
                          }`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                      <div className="flex justify-between text-[10px] font-mono text-slate-500" dir="ltr">
                        <span>{p.symbolEn}</span>
                        <span>HC Ref: {hcVal.toFixed(3)}</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Sub-task Accuracy Row */}
            <div className="glass-subtle rounded-xl p-3.5 grid grid-cols-3 gap-3 text-center text-xs tabular-nums">
              <div>
                <span className="text-slate-500 block">تشخیص سرعت (<bdi dir="ltr">Q3</bdi>)</span>
                <span className="font-mono font-bold text-slate-900" dir="ltr">
                  {(breakdown.pQ3Speed * 100).toFixed(1)}%
                </span>
              </div>
              <div>
                <span className="text-slate-500 block">تشخیص جهت (<bdi dir="ltr">Q4</bdi>)</span>
                <span className="font-mono font-bold text-slate-900" dir="ltr">
                  {(breakdown.pQ4Direction * 100).toFixed(1)}%
                </span>
              </div>
              <div>
                <span className="text-slate-500 block">راه رفتن یا دویدن (<bdi dir="ltr">Q5</bdi>)</span>
                <span className="font-mono font-bold text-slate-900" dir="ltr">
                  {(breakdown.pQ5Activity * 100).toFixed(1)}%
                </span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Complete Code & Variable Reference Cards */}
      <section className="glass-card rounded-2xl p-6 space-y-4">
        <div className="flex items-center gap-2 border-b border-slate-200/70 pb-3">
          <GitBranch className="w-4 h-4 text-teal-700" />
          <h2 className="text-base font-bold text-slate-900">
            مرجع دقیق: هر پارامتر چگونه در برنامه‌نویسی اعمال می‌شود؟
          </h2>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {PARAM_EXPLANATIONS.map((item) => (
            <article key={item.key} className="glass-subtle rounded-xl p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-slate-900">{item.titleFa}</h3>
                <bdi dir="ltr" className="font-mono text-xs font-semibold text-teal-800">
                  {item.symbolEn}
                </bdi>
              </div>
              <div className="flex flex-wrap gap-3 text-[11px] font-mono text-slate-500" dir="ltr">
                <span>{item.codeModule}</span>
                <span>|</span>
                <span>HC: {item.hcTypical}</span>
                <span>|</span>
                <span>PDD: {item.pddRange}</span>
              </div>
              <pre
                className="rounded-lg bg-slate-900 text-emerald-300 p-2.5 text-[11px] font-mono overflow-x-auto leading-relaxed"
                dir="ltr"
              >
                {item.howComputedInCode}
              </pre>
              <p className="text-xs text-slate-700 leading-relaxed">{item.effectOnPerceptionFa}</p>
            </article>
          ))}
        </div>
      </section>
    </div>
  );
}
