"""Automated tests for the human behavioral experiment & clinical research engine (study_core)."""

from __future__ import annotations

from pathlib import Path

import openpyxl
import pandas as pd
import pytest

from study_core.api_dispatch import dispatch_study_action
from study_core.db import connect_db, get_research_dirs
from study_core.stimuli_generator import synthesize_locomotion_trajectories


def test_locomotion_direction_and_scrambling():
    coords_r, _ = synthesize_locomotion_trajectories(activity="walking", direction_screen="right", gait_freq_hz=0.8, coherence="coherent", seed=10)
    coords_l, _ = synthesize_locomotion_trajectories(activity="walking", direction_screen="left", gait_freq_hz=0.8, coherence="coherent", seed=10)
    coords_scr, _ = synthesize_locomotion_trajectories(activity="walking", direction_screen="not_applicable", gait_freq_hz=1.0, coherence="scrambled", seed=10)

    dx_right = float(coords_r[-1, :, 0].mean() - coords_r[0, :, 0].mean())
    dx_left = float(coords_l[-1, :, 0].mean() - coords_l[0, :, 0].mean())
    dx_scr = abs(float(coords_scr[-1, :, 0].mean() - coords_scr[0, :, 0].mean()))

    assert dx_right > 40.0, f"Right walker should progress +x on screen, got {dx_right}"
    assert dx_left < -40.0, f"Left walker should progress -x on screen, got {dx_left}"
    assert dx_scr < 25.0, f"Scrambled stimulus should not translate cleanly across screen, got {dx_scr}"


