"""Virtual cohort generator (default 25 varied PDD + 5 healthy elderly HC) and
computational-observer-driven automated behavioral responder (Q1-Q5 + RT).

Scientific transparency guarantee:
- Auto-generated participants are always marked `is_synthetic_test = 1` (IDs `VIRT-HC-xxx`, `VIRT-PDD-xxx`)
  so they remain clearly distinguishable from manually registered real clinical patients (`HC-xxx`, `PDD-xxx`).
- Manually added participants stay completely supported and can run either live interactive human exams
  or optional automated model-responder completion.
"""

from __future__ import annotations

from pathlib import Path
import sqlite3
from typing import Any

import numpy as np

from analysis.pipeline import load_input_trajectories
from config.defaults import HEALTHY_BASELINE_PARAMS, PDD_HYPOTHETICAL_PRESETS
from data.schemas import ObserverParameters
from models.observer import BiologicalMotionObserver, extract_reference_template
from study_core.db import get_study_settings, log_event, update_study_settings
from study_core.experiment_engine import (
    get_participant,
    register_participant,
    start_or_resume_session,
    submit_trial_and_responses,
)
from study_core.stimuli_generator import list_stimuli, seed_standard_library


def _derive_observer_params_for_participant(
    participant: dict[str, Any],
) -> tuple[ObserverParameters, float]:
    """Map participant clinical/cognitive characteristics into individualized ObserverParameters
    and a cognitive impairment severity factor in [0.0, 1.0].
    """
    group = str(participant.get("group_type", "HC")).upper()
    cog_test = str(participant.get("cognitive_test_name", "MoCA")).upper()
    raw_score = participant.get("cognitive_score")
    if raw_score is None:
        cog_norm = 0.90 if group == "HC" else 0.55
    else:
        score = float(raw_score)
        cog_norm = float(np.clip(score / 30.0, 0.25, 1.0))

    age = float(participant.get("age") or (68 if group == "HC" else 73))
    age_penalty = float(np.clip((age - 60.0) / 80.0, 0.0, 0.22))

    if group == "HC":
        base = HEALTHY_BASELINE_PARAMS
        severity = float(np.clip((1.0 - cog_norm) * 0.4 + age_penalty * 0.35, 0.0, 0.25))
        params = ObserverParameters(
            name=f"Virtual HC ({participant['participant_id']})",
            role="healthy",
            provenance="custom",
            provenance_note="Individualized virtual healthy elderly observer profile",
            sensory_noise=float(np.clip(base.sensory_noise + severity * 0.14, 0.08, 0.45)),
            motion_sensitivity=float(np.clip(base.motion_sensitivity - severity * 0.12, 0.70, 1.0)),
            temporal_integration=float(np.clip(base.temporal_integration - severity * 0.10, 0.70, 1.0)),
            spatial_integration=float(np.clip(base.spatial_integration - severity * 0.10, 0.70, 1.0)),
            attention=float(np.clip(base.attention - severity * 0.08, 0.75, 1.0)),
            decision_uncertainty=float(np.clip(base.decision_uncertainty + severity * 0.10, 0.05, 0.40)),
        )
        return params, severity

    # PDD severity scaling from stage, medication, and MoCA/MMSE score
    stage_str = str(participant.get("disease_stage", "")).lower()
    stage_factor = 0.50
    if "4" in stage_str:
        stage_factor = 0.88
    elif "3.5" in stage_str:
        stage_factor = 0.75
    elif "3" in stage_str:
        stage_factor = 0.62
    elif "2.5" in stage_str:
        stage_factor = 0.46
    elif "2" in stage_str:
        stage_factor = 0.34
    elif "1" in stage_str:
        stage_factor = 0.22

    med = str(participant.get("medication_state", "ON")).upper()
    med_penalty = 0.12 if "OFF" in med else (0.05 if "نوسان" in med else 0.0)
    cog_impairment = float(np.clip((26.0 - cog_norm * 30.0) / 18.0, 0.10, 1.0))
    severity = float(np.clip(0.45 * cog_impairment + 0.40 * stage_factor + 0.15 * age_penalty + med_penalty, 0.20, 0.98))

    # Interpolate between mild and strong hypothetical presets
    mild = PDD_HYPOTHETICAL_PRESETS["mild"]
    sev = PDD_HYPOTHETICAL_PRESETS["strong"]
    params = ObserverParameters(
        name=f"Virtual PDD ({participant['participant_id']})",
        role="pdd",
        provenance="custom",
        provenance_note=f"Virtual PDD profile ({cog_test}={raw_score}, stage={participant.get('disease_stage')})",
        sensory_noise=float(mild.sensory_noise + severity * (sev.sensory_noise - mild.sensory_noise)),
        motion_sensitivity=float(mild.motion_sensitivity + severity * (sev.motion_sensitivity - mild.motion_sensitivity)),
        temporal_integration=float(mild.temporal_integration + severity * (sev.temporal_integration - mild.temporal_integration)),
        spatial_integration=float(mild.spatial_integration + severity * (sev.spatial_integration - mild.spatial_integration)),
        attention=float(mild.attention + severity * (sev.attention - mild.attention)),
        decision_uncertainty=float(mild.decision_uncertainty + severity * (sev.decision_uncertainty - mild.decision_uncertainty)),
    )
    return params, severity


