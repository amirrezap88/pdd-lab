"""Stage 1 tests: synthetic 13-point walker, CV point extraction, Hungarian tracking vs ground truth, CSV I/O."""

from __future__ import annotations

from pathlib import Path
import numpy as np
import pandas as pd
from scipy.optimize import linear_sum_assignment

from sample_data.generate_walker import (
    synthesize_walker_trajectories,
    generate_sample_walker_assets,
)
from preprocessing.video_io import load_video_frames, load_coordinate_csv, save_trajectories_csv
from preprocessing.point_tracker import process_video_to_trajectories, evaluate_tracking_quality


def test_synthetic_walker_generation_and_tracking_accuracy(tmp_path: Path):
    assets = generate_sample_walker_assets(output_dir=tmp_path, seed=42, n_frames=60, fps=30.0)
    assert assets["video"].exists()
    assert assets["ground_truth_csv"].exists()

    frames, meta = load_video_frames(assets["video"])
    assert meta["n_frames"] == 60
    assert meta["width"] == 480 and meta["height"] == 480

    tracked, quality = process_video_to_trajectories(frames, meta)
    assert quality.is_valid_pld
    assert tracked.shape[0] == 60
    # Expect ~13 points tracked (some brief limb crossings may split/merge at most 1-2)
    assert 10 <= quality.n_points_tracked <= 15
    assert quality.mean_track_completeness >= 0.85

    # Compare tracked points frame-by-frame against ground truth via optimal matching
    gt_coords, _ = synthesize_walker_trajectories(n_frames=60, fps=30.0, seed=42)
    frame_errors = []
    for f in range(60):
        tr_pts = tracked[f]
        tr_pts = tr_pts[np.isfinite(tr_pts[:, 0])]
        gt_pts = gt_coords[f]
        cost = np.linalg.norm(gt_pts[:, None, :] - tr_pts[None, :, :], axis=2)
        r, c = linear_sum_assignment(cost)
        frame_errors.extend(cost[r, c].tolist())

    mean_err = float(np.mean(frame_errors))
    assert mean_err < 4.5, f"Tracking mean spatial error too high: {mean_err:.2f} px"


def test_csv_roundtrip_and_quality(tmp_path: Path):
    coords, gt_df = synthesize_walker_trajectories(n_frames=30, fps=30.0, seed=42)
    csv_in = tmp_path / "manual.csv"
    gt_df[["frame", "point_id", "x", "y"]].to_csv(csv_in, index=False)

    loaded, meta = load_coordinate_csv(csv_in, fps=30.0)
    assert loaded.shape == (30, 13, 2)
    np.testing.assert_allclose(loaded, coords, atol=1e-3)

    quality = evaluate_tracking_quality(
        loaded,
        source_type="csv",
        fps=meta["fps"],
        width=meta["width"],
        height=meta["height"],
        n_points_detected_mean=13.0,
        identity_switches=0,
    )
    assert quality.is_valid_pld
    assert quality.missing_frame_rate == 0.0

    csv_out = save_trajectories_csv(loaded, tmp_path / "exported.csv")
    df_out = pd.read_csv(csv_out)
    assert len(df_out) == 30 * 13
