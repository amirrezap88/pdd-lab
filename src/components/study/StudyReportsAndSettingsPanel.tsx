import React, { useEffect, useState } from 'react';
import { Database, Download, RotateCcw, Save } from 'lucide-react';
import { apiStudyAction, getStudyFigureUrl, triggerStudyExportDownload } from '../../utils/apiClient';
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
  const [loading, setLoading] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  async function refreshAll() {
    setErr(null);
    try {
      const [sRes, bRes, lRes] = await Promise.all([
        apiStudyAction('settings_get', {}, actorRole),
        apiStudyAction('backup_list', {}, actorRole),
        apiStudyAction('audit_logs', { limit: 40 }, actorRole),
      ]);
      setSettings(sRes.settings);
      setBackups(bRes.backups || []);
      setLogs(lRes);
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

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-slate-900">۱۵. خروجی گزارش‌های رفتاری، تنظیمات پروتکل و پشتیبان‌گیری</h1>
        <p className="text-xs text-slate-500 mt-1">
          تولید خروجی اکسل چندبرگی (به همراه Data Dictionary)، CSV خام/پالایش‌شده بدون اطلاعات هویتی، PDF فارسی و انگلیسی و مدیریت پشتیبان غیرمخرب SQLite.
        </p>
      </div>

      {err && <div className="border border-rose-300 bg-rose-50 text-rose-900 px-4 py-2.5 rounded text-xs">{err}</div>}
      {msg && <div className="border border-emerald-300 bg-emerald-50 text-emerald-900 px-4 py-2.5 rounded text-xs">{msg}</div>}

      {/* Study Exports Generator */}
      <div className="border border-slate-200 bg-white rounded-md p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-sm font-semibold text-slate-900">خروجی‌های استاندارد مطالعه (با برچسب نسخه مطالعه و پروتکل)</h2>
          <div className="flex flex-wrap items-center gap-4 text-xs">
            <label className="inline-flex items-center gap-2 text-amber-900 cursor-pointer">
              <input
                type="checkbox"
                checked={includeSyntheticInExport}
                onChange={(e) => setIncludeSyntheticInExport(e.target.checked)}
                className="accent-amber-600"
              />
              شامل رکوردهای TEST/SYNTHETIC
            </label>
            <button
              type="button"
              disabled={loading}
              onClick={() => void handleExportStudyBundle()}
              className="px-4 py-2 bg-blue-700 text-white rounded font-semibold hover:bg-blue-800 disabled:opacity-60"
            >
              تولید بسته کامل خروجی (Excel / CSV / PDF / PNG)
            </button>
          </div>
        </div>

        {exportBundle && (
          <div className="space-y-4 pt-2 border-t border-slate-200">
            <div className="flex flex-wrap gap-2 text-xs">
              <button
                type="button"
                onClick={() => void triggerStudyExportDownload('xlsx', 'PDD_Human_Behavioral_Study_Export.xlsx')}
                className="inline-flex items-center gap-1.5 px-3 py-2 bg-emerald-700 text-white rounded font-semibold hover:bg-emerald-800"
              >
                <Download className="w-3.5 h-3.5" />
                دانلود اکسل چندبرگی (XLSX)
              </button>
              {exportBundle.files?.pdf_fa && (
                <button
                  type="button"
                  onClick={() => void triggerStudyExportDownload('pdf-fa', 'PDD_Behavioral_Study_Report_fa.pdf')}
                  className="inline-flex items-center gap-1.5 px-3 py-2 bg-blue-700 text-white rounded font-semibold hover:bg-blue-800"
                >
                  <Download className="w-3.5 h-3.5" />
                  گزارش PDF فارسی
                </button>
              )}
              <button
                type="button"
                onClick={() => void triggerStudyExportDownload('pdf-en', 'PDD_Behavioral_Study_Report_en.pdf')}
                className="inline-flex items-center gap-1.5 px-3 py-2 bg-slate-900 text-white rounded font-semibold hover:bg-slate-800"
              >
                <Download className="w-3.5 h-3.5" />
                گزارش PDF انگلیسی
              </button>
              <button
                type="button"
                onClick={() => void triggerStudyExportDownload('raw-csv', 'study_raw_responses.csv')}
                className="inline-flex items-center gap-1.5 px-3 py-2 border border-slate-300 bg-white rounded hover:bg-slate-50"
              >
                <Download className="w-3.5 h-3.5" />
                CSV داده‌های خام (ناشناس)
              </button>
              <button
                type="button"
                onClick={() => void triggerStudyExportDownload('cleaned-csv', 'study_cleaned_participant_summary.csv')}
                className="inline-flex items-center gap-1.5 px-3 py-2 border border-slate-300 bg-white rounded hover:bg-slate-50"
              >
                <Download className="w-3.5 h-3.5" />
                CSV خلاصه سطح شرکت‌کننده
              </button>
            </div>

            {exportBundle.files?.figures && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {Object.keys(exportBundle.files.figures).map((fname) => (
                  <div key={fname} className="border border-slate-200 rounded p-2">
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
        <form onSubmit={handleSaveSettings} className="border border-slate-200 bg-white rounded-md p-5 space-y-4">
          <h2 className="text-sm font-semibold text-slate-900">پیکربندی علمی پروتکل آزمایش و سوالات (۵ فرد سالم در برابر ۲۰ بیمار PDD)</h2>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs">
            <div>
              <label className="block text-slate-600 mb-1">حجم نمونه هدف سالم (HC)</label>
              <input
                type="number"
                min={1}
                dir="ltr"
                value={settings.target_hc}
                onChange={(e) => setSettings({ ...settings, target_hc: Number(e.target.value) })}
                className="w-full px-2.5 py-1.5 border border-slate-300 rounded font-mono"
              />
            </div>
            <div>
              <label className="block text-slate-600 mb-1">حجم نمونه هدف PDD</label>
              <input
                type="number"
                min={1}
                dir="ltr"
                value={settings.target_pdd}
                onChange={(e) => setSettings({ ...settings, target_pdd: Number(e.target.value) })}
                className="w-full px-2.5 py-1.5 border border-slate-300 rounded font-mono"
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
        <div className="border border-slate-200 bg-white rounded-md p-5 space-y-3 text-xs">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-1.5">
              <Database className="w-4 h-4" />
              پشتیبان‌گیری و بازیابی پایگاه داده SQLite
            </h2>
            <button
              type="button"
              onClick={() => void handleCreateBackup()}
              className="px-3 py-1.5 bg-blue-700 text-white rounded font-semibold hover:bg-blue-800"
            >
              ایجاد نسخه پشتیبان جدید
            </button>
          </div>
          <div className="space-y-2 max-h-56 overflow-y-auto">
            {backups.map((b) => (
              <div key={b.filename} className="flex items-center justify-between border border-slate-200 p-2 rounded">
                <span className="font-mono text-[11px]" dir="ltr">{b.filename}</span>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => void triggerStudyExportDownload('backup', b.filename)}
                    className="text-blue-700 hover:underline"
                  >
                    دانلود
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleRestoreBackup(b.filename)}
                    className="inline-flex items-center gap-1 text-amber-800 hover:underline"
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

        <div className="border border-slate-200 bg-white rounded-md p-5 space-y-3 text-xs">
          <h2 className="text-sm font-semibold text-slate-900">تاریخچه رخدادها و ممیزی پاسخ‌ها (Audit Log)</h2>
          <div className="space-y-1.5 max-h-56 overflow-y-auto font-mono text-[11px]" dir="ltr">
            {logs.event_logs.map((ev: any) => (
              <div key={ev.log_id} className="border-b border-slate-100 pb-1 text-slate-700">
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
