"""Stage 5 & 6 tests: full pipeline execution, Q1-Q9 generation, PDF/CSV/PNG exports, and identical seed determinism."""

from __future__ import annotations

import subprocess
import sys
from pathlib import Path

from analysis.pipeline import run_full_pipeline
from sample_data.generate_walker import generate_sample_walker_assets


def test_full_pipeline_reproducibility_and_exports(tmp_path: Path):
    assets = generate_sample_walker_assets(output_dir=tmp_path / "sample", seed=42, n_frames=60, fps=30.0)
    out1 = tmp_path / "run1"
    out2 = tmp_path / "run2"

    r1 = run_full_pipeline(
        input_path=assets["video"],
        output_dir=out1,
        pdd_preset="moderate",
        n_trials=60,
        task_mode="2afc",
        seed=1234,
        n_bootstrap=200,
    )
    r2 = run_full_pipeline(
        input_path=assets["video"],
        output_dir=out2,
        pdd_preset="moderate",
        n_trials=60,
        task_mode="2afc",
        seed=1234,
        n_bootstrap=200,
    )

    # Identical seed must produce identical numerical results
    assert r1["healthy_baseline_sdt"] == r2["healthy_baseline_sdt"]
    assert r1["pdd_baseline_sdt"] == r2["pdd_baseline_sdt"]
    assert r1["comparison_stats"] == r2["comparison_stats"]
    assert r1["manipulation_rows"] == r2["manipulation_rows"]
    assert r1["sensitivity_rows"] == r2["sensitivity_rows"]

    # Check Q1-Q9 present and non-empty (EN and FA)
    assert [a["id"] for a in r1["answers"]] == [f"Q{i}" for i in range(1, 10)]
    assert [a["id"] for a in r1["answers_fa"]] == [f"Q{i}" for i in range(1, 10)]
    for ans in r1["answers"]:
        assert len(ans["answer"]) > 40
    for ans_fa in r1["answers_fa"]:
        assert len(ans_fa["answer"]) > 30

    # Check scientific integrity label present in Q4, Q5, Q9 (EN and FA)
    assert "HYPOTHETICAL SIMULATION - NOT PATIENT DATA" in r1["answers"][3]["answer"]
    assert "NOT empirical evidence about real patients" in r1["answers"][4]["answer"]
    assert "HYPOTHETICAL SIMULATION RESULTS" in r1["answers"][8]["answer"]
    assert "شبیه‌سازی فرضی - داده بالینی بیمار نیست" in r1["answers_fa"][3]["answer"]
    assert "شبیه‌سازی فرضی هستند" in r1["answers_fa"][8]["answer"]

    # Check PDF, CSVs, PNGs, and Persian exports exist and are non-empty
    pdf_file = Path(r1["artifacts"]["pdf_report"])
    assert pdf_file.exists() and pdf_file.stat().st_size > 5000
    assert Path(r1["artifacts"]["markdown_report_fa"]).exists()
    assert Path(r1["artifacts"]["html_report_fa"]).exists()
    if r1["artifacts"].get("pdf_report_fa"):
        assert Path(r1["artifacts"]["pdf_report_fa"]).stat().st_size > 5000
    assert "answers_q1_q9_fa.csv" in r1["artifacts"]["csv_tables"]
    assert len(r1["artifacts"]["figures"]) == 6
    for fpath in r1["artifacts"]["figures"].values():
        assert Path(fpath).exists() and Path(fpath).stat().st_size > 2000
    assert len(r1["artifacts"]["csv_tables"]) >= 8
    for cpath in r1["artifacts"]["csv_tables"].values():
        assert Path(cpath).exists() and Path(cpath).stat().st_size > 20


def test_cli_answer_command(tmp_path: Path):
    assets = generate_sample_walker_assets(output_dir=tmp_path / "sample", seed=42, n_frames=45, fps=30.0)
    out_dir = tmp_path / "cli_out"
    proc = subprocess.run(
        [
            sys.executable,
            "main.py",
            "answer",
            "--video",
            str(assets["video"]),
            "--out",
            str(out_dir),
            "--trials",
            "50",
            "--seed",
            "42",
            "--lang",
            "fa",
        ],
        capture_output=True,
        text=True,
        check=True,
    )
    assert "خلاصه پاسخ‌ها (Q1-Q9)" in proc.stdout
    assert (out_dir / "PDD_Biological_Motion_Report.pdf").exists()
    assert (out_dir / "report.json").exists()
    assert (out_dir / "report.md").exists()
    assert (out_dir / "report_fa.md").exists()
    assert (out_dir / "report_fa.html").exists()
    assert (out_dir / "PDD_Biological_Motion_Report_fa.pdf").exists()
