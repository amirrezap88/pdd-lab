"""Stage 2 tests: analytical kinematics verification and stimulus manipulation reproducibility."""

from __future__ import annotations

import numpy as np

from sample_data.generate_walker import synthesize_walker_trajectories
from analysis.kinematics import compute_kinematics
from stimuli.manipulations import apply_manipulation


def test_kinematics_on_walker_and_analytical_motion():
    # Analytical constant velocity + rigid separation test
    t_len = 60
    fps = 30.0
    t = np.arange(t_len) / fps
    traj = np.zeros((t_len, 4, 2), dtype=np.float64)
    # Four points moving right at exact 60 px/s in a rigid square of side 40 px
    offsets = [(0, 0), (40, 0), (0, 40), (40, 40)]
    for j, (ox, oy) in enumerate(offsets):
        traj[:, j, 0] = 50.0 + 60.0 * t + ox
        traj[:, j, 1] = 100.0 + oy

    props, _ = compute_kinematics(traj, fps=fps)
    assert abs(props.mean_speed_px_s - 60.0) < 1e-3
    assert props.mean_accel_px_s2 < 1e-3
    assert props.joint_distance_cv < 1e-5
    assert props.motion_coherence > 0.95

    # Synthetic 13-point walker gait periodicity (~1.0 Hz)
    walker, _ = synthesize_walker_trajectories(n_frames=90, fps=30.0, gait_freq_hz=1.0, seed=42)
    w_props, _ = compute_kinematics(walker, fps=30.0)
    assert 0.8 <= w_props.gait_frequency_hz <= 1.25
    assert w_props.gait_periodicity_strength > 0.45


def test_stimulus_manipulations_invariants_and_reproducibility():
    walker, _ = synthesize_walker_trajectories(n_frames=90, fps=30.0, seed=42)
    orig_copy = walker.copy()

    # Spatial scramble preserves local point speeds while disrupting global spatial structure
    scr1, _ = apply_manipulation(walker, "spatial_scramble", {"scramble_scale": 1.0}, fps=30.0, seed=123)
    scr2, _ = apply_manipulation(walker, "spatial_scramble", {"scramble_scale": 1.0}, fps=30.0, seed=123)
    np.testing.assert_array_equal(scr1, scr2)
    np.testing.assert_array_equal(walker, orig_copy)  # original never mutated

    p_orig, _ = compute_kinematics(walker, fps=30.0)
    p_scr, _ = compute_kinematics(scr1, fps=30.0)
    assert abs(p_orig.mean_speed_px_s - p_scr.mean_speed_px_s) < 1e-4

    # Temporal scramble disrupts temporal coherence/periodicity
    t_scr, _ = apply_manipulation(walker, "temporal_scramble", {"mode": "frame_shuffle"}, fps=30.0, seed=123)
    p_tscr, _ = compute_kinematics(t_scr, fps=30.0)
    assert p_tscr.gait_periodicity_strength < p_orig.gait_periodicity_strength

    # Point removal reduces point count as requested
    rem, _ = apply_manipulation(walker, "point_removal", {"removal_fraction": 0.4}, fps=30.0, seed=123)
    assert rem.shape[1] == 8  # round(13 * 0.6) = 8

    # Duration manipulation changes frame count
    short_s, _ = apply_manipulation(walker, "short_duration", {"duration_sec": 0.5}, fps=30.0, seed=123)
    assert short_s.shape[0] == 15
