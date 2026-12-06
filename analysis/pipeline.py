"""End-to-end deterministic pipeline connecting CV tracking, kinematics, simulations, statistics, figures, and Q1-Q9 export."""

from __future__ import annotations

from dataclasses import asdict
from pathlib import Path
from typing import Any
import numpy as np

from analysis.kinematics import compute_kinematics
from analysis.questions import generate_answer_report
from analysis.report_export import (
    export_csv_tables,
    export_markdown_and_json,
    export_pdf_report,
    export_persian_reports,
)
from analysis.statistics import (
    bootstrap_observer_comparison,
    run_manipulation_battery,
    run_parameter_sensitivity,
    run_psychometric_sweeps,
    simulate_condition,
)
from config.defaults import (
    DEFAULT_BOOTSTRAP_SAMPLES,
    DEFAULT_N_TRIALS,
    DEFAULT_SEED,
    DEFAULT_TASK_MODE,
    HEALTHY_BASELINE_PARAMS,
    PDD_HYPOTHETICAL_PRESETS,
)
from data.schemas import ObserverParameters, RealBehavioralData, TrackingQuality
from models.observer import extract_reference_template
from preprocessing.point_tracker import evaluate_tracking_quality, process_video_to_trajectories
from preprocessing.video_io import load_coordinate_csv, load_video_frames, save_trajectories_csv
from visualization.plots import generate_all_figures


def load_input_trajectories(
    input_path: str | Path,
    fps_override: float | None = None,
    tracking_config: dict[str, Any] | None = None,
) -> tuple[np.ndarray, TrackingQuality, str]:
    """Load either a video file (.mp4/.avi/.mov) or a manual coordinate CSV."""
    path = Path(input_path)
    if path.suffix.lower() == ".csv":
        fps = float(fps_override or 30.0)
        trajectories, meta = load_coordinate_csv(path, fps=fps)
        nan_count = int(np.sum(~np.isfinite(trajectories[:, :, 0])))
        quality = evaluate_tracking_quality(
            trajectories=trajectories,
            source_type="csv",
            fps=float(meta["fps"]),
            width=int(meta["width"]),
            height=int(meta["height"]),
            n_points_detected_mean=float(meta["n_points"]),
            identity_switches=0,
            raw_missing_observations=nan_count,
        )
        return trajectories, quality, path.name

    frames, meta = load_video_frames(path)
    if fps_override is not None and fps_override > 0:
        meta["fps"] = float(fps_override)
    trajectories, quality = process_video_to_trajectories(frames, meta, tracking_config=tracking_config)
    return trajectories, quality, path.name


