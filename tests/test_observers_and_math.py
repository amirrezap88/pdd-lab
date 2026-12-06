"""Stage 3 & 4 tests: SDT exact math, Bayesian log-space posterior, psychometric fit recovery, bootstrap CIs, and observer behavior."""

from __future__ import annotations

import math
import numpy as np
from scipy.stats import norm

from analysis.decision_model import (
    compute_sdt_metrics,
    compute_bayesian_posteriors,
    fit_psychometric_function,
)
from analysis.statistics import simulate_condition, bootstrap_observer_comparison
from config.defaults import HEALTHY_BASELINE_PARAMS, PDD_HYPOTHETICAL_PRESETS
from sample_data.generate_walker import synthesize_walker_trajectories


def test_sdt_analytical_validation():
    # Exact analytical check for yes/no mode:
    # 85 hits / 100 signal, 15 false alarms / 100 noise -> d' = Z(0.85) - Z(0.15)
    dv_s = np.concatenate([np.ones(85), -np.ones(15)])
    dv_n = np.concatenate([np.ones(15), -np.ones(85)])
    res = compute_sdt_metrics(dv_s, dv_n, task_mode="yes_no", criterion_threshold=0.0)
    expected_dp = float(norm.ppf(0.85) - norm.ppf(0.15))
    assert abs(res["hit_rate"] - 0.85) < 1e-6
    assert abs(res["false_alarm_rate"] - 0.15) < 1e-6
    assert abs(res["accuracy"] - 0.85) < 1e-6
    assert abs(res["d_prime"] - expected_dp) < 1e-5
    assert abs(res["criterion"]) < 1e-5

    # Extreme rates (100% hit, 0% FA) must remain finite via log-linear correction
    res_ext = compute_sdt_metrics(np.ones(50), -np.ones(50), task_mode="yes_no", criterion_threshold=0.0)
    assert math.isfinite(res_ext["d_prime"]) and res_ext["d_prime"] > 3.0


def test_bayesian_posterior_and_psychometric_recovery():
    rng = np.random.default_rng(7)
    dv_s = rng.normal(1.0, 0.2, size=500)
    dv_n = rng.normal(0.0, 0.2, size=500)
    bayes = compute_bayesian_posteriors(dv_s, dv_n, prior_biological=0.5)
    assert bayes["mean_posterior_signal"] > 0.95
    assert bayes["mean_posterior_noise"] < 0.05

    # Noiseless cumulative Gaussian recovery with known alpha=12.0, beta=4.0
    xs = np.array([0.0, 4.0, 8.0, 12.0, 16.0, 20.0, 24.0])
    # Decreasing: 0.5 + 0.5 * Phi((12 - x) / 4) -> at x=12, y=0.75
    ys = 0.5 + 0.5 * norm.cdf((12.0 - xs) / 4.0)
    fit = fit_psychometric_function(xs, ys, direction="decreasing", chance_level=0.5, target_accuracy=0.75)
    assert abs(fit["threshold"] - 12.0) < 0.35


def test_observer_reproducibility_and_bootstrap():
    walker, _ = synthesize_walker_trajectories(n_frames=60, fps=30.0, seed=42)
    h1, arr_h1 = simulate_condition(
        walker, 30.0, HEALTHY_BASELINE_PARAMS, "original", "Intact", "original", {},
        n_trials=80, task_mode="2afc", seed=42,
    )
    h2, arr_h2 = simulate_condition(
        walker, 30.0, HEALTHY_BASELINE_PARAMS, "original", "Intact", "original", {},
        n_trials=80, task_mode="2afc", seed=42,
    )
    assert h1.accuracy == h2.accuracy
    assert h1.d_prime == h2.d_prime
    np.testing.assert_array_equal(arr_h1["dv_signal"], arr_h2["dv_signal"])

    p_mod, arr_p = simulate_condition(
        walker, 30.0, PDD_HYPOTHETICAL_PRESETS["moderate"], "original", "Intact", "original", {},
        n_trials=80, task_mode="2afc", seed=42,
    )
    assert h1.accuracy >= p_mod.accuracy
    boot = bootstrap_observer_comparison(arr_h1, arr_p, task_mode="2afc", n_boot=200, seed=42)
    assert boot["accuracy_diff_ci95"][0] <= boot["accuracy_diff_healthy_minus_pdd"] <= boot["accuracy_diff_ci95"][1]