def _build_q1_open_text(
    is_bio: bool,
    perceived_human: bool,
    perceived_act: str,
    perceived_dir: str,
    perceived_speed: str,
    severity: float,
    rng: np.random.Generator,
) -> str:
    if perceived_human:
        if severity > 0.65 and rng.random() < 0.35:
            return rng.choice(
                [
                    "فکر می‌کنم یک نفر حرکت می‌کند ولی شکل دست و پا خیلی واضح نیست.",
                    "شبیه حرکت انسان است اما نقاط گاهی درهم دیده می‌شوند.",
                    "احتمالاً شخصی در حال حرکت است؛ کمی کند به نظر می‌رسد.",
                ]
            )
        if perceived_act == "دویدن":
            return f"یک فرد در حال دویدن سریع به سمت {perceived_dir} تصویر دیده می‌شود."
        return f"یک فرد در حال راه رفتن با سرعت {perceived_speed} به سمت {perceived_dir} دیده می‌شود."

    if not is_bio:
        return rng.choice(
            [
                "تعدادی نقطه سفید پراکنده که حرکت انسانی منظمی تشکیل نمی‌دهند.",
                "فقط حرکت تصادفی یا چرخشی نقاط دیده می‌شود و شکل انسان نیست.",
                "الگوی نقاط نامنظم است و به نظرم فردی در تصویر نیست.",
            ]
        )
    return rng.choice(
        [
            "نقاط متحرک پراکنده هستند و نمی‌توانم حرکت انسان را تشخیص دهم.",
            "حرکت نقاط برای من نامشخص و مبهم است.",
            "شکل واضحی نمی‌بینم، نقاط بی‌نظم جابه‌جا می‌شوند.",
        ]
    )


def _load_stimulus_assets(
    stimuli: list[dict[str, Any]],
) -> tuple[dict[str, Any], dict[str, tuple[np.ndarray, float]]]:
    bio_stims = [s for s in stimuli if s["is_biological"] == "biological" and s["validation_status"] == "validated"]
    ref_stim = bio_stims[0] if bio_stims else stimuli[0]
    ref_src = ref_stim.get("csv_path") or ref_stim["file_path"]
    ref_traj, ref_qual, _ = load_input_trajectories(ref_src)
    template = extract_reference_template(ref_traj, fps=ref_qual.fps)

    traj_cache: dict[str, tuple[np.ndarray, float]] = {}
    for s in stimuli:
        src = s.get("csv_path") or s["file_path"]
        tr, qual, _ = load_input_trajectories(src)
        traj_cache[s["stimulus_id"]] = (tr, float(qual.fps))
    return template, traj_cache


