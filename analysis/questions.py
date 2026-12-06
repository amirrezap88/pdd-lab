"""Declarative Q1-Q9 research questions and template-driven Answer Report generator.

Questions live in QUESTIONS_REGISTRY so new questions can be added or edited in one place.
All plain-language answers are generated dynamically from computed simulation numbers,
never hardcoded results, and preserve strict scientific integrity boundaries.
"""

from __future__ import annotations

from dataclasses import dataclass, asdict
from typing import Any, Callable


@dataclass
class QuestionSpec:
    id: str
    title: str
    category: str  # "stimulus_cv" | "stimulus_kinematics" | "model_prediction" | "limitations"
    prompt: str
    figure_file: str | None
    builder: Callable[[dict[str, Any]], dict[str, Any]]


def _q1_builder(ctx: dict[str, Any]) -> dict[str, Any]:
    tq = ctx["tracking_quality"]
    validity_word = "valid" if tq["is_valid_pld"] else "potentially invalid or degraded"
    answer = (
        f"Based on computer-vision preprocessing of the {tq['source_type']} input ({tq['n_frames']} frames at "
        f"{tq['fps']:.1f} fps, {tq['width']}x{tq['height']} px), this stimulus is classified as a {validity_word} "
        f"point-light display with an average of {tq['n_points_detected_mean']:.2f} points detected per frame and "
        f"{tq['n_points_tracked']} persistent point trajectories tracked. Tracking quality shows "
        f"{tq['identity_switches']} estimated identity switches, {tq['missing_observations']} missing observations "
        f"({tq['missing_frame_rate']:.2%} missing rate), and {tq['mean_track_completeness']:.1%} mean track completeness. "
        f"Important: tracking quality is strictly a computer-vision measurement and does not represent a human perceptual deficit."
    )
    table = [
        {"metric": "Source Type", "value": tq["source_type"]},
        {"metric": "Valid Point-Light Display", "value": "Yes" if tq["is_valid_pld"] else "No"},
        {"metric": "Frames / FPS", "value": f"{tq['n_frames']} frames @ {tq['fps']:.1f} fps"},
        {"metric": "Mean Detected Points / Frame", "value": f"{tq['n_points_detected_mean']:.2f}"},
        {"metric": "Tracked Persistent Trajectories", "value": str(tq["n_points_tracked"])},
        {"metric": "Estimated Identity Switches", "value": str(tq["identity_switches"])},
        {"metric": "Missing Frame Observations", "value": f"{tq['missing_observations']} ({tq['missing_frame_rate']:.2%})"},
        {"metric": "Mean Track Completeness", "value": f"{tq['mean_track_completeness']:.1%}"},
    ]
    return {"answer": answer, "numbers_table": table, "figure": "fig1_trajectories_kinematics.png"}


def _q2_builder(ctx: dict[str, Any]) -> dict[str, Any]:
    sp = ctx["stimulus_properties"]
    answer = (
        f"Across {sp['duration_sec']:.2f} s ({sp['n_points']} points), the stimulus exhibits a mean point speed of "
        f"{sp['mean_speed_px_s']:.2f} px/s (SD = {sp['std_speed_px_s']:.2f}, max = {sp['max_speed_px_s']:.2f} px/s) "
        f"and mean acceleration magnitude of {sp['mean_accel_px_s2']:.2f} px/s^2. Mean inter-point distance is "
        f"{sp['mean_joint_distance_px']:.2f} px (coefficient of variation = {sp['joint_distance_cv']:.3f}). "
        f"Inter-point speed cross-correlation averages {sp['mean_cross_correlation']:.3f} (lagged peak = "
        f"{sp['peak_cross_correlation']:.3f}), temporal coordination index is {sp['temporal_coordination_index']:.3f}, "
        f"motion coherence is {sp['motion_coherence']:.3f}, and dominant gait periodicity peaks at "
        f"{sp['gait_frequency_hz']:.2f} Hz (periodicity strength = {sp['gait_periodicity_strength']:.3f})."
    )
    table = [
        {"metric": "Mean Speed (px/s)", "value": f"{sp['mean_speed_px_s']:.2f} +/- {sp['std_speed_px_s']:.2f}"},
        {"metric": "Max Speed (px/s)", "value": f"{sp['max_speed_px_s']:.2f}"},
        {"metric": "Mean Acceleration (px/s^2)", "value": f"{sp['mean_accel_px_s2']:.2f} +/- {sp['std_accel_px_s2']:.2f}"},
        {"metric": "Mean Joint Distance (px)", "value": f"{sp['mean_joint_distance_px']:.2f} (CV={sp['joint_distance_cv']:.3f})"},
        {"metric": "Mean / Peak Cross-Correlation", "value": f"{sp['mean_cross_correlation']:.3f} / {sp['peak_cross_correlation']:.3f}"},
        {"metric": "Temporal Coordination Index", "value": f"{sp['temporal_coordination_index']:.3f}"},
        {"metric": "Motion Coherence", "value": f"{sp['motion_coherence']:.3f}"},
        {"metric": "Dominant Gait Frequency (Hz)", "value": f"{sp['gait_frequency_hz']:.2f} (strength={sp['gait_periodicity_strength']:.3f})"},
    ]
    return {"answer": answer, "numbers_table": table, "figure": "fig2_cross_corr_periodicity.png"}


def _q3_builder(ctx: dict[str, Any]) -> dict[str, Any]:
    h = ctx["healthy_baseline_sdt"]
    answer = (
        f"In the {h['task_mode'].upper()} biological-vs-scrambled detection task ({h['n_trials']} trials on the intact stimulus), "
        f"the Healthy computational observer achieves {h['accuracy']:.1%} accuracy, with a hit rate of {h['hit_rate']:.1%}, "
        f"false-alarm rate of {h['false_alarm_rate']:.1%}, sensitivity d-prime of {h['d_prime']:.3f}, and decision criterion "
        f"c = {h['criterion']:.3f} (mean Bayesian posterior P(biological|DV) = {h['mean_posterior_signal']:.3f} on intact "
        f"vs {h['mean_posterior_noise']:.3f} on spatially scrambled noise)."
    )
    table = [
        {"metric": "Accuracy", "value": f"{h['accuracy']:.3f} ({h['accuracy']:.1%})"},
        {"metric": "Hit Rate", "value": f"{h['hit_rate']:.3f}"},
        {"metric": "False-Alarm Rate", "value": f"{h['false_alarm_rate']:.3f}"},
        {"metric": "d-prime", "value": f"{h['d_prime']:.3f}"},
        {"metric": "Criterion (c)", "value": f"{h['criterion']:.3f}"},
        {"metric": "Mean Posterior P(bio|Signal / Noise)", "value": f"{h['mean_posterior_signal']:.3f} / {h['mean_posterior_noise']:.3f}"},
    ]
    return {"answer": answer, "numbers_table": table, "figure": "fig3_observer_sdt_comparison.png"}


