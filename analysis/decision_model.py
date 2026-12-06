"""Bayesian decision model, Signal Detection Theory (SDT), and psychometric function fitting."""

from __future__ import annotations

import math
from typing import Any
import numpy as np
from scipy.optimize import curve_fit
from scipy.special import erf, logit, expit
from scipy.stats import norm


def compute_sdt_metrics(
    dv_signal: np.ndarray,
    dv_noise: np.ndarray,
    task_mode: str = "2afc",
    criterion_threshold: float | None = None,
) -> dict[str, Any]:
    """Compute numerically stable SDT metrics (accuracy, hit rate, FA rate, d', criterion).

    Uses Hautus (1995) log-linear correction (0.5 / (N + 1)) whenever hit or FA rate is 0 or 1
    and clips z-scores safely.
    For 2AFC, evaluates counterbalanced paired trials (Signal vs Noise) and applies standard
    1 / sqrt(2) scaling for d'.
    """
    dv_s = np.asarray(dv_signal, dtype=np.float64)
    dv_n = np.asarray(dv_noise, dtype=np.float64)
    n_s = len(dv_s)
    n_n = len(dv_n)
    if n_s == 0 or n_n == 0:
        raise ValueError("Need non-empty signal and noise decision variable arrays.")

    if task_mode == "2afc":
        n_pairs = min(n_s, n_n)
        s_vals = dv_s[:n_pairs]
        n_vals = dv_n[:n_pairs]
        # Counterbalanced 2AFC: half Signal-in-Interval-1, half Signal-in-Interval-2
        half = n_pairs // 2
        if half == 0:
            half = n_pairs
            hits_raw = int(np.sum(s_vals > n_vals))
            fas_raw = int(np.sum(n_vals > s_vals))
            n1 = n_pairs
            n2 = n_pairs
        else:
            # Interval 1 contains Signal: "Respond Interval 1" when s > n -> Hit
            hits_raw = int(np.sum(s_vals[:half] > n_vals[:half]))
            n1 = half
            # Interval 1 contains Noise: "Respond Interval 1" when n > s -> False Alarm
            fas_raw = int(np.sum(n_vals[half:] > s_vals[half:]))
            n2 = n_pairs - half

        # Overall 2AFC forced-choice accuracy across all pairs
        correct_flags = (s_vals > n_vals).astype(np.float64)
        ties = s_vals == n_vals
        correct_flags[ties] = 0.5
        accuracy = float(np.mean(correct_flags))

        hit_rate_raw = hits_raw / max(1, n1)
        fa_rate_raw = fas_raw / max(1, n2)

        # Hautus log-linear correction if 0 or 1 (or always if extreme)
        h_adj = (hits_raw + 0.5) / (n1 + 1.0) if (hit_rate_raw <= 0.0 or hit_rate_raw >= 1.0) else hit_rate_raw
        f_adj = (fas_raw + 0.5) / (n2 + 1.0) if (fa_rate_raw <= 0.0 or fa_rate_raw >= 1.0) else fa_rate_raw

        h_adj = float(np.clip(h_adj, 1e-6, 1.0 - 1e-6))
        f_adj = float(np.clip(f_adj, 1e-6, 1.0 - 1e-6))

        z_h = float(norm.ppf(h_adj))
        z_f = float(norm.ppf(f_adj))
        d_prime = float((z_h - z_f) / math.sqrt(2.0))
        criterion = float(-0.5 * (z_h + z_f))
        hit_rate = float(hit_rate_raw)
        fa_rate = float(fa_rate_raw)
        trial_correct = correct_flags
    else:
        # Yes/No detection task
        if criterion_threshold is None:
            criterion_threshold = 0.5 * (float(np.mean(dv_s)) + float(np.mean(dv_n)))
        hits_flags = (dv_s >= criterion_threshold).astype(np.float64)
        fas_flags = (dv_n >= criterion_threshold).astype(np.float64)
        hits_raw = int(np.sum(hits_flags))
        fas_raw = int(np.sum(fas_flags))

        hit_rate_raw = hits_raw / n_s
        fa_rate_raw = fas_raw / n_n
        accuracy = float(0.5 * (hit_rate_raw + (1.0 - fa_rate_raw)))

        h_adj = (hits_raw + 0.5) / (n_s + 1.0) if (hit_rate_raw <= 0.0 or hit_rate_raw >= 1.0) else hit_rate_raw
        f_adj = (fas_raw + 0.5) / (n_n + 1.0) if (fa_rate_raw <= 0.0 or fa_rate_raw >= 1.0) else fa_rate_raw

        h_adj = float(np.clip(h_adj, 1e-6, 1.0 - 1e-6))
        f_adj = float(np.clip(f_adj, 1e-6, 1.0 - 1e-6))

        z_h = float(norm.ppf(h_adj))
        z_f = float(norm.ppf(f_adj))
        d_prime = float(z_h - z_f)
        criterion = float(-0.5 * (z_h + z_f))
        hit_rate = float(hit_rate_raw)
        fa_rate = float(fa_rate_raw)
        trial_correct = 0.5 * (hits_flags + (1.0 - fas_flags[: len(hits_flags)]))

    return {
        "accuracy": accuracy,
        "hit_rate": hit_rate,
        "false_alarm_rate": fa_rate,
        "d_prime": d_prime,
        "criterion": criterion,
        "trial_correct": trial_correct,
    }


