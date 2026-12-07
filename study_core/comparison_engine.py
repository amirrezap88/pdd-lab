"""Three-tier scientific comparison engine separating:
1. Physical Stimulus Properties (CV kinematics)
2. Hypothetical Computational Model Predictions (Healthy & PDD observers)
3. Empirical Human Behavioral Data (HC vs PDD real study participants)

Never fabricates human data; never claims fit if human data are insufficient.
Optional LOOCV parameter fitting strictly distinguishes pre-fit, post-fit, and held-out validation.
"""

from __future__ import annotations

import sqlite3
from typing import Any

import numpy as np
from scipy.optimize import minimize

from analysis.decision_model import compute_sdt_metrics
from analysis.pipeline import load_input_trajectories
from config.defaults import HEALTHY_BASELINE_PARAMS, PDD_HYPOTHETICAL_PRESETS
from data.schemas import ObserverParameters
from models.observer import BiologicalMotionObserver, extract_reference_template
from study_core.behavioral_stats import compute_behavioral_analysis
from study_core.stimuli_generator import list_stimuli


def _eval_observer_yes_no_on_pair(
    observer_params: ObserverParameters,
    sig_traj: np.ndarray,
    sig_fps: float,
    noi_traj: np.ndarray,
    noi_fps: float,
    template: dict[str, Any],
    n_trials: int,
    seed: int,
) -> dict[str, float]:
    obs = BiologicalMotionObserver(observer_params)
    dv_sig = np.empty(n_trials, dtype=np.float64)
    dv_noi = np.empty(n_trials, dtype=np.float64)
    for k in range(n_trials):
        rng_s = np.random.default_rng(seed + 101 * (k + 1))
        rng_n = np.random.default_rng(seed + 203 * (k + 1))
        dv_sig[k] = obs.evaluate_stimulus(sig_traj, template, sig_fps, rng_s)
        dv_noi[k] = obs.evaluate_stimulus(noi_traj, template, noi_fps, rng_n)
    sdt = compute_sdt_metrics(dv_sig, dv_noi, task_mode="yes_no")
    return {
        "hit_rate": float(sdt["hit_rate"]),
        "false_alarm_rate": float(sdt["false_alarm_rate"]),
        "d_prime": float(sdt["d_prime"]),
        "accuracy": float(sdt["accuracy"]),
    }


def _evaluate_model_on_stimuli(
    stimuli: list[dict[str, Any]],
    healthy_params: ObserverParameters,
    pdd_params: ObserverParameters,
    n_trials: int = 60,
    seed: int = 42,
) -> dict[str, Any]:
    bio_stims = [s for s in stimuli if s["is_biological"] == "biological" and s["validation_status"] == "validated"]
    ref_stim = bio_stims[0] if bio_stims else (stimuli[0] if stimuli else None)
    if ref_stim is None:
        return {"by_stimulus": [], "summary": {}}

    ref_src = ref_stim.get("csv_path") or ref_stim.get("file_path")
    ref_traj, ref_qual, _ = load_input_trajectories(ref_src)
    template = extract_reference_template(ref_traj, fps=ref_qual.fps)

    ctrl_stims = [s for s in stimuli if s["is_biological"] != "biological"]
    ctrl_traj = ref_traj
    ctrl_fps = ref_qual.fps
    if ctrl_stims:
        c_src = ctrl_stims[0].get("csv_path") or ctrl_stims[0].get("file_path")
        ctrl_traj, c_qual, _ = load_input_trajectories(c_src)
        ctrl_fps = c_qual.fps

    by_stim: list[dict[str, Any]] = []
    for idx, s in enumerate(stimuli):
        if s["validation_status"] != "validated":
            continue
        src = s.get("csv_path") or s.get("file_path")
        traj, qual, _ = load_input_trajectories(src)
        if s["is_biological"] == "biological":
            sig_t, sig_f = traj, qual.fps
            noi_t, noi_f = ctrl_traj, ctrl_fps
        else:
            sig_t, sig_f = ref_traj, ref_qual.fps
            noi_t, noi_f = traj, qual.fps

        h_m = _eval_observer_yes_no_on_pair(healthy_params, sig_t, sig_f, noi_t, noi_f, template, n_trials, seed + idx * 10)
        p_m = _eval_observer_yes_no_on_pair(pdd_params, sig_t, sig_f, noi_t, noi_f, template, n_trials, seed + idx * 10 + 5)

        h_q2_pred = h_m["hit_rate"] if s["is_biological"] == "biological" else (1.0 - h_m["false_alarm_rate"])
        p_q2_pred = p_m["hit_rate"] if s["is_biological"] == "biological" else (1.0 - p_m["false_alarm_rate"])

        by_stim.append(
            {
                "stimulus_id": s["stimulus_id"],
                "title_fa": s["title_fa"],
                "is_biological": s["is_biological"],
                "activity": s["activity"],
                "speed_category": s["speed_category"],
                "direction_screen": s["direction_screen"],
                "motion_coherence": round(float(s["kinematics"].get("motion_coherence", 0.0)), 3),
                "gait_frequency_hz": round(float(s["kinematics"].get("gait_frequency_hz", 0.0)), 3),
                "model_healthy_q2_acc": round(float(h_q2_pred), 4),
                "model_healthy_d_prime": round(float(h_m["d_prime"]), 4),
                "model_pdd_q2_acc": round(float(p_q2_pred), 4),
                "model_pdd_d_prime": round(float(p_m["d_prime"]), 4),
            }
        )

    h_accs = [r["model_healthy_q2_acc"] for r in by_stim]
    p_accs = [r["model_pdd_q2_acc"] for r in by_stim]
    return {
        "by_stimulus": by_stim,
        "summary": {
            "healthy_model_mean_q2_acc": round(float(np.mean(h_accs)), 4) if h_accs else None,
            "pdd_model_mean_q2_acc": round(float(np.mean(p_accs)), 4) if p_accs else None,
        },
    }


