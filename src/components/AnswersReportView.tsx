import React, { useState } from 'react';
import type { SimulationReport } from '../types';
import { getFigureUrl, triggerArtifactDownload } from '../utils/apiClient';

interface AnswersReportViewProps {
  report: SimulationReport;
}

const CATEGORY_LABELS_EN: Record<string, string> = {
  stimulus_cv: 'Stimulus Properties (CV Tracking)',
  stimulus_kinematics: 'Stimulus Properties (Physical Kinematics)',
  model_prediction: 'Model Predictions (HYPOTHETICAL SIMULATION - NOT PATIENT DATA)',
  limitations: 'Scientific Scope & Limitations',
};

const CATEGORY_LABELS_FA: Record<string, string> = {
  stimulus_cv: 'ویژگی‌های محرک (ردیابی بینایی ماشین)',
  stimulus_kinematics: 'ویژگی‌های محرک (سینماتیک فیزیکی)',
  model_prediction: 'پیش‌بینی‌های مدل (شبیه‌سازی فرضی - داده بالینی بیمار نیست)',
  limitations: 'دامنه استنتاج علمی و محدودیت‌ها',
};

export const AnswersReportView: React.FC<AnswersReportViewProps> = ({ report }) => {
  const [lang, setLang] = useState<'en' | 'fa'>('fa');
  const [downloadNote, setDownloadNote] = useState<string | null>(null);
  const isFa = lang === 'fa' && Array.isArray(report.answers_fa) && report.answers_fa.length > 0;
  const items = isFa ? (report.answers_fa ?? report.answers) : report.answers;
  const catMap = isFa ? CATEGORY_LABELS_FA : CATEGORY_LABELS_EN;

  async function handleDownloadPdf() {
    setDownloadNote(null);
    try {
      const kind = isFa && report.artifacts.pdf_report_fa ? 'pdf-fa' : 'pdf';
      const res = await triggerArtifactDownload(kind);
      if (res.saved && res.filePath) {
        setDownloadNote(`فایل ذخیره شد: ${res.filePath}`);
      }
    } catch (err: any) {
      setDownloadNote(`خطا در ذخیره‌سازی PDF: ${err?.message || String(err)}`);
    }
  }

  return (
    <div className="space-y-6" dir={isFa ? 'rtl' : 'ltr'} lang={isFa ? 'fa' : 'en'}>
      <div className="border border-slate-200 bg-white rounded-md p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">
            {isFa ? 'گزارش تحلیلی پاسخ‌ها (سوال‌های ۱ تا ۹)' : 'Answer Report (Q1–Q9)'}
          </h2>
          <div className="text-xs text-slate-500 mt-1 flex flex-wrap items-center gap-2 font-mono tabular-nums" dir="ltr">
            <span>Input: {report.config.source_label}</span>
            <span aria-hidden="true">·</span>
            <span>Seed: {report.config.seed}</span>
            <span aria-hidden="true">·</span>
            <span>Trials/Cond: {report.config.n_trials}</span>
            <span aria-hidden="true">·</span>
            <span>Task: {report.config.task_mode.toUpperCase()}</span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3" dir="ltr">
          <div className="inline-flex rounded border border-slate-300 bg-slate-50 p-0.5 text-xs font-medium">
            <button
              type="button"
              onClick={() => setLang('en')}
              className={`px-3 py-1 rounded transition-colors whitespace-nowrap shrink-0 ${
                lang === 'en' ? 'bg-slate-900 text-white' : 'text-slate-700 hover:text-slate-900'
              }`}
            >
              English
            </button>
            <button
              type="button"
              onClick={() => setLang('fa')}
              className={`px-3 py-1 rounded transition-colors whitespace-nowrap shrink-0 ${
                lang === 'fa' ? 'bg-slate-900 text-white' : 'text-slate-700 hover:text-slate-900'
              }`}
            >
              فارسی
            </button>
          </div>

          <button
            type="button"
            onClick={() => void handleDownloadPdf()}
            dir={isFa ? 'rtl' : 'ltr'}
            className="px-4 py-2 text-xs font-medium bg-blue-700 text-white rounded hover:bg-blue-800 whitespace-nowrap shrink-0"
          >
            {isFa ? 'دانلود گزارش PDF فارسی' : 'Download PDF Report'}
          </button>
        </div>
      </div>

      {downloadNote && (
        <div className="border border-emerald-300 bg-emerald-50 text-emerald-900 rounded-md px-4 py-2.5 text-xs font-mono">
          {downloadNote}
        </div>
      )}

      {isFa && (
        <div className="border border-amber-300 bg-amber-50 text-amber-900 rounded-md px-4 py-3 text-xs leading-relaxed">
          <strong>تذکر اصالت علمی:</strong> تا زمانی که داده‌های رفتاری واقعی بیماران به‌صورت جداگانه وارد و برازش نشوند، تمامی نتایج مشاهده‌گر PDD <strong>شبیه‌سازی فرضی — داده بالینی بیمار نیست</strong> هستند.
        </div>
      )}

      {items.map((ans) => {
        const catLabel = catMap[ans.category] || ans.category;
        const rows = ans.numbers_table || [];
        const cols = rows.length > 0 ? Object.keys(rows[0]) : [];
        return (
          <section key={`${lang}-${ans.id}`} className="border border-slate-200 bg-white rounded-md p-6 space-y-4">
            <div className="border-b border-slate-100 pb-3">
              <div className="text-xs text-slate-500 mb-1">
                {ans.id} <span aria-hidden="true">·</span> {catLabel}
              </div>
              <h3 className="text-base font-semibold text-slate-900">
                {ans.id}. {ans.title}
              </h3>
            </div>

            <p className="text-sm leading-relaxed text-slate-800">{ans.answer}</p>

            {rows.length > 0 && (
              <div className="overflow-x-auto border border-slate-200 rounded">
                <table className="min-w-full text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200">
                    <tr>
                      {cols.map((c) => (
                        <th
                          key={c}
                          className={`${isFa ? 'text-right' : 'text-left'} px-3 py-2 font-semibold text-slate-700`}
                        >
                          {c.replace(/_/g, ' ')}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {rows.map((row, rIdx) => (
                      <tr key={rIdx} className="hover:bg-slate-50/60">
                        {cols.map((c) => (
                          <td
                            key={c}
                            className={`px-3 py-2 ${isFa ? 'text-right font-sans' : 'text-left font-mono'} tabular-nums text-slate-800`}
                          >
                            {String(row[c])}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {ans.figure && (
              <div className="pt-2">
                <img
                  src={getFigureUrl(ans.figure, `seed=${report.config.seed}&t=${encodeURIComponent(report.config.source_label)}`)}
                  alt={`${ans.id} scientific figure`}
                  referrerPolicy="no-referrer"
                  className="w-full max-w-4xl border border-slate-200 rounded bg-white"
                />
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
};
