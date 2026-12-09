"""Export Answer Report and tables as CSV, Markdown, JSON, standalone HTML, and PDF."""

from __future__ import annotations

import base64
import html
import json
from pathlib import Path
import shutil
import subprocess
import sys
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


def _plain_language_sim_summary(report_data: dict[str, Any]) -> dict[str, list[str] | str]:
    h = report_data["healthy_baseline_sdt"]
    p = report_data["pdd_baseline_sdt"]
    comp = report_data["comparison_stats"]
    sp = report_data["stimulus_properties"]
    diff_acc_pct = comp["accuracy_diff_healthy_minus_pdd"] * 100.0
    fa_intro = (
        f"در این شبیه‌سازی، ابتدا ویدیوی نقطه‌نورانی ({sp['n_points']} نقطه روی مفاصل بدن در مدت {sp['duration_sec']:.1f} ثانیه) بررسی شد. "
        f"سپس دو مدل ریاضی مغز مقایسه شدند: مدل سالم با دقت {h['accuracy']*100:.1f}٪ و مدل فرضی PDD با دقت {p['accuracy']*100:.1f}٪ حرکت انسان را تشخیص داد "
        f"(اختلاف دقت: {diff_acc_pct:+.1f} درصد)."
    )
    en_intro = (
        f"In this simulation, the computer first analyzed a point-light video ({sp['n_points']} glowing joint dots over {sp['duration_sec']:.1f} seconds). "
        f"It then tested two virtual brain models: the Healthy reference recognized human motion with {h['accuracy']*100:.1f}% accuracy, "
        f"while the hypothetical PDD model achieved {p['accuracy']*100:.1f}% accuracy (a gap of {diff_acc_pct:+.1f} percentage points)."
    )
    return {
        "fa_intro": fa_intro,
        "en_intro": en_intro,
        "fa_bullets": [
            "اگر سرعت یا هماهنگی نقطه‌ها درهم ریخته شود، تشخیص حرکت انسانی برای مدل PDD بسیار سریع‌تر از مدل سالم افت می‌کند.",
            "شاخص d-prime نشان می‌دهد مغز چقدر تمیز و بدون حدس زدن حرکت واقعی را از نقاط تصادفی تشخیص می‌دهد (عدد بالاتر = تشخیص بهتر).",
            "نتایج این بخش شبیه‌سازی ریاضی هستند و برای اندازه‌گیری واقعی بیماران باید به بخش «پژوهش بالینی و کوهورت ۲۵+۵» مراجعه شود.",
        ],
        "en_bullets": [
            "When visual noise increases or dots are removed, the PDD model's recognition accuracy drops earlier than the Healthy model's.",
            "d-prime measures pure sensitivity (how well real human movement is separated from random dot noise; higher is sharper).",
            "All PDD numbers here come from hypothetical computer assumptions, not real clinical patients.",
        ],
    }


