import React from 'react';
import { Upload } from 'lucide-react';
import type { ObserverParameters } from '../types';

interface ObserverConfigPanelProps {
  healthyParams: ObserverParameters;
  pddParams: ObserverParameters;
  pddPreset: string;
  presets: Record<string, ObserverParameters>;
  onChangeHealthy: (p: ObserverParameters) => void;
  onChangePdd: (p: ObserverParameters, presetName: string) => void;
  onImportParamsFile: (file: File) => Promise<void>;
  importError: string | null;
}

const PARAM_SPECS: Array<{
  key: keyof Pick<
    ObserverParameters,
    'sensory_noise' | 'motion_sensitivity' | 'temporal_integration' | 'spatial_integration' | 'attention' | 'decision_uncertainty'
  >;
  label: string;
  min: number;
  max: number;
  step: number;
}> = [
  { key: 'sensory_noise', label: 'نویز حسی (Sensory Noise)', min: 0.05, max: 1.0, step: 0.01 },
  { key: 'motion_sensitivity', label: 'حساسیت حرکتی (Motion Sensitivity)', min: 0.1, max: 1.5, step: 0.02 },
  { key: 'temporal_integration', label: 'یکپارچه‌سازی زمانی (Temporal Integration)', min: 0.1, max: 1.0, step: 0.02 },
  { key: 'spatial_integration', label: 'یکپارچه‌سازی فضایی (Spatial Integration)', min: 0.1, max: 1.0, step: 0.02 },
  { key: 'attention', label: 'ظرفیت توجه (Attention)', min: 0.1, max: 1.0, step: 0.02 },
  { key: 'decision_uncertainty', label: 'عدم قطعیت تصمیم‌گیری (Decision Uncertainty)', min: 0.02, max: 1.0, step: 0.01 },
];

const PRESET_LABELS: Record<'mild' | 'moderate' | 'strong', string> = {
  mild: 'خفیف',
  moderate: 'متوسط',
  strong: 'شدید',
};

export const ObserverConfigPanel: React.FC<ObserverConfigPanelProps> = ({
  healthyParams,
  pddParams,
  pddPreset,
  presets,
  onChangeHealthy,
  onChangePdd,
  onImportParamsFile,
  importError,
}) => {
  return (
    <div className="space-y-6">
      <div className="glass-tint-amber px-4 py-3 rounded-2xl text-xs text-amber-950 leading-relaxed">
        <span className="font-semibold">دسته ۲: پارامترهای مشاهده‌گر محاسباتی</span>
        <span className="mx-1.5" aria-hidden="true">·</span>
        تمام پیش‌فرض‌های <bdi dir="ltr">PDD</bdi> پارامترهای فرضی مدل هستند و حقایق بالینی ثابت‌شده نیستند. در صورت داشتن پارامترهای برازش‌شده از مطالعات انسانی، فایل <bdi dir="ltr">JSON</bdi> یا <bdi dir="ltr">CSV</bdi> را در بخش زیر وارد کنید.
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="glass-card rounded-2xl p-5 space-y-4">
          <div className="border-b border-slate-200/70 pb-3">
            <h3 className="text-base font-semibold text-slate-900">مشاهده‌گر پایه سالم</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              منبع: مرجع محاسباتی سالم (مفروض مدل، نه هنجار تجربی انسان)
            </p>
          </div>
          {PARAM_SPECS.map((spec) => (
            <div key={`h-${spec.key}`} className="space-y-1">
              <div className="flex justify-between text-xs">
                <label htmlFor={`healthy-${spec.key}`} className="font-medium text-slate-700">
                  {spec.label}
                </label>
                <span className="font-mono tabular-nums text-slate-900" dir="ltr">
                  {Number(healthyParams[spec.key]).toFixed(2)}
                </span>
              </div>
              <input
                id={`healthy-${spec.key}`}
                type="range"
                min={spec.min}
                max={spec.max}
                step={spec.step}
                value={healthyParams[spec.key]}
                onChange={(e) =>
                  onChangeHealthy({
                    ...healthyParams,
                    [spec.key]: Number(e.target.value),
                  })
                }
                className="w-full accent-teal-700"
              />
            </div>
          ))}
        </div>

        <div className="glass-card rounded-2xl p-5 space-y-4">
          <div className="border-b border-slate-200/70 pb-3 flex flex-wrap items-start justify-between gap-3">
            <div>
              <h3 className="text-base font-semibold text-slate-900">
                مشاهده‌گر محاسباتی <bdi dir="ltr">PDD</bdi>
              </h3>
              <p className="text-xs text-amber-800 mt-0.5">
                {pddParams.provenance === 'empirical_imported'
                  ? `پارامتر واردشده از مطالعه تجربی · ${pddParams.provenance_note}`
                  : 'شبیه‌سازی فرضی — پارامترهای مفروض مدل، نه داده بالینی بیمار'}
              </p>
            </div>
            <div className="flex items-center gap-1 glass-subtle p-1 rounded-xl">
              {(['mild', 'moderate', 'strong'] as const).map((presetKey) => (
                <button
                  key={presetKey}
                  type="button"
                  onClick={() => {
                    if (presets[presetKey]) {
                      onChangePdd(presets[presetKey], presetKey);
                    }
                  }}
                  className={`px-2.5 py-1 text-xs font-medium rounded whitespace-nowrap shrink-0 transition-colors ${
                    pddPreset === presetKey
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {PRESET_LABELS[presetKey]}
                </button>
              ))}
            </div>
          </div>

          {PARAM_SPECS.map((spec) => (
            <div key={`p-${spec.key}`} className="space-y-1">
              <div className="flex justify-between text-xs">
                <label htmlFor={`pdd-${spec.key}`} className="font-medium text-slate-700">
                  {spec.label}
                </label>
                <span className="font-mono tabular-nums text-slate-900" dir="ltr">
                  {Number(pddParams[spec.key]).toFixed(2)}
                </span>
              </div>
              <input
                id={`pdd-${spec.key}`}
                type="range"
                min={spec.min}
                max={spec.max}
                step={spec.step}
                value={pddParams[spec.key]}
                onChange={(e) =>
                  onChangePdd(
                    {
                      ...pddParams,
                      provenance: pddParams.provenance === 'empirical_imported' ? 'empirical_imported' : 'custom',
                      [spec.key]: Number(e.target.value),
                    },
                    'custom'
                  )
                }
                className="w-full accent-amber-600"
              />
            </div>
          ))}

          <div className="pt-2 border-t border-slate-200">
            <label className="inline-flex items-center gap-2 px-3 py-2 text-xs font-medium border border-slate-300 rounded bg-slate-50 hover:bg-slate-100 text-slate-800 cursor-pointer whitespace-nowrap">
              <Upload className="w-3.5 h-3.5" />
              ورود پارامترهای تجربی PDD (JSON / CSV)
              <input
                type="file"
                accept=".json,.csv"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void onImportParamsFile(file);
                }}
              />
            </label>
            {importError && <p className="text-xs text-rose-700 mt-2">{importError}</p>}
          </div>
        </div>
      </div>
    </div>
  );
};
