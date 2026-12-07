"""Biomechanical 13-point PLD stimulus generator (Walking & Running, Left/Right, Slow/Fast, Bio & Scrambled/Control),
external stimulus importer, balanced stimulus library manager, and experimental design balance analyzer.
"""

from __future__ import annotations

import json
import math
from pathlib import Path
import shutil
import sqlite3
import subprocess
from typing import Any

import cv2
import numpy as np
import pandas as pd

from analysis.kinematics import compute_kinematics
from analysis.pipeline import load_input_trajectories
from sample_data.generate_walker import JOINT_NAMES
from study_core.db import log_event, utc_now_iso

# Standard balanced 12-stimulus experimental design + 2 practice items
STANDARD_STIMULI_SPECS: list[dict[str, Any]] = [
    {
        "stimulus_id": "STIM_BIO_WALK_SLOW_R",
        "title_fa": "راه رفتن آهسته به راست (انسان)",
        "is_biological": "biological",
        "is_biological_detection_item": 1,
        "coherence": "coherent",
        "activity": "walking",
        "direction_screen": "right",
        "speed_category": "slow",
        "gait_freq_hz": 0.72,
        "seed": 101,
        "validation_status": "validated",
        "is_pilot_tested": 1,
    },
    {
        "stimulus_id": "STIM_BIO_WALK_SLOW_L",
        "title_fa": "راه رفتن آهسته به چپ (انسان)",
        "is_biological": "biological",
        "is_biological_detection_item": 1,
        "coherence": "coherent",
        "activity": "walking",
        "direction_screen": "left",
        "speed_category": "slow",
        "gait_freq_hz": 0.72,
        "seed": 102,
        "validation_status": "validated",
        "is_pilot_tested": 1,
    },
    {
        "stimulus_id": "STIM_BIO_WALK_FAST_R",
        "title_fa": "راه رفتن سریع به راست (انسان)",
        "is_biological": "biological",
        "is_biological_detection_item": 1,
        "coherence": "coherent",
        "activity": "walking",
        "direction_screen": "right",
        "speed_category": "fast",
        "gait_freq_hz": 1.48,
        "seed": 103,
        "validation_status": "validated",
        "is_pilot_tested": 1,
    },
    {
        "stimulus_id": "STIM_BIO_WALK_FAST_L",
        "title_fa": "راه رفتن سریع به چپ (انسان)",
        "is_biological": "biological",
        "is_biological_detection_item": 1,
        "coherence": "coherent",
        "activity": "walking",
        "direction_screen": "left",
        "speed_category": "fast",
        "gait_freq_hz": 1.48,
        "seed": 104,
        "validation_status": "validated",
        "is_pilot_tested": 1,
    },
    {
        "stimulus_id": "STIM_BIO_RUN_SLOW_R",
        "title_fa": "دویدن آهسته (جاگینگ) به راست (انسان)",
        "is_biological": "biological",
        "is_biological_detection_item": 1,
        "coherence": "coherent",
        "activity": "running",
        "direction_screen": "right",
        "speed_category": "slow",
        "gait_freq_hz": 0.95,
        "seed": 105,
        "validation_status": "validated",
        "is_pilot_tested": 1,
    },
    {
        "stimulus_id": "STIM_BIO_RUN_SLOW_L",
        "title_fa": "دویدن آهسته (جاگینگ) به چپ (انسان)",
        "is_biological": "biological",
        "is_biological_detection_item": 1,
        "coherence": "coherent",
        "activity": "running",
        "direction_screen": "left",
        "speed_category": "slow",
        "gait_freq_hz": 0.95,
        "seed": 106,
        "validation_status": "validated",
        "is_pilot_tested": 1,
    },
    {
        "stimulus_id": "STIM_BIO_RUN_FAST_R",
        "title_fa": "دویدن سریع به راست (انسان)",
        "is_biological": "biological",
        "is_biological_detection_item": 1,
        "coherence": "coherent",
        "activity": "running",
        "direction_screen": "right",
        "speed_category": "fast",
        "gait_freq_hz": 1.90,
        "seed": 107,
        "validation_status": "validated",
        "is_pilot_tested": 1,
    },
    {
        "stimulus_id": "STIM_BIO_RUN_FAST_L",
        "title_fa": "دویدن سریع به چپ (انسان)",
        "is_biological": "biological",
        "is_biological_detection_item": 1,
        "coherence": "coherent",
        "activity": "running",
        "direction_screen": "left",
        "speed_category": "fast",
        "gait_freq_hz": 1.90,
        "seed": 108,
        "validation_status": "validated",
        "is_pilot_tested": 1,
    },
    {
        "stimulus_id": "STIM_SCR_WALK_R_CTL",
        "title_fa": "کنترل درهم‌ریخته فضایی (مبنای راه رفتن)",
        "is_biological": "scrambled",
        "is_biological_detection_item": 1,
        "coherence": "scrambled",
        "activity": "not_applicable",
        "direction_screen": "not_applicable",
        "speed_category": "not_applicable",
        "gait_freq_hz": 1.05,
        "seed": 201,
        "validation_status": "validated",
        "is_pilot_tested": 1,
    },
    {
        "stimulus_id": "STIM_SCR_WALK_L_CTL",
        "title_fa": "کنترل درهم‌ریخته زمانی-فضایی (مبنای راه رفتن)",
        "is_biological": "scrambled",
        "is_biological_detection_item": 1,
        "coherence": "scrambled",
        "activity": "not_applicable",
        "direction_screen": "not_applicable",
        "speed_category": "not_applicable",
        "gait_freq_hz": 1.35,
        "seed": 202,
        "validation_status": "validated",
        "is_pilot_tested": 1,
    },
    {
        "stimulus_id": "STIM_SCR_RUN_CTL",
        "title_fa": "کنترل درهم‌ریخته (مبنای دویدن)",
        "is_biological": "scrambled",
        "is_biological_detection_item": 1,
        "coherence": "scrambled",
        "activity": "not_applicable",
        "direction_screen": "not_applicable",
        "speed_category": "not_applicable",
        "gait_freq_hz": 1.65,
        "seed": 203,
        "validation_status": "validated",
        "is_pilot_tested": 1,
    },
    {
        "stimulus_id": "STIM_NONBIO_CLOUD_CTL",
        "title_fa": "کنترل غیربیولوژیک (حرکت غیرانسانی نقاط)",
        "is_biological": "non_bio_control",
        "is_biological_detection_item": 1,
        "coherence": "non_biological",
        "activity": "not_applicable",
        "direction_screen": "not_applicable",
        "speed_category": "not_applicable",
        "gait_freq_hz": 1.15,
        "seed": 204,
        "validation_status": "validated",
        "is_pilot_tested": 1,
    },
    # Dedicated pilot/practice stimuli (not part of main test randomization pool unless chosen)
    {
        "stimulus_id": "PRAC_BIO_WALK_R",
        "title_fa": "تمرینی ۱: راه رفتن به راست (انسان)",
        "is_biological": "biological",
        "is_biological_detection_item": 1,
        "coherence": "coherent",
        "activity": "walking",
        "direction_screen": "right",
        "speed_category": "slow",
        "gait_freq_hz": 0.90,
        "seed": 901,
        "validation_status": "pilot_only",
        "is_pilot_tested": 1,
    },
    {
        "stimulus_id": "PRAC_SCR_CTL",
        "title_fa": "تمرینی ۲: الگوی درهم‌ریخته (غیرانسانی)",
        "is_biological": "scrambled",
        "is_biological_detection_item": 1,
        "coherence": "scrambled",
        "activity": "not_applicable",
        "direction_screen": "not_applicable",
        "speed_category": "not_applicable",
        "gait_freq_hz": 1.00,
        "seed": 902,
        "validation_status": "pilot_only",
        "is_pilot_tested": 1,
    },
]