def _simulate_trial_responses(
    stim_full: dict[str, Any],
    questions: list[dict[str, Any]],
    observer: BiologicalMotionObserver,
    severity: float,
    template: dict[str, Any],
    stim_traj: np.ndarray,
    stim_fps: float,
    rng: np.random.Generator,
    group_type: str,
    is_practice: bool,
) -> tuple[list[dict[str, Any]], float]:
    gt = stim_full["correct_answers"]
    is_bio = stim_full["is_biological"] == "biological"

    # Compute computational observer decision variable for this specific stimulus
    dv = observer.evaluate_stimulus(stim_traj, template, stim_fps, rng)
    # Calibrate psychometric choice probability from observer DV and perceptual sensitivity
    if is_bio:
        p_q2_correct = float(np.clip(0.55 + 0.42 * np.tanh((dv - 0.15) * 1.6) - 0.24 * severity, 0.38, 0.98))
    else:
        # Scrambled / non-bio controls: PDD has slightly higher false-alarm / confusion
        p_q2_correct = float(np.clip(0.93 - 0.25 * severity - max(0.0, dv - 0.35) * 0.25, 0.48, 0.97))

    q2_correct = bool(rng.random() < p_q2_correct)
    perceived_human = (q2_correct and is_bio) or ((not q2_correct) and (not is_bio))

    # Accuracy probabilities for Q3 (speed), Q4 (direction), Q5 (activity) conditioned on observer sensitivity
    p_speed = float(np.clip(0.94 - 0.34 * severity, 0.46, 0.97))
    p_dir = float(np.clip(0.96 - 0.24 * severity, 0.54, 0.99))
    p_act = float(np.clip(0.95 - 0.32 * severity, 0.48, 0.98))

    true_speed = gt["q3"]["correct_value"] if gt["q3"]["is_applicable"] else "آهسته"
    true_dir = gt["q4"]["correct_value"] if gt["q4"]["is_applicable"] else "راست"
    true_act = gt["q5"]["correct_value"] if gt["q5"]["is_applicable"] else "راه رفتن"

    ans_q3 = true_speed if (rng.random() < p_speed) else ("سریع" if true_speed == "آهسته" else "آهسته")
    ans_q4 = true_dir if (rng.random() < p_dir) else ("چپ" if true_dir == "راست" else "راست")
    ans_q5 = true_act if (rng.random() < p_act) else ("دویدن" if true_act == "راه رفتن" else "راه رفتن")
    ans_q2 = ("بله" if is_bio else "خیر") if q2_correct else ("خیر" if is_bio else "بله")

    # Reaction time model (ms): HC faster & tighter, PDD slower & positively skewed
    base_rt = 1450.0 + 1850.0 * severity + (350.0 if not is_bio else 0.0)
    if group_type == "PDD":
        base_rt += 550.0

    responses_payload: list[dict[str, Any]] = []
    t_cursor = 1000.0
    for q in questions:
        qid = q["id"]
        rt_ms = float(np.clip(rng.normal(base_rt * (1.35 if qid == "q1" else 1.0), 320.0 + 480.0 * severity), 420.0, 14500.0))

        # Rare realistic missed/timed-out item (~1.5% in severe PDD main trials)
        miss_prob = (0.018 * severity) if (not is_practice and group_type == "PDD" and qid != "q1") else 0.0
        if rng.random() < miss_prob:
            responses_payload.append(
                {
                    "question_id": qid,
                    "selected_answer_raw": "",
                    "is_missing": True,
                    "question_shown_ms": round(t_cursor, 2),
                    "response_submitted_ms": round(t_cursor, 2),
                    "timing_method": "model_responder_simulated_rt",
                }
            )
            t_cursor += 800.0
            continue

        if qid == "q1":
            txt = _build_q1_open_text(is_bio, perceived_human, ans_q5, ans_q4, ans_q3, severity, rng)
            responses_payload.append(
                {
                    "question_id": "q1",
                    "free_text_raw": txt,
                    "question_shown_ms": round(t_cursor, 2),
                    "response_submitted_ms": round(t_cursor + rt_ms, 2),
                    "timing_method": "model_responder_simulated_rt",
                }
            )
        else:
            sel = {"q2": ans_q2, "q3": ans_q3, "q4": ans_q4, "q5": ans_q5}.get(qid, q["options"][0])
            responses_payload.append(
                {
                    "question_id": qid,
                    "selected_answer_raw": sel,
                    "question_shown_ms": round(t_cursor, 2),
                    "response_submitted_ms": round(t_cursor + rt_ms, 2),
                    "timing_method": "model_responder_simulated_rt",
                }
            )
        t_cursor += rt_ms + 250.0

    dur_ms = float(stim_full.get("duration_sec", 3.0)) * 1000.0
    return responses_payload, dur_ms