def test_full_study_lifecycle_isolation_backup_and_exports(tmp_path: Path):
    base = tmp_path / "workspace"

    # 1. Settings & seed 12+2 stimuli
    res_set = dispatch_study_action("settings_get", {}, base_data_dir=base)
    assert res_set["settings"]["target_hc"] == 5
    assert res_set["settings"]["target_pdd"] == 25
    assert len(res_set["settings"]["questions"]) == 5

    seed_res = dispatch_study_action("stimuli_seed", {}, base_data_dir=base)
    assert seed_res["created_count"] == 14
    assert seed_res["balance"]["total_validated_stimuli"] == 12
    assert seed_res["balance"]["is_factorial_balanced"] is True
    assert seed_res["balance"]["has_controls"] is True
    assert seed_res["balance"]["meets_minimum_10_stimuli"] is True

    # 2. Register participants (consent gate + PII segregation + TEST/SYNTHETIC flag)
    no_consent = dispatch_study_action(
        "participant_register",
        {"group_type": "HC", "consent_confirmed": False, "age": 66, "is_synthetic_test": True},
        base_data_dir=base,
    )["participant"]
    with pytest.raises(ValueError, match="رضایت"):
        dispatch_study_action("session_start", {"participant_id": no_consent["participant_id"]}, base_data_dir=base)

    # Register synthetic cohort (2 HC, 2 PDD) with restricted PII sentinel that MUST NEVER leak into analytical exports
    sentinel_secret = "RESTRICTED_HOSPITAL_FILE_998877"
    hc_ids = []
    pdd_ids = []
    for i in range(2):
        hc = dispatch_study_action(
            "participant_register",
            {
                "group_type": "HC",
                "consent_confirmed": True,
                "age": 65 + i,
                "cognitive_test_name": "MoCA",
                "cognitive_score": 28 - i,
                "is_synthetic_test": True,
                "restricted_pii": {"hospital_record_code": sentinel_secret, "restricted_label": "SECRET_NAME_DO_NOT_EXPORT"},
            },
            actor_role="principal_investigator",
            base_data_dir=base,
        )["participant"]
        hc_ids.append(hc["participant_id"])
        assert hc["restricted_pii"]["hospital_record_code"] == sentinel_secret

        pdd = dispatch_study_action(
            "participant_register",
            {
                "group_type": "PDD",
                "consent_confirmed": True,
                "legal_rep_consent": True,
                "clinical_diagnosis_confirmed": True,
                "age": 71 + i,
                "cognitive_test_name": "MMSE",
                "cognitive_score": 18 + i,
                "is_synthetic_test": True,
            },
            actor_role="researcher",
            base_data_dir=base,
        )["participant"]
        pdd_ids.append(pdd["participant_id"])

    # Verify researcher role cannot inspect restricted_pii
    hc_as_researcher = dispatch_study_action(
        "participants_list", {"include_synthetic": True}, actor_role="researcher", base_data_dir=base
    )["participants"]
    assert all(p["restricted_pii"] is None for p in hc_as_researcher)

    # 3. Deterministic randomization + participant payload safety
    s1 = dispatch_study_action("session_start", {"participant_id": hc_ids[0], "random_seed": 777}, base_data_dir=base)["session"]
    s2 = dispatch_study_action("session_start", {"participant_id": hc_ids[1], "random_seed": 777}, base_data_dir=base)["session"]
    assert [m["stimulus_id"] for m in s1["main_stimuli"]] == [m["stimulus_id"] for m in s2["main_stimuli"]]
    # Ensure participant state NEVER exposes correct_answers
    assert all("correct_answers" not in m for m in s1["main_stimuli"])

    # Fetch ground-truth for verification simulation
    stims = {
        s["stimulus_id"]: s
        for s in dispatch_study_action("stimuli_list", {"include_answers": True}, base_data_dir=base)["stimuli"]
    }

    # Submit trials for all 4 synthetic subjects (HC mostly accurate, PDD lower accuracy + 1 missing trial)
    all_subs = [(pid, True) for pid in hc_ids] + [(pid, False) for pid in pdd_ids]
    first_resp_id = None
    for pid, is_hc in all_subs:
        sess = dispatch_study_action("session_start", {"participant_id": pid, "random_seed": 123}, base_data_dir=base)["session"]
        for t_idx, item in enumerate(sess["main_stimuli"]):
            sid = item["stimulus_id"]
            gt = stims[sid]["correct_answers"]
            responses = []
            for q in sess["questions"]:
                qid = q["id"]
                if qid == "q1":
                    responses.append({
                        "question_id": "q1",
                        "free_text_raw": "یک فرد در حال راه رفتن" if gt["q2"]["correct_value"] == "بله" else "نقاط پراکنده نامنظم",
                        "question_shown_ms": 1000.0,
                        "response_submitted_ms": 2800.0 if is_hc else 4200.0,
                    })
                    continue

                # Force missing response check on PDD subject trial 0 Q3
                if (not is_hc) and t_idx == 0 and qid == "q3":
                    responses.append({
                        "question_id": qid,
                        "selected_answer_raw": "",
                        "is_missing": True,
                        "question_shown_ms": 1000.0,
                        "response_submitted_ms": 1000.0,
                    })
                    continue

                if gt[qid]["is_applicable"]:
                    ans_val = gt[qid]["correct_value"] if (is_hc or t_idx % 2 == 0) else next(o for o in q["options"] if o != gt[qid]["correct_value"])
                else:
                    # Non-applicable control stimulus: user still answers Q3-Q5 naturally
                    ans_val = q["options"][0]

                responses.append({
                    "question_id": qid,
                    "selected_answer_raw": ans_val,
                    "question_shown_ms": 1000.0,
                    "response_submitted_ms": 2100.0 if is_hc else 3500.0,
                })

            sess = dispatch_study_action(
                "session_submit_trial",
                {
                    "session_id": sess["session_id"],
                    "stimulus_id": sid,
                    "trial_order": t_idx,
                    "is_practice": False,
                    "video_load_ok": True,
                    "responses": responses,
                },
                base_data_dir=base,
            )["session"]

        assert sess["status"] == "completed"

    # Anti-duplication check: re-submitting trial 0 must fail cleanly
    with pytest.raises(ValueError, match="تکراری"):
        dispatch_study_action(
            "session_submit_trial",
            {
                "session_id": s1["session_id"],
                "stimulus_id": s1["main_stimuli"][0]["stimulus_id"],
                "trial_order": 0,
                "is_practice": False,
                "responses": [],
            },
            base_data_dir=base,
        )

    # 4. Verify real-only strict filter refuses to report synthetic fixtures as real data!
    real_stats = dispatch_study_action("behavioral_analysis", {"include_synthetic": False}, base_data_dir=base)
    assert real_stats["total_responses_analyzed"] == 0
    assert real_stats["active_real_subjects"] == {"HC": 0, "PDD": 0}

    # Verify real-only comparison engine refuses correlation/fitting when real data empty
    comp_real = dispatch_study_action("compare_human_model", {"include_synthetic": False}, base_data_dir=base)
    assert comp_real["data_sufficiency"] == "insufficient"

    # 5. Verify synthetic audit mode aggregates per subject cleanly (n_subjects=2 HC vs 2 PDD, NOT 24 trials!)
    syn_stats = dispatch_study_action("behavioral_analysis", {"include_synthetic": True}, base_data_dir=base)
    q2_cmp = next(q for q in syn_stats["question_comparisons"] if q["question_id"] == "q2")
    assert q2_cmp["hc_n_subjects"] == 2
    assert q2_cmp["pdd_n_subjects"] == 2
    assert q2_cmp["hc_mean"] > q2_cmp["pdd_mean"]

    # Verify missing response was marked NULL (not counted as wrong in q3)
    dirs = get_research_dirs(base)
    with connect_db(dirs["db_path"]) as conn:
        miss_rows = conn.execute("SELECT is_missing, is_correct FROM responses WHERE is_missing = 1").fetchall()
        assert len(miss_rows) == 2  # 2 PDD subjects each had 1 forced missing response on Q3
        assert all(r["is_correct"] is None for r in miss_rows)
        first_resp_id = conn.execute("SELECT response_id FROM responses WHERE question_id='q1' LIMIT 1").fetchone()["response_id"]

    # 6. Audit coding on Q1 preserves raw text and writes audit log
    audited = dispatch_study_action(
        "response_audit",
        {
            "response_id": first_resp_id,
            "updates": {"qualitative_category": "human_action", "qualitative_coder": "CODER_01", "qualitative_note": "Clear human gait mention"},
            "reason": "Initial qualitative coding pass",
        },
        actor_role="analyst",
        base_data_dir=base,
    )["response"]
    assert audited["qualitative_category"] == "human_action"
    logs = dispatch_study_action("audit_logs", {}, base_data_dir=base)
    assert len(logs["response_audit_log"]) >= 1

    # 7. Export bundle & verify zero PII leakage in CSV & Excel
    exp = dispatch_study_action("export_bundle", {"include_synthetic": True}, base_data_dir=base)
    raw_csv_text = Path(exp["files"]["raw_csv"]).read_text(encoding="utf-8-sig")
    assert sentinel_secret not in raw_csv_text
    assert "SECRET_NAME_DO_NOT_EXPORT" not in raw_csv_text

    wb = openpyxl.load_workbook(exp["files"]["xlsx"])
    assert "Data_Dictionary" in wb.sheetnames
    assert "Cluster_Question_Stats" in wb.sheetnames
    assert Path(exp["files"]["figures"]["fig_b1_hc_vs_pdd_behavioral.png"]).exists()

    # 8. Backup & Restore roundtrip
    bak = dispatch_study_action("backup_create", {"reason": "test_snapshot"}, base_data_dir=base)
    assert bak["created"] is True
    baks = dispatch_study_action("backup_list", {}, base_data_dir=base)["backups"]
    assert any(b["filename"] == bak["filename"] for b in baks)
    restored = dispatch_study_action("backup_restore", {"filename": bak["filename"]}, base_data_dir=base)
    assert restored["restored"] is True