def synthesize_locomotion_trajectories(
    activity: str = "walking",
    direction_screen: str = "right",
    gait_freq_hz: float = 1.0,
    coherence: str = "coherent",
    n_frames: int = 90,
    fps: float = 30.0,
    width: int = 480,
    height: int = 480,
    scale: float = 0.92,
    seed: int = 42,
) -> tuple[np.ndarray, pd.DataFrame]:
    """Synthesize 13-point lateral locomotion (walking / running, left / right progression) or control stimulus."""
    rng = np.random.default_rng(seed)
    phase0 = float(rng.uniform(0.0, 0.08))
    cy = height * 0.52
    s = scale * (min(width, height) / 480.0)

    is_running = activity == "running"
    upper_arm = 46.0 * s
    forearm = 42.0 * s
    thigh = 66.0 * s
    shank = 64.0 * s

    dir_sign = -1.0 if direction_screen == "left" else 1.0
    if coherence in ("scrambled", "non_biological") or direction_screen == "not_applicable":
        dir_sign = 1.0
        travel_span_px = 0.0
    else:
        # Real screen-coordinate translational progression inside margins [85, 395]
        travel_span_px = (145.0 if not is_running else 210.0) * (gait_freq_hz / 1.15)
        travel_span_px = float(np.clip(travel_span_px, 95.0, 260.0))

    x_start = width * 0.5 - dir_sign * (travel_span_px * 0.5)

    coords = np.zeros((n_frames, 13, 2), dtype=np.float64)

    for f in range(n_frames):
        frac = f / max(1, n_frames - 1)
        t = f / fps
        omega = 2.0 * math.pi * gait_freq_hz
        phi = omega * t + phase0

        cx = x_start + dir_sign * travel_span_px * frac

        if is_running:
            # Running: deeper bounce, forward torso lean, sharp knee flexion, high elbow bend
            bob = -15.5 * s * abs(math.sin(phi))
            sway = 6.0 * s * math.sin(phi) * dir_sign
            torso_lean = 0.22 * dir_sign
            thigh_amp = 0.74
            knee_flex_amp = 1.18
            knee_base = 0.28
            arm_amp = 0.72
            elbow_base = 1.18
            elbow_amp = 0.34
        else:
            # Walking: gentle double-frequency bob, upright torso, smaller knee swing
            bob = -6.5 * s * math.cos(2.0 * phi)
            sway = 3.5 * s * math.sin(phi) * dir_sign
            torso_lean = 0.03 * dir_sign
            thigh_amp = 0.44
            knee_flex_amp = 0.56
            knee_base = 0.14
            arm_amp = 0.40
            elbow_base = 0.42
            elbow_amp = 0.22

        hip_cx = cx + sway
        hip_cy = cy + 12.0 * s + bob
        sh_cx = hip_cx + math.sin(torso_lean) * 84.0 * s
        sh_cy = hip_cy - math.cos(torso_lean) * 84.0 * s
        head_x = sh_cx + math.sin(torso_lean) * 34.0 * s + 2.0 * s * math.sin(phi) * dir_sign
        head_y = sh_cy - math.cos(torso_lean) * 34.0 * s

        # Slight binocular perspective offset between left & right joints
        l_sh_x, l_sh_y = sh_cx - 9.0 * s * dir_sign, sh_cy - 2.0 * s
        r_sh_x, r_sh_y = sh_cx + 9.0 * s * dir_sign, sh_cy + 2.0 * s
        l_hip_x, l_hip_y = hip_cx - 7.0 * s * dir_sign, hip_cy - 2.0 * s
        r_hip_x, r_hip_y = hip_cx + 7.0 * s * dir_sign, hip_cy + 2.0 * s

        def leg_pts(hx: float, hy: float, ph: float) -> tuple[tuple[float, float], tuple[float, float]]:
            # Facing dir_sign: positive swing advances forward along dir_sign, knee bends backward (-dir_sign)
            theta_thigh = dir_sign * (thigh_amp * math.sin(ph) + 0.06 * math.sin(2.0 * ph))
            knee_flex = knee_flex_amp * max(0.0, math.sin(ph - 0.6)) + knee_base
            theta_shank = theta_thigh - dir_sign * knee_flex
            kx = hx + thigh * math.sin(theta_thigh)
            ky = hy + thigh * math.cos(theta_thigh)
            ax = kx + shank * math.sin(theta_shank)
            ay = ky + shank * math.cos(theta_shank)
            return (kx, ky), (ax, ay)

        def arm_pts(sx: float, sy: float, ph: float) -> tuple[tuple[float, float], tuple[float, float]]:
            theta_uarm = dir_sign * (arm_amp * math.sin(ph) - abs(torso_lean) * 0.4)
            elbow_flex = elbow_base + elbow_amp * max(0.0, math.sin(ph + 0.35))
            theta_farm = theta_uarm + dir_sign * elbow_flex
            ex = sx + upper_arm * math.sin(theta_uarm)
            ey = sy + upper_arm * math.cos(theta_uarm)
            wx = ex + forearm * math.sin(theta_farm)
            wy = ey + forearm * math.cos(theta_farm)
            return (ex, ey), (wx, wy)

        l_knee, l_ankle = leg_pts(l_hip_x, l_hip_y, phi)
        r_knee, r_ankle = leg_pts(r_hip_x, r_hip_y, phi + math.pi)
        l_elbow, l_wrist = arm_pts(l_sh_x, l_sh_y, phi + math.pi)
        r_elbow, r_wrist = arm_pts(r_sh_x, r_sh_y, phi)

        coords[f] = np.array(
            [
                (head_x, head_y),
                (l_sh_x, l_sh_y),
                (r_sh_x, r_sh_y),
                l_elbow,
                r_elbow,
                l_wrist,
                r_wrist,
                (l_hip_x, l_hip_y),
                (r_hip_x, r_hip_y),
                l_knee,
                r_knee,
                l_ankle,
                r_ankle,
            ],
            dtype=np.float64,
        )

    if coherence == "scrambled":
        # Match point-wise motion trajectories around center, destroy global human skeleton & directional drift
        com = np.mean(coords, axis=1, keepdims=True)
        rel = coords - com
        # Smooth cyclic phase shift + spatial redistribution within walker bounding ellipse
        out_coords = np.zeros_like(coords)
        offsets_x = rng.uniform(-110.0 * s, 110.0 * s, size=13)
        offsets_y = rng.uniform(-125.0 * s, 125.0 * s, size=13)
        phase_shifts = rng.integers(0, n_frames, size=13)
        for p in range(13):
            rolled = np.roll(rel[:, p, :], int(phase_shifts[p]), axis=0)
            p_mean = np.mean(rolled, axis=0, keepdims=True)
            out_coords[:, p, 0] = width * 0.5 + offsets_x[p] + (rolled[:, 0] - p_mean[0, 0]) * 0.72
            out_coords[:, p, 1] = height * 0.5 + offsets_y[p] + (rolled[:, 1] - p_mean[0, 1]) * 0.72
        coords = out_coords
    elif coherence == "non_biological":
        # Smooth non-biological orbital / rotational multi-particle cloud (no human silhouette or gait)
        out_coords = np.zeros_like(coords)
        radii_x = rng.uniform(35.0 * s, 125.0 * s, size=13)
        radii_y = rng.uniform(35.0 * s, 125.0 * s, size=13)
        speeds = rng.choice([-1.0, 1.0], size=13) * rng.uniform(0.6, 1.5, size=13) * gait_freq_hz
        p0 = rng.uniform(0.0, 2.0 * math.pi, size=13)
        for f in range(n_frames):
            t = f / fps
            for p in range(13):
                ang = 2.0 * math.pi * speeds[p] * t + p0[p]
                out_coords[f, p, 0] = width * 0.5 + radii_x[p] * math.cos(ang)
                out_coords[f, p, 1] = height * 0.5 + radii_y[p] * math.sin(ang + 0.4 * math.sin(t))
        coords = out_coords

    coords[:, :, 0] = np.clip(coords[:, :, 0], 18.0, width - 18.0)
    coords[:, :, 1] = np.clip(coords[:, :, 1], 18.0, height - 18.0)

    rows: list[dict[str, Any]] = []
    for f in range(n_frames):
        for pid in range(13):
            rows.append(
                {
                    "frame": f,
                    "point_id": pid,
                    "joint_name": JOINT_NAMES[pid],
                    "x": round(float(coords[f, pid, 0]), 4),
                    "y": round(float(coords[f, pid, 1]), 4),
                }
            )
    return coords, pd.DataFrame(rows)


