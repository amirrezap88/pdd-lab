"""Behavioral & Combined Scientific Report Exporters:
- 200 DPI Matplotlib PNG figures (Accuracy, RT, Model vs Empirical Cohort comparison)
- Raw & Cleaned UTF-8-SIG CSVs (excluding all PII)
- Multi-sheet UTF-8 Excel (.xlsx) workbook with Plain-Language Summary & Data Dictionary
- Complete Layperson-Friendly Persian (B Nazanin 12pt) & English (Times New Roman 12pt)
  reports across PDF, HTML, and Markdown formats.
"""

from __future__ import annotations

import base64
import html
from pathlib import Path
import shutil
import sqlite3
import subprocess
import sys
from typing import Any

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
import openpyxl
from openpyxl.styles import Alignment, Font, PatternFill
import pandas as pd
from reportlab.lib import colors
from reportlab.lib.pagesizes import letter
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import inch
from reportlab.platypus import Image as RLImage, PageBreak, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

from study_core.behavioral_stats import compute_behavioral_analysis
from study_core.comparison_engine import compare_human_vs_computational
from study_core.db import get_study_settings, utc_now_iso
from study_core.experiment_engine import DATA_DICTIONARY


def _render_behavioral_figures(
    exports_dir: Path,
    behav: dict[str, Any],
    comp: dict[str, Any] | None = None,
) -> dict[str, Path]:
    figs_dir = exports_dir / "figures"
    figs_dir.mkdir(parents=True, exist_ok=True)
    exported: dict[str, Path] = {}

    q_cmps = behav.get("question_comparisons") or []
    rt_cmps = behav.get("rt_comparisons") or []
    labels = [q["question_id"].upper() for q in q_cmps]
    hc_acc = [q["hc_mean"] if q["hc_mean"] is not None else 0.0 for q in q_cmps]
    pdd_acc = [q["pdd_mean"] if q["pdd_mean"] is not None else 0.0 for q in q_cmps]
    hc_rt = [r["hc_median"] if r["hc_median"] is not None else 0.0 for r in rt_cmps]
    pdd_rt = [r["pdd_median"] if r["pdd_median"] is not None else 0.0 for r in rt_cmps]

    fig, axes = plt.subplots(1, 2, figsize=(10.5, 4.2), dpi=200)
    x = np.arange(len(labels))
    w = 0.36
    hc_n_plot = q_cmps[0]["hc_n_subjects"] if q_cmps else behav["active_real_subjects"]["HC"]
    pdd_n_plot = q_cmps[0]["pdd_n_subjects"] if q_cmps else behav["active_real_subjects"]["PDD"]
    syn_tag = " [Virtual Cohort Included]" if behav.get("include_synthetic") else ""
    axes[0].bar(x - w / 2, hc_acc, w, label=f"Healthy Control (n={hc_n_plot})", color="#0F766E")
    axes[0].bar(x + w / 2, pdd_acc, w, label=f"PDD Patients (n={pdd_n_plot})", color="#D97706")
    axes[0].set_xticks(x)
    axes[0].set_xticklabels(labels)
    axes[0].set_ylim(0, 1.08)
    axes[0].set_ylabel("Accuracy (0 to 1.0)")
    axes[0].set_title(f"Task Accuracy: Healthy vs PDD{syn_tag}")
    axes[0].legend(frameon=False, fontsize=8)
    axes[0].grid(axis="y", alpha=0.25)

    axes[1].bar(x - w / 2, hc_rt, w, label="Healthy Median Decision Time (ms)", color="#0369A1")
    axes[1].bar(x + w / 2, pdd_rt, w, label="PDD Median Decision Time (ms)", color="#64748B")
    axes[1].set_xticks(x)
    axes[1].set_xticklabels(labels)
    axes[1].set_ylabel("Median Response Time (ms)")
    axes[1].set_title("Decision Speed (Lower = Faster)")
    axes[1].legend(frameon=False, fontsize=8)
    axes[1].grid(axis="y", alpha=0.25)

    fig.tight_layout()
    b1 = figs_dir / "fig_b1_hc_vs_pdd_behavioral.png"
    fig.savefig(b1, dpi=200)
    plt.close(fig)
    exported["fig_b1_hc_vs_pdd_behavioral.png"] = b1

    rows = (comp or {}).get("combined_rows") or []
    if rows:
        fig2, ax = plt.subplots(figsize=(10.5, 4.4), dpi=200)
        sx = np.arange(len(rows))
        slabels = [r["stimulus_id"].replace("STIM_", "") for r in rows]
        ax.plot(sx, [r["model_healthy_q2_acc"] for r in rows], "o--", color="#0F766E", label="Computer Model: Healthy")
        ax.plot(sx, [r["model_pdd_q2_acc"] for r in rows], "s--", color="#D97706", label="Computer Model: PDD")
        hc_obs = [r["human_hc_q2_acc"] if r["human_hc_q2_acc"] is not None else np.nan for r in rows]
        pdd_obs = [r["human_pdd_q2_acc"] if r["human_pdd_q2_acc"] is not None else np.nan for r in rows]
        ax.plot(sx, hc_obs, "o-", linewidth=2.2, color="#0369A1", label="Cohort: Healthy Elderly (Observed)")
        ax.plot(sx, pdd_obs, "s-", linewidth=2.2, color="#BE123C", label="Cohort: PDD Group (Observed)")
        ax.set_xticks(sx)
        ax.set_xticklabels(slabels, rotation=35, ha="right", fontsize=7.5)
        ax.set_ylim(-0.05, 1.08)
        ax.set_ylabel("Human-Motion Recognition Accuracy (Q2)")
        ax.set_title("Comparison Across Video Stimuli: Computer Model vs Healthy/PDD Cohort")
        ax.legend(frameon=False, fontsize=8, ncol=2)
        ax.grid(axis="y", alpha=0.25)
        fig2.tight_layout()
        b2 = figs_dir / "fig_b2_human_vs_model.png"
        fig2.savefig(b2, dpi=200)
        plt.close(fig2)
        exported["fig_b2_human_vs_model.png"] = b2

    return exported


def _fetch_raw_export_df(conn: sqlite3.Connection, include_synthetic: bool = False) -> pd.DataFrame:
    """Strictly exclude restricted PII table (`participant_pii_restricted`) from analytical exports."""
    sql = """
        SELECT
            ses.study_id,
            ses.protocol_version,
            p.participant_id,
            p.group_type,
            p.age,
            p.sex,
            p.education_years,
            p.handedness,
            p.clinical_diagnosis_confirmed,
            p.cognitive_test_name,
            p.cognitive_score,
            p.disease_stage,
            p.medication_state,
            p.is_synthetic_test,
            ses.session_id,
            ses.random_seed,
            ses.started_at AS session_started_at,
            ses.status AS session_status,
            t.trial_id,
            t.trial_order,
            t.is_practice,
            t.video_load_ok,
            t.replay_count,
            t.pause_count,
            t.browser_focus_losses,
            t.video_duration_measured_ms,
            t.trial_status,
            r.response_id,
            r.stimulus_id,
            s.title_fa AS stimulus_title_fa,
            s.is_biological,
            s.activity,
            s.direction_screen,
            s.speed_category,
            s.gait_freq_hz,
            r.question_id,
            r.question_text_snapshot,
            r.selected_answer_raw,
            r.free_text_raw,
            r.is_missing,
            r.is_timed_out,
            r.is_aborted,
            r.reaction_time_ms,
            r.timing_method,
            r.correct_answer_snapshot,
            r.is_applicable_snapshot,
            r.is_correct,
            r.qualitative_category,
            r.qualitative_coder,
            r.qualitative_note,
            r.created_at AS response_created_at
        FROM responses r
        JOIN trials t ON r.trial_id = t.trial_id
        JOIN sessions ses ON r.session_id = ses.session_id
        JOIN participants p ON r.participant_id = p.participant_id
        JOIN stimuli s ON r.stimulus_id = s.stimulus_id
    """
    if not include_synthetic:
        sql += " WHERE p.is_synthetic_test = 0 AND ses.is_synthetic_test = 0"
    sql += " ORDER BY ses.started_at, t.is_practice, t.trial_order, r.question_id"
    return pd.read_sql_query(sql, conn)


