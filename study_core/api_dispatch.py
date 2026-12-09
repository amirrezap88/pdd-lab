"""Shared JSON dispatcher bridging Express (server.ts), Electron (backend_server.py), and tests."""

from __future__ import annotations

import math
from pathlib import Path
from typing import Any

from study_core.behavioral_stats import compute_behavioral_analysis
from study_core.comparison_engine import compare_human_vs_computational
from study_core.db import (
    ALLOWED_ROLES,
    connect_db,
    create_database_backup,
    get_research_dirs,
    get_study_settings,
    init_study_db,
    list_database_backups,
    restore_database_backup,
    update_study_settings,
)
from study_core.experiment_engine import (
    DATA_DICTIONARY,
    code_or_audit_response,
    get_participant,
    get_recruitment_progress,
    get_session_participant_state,
    list_audit_and_event_logs,
    list_participants,
    register_participant,
    start_or_resume_session,
    submit_trial_and_responses,
    update_participant,
    update_session_status,
)
from study_core.stimuli_generator import (
    check_design_balance,
    generate_custom_stimulus,
    get_stimulus,
    import_uploaded_stimulus,
    list_stimuli,
    seed_standard_library,
    update_stimulus_metadata_and_answers,
)
from study_core.reports_export import export_study_bundle
from study_core.virtual_cohort import (
    apply_ai_q1_responses,
    auto_complete_participant_session,
    collect_q1_trial_contexts,
    generate_and_run_virtual_cohort,
    offline_generate_q1_responses,
)


def _sanitize_json_numbers(val: Any) -> Any:
    if isinstance(val, float):
        return val if math.isfinite(val) else None
    if isinstance(val, dict):
        return {k: _sanitize_json_numbers(v) for k, v in val.items()}
    if isinstance(val, list):
        return [_sanitize_json_numbers(v) for v in val]
    if isinstance(val, tuple):
        return [_sanitize_json_numbers(v) for v in val]
    return val


def dispatch_study_action(
    action: str,
    payload: dict[str, Any] | None = None,
    actor_role: str = "researcher",
    base_data_dir: str | Path | None = None,
) -> dict[str, Any]:
    return _sanitize_json_numbers(
        _dispatch_study_action_impl(
            action=action,
            payload=payload,
            actor_role=actor_role,
            base_data_dir=base_data_dir,
        )
    )