def render_clean_pld_mp4(
    coords: np.ndarray,
    output_mp4_path: Path,
    fps: float = 30.0,
    width: int = 480,
    height: int = 480,
    dot_radius: int = 4,
) -> Path:
    """Render pure black-background crisp white-dot PLD video (transcoded to browser-playable H.264 if ffmpeg exists)."""
    output_mp4_path.parent.mkdir(parents=True, exist_ok=True)
    temp_raw = output_mp4_path.with_suffix(".raw.mp4")

    fourcc = cv2.VideoWriter_fourcc(*"mp4v")
    writer = cv2.VideoWriter(str(temp_raw), fourcc, float(fps), (int(width), int(height)))
    if not writer.isOpened():
        raise RuntimeError(f"Failed to open VideoWriter for {temp_raw}")
    try:
        for f in range(coords.shape[0]):
            frame = np.zeros((height, width, 3), dtype=np.uint8)
            for p in range(coords.shape[1]):
                x, y = coords[f, p]
                if np.isfinite(x) and np.isfinite(y):
                    cv2.circle(
                        frame,
                        (int(round(x)), int(round(y))),
                        int(dot_radius),
                        (255, 255, 255),
                        thickness=-1,
                        lineType=cv2.LINE_AA,
                    )
            frame = cv2.GaussianBlur(frame, (3, 3), 0.55)
            writer.write(frame)
    finally:
        writer.release()

    ffmpeg_bin = shutil.which("ffmpeg")
    if ffmpeg_bin:
        try:
            subprocess.run(
                [
                    ffmpeg_bin,
                    "-y",
                    "-i",
                    str(temp_raw),
                    "-c:v",
                    "libx264",
                    "-pix_fmt",
                    "yuv420p",
                    "-movflags",
                    "+faststart",
                    "-preset",
                    "fast",
                    str(output_mp4_path),
                ],
                check=True,
                capture_output=True,
                timeout=30,
            )
            temp_raw.unlink(missing_ok=True)
            return output_mp4_path
        except Exception:
            pass

    if output_mp4_path.exists():
        output_mp4_path.unlink()
    temp_raw.rename(output_mp4_path)
    return output_mp4_path


