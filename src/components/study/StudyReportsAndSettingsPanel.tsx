import React, { useEffect, useState } from 'react';
import { Database, Download, RotateCcw, Save } from 'lucide-react';
import { apiStudyAction, getStudyFigureUrl, triggerStudyExportDownload } from '../../utils/apiClient';
import { resolveInitialSyntheticScope } from '../../utils/studyRules';
import type { ActorRole, StudySettings } from '../../types';

interface Props {
  actorRole: ActorRole;
}

export function StudyReportsAndSettingsPanel({ actorRole }: Props) {
  const [settings, setSettings] = useState<StudySettings | null>(null);
  const [backups, setBackups] = useState<Array<{ filename: string; size_bytes: number; modified_at: string }>>([]);
  const [logs, setLogs] = useState<{ event_logs: any[]; response_audit_log: any[] }>({ event_logs: [], response_audit_log: [] });
  const [exportBundle, setExportBundle] = useState<any>(null);
  const [includeSyntheticInExport, setIncludeSyntheticInExport] = useState(false);
  const [scopeInitialized, setScopeInitialized] = useState(false);
  const [loading, setLoading] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  async function refreshAll() {
    setErr(null);
    try {
      const [sRes, bRes, lRes] = await Promise.all([
        apiStudyAction<any>('settings_get', {}, actorRole),
        apiStudyAction<any>('backup_list', {}, actorRole),
        apiStudyAction<any>('audit_logs', { limit: 40 }, actorRole),
      ]);
      setSettings(sRes.settings);
      setBackups(bRes.backups || []);
      setLogs(lRes);
      if (!scopeInitialized && resolveInitialSyntheticScope(sRes.recruitment)) {
        setIncludeSyntheticInExport(true);
      }
      setScopeInitialized(true);
    } catch (e: any) {
      setErr(e.message);
    }
  }

  useEffect(() => {
    void refreshAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handleSaveSettings(e: React.FormEvent) {
    e.preventDefault();
    if (!settings) return;
    setLoading(true);
    setErr(null);
    setMsg(null);
    try {
      const res = await apiStudyAction('settings_update', settings as any, actorRole);
      setSettings(res.settings);
      setMsg('تنظیمات پروتکل آزمایش و سوالات با موفقیت ذخیره شد.');
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setLoading(false);
    }
  }

  async function handleExportStudyBundle() {
    setLoading(true);
    setErr(null);
    setMsg(null);
    try {
      const res = await apiStudyAction(
        'export_bundle',
        { include_synthetic: includeSyntheticInExport, pdd_preset: 'moderate' },
        actorRole
      );
      setExportBundle(res);
      setMsg('گزارش‌های جامع Excel، CSV، PDF فارسی و انگلیسی و شکل‌های ۲۰۰ DPI آماده دانلود شدند.');
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setLoading(false);
    }
  }

  async function handleCreateBackup() {
    setErr(null);
    setMsg(null);
    try {
      const res = await apiStudyAction('backup_create', { reason: 'manual_ui_snapshot' }, actorRole);
      setMsg(`پشتیبان غیرمخرب پایگاه داده با موفقیت ایجاد شد: ${res.filename}`);
      await refreshAll();
    } catch (e: any) {
      setErr(e.message);
    }
  }

  async function handleRestoreBackup(filename: string) {
    setErr(null);
    setMsg(null);
    try {
      await apiStudyAction('backup_restore', { filename }, actorRole);
      setMsg(`پایگاه داده به نسخه ${filename} بازگردانده شد.`);
      await refreshAll();
    } catch (e: any) {
      setErr(e.message);
    }
  }

  async function handleDownloadStudyExport(
    kind:
      | 'xlsx'
      | 'raw-csv'
      | 'cleaned-csv'
      | 'stats-csv'
      | 'pdf-fa'
      | 'pdf-en'
      | 'html-fa'
      | 'html-en'
      | 'md-fa'
      | 'md-en'
      | 'figure'
      | 'backup',
    filename?: string
  ) {
    setErr(null);
    try {
      const res = await triggerStudyExportDownload(kind, filename);
      if (res.saved && res.filePath) {
        setMsg(`فایل خروجی با موفقیت ذخیره شد: ${res.filePath}`);
      }
    } catch (e: any) {
      setErr(e?.message || 'خطا در دانلود فایل خروجی');
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-slate-900">خروجی گزارش‌های رفتاری همه‌فهم، تنظیمات پروتکل و پشتیبان‌گیری</h1>
        <p className="text-xs text-slate-600 mt-1 leading-relaxed">
          تولید گزارش <bdi dir="ltr">PDF</bdi> فارسی (فونت <bdi dir="ltr">B Nazanin 12pt</bdi>)، <bdi dir="ltr">PDF</bdi> انگلیسی (<bdi dir="ltr">Times New Roman 12pt</bdi>)، اکسل چندبرگی، <bdi dir="ltr">HTML</bdi>، <bdi dir="ltr">Markdown</bdi> و <bdi dir="ltr">CSV</bdi>.
        </p>
      </div>

      {err && <div className="glass-card border-rose-300 bg-rose-50/80 text-rose-900 px-4 py-2.5 rounded-xl text-xs text-right">{err}</div>}
      {msg && <div className="glass-card border-emerald-300 bg-emerald-50/80 text-emerald-900 px-4 py-2.5 rounded-xl text-xs text-right">{msg}</div>}

      {/* Study Exports Generator */}
      <div className="glass-card rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-sm font-semibold text-slate-900">تولید بسته جامع گزارش‌های مطالعه (مناسب خوانندگان غیرمتخصص و پژوهشگران)</h2>
          <div className="flex flex-wrap items-center gap-4 text-xs">
            <label className="inline-flex items-center gap-2 text-amber-900 cursor-pointer">
              <input
                type="checkbox"
                checked={includeSyntheticInExport}
                onChange={(e) => setIncludeSyntheticInExport(e.target.checked)}
                className="accent-teal-700"
              />
              شامل رکوردهای کوهورت خودکار (<bdi dir="ltr">TEST/SYNTHETIC</bdi>)
            </label>
            <button
              type="button"
              disabled={loading || !scopeInitialized}
              onClick={() => void handleExportStudyBundle()}
              className="px-4 py-2 bg-teal-700 text-white rounded-xl font-semibold hover:bg-teal-800 disabled:opacity-60 shadow-sm"
            >
              تولید بسته کامل خروجی
            </button>
          </div>
        </div>

        {exportBundle && (
          <div className="space-y-4 pt-3 border-t border-slate-200/70">
            {exportBundle.plain_summary?.fa_takeaways && (
              <div className="glass-tint-teal rounded-xl p-4 space-y-1.5 text-xs text-teal-950">
                <p className="font-bold">پیش‌نمایش خلاصه همه‌فهم درج‌شده درون گزارش‌ها:</p>
                <ul className="list-disc pr-5 space-y-1">
                  {exportBundle.plain_summary.fa_takeaways.map((line: string, idx: number) => (
                    <li key={idx}>{line}</li>
                  ))}
                </ul>
              </div>
            )}

            <div className="flex flex-wrap gap-2 text-xs">
              <button
                type="button"
                onClick={() => void handleDownloadStudyExport('xlsx', 'PDD_Human_Behavioral_Study_Export.xlsx')}
                className="inline-flex items-center gap-1.5 px-3 py-2 bg-emerald-700 text-white rounded-lg font-semibold hover:bg-emerald-800"
              >
                <Download className="w-3.5 h-3.5" />
                دانلود اکسل چندبرگی (XLSX)
              </button>
              {exportBundle.files?.pdf_fa && (
                <button
                  type="button"
                  onClick={() => void handleDownloadStudyExport('pdf-fa', 'PDD_Behavioral_Study_Report_fa.pdf')}
                  className="inline-flex items-center gap-1.5 px-3 py-2 bg-teal-700 text-white rounded-lg font-semibold hover:bg-teal-800"
                >
                  <Download className="w-3.5 h-3.5" />
                  گزارش PDF فارسی (B Nazanin 12pt)
                </button>
              )}
              <button
                type="button"
                onClick={() => void handleDownloadStudyExport('pdf-en', 'PDD_Behavioral_Study_Report_en.pdf')}
                className="inline-flex items-center gap-1.5 px-3 py-2 bg-slate-900 text-white rounded-lg font-semibold hover:bg-slate-800"
              >
                <Download className="w-3.5 h-3.5" />
                گزارش PDF انگلیسی (Times New Roman 12pt)
              </button>
              <button
                type="button"
                onClick={() => void handleDownloadStudyExport('html-fa', 'PDD_Behavioral_Study_Report_fa.html')}
                className="inline-flex items-center gap-1.5 px-3 py-2 border border-slate-300 bg-white rounded-lg hover:bg-slate-50"
              >
                <Download className="w-3.5 h-3.5" />
                HTML فارسی
              </button>
              <button
                type="button"
                onClick={() => void handleDownloadStudyExport('html-en', 'PDD_Behavioral_Study_Report_en.html')}
                className="inline-flex items-center gap-1.5 px-3 py-2 border border-slate-300 bg-white rounded-lg hover:bg-slate-50"
              >
                <Download className="w-3.5 h-3.5" />
                HTML انگلیسی
              </button>
              <button
                type="button"
                onClick={() => void handleDownloadStudyExport('md-fa', 'PDD_Behavioral_Study_Report_fa.md')}
                className="inline-flex items-center gap-1.5 px-3 py-2 border border-slate-300 bg-white rounded-lg hover:bg-slate-50"
              >
                <Download className="w-3.5 h-3.5" />
                Markdown فارسی
              </button>
              <button
                type="button"
                onClick={() => void handleDownloadStudyExport('md-en', 'PDD_Behavioral_Study_Report_en.md')}
                className="inline-flex items-center gap-1.5 px-3 py-2 border border-slate-300 bg-white rounded-lg hover:bg-slate-50"
              >
                <Download className="w-3.5 h-3.5" />
                Markdown انگلیسی
              </button>
              <button
                type="button"
                onClick={() => void handleDownloadStudyExport('stats-csv', 'study_question_statistics.csv')}
                className="inline-flex items-center gap-1.5 px-3 py-2 border border-slate-300 bg-white rounded-lg hover:bg-slate-50"
              >
                <Download className="w-3.5 h-3.5" />
                CSV آمار مقایسه گروه‌ها
              </button>
              <button
                type="button"
                onClick={() => void handleDownloadStudyExport('raw-csv', 'study_raw_responses.csv')}
                className="inline-flex items-center gap-1.5 px-3 py-2 border border-slate-300 bg-white rounded-lg hover:bg-slate-50"
              >
                <Download className="w-3.5 h-3.5" />
                CSV داده‌های خام (ناشناس)
              </button>
              <button
                type="button"
                onClick={() => void handleDownloadStudyExport('cleaned-csv', 'study_cleaned_participant_summary.csv')}
                className="inline-flex items-center gap-1.5 px-3 py-2 border border-slate-300 bg-white rounded-lg hover:bg-slate-50"
              >
                <Download className="w-3.5 h-3.5" />
                CSV خلاصه سطح شرکت‌کننده
              </button>
            </div>

            {exportBundle.files?.figures && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {Object.keys(exportBundle.files.figures).map((fname) => (
                  <div key={fname} className="border border-slate-200 rounded-lg p-2">
                    <img
                      src={getStudyFigureUrl(fname, exportBundle.exported_at_utc)}
                      alt={fname}
                      className="w-full"
                    />
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Editable Study Protocol Settings */}
      {settings && (
        <form onSubmit={handleSaveSettings} className="glass-card rounded-2xl p-5 space-y-4">
          <h2 className="text-sm font-semibold text-slate-900">
            پیکربندی علمی پروتکل آزمایش و سوالات ({settings.target_hc} سالمند سالم در برابر {settings.target_pdd} بیمار <bdi dir="ltr">PDD</bdi>)
          </h2>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs">
            <div>
              <label className="block text-slate-600 mb-1">حجم نمونه هدف سالم (<bdi dir="ltr">HC</bdi>)</label>
              <input
                type="number"
                min={0}
                dir="ltr"
                value={settings.target_hc}
                onChange={(e) => setSettings({ ...settings, target_hc: Math.max(0, Number(e.target.value)) })}
                className="w-full px-2.5 py-1.5 border border-slate-300/80 bg-white/80 rounded-lg font-mono"
              />
            </div>
            <div>
              <label className="block text-slate-600 mb-1">حجم نمونه هدف <bdi dir="ltr">PDD</bdi></label>
              <input
                type="number"
                min={0}
                dir="ltr"
                value={settings.target_pdd}
                onChange={(e) => setSettings({ ...settings, target_pdd: Math.max(0, Number(e.target.value)) })}
                className="w-full px-2.5 py-1.5 border border-slate-300/80 bg-white/80 rounded-lg font-mono"
              />
            </div>
            <div>
              <label className="block text-slate-600 mb-1">بیشینه بسامد «آهسته» (Hz)</label>
              <input
                type="number"
                step="0.05"
                dir="ltr"
                value={settings.speed_slow_max_hz}
                onChange={(e) => setSettings({ ...settings, speed_slow_max_hz: Number(e.target.value) })}
                className="w-full px-2.5 py-1.5 border border-slate-300 rounded font-mono"
              />
            </div>
            <div>
              <label className="block text-slate-600 mb-1">کمینه بسامد «سریع» (Hz)</label>
              <input
                type="number"
                step="0.05"
                dir="ltr"
                value={settings.speed_fast_min_hz}
                onChange={(e) => setSettings({ ...settings, speed_fast_min_hz: Number(e.target.value) })}
                className="w-full px-2.5 py-1.5 border border-slate-300 rounded font-mono"
              />
            </div>
          </div>

          <div className="flex flex-wrap gap-5 text-xs">
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={settings.practice_enabled}
                onChange={(e) => setSettings({ ...settings, practice_enabled: e.target.checked })}
                className="accent-blue-700"
              />
              اجرای آزمایش تمرینی (Practice Trials) پیش از آزمون اصلی
            </label>
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={settings.allow_replay}
                onChange={(e) => setSettings({ ...settings, allow_replay: e.target.checked })}
                className="accent-blue-700"
              />
              مجوز پخش مجدد ویدیو (ثبت در replay_count)
            </label>
          </div>

          <div className="text-xs space-y-2">
            <label className="block font-medium text-slate-700">متن دستورالعمل بی‌طرف فارسی برای شرکت‌کننده</label>
            <textarea
              rows={5}
              value={settings.experiment_instructions_fa}
              onChange={(e) => setSettings({ ...settings, experiment_instructions_fa: e.target.value })}
              className="w-full px-3 py-2 border border-slate-300 rounded leading-6"
            />
          </div>

          <div className="space-y-2 text-xs">
            <p className="font-medium text-slate-700">متن ۵ سوال استاندارد پس از هر محرک (قابل ویرایش و نسخه‌بندی):</p>
            {settings.questions.map((q, idx) => (
              <div key={q.id} className="flex items-center gap-2">
                <span className="font-mono font-semibold w-8 text-slate-600" dir="ltr">{q.id.toUpperCase()}</span>
                <input
                  type="text"
                  value={q.text}
                  onChange={(e) => {
                    const nextQ = [...settings.questions];
                    nextQ[idx] = { ...q, text: e.target.value };
                    setSettings({ ...settings, questions: nextQ });
                  }}
                  className="flex-1 px-2.5 py-1.5 border border-slate-300 rounded"
                />
              </div>
            ))}
          </div>

          <button
            type="submit"
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-slate-900 text-white rounded hover:bg-slate-800"
          >
            <Save className="w-3.5 h-3.5" />
            ذخیره تنظیمات پروتکل
          </button>
        </form>
      )}

      {/* Database Backup/Restore & Audit Logs */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="glass-card rounded-2xl p-5 space-y-3 text-xs">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-1.5">
              <Database className="w-4 h-4 text-teal-700" />
              پشتیبان‌گیری و بازیابی پایگاه داده <bdi dir="ltr">SQLite</bdi>
            </h2>
            <button
              type="button"
              onClick={() => void handleCreateBackup()}
              className="px-3 py-1.5 bg-slate-900 text-white rounded-lg font-semibold hover:bg-slate-800"
            >
              ایجاد نسخه پشتیبان جدید
            </button>
          </div>
          <div className="space-y-2 max-h-56 overflow-y-auto">
            {backups.map((b) => (
              <div key={b.filename} className="flex items-center justify-between glass-subtle p-2 rounded-lg">
                <span className="font-mono text-[11px]" dir="ltr">{b.filename}</span>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => void handleDownloadStudyExport('backup', b.filename)}
                    className="text-teal-700 hover:underline font-medium"
                  >
                    دانلود
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleRestoreBackup(b.filename)}
                    className="inline-flex items-center gap-1 text-amber-800 hover:underline font-medium"
                  >
                    <RotateCcw className="w-3 h-3" />
                    بازیابی
                  </button>
                </div>
              </div>
            ))}
            {backups.length === 0 && <p className="text-slate-500">هنوز پشتیبانی از پایگاه داده ساخته نشده است.</p>}
          </div>
        </div>

        <div className="glass-card rounded-2xl p-5 space-y-3 text-xs">
          <h2 className="text-sm font-semibold text-slate-900">تاریخچه رخدادها و ممیزی پاسخ‌ها (<bdi dir="ltr">Audit Log</bdi>)</h2>
          <div className="space-y-1.5 max-h-56 overflow-y-auto font-mono text-[11px]" dir="ltr">
            {logs.event_logs.map((ev: any) => (
              <div key={ev.log_id} className="border-b border-slate-200/60 pb-1 text-slate-700">
                [{ev.created_at}] ({ev.actor_role}) {ev.event_type}: {ev.summary}
              </div>
            ))}
            {logs.event_logs.length === 0 && <p className="text-slate-500 font-sans text-right">رخدادی ثبت نشده است.</p>}
          </div>
        </div>
      </div>
    </div>
  );
}