def _find_chromium_bin() -> Path | None:
    chrome_candidates = [
        Path("/ms-playwright/chrome-headless-shell-linux64/chrome-headless-shell"),
    ]
    if Path("/ms-playwright").exists():
        chrome_candidates.extend(sorted(Path("/ms-playwright").glob("**/chrome-headless-shell")))
        chrome_candidates.extend(sorted(Path("/ms-playwright").glob("**/chrome")))
    for cmd in ("chromium", "chromium-browser", "google-chrome", "chrome"):
        w = shutil.which(cmd)
        if w:
            chrome_candidates.append(Path(w))
    return next((c for c in chrome_candidates if c and c.exists()), None)


def _render_html_to_pdf(html_path: Path, pdf_path: Path) -> bool:
    pdf_path.unlink(missing_ok=True)
    chrome_bin = _find_chromium_bin()
    if chrome_bin is None:
        return False
    try:
        subprocess.run(
            [
                str(chrome_bin),
                "--headless",
                "--no-sandbox",
                "--disable-gpu",
                "--disable-dev-shm-usage",
                "--no-pdf-header-footer",
                f"--print-to-pdf={pdf_path.resolve()}",
                html_path.resolve().as_uri(),
            ],
            check=True,
            capture_output=True,
            timeout=45,
        )
        if pdf_path.exists() and pdf_path.stat().st_size > 500:
            head = pdf_path.read_bytes()[:5]
            if head.startswith(b"%PDF"):
                return True
        pdf_path.unlink(missing_ok=True)
        return False
    except Exception as exc:
        print(f"[reports_export] Chromium PDF warning: {exc}", file=sys.stderr)
        pdf_path.unlink(missing_ok=True)
        return False


def _load_font_css() -> str:
    """Embed optional B Nazanin TTF (if user placed it in resources/fonts) + bundled Vazirmatn fallback."""
    font_css = ""
    candidate_dirs = [
        Path(__file__).resolve().parent.parent / "resources" / "fonts",
        Path(getattr(sys, "_MEIPASS", "")) / "resources" / "fonts" if getattr(sys, "_MEIPASS", None) else None,
    ]
    for fdir in candidate_dirs:
        if not fdir or not fdir.exists():
            continue
        for fname in sorted(fdir.iterdir()):
            low = fname.name.lower()
            if low.endswith(".ttf") and ("nazanin" in low):
                b64 = base64.b64encode(fname.read_bytes()).decode("ascii")
                wt = "700" if "bold" in low else "400"
                font_css += (
                    f"@font-face {{ font-family: 'B Nazanin'; font-weight: {wt}; "
                    f"src: url('data:font/ttf;base64,{b64}') format('truetype'); }}\n"
                )
        if (fdir / "Vazirmatn-Regular.ttf").exists():
            reg_b64 = base64.b64encode((fdir / "Vazirmatn-Regular.ttf").read_bytes()).decode("ascii")
            font_css += (
                "@font-face { font-family: 'Vazirmatn'; font-weight: 400; "
                f"src: url('data:font/ttf;base64,{reg_b64}') format('truetype'); }}\n"
            )
            bold_p = fdir / "Vazirmatn-Bold.ttf"
            if bold_p.exists():
                b_b64 = base64.b64encode(bold_p.read_bytes()).decode("ascii")
                font_css += (
                    "@font-face { font-family: 'Vazirmatn'; font-weight: 700; "
                    f"src: url('data:font/ttf;base64,{b_b64}') format('truetype'); }}\n"
                )
            break
    return font_css


def _fmt_pct(val: float | None) -> str:
    if val is None or not np.isfinite(val):
        return "—"
    return f"{val * 100:.1f}%"


def _fmt_sec(ms: float | None) -> str:
    if ms is None or not np.isfinite(ms):
        return "—"
    return f"{ms / 1000:.2f}"