def _default_correct_answers_for_spec(spec: dict[str, Any]) -> list[dict[str, Any]]:
    is_bio = spec["is_biological"] == "biological"
    dir_map = {"left": "چپ", "right": "راست"}
    spd_map = {"slow": "آهسته", "fast": "سریع"}
    act_map = {"walking": "راه رفتن", "running": "دویدن"}

    if not is_bio:
        return [
            {
                "question_id": "q1",
                "correct_value": "not_applicable",
                "is_applicable": 0,
                "scoring_rule": "qualitative_coding",
                "notes": "Open-ended qualitative description (not auto-scored binary).",
            },
            {
                "question_id": "q2",
                "correct_value": "خیر",
                "is_applicable": 1,
                "scoring_rule": "exact_match",
                "notes": "Control/scrambled stimulus: expected answer is خیر.",
            },
            {
                "question_id": "q3",
                "correct_value": "not_applicable",
                "is_applicable": 0,
                "scoring_rule": "not_applicable",
                "notes": "Non-biological control: human speed category not applicable.",
            },
            {
                "question_id": "q4",
                "correct_value": "not_applicable",
                "is_applicable": 0,
                "scoring_rule": "not_applicable",
                "notes": "Non-biological control: walking direction not applicable.",
            },
            {
                "question_id": "q5",
                "correct_value": "not_applicable",
                "is_applicable": 0,
                "scoring_rule": "not_applicable",
                "notes": "Non-biological control: locomotion type not applicable.",
            },
        ]

    return [
        {
            "question_id": "q1",
            "correct_value": act_map.get(spec.get("activity", ""), "not_applicable"),
            "is_applicable": 0,
            "scoring_rule": "qualitative_coding",
            "notes": "Open-ended qualitative perception coded separately.",
        },
        {
            "question_id": "q2",
            "correct_value": "بله",
            "is_applicable": 1,
            "scoring_rule": "exact_match",
            "notes": "Biological human walker/runner.",
        },
        {
            "question_id": "q3",
            "correct_value": spd_map.get(spec.get("speed_category", ""), "not_applicable"),
            "is_applicable": 1 if spec.get("speed_category") in spd_map else 0,
            "scoring_rule": "exact_match",
            "notes": f"gait_freq_hz={spec.get('gait_freq_hz', 0)}",
        },
        {
            "question_id": "q4",
            "correct_value": dir_map.get(spec.get("direction_screen", ""), "not_applicable"),
            "is_applicable": 1 if spec.get("direction_screen") in dir_map else 0,
            "scoring_rule": "exact_match",
            "notes": "Screen-coordinate horizontal progression.",
        },
        {
            "question_id": "q5",
            "correct_value": act_map.get(spec.get("activity", ""), "not_applicable"),
            "is_applicable": 1 if spec.get("activity") in act_map else 0,
            "scoring_rule": "exact_match",
            "notes": "Walking vs running biomechanical profile.",
        },
    ]