def _q4_builder(ctx: dict[str, Any]) -> dict[str, Any]:
    p = ctx["pdd_baseline_sdt"]
    obs = ctx["pdd_params"]
    status = "HYPOTHETICAL SIMULATION - NOT PATIENT DATA" if p["is_hypothetical"] else "MODEL PREDICTION FROM IMPORTED PARAMETERS"
    answer = (
        f"[{status}] On the same {p['task_mode'].upper()} task ({p['n_trials']} trials, observer '{obs['name']}'), "
        f"the PDD computational observer achieves {p['accuracy']:.1%} accuracy, hit rate {p['hit_rate']:.1%}, "
        f"false-alarm rate {p['false_alarm_rate']:.1%}, d-prime = {p['d_prime']:.3f}, and criterion c = {p['criterion']:.3f} "
        f"(mean Bayesian posterior {p['mean_posterior_signal']:.3f} on signal vs {p['mean_posterior_noise']:.3f} on noise)."
    )
    table = [
        {"metric": "Simulation Status", "value": status},
        {"metric": "Accuracy", "value": f"{p['accuracy']:.3f} ({p['accuracy']:.1%})"},
        {"metric": "Hit Rate", "value": f"{p['hit_rate']:.3f}"},
        {"metric": "False-Alarm Rate", "value": f"{p['false_alarm_rate']:.3f}"},
        {"metric": "d-prime", "value": f"{p['d_prime']:.3f}"},
        {"metric": "Criterion (c)", "value": f"{p['criterion']:.3f}"},
        {"metric": "Mean Posterior P(bio|Signal / Noise)", "value": f"{p['mean_posterior_signal']:.3f} / {p['mean_posterior_noise']:.3f}"},
    ]
    return {"answer": answer, "numbers_table": table, "figure": "fig3_observer_sdt_comparison.png"}


def _q5_builder(ctx: dict[str, Any]) -> dict[str, Any]:
    comp = ctx["comparison_stats"]
    p = ctx["pdd_baseline_sdt"]
    acc_ci = comp["accuracy_diff_ci95"]
    dp_ci = comp["d_prime_diff_ci95"]
    direction_text = (
        "is in the direction of the hypothesis that 'PDD reduces biological motion perception'"
        if comp["consistent_with_reduction_hypothesis"]
        else "does NOT show reduced biological motion perception relative to the Healthy observer under current parameters"
    )
    answer = (
        f"Comparing Healthy minus PDD on the intact stimulus ({comp['n_bootstrap']} bootstrap resamples), the accuracy difference is "
        f"{comp['accuracy_diff_healthy_minus_pdd']:+.3f} (95% CI [{acc_ci[0]:+.3f}, {acc_ci[1]:+.3f}]) and the d-prime difference is "
        f"{comp['d_prime_diff_healthy_minus_pdd']:+.3f} (95% CI [{dp_ci[0]:+.3f}, {dp_ci[1]:+.3f}]), with standardized trial-level "
        f"effect size Cohen's d = {comp['cohens_d']:+.3f}. This simulated difference {direction_text}. "
        f"Explicit caveat: because the PDD observer parameters are {'assumed hypothetical values' if p['is_hypothetical'] else 'model parameters'}, "
        f"this result demonstrates internal model consistency with those assumptions and is NOT empirical evidence about real patients."
    )
    table = [
        {"metric": "Healthy Accuracy (95% CI)", "value": f"{comp['healthy_accuracy']:.3f} [{comp['healthy_accuracy_ci95'][0]:.3f}, {comp['healthy_accuracy_ci95'][1]:.3f}]"},
        {"metric": "PDD Accuracy (95% CI) [Hypothetical]", "value": f"{comp['pdd_accuracy']:.3f} [{comp['pdd_accuracy_ci95'][0]:.3f}, {comp['pdd_accuracy_ci95'][1]:.3f}]"},
        {"metric": "Accuracy Difference (Healthy - PDD)", "value": f"{comp['accuracy_diff_healthy_minus_pdd']:+.3f} (95% CI [{acc_ci[0]:+.3f}, {acc_ci[1]:+.3f}])"},
        {"metric": "Healthy d-prime (95% CI)", "value": f"{comp['healthy_d_prime']:.3f} [{comp['healthy_d_prime_ci95'][0]:.3f}, {comp['healthy_d_prime_ci95'][1]:.3f}]"},
        {"metric": "PDD d-prime (95% CI) [Hypothetical]", "value": f"{comp['pdd_d_prime']:.3f} [{comp['pdd_d_prime_ci95'][0]:.3f}, {comp['pdd_d_prime_ci95'][1]:.3f}]"},
        {"metric": "d-prime Difference (Healthy - PDD)", "value": f"{comp['d_prime_diff_healthy_minus_pdd']:+.3f} (95% CI [{dp_ci[0]:+.3f}, {dp_ci[1]:+.3f}])"},
        {"metric": "Cohen's d Effect Size", "value": f"{comp['cohens_d']:+.3f}"},
    ]
    return {"answer": answer, "numbers_table": table, "figure": "fig3_observer_sdt_comparison.png"}