def auto_complete_participant_session(
    conn: sqlite3.Connection,
    stimuli_dir: Path,
    participant_id: str,
    seed: int | None = None,
    include_practice: bool = True,
    actor_role: str = "researcher",
    _cached_assets: tuple[dict[str, Any], dict[str, tuple[np.ndarray, float]], dict[str, dict[str, Any]]] | None = None,
) -> dict[str, Any]:
    """Run automated computational-observer exam completion for a single registered participant."""
    participant = get_participant(conn, participant_id, actor_role=actor_role)
    if _cached_assets is None:
        all_stims = list_stimuli(conn, include_answers=True, active_only=True, exclude_pilot_only=False)
        if len([s for s in all_stims if s["validation_status"] == "validated"]) < 10:
            seed_standard_library(conn, stimuli_dir, overwrite=False, actor_role=actor_role)
            all_stims = list_stimuli(conn, include_answers=True, active_only=True, exclude_pilot_only=False)
        template, traj_cache = _load_stimulus_assets(all_stims)
        stim_map = {s["stimulus_id"]: s for s in all_stims}
    else:
        template, traj_cache, stim_map = _cached_assets

    settings = get_study_settings(conn)
    questions = settings["questions"]

    sess_seed = int(seed if seed is not None else (abs(hash(participant_id)) % 90000 + 100))
    session = start_or_resume_session(
        conn,
        {
            "participant_id": participant_id,
            "random_seed": sess_seed,
            "experimenter_code": "AUTO_MODEL_RESPONDER",
            "display_width": 1280,
            "display_height": 720,
        },
        actor_role=actor_role,
    )
    if session["status"] == "completed":
        return {"participant_id": participant_id, "session_id": session["session_id"], "status": "already_completed"}

    obs_params, severity = _derive_observer_params_for_participant(participant)
    observer = BiologicalMotionObserver(obs_params)
    rng = np.random.default_rng(sess_seed)

    # Practice trials (if enabled and not completed yet)
    if include_practice and session["practice_enabled"] and not session["practice_completed"]:
        for idx, item in enumerate(session["practice_stimuli"]):
            if idx < session["completed_practice_trials"]:
                continue
            sid = item["stimulus_id"]
            st_full = stim_map[sid]
            tr, fps = traj_cache[sid]
            resps, dur_ms = _simulate_trial_responses(
                st_full, questions, observer, severity, template, tr, fps, rng, participant["group_type"], is_practice=True
            )
            session = submit_trial_and_responses(
                conn,
                {
                    "session_id": session["session_id"],
                    "stimulus_id": sid,
                    "trial_order": idx,
                    "is_practice": True,
                    "video_load_ok": True,
                    "video_started_ms": 0.0,
                    "video_ended_ms": dur_ms,
                    "responses": resps,
                },
                actor_role=actor_role,
            )

    # Main randomized trials
    for idx, item in enumerate(session["main_stimuli"]):
        if idx < session["completed_main_trials"]:
            continue
        sid = item["stimulus_id"]
        st_full = stim_map[sid]
        tr, fps = traj_cache[sid]
        resps, dur_ms = _simulate_trial_responses(
            st_full, questions, observer, severity, template, tr, fps, rng, participant["group_type"], is_practice=False
        )
        session = submit_trial_and_responses(
            conn,
            {
                "session_id": session["session_id"],
                "stimulus_id": sid,
                "trial_order": idx,
                "is_practice": False,
                "video_load_ok": True,
                "video_started_ms": 0.0,
                "video_ended_ms": dur_ms,
                "responses": resps,
            },
            actor_role=actor_role,
        )

    return {
        "participant_id": participant_id,
        "session_id": session["session_id"],
        "status": session["status"],
        "severity": round(severity, 3),
    }


