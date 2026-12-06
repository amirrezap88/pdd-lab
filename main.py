"""Unified entry point for CLI Answer Report generation and Streamlit 9-page UI.

CLI usage:
    python main.py answer --video sample_data/walker_13pt.mp4 --out outputs/
    python main.py answer --csv sample_data/walker_13pt_ground_truth.csv --out outputs/

Streamlit GUI usage:
    streamlit run main.py
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

from analysis.pipeline import run_full_pipeline
from config.defaults import DEFAULT_N_TRIALS, DEFAULT_SEED, DEFAULT_TASK_MODE
from models.observer import load_observer_params_from_file


def _running_inside_streamlit() -> bool:
    if "streamlit" not in sys.modules:
        return False
    try:
        from streamlit.runtime.scriptrunner import get_script_run_ctx

        return get_script_run_ctx() is not None
    except Exception:
        return False


def _run_cli(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(
        prog="main.py",
        description="PDD Biological Motion Computational Simulator CLI",
    )
    sub = parser.add_subparsers(dest="command", required=True)

    ans_p = sub.add_parser("answer", help="Run full analysis and generate Q1-Q9 report (PDF/CSV/PNG/JSON/MD)")
    group = ans_p.add_mutually_exclusive_group(required=True)
    group.add_argument("--video", type=str, help="Path to point-light video (.mp4, .avi, .mov)")
    group.add_argument("--csv", type=str, help="Path to manual coordinate CSV (frame, point_id, x, y)")
    ans_p.add_argument("--out", type=str, default="outputs", help="Output directory (default: outputs/)")
    ans_p.add_argument("--preset", type=str, default="moderate", choices=["mild", "moderate", "strong"], help="Hypothetical PDD preset")
    ans_p.add_argument("--pdd-params", type=str, default=None, help="Optional JSON/CSV file with custom/empirical PDD parameters")
    ans_p.add_argument("--healthy-params", type=str, default=None, help="Optional JSON/CSV file with Healthy parameters")
    ans_p.add_argument("--trials", type=int, default=DEFAULT_N_TRIALS, help="Trials per condition per observer (default: 200)")
    ans_p.add_argument("--task", type=str, default=DEFAULT_TASK_MODE, choices=["2afc", "yes_no"], help="Perceptual task mode (default: 2afc)")
    ans_p.add_argument("--seed", type=int, default=DEFAULT_SEED, help="Deterministic RNG seed (default: 42)")
    ans_p.add_argument("--fps", type=float, default=None, help="Optional FPS override")
    ans_p.add_argument("--lang", type=str, default="fa", choices=["fa", "en"], help="Console report language (default: fa)")
    ans_p.add_argument("--json-summary", action="store_true", help="Print compact JSON artifact summary to stdout")

    args = parser.parse_args(argv)
    if args.command == "answer":
        inp = args.video or args.csv
        h_params = load_observer_params_from_file(args.healthy_params) if args.healthy_params else None
        p_params = load_observer_params_from_file(args.pdd_params) if args.pdd_params else None
        report = run_full_pipeline(
            input_path=inp,
            output_dir=args.out,
            healthy_params=h_params,
            pdd_params=p_params,
            pdd_preset=args.preset,
            n_trials=args.trials,
            task_mode=args.task,
            seed=args.seed,
            fps_override=args.fps,
        )
        if args.json_summary:
            print(json.dumps({"artifacts": report["artifacts"], "comparison_stats": report["comparison_stats"]}))
        elif args.lang == "fa":
            print(f"گزارش در مسیر ذخیره شد: {Path(args.out).resolve()}")
            if report["artifacts"].get("pdf_report_fa"):
                print(f"PDF فارسی: {report['artifacts']['pdf_report_fa']}")
            print(f"Markdown فارسی: {report['artifacts']['markdown_report_fa']}")
            print(f"HTML فارسی: {report['artifacts']['html_report_fa']}")
            print("--- خلاصه پاسخ‌ها (Q1-Q9) ---")
            for a in report["answers_fa"]:
                print(f"[{a['id']} - {a['title']}] {a['answer']}")
        else:
            print(f"Report generated in: {Path(args.out).resolve()}")
            print(f"PDF: {report['artifacts']['pdf_report']}")
            print(f"JSON: {report['artifacts']['json_report']}")
            print(f"Markdown: {report['artifacts']['markdown_report']}")
            print("--- Q1-Q9 Summary ---")
            for a in report["answers"]:
                print(f"[{a['id']}] {a['answer']}")
        return 0
    return 1


if __name__ == "__main__":
    if _running_inside_streamlit():
        from interface.app import run_streamlit_app

        run_streamlit_app()
    elif len(sys.argv) > 1:
        raise SystemExit(_run_cli(sys.argv[1:]))
    else:
        print("Usage: python main.py answer --video sample_data/walker_13pt.mp4 --out outputs/")
        print("   or: streamlit run main.py")