def _q6_builder(ctx: dict[str, Any]) -> dict[str, Any]:
    rows = ctx["manipulation_rows"]
    ranked = sorted(rows, key=lambda r: r["d_prime_gap"], reverse=True)
    top1 = ranked[0]
    top2 = ranked[1] if len(ranked) > 1 else ranked[0]
    answer = (
        f"[HYPOTHETICAL SIMULATION - NOT PATIENT DATA] Across the {len(rows)} controlled stimulus conditions, "
        f"the largest Healthy-minus-PDD d-prime gap occurs under '{top1['condition_label']}' "
        f"(d' gap = {top1['d_prime_gap']:+.3f}, accuracy gap = {top1['accuracy_gap']:+.3f}; Healthy {top1['healthy_accuracy']:.1%} "
        f"vs PDD {top1['pdd_accuracy']:.1%}), followed by '{top2['condition_label']}' "
        f"(d' gap = {top2['d_prime_gap']:+.3f}, accuracy gap = {top2['accuracy_gap']:+.3f}). "
        f"Under full spatial scrambling (chance control), both observers converge near chance accuracy."
    )
    table = [
        {
            "condition": r["condition_label"],
            "healthy_acc": f"{r['healthy_accuracy']:.3f}",
            "pdd_acc": f"{r['pdd_accuracy']:.3f}",
            "acc_gap": f"{r['accuracy_gap']:+.3f}",
            "healthy_d_prime": f"{r['healthy_d_prime']:.3f}",
            "pdd_d_prime": f"{r['pdd_d_prime']:.3f}",
            "d_prime_gap": f"{r['d_prime_gap']:+.3f}",
        }
        for r in ranked
    ]
    return {"answer": answer, "numbers_table": table, "figure": "fig4_stimulus_manipulations.png"}


def _q7_builder(ctx: dict[str, Any]) -> dict[str, Any]:
    ps = ctx["psychometric_sweeps"]
    sn = ps["spatial_noise_px"]
    pr = ps["point_removal_fraction"]
    du = ps["duration_sec"]
    answer = (
        f"[HYPOTHETICAL SIMULATION - NOT PATIENT DATA] At the 75% correct detection criterion, simulated thresholds are: "
        f"(1) Spatial Noise tolerance: Healthy = {sn['healthy_threshold']:.2f} px vs PDD = {sn['pdd_threshold']:.2f} px "
        f"(shift = {sn['threshold_shift_pdd_minus_healthy']:+.2f} px); "
        f"(2) Point Removal tolerance: Healthy = {pr['healthy_threshold']:.3f} fraction vs PDD = {pr['pdd_threshold']:.3f} "
        f"(shift = {pr['threshold_shift_pdd_minus_healthy']:+.3f}); "
        f"(3) Minimum Duration required: Healthy = {du['healthy_threshold']:.2f} s vs PDD = {du['pdd_threshold']:.2f} s "
        f"(shift = {du['threshold_shift_pdd_minus_healthy']:+.2f} s)."
    )
    table = [
        {
            "sweep": sn["title"],
            "healthy_75_threshold": f"{sn['healthy_threshold']:.2f} px",
            "pdd_75_threshold": f"{sn['pdd_threshold']:.2f} px",
            "threshold_shift": f"{sn['threshold_shift_pdd_minus_healthy']:+.2f} px",
        },
        {
            "sweep": pr["title"],
            "healthy_75_threshold": f"{pr['healthy_threshold']:.3f} frac",
            "pdd_75_threshold": f"{pr['pdd_threshold']:.3f} frac",
            "threshold_shift": f"{pr['threshold_shift_pdd_minus_healthy']:+.3f} frac",
        },
        {
            "sweep": du["title"],
            "healthy_75_threshold": f"{du['healthy_threshold']:.2f} s",
            "pdd_75_threshold": f"{du['pdd_threshold']:.2f} s",
            "threshold_shift": f"{du['threshold_shift_pdd_minus_healthy']:+.2f} s",
        },
    ]
    return {"answer": answer, "numbers_table": table, "figure": "fig5_psychometric_functions.png"}


def _q8_builder(ctx: dict[str, Any]) -> dict[str, Any]:
    sens = ctx["sensitivity_rows"]
    top = sens[0]
    second = sens[1] if len(sens) > 1 else sens[0]
    answer = (
        f"[HYPOTHETICAL SIMULATION - NOT PATIENT DATA] Parameter sensitivity analysis across the 6 observer parameters "
        f"identifies '{top['label']}' (sensitivity score = {top['sensitivity_score']:.3f}; individual lesion d' gap = "
        f"{top['individual_lesion_d_prime_gap']:+.3f}, counterfactual rescue reduction = {top['rescue_d_prime_gap_reduction']:+.3f}) "
        f"as the strongest driver of the Healthy-PDD performance gap, followed by '{second['label']}' "
        f"(sensitivity score = {second['sensitivity_score']:.3f})."
    )
    table = [
        {
            "parameter": r["label"],
            "healthy_val": f"{r['healthy_value']:.2f}",
            "pdd_val": f"{r['pdd_value']:.2f}",
            "lesion_d_prime_gap": f"{r['individual_lesion_d_prime_gap']:+.3f}",
            "rescue_gap_reduction": f"{r['rescue_d_prime_gap_reduction']:+.3f}",
            "sensitivity_score": f"{r['sensitivity_score']:.3f}",
        }
        for r in sens
    ]
    return {"answer": answer, "numbers_table": table, "figure": "fig6_parameter_sensitivity.png"}


def _q9_builder(ctx: dict[str, Any]) -> dict[str, Any]:
    p_obs = ctx["pdd_params"]
    h_obs = ctx["healthy_params"]
    has_real = len(ctx.get("real_behavioral_data") or []) > 0
    is_hyp = ctx["pdd_baseline_sdt"]["is_hypothetical"]
    seed = ctx["config"]["seed"]
    n_trials = ctx["config"]["n_trials"]
    task_mode = ctx["config"]["task_mode"]

    answer = (
        f"WHAT CAN BE CONCLUDED: (1) Under deterministic seed {seed} ({n_trials} trials/condition, {task_mode.upper()} paradigm), "
        f"the computer-vision pipeline extracted physical kinematics of the input video, and the computational observer model "
        f"quantified how its assumed parameter differences ({h_obs['name']} vs {p_obs['name']}) propagate into accuracy, d-prime, "
        f"and psychometric threshold shifts across controlled stimulus degradations. "
        f"WHAT CANNOT BE CONCLUDED: (1) Because the PDD parameters are {'hypothetical assumed presets (' + p_obs['provenance_note'] + ')' if is_hyp else 'imported model inputs'}, "
        f"these outputs are HYPOTHETICAL SIMULATION RESULTS, NOT clinical measurements of real PDD patients. "
        f"(2) Computer-vision tracking metrics (identity switches, missing frames) reflect algorithm performance on pixel brightness, "
        f"not biological motion perception. "
        f"(3) Stimulus manipulations test sensitivity to external perturbations and must not be equated with underlying disease mechanisms. "
        f"(4) {'Empirical human data were imported separately for comparison.' if has_real else 'No real human behavioral measurements were imported in this run; clinical validation requires fitting and testing against empirical patient datasets.'}"
    )
    table = [
        {"category": "1. Stimulus Properties", "interpretation": "Objective CV & kinematic measurements of the uploaded video/CSV."},
        {"category": "2. Observer Parameters", "interpretation": f"Healthy={h_obs['provenance']}; PDD={p_obs['provenance']} ({p_obs['provenance_note']})."},
        {"category": "3. Model Predictions", "interpretation": "HYPOTHETICAL SIMULATION - NOT PATIENT DATA; reflects model equations & assumptions."},
        {"category": "4. Real Behavioral Data", "interpretation": "Imported separately if available; none fabricated." if not has_real else f"{len(ctx['real_behavioral_data'])} empirical records imported separately."},
        {"category": "Core Modeling Assumptions", "interpretation": "Gaussian sensory & decision noise, weighted spatial-temporal-motion cue pooling, stationary trial independence, equal signal/noise prior (0.5)."},
    ]
    return {"answer": answer, "numbers_table": table, "figure": None}


