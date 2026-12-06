"""Parameterized computational observer for point-light biological motion perception.

Both Healthy and PDD observers use the exact same mechanistic architecture, differing only
in their parameter vectors. PDD parameter presets are HYPOTHETICAL computational
assumptions and never represent clinical patient data unless empirical parameters are supplied.
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any
import numpy as np
import pandas as pd

from analysis.kinematics import _fill_nans_linear
from data.schemas import ObserverParameters


def _spatial_occupancy_hist(norm_rel: np.ndarray) -> np.ndarray:
    """Compute normalized 6x4 2D spatial density over [-2.2, 2.2] x [-2.2, 2.2] (permutation-invariant)."""
    # norm_rel shape: (T, N, 2)
    flat_x = np.clip((norm_rel[:, :, 0].ravel() + 2.2) / 4.4, 0.0, 0.9999)
    flat_y = np.clip((norm_rel[:, :, 1].ravel() + 2.2) / 4.4, 0.0, 0.9999)
    ix = (flat_x * 4.0).astype(np.int64)
    iy = (flat_y * 6.0).astype(np.int64)
    bins = iy * 4 + ix
    hist = np.bincount(bins, minlength=24).astype(np.float64)
    return hist / (float(np.sum(hist)) + 1e-9)


def _nearest_neighbor_rigidity(pair_dists: np.ndarray) -> float:
    """Measure bone-length stability using each point's 2 closest dynamic neighbors."""
    t_len, n_pts, _ = pair_dists.shape
    if n_pts < 3:
        return 0.5
    mean_d = np.mean(pair_dists, axis=0)
    std_d = np.std(pair_dists, axis=0)
    np.fill_diagonal(mean_d, np.inf)
    k = min(2, n_pts - 1)
    nn_idx = np.argpartition(mean_d, k - 1, axis=1)[:, :k]
    rows = np.arange(n_pts)[:, None]
    nn_mean = mean_d[rows, nn_idx]
    nn_std = std_d[rows, nn_idx]
    nn_cv = float(np.mean(nn_std / (nn_mean + 1e-6)))
    return float(np.exp(-4.0 * max(0.0, nn_cv - 0.07)))


def extract_reference_template(ref_traj: np.ndarray, fps: float = 30.0) -> dict[str, Any]:
    """Compute canonical spatiotemporal structural template from the intact input stimulus."""
    clean = _fill_nans_linear(ref_traj)
    t_len, n_pts, _ = clean.shape
    com = np.mean(clean, axis=1, keepdims=True)
    rel = clean - com
    rms_scale = float(np.sqrt(np.mean(np.sum(rel * rel, axis=2)))) + 1e-6
    norm_rel = rel / rms_scale

    diff = norm_rel[:, :, None, :] - norm_rel[:, None, :, :]
    pair_dists = np.sqrt(np.sum(diff * diff, axis=3))
    pair_dist_mean = np.mean(pair_dists, axis=0)

    triu = np.triu_indices(n_pts, k=1)
    vals = pair_dist_mean[triu]
    bin_idx = np.clip(np.floor(vals / 0.35).astype(np.int64), 0, 9)
    sorted_dist_hist = np.bincount(bin_idx, minlength=10).astype(np.float64)
    sorted_dist_hist /= float(np.sum(sorted_dist_hist)) + 1e-9

    occ_hist = _spatial_occupancy_hist(norm_rel)
    nn_rigidity = _nearest_neighbor_rigidity(pair_dists)

    # Canonical uprightness (vertical vs horizontal spread)
    y_std = float(np.std(norm_rel[:, :, 1]))
    x_std = float(np.std(norm_rel[:, :, 0])) + 1e-6
    upright_ratio = y_std / x_std

    # Canonical sorted pairwise distance signature (quantile vector)
    dist_quantiles = np.quantile(vals, [0.1, 0.25, 0.5, 0.75, 0.9]) if vals.size else np.zeros(5)

    return {
        "n_points": int(n_pts),
        "n_frames": int(t_len),
        "fps": float(fps),
        "rms_scale": rms_scale,
        "pair_dist_mean": pair_dist_mean,
        "sorted_dist_hist": sorted_dist_hist,
        "occ_hist": occ_hist,
        "nn_rigidity": nn_rigidity,
        "upright_ratio": upright_ratio,
        "dist_quantiles": dist_quantiles,
    }