def register_stimulus_from_coords(
    conn: sqlite3.Connection,
    stimuli_dir: Path,
    spec: dict[str, Any],
    coords: np.ndarray,
    gt_df: pd.DataFrame | None = None,
    source_type: str = "generated_pld",
    actor_role: str = "researcher",
) -> dict[str, Any]:
    sid = str(spec["stimulus_id"])
    stim_sub = stimuli_dir / sid
    stim_sub.mkdir(parents=True, exist_ok=True)
    mp4_path = stim_sub / f"{sid}.mp4"
    csv_path = stim_sub / f"{sid}.csv"
    traj_path = stim_sub / f"{sid}_preview.json"

    fps = float(spec.get("fps", 30.0))
    width = int(spec.get("width", 480))
    height = int(spec.get("height", 480))
    dot_radius = int(spec.get("dot_radius", 4))

    render_clean_pld_mp4(coords, mp4_path, fps=fps, width=width, height=height, dot_radius=dot_radius)
    if gt_df is None:
        rows = []
        for f in range(coords.shape[0]):
            for pid in range(coords.shape[1]):
                rows.append({"frame": f, "point_id": pid, "x": round(float(coords[f, pid, 0]), 3), "y": round(float(coords[f, pid, 1]), 3)})
        gt_df = pd.DataFrame(rows)
    gt_df.to_csv(csv_path, index=False)

    # Extract CV/kinematic signature cleanly via existing shared pipeline
    _, qual, _ = load_input_trajectories(csv_path)
    props, details = compute_kinematics(coords, fps=fps)
    preview = details["clean_trajectories"].round(2).tolist()
    traj_path.write_text(json.dumps(preview), encoding="utf-8")

    now = utc_now_iso()
    conn.execute(
        """
        INSERT INTO stimuli (
            stimulus_id, version, title_fa, source_type, file_path, csv_path, trajectory_json_path,
            is_biological, is_biological_detection_item, coherence, activity, direction_screen,
            speed_category, gait_freq_hz, mean_speed_px_s, fps, width, height, duration_sec,
            n_frames, n_points, dot_radius, license_source, validation_status, is_pilot_tested,
            kinematics_json, tracking_quality_json, active, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(stimulus_id) DO UPDATE SET
            version = excluded.version,
            title_fa = excluded.title_fa,
            source_type = excluded.source_type,
            file_path = excluded.file_path,
            csv_path = excluded.csv_path,
            trajectory_json_path = excluded.trajectory_json_path,
            is_biological = excluded.is_biological,
            is_biological_detection_item = excluded.is_biological_detection_item,
            coherence = excluded.coherence,
            activity = excluded.activity,
            direction_screen = excluded.direction_screen,
            speed_category = excluded.speed_category,
            gait_freq_hz = excluded.gait_freq_hz,
            mean_speed_px_s = excluded.mean_speed_px_s,
            fps = excluded.fps,
            width = excluded.width,
            height = excluded.height,
            duration_sec = excluded.duration_sec,
            n_frames = excluded.n_frames,
            n_points = excluded.n_points,
            dot_radius = excluded.dot_radius,
            license_source = excluded.license_source,
            validation_status = excluded.validation_status,
            is_pilot_tested = excluded.is_pilot_tested,
            kinematics_json = excluded.kinematics_json,
            tracking_quality_json = excluded.tracking_quality_json,
            active = excluded.active,
            updated_at = excluded.updated_at
        """,
        (
            sid,
            str(spec.get("version", "1.0")),
            str(spec.get("title_fa", sid)),
            source_type,
            str(mp4_path),
            str(csv_path),
            str(traj_path),
            str(spec["is_biological"]),
            int(spec.get("is_biological_detection_item", 1)),
            str(spec.get("coherence", "coherent")),
            str(spec.get("activity", "not_applicable")),
            str(spec.get("direction_screen", "not_applicable")),
            str(spec.get("speed_category", "not_applicable")),
            float(spec.get("gait_freq_hz", props.gait_frequency_hz)),
            float(props.mean_speed_px_s),
            fps,
            width,
            height,
            float(props.duration_sec),
            int(props.n_frames),
            int(props.n_points),
            dot_radius,
            str(spec.get("license_source", "Internal Biomechanical PLD Synthesizer (MIT/Academic)")),
            str(spec.get("validation_status", "validated")),
            int(spec.get("is_pilot_tested", 1)),
            json.dumps(props.to_dict(), ensure_ascii=False),
            json.dumps(qual.to_dict(), ensure_ascii=False),
            int(spec.get("active", 1)),
            now,
            now,
        ),
    )

    answers = spec.get("correct_answers") or _default_correct_answers_for_spec(spec)
    for ans in answers:
        conn.execute(
            """
            INSERT INTO stimulus_correct_answers (stimulus_id, question_id, correct_value, is_applicable, scoring_rule, notes)
            VALUES (?, ?, ?, ?, ?, ?)
            ON CONFLICT(stimulus_id, question_id) DO UPDATE SET
                correct_value = excluded.correct_value,
                is_applicable = excluded.is_applicable,
                scoring_rule = excluded.scoring_rule,
                notes = excluded.notes
            """,
            (
                sid,
                str(ans["question_id"]),
                str(ans["correct_value"]),
                int(ans.get("is_applicable", 1)),
                str(ans.get("scoring_rule", "exact_match")),
                str(ans.get("notes", "")),
            ),
        )

    log_event(
        conn,
        event_type="stimulus_registered",
        actor_role=actor_role,
        entity_type="stimulus",
        entity_id=sid,
        summary=f"Registered stimulus {sid} ({spec['is_biological']}, {spec.get('activity', 'na')})",
    )
    return get_stimulus(conn, sid, include_answers=True)


