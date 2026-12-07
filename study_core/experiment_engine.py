"""Participant registry (with consent & PII segregation), session randomization,
trial/response capture, crash-safe resume, and immutable raw audit trail.
"""

from __future__ import annotations

import json
import sqlite3
from typing import Any
import uuid

import numpy as np

from study_core.db import get_study_settings, log_event, utc_now_iso
from study_core.stimuli_generator import get_stimulus, list_stimuli

DATA_DICTIONARY: list[dict[str, str]] = [
    {"table": "participants", "column": "participant_id", "type": "TEXT", "description": "Anonymous unique study ID (e.g., HC-001, PDD-001). Never contains names."},
    {"table": "participants", "column": "group_type", "type": "TEXT", "description": "Cohort assignment: HC (Healthy Control) or PDD (Parkinson's Disease Dementia)."},
    {"table": "participants", "column": "clinical_diagnosis_confirmed", "type": "INTEGER (0/1)", "description": "1 if clinical neurologist/psychiatrist diagnosis is confirmed."},
    {"table": "participants", "column": "cognitive_test_name / cognitive_score", "type": "TEXT / REAL", "description": "Authorized cognitive screening (MMSE or MoCA score)."},
    {"table": "participants", "column": "consent_confirmed / legal_rep_consent", "type": "INTEGER (0/1)", "description": "Ethical gate: written consent confirmed; legal representative consent recorded when applicable."},
    {"table": "participants", "column": "is_synthetic_test", "type": "INTEGER (0/1)", "description": "0 = real clinical/control participant; 1 = TEST/SYNTHETIC software validation run (excluded from real stats)."},
    {"table": "sessions", "column": "random_seed", "type": "INTEGER", "description": "Deterministic seed used to generate randomized presentation order."},
    {"table": "sessions", "column": "stimulus_order_json", "type": "JSON", "description": "Exact ordered list of stimulus_ids presented in main experiment."},
    {"table": "trials", "column": "is_practice", "type": "INTEGER (0/1)", "description": "1 = practice trial (excluded from statistical analysis); 0 = main experimental trial."},
    {"table": "trials", "column": "replay_count / pause_count / browser_focus_losses", "type": "INTEGER", "description": "Behavioral & technical compliance counters per trial."},
    {"table": "responses", "column": "selected_answer_raw / free_text_raw", "type": "TEXT", "description": "Immutable raw response captured from participant UI."},
    {"table": "responses", "column": "is_missing / is_timed_out / is_aborted", "type": "INTEGER (0/1)", "description": "Explicit non-response state; NEVER coerced into wrong (0)."},
    {"table": "responses", "column": "reaction_time_ms", "type": "REAL", "description": "Elapsed ms (performance.now) from question display to answer submission (separate from video playback duration)."},
    {"table": "responses", "column": "is_applicable_snapshot", "type": "INTEGER (0/1)", "description": "1 if question applies objectively to this stimulus; 0 for not_applicable items (e.g., Q3-Q5 on scrambled controls) and open-ended Q1."},
    {"table": "responses", "column": "is_correct", "type": "INTEGER (NULL/0/1)", "description": "Derived correctness: NULL when missing, timed out, aborted, or not_applicable; 0/1 otherwise."},
    {"table": "response_audit_log", "column": "old_value / new_value / reason", "type": "TEXT", "description": "Full edit & coding audit trail; raw responses are never overwritten silently."},
]


def _next_anonymous_id(conn: sqlite3.Connection, group_type: str, is_synthetic: bool = False) -> str:
    prefix = f"{'SYN-' if is_synthetic else ''}{group_type}-"
    rows = conn.execute(
        "SELECT participant_id FROM participants WHERE participant_id LIKE ?",
        (f"{prefix}%",),
    ).fetchall()
    max_num = 0
    for r in rows:
        tail = str(r["participant_id"]).replace(prefix, "")
        if tail.isdigit():
            max_num = max(max_num, int(tail))
    return f"{prefix}{max_num + 1:03d}"