def compute_bayesian_posteriors(
    dv_signal: np.ndarray,
    dv_noise: np.ndarray,
    prior_biological: float = 0.5,
) -> dict[str, Any]:
    """Compute numerically stable log-space Bayesian posterior P(biological_motion | DV)."""
    dv_s = np.asarray(dv_signal, dtype=np.float64)
    dv_n = np.asarray(dv_noise, dtype=np.float64)

    mu_s = float(np.mean(dv_s))
    mu_n = float(np.mean(dv_n))
    sd_s = max(1e-3, float(np.std(dv_s, ddof=1)) if len(dv_s) > 1 else 0.05)
    sd_n = max(1e-3, float(np.std(dv_n, ddof=1)) if len(dv_n) > 1 else 0.05)

    p0 = float(np.clip(prior_biological, 1e-6, 1.0 - 1e-6))
    log_prior_odds = float(logit(p0))

    def _log_pdf(x: np.ndarray, mu: float, sd: float) -> np.ndarray:
        return -0.5 * ((x - mu) / sd) ** 2 - math.log(sd * math.sqrt(2.0 * math.pi))

    llr_s = _log_pdf(dv_s, mu_s, sd_s) - _log_pdf(dv_s, mu_n, sd_n)
    llr_n = _log_pdf(dv_n, mu_s, sd_s) - _log_pdf(dv_n, mu_n, sd_n)

    post_s = expit(np.clip(llr_s + log_prior_odds, -30.0, 30.0))
    post_n = expit(np.clip(llr_n + log_prior_odds, -30.0, 30.0))

    return {
        "posterior_signal": post_s,
        "posterior_noise": post_n,
        "mean_posterior_signal": float(np.mean(post_s)),
        "mean_posterior_noise": float(np.mean(post_n)),
        "mu_signal": mu_s,
        "mu_noise": mu_n,
        "sd_signal": sd_s,
        "sd_noise": sd_n,
    }


def _cum_gaussian_increasing(x: np.ndarray, alpha: float, beta: float, gamma: float, lam: float) -> np.ndarray:
    z = (x - alpha) / np.maximum(beta, 1e-6)
    return gamma + (1.0 - gamma - lam) * 0.5 * (1.0 + erf(z / math.sqrt(2.0)))