def seed_standard_library(
    conn: sqlite3.Connection,
    stimuli_dir: Path,
    overwrite: bool = False,
    actor_role: str = "researcher",
) -> dict[str, Any]:
    created_ids: list[str] = []
    skipped_ids: list[str] = []
    for spec in STANDARD_STIMULI_SPECS:
        sid = spec["stimulus_id"]
        exists = conn.execute("SELECT stimulus_id FROM stimuli WHERE stimulus_id = ?", (sid,)).fetchone()
        if exists and not overwrite:
            skipped_ids.append(sid)
            continue

        coords, gt_df = synthesize_locomotion_trajectories(
            activity=spec["activity"] if spec["activity"] in ("walking", "running") else "walking",
            direction_screen=spec["direction_screen"] if spec["direction_screen"] in ("left", "right") else "right",
            gait_freq_hz=float(spec["gait_freq_hz"]),
            coherence=spec["coherence"],
            n_frames=90,
            fps=30.0,
            width=480,
            height=480,
            seed=int(spec["seed"]),
        )
        register_stimulus_from_coords(
            conn,
            stimuli_dir,
            spec,
            coords,
            gt_df=gt_df,
            source_type="generated_pld",
            actor_role=actor_role,
        )
        created_ids.append(sid)
    conn.commit()
    return {
        "created_count": len(created_ids),
        "skipped_count": len(skipped_ids),
        "created_ids": created_ids,
        "skipped_ids": skipped_ids,
        "balance": check_design_balance(conn),
    }


def generate_custom_stimulus(
    conn: sqlite3.Connection,
    stimuli_dir: Path,
    payload: dict[str, Any],
    actor_role: str = "researcher",
) -> dict[str, Any]:
    activity = str(payload.get("activity", "walking"))
    direction = str(payload.get("direction_screen", "right"))
    speed_cat = str(payload.get("speed_category", "slow"))
    is_bio = str(payload.get("is_biological", "biological"))
    coherence = "coherent" if is_bio == "biological" else ("scrambled" if is_bio == "scrambled" else "non_biological")
    fps = float(payload.get("fps", 30.0))
    duration_sec = float(payload.get("duration_sec", 3.0))
    n_frames = max(30, int(round(fps * duration_sec)))
    gait_freq = float(payload.get("gait_freq_hz", 0.78 if speed_cat == "slow" else 1.65))
    seed = int(payload.get("seed", 500))
    sid = str(payload.get("stimulus_id") or f"STIM_CUSTOM_{seed}").strip()
    sid = "".join(c if c.isalnum() or c in ("_", "-") else "_" for c in sid)

    spec = {
        "stimulus_id": sid,
        "version": str(payload.get("version", "1.0")),
        "title_fa": str(payload.get("title_fa", f"محرک سفارشی {sid}")),
        "is_biological": is_bio,
        "is_biological_detection_item": 1,
        "coherence": coherence,
        "activity": activity if is_bio == "biological" else "not_applicable",
        "direction_screen": direction if is_bio == "biological" else "not_applicable",
        "speed_category": speed_cat if is_bio == "biological" else "not_applicable",
        "gait_freq_hz": gait_freq,
        "fps": fps,
        "width": int(payload.get("width", 480)),
        "height": int(payload.get("height", 480)),
        "dot_radius": int(payload.get("dot_radius", 4)),
        "seed": seed,
        "validation_status": str(payload.get("validation_status", "validated")),
        "is_pilot_tested": 1 if payload.get("is_pilot_tested", False) else 0,
        "license_source": str(payload.get("license_source", "Custom Generated Biomechanical PLD")),
    }
    coords, gt_df = synthesize_locomotion_trajectories(
        activity=activity if activity in ("walking", "running") else "walking",
        direction_screen=direction if direction in ("left", "right") else "right",
        gait_freq_hz=gait_freq,
        coherence=coherence,
        n_frames=n_frames,
        fps=fps,
        width=spec["width"],
        height=spec["height"],
        seed=seed,
    )
    res = register_stimulus_from_coords(
        conn, stimuli_dir, spec, coords, gt_df=gt_df, source_type="generated_pld", actor_role=actor_role
    )
    conn.commit()
    return res