def generate_and_run_virtual_cohort(
    conn: sqlite3.Connection,
    stimuli_dir: Path,
    n_pdd: int = 25,
    n_hc: int = 5,
    seed: int = 42,
    overwrite_existing_virtual: bool = False,
    include_practice: bool = True,
    sync_targets: bool = False,
    actor_role: str = "researcher",
) -> dict[str, Any]:
    """Create varied virtual cohort (configurable N PDD + N HC) and auto-run all exams.

    Never deletes manually registered real patients (`HC-*`, `PDD-*`). Only manages `VIRT-%` virtual cohort rows.
    """
    n_pdd = max(0, int(n_pdd))
    n_hc = max(0, int(n_hc))
    if n_pdd + n_hc == 0:
        raise ValueError("حداقل تعداد ۱ شرکت‌کننده (در گروه سالم یا PDD) برای ساخت کوهورت لازم است.")

    if sync_targets:
        update_study_settings(
            conn,
            {"target_hc": max(1, n_hc), "target_pdd": max(1, n_pdd)},
            actor_role=actor_role,
        )
    existing_virt = conn.execute(
        "SELECT COUNT(*) AS c FROM participants WHERE participant_id LIKE 'VIRT-%'"
    ).fetchone()["c"]
    if existing_virt > 0 and not overwrite_existing_virtual:
        return {
            "skipped_because_existing": True,
            "existing_virtual_count": int(existing_virt),
            "created_hc": 0,
            "created_pdd": 0,
            "completed_sessions": 0,
        }

    if overwrite_existing_virtual and existing_virt > 0:
        conn.execute("DELETE FROM participant_pii_restricted WHERE participant_id LIKE 'VIRT-%'")
        conn.execute("DELETE FROM responses WHERE participant_id LIKE 'VIRT-%'")
        conn.execute(
            "DELETE FROM trials WHERE session_id IN (SELECT session_id FROM sessions WHERE participant_id LIKE 'VIRT-%')"
        )
        conn.execute("DELETE FROM sessions WHERE participant_id LIKE 'VIRT-%'")
        conn.execute("DELETE FROM participants WHERE participant_id LIKE 'VIRT-%'")
        conn.commit()

    # Ensure standard 12+2 stimulus library exists
    all_stims = list_stimuli(conn, include_answers=True, active_only=True, exclude_pilot_only=False)
    if len([s for s in all_stims if s["validation_status"] == "validated"]) < 10:
        seed_standard_library(conn, stimuli_dir, overwrite=False, actor_role=actor_role)
        all_stims = list_stimuli(conn, include_answers=True, active_only=True, exclude_pilot_only=False)

    template, traj_cache = _load_stimulus_assets(all_stims)
    stim_map = {s["stimulus_id"]: s for s in all_stims}
    cached_assets = (template, traj_cache, stim_map)

    rng = np.random.default_rng(int(seed))
    created_ids: list[str] = []

    # 1. Create n_hc Healthy Elderly (سالمند سالم) with varied profiles
    for i in range(1, max(0, int(n_hc)) + 1):
        pid = f"VIRT-HC-{i:03d}"
        age = int(rng.integers(61, 80))
        sex = str(rng.choice(["مرد", "زن"]))
        edu = int(rng.choice([6, 9, 12, 14, 16, 18]))
        handed = str(rng.choice(["راست‌دست", "راست‌دست", "راست‌دست", "چپ‌دست"]))
        moca = int(rng.integers(25, 31))
        register_participant(
            conn,
            {
                "participant_id": pid,
                "group_type": "HC",
                "age": age,
                "sex": sex,
                "education_years": edu,
                "handedness": handed,
                "clinical_diagnosis_confirmed": False,
                "cognitive_test_name": "MoCA",
                "cognitive_score": moca,
                "disease_stage": "سالمند سالم (بدون اختلال شناختی)",
                "medication_state": "NA",
                "consent_confirmed": True,
                "consent_version": "v1.0-virtual",
                "legal_rep_consent": False,
                "ethics_approval_status": "approved",
                "is_synthetic_test": True,
                "notes": "تولید خودکار (سالمند سالم شبیه‌سازی‌شده برای آزمون خودکار)",
            },
            actor_role=actor_role,
        )
        created_ids.append(pid)

    # 2. Create n_pdd PDD Patients with varied clinical severity, ages, cognitive scores, and meds
    stages = ["H&Y Stage 2", "H&Y Stage 2.5", "H&Y Stage 3", "H&Y Stage 3.5", "H&Y Stage 4"]
    med_states = ["ON", "ON", "OFF", "ON (نوسان حرکتی)"]
    for j in range(1, max(0, int(n_pdd)) + 1):
        pid = f"VIRT-PDD-{j:03d}"
        age = int(rng.integers(62, 86))
        sex = str(rng.choice(["مرد", "زن"]))
        edu = int(rng.choice([0, 5, 8, 12, 14, 16]))
        handed = str(rng.choice(["راست‌دست", "راست‌دست", "راست‌دست", "چپ‌دست"]))
        stage = str(stages[(j - 1) % len(stages)])
        if "4" in stage or "3.5" in stage:
            cog_score = int(rng.integers(9, 17))
        elif "3" in stage:
            cog_score = int(rng.integers(13, 20))
        else:
            cog_score = int(rng.integers(16, 23))
        cog_test = "MoCA" if j % 3 != 0 else "MMSE"
        med = str(rng.choice(med_states))

        register_participant(
            conn,
            {
                "participant_id": pid,
                "group_type": "PDD",
                "age": age,
                "sex": sex,
                "education_years": edu,
                "handedness": handed,
                "clinical_diagnosis_confirmed": True,
                "cognitive_test_name": cog_test,
                "cognitive_score": cog_score,
                "disease_stage": stage,
                "medication_state": med,
                "consent_confirmed": True,
                "consent_version": "v1.0-virtual",
                "legal_rep_consent": True,
                "ethics_approval_status": "approved",
                "is_synthetic_test": True,
                "notes": "بیمار خودکار شبیه‌سازی‌شده (PDD با پروفایل تصادفی متنوع)",
            },
            actor_role=actor_role,
        )
        created_ids.append(pid)

    # 3. Auto-complete behavioral sessions across all stimuli for every virtual participant
    completed = []
    for k, pid in enumerate(created_ids):
        res = auto_complete_participant_session(
            conn,
            stimuli_dir,
            pid,
            seed=int(seed) + (k + 1) * 97,
            include_practice=include_practice,
            actor_role=actor_role,
            _cached_assets=cached_assets,
        )
        completed.append(res)

    n_responses = conn.execute(
        "SELECT COUNT(*) AS c FROM responses WHERE participant_id LIKE 'VIRT-%'"
    ).fetchone()["c"]

    log_event(
        conn,
        event_type="virtual_cohort_generated",
        actor_role=actor_role,
        entity_type="study",
        entity_id=f"seed={seed}",
        summary=f"Generated & auto-examined virtual cohort: {n_pdd} PDD + {n_hc} HC ({n_responses} responses)",
    )
    conn.commit()

    return {
        "skipped_because_existing": False,
        "created_hc": int(n_hc),
        "created_pdd": int(n_pdd),
        "completed_sessions": len(completed),
        "total_virtual_responses": int(n_responses),
        "seed": int(seed),
        "participant_ids": created_ids,
    }


