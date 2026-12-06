"""Controlled biological-motion stimulus transformations.

Every function treats the input trajectory array as immutable (never overwrites originals)
and guarantees exact reproducibility from (trajectories, params, seed).
"""

from __future__ import annotations

from typing import Any
import numpy as np

from analysis.kinematics import _fill_nans_linear


def apply_manipulation(
    trajectories: np.ndarray,
    manipulation_id: str,
    params: dict[str, Any] | None = None,
    fps: float = 30.0,
    seed: int = 42,
) -> tuple[np.ndarray, float]:
    """Apply a named stimulus manipulation and return (new_trajectories, effective_fps)."""
    params = params or {}
    base = _fill_nans_linear(trajectories)
    rng = np.random.default_rng(seed)
    t_len, n_pts, _ = base.shape

    if manipulation_id in ("original", "intact"):
        return base.copy(), float(fps)

    if manipulation_id == "spatial_scramble":
        # Classic Cutting/Bertenthal spatial scramble:
        # Preserve each dot's local motion path (x(t) - mean_x, y(t) - mean_y),
        # but randomize each dot's anchor center within the walker's spatial envelope.
        scale = float(params.get("scramble_scale", 1.0))
        means = np.mean(base, axis=0, keepdims=True)  # (1, N, 2)
        local_motion = base - means

        global_center = np.mean(means, axis=1, keepdims=True)  # (1, 1, 2)
        x_span = max(40.0, float(np.max(base[:, :, 0]) - np.min(base[:, :, 0]))) * scale
        y_span = max(80.0, float(np.max(base[:, :, 1]) - np.min(base[:, :, 1]))) * scale

        new_anchors = np.empty_like(means)
        new_anchors[0, :, 0] = rng.uniform(
            global_center[0, 0, 0] - 0.5 * x_span,
            global_center[0, 0, 0] + 0.5 * x_span,
            size=n_pts,
        )
        new_anchors[0, :, 1] = rng.uniform(
            global_center[0, 0, 1] - 0.5 * y_span,
            global_center[0, 0, 1] + 0.5 * y_span,
            size=n_pts,
        )
        return local_motion + new_anchors, float(fps)

    if manipulation_id == "temporal_scramble":
        mode = str(params.get("mode", "frame_shuffle"))
        if mode == "phase_scramble":
            # Randomize temporal phase independently per point (destroys inter-joint coordination)
            out = np.empty_like(base)
            for j in range(n_pts):
                shift = int(rng.integers(0, max(1, t_len)))
                out[:, j, :] = np.roll(base[:, j, :], shift=shift, axis=0)
            return out, float(fps)
        # Default: frame_shuffle destroys temporal smoothness and gait periodicity
        perm = rng.permutation(t_len)
        return base[perm].copy(), float(fps)

    if manipulation_id == "spatial_noise":
        noise_std_px = float(params.get("noise_std_px", 10.0))
        jitter = rng.normal(0.0, noise_std_px, size=base.shape)
        return base + jitter, float(fps)

    if manipulation_id == "temporal_noise":
        # Perturb temporal sampling index per point & frame (jittered temporal alignment)
        jitter_strength = float(params.get("temporal_jitter", 0.40))
        out = np.empty_like(base)
        t_grid = np.arange(t_len, dtype=np.float64)
        max_shift_frames = max(1.0, jitter_strength * 0.25 * fps)
        for j in range(n_pts):
            # Smoothly varying + per-frame temporal phase jitter
            offsets = rng.normal(0.0, max_shift_frames, size=t_len)
            sample_t = np.clip(t_grid + offsets, 0.0, float(t_len - 1))
            out[:, j, 0] = np.interp(sample_t, t_grid, base[:, j, 0])
            out[:, j, 1] = np.interp(sample_t, t_grid, base[:, j, 1])
        return out, float(fps)

    if manipulation_id in ("point_removal", "random_point_removal"):
        frac = float(np.clip(params.get("removal_fraction", 0.4), 0.0, 0.92))
        n_keep = max(2, int(round(n_pts * (1.0 - frac))))
        keep_idx = np.sort(rng.choice(n_pts, size=n_keep, replace=False))
        return base[:, keep_idx, :].copy(), float(fps)

    if manipulation_id == "speed_change":
        speed_factor = float(np.clip(params.get("speed_factor", 2.0), 0.2, 5.0))
        # Resample trajectory along original sequence at rate speed_factor, keeping same duration
        t_orig = np.arange(t_len, dtype=np.float64)
        sample_t = (t_orig * speed_factor) % max(1.0, float(t_len - 1))
        out = np.empty_like(base)
        for j in range(n_pts):
            out[:, j, 0] = np.interp(sample_t, t_orig, base[:, j, 0])
            out[:, j, 1] = np.interp(sample_t, t_orig, base[:, j, 1])
        return out, float(fps)

    if manipulation_id in ("duration_manipulation", "short_duration", "long_duration"):
        target_dur = float(params.get("duration_sec", 0.5 if manipulation_id == "short_duration" else 2.5))
        target_frames = max(4, int(round(target_dur * fps)))
        if target_frames <= t_len:
            start = int(rng.integers(0, max(1, t_len - target_frames + 1))) if params.get("random_window", False) else 0
            return base[start : start + target_frames].copy(), float(fps)
        # Cyclically tile/repeat to reach longer duration cleanly
        idx = np.arange(target_frames) % t_len
        return base[idx].copy(), float(fps)

    raise ValueError(f"Unknown manipulation_id: {manipulation_id}")