def get_recruitment_progress(conn: sqlite3.Connection) -> dict[str, Any]:
    settings = get_study_settings(conn)
    hc_real = conn.execute(
        "SELECT COUNT(*) AS c FROM participants WHERE group_type='HC' AND is_synthetic_test=0"
    ).fetchone()["c"]
    pdd_real = conn.execute(
        "SELECT COUNT(*) AS c FROM participants WHERE group_type='PDD' AND is_synthetic_test=0"
    ).fetchone()["c"]
    syn_count = conn.execute(
        "SELECT COUNT(*) AS c FROM participants WHERE is_synthetic_test=1"
    ).fetchone()["c"]
    return {
        "target_hc": int(settings["target_hc"]),
        "target_pdd": int(settings["target_pdd"]),
        "target_total": int(settings["target_hc"]) + int(settings["target_pdd"]),
        "enrolled_hc": int(hc_real),
        "enrolled_pdd": int(pdd_real),
        "enrolled_total": int(hc_real) + int(pdd_real),
        "synthetic_test_count": int(syn_count),
    }


def register_participant(
    conn: sqlite3.Connection,
    payload: dict[str, Any],
    actor_role: str = "researcher",
) -> dict[str, Any]:
    group_type = str(payload.get("group_type", "")).upper().strip()
    if group_type not in ("HC", "PDD"):
        raise ValueError("گروه شرکت‌کننده باید HC (سالم) یا PDD (دمانس پارکینسون) باشد.")

    is_synthetic = bool(payload.get("is_synthetic_test", False))
    pid = str(payload.get("participant_id") or "").strip().upper()
    if not pid:
        pid = _next_anonymous_id(conn, group_type, is_synthetic=is_synthetic)

    # Disallow real names in anonymous participant_id
    if " " in pid or len(pid) > 32:
        raise ValueError("شناسه شرکت‌کننده باید کوتاه، ناشناس و بدون فاصله باشد (مانند HC-001 یا PDD-001).")

    consent_confirmed = 1 if payload.get("consent_confirmed") else 0
    legal_rep = 1 if payload.get("legal_rep_consent") else 0
    clinical_ok = 1 if payload.get("clinical_diagnosis_confirmed") else 0

    now = utc_now_iso()
    conn.execute(
        """
        INSERT INTO participants (
            participant_id, group_type, age, sex, education_years, handedness,
            clinical_diagnosis_confirmed, cognitive_test_name, cognitive_score,
            disease_stage, medication_state, consent_confirmed, consent_version,
            consent_date, legal_rep_consent, ethics_approval_status, is_synthetic_test,
            notes, created_at, created_by_role
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            pid,
            group_type,
            int(payload["age"]) if payload.get("age") not in (None, "") else None,
            str(payload.get("sex", "")).strip(),
            int(payload["education_years"]) if payload.get("education_years") not in (None, "") else None,
            str(payload.get("handedness", "")).strip(),
            clinical_ok,
            str(payload.get("cognitive_test_name", "none")).strip(),
            float(payload["cognitive_score"]) if payload.get("cognitive_score") not in (None, "") else None,
            str(payload.get("disease_stage", "")).strip(),
            str(payload.get("medication_state", "NA")).strip(),
            consent_confirmed,
            str(payload.get("consent_version", "v1.0")).strip(),
            str(payload.get("consent_date", now[:10])).strip(),
            legal_rep,
            str(payload.get("ethics_approval_status", "approved")).strip(),
            1 if is_synthetic else 0,
            str(payload.get("notes", "")).strip(),
            now,
            actor_role,
        ),
    )

    # Optional restricted clinical reference (stored strictly segregated; excluded from analytical exports)
    pii = payload.get("restricted_pii") or {}
    if isinstance(pii, dict) and any(str(pii.get(k, "")).strip() for k in ("hospital_record_code", "restricted_label", "contact_restricted")):
        conn.execute(
            """
            INSERT INTO participant_pii_restricted (
                participant_id, hospital_record_code, restricted_label, contact_restricted, updated_at
            ) VALUES (?, ?, ?, ?, ?)
            ON CONFLICT(participant_id) DO UPDATE SET
                hospital_record_code=excluded.hospital_record_code,
                restricted_label=excluded.restricted_label,
                contact_restricted=excluded.contact_restricted,
                updated_at=excluded.updated_at
            """,
            (
                pid,
                str(pii.get("hospital_record_code", "")).strip(),
                str(pii.get("restricted_label", "")).strip(),
                str(pii.get("contact_restricted", "")).strip(),
                now,
            ),
        )

    log_event(
        conn,
        event_type="participant_registered",
        actor_role=actor_role,
        entity_type="participant",
        entity_id=pid,
        summary=f"Registered anonymous participant {pid} ({group_type}, synthetic={is_synthetic})",
    )
    conn.commit()
    return get_participant(conn, pid, actor_role=actor_role)


def update_participant(
    conn: sqlite3.Connection,
    participant_id: str,
    updates: dict[str, Any],
    actor_role: str = "researcher",
) -> dict[str, Any]:
    row = conn.execute("SELECT * FROM participants WHERE participant_id = ?", (participant_id,)).fetchone()
    if not row:
        raise ValueError(f"شرکت‌کننده {participant_id} یافت نشد.")

    conn.execute(
        """
        UPDATE participants SET
            age = ?,
            sex = ?,
            education_years = ?,
            handedness = ?,
            clinical_diagnosis_confirmed = ?,
            cognitive_test_name = ?,
            cognitive_score = ?,
            disease_stage = ?,
            medication_state = ?,
            consent_confirmed = ?,
            consent_version = ?,
            consent_date = ?,
            legal_rep_consent = ?,
            ethics_approval_status = ?,
            notes = ?
        WHERE participant_id = ?
        """,
        (
            int(updates["age"]) if updates.get("age", row["age"]) not in (None, "") else None,
            str(updates.get("sex", row["sex"])),
            int(updates["education_years"]) if updates.get("education_years", row["education_years"]) not in (None, "") else None,
            str(updates.get("handedness", row["handedness"])),
            1 if updates.get("clinical_diagnosis_confirmed", row["clinical_diagnosis_confirmed"]) else 0,
            str(updates.get("cognitive_test_name", row["cognitive_test_name"])),
            float(updates["cognitive_score"]) if updates.get("cognitive_score", row["cognitive_score"]) not in (None, "") else None,
            str(updates.get("disease_stage", row["disease_stage"])),
            str(updates.get("medication_state", row["medication_state"])),
            1 if updates.get("consent_confirmed", row["consent_confirmed"]) else 0,
            str(updates.get("consent_version", row["consent_version"])),
            str(updates.get("consent_date", row["consent_date"])),
            1 if updates.get("legal_rep_consent", row["legal_rep_consent"]) else 0,
            str(updates.get("ethics_approval_status", row["ethics_approval_status"])),
            str(updates.get("notes", row["notes"])),
            participant_id,
        ),
    )
    log_event(conn, "participant_updated", actor_role, "participant", participant_id, f"Updated {participant_id}")
    conn.commit()
    return get_participant(conn, participant_id, actor_role=actor_role)


def get_participant(conn: sqlite3.Connection, participant_id: str, actor_role: str = "researcher") -> dict[str, Any]:
    row = conn.execute("SELECT * FROM participants WHERE participant_id = ?", (participant_id,)).fetchone()
    if not row:
        raise ValueError(f"شرکت‌کننده {participant_id} یافت نشد.")
    d = dict(row)
    d["consent_confirmed"] = bool(d["consent_confirmed"])
    d["legal_rep_consent"] = bool(d["legal_rep_consent"])
    d["clinical_diagnosis_confirmed"] = bool(d["clinical_diagnosis_confirmed"])
    d["is_synthetic_test"] = bool(d["is_synthetic_test"])

    sessions = conn.execute(
        "SELECT session_id, status, started_at, completed_at, random_seed, current_trial_index, stimulus_order_json FROM sessions WHERE participant_id = ? ORDER BY started_at DESC",
        (participant_id,),
    ).fetchall()
    d["sessions"] = [
        {
            "session_id": s["session_id"],
            "status": s["status"],
            "started_at": s["started_at"],
            "completed_at": s["completed_at"],
            "random_seed": s["random_seed"],
            "current_trial_index": s["current_trial_index"],
            "n_stimuli": len(json.loads(s["stimulus_order_json"] or "[]")),
        }
        for s in sessions
    ]

    # Segregated PII returned ONLY to principal_investigator role
    if actor_role == "principal_investigator":
        pii_row = conn.execute(
            "SELECT hospital_record_code, restricted_label, contact_restricted, updated_at FROM participant_pii_restricted WHERE participant_id = ?",
            (participant_id,),
        ).fetchone()
        d["restricted_pii"] = dict(pii_row) if pii_row else None
    else:
        d["restricted_pii"] = None
    return d


def list_participants(conn: sqlite3.Connection, include_synthetic: bool = True, actor_role: str = "researcher") -> list[dict[str, Any]]:
    sql = "SELECT participant_id FROM participants"
    if not include_synthetic:
        sql += " WHERE is_synthetic_test = 0"
    sql += " ORDER BY is_synthetic_test ASC, group_type ASC, participant_id ASC"
    rows = conn.execute(sql).fetchall()
    return [get_participant(conn, r["participant_id"], actor_role=actor_role) for r in rows]


def _generate_balanced_stimulus_order(
    conn: sqlite3.Connection,
    seed: int,
    stimulus_ids: list[str] | None = None,
) -> list[str]:
    if stimulus_ids:
        pool = list(stimulus_ids)
    else:
        rows = conn.execute(
            "SELECT stimulus_id FROM stimuli WHERE active = 1 AND validation_status = 'validated' ORDER BY stimulus_id"
        ).fetchall()
        pool = [r["stimulus_id"] for r in rows]
    if not pool:
        raise ValueError("هیچ محرک فعالی در کتابخانه محرک‌ها ثبت نشده است. ابتدا کتابخانه محرک را مقداردهی کنید.")

    rng = np.random.default_rng(int(seed))
    idx = np.arange(len(pool))
    rng.shuffle(idx)
    return [pool[int(i)] for i in idx]


def start_or_resume_session(
    conn: sqlite3.Connection,
    payload: dict[str, Any],
    actor_role: str = "experimenter",
) -> dict[str, Any]:
    participant_id = str(payload.get("participant_id", "")).strip()
    if not participant_id:
        raise ValueError("انتخاب شرکت‌کننده الزامی است.")

    p_row = conn.execute("SELECT * FROM participants WHERE participant_id = ?", (participant_id,)).fetchone()
    if not p_row:
        raise ValueError(f"شرکت‌کننده {participant_id} یافت نشد.")

    # Enforce ethics & consent gate strictly
    if not p_row["consent_confirmed"]:
        raise ValueError("پیش‌شرط اخلاقی: رضایت‌نامه آگاهانه برای این شرکت‌کننده هنوز تایید نشده است.")
    if p_row["group_type"] == "PDD" and not (p_row["legal_rep_consent"] or p_row["clinical_diagnosis_confirmed"]):
        raise ValueError(
            "برای شرکت‌کننده PDD باید تشخیص بالینی یا رضایت نماینده قانونی پیش از شروع آزمون تایید شده باشد."
        )

    settings = get_study_settings(conn)

    # Resume incomplete session if requested or if resume_session_id passed
    resume_sid = payload.get("resume_session_id")
    if resume_sid:
        s_row = conn.execute("SELECT * FROM sessions WHERE session_id = ?", (str(resume_sid),)).fetchone()
        if not s_row:
            raise ValueError(f"نشست {resume_sid} یافت نشد.")
        if s_row["status"] in ("in_progress", "paused"):
            conn.execute("UPDATE sessions SET status = 'in_progress' WHERE session_id = ?", (str(resume_sid),))
            conn.commit()
            return get_session_participant_state(conn, str(resume_sid))

    existing_open = conn.execute(
        "SELECT session_id FROM sessions WHERE participant_id = ? AND status IN ('in_progress', 'paused') ORDER BY started_at DESC LIMIT 1",
        (participant_id,),
    ).fetchone()
    if existing_open and not payload.get("force_new", False):
        conn.execute("UPDATE sessions SET status = 'in_progress' WHERE session_id = ?", (existing_open["session_id"],))
        conn.commit()
        return get_session_participant_state(conn, existing_open["session_id"])

    seed = int(payload.get("random_seed") or np.random.default_rng().integers(1000, 999999))
    order = _generate_balanced_stimulus_order(conn, seed=seed, stimulus_ids=payload.get("stimulus_ids"))

    # Practice items if enabled & available
    practice_ids: list[str] = []
    if settings["practice_enabled"]:
        prac_rows = conn.execute(
            "SELECT stimulus_id FROM stimuli WHERE active = 1 AND validation_status = 'pilot_only' ORDER BY stimulus_id LIMIT 2"
        ).fetchall()
        practice_ids = [r["stimulus_id"] for r in prac_rows]

    session_id = f"SES-{participant_id}-{uuid.uuid4().hex[:8].upper()}"
    now = utc_now_iso()
    conn.execute(
        """
        INSERT INTO sessions (
            session_id, participant_id, protocol_version, study_id, experimenter_role,
            experimenter_code, status, random_seed, stimulus_order_json, practice_order_json,
            practice_completed, current_trial_index, is_synthetic_test,
            display_width, display_height, started_at
        ) VALUES (?, ?, ?, ?, ?, ?, 'in_progress', ?, ?, ?, ?, 0, ?, ?, ?, ?)
        """,
        (
            session_id,
            participant_id,
            settings["protocol_version"],
            settings["study_id"],
            actor_role,
            str(payload.get("experimenter_code", "")),
            seed,
            json.dumps(order),
            json.dumps(practice_ids),
            0 if practice_ids else 1,
            int(p_row["is_synthetic_test"]),
            int(payload.get("display_width", 0)),
            int(payload.get("display_height", 0)),
            now,
        ),
    )

    log_event(
        conn,
        "session_started",
        actor_role,
        "session",
        session_id,
        f"Session started for {participant_id} with {len(order)} stimuli (seed={seed})",
    )
    conn.commit()
    return get_session_participant_state(conn, session_id)


def get_session_participant_state(conn: sqlite3.Connection, session_id: str) -> dict[str, Any]:
    """Return ONLY participant-safe session state (never exposes correct_answers or diagnostic labels!)."""
    s_row = conn.execute("SELECT * FROM sessions WHERE session_id = ?", (session_id,)).fetchone()
    if not s_row:
        raise ValueError(f"نشست {session_id} یافت نشد.")
    settings = get_study_settings(conn)

    order = json.loads(s_row["stimulus_order_json"] or "[]")
    practice_order = json.loads(s_row["practice_order_json"] or "[]")

    completed_main = conn.execute(
        "SELECT trial_order, stimulus_id, trial_status FROM trials WHERE session_id = ? AND is_practice = 0 ORDER BY trial_order",
        (session_id,),
    ).fetchall()
    completed_prac = conn.execute(
        "SELECT trial_order, stimulus_id, trial_status FROM trials WHERE session_id = ? AND is_practice = 1 ORDER BY trial_order",
        (session_id,),
    ).fetchall()

    def _safe_stimulus_view(sid: str) -> dict[str, Any]:
        # include_answers MUST remain False for participant UI isolation
        st = get_stimulus(conn, sid, include_answers=False, include_trajectories=True)
        return {
            "stimulus_id": st["stimulus_id"],
            "fps": st["fps"],
            "width": st["width"],
            "height": st["height"],
            "duration_sec": st["duration_sec"],
            "n_frames": st["n_frames"],
            "n_points": st["n_points"],
            "dot_radius": st["dot_radius"],
            "trajectories_preview": st.get("trajectories_preview", []),
        }

    main_items = [_safe_stimulus_view(sid) for sid in order]
    practice_items = [_safe_stimulus_view(sid) for sid in practice_order]

    return {
        "session_id": s_row["session_id"],
        "participant_id": s_row["participant_id"],
        "protocol_version": s_row["protocol_version"],
        "study_id": s_row["study_id"],
        "status": s_row["status"],
        "random_seed": int(s_row["random_seed"]),
        "practice_enabled": bool(practice_items),
        "practice_completed": bool(s_row["practice_completed"]),
        "practice_stimuli": practice_items,
        "main_stimuli": main_items,
        "completed_main_trials": len(completed_main),
        "completed_practice_trials": len(completed_prac),
        "current_trial_index": int(s_row["current_trial_index"]),
        "instructions_fa": settings["experiment_instructions_fa"],
        "questions": settings["questions"],
        "allow_replay": bool(settings["allow_replay"]),
        "max_replays": int(settings["max_replays"]),
        "timing_precision_disclaimer": settings["timing_precision_disclaimer"],
        "started_at": s_row["started_at"],
        "completed_at": s_row["completed_at"],
    }


def submit_trial_and_responses(
    conn: sqlite3.Connection,
    payload: dict[str, Any],
    actor_role: str = "experimenter",
) -> dict[str, Any]:
    session_id = str(payload.get("session_id", "")).strip()
    stimulus_id = str(payload.get("stimulus_id", "")).strip()
    trial_order = int(payload.get("trial_order", 0))
    is_practice = 1 if payload.get("is_practice") else 0

    s_row = conn.execute("SELECT * FROM sessions WHERE session_id = ?", (session_id,)).fetchone()
    if not s_row:
        raise ValueError(f"نشست {session_id} یافت نشد.")

    settings = get_study_settings(conn)
    questions_by_id = {q["id"]: q for q in settings["questions"]}

    # Check if this trial slot already has finalized responses (anti-duplication guard)
    existing_trial = conn.execute(
        "SELECT trial_id FROM trials WHERE session_id = ? AND is_practice = ? AND trial_order = ?",
        (session_id, is_practice, trial_order),
    ).fetchone()
    if existing_trial is not None:
        raise ValueError(f"پاسخ‌های آزمایش شماره {trial_order + 1} پیش‌تر برای این نشست ثبت شده است (جلوگیری از ثبت تکراری).")

    trial_id = f"TRL-{session_id}-{'P' if is_practice else 'M'}{trial_order:02d}"
    trial_status = str(payload.get("trial_status", "completed"))
    if trial_status not in ("completed", "timed_out", "aborted", "in_progress"):
        trial_status = "completed"

    now = utc_now_iso()
    conn.execute(
        """
        INSERT INTO trials (
            trial_id, session_id, stimulus_id, trial_order, is_practice,
            video_load_ok, video_error_msg, video_started_ms, video_ended_ms,
            video_duration_measured_ms, replay_count, pause_count,
            browser_focus_losses, trial_status, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            trial_id,
            session_id,
            stimulus_id,
            trial_order,
            is_practice,
            1 if payload.get("video_load_ok", True) else 0,
            str(payload.get("video_error_msg", "")),
            float(payload.get("video_started_ms", 0.0)),
            float(payload.get("video_ended_ms", 0.0)),
            float(payload.get("video_duration_measured_ms", 0.0)),
            int(payload.get("replay_count", 0)),
            int(payload.get("pause_count", 0)),
            int(payload.get("browser_focus_losses", 0)),
            trial_status,
            now,
        ),
    )

    if not payload.get("video_load_ok", True):
        log_event(
            conn,
            "stimulus_playback_error",
            actor_role,
            "trial",
            trial_id,
            f"Playback fallback/error on {stimulus_id}: {payload.get('video_error_msg', '')}",
        )

    ans_rows = conn.execute(
        "SELECT * FROM stimulus_correct_answers WHERE stimulus_id = ?",
        (stimulus_id,),
    ).fetchall()
    ans_map = {r["question_id"]: dict(r) for r in ans_rows}

    submitted_list = payload.get("responses") or []
    for item in submitted_list:
        qid = str(item.get("question_id", ""))
        qcfg = questions_by_id.get(qid, {"text": qid, "type": "single_choice"})
        sel_raw = str(item.get("selected_answer_raw", "")).strip()
        txt_raw = str(item.get("free_text_raw", "")).strip()
        is_missing = 1 if item.get("is_missing") or (not sel_raw and not txt_raw) else 0
        is_timed_out = 1 if item.get("is_timed_out") else 0
        is_aborted = 1 if item.get("is_aborted") or trial_status == "aborted" else 0

        shown_ms = float(item.get("question_shown_ms", 0.0))
        sub_ms = float(item.get("response_submitted_ms", 0.0))
        rt_ms = item.get("reaction_time_ms")
        if rt_ms is None and sub_ms > shown_ms > 0:
            rt_ms = round(sub_ms - shown_ms, 2)
        if is_missing or is_timed_out or is_aborted:
            # Missing / aborted may keep recorded latency only if explicitly provided, else None
            if rt_ms is not None and float(rt_ms) <= 0:
                rt_ms = None

        gt = ans_map.get(qid, {"correct_value": "not_applicable", "is_applicable": 0})
        is_app = int(gt.get("is_applicable", 0))
        corr_val = str(gt.get("correct_value", "not_applicable"))

        # Strict scoring integrity rule:
        # Missing, timed out, aborted, open-ended q1, or not_applicable -> is_correct IS NULL (never coerced to 0!)
        is_correct: int | None
        if is_missing or is_timed_out or is_aborted or is_app == 0 or qid == "q1" or corr_val == "not_applicable":
            is_correct = None
        else:
            is_correct = 1 if sel_raw == corr_val else 0

        conn.execute(
            """
            INSERT INTO responses (
                trial_id, session_id, participant_id, stimulus_id, question_id,
                question_text_snapshot, selected_answer_raw, free_text_raw,
                is_missing, is_timed_out, is_aborted,
                question_shown_ms, response_submitted_ms, reaction_time_ms, timing_method,
                correct_answer_snapshot, is_applicable_snapshot, is_correct, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                trial_id,
                session_id,
                s_row["participant_id"],
                stimulus_id,
                qid,
                str(qcfg.get("text", qid)),
                sel_raw,
                txt_raw,
                is_missing,
                is_timed_out,
                is_aborted,
                shown_ms,
                sub_ms,
                float(rt_ms) if rt_ms is not None else None,
                str(item.get("timing_method", "performance.now_ui_question")),
                corr_val,
                is_app,
                is_correct,
                now,
            ),
        )

    # Update session progress cleanly
    if is_practice:
        prac_order = json.loads(s_row["practice_order_json"] or "[]")
        done_p = conn.execute(
            "SELECT COUNT(*) AS c FROM trials WHERE session_id = ? AND is_practice = 1",
            (session_id,),
        ).fetchone()["c"]
        if done_p >= len(prac_order):
            conn.execute("UPDATE sessions SET practice_completed = 1 WHERE session_id = ?", (session_id,))
    else:
        main_order = json.loads(s_row["stimulus_order_json"] or "[]")
        next_idx = trial_order + 1
        if trial_status == "aborted":
            conn.execute(
                "UPDATE sessions SET status = 'aborted', current_trial_index = ?, abort_reason = ? WHERE session_id = ?",
                (next_idx, str(payload.get("abort_reason", "User aborted during trial")), session_id),
            )
        elif next_idx >= len(main_order):
            conn.execute(
                "UPDATE sessions SET status = 'completed', current_trial_index = ?, completed_at = ? WHERE session_id = ?",
                (next_idx, now, session_id),
            )
        else:
            conn.execute(
                "UPDATE sessions SET current_trial_index = ? WHERE session_id = ?",
                (next_idx, session_id),
            )

    conn.commit()
    return get_session_participant_state(conn, session_id)


def update_session_status(
    conn: sqlite3.Connection,
    session_id: str,
    status: str,
    reason: str = "",
    actor_role: str = "experimenter",
) -> dict[str, Any]:
    if status not in ("in_progress", "paused", "completed", "aborted"):
        raise ValueError("وضعیت نشست نامعتبر است.")
    now = utc_now_iso()
    if status == "aborted":
        conn.execute(
            "UPDATE sessions SET status = ?, abort_reason = ?, completed_at = ? WHERE session_id = ?",
            (status, reason, now, session_id),
        )
    elif status == "completed":
        conn.execute(
            "UPDATE sessions SET status = ?, completed_at = ? WHERE session_id = ?",
            (status, now, session_id),
        )
    else:
        conn.execute("UPDATE sessions SET status = ? WHERE session_id = ?", (status, session_id))
    log_event(conn, f"session_{status}", actor_role, "session", session_id, f"Session {session_id} -> {status}: {reason}")
    conn.commit()
    return get_session_participant_state(conn, session_id)


def code_or_audit_response(
    conn: sqlite3.Connection,
    response_id: int,
    updates: dict[str, Any],
    reason: str,
    actor_role: str = "analyst",
) -> dict[str, Any]:
    """Never overwrite selected_answer_raw/free_text_raw; supports qualitative coding & audited scoring notes."""
    row = conn.execute("SELECT * FROM responses WHERE response_id = ?", (int(response_id),)).fetchone()
    if not row:
        raise ValueError(f"رکورد پاسخ {response_id} یافت نشد.")
    if not str(reason).strip():
        raise ValueError("ثبت دلیل تغییر یا کدگذاری در ممیزی (Audit Log) الزامی است.")

    now = utc_now_iso()
    editable_fields = ("qualitative_category", "qualitative_coder", "qualitative_note", "is_correct")
    for f in editable_fields:
        if f in updates:
            old_val = str(row[f])
            new_val = updates[f]
            if f == "is_correct":
                new_db_val = None if new_val is None else int(new_val)
            else:
                new_db_val = str(new_val)
            if str(new_db_val) != old_val:
                conn.execute(f"UPDATE responses SET {f} = ? WHERE response_id = ?", (new_db_val, int(response_id)))
                conn.execute(
                    """
                    INSERT INTO response_audit_log (response_id, action, field_name, old_value, new_value, reason, changed_by_role, changed_at)
                    VALUES (?, 'update', ?, ?, ?, ?, ?, ?)
                    """,
                    (int(response_id), f, old_val, str(new_db_val), reason.strip(), actor_role, now),
                )
    log_event(conn, "response_audited", actor_role, "response", str(response_id), f"Audited response {response_id}: {reason}")
    conn.commit()
    updated = conn.execute("SELECT * FROM responses WHERE response_id = ?", (int(response_id),)).fetchone()
    return dict(updated)


def list_audit_and_event_logs(conn: sqlite3.Connection, limit: int = 100) -> dict[str, Any]:
    events = [
        dict(r)
        for r in conn.execute("SELECT * FROM event_logs ORDER BY log_id DESC LIMIT ?", (int(limit),)).fetchall()
    ]
    audits = [
        dict(r)
        for r in conn.execute("SELECT * FROM response_audit_log ORDER BY audit_id DESC LIMIT ?", (int(limit),)).fetchall()
    ]
    return {"event_logs": events, "response_audit_log": audits}
