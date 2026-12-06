"""Export Answer Report and tables as CSV, Markdown, JSON, and multi-page PDF."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any
import pandas as pd

from reportlab.lib import colors
from reportlab.lib.pagesizes import letter
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import inch
from reportlab.platypus import (
    Image,
    PageBreak,
    Paragraph,
    SimpleDocTemplate,
    Spacer,
    Table,
    TableStyle,
)


def export_csv_tables(output_dir: str | Path, report_data: dict[str, Any]) -> dict[str, Path]:
    """Write structured CSV tables for every stage of the pipeline."""
    out = Path(output_dir)
    out.mkdir(parents=True, exist_ok=True)
    exported: dict[str, Path] = {}

    def _write_df(name: str, df: pd.DataFrame) -> None:
        p = out / name
        df.to_csv(p, index=False)
        exported[name] = p

    _write_df("tracking_quality.csv", pd.DataFrame([report_data["tracking_quality"]]))
    _write_df("stimulus_kinematics.csv", pd.DataFrame([report_data["stimulus_properties"]]))
    _write_df(
        "observer_sdt_summary.csv",
        pd.DataFrame([report_data["healthy_baseline_sdt"], report_data["pdd_baseline_sdt"]]),
    )
    _write_df("observer_comparison_bootstrap.csv", pd.DataFrame([report_data["comparison_stats"]]))
    _write_df("manipulation_comparison.csv", pd.DataFrame(report_data["manipulation_rows"]))

    psy_rows = []
    for k, sw in report_data["psychometric_sweeps"].items():
        psy_rows.append(
            {
                "sweep_key": k,
                "title": sw["title"],
                "unit": sw["unit"],
                "healthy_75_threshold": sw["healthy_threshold"],
                "pdd_75_threshold": sw["pdd_threshold"],
                "threshold_shift_pdd_minus_healthy": sw["threshold_shift_pdd_minus_healthy"],
            }
        )
    _write_df("psychometric_thresholds.csv", pd.DataFrame(psy_rows))
    _write_df("parameter_sensitivity.csv", pd.DataFrame(report_data["sensitivity_rows"]))

    ans_rows = [
        {
            "id": a["id"],
            "title": a["title"],
            "category": a["category"],
            "answer": a["answer"],
            "figure": a.get("figure") or "",
        }
        for a in report_data["answers"]
    ]
    _write_df("answers_q1_q9.csv", pd.DataFrame(ans_rows))

    return exported


def export_markdown_and_json(output_dir: str | Path, report_data: dict[str, Any]) -> dict[str, Path]:
    """Write machine-readable JSON and human-readable Markdown Answer Report."""
    out = Path(output_dir)
    out.mkdir(parents=True, exist_ok=True)

    json_path = out / "report.json"
    json_path.write_text(json.dumps(report_data, indent=2, default=str), encoding="utf-8")

    lines: list[str] = [
        "# PDD Biological Motion Computational Simulator — Answer Report",
        "",
        f"- **Seed**: `{report_data['config']['seed']}` | **Trials/Condition**: `{report_data['config']['n_trials']}` | **Task**: `{report_data['config']['task_mode'].upper()}`",
        f"- **Healthy Observer**: `{report_data['healthy_params']['name']}` (`{report_data['healthy_params']['provenance']}`)",
        f"- **PDD Observer**: `{report_data['pdd_params']['name']}` (`{report_data['pdd_params']['provenance']}` — {report_data['pdd_params']['provenance_note']})",
        "",
        "> **Scientific Integrity Notice**: Unless empirical behavioral measurements are imported, all PDD observer outputs are **HYPOTHETICAL SIMULATION — NOT PATIENT DATA**.",
        "",
    ]

    for a in report_data["answers"]:
        lines.append(f"## {a['id']}. {a['title']}")
        lines.append(f"*Category: `{a['category']}`*")
        lines.append("")
        lines.append(a["answer"])
        lines.append("")
        if a["numbers_table"]:
            cols = list(a["numbers_table"][0].keys())
            lines.append("| " + " | ".join(cols) + " |")
            lines.append("| " + " | ".join(["---"] * len(cols)) + " |")
            for row in a["numbers_table"]:
                lines.append("| " + " | ".join(str(row[c]) for c in cols) + " |")
            lines.append("")
        if a.get("figure"):
            lines.append(f"Figure: `{a['figure']}`")
            lines.append("")

    md_path = out / "report.md"
    md_path.write_text("\n".join(lines), encoding="utf-8")
    return {"report.json": json_path, "report.md": md_path}


def export_pdf_report(
    output_pdf_path: str | Path,
    report_data: dict[str, Any],
    figure_paths: dict[str, Path],
) -> Path:
    """Render a multi-page scientific PDF Answer Report using ReportLab."""
    pdf_path = Path(output_pdf_path)
    pdf_path.parent.mkdir(parents=True, exist_ok=True)

    doc = SimpleDocTemplate(
        str(pdf_path),
        pagesize=letter,
        leftMargin=0.6 * inch,
        rightMargin=0.6 * inch,
        topMargin=0.6 * inch,
        bottomMargin=0.6 * inch,
        title="PDD Biological Motion Computational Simulator — Answer Report",
    )

    styles = getSampleStyleSheet()
    title_style = ParagraphStyle(
        "ReportTitle",
        parent=styles["Heading1"],
        fontSize=16,
        leading=20,
        textColor=colors.HexColor("#0F172A"),
        spaceAfter=6,
    )
    sub_style = ParagraphStyle(
        "ReportSub",
        parent=styles["Normal"],
        fontSize=9,
        leading=12,
        textColor=colors.HexColor("#475569"),
        spaceAfter=8,
    )
    q_heading = ParagraphStyle(
        "QHeading",
        parent=styles["Heading2"],
        fontSize=11.5,
        leading=15,
        textColor=colors.HexColor("#0F172A"),
        spaceBefore=10,
        spaceAfter=4,
    )
    body_style = ParagraphStyle(
        "QBody",
        parent=styles["Normal"],
        fontSize=9.2,
        leading=13,
        textColor=colors.HexColor("#1E293B"),
        spaceAfter=6,
    )
    banner_style = ParagraphStyle(
        "HypBanner",
        parent=styles["Normal"],
        fontSize=8.5,
        leading=11,
        textColor=colors.HexColor("#92400E"),
        backColor=colors.HexColor("#FEF3C7"),
        borderPadding=6,
        spaceAfter=10,
    )

    story: list[Any] = []
    story.append(Paragraph("PDD Biological Motion Computational Simulator — Answer Report", title_style))
    cfg = report_data["config"]
    story.append(
        Paragraph(
            f"Input: {cfg['source_label']} &nbsp;|&nbsp; Seed: {cfg['seed']} &nbsp;|&nbsp; "
            f"Trials/Condition: {cfg['n_trials']} &nbsp;|&nbsp; Mode: {cfg['task_mode'].upper()}",
            sub_style,
        )
    )
    story.append(
        Paragraph(
            "<b>SCIENTIFIC INTEGRITY NOTICE:</b> Stimulus properties, observer parameters, model predictions, "
            "and real behavioral measurements are strictly separated. PDD simulation outputs represent "
            "<b>HYPOTHETICAL SIMULATION — NOT PATIENT DATA</b> unless empirically fitted parameters are supplied.",
            banner_style,
        )
    )

    embedded_figs: set[str] = set()

    for ans in report_data["answers"]:
        story.append(Paragraph(f"{ans['id']}. {ans['title']}", q_heading))
        story.append(Paragraph(ans["answer"].replace("&", "&amp;"), body_style))

        tbl_rows = ans.get("numbers_table") or []
        if tbl_rows:
            cols = list(tbl_rows[0].keys())
            header = [c.replace("_", " ").title() for c in cols]
            data = [header] + [[str(r[c]) for c in cols] for r in tbl_rows]
            avail_w = 7.3 * inch
            col_w = [avail_w / len(cols)] * len(cols)
            if len(cols) == 2:
                col_w = [2.4 * inch, 4.9 * inch]
            t = Table(data, colWidths=col_w, repeatRows=1)
            t.setStyle(
                TableStyle(
                    [
                        ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#F1F5F9")),
                        ("TEXTCOLOR", (0, 0), (-1, 0), colors.HexColor("#0F172A")),
                        ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
                        ("FONTSIZE", (0, 0), (-1, -1), 7.8),
                        ("LEADING", (0, 0), (-1, -1), 10),
                        ("GRID", (0, 0), (-1, -1), 0.4, colors.HexColor("#CBD5E1")),
                        ("VALIGN", (0, 0), (-1, -1), "TOP"),
                        ("TOPPADDING", (0, 0), (-1, -1), 3),
                        ("BOTTOMPADDING", (0, 0), (-1, -1), 3),
                    ]
                )
            )
            story.append(t)
            story.append(Spacer(1, 6))

        fig_name = ans.get("figure")
        if fig_name and fig_name in figure_paths and fig_name not in embedded_figs:
            fp = Path(figure_paths[fig_name])
            if fp.exists():
                img = Image(str(fp), width=7.1 * inch, height=2.55 * inch, kind="proportional")
                story.append(img)
                story.append(Spacer(1, 8))
                embedded_figs.add(fig_name)

        if ans["id"] in ("Q2", "Q5", "Q7"):
            story.append(PageBreak())

    doc.build(story)
    return pdf_path


def export_persian_reports(
    output_dir: str | Path,
    report_data: dict[str, Any],
    figure_paths: dict[str, Path],
) -> dict[str, Path]:
    """Export Persian (RTL) Markdown, UTF-8-SIG CSV, standalone HTML, and PDF (via headless Chromium if available)."""
    import base64
    import html
    import subprocess

    out = Path(output_dir)
    out.mkdir(parents=True, exist_ok=True)
    csv_dir = out / "csv"
    csv_dir.mkdir(parents=True, exist_ok=True)

    answers_fa = report_data.get("answers_fa") or []
    cfg = report_data["config"]

    # 1. Persian CSV (UTF-8-SIG so Excel displays Persian properly)
    csv_fa_path = csv_dir / "answers_q1_q9_fa.csv"
    pd.DataFrame(
        [
            {
                "id": a["id"],
                "title": a["title"],
                "category": a["category"],
                "answer": a["answer"],
                "figure": a.get("figure") or "",
            }
            for a in answers_fa
        ]
    ).to_csv(csv_fa_path, index=False, encoding="utf-8-sig")

    # 2. Persian Markdown
    md_lines = [
        "# گزارش تحلیلی شبیه‌ساز محاسباتی حرکت بیولوژیک در PDD",
        "",
        f"- **ورودی**: `{cfg['source_label']}` | **بذر تصادفی**: `{cfg['seed']}` | **آزمایش در هر شرط**: `{cfg['n_trials']}` | **پارادایم**: `{cfg['task_mode'].upper()}`",
        "",
        "> **تذکر صریح علمی**: تا زمانی که داده‌های رفتاری واقعی بیماران به‌صورت مجزا وارد و برازش نشوند، تمامی خروجی‌های مشاهده‌گر PDD **شبیه‌سازی فرضی — داده بالینی بیمار نیست** هستند.",
        "",
    ]
    for a in answers_fa:
        md_lines.append(f"## {a['id']}. {a['title']}")
        md_lines.append("")
        md_lines.append(a["answer"])
        md_lines.append("")
        tbl = a.get("numbers_table") or []
        if tbl:
            cols = list(tbl[0].keys())
            md_lines.append("| " + " | ".join(cols) + " |")
            md_lines.append("| " + " | ".join(["---"] * len(cols)) + " |")
            for row in tbl:
                md_lines.append("| " + " | ".join(str(row[c]) for c in cols) + " |")
            md_lines.append("")
        if a.get("figure"):
            md_lines.append(f"شکل مرتبط: `{a['figure']}`")
            md_lines.append("")

    md_fa_path = out / "report_fa.md"
    md_fa_path.write_text("\n".join(md_lines), encoding="utf-8")

    # 3. Standalone RTL HTML with embedded PNG figures
    embedded_figs: set[str] = set()
    sections_html: list[str] = []
    for a in answers_fa:
        tbl = a.get("numbers_table") or []
        tbl_html = ""
        if tbl:
            cols = list(tbl[0].keys())
            ths = "".join(f"<th>{html.escape(str(c))}</th>" for c in cols)
            trs = "".join(
                "<tr>" + "".join(f"<td>{html.escape(str(row[c]))}</td>" for c in cols) + "</tr>"
                for row in tbl
            )
            tbl_html = f"<table><thead><tr>{ths}</tr></thead><tbody>{trs}</tbody></table>"

        fig_html = ""
        fig_name = a.get("figure")
        if fig_name and fig_name in figure_paths and fig_name not in embedded_figs:
            fp = Path(figure_paths[fig_name])
            if fp.exists():
                b64 = base64.b64encode(fp.read_bytes()).decode("ascii")
                fig_html = f'<div class="fig"><img src="data:image/png;base64,{b64}" alt="{html.escape(fig_name)}"/></div>'
                embedded_figs.add(fig_name)

        sections_html.append(
            f"""
            <section class="card">
              <h2>{html.escape(a['id'])}. {html.escape(a['title'])}</h2>
              <p>{html.escape(a['answer'])}</p>
              {tbl_html}
              {fig_html}
            </section>
            """
        )

    import sys as _sys

    font_css = ""
    candidate_dirs = [
        Path(__file__).resolve().parent.parent / "resources" / "fonts",
        Path(getattr(_sys, "_MEIPASS", "")) / "resources" / "fonts" if getattr(_sys, "_MEIPASS", None) else None,
    ]
    for fdir in candidate_dirs:
        if fdir and (fdir / "Vazirmatn-Regular.ttf").exists():
            reg_b64 = base64.b64encode((fdir / "Vazirmatn-Regular.ttf").read_bytes()).decode("ascii")
            font_css += f"@font-face {{ font-family: 'Vazirmatn'; font-weight: 400; src: url('data:font/ttf;base64,{reg_b64}') format('truetype'); }}\n"
            bold_p = fdir / "Vazirmatn-Bold.ttf"
            if bold_p.exists():
                bold_b64 = base64.b64encode(bold_p.read_bytes()).decode("ascii")
                font_css += f"@font-face {{ font-family: 'Vazirmatn'; font-weight: 700; src: url('data:font/ttf;base64,{bold_b64}') format('truetype'); }}\n"
            break

    html_doc = f"""<!doctype html>