def import_uploaded_stimulus(
    conn: sqlite3.Connection,
    stimuli_dir: Path,
    source_file: Path,
    metadata: dict[str, Any],
    actor_role: str = "researcher",
) -> dict[str, Any]:
    if not source_file.exists():
        raise FileNotFoundError(f"فایل محرک یافت نشد: {source_file}")

    sid = str(metadata.get("stimulus_id") or f"STIM_EXT_{int(pd.Timestamp.now().timestamp())}").strip()
    sid = "".join(c if c.isalnum() or c in ("_", "-") else "_" for c in sid)
    stim_sub = stimuli_dir / sid
    stim_sub.mkdir(parents=True, exist_ok=True)
    ext = source_file.suffix.lower()
    dest_file = stim_sub / f"{sid}{ext}"
    shutil.copy2(source_file, dest_file)

    traj, qual, _ = load_input_trajectories(dest_file)
    props, details = compute_kinematics(traj, fps=qual.fps)
    traj_path = stim_sub / f"{sid}_preview.json"
    traj_path.write_text(json.dumps(details["clean_trajectories"].round(2).tolist()), encoding="utf-8")

    # Save CSV trajectories alongside
    csv_path = stim_sub / f"{sid}.csv"
    rows = []
    for f in range(traj.shape[0]):
        for pid in range(traj.shape[1]):
            x, y = traj[f, pid]
            if np.isfinite(x) and np.isfinite(y):
                rows.append({"frame": f, "point_id": pid, "x": round(float(x), 3), "y": round(float(y), 3)})
    pd.DataFrame(rows).to_csv(csv_path, index=False)

    is_bio = str(metadata.get("is_biological", "biological"))
    if is_bio not in ("biological", "scrambled", "non_bio_control"):
        is_bio = "biological"

    spec = {
        "stimulus_id": sid,
        "version": str(metadata.get("version", "1.0")),
        "title_fa": str(metadata.get("title_fa", source_file.name)),
        "is_biological": is_bio,
        "is_biological_detection_item": 1,
        "coherence": str(metadata.get("coherence", "coherent" if is_bio == "biological" else "scrambled")),
        "activity": str(metadata.get("activity", "walking" if is_bio == "biological" else "not_applicable")),
        "direction_screen": str(metadata.get("direction_screen", "right" if is_bio == "biological" else "not_applicable")),
        "speed_category": str(metadata.get("speed_category", "slow" if is_bio == "biological" else "not_applicable")),
        "gait_freq_hz": float(props.gait_frequency_hz),
        "license_source": str(metadata.get("license_source", "User Uploaded Stimulus")),
        "validation_status": str(metadata.get("validation_status", "validated")),
        "is_pilot_tested": 1 if metadata.get("is_pilot_tested", False) else 0,
    }
    now = utc_now_iso()
    conn.execute(
        """
        INSERT INTO stimuli (
            stimulus_id, version, title_fa, source_type, file_path, csv_path, trajectory_json_path,
            is_biological, is_biological_detection_item, coherence, activity, direction_screen,
            speed_category, gait_freq_hz, mean_speed_px_s, fps, width, height, duration_sec,
            n_frames, n_points, dot_radius, license_source, validation_status, is_pilot_tested,
            kinematics_json, tracking_quality_json, active, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(stimulus_id) DO UPDATE SET
            title_fa=excluded.title_fa, file_path=excluded.file_path, csv_path=excluded.csv_path,
            trajectory_json_path=excluded.trajectory_json_path, is_biological=excluded.is_biological,
            activity=excluded.activity, direction_screen=excluded.direction_screen,
            speed_category=excluded.speed_category, validation_status=excluded.validation_status,
            is_pilot_tested=excluded.is_pilot_tested, updated_at=excluded.updated_at
        """,
        (
            sid,
            spec["version"],
            spec["title_fa"],
            "uploaded_csv" if ext == ".csv" else "uploaded_video",
            str(dest_file),
            str(csv_path),
            str(traj_path),
            spec["is_biological"],
            1,
            spec["coherence"],
            spec["activity"],
            spec["direction_screen"],
            spec["speed_category"],
            float(props.gait_frequency_hz),
            float(props.mean_speed_px_s),
            float(qual.fps),
            int(qual.width),
            int(qual.height),
            float(props.duration_sec),
            int(props.n_frames),
            int(props.n_points),
            4,
            spec["license_source"],
            spec["validation_status"],
            spec["is_pilot_tested"],
            json.dumps(props.to_dict(), ensure_ascii=False),
            json.dumps(qual.to_dict(), ensure_ascii=False),
            1,
            now,
            now,
        ),
    )

    for ans in _default_correct_answers_for_spec(spec):
        conn.execute(
            """
            INSERT INTO stimulus_correct_answers (stimulus_id, question_id, correct_value, is_applicable, scoring_rule, notes)
            VALUES (?, ?, ?, ?, ?, ?)
            ON CONFLICT(stimulus_id, question_id) DO UPDATE SET
                correct_value=excluded.correct_value, is_applicable=excluded.is_applicable,
                scoring_rule=excluded.scoring_rule, notes=excluded.notes
            """,
            (sid, ans["question_id"], ans["correct_value"], ans["is_applicable"], ans["scoring_rule"], ans["notes"]),
        )
    log_event(conn, "stimulus_imported", actor_role, "stimulus", sid, f"Imported stimulus {sid} ({ext})")
    conn.commit()
    return get_stimulus(conn, sid, include_answers=True)


def update_stimulus_metadata_and_answers(
    conn: sqlite3.Connection,
    stimulus_id: str,
    updates: dict[str, Any],
    actor_role: str = "researcher",
) -> dict[str, Any]:
    row = conn.execute("SELECT * FROM stimuli WHERE stimulus_id = ?", (stimulus_id,)).fetchone()
    if not row:
        raise ValueError(f"محرک {stimulus_id} یافت نشد.")

    conn.execute(
        """
        UPDATE stimuli SET
            title_fa = ?,
            is_biological = ?,
            activity = ?,
            direction_screen = ?,
            speed_category = ?,
            validation_status = ?,
            is_pilot_tested = ?,
            license_source = ?,
            active = ?,
            updated_at = ?
        WHERE stimulus_id = ?
        """,
        (
            str(updates.get("title_fa", row["title_fa"])),
            str(updates.get("is_biological", row["is_biological"])),
            str(updates.get("activity", row["activity"])),
            str(updates.get("direction_screen", row["direction_screen"])),
            str(updates.get("speed_category", row["speed_category"])),
            str(updates.get("validation_status", row["validation_status"])),
            1 if updates.get("is_pilot_tested", row["is_pilot_tested"]) else 0,
            str(updates.get("license_source", row["license_source"])),
            1 if updates.get("active", row["active"]) else 0,
            utc_now_iso(),
            stimulus_id,
        ),
    )

    if "correct_answers" in updates and isinstance(updates["correct_answers"], dict):
        for qid, cfg in updates["correct_answers"].items():
            conn.execute(
                """
                INSERT INTO stimulus_correct_answers (stimulus_id, question_id, correct_value, is_applicable, scoring_rule, notes)
                VALUES (?, ?, ?, ?, ?, ?)
                ON CONFLICT(stimulus_id, question_id) DO UPDATE SET
                    correct_value = excluded.correct_value,
                    is_applicable = excluded.is_applicable,
                    scoring_rule = excluded.scoring_rule,
                    notes = excluded.notes
                """,
                (
                    stimulus_id,
                    str(qid),
                    str(cfg.get("correct_value", "not_applicable")),
                    1 if cfg.get("is_applicable", 1) else 0,
                    str(cfg.get("scoring_rule", "exact_match")),
                    str(cfg.get("notes", "")),
                ),
            )
    log_event(conn, "stimulus_updated", actor_role, "stimulus", stimulus_id, f"Updated stimulus metadata/answers: {stimulus_id}")
    conn.commit()
    return get_stimulus(conn, stimulus_id, include_answers=True)