def collect_q1_trial_contexts(
    conn: sqlite3.Connection,
    participant_id: str | None = None,
    include_synthetic: bool = True,
    include_practice: bool = True,
) -> dict[str, Any]:
    """Collect Q1 response IDs paired with participant clinical profiles and Q2-Q5 trial choices."""
    sql = """
        SELECT
            r.response_id,
            r.trial_id,
            r.session_id,
            r.participant_id,
            r.stimulus_id,
            r.free_text_raw,
            r.timing_method,
            t.is_practice,
            t.trial_order,
            p.group_type,
            p.age,
            p.sex,
            p.education_years,
            p.cognitive_test_name,
            p.cognitive_score,
            p.disease_stage,
            p.medication_state,
            p.is_synthetic_test,
            s.title_fa,
            s.is_biological,
            s.activity,
            s.speed_category,
            s.direction_screen
        FROM responses r
        JOIN trials t ON r.trial_id = t.trial_id
        JOIN participants p ON r.participant_id = p.participant_id
        JOIN stimuli s ON r.stimulus_id = s.stimulus_id
        WHERE r.question_id = 'q1'
    """
    params: list[Any] = []
    if participant_id:
        sql += " AND r.participant_id = ?"
        params.append(participant_id)
    if not include_synthetic:
        sql += " AND p.is_synthetic_test = 0"
    if not include_practice:
        sql += " AND t.is_practice = 0"
    sql += " ORDER BY p.group_type, p.participant_id, t.is_practice DESC, t.trial_order"

    q1_rows = [dict(r) for r in conn.execute(sql, params).fetchall()]
    if not q1_rows:
        return {"participants": [], "total_trials": 0}

    trial_ids = sorted({str(r["trial_id"]) for r in q1_rows})
    placeholders = ",".join("?" for _ in trial_ids)
    q_other_rows = conn.execute(
        f"""
        SELECT trial_id, question_id, selected_answer_raw, is_missing
        FROM responses
        WHERE trial_id IN ({placeholders}) AND question_id IN ('q2', 'q3', 'q4', 'q5')
        """,
        trial_ids,
    ).fetchall()

    by_trial_q: dict[str, dict[str, str]] = {}
    for qr in q_other_rows:
        tid = str(qr["trial_id"])
        by_trial_q.setdefault(tid, {})[qr["question_id"]] = (
            "(بی‌پاسخ)" if qr["is_missing"] else str(qr["selected_answer_raw"] or "")
        )

    grouped: dict[str, dict[str, Any]] = {}
    for row in q1_rows:
        pid = str(row["participant_id"])
        if pid not in grouped:
            _, sev = _derive_observer_params_for_participant(row)
            grouped[pid] = {
                "participant_id": pid,
                "group_type": row["group_type"],
                "age": row["age"],
                "sex": row["sex"] or "نامشخص",
                "education_years": row["education_years"],
                "cognitive_test_name": row["cognitive_test_name"] or "MoCA",
                "cognitive_score": row["cognitive_score"],
                "disease_stage": row["disease_stage"] or "",
                "medication_state": row["medication_state"] or "NA",
                "is_synthetic_test": bool(row["is_synthetic_test"]),
                "severity": round(float(sev), 3),
                "trials": [],
            }
        tid = str(row["trial_id"])
        qmap = by_trial_q.get(tid, {})
        grouped[pid]["trials"].append(
            {
                "response_id": int(row["response_id"]),
                "trial_id": tid,
                "stimulus_id": str(row["stimulus_id"]),
                "title_fa": str(row["title_fa"]),
                "is_practice": bool(row["is_practice"]),
                "is_biological": str(row["is_biological"]),
                "activity": str(row["activity"]),
                "speed_category": str(row["speed_category"]),
                "direction_screen": str(row["direction_screen"]),
                "ans_q2": qmap.get("q2", ""),
                "ans_q3": qmap.get("q3", ""),
                "ans_q4": qmap.get("q4", ""),
                "ans_q5": qmap.get("q5", ""),
                "current_free_text": str(row["free_text_raw"] or ""),
            }
        )

    return {
        "participants": list(grouped.values()),
        "total_trials": len(q1_rows),
    }


