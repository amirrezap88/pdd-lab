"""Statistical comparisons, deterministic bootstrap CIs, effect sizes, and parameter sensitivity."""

from __future__ import annotations

from dataclasses import asdict
from typing import Any
import numpy as np

from analysis.decision_model import compute_sdt_metrics, compute_bayesian_posteriors, fit_psychometric_function
from config.defaults import MANIPULATION_CONDITIONS, PSYCHOMETRIC_GRIDS
from data.schemas import ObserverParameters, SDTMetrics
from models.observer import BiologicalMotionObserver, extract_reference_template
from stimuli.manipulations import apply_manipulation


def simulate_condition(
    trajectories: np.ndarray,
    fps: float,
    observer_params: ObserverParameters,
    condition_id: str,
    condition_label: str,
    manipulation_id: str,
    manipulation_params: dict[str, Any],
    n_trials: int = 200,
    task_mode: str = "2afc",
    seed: int = 42,
    template: dict[str, Any] | None = None,
) -> tuple[SDTMetrics, dict[str, np.ndarray]]:
    """Run N simulated Signal vs Scrambled-Noise trials for one observer & condition."""
    if template is None:
        template = extract_reference_template(trajectories, fps=fps)

    obs = BiologicalMotionObserver(observer_params)
    dv_signal = np.empty(n_trials, dtype=np.float64)
    dv_noise = np.empty(n_trials, dtype=np.float64)

    for k in range(n_trials):
        trial_rng_sig = np.random.default_rng(seed + 10007 * (k + 1) + 1)
        trial_rng_noi = np.random.default_rng(seed + 10007 * (k + 1) + 2)
        obs_rng_sig = np.random.default_rng(seed + 20011 * (k + 1) + 3)
        obs_rng_noi = np.random.default_rng(seed + 20011 * (k + 1) + 4)

        sig_traj, sig_fps = apply_manipulation(
            trajectories,
            manipulation_id=manipulation_id,
            params=manipulation_params,
            fps=fps,
            seed=int(trial_rng_sig.integers(0, 2**31 - 1)),
        )
        # NOISE trial: spatially scrambled version of the base stimulus
        noise_traj, noise_fps = apply_manipulation(
            trajectories,
            manipulation_id="spatial_scramble",
            params={"scramble_scale": 1.0},
            fps=fps,
            seed=int(trial_rng_noi.integers(0, 2**31 - 1)),
        )
        # If condition adds spatial noise or removes points or alters duration, match noise trial properties
        if manipulation_id in ("spatial_noise", "point_removal", "short_duration", "long_duration", "duration_manipulation"):
            noise_traj, noise_fps = apply_manipulation(
                noise_traj,
                manipulation_id=manipulation_id,
                params=manipulation_params,
                fps=noise_fps,
                seed=int(trial_rng_noi.integers(0, 2**31 - 1)),
            )

        dv_signal[k] = obs.evaluate_stimulus(sig_traj, template, sig_fps, obs_rng_sig)
        dv_noise[k] = obs.evaluate_stimulus(noise_traj, template, noise_fps, obs_rng_noi)

    sdt = compute_sdt_metrics(dv_signal, dv_noise, task_mode=task_mode)
    bayes = compute_bayesian_posteriors(dv_signal, dv_noise, prior_biological=0.5)

    is_hyp = observer_params.role == "pdd" and observer_params.provenance != "empirical_imported"
    sim_label = (
        "HYPOTHETICAL SIMULATION - NOT PATIENT DATA"
        if is_hyp
        else (
            "MODEL PREDICTION FROM IMPORTED PARAMETERS"
            if observer_params.provenance == "empirical_imported"
            else "COMPUTATIONAL BASELINE SIMULATION"
        )
    )

    metrics = SDTMetrics(
        condition_id=condition_id,
        condition_label=condition_label,
        observer_name=observer_params.name,
        observer_role=observer_params.role,
        task_mode=task_mode,
        n_trials=int(n_trials),
        accuracy=float(sdt["accuracy"]),
        hit_rate=float(sdt["hit_rate"]),
        false_alarm_rate=float(sdt["false_alarm_rate"]),
        d_prime=float(sdt["d_prime"]),
        criterion=float(sdt["criterion"]),
        mean_posterior_signal=float(bayes["mean_posterior_signal"]),
        mean_posterior_noise=float(bayes["mean_posterior_noise"]),
        is_hypothetical=is_hyp,
        simulation_label=sim_label,
    )

    arrays = {
        "dv_signal": dv_signal,
        "dv_noise": dv_noise,
        "posterior_signal": bayes["posterior_signal"],
        "posterior_noise": bayes["posterior_noise"],
        "trial_correct": sdt["trial_correct"],
    }
    return metrics, arrays