def test_virtual_cohort_25_pdd_5_hc_auto_exam_and_exports(tmp_path: Path):
    base = tmp_path / "virt_workspace"

    # Bootstrap automatically creates 25 varied PDD + 5 varied HC and runs all exams
    boot = dispatch_study_action(
        "virtual_cohort_bootstrap",
        {"n_pdd": 25, "n_hc": 5, "seed": 42},
        base_data_dir=base,
    )
    assert boot["skipped_because_existing"] is False
    assert boot["created_hc"] == 5
    assert boot["created_pdd"] == 25
    assert boot["completed_sessions"] == 30
    assert boot["total_virtual_responses"] >= 30 * 12 * 5

    # Verify clinical heterogeneity across PDD patients
    parts = dispatch_study_action("participants_list", {"include_synthetic": True}, base_data_dir=base)["participants"]
    pdd_parts = [p for p in parts if p["group_type"] == "PDD"]
    hc_parts = [p for p in parts if p["group_type"] == "HC"]
    assert len(pdd_parts) == 25
    assert len(hc_parts) == 5
    assert len({p["age"] for p in pdd_parts}) >= 8
    assert len({p["cognitive_score"] for p in pdd_parts}) >= 6
    assert len({p["disease_stage"] for p in pdd_parts}) >= 4
    assert len({p["medication_state"] for p in pdd_parts}) >= 2

    # Register a manual real participant and verify it is NOT deleted on virtual cohort regeneration
    manual = dispatch_study_action(
        "participant_register",
        {
            "group_type": "PDD",
            "consent_confirmed": True,
            "clinical_diagnosis_confirmed": True,
            "age": 70,
            "cognitive_test_name": "MoCA",
            "cognitive_score": 16,
            "disease_stage": "H&Y Stage 3",
            "is_synthetic_test": False,
        },
        base_data_dir=base,
    )["participant"]
    assert manual["participant_id"] == "PDD-001"

    # Optional model auto-complete on manual participant works
    auto_one = dispatch_study_action(
        "participant_auto_complete", {"participant_id": manual["participant_id"]}, base_data_dir=base
    )
    assert auto_one["auto_completion"]["status"] == "completed"

    # Regenerate virtual cohort: manual participant PDD-001 stays intact!
    regen = dispatch_study_action(
        "virtual_cohort_generate",
        {"n_pdd": 25, "n_hc": 5, "seed": 99, "overwrite": True},
        base_data_dir=base,
    )
    assert regen["created_pdd"] == 25
    parts_after = dispatch_study_action("participants_list", {"include_synthetic": True}, base_data_dir=base)["participants"]
    assert any(p["participant_id"] == "PDD-001" for p in parts_after)

    # Verify statistical aggregation & bundle export with synthetic 5 vs 25 cohort
    stats = dispatch_study_action("behavioral_analysis", {"include_synthetic": True}, base_data_dir=base)
    q2 = next(q for q in stats["question_comparisons"] if q["question_id"] == "q2")
    assert q2["hc_n_subjects"] == 5
    assert q2["pdd_n_subjects"] >= 25
    assert q2["hc_mean"] > q2["pdd_mean"]

    exp = dispatch_study_action("export_bundle", {"include_synthetic": True}, base_data_dir=base)
    assert Path(exp["files"]["xlsx"]).exists()
    assert Path(exp["files"]["raw_csv"]).exists()
    assert Path(exp["files"]["pdf_en"]).exists()
    assert Path(exp["files"]["figures"]["fig_b1_hc_vs_pdd_behavioral.png"]).exists()