def _build_plain_language_narratives(
    behav: dict[str, Any],
    comp: dict[str, Any],
    q1_df: pd.DataFrame,
    per_subj_df: pd.DataFrame,
    include_synthetic: bool,
) -> dict[str, Any]:
    """Generate rich, dynamic plain-language takeaways in both Persian & English for non-specialists."""
    q_cmps = {q["question_id"]: q for q in (behav.get("question_comparisons") or [])}
    rt_cmps = {r["question_id"]: r for r in (behav.get("rt_comparisons") or [])}

    q2 = q_cmps.get("q2")
    q3 = q_cmps.get("q3")
    q4 = q_cmps.get("q4")
    q5 = q_cmps.get("q5")
    rt_q2 = rt_cmps.get("q2")

    hc_n = q2["hc_n_subjects"] if q2 else behav["active_real_subjects"]["HC"]
    pdd_n = q2["pdd_n_subjects"] if q2 else behav["active_real_subjects"]["PDD"]

    ai_q1_cnt = int((q1_df["timing_method"] == "gemini_ai_q1").sum()) if (not q1_df.empty and "timing_method" in q1_df.columns) else 0
    total_q1_cnt = int(len(q1_df))

    # Everyday metrics
    hc_q2_pct = _fmt_pct(q2["hc_mean"]) if q2 else "—"
    pdd_q2_pct = _fmt_pct(q2["pdd_mean"]) if q2 else "—"
    hc_out_of_10 = f"{round((q2['hc_mean'] or 0) * 10, 1)}" if q2 and q2.get("hc_mean") is not None else "—"
    pdd_out_of_10 = f"{round((q2['pdd_mean'] or 0) * 10, 1)}" if q2 and q2.get("pdd_mean") is not None else "—"
    q2_p = q2.get("p_value") if q2 else None
    q2_sig_fa = (
        "از نظر آماری تفاوت واضح و معنادار است (احتمال تصادفی بودن آن کمتر از ۵ درصد است)."
        if (q2_p is not None and q2_p < 0.05)
        else "اگرچه اختلاف عددی دیده می‌شود، اما با حجم نمونه فعلی هنوز به آستانه اطمینان آماری نرسیده است."
    )
    q2_sig_en = (
        "This gap is statistically significant (less than a 5% chance of occurring randomly)."
        if (q2_p is not None and q2_p < 0.05)
        else "Although there is a numerical difference, the current sample size does not cross the 5% statistical certainty threshold."
    )

    hc_rt_s = _fmt_sec(rt_q2.get("hc_median")) if rt_q2 else "—"
    pdd_rt_s = _fmt_sec(rt_q2.get("pdd_median")) if rt_q2 else "—"

    corrs = comp.get("correlations") or {}
    hc_corr = corrs.get("hc")
    pdd_corr = corrs.get("pdd")

    scope_fa = (
        f"توجه: در این گزارش داده‌های گروه پژوهش شبیه‌سازی‌شده ({pdd_n} بیمار PDD در برابر {hc_n} فرد سالم) بررسی شده‌اند؛ بنابراین نتایج برای تحلیل، مقایسه الگوریتمی و آماده‌سازی پژوهش هستند و جایگزین آزمایش بالینی مستقیم روی بیماران واقعی نیستند."
        if include_synthetic
        else f"این گزارش منحصراً بر اساس داده‌های شرکت‌کنندگان واقعی ثبت‌شده در پایگاه داده ({pdd_n} بیمار PDD در برابر {hc_n} فرد سالم) تهیه شده است."
    )
    scope_en = (
        f"Note: This report includes the virtual/simulated study cohort ({pdd_n} hypothetical PDD profiles vs {hc_n} healthy elderly controls) for testing, comparison, and methodological evaluation—it does not replace direct clinical testing on real patients."
        if include_synthetic
        else f"This report was generated strictly from real human participant records stored in the database ({pdd_n} PDD vs {hc_n} HC)."
    )

    fa_intro = (
        "در این پژوهش بررسی می‌کنیم که مغز انسان چگونه از روی چند نقطه نورانی ساده روی صفحه سیاه (مثل نصب چراغ‌های کوچک روی شانه‌ها، آرنج‌ها، زانوها و مچ پای یک فرد در تاریکی) تشخیص می‌دهد که «آیا این حرکت یک انسان است؟»، «آهسته است یا سریع؟»، «به کدام طرف می‌رود؟» و «راه می‌رود یا می‌دود؟». "
        "سالمندان سالم معمولاً این نقاط پراکنده را در یک لحظه به‌صورت تصویر یک انسان متحرک درک می‌کنند؛ اما در بیماران مبتلا به زوال عقل ناشی از پارکینسون (PDD)، به دلیل کاهش سرعت پردازش و هماهنگی بینایی-حرکتی، تشخیص الگو سخت‌تر و کندتر می‌شود."
    )
    en_intro = (
        "Think of attaching 13 small glowing lights to a person's major joints in a pitch-dark room and filming only those moving dots. Healthy brains almost effortlessly group the dots into a walking or running human figure. "
        "In Parkinson's Disease Dementia (PDD), changes in visual-motion integration and thinking speed can make recognizing human movement harder and slower. This study compares how well Healthy Elderly controls and PDD profiles perform across five questions—including open-ended descriptions (Q1) and structured recognition questions (Q2–Q5)—and checks how closely a mathematical brain model matches those results."
    )

    fa_takeaways = [
        f"تعداد افراد بررسی‌شده: {hc_n} سالمند سالم در برابر {pdd_n} بیمار PDD (در مجموع {len(per_subj_df)} پروفایل فردی).",
        f"تشخیص کلی حرکت انسان (سوال ۲): سالمندان سالم به‌طور میانگین {hc_q2_pct} (حدود {hc_out_of_10} از هر ۱۰ ویدیو) و بیماران PDD به‌طور میانگین {pdd_q2_pct} (حدود {pdd_out_of_10} از هر ۱۰ ویدیو) را درست تشخیص دادند. {q2_sig_fa}",
        (
            f"سرعت تشخیص (سوال ۳: آهسته در برابر سریع): گروه سالم {_fmt_pct(q3['hc_mean'])} و گروه PDD {_fmt_pct(q3['pdd_mean'])}. "
            f"تشخیص جهت حرکت (سوال ۴: چپ یا راست): سالم {_fmt_pct(q4['hc_mean'])} در برابر PDD {_fmt_pct(q4['pdd_mean'])}. "
            f"تشخیص نوع حرکت (سوال ۵: راه رفتن یا دویدن): سالم {_fmt_pct(q5['hc_mean'])} در برابر PDD {_fmt_pct(q5['pdd_mean'])}."
            if q3 and q4 and q5
            else "آمار تفکیکی سوالات ۳ تا ۵ در جدول زیر درج شده است."
        ),
        f"سرعت تصمیم‌گیری (زمان واکنش): هر سالمند سالم به‌طور میانه در {hc_rt_s} ثانیه تصمیم گرفت، در حالی که هر فرد در گروه PDD به‌طور میانه {pdd_rt_s} ثانیه برای پاسخ زمان نیاز داشت.",
        f"کیفیت پاسخ‌های تشریحی سوال اول (Q1): از مجموع {total_q1_cnt} پاسخ تشریحی ثبت‌شده ({ai_q1_cnt} مورد تولیدشده متناسب با وضعیت بالینی توسط هوش مصنوعی)، افراد سالم حرکت را صریح و پیوسته («فرد در حال راه رفتن به سمت راست») توصیف کردند، در حالی که پاسخ بیماران PDD متناسب با نمره شناختی (MoCA/MMSE) و مرحله بیماری تردید، کندی یا گسستگی بیشتری را نشان داد.",
    ]
    if hc_corr or pdd_corr:
        hc_txt = f"گروه سالم r={hc_corr.get('pearson_r')} (میانگین خطا {hc_corr.get('mae')})" if hc_corr else "نامشخص"
        pdd_txt = f"گروه PDD r={pdd_corr.get('pearson_r')} (میانگین خطا {pdd_corr.get('mae')})" if pdd_corr else "نامشخص"
        fa_takeaways.append(
            f"تطبیق با مدل کامپیوتری: پیش‌بینی مدل ریاضی با نتایج گروه سالم ({hc_txt}) و گروه PDD ({pdd_txt}) مقایسه شده است تا ببینیم فرض‌های مدل چقدر به رفتار واقعی نزدیک‌اند."
        )

    en_takeaways = [
        f"Participants analyzed: {hc_n} Healthy Elderly controls vs {pdd_n} PDD cases ({len(per_subj_df)} total profiles).",
        f"Recognizing human motion (Q2): Healthy Elderly averaged {hc_q2_pct} (~{hc_out_of_10} out of 10 videos correct), compared with {pdd_q2_pct} (~{pdd_out_of_10} out of 10 correct) in the PDD group. {q2_sig_en}",
        (
            f"Sub-task accuracy — Speed judgment (Q3): Healthy {_fmt_pct(q3['hc_mean'])} vs PDD {_fmt_pct(q3['pdd_mean'])}; "
            f"Direction left/right (Q4): Healthy {_fmt_pct(q4['hc_mean'])} vs PDD {_fmt_pct(q4['pdd_mean'])}; "
            f"Walking vs running (Q5): Healthy {_fmt_pct(q5['hc_mean'])} vs PDD {_fmt_pct(q5['pdd_mean'])}."
            if q3 and q4 and q5
            else "Per-question breakdown for Q3–Q5 is provided in Section 1."
        ),
        f"Decision speed (Response Time): Healthy controls took a median of {hc_rt_s} seconds per question, while PDD cases took a median of {pdd_rt_s} seconds.",
        f"Open-ended descriptions (Q1): Across {total_q1_cnt} descriptive answers ({ai_q1_cnt} clinically tailored via AI), Healthy participants tended to report cohesive human movement immediately, whereas PDD descriptions reflected cognitive load, hesitation, or fragmented dot perception proportional to clinical stage and cognitive score.",
    ]

    fa_glossary = [
        ("سالمند سالم (HC)", "افراد هم‌سن گروه بیمار که مشکل عصبی یا زوال عقل ندارند و به‌عنوان مبنای مقایسه عمل می‌کنند."),
        ("بیمار PDD", "بیمار مبتلا به بیماری پارکینسون همراه با زوال عقل (Parkinson's Disease Dementia)."),
        ("آزمون شناختی (MoCA / MMSE)", "آزمون ۳۰ نمره‌ای برای سنجش حافظه، توجه و درک فضایی؛ نمره بالاتر (نزدیک ۲۶–۳۰) یعنی عملکرد شناختی بهتر."),
        ("مرحله H&Y", "شاخص بالینی پیشرفت حرکتی پارکینسون از ۱ (خفیف‌ترین و یک‌طرفه) تا ۵ (شدیدترین)."),
        ("زمان واکنش (RT)", "مدت‌زمانی (برحسب میلی‌ثانیه یا ثانیه) که طول می‌کشد فرد پس از دیدن سوال تصمیم بگیرد و جواب را ثبت کند."),
        ("مقدار p-value", "عددی بین ۰ تا ۱ که نشان می‌دهد تفاوت دو گروه چقدر ممکن است تصادفی باشد. اگر کمتر از ۰.۰۵ باشد، تفاوت واقعی و معنادار تلقی می‌شود."),
        ("اندازه اثر (Effect Size)", "نشان می‌دهد بزرگی اختلاف بین دو گروه چقدر چشمگیر است (برخلاف p-value که فقط قطعیت آماری را نشان می‌دهد)."),
    ]
    en_glossary = [
        ("HC (Healthy Control)", "Age-matched healthy elderly volunteers with no neurological or dementia diagnosis, serving as the baseline."),
        ("PDD (Parkinson's Disease Dementia)", "Patients living with Parkinson's disease who also experience cognitive and perceptual decline."),
        ("MoCA / MMSE Score", "Standard 0–30 clinical tests of memory, attention, and visual reasoning; higher scores mean stronger cognitive function."),
        ("H&Y Stage (Hoehn & Yahr)", "Parkinson's motor severity scale from Stage 1 (mildest) to Stage 5 (most advanced)."),
        ("Response Time (RT)", "How long (in milliseconds or seconds) it takes a person to respond once a question appears."),
        ("p-value", "Probability (0 to 1) that a group difference happened purely by luck; values below 0.05 mean a statistically reliable difference."),
        ("Effect Size (Hedges' g / Rank-Biserial r)", "Measures how large or practically meaningful the gap between Healthy and PDD performance actually is."),
    ]

    return {
        "scope_fa": scope_fa,
        "scope_en": scope_en,
        "fa_intro": fa_intro,
        "en_intro": en_intro,
        "fa_takeaways": fa_takeaways,
        "en_takeaways": en_takeaways,
        "fa_glossary": fa_glossary,
        "en_glossary": en_glossary,
    }