def apply_ai_q1_responses(
    conn: sqlite3.Connection,
    items: list[dict[str, Any]],
    model_name: str = "gemini-4-hydrogen",
    actor_role: str = "researcher",
) -> dict[str, Any]:
    """Persist Gemini-generated Q1 descriptive responses into `responses` with audit attribution."""
    if not items:
        return {"updated_count": 0, "model": model_name, "samples": []}

    updated_ids: list[int] = []
    for item in items:
        rid = int(item["response_id"])
        txt = str(item.get("free_text_raw") or "").strip()
        if not txt:
            continue
        row = conn.execute(
            "SELECT response_id, question_id FROM responses WHERE response_id = ?",
            (rid,),
        ).fetchone()
        if not row or row["question_id"] != "q1":
            continue
        conn.execute(
            """
            UPDATE responses
            SET free_text_raw = ?,
                timing_method = 'gemini_ai_q1',
                qualitative_note = ?
            WHERE response_id = ?
            """,
            (txt, f"پاسخ تشریحی تولیدشده توسط هوش مصنوعی ({model_name}) متناسب با پروفایل بالینی", rid),
        )
        updated_ids.append(rid)

    if updated_ids:
        log_event(
            conn,
            event_type="ai_q1_generated",
            actor_role=actor_role,
            entity_type="responses",
            entity_id=f"n={len(updated_ids)}",
            summary=f"Applied {len(updated_ids)} Gemini AI Q1 descriptive responses using model {model_name}",
        )
        conn.commit()

    samples: list[dict[str, Any]] = []
    if updated_ids:
        placeholders = ",".join("?" for _ in updated_ids[:120])
        sample_rows = conn.execute(
            f"""
            SELECT
                r.response_id,
                r.participant_id,
                p.group_type,
                p.age,
                p.cognitive_test_name,
                p.cognitive_score,
                p.disease_stage,
                p.medication_state,
                r.stimulus_id,
                s.is_biological,
                r.free_text_raw,
                r.timing_method
            FROM responses r
            JOIN trials t ON r.trial_id = t.trial_id
            JOIN participants p ON r.participant_id = p.participant_id
            JOIN stimuli s ON r.stimulus_id = s.stimulus_id
            WHERE r.response_id IN ({placeholders}) AND t.is_practice = 0
            ORDER BY p.group_type, p.participant_id, r.response_id
            """,
            updated_ids[:120],
        ).fetchall()
        hc_samples = [dict(r) for r in sample_rows if r["group_type"] == "HC"][:3]
        pdd_samples = [dict(r) for r in sample_rows if r["group_type"] == "PDD"][:5]
        samples = hc_samples + pdd_samples

    return {
        "updated_count": len(updated_ids),
        "model": model_name,
        "samples": samples,
    }