<html lang="fa" dir="rtl">
<head>
<meta charset="utf-8"/>
<title>گزارش فارسی شبیه‌ساز حرکت بیولوژیک PDD</title>
<style>
  {font_css}
  @page {{ size: A4; margin: 14mm; }}
  body {{
    font-family: "Vazirmatn", "Noto Naskh Arabic", "Tahoma", "Segoe UI", sans-serif;
    color: #0f172a; background: #ffffff; line-height: 1.75; font-size: 11.5px; margin: 0;
  }}
  header {{ border-bottom: 2px solid #0f172a; padding-bottom: 8px; margin-bottom: 12px; }}
  h1 {{ font-size: 17px; margin: 0 0 4px 0; }}
  .meta {{ font-size: 10px; color: #475569; }}
  .notice {{
    background: #fef3c7; border: 1px solid #f59e0b; color: #92400e;
    padding: 8px 10px; border-radius: 4px; font-size: 10.5px; margin-bottom: 12px;
  }}
  .card {{
    border: 1px solid #e2e8f0; border-radius: 4px; padding: 10px 12px;
    margin-bottom: 12px; page-break-inside: avoid;
  }}
  h2 {{ font-size: 13px; margin: 0 0 6px 0; color: #0f172a; }}
  p {{ margin: 0 0 8px 0; text-align: justify; }}
  table {{ width: 100%; border-collapse: collapse; margin: 6px 0 8px 0; font-size: 10px; }}
  th, td {{ border: 1px solid #cbd5e1; padding: 4px 6px; text-align: right; }}
  th {{ background: #f1f5f9; font-weight: bold; }}
  .fig {{ text-align: center; margin-top: 6px; }}
  .fig img {{ max-width: 100%; max-height: 240px; border: 1px solid #e2e8f0; }}
</style>
</head>
<body>
  <header>
    <h1>گزارش تحلیلی شبیه‌ساز محاسباتی حرکت بیولوژیک در PDD</h1>
    <div class="meta">ورودی: {html.escape(str(cfg['source_label']))} &nbsp;|&nbsp; بذر تصادفی: {cfg['seed']} &nbsp;|&nbsp; آزمایش/شرط: {cfg['n_trials']} &nbsp;|&nbsp; پارادایم: {html.escape(str(cfg['task_mode']).upper())}</div>
  </header>
  <div class="notice">
    <strong>تذکر صریح اصالت علمی:</strong> ویژگی‌های محرک، پارامترهای مدل، پیش‌بینی‌های محاسباتی و داده‌های واقعی انسانی کاملاً تفکیک شده‌اند. تمامی خروجی‌های PDD <strong>شبیه‌سازی فرضی — داده بالینی بیمار نیست</strong> هستند مگر آنکه داده تجربی بیماران به‌صورت مجزا وارد شود.
  </div>
  {''.join(sections_html)}
</body>
</html>
"""
    html_fa_path = out / "report_fa.html"
    html_fa_path.write_text(html_doc, encoding="utf-8")

    # 4. Render RTL Persian PDF via headless Chromium if installed
    pdf_fa_path = out / "PDD_Biological_Motion_Report_fa.pdf"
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

    res = {
        "report_fa.md": md_fa_path,
        "report_fa.html": html_fa_path,
        "answers_q1_q9_fa.csv": csv_fa_path,
    }
    if pdf_fa_path.exists():
        res["PDD_Biological_Motion_Report_fa.pdf"] = pdf_fa_path
    return res