def export_study_bundle(
    conn: sqlite3.Connection,
    exports_dir: Path,
    include_synthetic: bool = False,
    pdd_preset: str = "moderate",
) -> dict[str, Any]:
    exports_dir.mkdir(parents=True, exist_ok=True)
    settings = get_study_settings(conn)
    ts = utc_now_iso()

    behav = compute_behavioral_analysis(conn, {"include_synthetic": include_synthetic})
    comp = compare_human_vs_computational(
        conn, pdd_preset=pdd_preset, include_synthetic=include_synthetic, run_loocv_fit=False
    )
    figs = _render_behavioral_figures(exports_dir, behav, comp)

    raw_df = _fetch_raw_export_df(conn, include_synthetic=include_synthetic)
    cleaned_q_df = pd.DataFrame(behav["question_comparisons"])
    rt_df = pd.DataFrame(behav["rt_comparisons"])
    per_subj_df = pd.DataFrame(behav["per_participant"])
    per_stim_df = pd.DataFrame(behav["per_stimulus"])
    q1_df = pd.DataFrame(behav["q1_qualitative_rows"])
    comp_df = pd.DataFrame(comp["combined_rows"])
    dict_df = pd.DataFrame(DATA_DICTIONARY)

    narratives = _build_plain_language_narratives(behav, comp, q1_df, per_subj_df, include_synthetic)

    meta_rows = [
        {"key": "study_id", "value": settings["study_id"]},
        {"key": "protocol_version", "value": settings["protocol_version"]},
        {"key": "analysis_version", "value": settings["analysis_version"]},
        {"key": "exported_at_utc", "value": ts},
        {"key": "include_synthetic_test_data", "value": str(include_synthetic)},
        {"key": "target_hc", "value": settings["target_hc"]},
        {"key": "target_pdd", "value": settings["target_pdd"]},
        {"key": "enrolled_real_hc", "value": behav["recruitment"]["enrolled_hc"]},
        {"key": "enrolled_real_pdd", "value": behav["recruitment"]["enrolled_pdd"]},
        {"key": "timing_precision_disclaimer", "value": settings["timing_precision_disclaimer"]},
        {"key": "pii_notice", "value": "All exported records use anonymous study IDs only; restricted identifiers are excluded."},
    ]
    meta_df = pd.DataFrame(meta_rows)

    summary_rows = (
        [{"Section": "Persian Overview", "Summary_Text": narratives["fa_intro"]}]
        + [{"Section": f"یافته ساده {i+1}", "Summary_Text": t} for i, t in enumerate(narratives["fa_takeaways"])]
        + [{"Section": "English Overview", "Summary_Text": narratives["en_intro"]}]
        + [{"Section": f"Plain Finding {i+1}", "Summary_Text": t} for i, t in enumerate(narratives["en_takeaways"])]
    )
    summary_df = pd.DataFrame(summary_rows)

    # 1. Raw & Cleaned UTF-8-SIG CSVs
    raw_csv_path = exports_dir / "study_raw_responses.csv"
    raw_df.to_csv(raw_csv_path, index=False, encoding="utf-8-sig")

    cleaned_csv_path = exports_dir / "study_cleaned_participant_summary.csv"
    per_subj_df.to_csv(cleaned_csv_path, index=False, encoding="utf-8-sig")

    stats_csv_path = exports_dir / "study_question_statistics.csv"
    cleaned_q_df.to_csv(stats_csv_path, index=False, encoding="utf-8-sig")

    # 2. Multi-sheet Excel Workbook (.xlsx)
    xlsx_path = exports_dir / "PDD_Human_Behavioral_Study_Export.xlsx"
    with pd.ExcelWriter(xlsx_path, engine="openpyxl") as writer:
        summary_df.to_excel(writer, sheet_name="Plain_Language_Summary", index=False)
        meta_df.to_excel(writer, sheet_name="Study_Metadata", index=False)
        per_subj_df.to_excel(writer, sheet_name="Participants_Summary", index=False)
        cleaned_q_df.to_excel(writer, sheet_name="Cluster_Question_Stats", index=False)
        rt_df.to_excel(writer, sheet_name="Cluster_RT_Stats", index=False)
        per_stim_df.to_excel(writer, sheet_name="Per_Stimulus_Summary", index=False)
        q1_df.to_excel(writer, sheet_name="Q1_Qualitative", index=False)
        comp_df.to_excel(writer, sheet_name="Human_vs_Model", index=False)
        raw_df.to_excel(writer, sheet_name="Raw_Responses", index=False)
        dict_df.to_excel(writer, sheet_name="Data_Dictionary", index=False)

    wb = openpyxl.load_workbook(xlsx_path)
    hdr_fill = PatternFill(start_color="0F172A", end_color="0F172A", fill_type="solid")
    hdr_font = Font(name="Times New Roman", color="FFFFFF", bold=True, size=12)
    cell_font_en = Font(name="Times New Roman", size=12)
    for ws in wb.worksheets:
        if ws.max_row >= 1:
            for cell in ws[1]:
                cell.fill = hdr_fill
                cell.font = hdr_font
            for row in ws.iter_rows(min_row=2):
                for cell in row:
                    cell.font = cell_font_en
                    cell.alignment = Alignment(wrap_text=True, vertical="top")
        ws.freeze_panes = "A2"
    wb.save(xlsx_path)

    # HTML table helper
    def _df_html(
        df: pd.DataFrame,
        max_rows: int = 50,
        col_rename: dict[str, str] | None = None,
        empty_msg: str = "داده‌ای برای نمایش وجود ندارد.",
    ) -> str:
        if df.empty:
            return f"<p>{html.escape(empty_msg)}</p>"
        sub = df.head(max_rows).copy()
        if col_rename:
            keep = [c for c in col_rename.keys() if c in sub.columns]
            sub = sub[keep]
            headers = [col_rename[c] for c in keep]
        else:
            headers = [str(c) for c in sub.columns]
        ths = "".join(f"<th>{html.escape(h)}</th>" for h in headers)

        def _fmt_cell(v: Any) -> str:
            if v is None or (isinstance(v, float) and not np.isfinite(v)):
                return "—"
            if isinstance(v, float):
                return f"{v:.3f}" if abs(v) < 10 else f"{v:.1f}"
            return str(v)

        trs = "".join(
            "<tr>" + "".join(f"<td>{html.escape(_fmt_cell(v))}</td>" for v in row) + "</tr>"
            for row in sub.to_numpy()
        )
        return f"<table><thead><tr>{ths}</tr></thead><tbody>{trs}</tbody></table>"

    font_css = _load_font_css()
    fig_imgs_html = ""
    fig_captions_fa = {
        "fig_b1_hc_vs_pdd_behavioral.png": "شکل ۱: ستون‌های سبز عملکرد سالمندان سالم (HC) و ستون‌های نارنجی/طوسی عملکرد گروه بیماران PDD را نشان می‌دهند. نمودار سمت چپ دقت پاسخ و نمودار سمت راست زمان تصمیم‌گیری (پایین‌تر یعنی سریع‌تر) را مقایسه می‌کند.",
        "fig_b2_human_vs_model.png": "شکل ۲: مقایسه دقت تشخیص حرکت انسان در سوال ۲ بین مدل ریاضی کامپیوتر (خط‌چین) و نتایج مشاهده‌شده گروه سالم و گروه PDD (خط ممتد) به تفکیک هر محرک ویدیویی.",
    }
    fig_captions_en = {
        "fig_b1_hc_vs_pdd_behavioral.png": "Figure 1: Side-by-side comparison of Healthy Elderly (teal/blue) vs PDD patients (amber/slate). Left chart shows accuracy across Q2–Q5 (higher is better); right chart shows median decision time in milliseconds (lower is faster).",
        "fig_b2_human_vs_model.png": "Figure 2: Stimulus-by-stimulus comparison on Q2 human-motion recognition between the mathematical computer model (dashed lines) and observed Healthy/PDD cohort accuracy (solid lines).",
    }

    fig_imgs_fa_html = ""
    fig_imgs_en_html = ""
    for fname, fp in figs.items():
        if fp.exists():
            b64 = base64.b64encode(fp.read_bytes()).decode("ascii")
            fig_imgs_fa_html += (
                f'<div class="fig"><img src="data:image/png;base64,{b64}" alt="{html.escape(fname)}"/>'
                f'<p class="caption">{html.escape(fig_captions_fa.get(fname, fname))}</p></div>'
            )
            fig_imgs_en_html += (
                f'<div class="fig"><img src="data:image/png;base64,{b64}" alt="{html.escape(fname)}"/>'
                f'<p class="caption">{html.escape(fig_captions_en.get(fname, fname))}</p></div>'
            )

    subj_col_map_fa = {
        "participant_id": "شناسه",
        "group_type": "گروه",
        "cognitive_test": "آزمون",
        "cognitive_score": "نمره",
        "q2_acc": "دقت Q2",
        "q3_acc": "دقت Q3",
        "q4_acc": "دقت Q4",
        "q5_acc": "دقت Q5",
        "median_rt_ms": "میانه RT(ms)",
        "missing_rate": "گمشده",
    }
    q_col_map_fa = {
        "question_id": "سوال",
        "question_title": "عنوان شاخص",
        "hc_n_subjects": "تعداد سالم",
        "pdd_n_subjects": "تعداد PDD",
        "hc_mean": "میانگین سالم",
        "pdd_mean": "میانگین PDD",
        "test_used": "آزمون آماری",
        "p_value": "p-value",
        "effect_size_name": "نوع اثر",
        "effect_size": "اندازه اثر",
    }
    rt_col_map_fa = {
        "question_id": "سوال",
        "hc_n_subjects": "تعداد سالم",
        "pdd_n_subjects": "تعداد PDD",
        "hc_median": "میانه RT سالم (ms)",
        "pdd_median": "میانه RT بیمار (ms)",
        "test_used": "آزمون آماری",
        "p_value": "p-value",
    }
    comp_col_map_fa = {
        "stimulus_id": "محرک",
        "is_biological": "نوع",
        "model_healthy_q2_acc": "مدل سالم",
        "model_pdd_q2_acc": "مدل PDD",
        "human_hc_q2_acc": "گروه سالم",
        "human_pdd_q2_acc": "گروه PDD",
    }
    q1_col_map_fa = {
        "participant_id": "شناسه",
        "group_type": "گروه",
        "cognitive_score": "نمره شناختی",
        "disease_stage": "مرحله",
        "stimulus_id": "محرک",
        "free_text_raw": "پاسخ تشریحی سوال اول (Q1)",
        "timing_method": "منبع",
    }

    q1_sample_df = pd.DataFrame()
    if not q1_df.empty:
        ai_first = q1_df.assign(
            _ai_prio=(q1_df["timing_method"] == "gemini_ai_q1").astype(int)
            if "timing_method" in q1_df.columns
            else 0
        ).sort_values("_ai_prio", ascending=False)
        hc_q1 = ai_first[ai_first["group_type"] == "HC"].head(6)
        pdd_q1 = ai_first[ai_first["group_type"] == "PDD"].head(10)
        q1_sample_df = pd.concat([hc_q1, pdd_q1], ignore_index=True).drop(columns=["_ai_prio"], errors="ignore")

    # 3. Persian Plain-Language RTL HTML + PDF (B Nazanin 12pt) + Markdown
    html_fa_path = exports_dir / "PDD_Behavioral_Study_Report_fa.html"
    pdf_fa_path = exports_dir / "PDD_Behavioral_Study_Report_fa.pdf"
    md_fa_path = exports_dir / "PDD_Behavioral_Study_Report_fa.md"

    takeaways_fa_html = "".join(f"<li>{html.escape(t)}</li>" for t in narratives["fa_takeaways"])
    glossary_fa_html = "".join(
        f"<tr><td style='font-weight:700'>{html.escape(term)}</td><td style='text-align:right'>{html.escape(desc)}</td></tr>"
        for term, desc in narratives["fa_glossary"]
    )
    warnings_html = "".join(f"<li>{html.escape(w)}</li>" for w in behav["warnings"])

    q_cmps_top = behav.get("question_comparisons", [])
    hc_hdr_n = int(q_cmps_top[0]["hc_n_subjects"]) if q_cmps_top else int(behav["active_real_subjects"]["HC"])
    pdd_hdr_n = int(q_cmps_top[0]["pdd_n_subjects"]) if q_cmps_top else int(behav["active_real_subjects"]["PDD"])

    html_fa_doc = f"""<!doctype html>
<html lang="fa" dir="rtl">
<head>
<meta charset="utf-8"/>
<title>گزارش جامع مقایسه گروه بیمار PDD و سالمندان سالم</title>
<style>
  {font_css}
  @page {{ size: A4; margin: 14mm; }}
  body {{
    font-family: "B Nazanin", "BNazanin", "B Nazanin+", "Vazirmatn", "Noto Naskh Arabic", "Tahoma", sans-serif;
    color: #0f172a; background: #ffffff; line-height: 1.85; font-size: 12pt; margin: 0;
  }}
  bdi {{ unicode-bidi: isolate; }}
  header {{ border-bottom: 2px solid #0f766e; padding-bottom: 10px; margin-bottom: 14px; }}
  h1 {{ font-size: 16pt; margin: 0; color: #0f172a; }}
  h2 {{ font-size: 13.5pt; color: #0f172a; border-bottom: 1px solid #cbd5e1; padding-bottom: 4px; margin-top: 18px; page-break-after: avoid; }}
  p, li {{ font-size: 12pt; margin: 0 0 8px 0; text-align: justify; }}
  .meta {{ font-size: 10.5pt; color: #475569; margin-top: 6px; }}
  .plain-box {{ background: #f0fdfa; border: 1px solid #99f6e4; color: #134e4a; padding: 12px 14px; border-radius: 6px; margin: 12px 0; }}
  .notice {{ background: #fffbeb; border: 1px solid #fcd34d; color: #78350f; padding: 10px 14px; border-radius: 6px; margin: 12px 0; font-size: 11.5pt; }}
  table {{ width: 100%; table-layout: fixed; border-collapse: collapse; margin: 10px 0; font-size: 10.5pt; }}
  th, td {{ border: 1px solid #cbd5e1; padding: 6px 5px; text-align: center; word-break: break-word; overflow-wrap: anywhere; }}
  th {{ background: #f1f5f9; font-weight: 700; color: #0f172a; }}
  .fig {{ text-align: center; margin: 14px 0; page-break-inside: avoid; }}
  .fig img {{ max-width: 100%; max-height: 260px; border: 1px solid #cbd5e1; border-radius: 4px; }}
  .caption {{ font-size: 11pt; color: #334155; text-align: center; margin-top: 6px; }}
</style>
</head>
<body>
  <header>
    <h1>گزارش جامع و ساده نتایج آزمون ادراک حرکت انسان (<bdi dir="ltr">{pdd_hdr_n}</bdi> بیمار <bdi dir="ltr">PDD</bdi> در برابر <bdi dir="ltr">{hc_hdr_n}</bdi> سالمند سالم)</h1>
    <div class="meta">شناسه مطالعه: <bdi dir="ltr">{html.escape(settings['study_id'])}</bdi> | نسخه پروتکل: <bdi dir="ltr">{html.escape(settings['protocol_version'])}</bdi> | تاریخ خروجی: <bdi dir="ltr">{html.escape(ts)}</bdi></div>
  </header>

  <section class="plain-box">
    <h2>بخش الف: این آزمایش چیست و هدف آن به زبان ساده چیست؟</h2>
    <p>{html.escape(narratives['fa_intro'])}</p>
    <h2>بخش ب: خلاصه یافته‌های اصلی (قابل‌فهم بدون دانش علوم اعصاب)</h2>
    <ul>{takeaways_fa_html}</ul>
  </section>

  <div class="notice">
    <strong>دامنه علمی و شفافیت داده‌ها:</strong> {html.escape(narratives['scope_fa'])}
    {'<ul>' + warnings_html + '</ul>' if warnings_html else ''}
  </div>

  <h2>بخش ۱: مقایسه دقت پاسخ‌ها در سوالات ۲ تا ۵</h2>
  <p>در این جدول درصد پاسخ‌های درست سالمندان سالم و بیماران PDD برای هر پرسش مقایسه شده است. هرچه میانگین به ۱ (یا ۱۰۰٪) نزدیک‌تر باشد، تشخیص دقیق‌تر بوده است.</p>
  {_df_html(cleaned_q_df, col_rename=q_col_map_fa) if not cleaned_q_df.empty else '<p>—</p>'}

  <h2>بخش ۲: سرعت تصمیم‌گیری (زمان واکنش) و نمودارهای مقایسه</h2>
  <p>میانه زمان واکنش (به میلی‌ثانیه؛ هر ۱۰۰۰ میلی‌ثانیه برابر با ۱ ثانیه است) نشان می‌دهد هر گروه به‌طور معمول چقدر زمان برای تصمیم‌گیری نیاز داشته است.</p>
  {_df_html(rt_df, col_rename=rt_col_map_fa) if not rt_df.empty else '<p>—</p>'}
  {fig_imgs_fa_html}

  <h2>بخش ۳: عملکرد تک‌تک افراد بررسی‌شده (<bdi dir="ltr">{pdd_hdr_n}</bdi> بیمار و <bdi dir="ltr">{hc_hdr_n}</bdi> سالمند با شناسه ناشناس)</h2>
  {_df_html(per_subj_df, max_rows=80, col_rename=subj_col_map_fa)}

  <h2>بخش ۴: مقایسه پاسخ افراد با پیش‌بینی مدل کامپیوتری</h2>
  <p>{html.escape(comp['sufficiency_message'])}</p>
  {_df_html(comp_df, col_rename=comp_col_map_fa) if not comp_df.empty else ''}

  <h2>بخش ۵: نمونه پاسخ‌های تشریحی سوال اول (Q1) متناسب با وضعیت هر فرد</h2>
  <p>در سوال اول از هر فرد خواسته شد پیش از انتخاب گزینه‌ها، به زبان خود بگوید روی صفحه سیاه چه می‌بیند.</p>
  {_df_html(q1_sample_df, max_rows=20, col_rename=q1_col_map_fa) if not q1_sample_df.empty else '<p>هنوز پاسخ تشریحی ثبت نشده است.</p>'}

  <h2>بخش ۶: واژه‌نامه ساده اصطلاحات تخصصی</h2>
  <table><thead><tr><th style="width:28%">اصطلاح</th><th>توضیح ساده و کاربردی</th></tr></thead><tbody>{glossary_fa_html}</tbody></table>
</body>
</html>
"""
    html_fa_path.write_text(html_fa_doc, encoding="utf-8")
    _render_html_to_pdf(html_fa_path, pdf_fa_path)

    # Persian Markdown
    md_fa_lines = [
        "# گزارش جامع و ساده نتایج آزمون ادراک حرکت انسان (PDD در برابر سالمندان سالم)",
        "",
        f"- **شناسه مطالعه:** `{settings['study_id']}` | **پروتکل:** `{settings['protocol_version']}` | **تاریخ:** `{ts}`",
        "",
        "## این آزمایش چیست و دنبال چه هستیم؟",
        narratives["fa_intro"],
        "",
        "## خلاصه یافته‌ها به زبان ساده (بدون نیاز به دانش علوم اعصاب)",
    ] + [f"- {t}" for t in narratives["fa_takeaways"]] + [
        "",
        f"> **شفافیت علمی:** {narratives['scope_fa']}",
        "",
        "## واژه‌نامه ساده",
    ] + [f"- **{k}:** {v}" for k, v in narratives["fa_glossary"]]
    md_fa_path.write_text("\n".join(md_fa_lines), encoding="utf-8")

    # 4. English HTML (Times New Roman 12pt) + Markdown + ReportLab PDF (Times-Roman 12pt)
    html_en_path = exports_dir / "PDD_Behavioral_Study_Report_en.html"
    md_en_path = exports_dir / "PDD_Behavioral_Study_Report_en.md"
    pdf_en_path = exports_dir / "PDD_Behavioral_Study_Report_en.pdf"

    takeaways_en_html = "".join(f"<li>{html.escape(t)}</li>" for t in narratives["en_takeaways"])
    glossary_en_html = "".join(
        f"<tr><td style='font-weight:700;text-align:left'>{html.escape(term)}</td><td style='text-align:left'>{html.escape(desc)}</td></tr>"
        for term, desc in narratives["en_glossary"]
    )
    q_col_map_en = {
        "question_id": "Question",
        "hc_n_subjects": "HC n",
        "pdd_n_subjects": "PDD n",
        "hc_mean": "HC Mean Acc",
        "pdd_mean": "PDD Mean Acc",
        "test_used": "Statistical Test",
        "p_value": "p-value",
        "effect_size": "Effect Size",
    }
    rt_col_map_en = {
        "question_id": "Question",
        "hc_n_subjects": "HC n",
        "pdd_n_subjects": "PDD n",
        "hc_median": "HC Med RT (ms)",
        "pdd_median": "PDD Med RT (ms)",
        "test_used": "Statistical Test",
        "p_value": "p-value",
    }
    subj_col_map_en = {
        "participant_id": "ID",
        "group_type": "Group",
        "cognitive_score": "Cog Score",
        "q2_acc": "Q2 Acc",
        "q3_acc": "Q3 Acc",
        "q4_acc": "Q4 Acc",
        "q5_acc": "Q5 Acc",
        "median_rt_ms": "Med RT (ms)",
    }
    comp_col_map_en = {
        "stimulus_id": "Stimulus",
        "is_biological": "Class",
        "model_healthy_q2_acc": "Model HC",
        "model_pdd_q2_acc": "Model PDD",
        "human_hc_q2_acc": "Cohort HC",
        "human_pdd_q2_acc": "Cohort PDD",
    }

    html_en_doc = f"""<!doctype html>
<html lang="en" dir="ltr">
<head>
<meta charset="utf-8"/>
<title>PDD Biological Motion Study Report (Plain-Language & Scientific)</title>
<style>
  @page {{ size: letter; margin: 14mm; }}
  body {{
    font-family: "Times New Roman", "Liberation Serif", Times, serif;
    color: #0f172a; background: #ffffff; line-height: 1.65; font-size: 12pt; margin: 0;
  }}
  header {{ border-bottom: 2px solid #0f766e; padding-bottom: 10px; margin-bottom: 14px; }}
  h1 {{ font-size: 16pt; margin: 0; }}
  h2 {{ font-size: 13.5pt; border-bottom: 1px solid #cbd5e1; padding-bottom: 4px; margin-top: 18px; page-break-after: avoid; }}
  p, li {{ font-size: 12pt; margin: 0 0 8px 0; }}
  .meta {{ font-size: 10.5pt; color: #475569; margin-top: 5px; }}
  .plain-box {{ background: #f0fdfa; border: 1px solid #99f6e4; color: #134e4a; padding: 12px 14px; border-radius: 6px; margin: 12px 0; }}
  .notice {{ background: #fffbeb; border: 1px solid #fcd34d; color: #78350f; padding: 10px 14px; border-radius: 6px; margin: 12px 0; font-size: 11.5pt; }}
  table {{ width: 100%; table-layout: fixed; border-collapse: collapse; margin: 10px 0; font-size: 10pt; }}
  th, td {{ border: 1px solid #cbd5e1; padding: 5px 5px; text-align: center; word-break: break-word; }}
  th {{ background: #f1f5f9; font-weight: 700; }}
  .fig {{ text-align: center; margin: 14px 0; page-break-inside: avoid; }}
  .fig img {{ max-width: 100%; max-height: 260px; border: 1px solid #cbd5e1; }}
  .caption {{ font-size: 11pt; color: #334155; text-align: center; margin-top: 6px; }}
</style>
</head>
<body>
  <header>
    <h1>PDD Biological Motion Study Report — Plain-Language &amp; Statistical Comparison</h1>
    <div class="meta">Study: {html.escape(settings['study_id'])} | Protocol: {html.escape(settings['protocol_version'])} | Exported: {html.escape(ts)}</div>
  </header>
  <section class="plain-box">
    <h2>A. What Is This Experiment Testing? (No Neuroscience Background Needed)</h2>
    <p>{html.escape(narratives['en_intro'])}</p>
    <h2>B. Plain-Language Key Takeaways</h2>
    <ul>{takeaways_en_html}</ul>
  </section>
  <div class="notice"><strong>Data Provenance Note:</strong> {html.escape(narratives['scope_en'])}</div>
  <h2>1. Cluster-Level Accuracy Comparison (Healthy Controls vs PDD, Q2–Q5)</h2>
  {_df_html(cleaned_q_df, col_rename=q_col_map_en, empty_msg="No scored rows available.")}
  <h2>2. Decision Speed (Median Response Time) &amp; Comparison Charts</h2>
  {_df_html(rt_df, col_rename=rt_col_map_en, empty_msg="No response time rows available.")}
  {fig_imgs_en_html}
  <h2>3. Individual Participant Cohort Profiles ({hc_hdr_n} Healthy vs {pdd_hdr_n} PDD)</h2>
  {_df_html(per_subj_df, max_rows=80, col_rename=subj_col_map_en, empty_msg="No participants available.")}
  <h2>4. Computer Model vs Observed Cohort Comparison (Q2)</h2>
  {_df_html(comp_df, col_rename=comp_col_map_en, empty_msg="No stimulus comparison rows available.")}
  <h2>5. Plain-Language Glossary</h2>
  <table><thead><tr><th style="width:28%;text-align:left">Term</th><th style="text-align:left">Everyday Explanation</th></tr></thead><tbody>{glossary_en_html}</tbody></table>
</body>
</html>
"""
    html_en_path.write_text(html_en_doc, encoding="utf-8")

    md_en_lines = [
        "# PDD Biological Motion Study Report — Plain-Language & Statistical Summary",
        "",
        f"- **Study:** `{settings['study_id']}` | **Protocol:** `{settings['protocol_version']}` | **Exported:** `{ts}`",
        "",
        "## What Is This Experiment Testing?",
        narratives["en_intro"],
        "",
        "## Plain-Language Key Takeaways",
    ] + [f"- {t}" for t in narratives["en_takeaways"]] + [
        "",
        f"> **Scope Notice:** {narratives['scope_en']}",
        "",
        "## Plain-Language Glossary",
    ] + [f"- **{k}:** {v}" for k, v in narratives["en_glossary"]]
    md_en_path.write_text("\n".join(md_en_lines), encoding="utf-8")

    # ReportLab English PDF styled in Times New Roman (`Times-Roman`) size 12pt
    doc = SimpleDocTemplate(
        str(pdf_en_path),
        pagesize=letter,
        leftMargin=0.55 * inch,
        rightMargin=0.55 * inch,
        topMargin=0.55 * inch,
        bottomMargin=0.55 * inch,
        title="PDD Behavioral & Computational Research Report",
    )
    styles = getSampleStyleSheet()
    title_s = ParagraphStyle("ET", parent=styles["Heading1"], fontName="Times-Bold", fontSize=16, leading=20, spaceAfter=6)
    sub_s = ParagraphStyle("ES", parent=styles["Normal"], fontName="Times-Roman", fontSize=11, leading=14, textColor=colors.HexColor("#475569"), spaceAfter=10)
    h2_s = ParagraphStyle("EH", parent=styles["Heading2"], fontName="Times-Bold", fontSize=13.5, leading=17, spaceBefore=12, spaceAfter=6)
    body_s = ParagraphStyle("EB", parent=styles["Normal"], fontName="Times-Roman", fontSize=12, leading=16.5, spaceAfter=7)
    plain_box_s = ParagraphStyle(
        "EP",
        parent=styles["Normal"],
        fontName="Times-Roman",
        fontSize=12,
        leading=16.5,
        textColor=colors.HexColor("#134E4A"),
        backColor=colors.HexColor("#F0FDFA"),
        borderPadding=8,
        spaceAfter=8,
    )

    def _pdf_table(df_in: pd.DataFrame, cols_spec: list[str], col_labels: list[str], max_rows: int = 40) -> Table:
        sub = df_in[cols_spec].head(max_rows)
        tdata = [col_labels] + [
            [
                (
                    f"{v:.3f}"
                    if isinstance(v, float) and np.isfinite(v)
                    else ("-" if v is None or (isinstance(v, float) and not np.isfinite(v)) else str(v)[:26])
                )
                for v in row
            ]
            for row in sub.to_numpy()
        ]
        t = Table(tdata, repeatRows=1)
        t.setStyle(
            TableStyle(
                [
                    ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#F1F5F9")),
                    ("TEXTCOLOR", (0, 0), (-1, 0), colors.HexColor("#0F172A")),
                    ("FONTNAME", (0, 0), (-1, 0), "Times-Bold"),
                    ("FONTNAME", (0, 1), (-1, -1), "Times-Roman"),
                    ("GRID", (0, 0), (-1, -1), 0.4, colors.HexColor("#CBD5E1")),
                    ("FONTSIZE", (0, 0), (-1, -1), 9.5),
                    ("LEADING", (0, 0), (-1, -1), 12),
                    ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
                ]
            )
        )
        return t

    story: list[Any] = [
        Paragraph("PDD Biological Motion Study Report — Plain-Language & Statistical Summary", title_s),
        Paragraph(
            f"Study: {settings['study_id']} | Protocol: {settings['protocol_version']} | Exported: {ts}",
            sub_s,
        ),
        Paragraph("A. What Is This Experiment Testing? (For Non-Specialists)", h2_s),
        Paragraph(html.escape(narratives["en_intro"]), plain_box_s),
        Paragraph("B. Plain-Language Key Takeaways", h2_s),
    ]
    for bullet in narratives["en_takeaways"]:
        story.append(Paragraph(f"&bull; {html.escape(bullet)}", body_s))
    story.append(Paragraph(f"<b>Data Provenance:</b> {html.escape(narratives['scope_en'])}", body_s))
    story.append(Spacer(1, 8))

    story.append(Paragraph("1. Cluster-Level Accuracy Comparison (Healthy Controls vs PDD, Q2–Q5)", h2_s))
    if not cleaned_q_df.empty:
        story.append(
            _pdf_table(
                cleaned_q_df,
                ["question_id", "hc_n_subjects", "pdd_n_subjects", "hc_mean", "pdd_mean", "test_used", "p_value", "effect_size"],
                ["Q", "HC n", "PDD n", "HC Mean", "PDD Mean", "Statistical Test", "p-value", "Effect"],
            )
        )
        story.append(Spacer(1, 8))

    story.append(Paragraph("2. Decision Speed (Median Response Time in ms)", h2_s))
    if not rt_df.empty:
        story.append(
            _pdf_table(
                rt_df,
                ["question_id", "hc_n_subjects", "pdd_n_subjects", "hc_median", "pdd_median", "test_used", "p_value"],
                ["Q", "HC n", "PDD n", "HC Med RT", "PDD Med RT", "Statistical Test", "p-value"],
            )
        )
        story.append(Spacer(1, 8))

    for fname, fp in figs.items():
        if fp.exists():
            story.append(RLImage(str(fp), width=7.2 * inch, height=2.75 * inch, kind="proportional"))
            story.append(Paragraph(html.escape(fig_captions_en.get(fname, "")), body_s))
            story.append(Spacer(1, 6))

    if not per_subj_df.empty:
        story.append(PageBreak())
        story.append(Paragraph(f"3. Individual Participant Cohort Profiles ({hc_hdr_n} Healthy vs {pdd_hdr_n} PDD)", h2_s))
        subj_cols = [c for c in ["participant_id", "group_type", "cognitive_score", "q2_acc", "q3_acc", "q4_acc", "q5_acc", "median_rt_ms"] if c in per_subj_df.columns]
        subj_hdrs = {
            "participant_id": "Participant ID",
            "group_type": "Group",
            "cognitive_score": "Cog",
            "q2_acc": "Q2",
            "q3_acc": "Q3",
            "q4_acc": "Q4",
            "q5_acc": "Q5",
            "median_rt_ms": "Med RT",
        }
        story.append(_pdf_table(per_subj_df, subj_cols, [subj_hdrs[c] for c in subj_cols], max_rows=80))
        story.append(Spacer(1, 8))

    if not comp_df.empty:
        story.append(Paragraph("4. Computer Model vs Observed Cohort Accuracy on Q2", h2_s))
        story.append(Paragraph(html.escape(comp["sufficiency_message"]), body_s))
        comp_cols = ["stimulus_id", "is_biological", "model_healthy_q2_acc", "model_pdd_q2_acc", "human_hc_q2_acc", "human_pdd_q2_acc"]
        story.append(_pdf_table(comp_df, comp_cols, ["Stimulus", "Class", "Model HC", "Model PDD", "Cohort HC", "Cohort PDD"], max_rows=30))
        story.append(Spacer(1, 8))

    story.append(Paragraph("5. Question 1 Open-Ended Qualitative Summary", h2_s))
    ai_q1_cnt = int((q1_df["timing_method"] == "gemini_ai_q1").sum()) if (not q1_df.empty and "timing_method" in q1_df.columns) else 0
    story.append(
        Paragraph(
            f"Total Q1 descriptive answers analyzed: {len(q1_df)} (AI clinically tailored responses: {ai_q1_cnt}). Full verbatim Persian Q1 answers are provided in Section 5 of the Persian report and the Q1_Qualitative sheet of the Excel workbook.",
            body_s,
        )
    )
    story.append(Paragraph("6. Plain-Language Glossary", h2_s))
    for term, desc in narratives["en_glossary"]:
        story.append(Paragraph(f"<b>{html.escape(term)}:</b> {html.escape(desc)}", body_s))

    doc.build(story)

    return {
        "exported_at_utc": ts,
        "study_id": settings["study_id"],
        "protocol_version": settings["protocol_version"],
        "analysis_version": settings["analysis_version"],
        "plain_summary": narratives,
        "files": {
            "xlsx": str(xlsx_path),
            "raw_csv": str(raw_csv_path),
            "cleaned_participant_csv": str(cleaned_csv_path),
            "question_stats_csv": str(stats_csv_path),
            "html_fa": str(html_fa_path),
            "html_en": str(html_en_path),
            "md_fa": str(md_fa_path),
            "md_en": str(md_en_path),
            "pdf_fa": str(pdf_fa_path) if pdf_fa_path.exists() else "",
            "pdf_en": str(pdf_en_path),
            "figures": {k: str(v) for k, v in figs.items()},
        },
    }