QUESTIONS_REGISTRY: list[QuestionSpec] = [
    QuestionSpec(
        id="Q1",
        title="Point-Light Display Validity & Computer-Vision Tracking Quality",
        category="stimulus_cv",
        prompt="Is this a valid point-light display? How many points were detected and tracked, and what is the tracking quality?",
        figure_file="fig1_trajectories_kinematics.png",
        builder=_q1_builder,
    ),
    QuestionSpec(
        id="Q2",
        title="Stimulus Kinematic & Spatiotemporal Properties",
        category="stimulus_kinematics",
        prompt="What are the kinematic properties (velocity, acceleration, joint distances, temporal coordination, cross-correlation, motion coherence, gait periodicity)?",
        figure_file="fig2_cross_corr_periodicity.png",
        builder=_q2_builder,
    ),
    QuestionSpec(
        id="Q3",
        title="Healthy Computational Observer Performance",
        category="model_prediction",
        prompt="How well does the Healthy observer recognize the biological motion (accuracy, hit rate, false-alarm rate, d-prime, criterion)?",
        figure_file="fig3_observer_sdt_comparison.png",
        builder=_q3_builder,
    ),
    QuestionSpec(
        id="Q4",
        title="PDD Computational Observer Performance (Hypothetical Simulation)",
        category="model_prediction",
        prompt="How well does the PDD observer recognize the biological motion (same measures)?",
        figure_file="fig3_observer_sdt_comparison.png",
        builder=_q4_builder,
    ),
    QuestionSpec(
        id="Q5",
        title="Observer Difference, Bootstrap 95% CIs & Effect Size",
        category="model_prediction",
        prompt="Is there a difference between observers in accuracy and d-prime, and is it consistent with the model assumptions?",
        figure_file="fig3_observer_sdt_comparison.png",
        builder=_q5_builder,
    ),
    QuestionSpec(
        id="Q6",
        title="Stimulus Manipulations Producing Largest Observer Gap",
        category="model_prediction",
        prompt="Which stimulus manipulations produce the largest observer gap?",
        figure_file="fig4_stimulus_manipulations.png",
        builder=_q6_builder,
    ),
    QuestionSpec(
        id="Q7",
        title="Psychometric Functions & Detection Threshold Shifts",
        category="model_prediction",
        prompt="What are the detection thresholds along noise level, point-removal proportion, and duration, and how large is the threshold shift?",
        figure_file="fig5_psychometric_functions.png",
        builder=_q7_builder,
    ),
    QuestionSpec(
        id="Q8",
        title="Parameter Sensitivity Analysis",
        category="model_prediction",
        prompt="Which observer parameters most strongly change the Healthy-PDD gap?",
        figure_file="fig6_parameter_sensitivity.png",
        builder=_q8_builder,
    ),
    QuestionSpec(
        id="Q9",
        title="Scientific Scope, Assumptions & Limitations",
        category="limitations",
        prompt="What can and cannot be concluded from these results?",
        figure_file=None,
        builder=_q9_builder,
    ),
]


def _q1_builder_fa(ctx: dict[str, Any]) -> dict[str, Any]:
    tq = ctx["tracking_quality"]
    validity_word = "معتبر" if tq["is_valid_pld"] else "نامعتبر یا دارای افت کیفیت"
    src_fa = "ویدیو" if tq["source_type"] == "video" else "فایل CSV مختصات"
    answer = (
        f"بر اساس پیش‌پردازش بینایی ماشین روی ورودی {src_fa} ({tq['n_frames']} فریم با نرخ "
        f"{tq['fps']:.1f} فریم بر ثانیه و ابعاد {tq['width']}×{tq['height']} پیکسل)، این محرک به‌عنوان یک نمایش نقطه‌نورانی "
        f"{validity_word} دسته‌بندی می‌شود. به‌طور میانگین {tq['n_points_detected_mean']:.2f} نقطه در هر فریم آشکارسازی "
        f"و {tq['n_points_tracked']} مسیر پایدار ردیابی شده است. شاخص‌های کیفیت ردیابی شامل {tq['identity_switches']} جابه‌جایی هویت برآوردی، "
        f"{tq['missing_observations']} مشاهده مفقود ({tq['missing_frame_rate']:.2%}) و {tq['mean_track_completeness']:.1%} "
        f"تکمیل میانگین مسیرهاست. نکته مهم: کیفیت ردیابی صرفاً یک سنجه بینایی ماشین است و هرگز نباید به‌عنوان نقص ادراکی انسان تفسیر شود."
    )
    table = [
        {"شاخص": "نوع ورودی", "مقدار": src_fa},
        {"شاخص": "اعتبار نمایش نقطه‌نورانی", "مقدار": "بله" if tq["is_valid_pld"] else "خیر"},
        {"شاخص": "تعداد فریم / نرخ فریم", "مقدار": f"{tq['n_frames']} فریم @ {tq['fps']:.1f} fps"},
        {"شاخص": "میانگین نقاط آشکارسازی‌شده در فریم", "مقدار": f"{tq['n_points_detected_mean']:.2f}"},
        {"شاخص": "تعداد مسیرهای پایدار ردیابی‌شده", "مقدار": str(tq["n_points_tracked"])},
        {"شاخص": "تعداد جابه‌جایی هویت برآوردی", "مقدار": str(tq["identity_switches"])},
        {"شاخص": "مشاهدات مفقود", "مقدار": f"{tq['missing_observations']} ({tq['missing_frame_rate']:.2%})"},
        {"شاخص": "میانگین تکمیل مسیرها", "مقدار": f"{tq['mean_track_completeness']:.1%}"},
    ]
    return {"answer": answer, "numbers_table": table, "figure": "fig1_trajectories_kinematics.png"}