def get_stimulus(
    conn: sqlite3.Connection,
    stimulus_id: str,
    include_answers: bool = False,
    include_trajectories: bool = False,
) -> dict[str, Any]:
    row = conn.execute("SELECT * FROM stimuli WHERE stimulus_id = ?", (stimulus_id,)).fetchone()
    if not row:
        raise ValueError(f"محرک {stimulus_id} یافت نشد.")
    d = dict(row)
    d["kinematics"] = json.loads(d.get("kinematics_json") or "{}")
    d["tracking_quality"] = json.loads(d.get("tracking_quality_json") or "{}")
    d["is_pilot_tested"] = bool(d["is_pilot_tested"])
    d["active"] = bool(d["active"])
    d["is_biological_detection_item"] = bool(d["is_biological_detection_item"])

    if include_trajectories and d.get("trajectory_json_path"):
        tp = Path(d["trajectory_json_path"])
        if tp.exists():
            d["trajectories_preview"] = json.loads(tp.read_text(encoding="utf-8"))
        else:
            d["trajectories_preview"] = []

    if include_answers:
        ans_rows = conn.execute(
            "SELECT * FROM stimulus_correct_answers WHERE stimulus_id = ? ORDER BY question_id",
            (stimulus_id,),
        ).fetchall()
        d["correct_answers"] = {
            r["question_id"]: {
                "correct_value": r["correct_value"],
                "is_applicable": bool(r["is_applicable"]),
                "scoring_rule": r["scoring_rule"],
                "notes": r["notes"],
            }
            for r in ans_rows
        }
    return d


def list_stimuli(
    conn: sqlite3.Connection,
    include_answers: bool = False,
    active_only: bool = False,
    exclude_pilot_only: bool = False,
) -> list[dict[str, Any]]:
    sql = "SELECT stimulus_id FROM stimuli WHERE 1=1"
    if active_only:
        sql += " AND active = 1"
    if exclude_pilot_only:
        sql += " AND validation_status = 'validated'"
    sql += " ORDER BY is_biological ASC, activity ASC, speed_category ASC, direction_screen ASC, stimulus_id ASC"
    rows = conn.execute(sql).fetchall()
    return [get_stimulus(conn, r["stimulus_id"], include_answers=include_answers) for r in rows]


def check_design_balance(conn: sqlite3.Connection) -> dict[str, Any]:
    """Audit active validated stimuli across biological/non-biological & 2x2x2 factorial cells."""
    rows = conn.execute(
        "SELECT * FROM stimuli WHERE active = 1 AND validation_status = 'validated'"
    ).fetchall()

    bio_rows = [r for r in rows if r["is_biological"] == "biological"]
    non_bio_rows = [r for r in rows if r["is_biological"] != "biological"]

    cells: list[dict[str, Any]] = []
    missing_cells: list[str] = []
    for act in ("walking", "running"):
        for spd in ("slow", "fast"):
            for dirc in ("left", "right"):
                matched = [
                    r["stimulus_id"]
                    for r in bio_rows
                    if r["activity"] == act and r["speed_category"] == spd and r["direction_screen"] == dirc
                ]
                cells.append(
                    {
                        "activity": act,
                        "speed_category": spd,
                        "direction_screen": dirc,
                        "count": len(matched),
                        "stimulus_ids": matched,
                    }
                )
                if len(matched) == 0:
                    missing_cells.append(f"{act} / {spd} / {dirc}")

    counts = [c["count"] for c in cells]
    is_factorial_balanced = len(counts) > 0 and min(counts) >= 1 and len(set(counts)) == 1
    bio_count = len(bio_rows)
    non_bio_count = len(non_bio_rows)
    total_validated = len(rows)

    warnings: list[str] = []
    if total_validated < 10:
        warnings.append(f"تعداد محرک‌های معتبر فعلی ({total_validated}) کمتر از حداقل ۱۰ محرک آزمایشی است.")
    if missing_cells:
        warnings.append("سلول‌های فاقد محرک در ماتریس ۲×۲×۲: " + "، ".join(missing_cells))
    if non_bio_count == 0:
        warnings.append("هیچ محرک کنترل غیربیولوژیک/درهم‌ریخته وجود ندارد؛ سوال ۲ (تشخیص حرکت انسان) قدرت افتراقی نخواهد داشت.")
    if bio_count > 0 and non_bio_count > 0 and abs(bio_count - non_bio_count) > max(4, bio_count * 0.5):
        warnings.append(
            f"نسبت محرک‌های بیولوژیک ({bio_count}) به غیربیولوژیک ({non_bio_count}) نامتعادل است."
        )

    return {
        "total_validated_stimuli": total_validated,
        "biological_count": bio_count,
        "control_non_biological_count": non_bio_count,
        "is_factorial_balanced": is_factorial_balanced,
        "has_controls": non_bio_count > 0,
        "meets_minimum_10_stimuli": total_validated >= 10,
        "cells": cells,
        "missing_cells": missing_cells,
        "warnings": warnings,
    }