def bootstrap_observer_comparison(
    healthy_arrays: dict[str, np.ndarray],
    pdd_arrays: dict[str, np.ndarray],
    task_mode: str = "2afc",
    n_boot: int = 1000,
    seed: int = 42,
) -> dict[str, Any]:
    """Bootstrap 95% CIs and effect size comparing Healthy vs PDD observers on baseline condition."""
    rng = np.random.default_rng(seed)

    h_s = healthy_arrays["dv_signal"]
    h_n = healthy_arrays["dv_noise"]
    p_s = pdd_arrays["dv_signal"]
    p_n = pdd_arrays["dv_noise"]
    n_h = len(h_s)
    n_p = len(p_s)

    h_acc_b = np.empty(n_boot, dtype=np.float64)
    p_acc_b = np.empty(n_boot, dtype=np.float64)
    h_dp_b = np.empty(n_boot, dtype=np.float64)
    p_dp_b = np.empty(n_boot, dtype=np.float64)

    for b in range(n_boot):
        idx_h = rng.integers(0, n_h, size=n_h)
        idx_p = rng.integers(0, n_p, size=n_p)
        sdt_h = compute_sdt_metrics(h_s[idx_h], h_n[idx_h], task_mode=task_mode)
        sdt_p = compute_sdt_metrics(p_s[idx_p], p_n[idx_p], task_mode=task_mode)
        h_acc_b[b] = sdt_h["accuracy"]
        p_acc_b[b] = sdt_p["accuracy"]
        h_dp_b[b] = sdt_h["d_prime"]
        p_dp_b[b] = sdt_p["d_prime"]

    diff_acc_b = h_acc_b - p_acc_b
    diff_dp_b = h_dp_b - p_dp_b

    # Effect size (Cohen's d) on signal-vs-noise decision advantage (DV_signal - DV_noise)
    h_adv = h_s - h_n
    p_adv = p_s - p_n
    pooled_var = ((n_h - 1) * np.var(h_adv, ddof=1) + (n_p - 1) * np.var(p_adv, ddof=1)) / max(1, n_h + n_p - 2)
    cohens_d = float((np.mean(h_adv) - np.mean(p_adv)) / np.sqrt(max(1e-9, pooled_var)))

    # Empirical observed point estimates
    obs_h = compute_sdt_metrics(h_s, h_n, task_mode=task_mode)
    obs_p = compute_sdt_metrics(p_s, p_n, task_mode=task_mode)

    acc_diff = float(obs_h["accuracy"] - obs_p["accuracy"])
    dp_diff = float(obs_h["d_prime"] - obs_p["d_prime"])

    def _ci(arr: np.ndarray) -> list[float]:
        return [float(np.percentile(arr, 2.5)), float(np.percentile(arr, 97.5))]

    return {
        "n_bootstrap": int(n_boot),
        "healthy_accuracy": float(obs_h["accuracy"]),
        "healthy_accuracy_ci95": _ci(h_acc_b),
        "pdd_accuracy": float(obs_p["accuracy"]),
        "pdd_accuracy_ci95": _ci(p_acc_b),
        "accuracy_diff_healthy_minus_pdd": acc_diff,
        "accuracy_diff_ci95": _ci(diff_acc_b),
        "healthy_d_prime": float(obs_h["d_prime"]),
        "healthy_d_prime_ci95": _ci(h_dp_b),
        "pdd_d_prime": float(obs_p["d_prime"]),
        "pdd_d_prime_ci95": _ci(p_dp_b),
        "d_prime_diff_healthy_minus_pdd": dp_diff,
        "d_prime_diff_ci95": _ci(diff_dp_b),
        "cohens_d": cohens_d,
        "consistent_with_reduction_hypothesis": bool(acc_diff > 0.0 and dp_diff > 0.0),
    }