def export_csv_tables(output_dir: str | Path, report_data: dict[str, Any]) -> dict[str, Path]:
    """Write structured CSV tables for every stage of the pipeline."""
    out = Path(output_dir)
    out.mkdir(parents=True, exist_ok=True)
    exported: dict[str, Path] = {}

    def _write_df(name: str, df: pd.DataFrame) -> None:
        p = out / name
        df.to_csv(p, index=False, encoding="utf-8-sig")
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
    plain = _plain_language_sim_summary(report_data)

    json_path = out / "report.json"
    json_path.write_text(json.dumps(report_data, indent=2, default=str), encoding="utf-8")

    lines: list[str] = [
        "# PDD Biological Motion Computational Simulator — Answer Report",
        "",
        f"- **Seed**: `{report_data['config']['seed']}` | **Trials/Condition**: `{report_data['config']['n_trials']}` | **Task**: `{report_data['config']['task_mode'].upper()}`",
        f"- **Healthy Observer**: `{report_data['healthy_params']['name']}` (`{report_data['healthy_params']['provenance']}`)",
        f"- **PDD Observer**: `{report_data['pdd_params']['name']}` (`{report_data['pdd_params']['provenance']}` — {report_data['pdd_params']['provenance_note']})",
        "",
        "## Plain-Language Overview (No Neuroscience Background Needed)",
        str(plain["en_intro"]),
        "",
    ] + [f"- {b}" for b in plain["en_bullets"]] + [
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
    """Render a multi-page scientific + plain-language PDF Answer Report in Times New Roman (`Times-Roman`) 12pt."""
    pdf_path = Path(output_pdf_path)
    pdf_path.parent.mkdir(parents=True, exist_ok=True)
    plain = _plain_language_sim_summary(report_data)

    doc = SimpleDocTemplate(
        str(pdf_path),
        pagesize=letter,
        leftMargin=0.55 * inch,
        rightMargin=0.55 * inch,
        topMargin=0.55 * inch,
        bottomMargin=0.55 * inch,
        title="PDD Biological Motion Computational Simulator — Answer Report",
    )

    styles = getSampleStyleSheet()
    title_style = ParagraphStyle(
        "ReportTitle",
        parent=styles["Heading1"],
        fontName="Times-Bold",
        fontSize=16,
        leading=21,
        textColor=colors.HexColor("#0F172A"),
        spaceAfter=6,
    )
    sub_style = ParagraphStyle(
        "ReportSub",
        parent=styles["Normal"],
        fontName="Times-Roman",
        fontSize=11,
        leading=14,
        textColor=colors.HexColor("#475569"),
        spaceAfter=8,
    )
    q_heading = ParagraphStyle(
        "QHeading",
        parent=styles["Heading2"],
        fontName="Times-Bold",
        fontSize=13,
        leading=17,
        textColor=colors.HexColor("#0F172A"),
        spaceBefore=10,
        spaceAfter=5,
    )
    body_style = ParagraphStyle(
        "QBody",
        parent=styles["Normal"],
        fontName="Times-Roman",
        fontSize=12,
        leading=16.5,
        textColor=colors.HexColor("#1E293B"),
        spaceAfter=6,
    )
    plain_style = ParagraphStyle(
        "PlainBox",
        parent=styles["Normal"],
        fontName="Times-Roman",
        fontSize=12,
        leading=16.5,
        textColor=colors.HexColor("#134E4A"),
        backColor=colors.HexColor("#F0FDFA"),
        borderPadding=8,
        spaceAfter=8,
    )
    banner_style = ParagraphStyle(
        "HypBanner",
        parent=styles["Normal"],
        fontName="Times-Roman",
        fontSize=11,
        leading=14,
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
            f"Input: {html.escape(str(cfg['source_label']))} &nbsp;|&nbsp; Seed: {cfg['seed']} &nbsp;|&nbsp; "
            f"Trials/Condition: {cfg['n_trials']} &nbsp;|&nbsp; Mode: {html.escape(str(cfg['task_mode']).upper())}",
            sub_style,
        )
    )
    story.append(Paragraph("Plain-Language Summary (No Neuroscience Background Needed)", q_heading))
    story.append(Paragraph(html.escape(str(plain["en_intro"])), plain_style))
    for bullet in plain["en_bullets"]:
        story.append(Paragraph(f"&bull; {html.escape(str(bullet))}", body_style))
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
        story.append(Paragraph(f"{html.escape(ans['id'])}. {html.escape(ans['title'])}", q_heading))
        story.append(Paragraph(html.escape(ans["answer"]), body_style))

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
                        ("FONTNAME", (0, 0), (-1, 0), "Times-Bold"),
                        ("FONTNAME", (0, 1), (-1, -1), "Times-Roman"),
                        ("FONTSIZE", (0, 0), (-1, -1), 9.5),
                        ("LEADING", (0, 0), (-1, -1), 12),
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
    """Export Persian (RTL, B Nazanin 12pt) Markdown, UTF-8-SIG CSV, standalone HTML, and verified PDF."""
    out = Path(output_dir)
    out.mkdir(parents=True, exist_ok=True)
    csv_dir = out / "csv"
    csv_dir.mkdir(parents=True, exist_ok=True)

    answers_fa = report_data.get("answers_fa") or []
    cfg = report_data["config"]
    plain = _plain_language_sim_summary(report_data)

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

    md_lines = [
        "# گزارش تحلیلی شبیه‌ساز محاسباتی حرکت بیولوژیک در PDD",
        "",
        f"- **ورودی:** `{cfg['source_label']}` | **بذر تصادفی:** `{cfg['seed']}` | **آزمایش در هر شرط:** `{cfg['n_trials']}` | **پارادایم:** `{cfg['task_mode'].upper()}`",
        "",
        "## خلاصه بسیار ساده برای افراد غیرمتخصص",
        str(plain["fa_intro"]),
        "",
    ] + [f"- {b}" for b in plain["fa_bullets"]] + [
        "",
        "> **تذکر صریح علمی:** تا زمانی که داده‌های رفتاری واقعی بیماران به‌صورت مجزا وارد و برازش نشوند، تمامی خروجی‌های مشاهده‌گر PDD **شبیه‌سازی فرضی — داده بالینی بیمار نیست** هستند.",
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
            if low.endswith(".ttf") and "nazanin" in low:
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
                bold_b64 = base64.b64encode(bold_p.read_bytes()).decode("ascii")
                font_css += (
                    "@font-face { font-family: 'Vazirmatn'; font-weight: 700; "
                    f"src: url('data:font/ttf;base64,{bold_b64}') format('truetype'); }}\n"
                )
            break

    plain_bullets_html = "".join(f"<li>{html.escape(str(b))}</li>" for b in plain["fa_bullets"])

    html_doc = f"""<!doctype html>
<html lang="fa" dir="rtl">
<head>
<meta charset="utf-8"/>
<title>گزارش فارسی شبیه‌ساز حرکت بیولوژیک PDD</title>
<style>
  {font_css}
  @page {{ size: A4; margin: 14mm; }}
  body {{
    font-family: "B Nazanin", "BNazanin", "B Nazanin+", "Vazirmatn", "Noto Naskh Arabic", "Tahoma", sans-serif;
    color: #0f172a; background: #ffffff; line-height: 1.85; font-size: 12pt; margin: 0;
  }}
  header {{ border-bottom: 2px solid #0f766e; padding-bottom: 8px; margin-bottom: 12px; }}
  h1 {{ font-size: 16pt; margin: 0 0 4px 0; }}
  .meta {{ font-size: 10.5pt; color: #475569; }}
  .plain-box {{ background: #f0fdfa; border: 1px solid #99f6e4; color: #134e4a; padding: 10px 12px; border-radius: 6px; margin-bottom: 12px; }}
  .notice {{
    background: #fef3c7; border: 1px solid #f59e0b; color: #92400e;
    padding: 8px 10px; border-radius: 4px; font-size: 11pt; margin-bottom: 12px;
  }}
  .card {{
    border: 1px solid #e2e8f0; border-radius: 4px; padding: 10px 12px;
    margin-bottom: 12px; page-break-inside: avoid;
  }}
  h2 {{ font-size: 13pt; margin: 0 0 6px 0; color: #0f172a; }}
  p, li {{ font-size: 12pt; margin: 0 0 8px 0; text-align: justify; }}
  table {{ width: 100%; border-collapse: collapse; margin: 6px 0 8px 0; font-size: 10.5pt; }}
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
  <section class="plain-box">
    <h2>خلاصه بسیار ساده (بدون نیاز به دانش علوم اعصاب)</h2>
    <p>{html.escape(str(plain['fa_intro']))}</p>
    <ul>{plain_bullets_html}</ul>
  </section>
  <div class="notice">
    <strong>تذکر صریح اصالت علمی:</strong> ویژگی‌های محرک، پارامترهای مدل، پیش‌بینی‌های محاسباتی و داده‌های واقعی انسانی کاملاً تفکیک شده‌اند. تمامی خروجی‌های PDD <strong>شبیه‌سازی فرضی — داده بالینی بیمار نیست</strong> هستند مگر آنکه داده تجربی بیماران به‌صورت مجزا وارد شود.
  </div>
  {''.join(sections_html)}
</body>
</html>
"""
    html_fa_path = out / "report_fa.html"
    html_fa_path.write_text(html_doc, encoding="utf-8")

    pdf_fa_path = out / "PDD_Biological_Motion_Report_fa.pdf"
    pdf_fa_path.unlink(missing_ok=True)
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
    chrome_bin = next((c for c in chrome_candidates if c and c.exists()), None)
    if chrome_bin is not None:
        try:
            subprocess.run(
                [
                    str(chrome_bin),
                    "--headless",
                    "--no-sandbox",
                    "--disable-gpu",
                    "--disable-dev-shm-usage",
                    "--no-pdf-header-footer",
                    f"--print-to-pdf={pdf_fa_path.resolve()}",
                    html_fa_path.resolve().as_uri(),
                ],
                check=True,
                capture_output=True,
                timeout=45,
            )
            if not (pdf_fa_path.exists() and pdf_fa_path.read_bytes()[:5].startswith(b"%PDF")):
                pdf_fa_path.unlink(missing_ok=True)
        except Exception as exc:
            print(f"[report_export] Chromium PDF warning: {exc}", file=sys.stderr)
            pdf_fa_path.unlink(missing_ok=True)

    res = {
        "report_fa.md": md_fa_path,
        "report_fa.html": html_fa_path,
        "answers_q1_q9_fa.csv": csv_fa_path,
    }
    if pdf_fa_path.exists():
        res["PDD_Biological_Motion_Report_fa.pdf"] = pdf_fa_path
    return res