def compute_stimulus_cues(
    traj: np.ndarray,
    template: dict[str, Any],
    fps: float,
    observer: ObserverParameters,
    rng: np.random.Generator,
) -> dict[str, float]:
    """Extract noisy perceptual cues from a single stimulus presentation for a given observer."""
    clean = _fill_nans_linear(traj)
    t_len, n_pts, _ = clean.shape
    ref_n = max(1, int(template["n_points"]))
    rms = float(template["rms_scale"])

    # 1. Attention: probabilistic selection of points attended on this trial
    if n_pts > 2 and observer.attention < 0.999:
        keep_prob = float(np.clip(observer.attention, 0.12, 1.0))
        mask = rng.random(n_pts) < keep_prob
        n_keep = int(np.sum(mask))
        if n_keep < 2:
            idx = rng.choice(n_pts, size=min(2, n_pts), replace=False)
            attended = clean[:, idx, :]
        else:
            attended = clean[:, mask, :]
    else:
        attended = clean

    n_att = attended.shape[1]
    point_coverage = float(np.clip(n_att / float(ref_n), 0.05, 1.0))

    # 2. Internal sensory encoding noise (isotropic Gaussian jitter proportional to sensory_noise)
    noise_sigma_px = observer.sensory_noise * 0.11 * rms
    noisy = attended + rng.normal(0.0, noise_sigma_px, size=attended.shape)

    # 3. Local motion cue (velocity smoothness & rhythmic energy)
    dt = 1.0 / max(1e-6, float(fps))
    if t_len >= 2:
        vel = (noisy[1:] - noisy[:-1]) / dt
        speed = np.sqrt(np.sum(vel * vel, axis=2))
        unit_vel = vel / (speed[:, :, None] + 1e-6)
        if t_len >= 3:
            dir_cos = np.sum(unit_vel[1:] * unit_vel[:-1], axis=2)
            smoothness = float(np.clip(np.mean((dir_cos + 1.0) * 0.5), 0.0, 1.0))
        else:
            smoothness = 0.5
        mean_speed_norm = float(np.mean(speed)) / (rms + 1e-6)
        speed_stability = float(np.exp(-0.30 * abs(mean_speed_norm - 1.1)))
    else:
        smoothness = 0.5
        speed_stability = 0.5

    motion_cue = float(
        np.clip((0.72 * smoothness + 0.28 * speed_stability) * observer.motion_sensitivity, 0.0, 1.5)
    )

    # 4. Spatial integration cue (2D posture occupancy + nearest-neighbor bone rigidity + pairwise structure)
    com = np.mean(noisy, axis=1, keepdims=True)
    rel = noisy - com
    cur_rms = float(np.sqrt(np.mean(np.sum(rel * rel, axis=2)))) + 1e-6
    norm_rel = rel / cur_rms

    # 2D spatial density similarity (strongly distinguishes coherent human form from uniform spatial scramble)
    cur_occ = _spatial_occupancy_hist(norm_rel)
    occ_sim = 1.0 - 0.5 * float(np.sum(np.abs(cur_occ - template["occ_hist"])))

    if n_att >= 2:
        diff = norm_rel[:, :, None, :] - norm_rel[:, None, :, :]
        pair_dists = np.sqrt(np.sum(diff * diff, axis=3))
        pair_mean = np.mean(pair_dists, axis=0)
        triu = np.triu_indices(n_att, k=1)
        pm_vals = pair_mean[triu]

        bin_idx = np.clip(np.floor(pm_vals / 0.35).astype(np.int64), 0, 9)
        hist = np.bincount(bin_idx, minlength=10).astype(np.float64)
        hist /= float(np.sum(hist)) + 1e-9
        hist_sim = 1.0 - 0.5 * float(np.sum(np.abs(hist - template["sorted_dist_hist"])))

        # Bone-length rigidity via 2-nearest neighbors (breaks under both spatial scramble and spatial noise!)
        nn_rig = _nearest_neighbor_rigidity(pair_dists)

        # Pairwise distance quantiles match
        q_cur = np.quantile(pm_vals, [0.1, 0.25, 0.5, 0.75, 0.9])
        q_sim = float(np.exp(-1.8 * np.mean(np.abs(q_cur - template["dist_quantiles"]))))
    else:
        hist_sim = 0.0
        nn_rig = 0.0
        q_sim = 0.0

    scale_ratio = cur_rms / rms
    scale_consistency = float(np.exp(-1.5 * abs(np.log(max(0.2, min(5.0, scale_ratio))))))

    spatial_raw = (
        0.42 * occ_sim
        + 0.28 * nn_rig
        + 0.18 * q_sim
        + 0.12 * hist_sim
    ) * (0.65 + 0.35 * scale_consistency)
    # 5. Temporal integration & gait periodicity cue
    dur_sec = float((t_len - 1) * dt)
    eff_tau = max(0.14, 0.34 / max(0.18, observer.temporal_integration))
    dur_factor = float(1.0 - np.exp(-dur_sec / eff_tau))

    # Form-from-motion spatial integration also requires temporal accumulation across frames
    spatial_cue = float(
        spatial_raw
        * observer.spatial_integration
        * (point_coverage ** 0.48)
        * (0.35 + 0.65 * dur_factor)
    )

    if t_len >= 6:
        signals = norm_rel.reshape(t_len, n_att * 2)
        signals = signals - np.mean(signals, axis=0, keepdims=True)
        total_var = float(np.sum(signals * signals))
        if total_var > 1e-9:
            win = np.hanning(t_len)[:, None]
            freqs = np.fft.rfftfreq(t_len, d=dt)
            power = np.mean(np.abs(np.fft.rfft(signals * win, axis=0)) ** 2, axis=1)
            pos_mask = freqs > 0.0
            band_mask = (freqs >= 0.4) & (freqs <= 4.0)
            pos_sum = float(np.sum(power[pos_mask]))
            if np.any(band_mask) and pos_sum > 1e-12:
                periodicity = float(np.clip(np.max(power[band_mask]) / pos_sum * 2.1, 0.0, 1.0))
            else:
                periodicity = 0.2
        else:
            periodicity = 0.15
    else:
        periodicity = 0.15

    temporal_cue = float(
        (0.55 * periodicity + 0.45 * smoothness) * observer.temporal_integration * dur_factor
    )

    return {
        "motion_cue": motion_cue,
        "spatial_cue": spatial_cue,
        "temporal_cue": temporal_cue,
        "point_coverage": point_coverage,
        "dur_factor": dur_factor,
    }