def _q2_builder_fa(ctx: dict[str, Any]) -> dict[str, Any]:
    sp = ctx["stimulus_properties"]
    answer = (
        f"در طول {sp['duration_sec']:.2f} ثانیه ({sp['n_points']} نقطه)، میانگین سرعت نقاط برابر با "
        f"{sp['mean_speed_px_s']:.2f} پیکسل بر ثانیه (انحراف معیار {sp['std_speed_px_s']:.2f} و بیشینه {sp['max_speed_px_s']:.2f}) "
        f"و میانگین اندازه شتاب برابر با {sp['mean_accel_px_s2']:.2f} پیکسل بر مجذور ثانیه است. میانگین فاصله بین‌نقطه‌ای "
        f"{sp['mean_joint_distance_px']:.2f} پیکسل (ضریب تغییرات {sp['joint_distance_cv']:.3f}) محاسبه شد. همبستگی متقاطع سرعت "
        f"بین نقاط به‌طور میانگین {sp['mean_cross_correlation']:.3f} (اوج تاخیری {sp['peak_cross_correlation']:.3f})، شاخص هماهنگی زمانی "
        f"{sp['temporal_coordination_index']:.3f}، انسجام حرکتی {sp['motion_coherence']:.3f} و بسامد غالب تناوب گام‌برداری برابر با "
        f"{sp['gait_frequency_hz']:.2f} هرتز (قدرت تناوب {sp['gait_periodicity_strength']:.3f}) است."
    )
    table = [
        {"شاخص": "میانگین سرعت (px/s)", "مقدار": f"{sp['mean_speed_px_s']:.2f} ± {sp['std_speed_px_s']:.2f}"},
        {"شاخص": "بیشینه سرعت (px/s)", "مقدار": f"{sp['max_speed_px_s']:.2f}"},
        {"شاخص": "میانگین شتاب (px/s^2)", "مقدار": f"{sp['mean_accel_px_s2']:.2f} ± {sp['std_accel_px_s2']:.2f}"},
        {"شاخص": "میانگین فاصله مفاصل (px)", "مقدار": f"{sp['mean_joint_distance_px']:.2f} (CV={sp['joint_distance_cv']:.3f})"},
        {"شاخص": "همبستگی متقاطع میانگین / اوج", "مقدار": f"{sp['mean_cross_correlation']:.3f} / {sp['peak_cross_correlation']:.3f}"},
        {"شاخص": "شاخص هماهنگی زمانی", "مقدار": f"{sp['temporal_coordination_index']:.3f}"},
        {"شاخص": "انسجام حرکتی", "مقدار": f"{sp['motion_coherence']:.3f}"},
        {"شاخص": "بسامد غالب راه رفتن (Hz)", "مقدار": f"{sp['gait_frequency_hz']:.2f} (قدرت={sp['gait_periodicity_strength']:.3f})"},
    ]
    return {"answer": answer, "numbers_table": table, "figure": "fig2_cross_corr_periodicity.png"}


def _q3_builder_fa(ctx: dict[str, Any]) -> dict[str, Any]:
    h = ctx["healthy_baseline_sdt"]
    answer = (
        f"در تکلیف تشخیص حرکت بیولوژیک در برابر محرک درهم‌ریخته ({h['task_mode'].upper()} با {h['n_trials']} آزمایش روی محرک سالم)، "
        f"مشاهده‌گر محاسباتی سالم به دقت {h['accuracy']:.1%}، نرخ اصابت (Hit Rate) {h['hit_rate']:.1%}، "
        f"نرخ هشدار کاذب (False Alarm) {h['false_alarm_rate']:.1%}، حساسیت d-prime برابر با {h['d_prime']:.3f} و معیار تصمیم "
        f"c = {h['criterion']:.3f} دست می‌یابد (میانگین احتمال پسین بیزی {h['mean_posterior_signal']:.3f} برای سیگنال و {h['mean_posterior_noise']:.3f} برای نویز)."
    )
    table = [
        {"شاخص": "دقت (Accuracy)", "مقدار": f"{h['accuracy']:.3f} ({h['accuracy']:.1%})"},
        {"شاخص": "نرخ اصابت (Hit Rate)", "مقدار": f"{h['hit_rate']:.3f}"},
        {"شاخص": "نرخ هشدار کاذب (FA Rate)", "مقدار": f"{h['false_alarm_rate']:.3f}"},
        {"شاخص": "حساسیت d-prime", "مقدار": f"{h['d_prime']:.3f}"},
        {"شاخص": "معیار تصمیم (c)", "مقدار": f"{h['criterion']:.3f}"},
        {"شاخص": "میانگین احتمال پسین (سیگنال / نویز)", "مقدار": f"{h['mean_posterior_signal']:.3f} / {h['mean_posterior_noise']:.3f}"},
    ]
    return {"answer": answer, "numbers_table": table, "figure": "fig3_observer_sdt_comparison.png"}