def run_manipulation_battery(
    trajectories: np.ndarray,
    fps: float,
    healthy_params: ObserverParameters,
    pdd_params: ObserverParameters,
    n_trials: int = 200,
    task_mode: str = "2afc",
    seed: int = 42,
) -> list[dict[str, Any]]:
    """Run Healthy and PDD observers across all controlled stimulus manipulations (Q6)."""
    template = extract_reference_template(trajectories, fps=fps)
    rows: list[dict[str, Any]] = []

    for idx, cond in enumerate(MANIPULATION_CONDITIONS):
        cid = cond["id"]
        clabel = cond["label"]
        manip_id = "duration_manipulation" if cid in ("short_duration", "long_duration") else cid
        cond_seed = seed + 50000 * (idx + 1)

        m_h, _ = simulate_condition(
            trajectories, fps, healthy_params, cid, clabel, manip_id, cond["params"],
            n_trials=n_trials, task_mode=task_mode, seed=cond_seed, template=template,
        )
        m_p, _ = simulate_condition(
            trajectories, fps, pdd_params, cid, clabel, manip_id, cond["params"],
            n_trials=n_trials, task_mode=task_mode, seed=cond_seed + 777, template=template,
        )
        rows.append(
            {
                "condition_id": cid,
                "condition_label": clabel,
                "healthy_accuracy": m_h.accuracy,
                "pdd_accuracy": m_p.accuracy,
                "accuracy_gap": m_h.accuracy - m_p.accuracy,
                "healthy_d_prime": m_h.d_prime,
                "pdd_d_prime": m_p.d_prime,
                "d_prime_gap": m_h.d_prime - m_p.d_prime,
                "healthy_hit_rate": m_h.hit_rate,
                "pdd_hit_rate": m_p.hit_rate,
                "healthy_fa_rate": m_h.false_alarm_rate,
                "pdd_fa_rate": m_p.false_alarm_rate,
            }
        )
    return rows


def run_psychometric_sweeps(
    trajectories: np.ndarray,
    fps: float,
    healthy_params: ObserverParameters,
    pdd_params: ObserverParameters,
    n_trials: int = 120,
    task_mode: str = "2afc",
    seed: int = 42,
) -> dict[str, Any]:
    """Run psychometric sweeps along spatial noise, point removal, and duration (Q7)."""
    template = extract_reference_template(trajectories, fps=fps)
    chance = 0.5 if task_mode == "2afc" else 0.5
    target = 0.75

    sweeps_spec = [
        {
            "key": "spatial_noise_px",
            "title": "Spatial Noise Level (px)",
            "unit": "px",
            "manip_id": "spatial_noise",
            "param_name": "noise_std_px",
            "levels": PSYCHOMETRIC_GRIDS["spatial_noise_px"],
            "direction": "decreasing",
        },
        {
            "key": "point_removal_fraction",
            "title": "Point Removal Proportion",
            "unit": "fraction",
            "manip_id": "point_removal",
            "param_name": "removal_fraction",
            "levels": PSYCHOMETRIC_GRIDS["point_removal_fraction"],
            "direction": "decreasing",
        },
        {
            "key": "duration_sec",
            "title": "Stimulus Duration (s)",
            "unit": "s",
            "manip_id": "duration_manipulation",
            "param_name": "duration_sec",
            "levels": PSYCHOMETRIC_GRIDS["duration_sec"],
            "direction": "increasing",
        },
    ]

    results: dict[str, Any] = {}
    for s_idx, spec in enumerate(sweeps_spec):
        h_acc: list[float] = []
        p_acc: list[float] = []
        for l_idx, val in enumerate(spec["levels"]):
            lvl_seed = seed + 900000 + s_idx * 10000 + l_idx * 100
            m_h, _ = simulate_condition(
                trajectories, fps, healthy_params,
                f"{spec['key']}_{l_idx}", f"{spec['key']}={val}",
                spec["manip_id"], {spec["param_name"]: val},
                n_trials=n_trials, task_mode=task_mode, seed=lvl_seed, template=template,
            )
            m_p, _ = simulate_condition(
                trajectories, fps, pdd_params,
                f"{spec['key']}_{l_idx}", f"{spec['key']}={val}",
                spec["manip_id"], {spec["param_name"]: val},
                n_trials=n_trials, task_mode=task_mode, seed=lvl_seed + 55, template=template,
            )
            h_acc.append(m_h.accuracy)
            p_acc.append(m_p.accuracy)

        fit_h = fit_psychometric_function(
            spec["levels"], h_acc, direction=spec["direction"], chance_level=chance, target_accuracy=target
        )
        fit_p = fit_psychometric_function(
            spec["levels"], p_acc, direction=spec["direction"], chance_level=chance, target_accuracy=target
        )
        shift = float(fit_p["threshold"] - fit_h["threshold"])
        results[spec["key"]] = {
            "title": spec["title"],
            "unit": spec["unit"],
            "direction": spec["direction"],
            "levels": spec["levels"],
            "healthy": fit_h,
            "pdd": fit_p,
            "healthy_threshold": float(fit_h["threshold"]),
            "pdd_threshold": float(fit_p["threshold"]),
            "threshold_shift_pdd_minus_healthy": shift,
        }

    return results


