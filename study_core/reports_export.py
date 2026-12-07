"""Behavioral & Combined Scientific Report Exporters:
- 200 DPI Matplotlib PNG figures (Accuracy, RT, Confusion / Model comparison)
- Raw & Cleaned UTF-8-SIG CSVs (excluding all PII)
- Multi-sheet UTF-8 Excel (.xlsx) workbook with Data Dictionary
- Persian RTL HTML + PDF & English ReportLab PDF stamped with study/protocol/analysis metadata
"""

from __future__ import annotations

import base64
import html
import json
from pathlib import Path
import sqlite3
import subprocess
import sys
from typing import Any

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
import openpyxl
from openpyxl.styles import Font, PatternFill
import pandas as pd
from reportlab.lib import colors
from reportlab.lib.pagesizes import letter
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import inch
from reportlab.platypus import Image as RLImage, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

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

    # Figure B1: HC vs PDD Accuracy & Median RT across Q2..Q5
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
    axes[0].bar(x - w / 2, hc_acc, w, label=f"HC (n={behav['active_real_subjects']['HC']})", color="#0F766E")
    axes[0].bar(x + w / 2, pdd_acc, w, label=f"PDD (n={behav['active_real_subjects']['PDD']})", color="#D97706")
    axes[0].set_xticks(x)
    axes[0].set_xticklabels(labels)
    axes[0].set_ylim(0, 1.08)
    axes[0].set_ylabel("Subject-Level Mean Accuracy")
    axes[0].set_title("Behavioral Accuracy by Question (HC vs PDD)")
    axes[0].legend(frameon=False, fontsize=8)
    axes[0].grid(axis="y", alpha=0.25)

    axes[1].bar(x - w / 2, hc_rt, w, label="HC Median RT (ms)", color="#1D4ED8")
    axes[1].bar(x + w / 2, pdd_rt, w, label="PDD Median RT (ms)", color="#64748B")
    axes[1].set_xticks(x)
    axes[1].set_xticklabels(labels)
    axes[1].set_ylabel("Participant Median RT (ms)")
    axes[1].set_title("Response Time (Question Shown -> Submit)")
    axes[1].legend(frameon=False, fontsize=8)
    axes[1].grid(axis="y", alpha=0.25)

    fig.tight_layout()
    b1 = figs_dir / "fig_b1_hc_vs_pdd_behavioral.png"
    fig.savefig(b1, dpi=200)
    plt.close(fig)
    exported["fig_b1_hc_vs_pdd_behavioral.png"] = b1

    # Figure B2: Human vs Computational Model Q2 accuracy per stimulus (if items exist)
    rows = (comp or {}).get("combined_rows") or []
    if rows:
        fig2, ax = plt.subplots(figsize=(10.5, 4.4), dpi=200)
        sx = np.arange(len(rows))
        slabels = [r["stimulus_id"].replace("STIM_", "") for r in rows]
        ax.plot(sx, [r["model_healthy_q2_acc"] for r in rows], "o--", color="#0F766E", label="Model: Healthy (Simulated)")
        ax.plot(sx, [r["model_pdd_q2_acc"] for r in rows], "s--", color="#D97706", label="Model: PDD (Hypothetical)")
        hc_obs = [r["human_hc_q2_acc"] if r["human_hc_q2_acc"] is not None else np.nan for r in rows]
        pdd_obs = [r["human_pdd_q2_acc"] if r["human_pdd_q2_acc"] is not None else np.nan for r in rows]
        ax.plot(sx, hc_obs, "o-", linewidth=2.2, color="#1D4ED8", label="Human: HC (Observed)")
        ax.plot(sx, pdd_obs, "s-", linewidth=2.2, color="#BE123C", label="Human: PDD (Observed)")
        ax.set_xticks(sx)
        ax.set_xticklabels(slabels, rotation=35, ha="right", fontsize=7.5)
        ax.set_ylim(-0.05, 1.08)
        ax.set_ylabel("Human-Motion Detection Accuracy (Q2)")
        ax.set_title("3-Layer Comparison: Computational Model vs Empirical Human Data")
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
        {"key": "pii_notice", "value": "All exported records use anonymous study IDs only; restricted identifiers are physically segregated and excluded."},
    ]
    meta_df = pd.DataFrame(meta_rows)

    # 1. Raw & Cleaned UTF-8-SIG CSVs
    raw_csv_path = exports_dir / "study_raw_responses.csv"
    raw_df.to_csv(raw_csv_path, index=False, encoding="utf-8-sig")

    cleaned_csv_path = exports_dir / "study_cleaned_participant_summary.csv"
    per_subj_df.to_csv(cleaned_csv_path, index=False, encoding="utf-8-sig")

    stats_csv_path = exports_dir / "study_question_statistics.csv"
    cleaned_q_df.to_csv(stats_csv_path, index=False, encoding="utf-8-sig")

    # 2. Multi-sheet Excel Workbook (.xlsx) via openpyxl
    xlsx_path = exports_dir / "PDD_Human_Behavioral_Study_Export.xlsx"
    with pd.ExcelWriter(xlsx_path, engine="openpyxl") as writer:
        meta_df.to_excel(writer, sheet_name="Study_Metadata", index=False)
        per_subj_df.to_excel(writer, sheet_name="Participants_Summary", index=False)
        cleaned_q_df.to_excel(writer, sheet_name="Cluster_Question_Stats", index=False)
        rt_df.to_excel(writer, sheet_name="Cluster_RT_Stats", index=False)
        per_stim_df.to_excel(writer, sheet_name="Per_Stimulus_Summary", index=False)
        q1_df.to_excel(writer, sheet_name="Q1_Qualitative", index=False)
        comp_df.to_excel(writer, sheet_name="Human_vs_Model", index=False)
        raw_df.to_excel(writer, sheet_name="Raw_Responses", index=False)
        dict_df.to_excel(writer, sheet_name="Data_Dictionary", index=False)

    # Style header row cleanly in openpyxl
    wb = openpyxl.load_workbook(xlsx_path)
    hdr_fill = PatternFill(start_color="0F172A", end_color="0F172A", fill_type="solid")
    hdr_font = Font(color="FFFFFF", bold=True, size=10)
    for ws in wb.worksheets:
        if ws.max_row >= 1:
            for cell in ws[1]:
                cell.fill = hdr_fill
                cell.font = hdr_font
        ws.freeze_panes = "A2"
    wb.save(xlsx_path)

    # 3. Persian RTL HTML + PDF (via headless Chromium)
    html_fa_path = exports_dir / "PDD_Behavioral_Study_Report_fa.html"
    pdf_fa_path = exports_dir / "PDD_Behavioral_Study_Report_fa.pdf"

    def _df_html(df: pd.DataFrame, max_rows: int = 40) -> str:
        if df.empty:
            return "<p>داده‌ای برای نمایش وجود ندارد.</p>"
        sub = df.head(max_rows)
        ths = "".join(f"<th>{html.escape(str(c))}</th>" for c in sub.columns)
        trs = "".join(
            "<tr>" + "".join(f"<td>{html.escape(str(v) if v is not None else '—')}</td>" for v in row) + "</tr>"
            for row in sub.to_numpy()
        )
        return f"<table><thead><tr>{ths}</tr></thead><tbody>{trs}</tbody></table>"

    font_css = ""
    candidate_dirs = [
        Path(__file__).resolve().parent.parent / "resources" / "fonts",
        Path(getattr(sys, "_MEIPASS", "")) / "resources" / "fonts" if getattr(sys, "_MEIPASS", None) else None,
    ]
    for fdir in candidate_dirs:
        if fdir and (fdir / "Vazirmatn-Regular.ttf").exists():
            reg_b64 = base64.b64encode((fdir / "Vazirmatn-Regular.ttf").read_bytes()).decode("ascii")
            font_css += f"@font-face {{ font-family: 'Vazirmatn'; font-weight: 400; src: url('data:font/ttf;base64,{reg_b64}') format('truetype'); }}\n"
            bold_p = fdir / "Vazirmatn-Bold.ttf"
            if bold_p.exists():
                b_b64 = base64.b64encode(bold_p.read_bytes()).decode("ascii")
                font_css += f"@font-face {{ font-family: 'Vazirmatn'; font-weight: 700; src: url('data:font/ttf;base64,{b_b64}') format('truetype'); }}\n"
            break

    fig_imgs_html = ""
    for fname, fp in figs.items():
        if fp.exists():
            b64 = base64.b64encode(fp.read_bytes()).decode("ascii")
            fig_imgs_html += f'<div class="fig"><img src="data:image/png;base64,{b64}" alt="{html.escape(fname)}"/></div>'

    warnings_html = "".join(f"<li>{html.escape(w)}</li>" for w in behav["warnings"])
    html_doc = f"""<!doctype html>
<html lang="fa" dir="rtl">
<head>
<meta charset="utf-8"/>
<title>گزارش جامع آزمایش انسانی و مدل محاسباتی PDD</title>
<style>
  {font_css}
  @page {{ size: A4; margin: 14mm; }}
  body {{ font-family: "Vazirmatn", "Noto Naskh Arabic", "Tahoma", sans-serif; color: #0f172a; line-height: 1.7; font-size: 11px; }}
  header {{ border-bottom: 2px solid #0f172a; padding-bottom: 8px; margin-bottom: 12px; }}
  h1 {{ font-size: 16px; margin: 0; }}
  h2 {{ font-size: 13px; color: #0f172a; border-bottom: 1px solid #e2e8f0; padding-bottom: 4px; margin-top: 14px; }}
  .meta {{ font-size: 9.5px; color: #475569; margin-top: 4px; }}
  .notice {{ background: #fef3c7; border: 1px solid #f59e0b; color: #92400e; padding: 8px; border-radius: 4px; margin: 10px 0; }}
  table {{ width: 100%; border-collapse: collapse; margin: 8px 0; font-size: 9.5px; }}
  th, td {{ border: 1px solid #cbd5e1; padding: 4px 5px; text-align: right; }}
  th {{ background: #f1f5f9; }}
  .fig {{ text-align: center; margin: 10px 0; page-break-inside: avoid; }}
  .fig img {{ max-width: 100%; max-height: 250px; border: 1px solid #e2e8f0; }}
</style>
</head>
<body>
  <header>
    <h1>گزارش پژوهش رفتاری و محاسباتی ادراک حرکت بیولوژیک در PDD</h1>
    <div class="meta">شناسه مطالعه: {html.escape(settings['study_id'])} | پروتکل: {html.escape(settings['protocol_version'])} | نسخه تحلیل: {html.escape(settings['analysis_version'])} | زمان خروجی: {html.escape(ts)}</div>
  </header>
  <div class="notice">
    <strong>تفکیک ۳ لایه علمی:</strong> (۱) ویژگی‌های فیزیکی محرک، (۲) پیش‌بینی مدل محاسباتی فرضی، (۳) داده‌های رفتاری واقعی انسانی (سالم هدف={settings['target_hc']}، PDD هدف={settings['target_pdd']}).
    {'<ul>' + warnings_html + '</ul>' if warnings_html else ''}
  </div>
  <h2>بخش ۱: پیشرفت نمونه‌گیری و مقایسه‌های خوشه‌ای سطح شرکت‌کننده</h2>
  {_df_html(cleaned_q_df[['question_id', 'question_title', 'hc_n_subjects', 'pdd_n_subjects', 'hc_mean', 'pdd_mean', 'test_used', 'p_value', 'effect_size_name', 'effect_size']]) if not cleaned_q_df.empty else '<p>—</p>'}
  <h2>بخش ۲: زمان واکنش (RT) و خطای گمشده‌ها</h2>
  {_df_html(rt_df[['question_id', 'hc_n_subjects', 'pdd_n_subjects', 'hc_median', 'pdd_median', 'test_used', 'p_value']]) if not rt_df.empty else '<p>—</p>'}
  {fig_imgs_html}
  <h2>بخش ۳: خلاصه سطح شرکت‌کننده (شناسه ناشناس)</h2>
  {_df_html(per_subj_df)}
  <h2>بخش ۴: مقایسه سه‌لایه با مدل محاسباتی</h2>
  <p>{html.escape(comp['sufficiency_message'])}</p>
  {_df_html(comp_df[['stimulus_id', 'is_biological', 'model_healthy_q2_acc', 'model_pdd_q2_acc', 'human_hc_q2_acc', 'human_pdd_q2_acc']]) if not comp_df.empty else ''}
</body>
</html>
"""
    html_fa_path.write_text(html_doc, encoding="utf-8")

    chrome_bin = Path("/ms-playwright/chrome-headless-shell-linux64/chrome-headless-shell")
    if chrome_bin.exists():
        try:
            subprocess.run(
                [
                    str(chrome_bin),
                    "--headless",
                    "--no-sandbox",
                    "--disable-gpu",
                    f"--print-to-pdf={pdf_fa_path.resolve()}",
                    html_fa_path.resolve().as_uri(),
                ],
                check=True,
                capture_output=True,
                timeout=30,
            )
        except Exception:
            pass

    # 4. English Research PDF via ReportLab
    pdf_en_path = exports_dir / "PDD_Behavioral_Study_Report_en.pdf"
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
    title_s = ParagraphStyle("ET", parent=styles["Heading1"], fontSize=15, spaceAfter=6)
    sub_s = ParagraphStyle("ES", parent=styles["Normal"], fontSize=8.5, textColor=colors.HexColor("#475569"), spaceAfter=8)
    h2_s = ParagraphStyle("EH", parent=styles["Heading2"], fontSize=11, spaceBefore=8, spaceAfter=4)
    body_s = ParagraphStyle("EB", parent=styles["Normal"], fontSize=9, leading=12, spaceAfter=6)

    story: list[Any] = [
        Paragraph("PDD Biological Motion Behavioral & Computational Study Report", title_s),
        Paragraph(
            f"Study: {settings['study_id']} | Protocol: {settings['protocol_version']} | Analysis: {settings['analysis_version']} | Exported: {ts}",
            sub_s,
        ),
        Paragraph(
            f"Target Cohort: HC N={settings['target_hc']} vs PDD N={settings['target_pdd']} | Enrolled Real Subjects: HC={behav['recruitment']['enrolled_hc']}, PDD={behav['recruitment']['enrolled_pdd']} | Include Synthetic Flag: {include_synthetic}",
            body_s,
        ),
    ]
    story.append(Paragraph("1. Cluster-Level Accuracy Summary (Participant-Level Aggregation)", h2_s))
    if not cleaned_q_df.empty:
        cols = ["question_id", "hc_n_subjects", "pdd_n_subjects", "hc_mean", "pdd_mean", "test_used", "p_value", "effect_size"]
        tdata = [cols] + [[str(r.get(c, "")) for c in cols] for r in cleaned_q_df.to_dict("records")]
        t = Table(tdata, repeatRows=1)
        t.setStyle(TableStyle([("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#F1F5F9")), ("GRID", (0, 0), (-1, -1), 0.4, colors.HexColor("#CBD5E1")), ("FONTSIZE", (0, 0), (-1, -1), 7.5)]))
        story.append(t)
        story.append(Spacer(1, 8))

    for fname, fp in figs.items():
        if fp.exists():
            story.append(RLImage(str(fp), width=7.1 * inch, height=2.7 * inch, kind="proportional"))
            story.append(Spacer(1, 8))

    doc.build(story)

    return {
        "exported_at_utc": ts,
        "study_id": settings["study_id"],
        "protocol_version": settings["protocol_version"],
        "analysis_version": settings["analysis_version"],
        "files": {
            "xlsx": str(xlsx_path),
            "raw_csv": str(raw_csv_path),
            "cleaned_participant_csv": str(cleaned_csv_path),
            "question_stats_csv": str(stats_csv_path),
            "html_fa": str(html_fa_path),
            "pdf_fa": str(pdf_fa_path) if pdf_fa_path.exists() else "",
            "pdf_en": str(pdf_en_path),
            "figures": {k: str(v) for k, v in figs.items()},
        },
    }