def test_q1_collect_contexts_and_apply_ai_texts(tmp_path: Path):
    base = tmp_path / "ai_q1_ws"
    dispatch_study_action(
        "virtual_cohort_bootstrap",
        {"n_pdd": 2, "n_hc": 1, "seed": 7, "include_practice": False},
        base_data_dir=base,
    )
    ctx = dispatch_study_action(
        "q1_collect_contexts",
        {"include_synthetic": True, "include_practice": False},
        base_data_dir=base,
    )
    assert len(ctx["participants"]) == 3
    assert ctx["total_trials"] == 3 * 12

    first_p = ctx["participants"][0]
    first_trial = first_p["trials"][0]
    assert first_trial["ans_q2"] in ("بله", "خیر", "(بی‌پاسخ)")

    updates = [
        {
            "response_id": first_trial["response_id"],
            "free_text_raw": "فکر می‌کنم یک نفر به‌کندی به سمت راست راه می‌رود.",
        }
    ]
    applied = dispatch_study_action(
        "q1_apply_ai_texts",
        {"items": updates, "model_name": "gemini-4-hydrogen"},
        base_data_dir=base,
    )
    assert applied["updated_count"] == 1
    assert applied["samples"][0]["timing_method"] == "gemini_ai_q1"
    assert "به‌کندی" in applied["samples"][0]["free_text_raw"]

    stats = dispatch_study_action("behavioral_analysis", {"include_synthetic": True}, base_data_dir=base)
    matched = [r for r in stats["q1_qualitative_rows"] if r["response_id"] == first_trial["response_id"]]
    assert len(matched) == 1
    assert matched[0]["timing_method"] == "gemini_ai_q1"
    assert matched[0]["disease_stage"] is not None

    exp = dispatch_study_action("export_bundle", {"include_synthetic": True}, base_data_dir=base)
    html_fa_text = Path(exp["files"]["html_fa"]).read_text(encoding="utf-8")
    html_en_text = Path(exp["files"]["html_en"]).read_text(encoding="utf-8")
    md_fa_text = Path(exp["files"]["md_fa"]).read_text(encoding="utf-8")
    md_en_text = Path(exp["files"]["md_en"]).read_text(encoding="utf-8")

    assert "بخش ۵: نمونه پاسخ‌های تشریحی سوال اول (Q1)" in html_fa_text
    assert "gemini_ai_q1" in html_fa_text
    assert "B Nazanin" in html_fa_text and "12pt" in html_fa_text
    assert "Times New Roman" in html_en_text and "12pt" in html_en_text
    assert "واژه‌نامه" in md_fa_text
    assert "Plain-Language" in md_en_text

    wb = openpyxl.load_workbook(exp["files"]["xlsx"])
    assert "Plain_Language_Summary" in wb.sheetnames

    pdf_en_bytes = Path(exp["files"]["pdf_en"]).read_bytes()
    assert pdf_en_bytes.startswith(b"%PDF")
    if exp["files"].get("pdf_fa"):
        pdf_fa_bytes = Path(exp["files"]["pdf_fa"]).read_bytes()
        assert pdf_fa_bytes.startswith(b"%PDF")