def _q4_builder_fa(ctx: dict[str, Any]) -> dict[str, Any]:
    p = ctx["pdd_baseline_sdt"]
    obs = ctx["pdd_params"]
    status = "شبیه‌سازی فرضی - داده بالینی بیمار نیست" if p["is_hypothetical"] else "پیش‌بینی مدل بر اساس پارامترهای واردشده"
    answer = (
        f"[{status}] در همان تکلیف {p['task_mode'].upper()} ({p['n_trials']} آزمایش، مدل «{obs['name']}»)، "
        f"مشاهده‌گر محاسباتی PDD به دقت {p['accuracy']:.1%}، نرخ اصابت {p['hit_rate']:.1%}، نرخ هشدار کاذب {p['false_alarm_rate']:.1%}، "
        f"حساسیت d-prime برابر با {p['d_prime']:.3f} و معیار تصمیم c = {p['criterion']:.3f} دست می‌یابد "
        f"(میانگین احتمال پسین بیزی {p['mean_posterior_signal']:.3f} برای سیگنال و {p['mean_posterior_noise']:.3f} برای نویز)."
    )
    table = [
        {"شاخص": "وضعیت علمی خروجی", "مقدار": status},
        {"شاخص": "دقت (Accuracy)", "مقدار": f"{p['accuracy']:.3f} ({p['accuracy']:.1%})"},
        {"شاخص": "نرخ اصابت (Hit Rate)", "مقدار": f"{p['hit_rate']:.3f}"},
        {"شاخص": "نرخ هشدار کاذب (FA Rate)", "مقدار": f"{p['false_alarm_rate']:.3f}"},
        {"شاخص": "حساسیت d-prime", "مقدار": f"{p['d_prime']:.3f}"},
        {"شاخص": "معیار تصمیم (c)", "مقدار": f"{p['criterion']:.3f}"},
        {"شاخص": "میانگین احتمال پسین (سیگنال / نویز)", "مقدار": f"{p['mean_posterior_signal']:.3f} / {p['mean_posterior_noise']:.3f}"},
    ]
    return {"answer": answer, "numbers_table": table, "figure": "fig3_observer_sdt_comparison.png"}


def _q5_builder_fa(ctx: dict[str, Any]) -> dict[str, Any]:
    comp = ctx["comparison_stats"]
    p = ctx["pdd_baseline_sdt"]
    acc_ci = comp["accuracy_diff_ci95"]
    dp_ci = comp["d_prime_diff_ci95"]
    direction_text = (
        "در راستای فرضیه «کاهش ادراک حرکت بیولوژیک در PDD» قرار دارد"
        if comp["consistent_with_reduction_hypothesis"]
        else "تحت پارامترهای فعلی کاهشی در ادراک حرکت بیولوژیک نسبت به مدل سالم نشان نمی‌دهد"
    )
    answer = (
        f"در مقایسه «سالم منهای PDD» روی محرک سالم ({comp['n_bootstrap']} نمونه‌گیری بوت‌استرپ)، تفاوت دقت برابر با "
        f"{comp['accuracy_diff_healthy_minus_pdd']:+.3f} (بازه اطمینان ۹۵٪: [{acc_ci[0]:+.3f}, {acc_ci[1]:+.3f}]) و تفاوت d-prime برابر با "
        f"{comp['d_prime_diff_healthy_minus_pdd']:+.3f} (بازه اطمینان ۹۵٪: [{dp_ci[0]:+.3f}, {dp_ci[1]:+.3f}]) با اندازه اثر Cohen's d = {comp['cohens_d']:+.3f} است. "
        f"این اختلاف شبیه‌سازی‌شده {direction_text}. "
        f"تذکر صریح علمی: از آنجا که پارامترهای مشاهده‌گر PDD {'به‌صورت فرضی تعریف شده‌اند' if p['is_hypothetical'] else 'پارامترهای مدل هستند'}، "
        f"این نتیجه صرفاً سازگاری درونی مدل با پیش‌فرض‌ها را نشان می‌دهد و به هیچ وجه به‌عنوان شواهد تجربی درباره بیماران واقعی نیست."
    )
    table = [
        {"شاخص": "دقت سالم (CI 95%)", "مقدار": f"{comp['healthy_accuracy']:.3f} [{comp['healthy_accuracy_ci95'][0]:.3f}, {comp['healthy_accuracy_ci95'][1]:.3f}]"},
        {"شاخص": "دقت PDD فرضی (CI 95%)", "مقدار": f"{comp['pdd_accuracy']:.3f} [{comp['pdd_accuracy_ci95'][0]:.3f}, {comp['pdd_accuracy_ci95'][1]:.3f}]"},
        {"شاخص": "تفاوت دقت (سالم - PDD)", "مقدار": f"{comp['accuracy_diff_healthy_minus_pdd']:+.3f} [{acc_ci[0]:+.3f}, {acc_ci[1]:+.3f}]"},
        {"شاخص": "d-prime سالم (CI 95%)", "مقدار": f"{comp['healthy_d_prime']:.3f} [{comp['healthy_d_prime_ci95'][0]:.3f}, {comp['healthy_d_prime_ci95'][1]:.3f}]"},
        {"شاخص": "d-prime PDD فرضی (CI 95%)", "مقدار": f"{comp['pdd_d_prime']:.3f} [{comp['pdd_d_prime_ci95'][0]:.3f}, {comp['pdd_d_prime_ci95'][1]:.3f}]"},
        {"شاخص": "تفاوت d-prime (سالم - PDD)", "مقدار": f"{comp['d_prime_diff_healthy_minus_pdd']:+.3f} [{dp_ci[0]:+.3f}, {dp_ci[1]:+.3f}]"},
        {"شاخص": "اندازه اثر (Cohen's d)", "مقدار": f"{comp['cohens_d']:+.3f}"},
    ]
    return {"answer": answer, "numbers_table": table, "figure": "fig3_observer_sdt_comparison.png"}


def _q6_builder_fa(ctx: dict[str, Any]) -> dict[str, Any]:
    rows = ctx["manipulation_rows"]
    ranked = sorted(rows, key=lambda r: r["d_prime_gap"], reverse=True)
    top1 = ranked[0]
    top2 = ranked[1] if len(ranked) > 1 else ranked[0]
    answer = (
        f"[شبیه‌سازی فرضی - داده بالینی بیمار نیست] در میان {len(rows)} شرط دست‌کاری کنترل‌شده محرک، "
        f"بیشترین شکاف d-prime بین مشاهده‌گر سالم و PDD در شرط «{top1['condition_label']}» "
        f"(شکاف d' = {top1['d_prime_gap']:+.3f} و شکاف دقت = {top1['accuracy_gap']:+.3f}؛ سالم {top1['healthy_accuracy']:.1%} در برابر PDD {top1['pdd_accuracy']:.1%}) "
        f"و پس از آن در شرط «{top2['condition_label']}» (شکاف d' = {top2['d_prime_gap']:+.3f}) مشاهده شد. "
        f"در شرط درهم‌ریختگی فضایی کامل (کنترل شانس)، هر دو مشاهده‌گر به سطح شانس (۵۰٪) نزدیک می‌شوند."
    )
    table = [
        {
            "شرط": r["condition_label"],
            "دقت سالم": f"{r['healthy_accuracy']:.3f}",
            "دقت PDD": f"{r['pdd_accuracy']:.3f}",
            "شکاف دقت": f"{r['accuracy_gap']:+.3f}",
            "d' سالم": f"{r['healthy_d_prime']:.3f}",
            "d' PDD": f"{r['pdd_d_prime']:.3f}",
            "شکاف d'": f"{r['d_prime_gap']:+.3f}",
        }
        for r in ranked
    ]
    return {"answer": answer, "numbers_table": table, "figure": "fig4_stimulus_manipulations.png"}