def offline_generate_q1_responses(
    conn: sqlite3.Connection,
    participant_id: str | None = None,
    include_synthetic: bool = True,
    include_practice: bool = True,
    seed: int = 42,
    actor_role: str = "researcher",
) -> dict[str, Any]:
    """Generate diverse clinically tailored Persian Q1 open-ended descriptions offline (no VPN or API needed)."""
    collected = collect_q1_trial_contexts(
        conn,
        participant_id=participant_id,
        include_synthetic=include_synthetic,
        include_practice=include_practice,
    )
    participants = collected.get("participants") or []
    if not participants:
        return {"updated_count": 0, "participant_count": 0, "model": "offline_clinical_synthesizer", "samples": []}

    rng = np.random.default_rng(int(seed))
    updated_ids: list[int] = []

    hc_human_phrases = [
        "یک فرد به‌وضوح در حال {act} با سرعت {spd} به سمت {dir} تصویر است.",
        "کاملاً مشخص است که شخصی به طرف {dir} حرکت {act} انجام می‌دهد.",
        "شکل کامل بدن انسان دیده می‌شود که با ریتم {spd} به سمت {dir} می‌رود.",
        "نقاط نورانی تصویر واضح یک نفر را نشان می‌دهند که به سوی {dir} {act_verb}.",
    ]
    mild_pdd_phrases = [
        "به نظرم یک نفر در حال {act} به سمت {dir} است، اما سرعتش کمی ناهماهنگ دیده می‌شود.",
        "فکر می‌کنم شخصی به طرف {dir} می‌رود؛ حرکات دست‌وپا تا حدی گسسته است.",
        "شبیه حرکت یک انسان به سمت {dir} است و به نظرم {spd} جابه‌جا می‌شود.",
    ]
    severe_pdd_phrases = [
        "فکر می‌کنم شبیه یک فرد است که آهسته یا نامنظم حرکت می‌کند، ولی خیلی مطمئن نیستم.",
        "حرکت شبیه شخصی به نظر می‌رسد اما نقاط گاهی قاطی می‌شوند و مسیر خیلی واضح نیست.",
        "احتمالاً یک نفر به سمت {dir} می‌رود؛ تمرکز روی همه نقاط برایم کمی سخت بود.",
    ]
    non_bio_hc_phrases = [
        "تعدادی نقطه پراکنده روی صفحه سیاه که شکل انسان یا حرکت هماهنگ نمی‌سازند.",
        "نقاط بدون ساختار انسانی جابه‌جا می‌شوند و صرفاً حرکت تصادفی دیده می‌شود.",
        "الگوی حرکت چرخشی/تصادفی نقاط است و بدن انسان در تصویر تشخیص داده نمی‌شود.",
    ]
    non_bio_pdd_phrases = [
        "نقاط خیلی نامنظم حرکت می‌کنند و شکل مشخصی برایم تشکیل نمی‌شود.",
        "فقط حرکت پراکنده نقطه‌ها را می‌بینم؛ مطمئن نیستم چه چیزی است.",
        "تصویر واضح نیست و نقاط به‌هم‌ریخته جابه‌جا می‌شوند.",
    ]

    for p in participants:
        group = str(p.get("group_type", "HC")).upper()
        sev = float(p.get("severity", 0.1))
        for tr in p.get("trials") or []:
            rid = int(tr["response_id"])
            ans_q2 = str(tr.get("ans_q2", ""))
            ans_q3 = str(tr.get("ans_q3", "")) or "متوسط"
            ans_q4 = str(tr.get("ans_q4", "")) or "راست"
            ans_q5 = str(tr.get("ans_q5", "")) or "راه رفتن"
            perceived_human = ans_q2 == "بله" or (ans_q2 == "(بی‌پاسخ)" and tr.get("is_biological") == "biological")
            act_verb = "می‌دود" if ans_q5 == "دویدن" else "راه می‌رود"

            if perceived_human:
                if group == "HC":
                    tpl = str(rng.choice(hc_human_phrases))
                elif sev >= 0.62:
                    tpl = str(rng.choice(severe_pdd_phrases))
                else:
                    tpl = str(rng.choice(mild_pdd_phrases))
                txt = tpl.format(act=ans_q5, spd=ans_q3, dir=ans_q4, act_verb=act_verb)
            else:
                pool = non_bio_hc_phrases if group == "HC" else non_bio_pdd_phrases
                txt = str(rng.choice(pool))

            conn.execute(
                """
                UPDATE responses
                SET free_text_raw = ?,
                    timing_method = 'offline_clinical_q1',
                    qualitative_note = ?
                WHERE response_id = ?
                """,
                (txt, f"تولید آفلاین بدون نیاز به VPN متناسب با پروفایل بالینی (severity={sev})", rid),
            )
            updated_ids.append(rid)

    if updated_ids:
        log_event(
            conn,
            event_type="offline_q1_generated",
            actor_role=actor_role,
            entity_type="responses",
            entity_id=f"n={len(updated_ids)}",
            summary=f"Generated {len(updated_ids)} offline clinically tailored Q1 Persian texts without API",
        )
        conn.commit()

    samples: list[dict[str, Any]] = []
    if updated_ids:
        placeholders = ",".join("?" for _ in updated_ids[:120])
        sample_rows = conn.execute(
            f"""
            SELECT
                r.response_id, r.participant_id, p.group_type, p.age, p.cognitive_test_name,
                p.cognitive_score, p.disease_stage, p.medication_state, r.stimulus_id,
                s.is_biological, r.free_text_raw, r.timing_method
            FROM responses r
            JOIN trials t ON r.trial_id = t.trial_id
            JOIN participants p ON r.participant_id = p.participant_id
            JOIN stimuli s ON r.stimulus_id = s.stimulus_id
            WHERE r.response_id IN ({placeholders}) AND t.is_practice = 0
            ORDER BY p.group_type, p.participant_id, r.response_id
            """,
            updated_ids[:120],
        ).fetchall()
        samples = [dict(r) for r in sample_rows if r["group_type"] == "HC"][:3] + [
            dict(r) for r in sample_rows if r["group_type"] == "PDD"
        ][:5]

    return {
        "updated_count": len(updated_ids),
        "participant_count": len(participants),
        "model": "offline_clinical_synthesizer",
        "samples": samples,
    }


