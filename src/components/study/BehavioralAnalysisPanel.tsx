import React, { useEffect, useState } from 'react';
import { BookOpenCheck, RefreshCw, Sparkles } from 'lucide-react';
import { apiStudyAction } from '../../utils/apiClient';
import { buildBehavioralPlainHighlights } from '../../utils/plainSummaries';
import { formatMsAsSeconds, resolveInitialSyntheticScope } from '../../utils/studyRules';
import type { ActorRole, PageId } from '../../types';

interface Props {
  actorRole: ActorRole;
  onNavigate?: (page: PageId) => void;
}

const Q1_CATS = [
  'human_walking',
  'human_running',
  'human_unspecified',
  'non_human_dots',
  'unclear_ambiguous',
];

export function BehavioralAnalysisPanel({ actorRole, onNavigate }: Props) {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const [filters, setFilters] = useState({
    group_type: 'ALL',
    is_biological: 'ALL',
    rt_mode: 'primary_all_valid',
    include_synthetic: false,
  });
  const [cmGroup, setCmGroup] = useState<'ALL' | 'HC' | 'PDD'>('ALL');
  const [codingDrafts, setCodingDrafts] = useState<Record<number, { category: string; note: string; reason: string }>>({});

  const [scopeInitialized, setScopeInitialized] = useState(false);

  async function refresh(targetFilters = filters) {
    setLoading(true);
    setErr(null);
    try {
      const res = await apiStudyAction('behavioral_analysis', targetFilters, actorRole);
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
        const useSyn = resolveInitialSyntheticScope(sRes.recruitment);
        setFilters((prev) => ({ ...prev, include_synthetic: useSyn }));
      } catch {
        // Keep current filter on fallback
      } finally {
        setScopeInitialized(true);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!scopeInitialized) return;
    void refresh(filters);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scopeInitialized, filters.group_type, filters.is_biological, filters.rt_mode, filters.include_synthetic]);

  async function handleSaveCoding(responseId: number) {
    const draft = codingDrafts[responseId];
    if (!draft?.category) return;
    setErr(null);
    setMsg(null);
    try {
      await apiStudyAction(
        'response_audit',
        {
          response_id: responseId,
          updates: {
            qualitative_category: draft.category,
            qualitative_coder: actorRole,
            qualitative_note: draft.note || '',
          },
          reason: draft.reason?.trim() || 'کدگذاری کیفی سوال اول در میز کار پژوهشگر',
        },
        actorRole
      );
      setMsg(`کدگذاری پاسخ #${responseId} با حفظ متن خام در تاریخچه ممیزی ثبت شد.`);
      await refresh();
    } catch (e: any) {
      setErr(e.message);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900">
            تحلیل داده‌های رفتاری (مقایسه <bdi dir="ltr">PDD</bdi> و <bdi dir="ltr">HC</bdi>)
          </h1>
          <p className="text-xs text-slate-600 mt-1">
            تحلیل خوشه‌ای سطح شرکت‌کننده (<bdi dir="ltr">Clustered Subject-Level Aggregation</bdi>) — کاملاً آفلاین و با جمع‌بندی همه‌فهم.
          </p>
        </div>
        <button
          type="button"
          disabled={loading}
          onClick={() => void refresh()}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-teal-700 text-white rounded-xl hover:bg-teal-800 disabled:opacity-60 shadow-sm"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          به‌روزرسانی تحلیل
        </button>
      </div>

      {/* Filters */}
      <div className="glass-card rounded-2xl p-4 grid grid-cols-1 md:grid-cols-4 gap-3 text-xs items-end">
        <div>
          <label className="block text-slate-600 mb-1">فیلتر گروه بالینی</label>
          <select
            value={filters.group_type}
            onChange={(e) => setFilters({ ...filters, group_type: e.target.value })}
            className="w-full px-2.5 py-1.5 border border-slate-300 rounded"
          >
            <option value="ALL">همه گروه‌ها (HC و PDD)</option>
            <option value="HC">فقط گروه سالم (HC)</option>
            <option value="PDD">فقط گروه بیماران (PDD)</option>
          </select>
        </div>
        <div>
          <label className="block text-slate-600 mb-1">نوع محرک</label>
          <select
            value={filters.is_biological}
            onChange={(e) => setFilters({ ...filters, is_biological: e.target.value })}
            className="w-full px-2.5 py-1.5 border border-slate-300 rounded"
          >
            <option value="ALL">همه محرک‌ها</option>
            <option value="biological">حرکت بیولوژیک انسان</option>
            <option value="scrambled">کنترل درهم‌ریخته</option>
            <option value="non_bio_control">کنترل غیربیولوژیک</option>
          </select>
        </div>
        <div>
          <label className="block text-slate-600 mb-1">قاعده زمان واکنش (RT)</label>
          <select
            value={filters.rt_mode}
            onChange={(e) => setFilters({ ...filters, rt_mode: e.target.value })}
            className="w-full px-2.5 py-1.5 border border-slate-300 rounded"
          >
            <option value="primary_all_valid">تحلیل اصلی (تمام پاسخ‌های معتبر)</option>
            <option value="sensitivity_trimmed">تحلیل حساسیت (حذف پرت‌های IQR)</option>
          </select>
        </div>
        <label className="inline-flex items-center gap-2 font-medium text-amber-900 cursor-pointer pb-1.5">
          <input
            type="checkbox"
            checked={filters.include_synthetic}
            onChange={(e) => setFilters({ ...filters, include_synthetic: e.target.checked })}
            className="accent-amber-600"
          />
          ممیزی داده‌های تست نرم‌افزار (TEST/SYNTHETIC)
        </label>
      </div>

      {err && <div className="border border-rose-300 bg-rose-50 text-rose-900 px-4 py-2.5 rounded text-xs">{err}</div>}
      {msg && <div className="border border-emerald-300 bg-emerald-50 text-emerald-900 px-4 py-2.5 rounded text-xs">{msg}</div>}

      {data && (
        <div className="space-y-6">
          {/* Plain-Language Layperson Summary */}
          {(() => {
            const hl = buildBehavioralPlainHighlights(
              data.question_comparisons || [],
              data.rt_comparisons || [],
              filters.include_synthetic
            );
            return (
              <div className="glass-tint-teal rounded-2xl p-5 space-y-2.5">
                <h2 className="text-sm font-bold text-teal-950 flex items-center gap-2">
                  <BookOpenCheck className="w-4 h-4 text-teal-700" />
                  {hl.headline}
                </h2>
                <ul className="space-y-1.5 text-xs text-teal-950 leading-relaxed list-disc pr-5">
                  {hl.bullets.map((line, i) => (
                    <li key={i}>{line}</li>
                  ))}
                </ul>
                <p className="text-xs font-medium text-teal-900 pt-1.5 border-t border-teal-200/60">
                  {hl.significanceNote}
                </p>
              </div>
            );
          })()}

          {data.warnings?.length > 0 && (
            <div className="glass-tint-amber rounded-2xl p-4 space-y-1 text-xs text-amber-950">
              {data.warnings.map((w: string, idx: number) => (
                <p key={idx}>• {w}</p>
              ))}
            </div>
          )}

          {/* Top Summary Cards */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4 tabular-nums">
            <div className="glass-card rounded-2xl p-4">
              <span className="text-xs text-slate-600 block">آزمودنی‌های تحلیل‌شده ({filters.include_synthetic ? 'همراه کوهورت خودکار' : 'فقط واقعی'})</span>
              <span className="text-lg font-mono font-semibold text-slate-900 mt-1 block" dir="ltr">
                HC={data.question_comparisons?.[0]?.hc_n_subjects ?? data.active_real_subjects.HC} · PDD={data.question_comparisons?.[0]?.pdd_n_subjects ?? data.active_real_subjects.PDD}
              </span>
            </div>
            <div className="glass-card rounded-2xl p-4">
              <span className="text-xs text-slate-600 block">آزمودنی واقعی / هدف مطالعه</span>
              <span className="text-lg font-mono font-semibold text-slate-900 mt-1 block" dir="ltr">
                {data.recruitment.enrolled_total} / {data.recruitment.target_total} ({data.recruitment.target_hc} vs {data.recruitment.target_pdd})
              </span>
            </div>
            <div className="glass-card rounded-2xl p-4">
              <span className="text-xs text-slate-600 block">کل پاسخ‌های اصلی تحلیل‌شده</span>
              <span className="text-lg font-mono font-semibold text-slate-900 mt-1 block" dir="ltr">
                {data.total_responses_analyzed}
              </span>
            </div>
            <div className="glass-card rounded-2xl p-4">
              <span className="text-xs text-slate-600 block">پرت‌های حذف‌شده حساسیت <bdi dir="ltr">RT</bdi></span>
              <span className="text-lg font-mono font-semibold text-slate-900 mt-1 block" dir="ltr">
                {data.rt_rules.trimmed_out_count} ({data.rt_rules.rt_min_ms}–{data.rt_rules.rt_max_ms} ms)
              </span>
            </div>
          </div>

          {/* Cluster Accuracy & RT Tables */}
          <div className="glass-card rounded-2xl overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200/70">
              <h2 className="text-sm font-semibold text-slate-900">
                مقایسه دقت پاسخ‌ها در سطح شرکت‌کننده (<bdi dir="ltr">Clustered Subject-Level</bdi>)
              </h2>
            </div>
            <div className="overflow-x-auto">
              <table className="min-w-full text-xs tabular-nums">
                <thead className="bg-slate-50 border-b border-slate-200">
                  <tr>
                    <th className="text-right px-3 py-2">پرسش</th>
                    <th className="text-right px-3 py-2">سالم (HC)</th>
                    <th className="text-right px-3 py-2">بیمار (PDD)</th>
                    <th className="text-right px-3 py-2">آزمون آماری</th>
                    <th className="text-right px-3 py-2">p-value / اندازه اثر</th>
                    <th className="text-right px-3 py-2">معتبر / گمشده / نامنطبق</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.question_comparisons.map((q: any) => (
                    <tr key={q.question_id}>
                      <td className="px-3 py-2 font-medium text-slate-900">
                        <span className="font-mono text-blue-800 ml-1">{q.question_id.toUpperCase()}</span> {q.question_title}
                      </td>
                      <td className="px-3 py-2 font-mono" dir="ltr">
                        {q.hc_mean !== null ? `${(q.hc_mean * 100).toFixed(1)}% (n=${q.hc_n_subjects})` : '—'}
                      </td>
                      <td className="px-3 py-2 font-mono" dir="ltr">
                        {q.pdd_mean !== null ? `${(q.pdd_mean * 100).toFixed(1)}% (n=${q.pdd_n_subjects})` : '—'}
                      </td>
                      <td className="px-3 py-2 text-slate-600">{q.test_used}</td>
                      <td className="px-3 py-2 font-mono" dir="ltr">
                        {q.p_value !== null ? `p=${q.p_value} | ${q.effect_size_name}=${q.effect_size}` : '—'}
                      </td>
                      <td className="px-3 py-2 font-mono text-slate-600" dir="ltr">
                        {q.n_scored_valid} / {q.n_missing_or_aborted} / {q.n_not_applicable}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="glass-card rounded-2xl overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200/70">
              <h2 className="text-sm font-semibold text-slate-900">مقایسه زمان واکنش (<bdi dir="ltr">RT</bdi> از نمایش پرسش تا ثبت پاسخ)</h2>
            </div>
            <div className="overflow-x-auto">
              <table className="min-w-full text-xs tabular-nums">
                <thead className="bg-slate-100/70 border-b border-slate-200/70">
                  <tr>
                    <th className="text-right px-3 py-2">پرسش</th>
                    <th className="text-right px-3 py-2">میانه <bdi dir="ltr">RT</bdi> سالم (<bdi dir="ltr">HC</bdi>)</th>
                    <th className="text-right px-3 py-2">میانه <bdi dir="ltr">RT</bdi> بیمار (<bdi dir="ltr">PDD</bdi>)</th>
                    <th className="text-right px-3 py-2">آزمون و <bdi dir="ltr">p-value</bdi></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/50">
                  {data.rt_comparisons.map((r: any) => (
                    <tr key={r.question_id}>
                      <td className="px-3 py-2 font-medium"><bdi dir="ltr">{r.question_id.toUpperCase()}</bdi> · {r.question_title}</td>
                      <td className="px-3 py-2 font-mono" dir="ltr">{r.hc_median !== null ? `${r.hc_median} ms (${formatMsAsSeconds(r.hc_median)})` : '—'}</td>
                      <td className="px-3 py-2 font-mono" dir="ltr">{r.pdd_median !== null ? `${r.pdd_median} ms (${formatMsAsSeconds(r.pdd_median)})` : '—'}</td>
                      <td className="px-3 py-2 font-mono" dir="ltr">{r.p_value !== null ? `${r.test_used} (p=${r.p_value})` : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Confusion Matrices */}
          <div className="glass-card rounded-2xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-slate-900">ماتریس‌های درهم‌ریختگی (<bdi dir="ltr">Confusion Matrices</bdi>)</h2>
              <div className="flex gap-1.5 text-xs">
                {(['ALL', 'HC', 'PDD'] as const).map((g) => (
                  <button
                    key={g}
                    type="button"
                    onClick={() => setCmGroup(g)}
                    className={`px-3 py-1 rounded border ${
                      cmGroup === g ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-700 border-slate-300'
                    }`}
                  >
                    {g}
                  </button>
                ))}
              </div>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
              {['q2', 'q3', 'q4', 'q5'].map((qid) => {
                const cm = data.confusion_matrices?.[cmGroup]?.[qid];
                if (!cm) return null;
                return (
                  <div key={qid} className="border border-slate-200 rounded p-3 space-y-2">
                    <div className="font-mono font-semibold text-slate-800" dir="ltr">
                      {qid.toUpperCase()} (n={cm.n_scored})
                    </div>
                    <table className="w-full text-[11px] tabular-nums border-collapse">
                      <thead>
                        <tr>
                          <th className="border border-slate-200 p-1 bg-slate-50">واقعی\پاسخ</th>
                          {cm.labels.map((l: string) => (
                            <th key={l} className="border border-slate-200 p-1 bg-slate-50">{l}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {cm.labels.map((gt: string) => (
                          <tr key={gt}>
                            <td className="border border-slate-200 p-1 font-medium bg-slate-50">{gt}</td>
                            {cm.labels.map((pred: string) => (
                              <td
                                key={pred}
                                className={`border border-slate-200 p-1 text-center font-mono ${
                                  gt === pred ? 'bg-emerald-50 font-semibold text-emerald-900' : ''
                                }`}
                              >
                                {cm.matrix[gt]?.[pred] ?? 0}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Per-Participant & Per-Stimulus Summaries */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="glass-card rounded-2xl overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-200/70 text-sm font-semibold text-slate-900">
                جدول عملکرد فردی شرکت‌کنندگان
              </div>
              <div className="overflow-x-auto">
                <table className="min-w-full text-xs tabular-nums">
                  <thead className="bg-slate-100/70 border-b border-slate-200/70">
                    <tr>
                      <th className="text-right px-2.5 py-2">شناسه</th>
                      <th className="text-right px-2.5 py-2">گروه</th>
                      <th className="text-right px-2.5 py-2"><bdi dir="ltr">Q2</bdi></th>
                      <th className="text-right px-2.5 py-2"><bdi dir="ltr">Q5</bdi></th>
                      <th className="text-right px-2.5 py-2">میانه <bdi dir="ltr">RT</bdi></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200/50">
                    {data.per_participant.map((p: any) => (
                      <tr key={p.participant_id}>
                        <td className="px-2.5 py-1.5 font-mono" dir="ltr">{p.participant_id}</td>
                        <td className="px-2.5 py-1.5 font-mono" dir="ltr">{p.group_type}</td>
                        <td className="px-2.5 py-1.5 font-mono" dir="ltr">{p.q2_acc !== null ? `${(p.q2_acc * 100).toFixed(0)}%` : '—'}</td>
                        <td className="px-2.5 py-1.5 font-mono" dir="ltr">{p.q5_acc !== null ? `${(p.q5_acc * 100).toFixed(0)}%` : '—'}</td>
                        <td className="px-2.5 py-1.5 font-mono" dir="ltr">{p.median_rt_ms ?? '—'} ms</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="glass-card rounded-2xl overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-200/70 text-sm font-semibold text-slate-900">
                جدول عملکرد به تفکیک هر محرک
              </div>
              <div className="overflow-x-auto">
                <table className="min-w-full text-xs tabular-nums">
                  <thead className="bg-slate-100/70 border-b border-slate-200/70">
                    <tr>
                      <th className="text-right px-2.5 py-2">محرک</th>
                      <th className="text-right px-2.5 py-2"><bdi dir="ltr">Q2</bdi> سالم</th>
                      <th className="text-right px-2.5 py-2"><bdi dir="ltr">Q2</bdi> بیمار</th>
                      <th className="text-right px-2.5 py-2">میانه <bdi dir="ltr">RT</bdi></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200/50">
                    {data.per_stimulus.map((s: any) => (
                      <tr key={s.stimulus_id}>
                        <td className="px-2.5 py-1.5 font-mono" dir="ltr">{s.stimulus_id}</td>
                        <td className="px-2.5 py-1.5 font-mono" dir="ltr">{s.q2_hc_acc !== null ? `${(s.q2_hc_acc * 100).toFixed(0)}%` : '—'}</td>
                        <td className="px-2.5 py-1.5 font-mono" dir="ltr">{s.q2_pdd_acc !== null ? `${(s.q2_pdd_acc * 100).toFixed(0)}%` : '—'}</td>
                        <td className="px-2.5 py-1.5 font-mono" dir="ltr">{s.median_rt_ms ?? '—'} ms</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          {/* Q1 Open-Ended Qualitative Coding */}
          <div className="glass-card rounded-2xl p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-sm font-semibold text-slate-900">
                کدگذاری کیفی پاسخ‌های تشریحی سوال اول (<bdi dir="ltr">Q1</bdi> — حفظ متن خام)
              </h2>
              {onNavigate && (
                <button
                  type="button"
                  onClick={() => onNavigate('study_ai_q1')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold glass-tint-amber text-amber-950 rounded-xl hover:brightness-[0.98]"
                >
                  <Sparkles className="w-3.5 h-3.5 text-amber-700" />
                  تولید <bdi dir="ltr">Q1</bdi> در بخش مجزا (آنلاین <bdi dir="ltr">VPN</bdi> / آفلاین)
                </button>
              )}
            </div>
            <div className="overflow-x-auto">
              <table className="min-w-full text-xs">
                <thead className="bg-slate-50 border-b border-slate-200">
                  <tr>
                    <th className="text-right px-3 py-2">شرکت‌کننده / پروفایل بالینی</th>
                    <th className="text-right px-3 py-2">متن خام شرکت‌کننده (تغییرناپذیر)</th>
                    <th className="text-right px-3 py-2">برچسب کدگذاری کیفی</th>
                    <th className="text-right px-3 py-2">اقدام ممیزی</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.q1_qualitative_rows.slice(0, 30).map((row: any) => {
                    const draft = codingDrafts[row.response_id] || {
                      category: row.qualitative_category || 'human_walking',
                      note: row.qualitative_note || '',
                      reason: '',
                    };
                    return (
                      <tr key={row.response_id}>
                        <td className="px-3 py-2 text-[11px]">
                          <div className="font-mono font-semibold text-slate-800" dir="ltr">
                            {row.participant_id} ({row.group_type}) · {row.stimulus_id}
                          </div>
                          <div className="text-slate-500 mt-0.5">
                            {row.age ? `${row.age}س · ` : ''}
                            {row.cognitive_score !== null && row.cognitive_score !== undefined
                              ? `${row.cognitive_test_name}=${row.cognitive_score}`
                              : ''}
                            {row.disease_stage ? ` · ${row.disease_stage}` : ''}
                            {row.ans_q2 ? ` · ادراک Q2: ${row.ans_q2}` : ''}
                          </div>
                        </td>
                        <td className="px-3 py-2 text-slate-900">
                          <div>{row.free_text_raw || '— (بی‌پاسخ)'}</div>
                          {row.timing_method === 'gemini_ai_q1' && (
                            <span className="inline-block mt-1 px-1.5 py-0.5 text-[10px] rounded bg-indigo-50 text-indigo-800 border border-indigo-200 font-medium">
                              تولیدشده با Gemini AI
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-2">
                          <select
                            value={draft.category}
                            onChange={(e) =>
                              setCodingDrafts({
                                ...codingDrafts,
                                [row.response_id]: { ...draft, category: e.target.value },
                              })
                            }
                            className="px-2 py-1 border border-slate-300 rounded text-xs"
                          >
                            {Q1_CATS.map((c) => (
                              <option key={c} value={c}>{c}</option>
                            ))}
                          </select>
                        </td>
                        <td className="px-3 py-2">
                          <button
                            type="button"
                            onClick={() => void handleSaveCoding(row.response_id)}
                            className="px-2.5 py-1 rounded bg-slate-900 text-white hover:bg-slate-800 text-[11px]"
                          >
                            ثبت کد
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                  {data.q1_qualitative_rows.length === 0 && (
                    <tr>
                      <td colSpan={4} className="px-4 py-6 text-center text-slate-500">
                        هنوز پاسخ تشریحی واقعی ثبت نشده است.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