def _dispatch_study_action_impl(
    action: str,
    payload: dict[str, Any] | None = None,
    actor_role: str = "researcher",
    base_data_dir: str | Path | None = None,
) -> dict[str, Any]:
    req = payload or {}
    role = actor_role if actor_role in ALLOWED_ROLES else "researcher"
    dirs = get_research_dirs(base_data_dir)
    init_study_db(dirs["db_path"], dirs["backups_dir"])

    if action == "backup_list":
        return {"backups": list_database_backups(dirs["backups_dir"])}

    if action == "backup_create":
        return create_database_backup(
            dirs["db_path"],
            dirs["backups_dir"],
            reason=str(req.get("reason", "manual")),
        )

    if action == "backup_restore":
        return restore_database_backup(
            dirs["db_path"],
            dirs["backups_dir"],
            backup_filename=str(req.get("filename", "")),
        )

    with connect_db(dirs["db_path"]) as conn:
        if action == "settings_get":
            return {
                "settings": get_study_settings(conn),
                "recruitment": get_recruitment_progress(conn),
                "data_dictionary": DATA_DICTIONARY,
            }

        if action == "settings_update":
            if role not in ("researcher", "principal_investigator"):
                raise PermissionError("تغییر تنظیمات پروتکل تنها برای پژوهشگر یا مجری طرح مجاز است.")
            return {"settings": update_study_settings(conn, req, actor_role=role)}

        if action == "stimuli_seed":
            return seed_standard_library(
                conn,
                dirs["stimuli_dir"],
                overwrite=bool(req.get("overwrite", False)),
                actor_role=role,
            )

        if action == "stimuli_list":
            include_ans = bool(req.get("include_answers", True))
            if role == "experimenter" and req.get("participant_safe", False):
                include_ans = False
            return {
                "stimuli": list_stimuli(
                    conn,
                    include_answers=include_ans,
                    active_only=bool(req.get("active_only", False)),
                    exclude_pilot_only=bool(req.get("exclude_pilot_only", False)),
                ),
                "balance": check_design_balance(conn),
            }

        if action == "stimulus_get":
            return {
                "stimulus": get_stimulus(
                    conn,
                    str(req["stimulus_id"]),
                    include_answers=bool(req.get("include_answers", True)),
                    include_trajectories=bool(req.get("include_trajectories", True)),
                )
            }

        if action == "stimulus_generate":
            return {"stimulus": generate_custom_stimulus(conn, dirs["stimuli_dir"], req, actor_role=role)}

        if action == "stimulus_import":
            src = Path(str(req["file_path"])).resolve()
            return {"stimulus": import_uploaded_stimulus(conn, dirs["stimuli_dir"], src, req, actor_role=role)}

        if action == "stimulus_update":
            return {
                "stimulus": update_stimulus_metadata_and_answers(
                    conn, str(req["stimulus_id"]), req, actor_role=role
                ),
                "balance": check_design_balance(conn),
            }

        if action == "participants_list":
            return {
                "participants": list_participants(
                    conn,
                    include_synthetic=bool(req.get("include_synthetic", True)),
                    actor_role=role,
                ),
                "recruitment": get_recruitment_progress(conn),
            }

        if action == "participant_register":
            return {
                "participant": register_participant(conn, req, actor_role=role),
                "recruitment": get_recruitment_progress(conn),
            }

        if action == "participant_update":
            return {
                "participant": update_participant(conn, str(req["participant_id"]), req, actor_role=role),
                "recruitment": get_recruitment_progress(conn),
            }

        if action == "virtual_cohort_bootstrap":
            existing_total = conn.execute("SELECT COUNT(*) AS c FROM participants").fetchone()["c"]
            if existing_total > 0:
                return {
                    "skipped_because_existing": True,
                    "existing_total": int(existing_total),
                    "recruitment": get_recruitment_progress(conn),
                }
            res = generate_and_run_virtual_cohort(
                conn,
                dirs["stimuli_dir"],
                n_pdd=int(req.get("n_pdd", 25)),
                n_hc=int(req.get("n_hc", 5)),
                seed=int(req.get("seed", 42)),
                overwrite_existing_virtual=False,
                include_practice=bool(req.get("include_practice", True)),
                actor_role=role,
            )
            res["recruitment"] = get_recruitment_progress(conn)
            return res

        if action == "virtual_cohort_generate":
            res = generate_and_run_virtual_cohort(
                conn,
                dirs["stimuli_dir"],
                n_pdd=int(req.get("n_pdd", 25)),
                n_hc=int(req.get("n_hc", 5)),
                seed=int(req.get("seed", 42)),
                overwrite_existing_virtual=bool(req.get("overwrite", True)),
                include_practice=bool(req.get("include_practice", True)),
                sync_targets=bool(req.get("sync_targets", False)),
                actor_role=role,
            )
            res["recruitment"] = get_recruitment_progress(conn)
            res["settings"] = get_study_settings(conn)
            return res

        if action == "participant_auto_complete":
            res = auto_complete_participant_session(
                conn,
                dirs["stimuli_dir"],
                participant_id=str(req["participant_id"]),
                seed=int(req["seed"]) if req.get("seed") is not None else None,
                include_practice=bool(req.get("include_practice", True)),
                actor_role=role,
            )
            return {
                "auto_completion": res,
                "participant": get_participant(conn, str(req["participant_id"]), actor_role=role),
                "recruitment": get_recruitment_progress(conn),
            }

        if action == "q1_collect_contexts":
            return collect_q1_trial_contexts(
                conn,
                participant_id=str(req["participant_id"]) if req.get("participant_id") else None,
                include_synthetic=bool(req.get("include_synthetic", True)),
                include_practice=bool(req.get("include_practice", True)),
            )

        if action == "q1_apply_ai_texts":
            return apply_ai_q1_responses(
                conn,
                items=list(req.get("items") or []),
                model_name=str(req.get("model_name") or "gemini-4-hydrogen"),
                actor_role=role,
            )

        if action == "q1_generate_offline":
            return offline_generate_q1_responses(
                conn,
                participant_id=str(req["participant_id"]) if req.get("participant_id") else None,
                include_synthetic=bool(req.get("include_synthetic", True)),
                include_practice=bool(req.get("include_practice", True)),
                seed=int(req.get("seed", 42)),
                actor_role=role,
            )

        if action == "session_start":
            return {"session": start_or_resume_session(conn, req, actor_role=role)}

        if action == "session_state":
            return {"session": get_session_participant_state(conn, str(req["session_id"]))}

        if action == "session_submit_trial":
            return {"session": submit_trial_and_responses(conn, req, actor_role=role)}

        if action == "session_status":
            return {
                "session": update_session_status(
                    conn,
                    str(req["session_id"]),
                    str(req["status"]),
                    reason=str(req.get("reason", "")),
                    actor_role=role,
                )
            }

        if action == "behavioral_analysis":
            return compute_behavioral_analysis(conn, req)

        if action == "response_audit":
            return {
                "response": code_or_audit_response(
                    conn,
                    int(req["response_id"]),
                    req.get("updates") or {},
                    reason=str(req.get("reason", "")),
                    actor_role=role,
                )
            }

        if action == "compare_human_model":
            return compare_human_vs_computational(
                conn,
                pdd_preset=str(req.get("pdd_preset", "moderate")),
                include_synthetic=bool(req.get("include_synthetic", False)),
                run_loocv_fit=bool(req.get("run_loocv_fit", False)),
                seed=int(req.get("seed", 42)),
            )

        if action == "export_bundle":
            return export_study_bundle(
                conn,
                dirs["exports_dir"],
                include_synthetic=bool(req.get("include_synthetic", False)),
                pdd_preset=str(req.get("pdd_preset", "moderate")),
            )

        if action == "audit_logs":
            return list_audit_and_event_logs(conn, limit=int(req.get("limit", 100)))

    raise ValueError(f"Unknown study action: {action}")