def test_custom_cohort_sizes_and_offline_q1(tmp_path: Path):
    base = tmp_path / "custom_cohort_ws"

    # Generate custom size (e.g., 4 PDD + 6 HC) and sync study targets
    gen = dispatch_study_action(
        "virtual_cohort_generate",
        {"n_pdd": 4, "n_hc": 6, "seed": 19, "overwrite": True, "include_practice": False, "sync_targets": True},
        base_data_dir=base,
    )
    assert gen["created_pdd"] == 4
    assert gen["created_hc"] == 6
    assert gen["settings"]["target_pdd"] == 4
    assert gen["settings"]["target_hc"] == 6

    # Generate clinically tailored Q1 open-text answers offline (zero VPN/API needed)
    off = dispatch_study_action(
        "q1_generate_offline",
        {"include_synthetic": True, "include_practice": False, "seed": 21},
        base_data_dir=base,
    )
    assert off["updated_count"] == 10 * 12
    assert off["model"] == "offline_clinical_synthesizer"
    assert len(off["samples"]) >= 2
    assert all(s["timing_method"] == "offline_clinical_q1" for s in off["samples"])

    # Verify exported HTML headings reflect dynamic cohort sizes (4 PDD vs 6 HC)
    exp = dispatch_study_action("export_bundle", {"include_synthetic": True}, base_data_dir=base)
    html_en = Path(exp["files"]["html_en"]).read_text(encoding="utf-8")
    assert "6 Healthy vs 4 PDD" in html_en