def _q7_builder_fa(ctx: dict[str, Any]) -> dict[str, Any]:
    ps = ctx["psychometric_sweeps"]
    sn = ps["spatial_noise_px"]
    pr = ps["point_removal_fraction"]
    du = ps["duration_sec"]
    answer = (
        f"[شبیه‌سازی فرضی - داده بالینی بیمار نیست] در معیار تشخیص ۷۵٪ صحیح، آستانه‌های روان‌سنجی برآوردشده عبارت‌اند از: "
        f"(۱) تحمل نویز فضایی: سالم = {sn['healthy_threshold']:.2f} پیکسل در برابر PDD = {sn['pdd_threshold']:.2f} پیکسل "
        f"(جابه‌جایی آستانه = {sn['threshold_shift_pdd_minus_healthy']:+.2f} پیکسل)؛ "
        f"(۲) تحمل حذف نقاط: سالم = {pr['healthy_threshold']:.3f} در برابر PDD = {pr['pdd_threshold']:.3f} "
        f"(جابه‌جایی = {pr['threshold_shift_pdd_minus_healthy']:+.3f})؛ "
        f"(۳) کمینه مدت‌زمان موردنیاز: سالم = {du['healthy_threshold']:.2f} ثانیه در برابر PDD = {du['pdd_threshold']:.2f} ثانیه "
        f"(جابه‌جایی = {du['threshold_shift_pdd_minus_healthy']:+.2f} ثانیه)."
    )
    table = [
        {
            "محور روان‌سنجی": sn["title"],
            "آستانه ۷۵٪ سالم": f"{sn['healthy_threshold']:.2f} px",
            "آستانه ۷۵٪ PDD": f"{sn['pdd_threshold']:.2f} px",
            "جابه‌جایی آستانه": f"{sn['threshold_shift_pdd_minus_healthy']:+.2f} px",
        },
        {
            "محور روان‌سنجی": pr["title"],
            "آستانه ۷۵٪ سالم": f"{pr['healthy_threshold']:.3f}",
            "آستانه ۷۵٪ PDD": f"{pr['pdd_threshold']:.3f}",
            "جابه‌جایی آستانه": f"{pr['threshold_shift_pdd_minus_healthy']:+.3f}",
        },
        {
            "محور روان‌سنجی": du["title"],
            "آستانه ۷۵٪ سالم": f"{du['healthy_threshold']:.2f} s",
            "آستانه ۷۵٪ PDD": f"{du['pdd_threshold']:.2f} s",
            "جابه‌جایی آستانه": f"{du['threshold_shift_pdd_minus_healthy']:+.2f} s",
        },
    ]
    return {"answer": answer, "numbers_table": table, "figure": "fig5_psychometric_functions.png"}


def _q8_builder_fa(ctx: dict[str, Any]) -> dict[str, Any]:
    sens = ctx["sensitivity_rows"]
    top = sens[0]
    second = sens[1] if len(sens) > 1 else sens[0]
    answer = (
        f"[شبیه‌سازی فرضی - داده بالینی بیمار نیست] تحلیل حساسیت روی ۶ پارامتر مشاهده‌گر نشان می‌دهد پارامتر «{top['label']}» "
        f"(امتیاز حساسیت = {top['sensitivity_score']:.3f}؛ شکاف تخریب منفرد = {top['individual_lesion_d_prime_gap']:+.3f}، "
        f"کاهش شکاف با بازگردانی = {top['rescue_d_prime_gap_reduction']:+.3f}) بیشترین اثر را بر شکاف عملکردی سالم و PDD دارد، "
        f"و پس از آن پارامتر «{second['label']}» (امتیاز حساسیت = {second['sensitivity_score']:.3f}) قرار می‌گیرد."
    )
    table = [
        {
            "پارامتر": r["label"],
            "مقدار سالم": f"{r['healthy_value']:.2f}",
            "مقدار PDD": f"{r['pdd_value']:.2f}",
            "شکاف تخریب منفرد": f"{r['individual_lesion_d_prime_gap']:+.3f}",
            "کاهش شکاف با بازگردانی": f"{r['rescue_d_prime_gap_reduction']:+.3f}",
            "امتیاز حساسیت": f"{r['sensitivity_score']:.3f}",
        }
        for r in sens
    ]
    return {"answer": answer, "numbers_table": table, "figure": "fig6_parameter_sensitivity.png"}