def run_parameter_sensitivity(
    trajectories: np.ndarray,
    fps: float,
    healthy_params: ObserverParameters,
    pdd_params: ObserverParameters,
    n_trials: int = 120,
    task_mode: str = "2afc",
    seed: int = 42,
) -> list[dict[str, Any]]:
    """Measure how much each observer parameter changes the Healthy-PDD gap (Q8).

    Evaluates each parameter by:
    1. Replacing that single PDD parameter with its Healthy baseline value (counterfactual rescue), AND
    2. Perturbing it from Healthy -> PDD individually while holding others at Healthy baseline (individual lesion).
    """
    template = extract_reference_template(trajectories, fps=fps)
    # Use a moderately challenging condition (spatial noise sigma=8px) where ceiling/floor effects don't mask sensitivity
    probe_manip = "spatial_noise"
    probe_params = {"noise_std_px": 8.0}

    m_h_base, _ = simulate_condition(
        trajectories, fps, healthy_params, "sens_h", "Healthy Baseline",
        probe_manip, probe_params, n_trials=n_trials, task_mode=task_mode, seed=seed + 3100, template=template,
    )
    m_p_base, _ = simulate_condition(
        trajectories, fps, pdd_params, "sens_p", "PDD Baseline",
        probe_manip, probe_params, n_trials=n_trials, task_mode=task_mode, seed=seed + 3101, template=template,
    )
    base_dp_gap = m_h_base.d_prime - m_p_base.d_prime
    base_acc_gap = m_h_base.accuracy - m_p_base.accuracy

    param_labels = {
        "sensory_noise": "Sensory Noise",
        "motion_sensitivity": "Motion Sensitivity",
        "temporal_integration": "Temporal Integration",
        "spatial_integration": "Spatial Integration",
        "attention": "Attentional Limitation",
        "decision_uncertainty": "Decision Uncertainty",
    }

    rows: list[dict[str, Any]] = []
    h_dict = asdict(healthy_params)
    p_dict = asdict(pdd_params)

    for idx, (pkey, plabel) in enumerate(param_labels.items()):
        # Individual lesion from Healthy -> PDD value
        lesion_dict = dict(h_dict)
        lesion_dict[pkey] = p_dict[pkey]
        lesion_dict["name"] = f"Healthy + {plabel} lesion"
        lesion_obs = ObserverParameters(**lesion_dict).clamp_and_validate()
        m_les, _ = simulate_condition(
            trajectories, fps, lesion_obs, f"les_{pkey}", plabel,
            probe_manip, probe_params, n_trials=n_trials, task_mode=task_mode, seed=seed + 3200 + idx, template=template,
        )
        lesion_dp_gap = m_h_base.d_prime - m_les.d_prime
        lesion_acc_gap = m_h_base.accuracy - m_les.accuracy

        # Rescue from PDD -> Healthy value
        rescue_dict = dict(p_dict)
        rescue_dict[pkey] = h_dict[pkey]
        rescue_dict["name"] = f"PDD + {plabel} rescue"
        rescue_obs = ObserverParameters(**rescue_dict).clamp_and_validate()
        m_res, _ = simulate_condition(
            trajectories, fps, rescue_obs, f"res_{pkey}", plabel,
            probe_manip, probe_params, n_trials=n_trials, task_mode=task_mode, seed=seed + 3300 + idx, template=template,
        )
        rescued_dp_gap = m_h_base.d_prime - m_res.d_prime
        gap_reduction_dp = base_dp_gap - rescued_dp_gap
        gap_reduction_acc = base_acc_gap - (m_h_base.accuracy - m_res.accuracy)

        combined_influence = abs(lesion_dp_gap) + abs(gap_reduction_dp)
        rows.append(
            {
                "parameter": pkey,
                "label": plabel,
                "healthy_value": float(h_dict[pkey]),
                "pdd_value": float(p_dict[pkey]),
                "individual_lesion_d_prime_gap": float(lesion_dp_gap),
                "individual_lesion_accuracy_gap": float(lesion_acc_gap),
                "rescue_d_prime_gap_reduction": float(gap_reduction_dp),
                "rescue_accuracy_gap_reduction": float(gap_reduction_acc),
                "sensitivity_score": float(combined_influence),
            }
        )

    rows.sort(key=lambda r: r["sensitivity_score"], reverse=True)
    return rows