class BiologicalMotionObserver:
    """Shared computational observer turning trajectory cues into noisy internal decision variables."""

    def __init__(self, params: ObserverParameters):
        self.params = params.clamp_and_validate()

    def evaluate_stimulus(
        self,
        traj: np.ndarray,
        template: dict[str, Any],
        fps: float,
        rng: np.random.Generator,
    ) -> float:
        """Compute scalar noisy internal decision variable DV for one stimulus presentation."""
        cues = compute_stimulus_cues(traj, template, fps, self.params, rng)
        internal_signal = (
            0.76 * cues["spatial_cue"]
            + 0.16 * cues["temporal_cue"]
            + 0.08 * cues["motion_cue"]
        )
        decision_noise = float(rng.normal(0.0, self.params.decision_uncertainty * 0.11))
        return float(internal_signal + decision_noise)


def load_observer_params_from_file(path: str | Path) -> ObserverParameters:
    """Load observer parameters from a user-provided JSON or CSV file.

    Marks provenance as 'empirical_imported' so the UI/report tracks parameter origin.
    """
    p = Path(path)
    if not p.exists():
        raise FileNotFoundError(f"Observer parameter file not found: {p}")

    if p.suffix.lower() == ".json":
        raw = json.loads(p.read_text(encoding="utf-8"))
    elif p.suffix.lower() == ".csv":
        df = pd.read_csv(p)
        if df.empty:
            raise ValueError("Observer parameter CSV is empty.")
        if "parameter" in df.columns and "value" in df.columns:
            raw = dict(zip(df["parameter"].astype(str), df["value"]))
        else:
            raw = df.iloc[0].to_dict()
    else:
        raise ValueError("Observer parameter file must be .json or .csv")

    required_fields = [
        "sensory_noise",
        "motion_sensitivity",
        "temporal_integration",
        "spatial_integration",
        "attention",
        "decision_uncertainty",
    ]
    missing = [f for f in required_fields if f not in raw]
    if missing:
        raise ValueError(f"Observer parameter file missing required fields: {missing}")

    return ObserverParameters(
        name=str(raw.get("name", f"Imported Observer ({p.name})")),
        role="pdd" if str(raw.get("role", "pdd")).lower() == "pdd" else "healthy",
        provenance="empirical_imported",
        provenance_note=str(
            raw.get("provenance_note", f"User-supplied parameters loaded from {p.name}.")
        ),
        sensory_noise=float(raw["sensory_noise"]),
        motion_sensitivity=float(raw["motion_sensitivity"]),
        temporal_integration=float(raw["temporal_integration"]),
        spatial_integration=float(raw["spatial_integration"]),
        attention=float(raw["attention"]),
        decision_uncertainty=float(raw["decision_uncertainty"]),
    ).clamp_and_validate()