def run_full_pipeline(
    input_path: str | Path,
    output_dir: str | Path = "outputs",
    healthy_params: ObserverParameters | None = None,
    pdd_params: ObserverParameters | None = None,
    pdd_preset: str = "moderate",
    n_trials: int = DEFAULT_N_TRIALS,
    task_mode: str = DEFAULT_TASK_MODE,
    seed: int = DEFAULT_SEED,
    n_bootstrap: int = DEFAULT_BOOTSTRAP_SAMPLES,
    fps_override: float | None = None,
    tracking_config: dict[str, Any] | None = None,
    real_behavioral_data: list[RealBehavioralData] | None = None,
) -> dict[str, Any]:
    """Execute the complete reproducible pipeline and export CSV/PNG/PDF/JSON/MD artifacts."""
    out = Path(output_dir)
    out.mkdir(parents=True, exist_ok=True)

    h_params = (healthy_params or HEALTHY_BASELINE_PARAMS).clamp_and_validate()
    if pdd_params is not None:
        p_params = pdd_params.clamp_and_validate()
    else:
        p_params = PDD_HYPOTHETICAL_PRESETS.get(pdd_preset, PDD_HYPOTHETICAL_PRESETS["moderate"]).clamp_and_validate()

    trajectories, tracking_quality, source_label = load_input_trajectories(
        input_path, fps_override=fps_override, tracking_config=tracking_config
    )
    tracked_csv_path = save_trajectories_csv(trajectories, out / "tracked_trajectories.csv")

    fps = float(tracking_quality.fps)
    stimulus_props, kin_details = compute_kinematics(trajectories, fps=fps)
    template = extract_reference_template(trajectories, fps=fps)

    # Baseline Healthy & PDD runs on intact stimulus (Q3, Q4, Q5)
    healthy_sdt, healthy_arrays = simulate_condition(
        trajectories=trajectories,
        fps=fps,
        observer_params=h_params,
        condition_id="original",
        condition_label="Intact Biological Motion",
        manipulation_id="original",
        manipulation_params={},
        n_trials=int(n_trials),
        task_mode=task_mode,
        seed=int(seed),
        template=template,
    )
    pdd_sdt, pdd_arrays = simulate_condition(
        trajectories=trajectories,
        fps=fps,
        observer_params=p_params,
        condition_id="original",
        condition_label="Intact Biological Motion",
        manipulation_id="original",
        manipulation_params={},
        n_trials=int(n_trials),
        task_mode=task_mode,
        seed=int(seed) + 777,
        template=template,
    )

    comparison_stats = bootstrap_observer_comparison(
        healthy_arrays=healthy_arrays,
        pdd_arrays=pdd_arrays,
        task_mode=task_mode,
        n_boot=int(n_bootstrap),
        seed=int(seed) + 99,
    )

    # Q6: Stimulus manipulation battery
    manipulation_rows = run_manipulation_battery(
        trajectories=trajectories,
        fps=fps,
        healthy_params=h_params,
        pdd_params=p_params,
        n_trials=int(n_trials),
        task_mode=task_mode,
        seed=int(seed),
    )

    # Q7: Psychometric functions & thresholds (keep >=120 or n_trials for smooth curves)
    psy_trials = max(80, min(int(n_trials), 200))
    psychometric_sweeps = run_psychometric_sweeps(
        trajectories=trajectories,
        fps=fps,
        healthy_params=h_params,
        pdd_params=p_params,
        n_trials=psy_trials,
        task_mode=task_mode,
        seed=int(seed),
    )

    # Q8: Parameter sensitivity analysis
    sens_trials = max(80, min(int(n_trials), 200))
    sensitivity_rows = run_parameter_sensitivity(
        trajectories=trajectories,
        fps=fps,
        healthy_params=h_params,
        pdd_params=p_params,
        n_trials=sens_trials,
        task_mode=task_mode,
        seed=int(seed),
    )

    report_context: dict[str, Any] = {
        "config": {
            "source_label": source_label,
            "input_path": str(input_path),
            "output_dir": str(out),
            "seed": int(seed),
            "n_trials": int(n_trials),
            "task_mode": task_mode,
            "n_bootstrap": int(n_bootstrap),
        },
        "tracking_quality": tracking_quality.to_dict(),
        "stimulus_properties": stimulus_props.to_dict(),
        "healthy_params": h_params.to_dict(),
        "pdd_params": p_params.to_dict(),
        "healthy_baseline_sdt": healthy_sdt.to_dict(),
        "pdd_baseline_sdt": pdd_sdt.to_dict(),
        "comparison_stats": comparison_stats,
        "manipulation_rows": manipulation_rows,
        "psychometric_sweeps": psychometric_sweeps,
        "sensitivity_rows": sensitivity_rows,
        "real_behavioral_data": [r.to_dict() for r in (real_behavioral_data or [])],
    }

    answers = generate_answer_report(report_context, lang="en")
    answers_fa = generate_answer_report(report_context, lang="fa")
    report_context["answers"] = answers
    report_context["answers_fa"] = answers_fa

    # Generate figures & export artifacts
    figures_dir = out / "figures"
    figure_paths = generate_all_figures(
        output_dir=figures_dir,
        trajectories=trajectories,
        kin_details=kin_details,
        stimulus_props=report_context["stimulus_properties"],
        healthy_sdt=report_context["healthy_baseline_sdt"],
        pdd_sdt=report_context["pdd_baseline_sdt"],
        healthy_arrays=healthy_arrays,
        pdd_arrays=pdd_arrays,
        comparison_stats=comparison_stats,
        manipulation_rows=manipulation_rows,
        psychometric_sweeps=psychometric_sweeps,
        sensitivity_rows=sensitivity_rows,
    )

    csv_paths = export_csv_tables(out / "csv", report_context)
    doc_paths = export_markdown_and_json(out, report_context)
    pdf_path = export_pdf_report(out / "PDD_Biological_Motion_Report.pdf", report_context, figure_paths)
    persian_paths = export_persian_reports(out, report_context, figure_paths)
    if "answers_q1_q9_fa.csv" in persian_paths:
        csv_paths["answers_q1_q9_fa.csv"] = persian_paths["answers_q1_q9_fa.csv"]

    # Also store trajectory frames preview for interactive canvas playback
    report_context["trajectories_preview"] = kin_details["clean_trajectories"].round(2).tolist()
    report_context["kinematics_series"] = {
        "speed_per_frame": kin_details["speed_per_frame"].round(2).tolist(),
        "accel_per_frame": kin_details["accel_per_frame"].round(2).tolist(),
        "freqs_hz": kin_details["freqs_hz"][kin_details["freqs_hz"] <= 6.0].round(3).tolist(),
        "power_spectrum": kin_details["power_spectrum"][kin_details["freqs_hz"] <= 6.0].round(3).tolist(),
    }
    report_context["artifacts"] = {
        "tracked_trajectories_csv": str(tracked_csv_path),
        "pdf_report": str(pdf_path),
        "markdown_report": str(doc_paths["report.md"]),
        "json_report": str(doc_paths["report.json"]),
        "markdown_report_fa": str(persian_paths["report_fa.md"]),
        "html_report_fa": str(persian_paths["report_fa.html"]),
        "pdf_report_fa": str(persian_paths["PDD_Biological_Motion_Report_fa.pdf"])
        if "PDD_Biological_Motion_Report_fa.pdf" in persian_paths
        else "",
        "figures": {k: str(v) for k, v in figure_paths.items()},
        "csv_tables": {k: str(v) for k, v in csv_paths.items()},
    }
    return report_context