def _cum_gaussian_decreasing(x: np.ndarray, alpha: float, beta: float, gamma: float, lam: float) -> np.ndarray:
    z = (alpha - x) / np.maximum(beta, 1e-6)
    return gamma + (1.0 - gamma - lam) * 0.5 * (1.0 + erf(z / math.sqrt(2.0)))


def fit_psychometric_function(
    x_levels: np.ndarray | list[float],
    y_accuracy: np.ndarray | list[float],
    direction: str = "decreasing",
    chance_level: float = 0.5,
    target_accuracy: float = 0.75,
) -> dict[str, Any]:
    """Fit cumulative Gaussian psychometric curve and extract detection threshold.

    direction:
      - "decreasing": accuracy drops as x increases (e.g., spatial noise, point removal)
      - "increasing": accuracy rises as x increases (e.g., stimulus duration)
    """
    x = np.asarray(x_levels, dtype=np.float64)
    y = np.asarray(y_accuracy, dtype=np.float64)
    order = np.argsort(x)
    x = x[order]
    y = np.clip(y[order], 0.0, 1.0)

    x_min, x_max = float(np.min(x)), float(np.max(x))
    x_span = max(1e-4, x_max - x_min)
    x_dense = np.linspace(x_min, x_max, 120)

    def _model(xv: np.ndarray, alpha: float, beta: float, lam: float) -> np.ndarray:
        if direction == "increasing":
            return _cum_gaussian_increasing(xv, alpha, beta, chance_level, lam)
        return _cum_gaussian_decreasing(xv, alpha, beta, chance_level, lam)

    p0 = [float(np.median(x)), 0.25 * x_span, 0.02]
    bounds = (
        [x_min - 0.5 * x_span, 1e-4 * x_span, 0.0],
        [x_max + 0.5 * x_span, 3.0 * x_span, 0.12],
    )

    try:
        popt, _ = curve_fit(_model, x, y, p0=p0, bounds=bounds, maxfev=5000)
        alpha, beta, lam = float(popt[0]), float(popt[1]), float(popt[2])
        y_dense = _model(x_dense, alpha, beta, lam)
        # Solve _model(threshold) == target_accuracy analytically
        denom = max(1e-6, 1.0 - chance_level - lam)
        p_norm = float(np.clip((target_accuracy - chance_level) / denom, 1e-4, 1.0 - 1e-4))
        z_target = float(norm.ppf(p_norm))
        if direction == "increasing":
            threshold = alpha + beta * z_target
        else:
            threshold = alpha - beta * z_target
        fit_ok = True
    except Exception:
        alpha = float(np.median(x))
        beta = 0.25 * x_span
        lam = 0.02
        y_dense = np.interp(x_dense, x, y)
        # Fallback crossing interpolation
        if direction == "increasing":
            idx = np.where(y_dense >= target_accuracy)[0]
            threshold = float(x_dense[idx[0]]) if len(idx) > 0 else x_max
        else:
            idx = np.where(y_dense <= target_accuracy)[0]
            threshold = float(x_dense[idx[0]]) if len(idx) > 0 else x_max
        fit_ok = False

    # Clamp threshold summary cleanly into extended domain if curve never reaches target
    y_at_min = float(y_dense[0])
    y_at_max = float(y_dense[-1])
    if direction == "decreasing" and y_at_min < target_accuracy:
        reached = False
        threshold = x_min
    elif direction == "increasing" and y_at_max < target_accuracy:
        reached = False
        threshold = x_max
    else:
        reached = True
        threshold = float(np.clip(threshold, x_min, x_max))

    return {
        "x_levels": x.tolist(),
        "y_observed": y.tolist(),
        "x_curve": x_dense.tolist(),
        "y_curve": np.clip(y_dense, 0.0, 1.0).tolist(),
        "alpha": alpha,
        "beta": beta,
        "lapse": lam,
        "threshold": threshold,
        "target_accuracy": target_accuracy,
        "threshold_reached": reached,
        "fit_converged": fit_ok,
    }