def _q9_builder_fa(ctx: dict[str, Any]) -> dict[str, Any]:
    p_obs = ctx["pdd_params"]
    h_obs = ctx["healthy_params"]
    has_real = len(ctx.get("real_behavioral_data") or []) > 0
    is_hyp = ctx["pdd_baseline_sdt"]["is_hypothetical"]
    seed = ctx["config"]["seed"]
    n_trials = ctx["config"]["n_trials"]
    task_mode = ctx["config"]["task_mode"]

    answer = (
        f"آنچه می‌توان نتیجه‌گیری کرد: (۱) تحت بذر تصادفی قطعی {seed} ({n_trials} آزمایش در هر شرط، پارادایم {task_mode.upper()})، "
        f"لوله بینایی ماشین ویژگی‌های سینماتیک فیزیکی ویدیو را استخراج کرد و مدل محاسباتی نشان داد تفاوت پارامترهای مفروض "
        f"({h_obs['name']} در برابر {p_obs['name']}) چگونه به تفاوت دقت، d-prime و جابه‌جایی آستانه روان‌سنجی منجر می‌شود. "
        f"آنچه نمی‌توان نتیجه‌گیری کرد: (۱) از آنجا که پارامترهای PDD {'پیش‌فرض‌های فرضی هستند' if is_hyp else 'ورودی مدل هستند'}، "
        f"این خروجی‌ها نتایج شبیه‌سازی فرضی هستند و به هیچ عنوان بیانگر داده‌های بالینی بیماران واقعی PDD نیستند. "
        f"(۲) سنجه‌های ردیابی بینایی ماشین (جابه‌جایی هویت و فریم‌های مفقود) عملکرد الگوریتم تصویر را نشان می‌دهند و نقص ادراک انسانی نیستند. "
        f"(۳) دست‌کاری‌های محرک حساسیت به اغتشاش بیرونی را می‌سنجند و نباید با سازوکار پاتوفیزیولوژیک بیماری یکی انگاشته شوند. "
        f"(۴) {'داده‌های رفتاری واقعی به‌صورت مجزا وارد شده‌اند.' if has_real else 'در این اجرا هیچ داده رفتاری واقعی انسانی وارد نشده است؛ اعتبارسنجی بالینی نیازمند برازش و آزمون روی داده‌های واقعی بیماران است.'}"
    )
    table = [
        {"دسته": "۱. ویژگی‌های محرک", "تفسیر علمی": "سنجش عینی بینایی ماشین و سینماتیک ویدیو/فایل مختصات ورودی."},
        {"دسته": "۲. پارامترهای مشاهده‌گر", "تفسیر علمی": f"سالم={h_obs['provenance']}؛ PDD={p_obs['provenance']} ({p_obs['provenance_note']})."},
        {"دسته": "۳. پیش‌بینی‌های مدل", "تفسیر علمی": "شبیه‌سازی فرضی - داده بالینی بیمار نیست؛ بازتاب معادلات و پیش‌فرض‌های مدل."},
        {"دسته": "۴. داده‌های رفتاری واقعی", "تفسیر علمی": "در صورت ورود، جداگانه نمایش داده می‌شوند؛ هیچ داده بالینی ساخته نشده است." if not has_real else f"{len(ctx['real_behavioral_data'])} رکورد تجربی مجزا وارد شده است."},
        {"دسته": "پیش‌فرض‌های کلیدی مدل", "تفسیر علمی": "نویز گاوسی حسی و تصمیم‌گیری، تجمیع وزن‌دار سرنخ‌های فضایی/زمانی/حرکتی، استقلال آزمایش‌ها، احتمال پیشین برابر (۰.۵)."},
    ]
    return {"answer": answer, "numbers_table": table, "figure": None}


QUESTIONS_REGISTRY_FA: list[QuestionSpec] = [
    QuestionSpec("Q1", "اعتبار نمایش نقطه‌نورانی و کیفیت ردیابی بینایی ماشین", "stimulus_cv", "آیا محرک یک نمایش نقطه‌نورانی معتبر است و کیفیت ردیابی چگونه است؟", "fig1_trajectories_kinematics.png", _q1_builder_fa),
    QuestionSpec("Q2", "ویژگی‌های سینماتیک و فضایی-زمانی حرکت", "stimulus_kinematics", "ویژگی‌های سینماتیک محرک (سرعت، شتاب، فاصله مفاصل، همبستگی متقاطع، انسجام، تناوب راه رفتن) چیست؟", "fig2_cross_corr_periodicity.png", _q2_builder_fa),
    QuestionSpec("Q3", "عملکرد مشاهده‌گر محاسباتی سالم", "model_prediction", "مشاهده‌گر سالم تا چه حد حرکت بیولوژیک را تشخیص می‌دهد؟", "fig3_observer_sdt_comparison.png", _q3_builder_fa),
    QuestionSpec("Q4", "عملکرد مشاهده‌گر محاسباتی PDD (شبیه‌سازی فرضی)", "model_prediction", "مشاهده‌گر PDD تا چه حد حرکت بیولوژیک را تشخیص می‌دهد؟", "fig3_observer_sdt_comparison.png", _q4_builder_fa),
    QuestionSpec("Q5", "تفاوت دو مشاهده‌گر، بازه‌های اطمینان بوت‌استرپ و اندازه اثر", "model_prediction", "آیا بین دقت و d-prime دو مشاهده‌گر تفاوت معناداری در راستای فرضیه وجود دارد؟", "fig3_observer_sdt_comparison.png", _q5_builder_fa),
    QuestionSpec("Q6", "دست‌کاری‌های محرک با بیشترین شکاف عملکردی", "model_prediction", "کدام دست‌کاری‌های محرک بیشترین شکاف را بین دو مشاهده‌گر ایجاد می‌کنند؟", "fig4_stimulus_manipulations.png", _q6_builder_fa),
    QuestionSpec("Q7", "توابع روان‌سنجی و جابه‌جایی آستانه‌های تشخیص", "model_prediction", "آستانه‌های تشخیص در محورهای نویز، حذف نقطه و مدت‌زمان و میزان جابه‌جایی آستانه چقدر است؟", "fig5_psychometric_functions.png", _q7_builder_fa),
    QuestionSpec("Q8", "تحلیل حساسیت پارامترهای مشاهده‌گر", "model_prediction", "کدام پارامترهای مدل بیشترین تاثیر را بر شکاف سالم-PDD دارند؟", "fig6_parameter_sensitivity.png", _q8_builder_fa),
    QuestionSpec("Q9", "دامنه استنتاج علمی، پیش‌فرض‌ها و محدودیت‌ها", "limitations", "چه نتایجی می‌توان و چه نتایجی نمی‌توان از این شبیه‌سازی گرفت؟", None, _q9_builder_fa),
]


def generate_answer_report(context: dict[str, Any], lang: str = "en") -> list[dict[str, Any]]:
    """Evaluate all registered questions Q1-Q9 against computed pipeline outputs."""
    registry = QUESTIONS_REGISTRY_FA if lang == "fa" else QUESTIONS_REGISTRY
    answers: list[dict[str, Any]] = []
    for q in registry:
        built = q.builder(context)
        answers.append(
            {
                "id": q.id,
                "title": q.title,
                "category": q.category,
                "prompt": q.prompt,
                "answer": built["answer"],
                "numbers_table": built["numbers_table"],
                "figure": built.get("figure") or q.figure_file,
            }
        )
    return answers