def compare_human_vs_computational(
    conn: sqlite3.Connection,
    pdd_preset: str = "moderate",
    include_synthetic: bool = False,
    run_loocv_fit: bool = False,
    seed: int = 42,
) -> dict[str, Any]:
    stimuli = list_stimuli(conn, include_answers=False, active_only=True, exclude_pilot_only=True)
    healthy_params = HEALTHY_BASELINE_PARAMS
    pdd_params = PDD_HYPOTHETICAL_PRESETS.get(pdd_preset, PDD_HYPOTHETICAL_PRESETS["moderate"])

    model_eval = _evaluate_model_on_stimuli(stimuli, healthy_params, pdd_params, n_trials=60, seed=seed)
    human_stats = compute_behavioral_analysis(conn, {"include_synthetic": include_synthetic})

    human_by_stim = {r["stimulus_id"]: r for r in human_stats["per_stimulus"]}
    combined_rows: list[dict[str, Any]] = []
    hc_pairs: list[tuple[float, float]] = []
    pdd_pairs: list[tuple[float, float]] = []

    for m in model_eval["by_stimulus"]:
        h_row = human_by_stim.get(m["stimulus_id"], {})
        hc_obs = h_row.get("q2_hc_acc")
        pdd_obs = h_row.get("q2_pdd_acc")
        if hc_obs is not None:
            hc_pairs.append((m["model_healthy_q2_acc"], float(hc_obs)))
        if pdd_obs is not None:
            pdd_pairs.append((m["model_pdd_q2_acc"], float(pdd_obs)))
        combined_rows.append(
            {
                **m,
                "human_hc_q2_acc": hc_obs,
                "human_pdd_q2_acc": pdd_obs,
                "hc_abs_error": round(abs(m["model_healthy_q2_acc"] - float(hc_obs)), 4) if hc_obs is not None else None,
                "pdd_abs_error": round(abs(m["model_pdd_q2_acc"] - float(pdd_obs)), 4) if pdd_obs is not None else None,
            }
        )

    n_hc_subj = human_stats["active_real_subjects"]["HC"]
    n_pdd_subj = human_stats["active_real_subjects"]["PDD"]

    # Strict data sufficiency refusal for fitting/correlation
    if (not include_synthetic and (n_hc_subj == 0 and n_pdd_subj == 0)) or (len(hc_pairs) < 4 and len(pdd_pairs) < 4):
        return {
            "data_sufficiency": "insufficient",
            "include_synthetic": include_synthetic,
            "sufficiency_message": (
                "داده‌های رفتاری واقعی انسانی برای مقایسه هم‌بسته یا برازش پارامتر کافی نیستند "
                f"(HC فعال={n_hc_subj}، PDD فعال={n_pdd_subj}، جفت‌های محرک مشترک={len(hc_pairs)}/{len(pdd_pairs)}). "
                "سامانه هیچ داده رفتاری جعلی تولید نمی‌کند."
            ),
            "model_summary": model_eval["summary"],
            "human_q2_summary": next((q for q in human_stats["question_comparisons"] if q["question_id"] == "q2"), None),
            "combined_rows": combined_rows,
            "correlations": None,
            "loocv_fit": None,
        }

    def _mae_rmse(pairs: list[tuple[float, float]]) -> dict[str, Any] | None:
        if len(pairs) < 2:
            return None
        pred = np.array([a for a, _ in pairs], dtype=np.float64)
        obs = np.array([b for _, b in pairs], dtype=np.float64)
        mae = float(np.mean(np.abs(pred - obs)))
        rmse = float(np.sqrt(np.mean((pred - obs) ** 2)))
        r = None
        if np.std(pred) > 1e-9 and np.std(obs) > 1e-9:
            r = round(float(np.corrcoef(pred, obs)[0, 1]), 4)
        return {"n_stimuli": len(pairs), "mae": round(mae, 4), "rmse": round(rmse, 4), "pearson_r": r}

    hc_metrics = _mae_rmse(hc_pairs)
    pdd_metrics = _mae_rmse(pdd_pairs)

    loocv_res = None
    if run_loocv_fit and len(pdd_pairs) >= 4:
        obs_items = [r for r in combined_rows if r["human_pdd_q2_acc"] is not None]
        bio_ref_stim = next((s for s in stimuli if s["is_biological"] == "biological"), stimuli[0])
        ref_traj, ref_qual, _ = load_input_trajectories(bio_ref_stim.get("csv_path") or bio_ref_stim["file_path"])
        template = extract_reference_template(ref_traj, fps=ref_qual.fps)
        ctrl_stim = next((s for s in stimuli if s["is_biological"] != "biological"), stimuli[0])
        ctrl_traj, ctrl_qual, _ = load_input_trajectories(ctrl_stim.get("csv_path") or ctrl_stim["file_path"])

        stim_cache: dict[str, tuple[np.ndarray, float, np.ndarray, float, str]] = {}
        for item in obs_items:
            st = next(s for s in stimuli if s["stimulus_id"] == item["stimulus_id"])
            tr, q, _ = load_input_trajectories(st.get("csv_path") or st["file_path"])
            if st["is_biological"] == "biological":
                stim_cache[item["stimulus_id"]] = (tr, q.fps, ctrl_traj, ctrl_qual.fps, "biological")
            else:
                stim_cache[item["stimulus_id"]] = (ref_traj, ref_qual.fps, tr, q.fps, st["is_biological"])

        def _loss_subset(vec: np.ndarray, subset: list[dict[str, Any]]) -> float:
            sn = float(np.clip(vec[0], 0.10, 1.50))
            sp = float(np.clip(vec[1], 0.15, 1.00))
            att = float(np.clip(vec[2], 0.15, 1.00))
            cand = ObserverParameters(
                name="LOOCV Candidate PDD",
                role="pdd",
                provenance="custom",
                provenance_note="Empirical LOOCV fit",
                sensory_noise=sn,
                motion_sensitivity=pdd_params.motion_sensitivity,
                temporal_integration=pdd_params.temporal_integration,
                spatial_integration=sp,
                attention=att,
                decision_uncertainty=pdd_params.decision_uncertainty,
            )
            errs: list[float] = []
            for j, it in enumerate(subset):
                sig_t, sig_f, noi_t, noi_f, kind = stim_cache[it["stimulus_id"]]
                sdt = _eval_observer_yes_no_on_pair(cand, sig_t, sig_f, noi_t, noi_f, template, 24, seed + 700 + j)
                pred = sdt["hit_rate"] if kind == "biological" else (1.0 - sdt["false_alarm_rate"])
                errs.append((pred - float(it["human_pdd_q2_acc"])) ** 2)
            return float(np.mean(errs))

        x0 = np.array([pdd_params.sensory_noise, pdd_params.spatial_integration, pdd_params.attention])
        pre_fit_rmse = float(np.sqrt(_loss_subset(x0, obs_items)))

        full_res = minimize(
            lambda v: _loss_subset(v, obs_items),
            x0=x0,
            method="Nelder-Mead",
            options={"maxiter": 20, "xatol": 0.05, "fatol": 0.01},
        )
        post_fit_rmse = float(np.sqrt(full_res.fun))

        loo_errors: list[float] = []
        n_folds = min(len(obs_items), 6)
        for hold_idx in range(n_folds):
            train_set = [it for k, it in enumerate(obs_items) if k != hold_idx]
            test_item = obs_items[hold_idx]
            f_res = minimize(
                lambda v: _loss_subset(v, train_set),
                x0=x0,
                method="Nelder-Mead",
                options={"maxiter": 15, "xatol": 0.05, "fatol": 0.01},
            )
            loo_errors.append(float(np.sqrt(_loss_subset(f_res.x, [test_item]))))

        loocv_res = {
            "fitted_params": {
                "sensory_noise": round(float(np.clip(full_res.x[0], 0.10, 1.50)), 3),
                "spatial_integration": round(float(np.clip(full_res.x[1], 0.15, 1.00)), 3),
                "attention": round(float(np.clip(full_res.x[2], 0.15, 1.00)), 3),
            },
            "pre_fit_rmse": round(pre_fit_rmse, 4),
            "post_fit_in_sample_rmse": round(post_fit_rmse, 4),
            "held_out_loocv_rmse": round(float(np.mean(loo_errors)), 4),
            "n_loocv_folds": n_folds,
            "notice": "برازش LOOCV روی میانگین داده‌های انسانی موجود انجام شده است؛ با حجم نمونه کوچک احتمال بیش‌برازش (Overfitting) وجود دارد.",
        }

    return {
        "data_sufficiency": "sufficient_exploratory",
        "include_synthetic": include_synthetic,
        "sufficiency_message": (
            f"مقایسه سه‌لایه با داده‌های {'آزمایشی/مصنوعی (غیرواقعی)' if include_synthetic else 'انسانی ثبت‌شده'} "
            f"(HC={n_hc_subj}، PDD={n_pdd_subj}) انجام شد."
        ),
        "model_summary": model_eval["summary"],
        "human_q2_summary": next((q for q in human_stats["question_comparisons"] if q["question_id"] == "q2"), None),
        "combined_rows": combined_rows,
        "correlations": {"hc": hc_metrics, "pdd": pdd_metrics},
        "loocv_fit": loocv_res,
    }
