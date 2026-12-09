"""Clustered (participant-level) behavioral data analyzer for HC vs PDD human experiments.

Guarantees:
1. Excludes TEST/SYNTHETIC fixtures (`is_synthetic_test = 1`) unless explicitly toggled for test/audit.
2. Excludes practice trials (`is_practice = 1`).
3. Never coerces missing/timed-out/aborted/not_applicable into wrong (0).
4. Uses participant-level aggregation (clustered inference respecting repeated trials per participant).
5. Explicitly discloses statistical assumptions, primary vs sensitivity RT filtering, and power limitations.
"""

from __future__ import annotations

import sqlite3
from typing import Any

import numpy as np
from scipy import stats

from study_core.db import get_study_settings
from study_core.experiment_engine import get_recruitment_progress


def _hedges_g(x: np.ndarray, y: np.ndarray) -> float:
    nx, ny = len(x), len(y)
    if nx < 2 or ny < 2:
        return 0.0
    vx, vy = float(np.var(x, ddof=1)), float(np.var(y, ddof=1))
    pooled_var = ((nx - 1) * vx + (ny - 1) * vy) / max(1, nx + ny - 2)
    if pooled_var <= 1e-12:
        return 0.0
    d = (float(np.mean(x)) - float(np.mean(y))) / np.sqrt(pooled_var)
    j = 1.0 - (3.0 / max(1.0, 4.0 * (nx + ny) - 9.0))
    return float(d * j)


def _rank_biserial_from_u(u_stat: float, nx: int, ny: int) -> float:
    if nx <= 0 or ny <= 0:
        return 0.0
    # Signed rank-biserial correlation: +1 means all X > Y, -1 means all Y > X
    return float(2.0 * u_stat / (nx * ny) - 1.0)


def _bootstrap_diff_ci(
    x: np.ndarray, y: np.ndarray, stat_fn=np.mean, n_boot: int = 1000, seed: int = 42
) -> list[float]:
    if len(x) == 0 or len(y) == 0:
        return [0.0, 0.0]
    rng = np.random.default_rng(seed)
    diffs = np.empty(n_boot, dtype=np.float64)
    for b in range(n_boot):
        xb = rng.choice(x, size=len(x), replace=True)
        yb = rng.choice(y, size=len(y), replace=True)
        diffs[b] = float(stat_fn(xb)) - float(stat_fn(yb))
    return [round(float(np.percentile(diffs, 2.5)), 4), round(float(np.percentile(diffs, 97.5)), 4)]


def _compare_two_subject_clusters(
    hc_vals: np.ndarray,
    pdd_vals: np.ndarray,
    metric_label: str,
    seed: int = 42,
) -> dict[str, Any]:
    nx, ny = len(hc_vals), len(pdd_vals)
    if nx < 2 or ny < 2:
        return {
            "metric": metric_label,
            "hc_n_subjects": int(nx),
            "pdd_n_subjects": int(ny),
            "hc_mean": round(float(np.mean(hc_vals)), 4) if nx > 0 else None,
            "hc_median": round(float(np.median(hc_vals)), 4) if nx > 0 else None,
            "hc_sd": round(float(np.std(hc_vals, ddof=1)), 4) if nx > 1 else None,
            "pdd_mean": round(float(np.mean(pdd_vals)), 4) if ny > 0 else None,
            "pdd_median": round(float(np.median(pdd_vals)), 4) if ny > 0 else None,
            "pdd_sd": round(float(np.std(pdd_vals, ddof=1)), 4) if ny > 1 else None,
            "test_used": "insufficient_subjects",
            "assumption_notes": "برای آزمون آماری بین‌گروهی حداقل ۲ شرکت‌کننده با داده معتبر در هر گروه مورد نیاز است.",
            "statistic": None,
            "p_value": None,
            "effect_size_name": "n/a",
            "effect_size": None,
            "diff_hc_minus_pdd": (
                round(float(np.mean(hc_vals) - np.mean(pdd_vals)), 4) if nx > 0 and ny > 0 else None
            ),
            "ci95_diff": None,
        }

    # Normality check (Shapiro-Wilk requires n >= 3)
    norm_ok = False
    norm_note = ""
    if nx >= 3 and ny >= 3 and np.std(hc_vals) > 1e-9 and np.std(pdd_vals) > 1e-9:
        try:
            _, p_nx = stats.shapiro(hc_vals)
            _, p_ny = stats.shapiro(pdd_vals)
            _, p_lev = stats.levene(hc_vals, pdd_vals)
            norm_ok = (p_nx >= 0.05) and (p_ny >= 0.05)
            norm_note = f"Shapiro p=({p_nx:.3f}, {p_ny:.3f}), Levene p={p_lev:.3f}"
        except Exception:
            norm_ok = False
            norm_note = "بررسی نرمالیتی با هشدار عددی مواجه شد; استفاده از آزمون ناپارامتری ایمن."
    else:
        norm_note = f"حجم نمونه کوچک یا واریانس صفر (HC n={nx}, PDD n={ny})؛ پیش‌فرض ناپارامتری اعمال شد."

    # Always compute Mann-Whitney U (robust for small unbalanced clinical sample like 5 vs 20)
    u_stat, p_u = stats.mannwhitneyu(hc_vals, pdd_vals, alternative="two-sided")
    r_rb = _rank_biserial_from_u(float(u_stat), nx, ny)
    # Also compute Welch t + Hedges' g if non-zero variance
    welch_p = None
    hedges = _hedges_g(hc_vals, pdd_vals)
    if np.std(hc_vals, ddof=1) > 1e-9 or np.std(pdd_vals, ddof=1) > 1e-9:
        _, welch_p = stats.ttest_ind(hc_vals, pdd_vals, equal_var=False)

    use_parametric = norm_ok and nx >= 5 and ny >= 5 and welch_p is not None and np.isfinite(welch_p)
    primary_test = "Welch t-test (Subject-Level)" if use_parametric else "Mann-Whitney U (Subject-Level Clustered)"
    primary_p = float(welch_p) if use_parametric else float(p_u)
    primary_stat = float(u_stat)
    eff_name = "Hedges g" if use_parametric else "Rank-Biserial r"
    eff_val = hedges if use_parametric else r_rb
    ci95 = _bootstrap_diff_ci(hc_vals, pdd_vals, stat_fn=np.mean if use_parametric else np.median, seed=seed)

    return {
        "metric": metric_label,
        "hc_n_subjects": int(nx),
        "pdd_n_subjects": int(ny),
        "hc_mean": round(float(np.mean(hc_vals)), 4),
        "hc_median": round(float(np.median(hc_vals)), 4),
        "hc_sd": round(float(np.std(hc_vals, ddof=1)), 4),
        "pdd_mean": round(float(np.mean(pdd_vals)), 4),
        "pdd_median": round(float(np.median(pdd_vals)), 4),
        "pdd_sd": round(float(np.std(pdd_vals, ddof=1)), 4),
        "test_used": primary_test,
        "assumption_notes": norm_note + " | تفکیک خوشه‌ای: میانگین/میانه سطح شرکت‌کننده برای جلوگیری از استقلال کاذب آزمایش‌ها.",
        "statistic": round(primary_stat, 4),
        "p_value": round(primary_p, 5),
        "mann_whitney_p": round(float(p_u), 5),
        "welch_t_p": round(float(welch_p), 5) if welch_p is not None and np.isfinite(welch_p) else None,
        "effect_size_name": eff_name,
        "effect_size": round(float(eff_val), 4),
        "hedges_g": round(float(hedges), 4),
        "rank_biserial_r": round(float(r_rb), 4),
        "diff_hc_minus_pdd": round(float(np.mean(hc_vals) - np.mean(pdd_vals)), 4),
        "ci95_diff": ci95,
    }


def _confusion_matrix_for_question(rows: list[dict[str, Any]], qid: str, labels: list[str]) -> dict[str, Any]:
    mat = {gt: {pred: 0 for pred in labels} for gt in labels}
    n_total = 0
    for r in rows:
        if (
            r["question_id"] == qid
            and r["is_applicable_snapshot"] == 1
            and r["is_missing"] == 0
            and r["is_timed_out"] == 0
            and r["is_aborted"] == 0
            and r["correct_answer_snapshot"] in mat
            and r["selected_answer_raw"] in mat[r["correct_answer_snapshot"]]
        ):
            mat[r["correct_answer_snapshot"]][r["selected_answer_raw"]] += 1
            n_total += 1
    return {"question_id": qid, "labels": labels, "matrix": mat, "n_scored": n_total}


def compute_behavioral_analysis(
    conn: sqlite3.Connection,
    filters: dict[str, Any] | None = None,
) -> dict[str, Any]:
    f = filters or {}
    include_synthetic = bool(f.get("include_synthetic", False))
    group_filter = str(f.get("group_type", "ALL")).upper()
    stimulus_filter = str(f.get("stimulus_id", "ALL"))
    participant_filter = str(f.get("participant_id", "ALL"))
    is_bio_filter = str(f.get("is_biological", "ALL"))
    rt_mode = str(f.get("rt_mode", "primary_all_valid"))  # or 'sensitivity_trimmed'

    settings = get_study_settings(conn)
    recruitment = get_recruitment_progress(conn)

    sql = """
        SELECT
            r.*,
            p.group_type,
            p.cognitive_test_name,
            p.cognitive_score,
            p.age,
            p.sex,
            p.education_years,
            p.disease_stage,
            p.medication_state,
            p.is_synthetic_test AS participant_synthetic,
            t.is_practice,
            t.replay_count,
            t.pause_count,
            t.browser_focus_losses,
            t.video_load_ok,
            t.trial_status,
            s.title_fa,
            s.is_biological,
            s.activity,
            s.direction_screen,
            s.speed_category,
            s.gait_freq_hz,
            ses.random_seed,
            ses.started_at AS session_started_at,
            ses.status AS session_status
        FROM responses r
        JOIN trials t ON r.trial_id = t.trial_id
        JOIN sessions ses ON r.session_id = ses.session_id
        JOIN participants p ON r.participant_id = p.participant_id
        JOIN stimuli s ON r.stimulus_id = s.stimulus_id
        WHERE t.is_practice = 0
    """
    params: list[Any] = []
    if not include_synthetic:
        sql += " AND p.is_synthetic_test = 0 AND ses.is_synthetic_test = 0"
    if group_filter in ("HC", "PDD"):
        sql += " AND p.group_type = ?"
        params.append(group_filter)
    if stimulus_filter and stimulus_filter != "ALL":
        sql += " AND r.stimulus_id = ?"
        params.append(stimulus_filter)
    if participant_filter and participant_filter != "ALL":
        sql += " AND r.participant_id = ?"
        params.append(participant_filter)
    if is_bio_filter in ("biological", "scrambled", "non_bio_control"):
        sql += " AND s.is_biological = ?"
        params.append(is_bio_filter)
    if f.get("date_from"):
        sql += " AND ses.started_at >= ?"
        params.append(str(f["date_from"]))
    if f.get("date_to"):
        sql += " AND ses.started_at <= ?"
        params.append(str(f["date_to"]) + "T23:59:59Z")

    sql += " ORDER BY p.group_type, p.participant_id, r.trial_id, r.question_id"
    all_rows = [dict(r) for r in conn.execute(sql, params).fetchall()]

    # RT sensitivity tagging per subject without deleting rows
    rt_min = float(settings["rt_min_ms"])
    rt_max = float(settings["rt_max_ms"])
    iqr_k = float(settings["iqr_multiplier"])

    by_subj_rts: dict[str, list[float]] = {}
    for r in all_rows:
        rt = r.get("reaction_time_ms")
        if rt is not None and r["is_missing"] == 0 and r["is_timed_out"] == 0 and r["is_aborted"] == 0:
            if rt_min <= float(rt) <= rt_max:
                by_subj_rts.setdefault(r["participant_id"], []).append(float(rt))

    subj_bounds: dict[str, tuple[float, float]] = {}
    for pid, vals in by_subj_rts.items():
        if len(vals) >= 4:
            q1v, q3v = np.percentile(vals, [25, 75])
            iqr = q3v - q1v
            med = float(np.median(vals))
            subj_bounds[pid] = (max(rt_min, med - iqr_k * iqr), min(rt_max, med + iqr_k * iqr))
        else:
            subj_bounds[pid] = (rt_min, rt_max)

    n_rt_trimmed_out = 0
    for r in all_rows:
        rt = r.get("reaction_time_ms")
        valid_base = rt is not None and r["is_missing"] == 0 and r["is_timed_out"] == 0 and r["is_aborted"] == 0
        if not valid_base:
            r["_rt_valid_primary"] = False
            r["_rt_valid_sensitivity"] = False
        else:
            rt_f = float(rt)
            r["_rt_valid_primary"] = rt_f >= 0.0
            lo, hi = subj_bounds.get(r["participant_id"], (rt_min, rt_max))
            in_sens = lo <= rt_f <= hi
            r["_rt_valid_sensitivity"] = in_sens
            if not in_sens:
                n_rt_trimmed_out += 1

    rt_flag_col = "_rt_valid_sensitivity" if rt_mode == "sensitivity_trimmed" else "_rt_valid_primary"

    # Question-level cluster statistics
    question_meta = {
        "q2": "تشخیص حرکت انسان (بله/خیر)",
        "q3": "تشخیص سرعت (آهسته/سریع)",
        "q4": "تشخیص جهت صفحه (چپ/راست)",
        "q5": "تشخیص نوع حرکت (راه رفتن/دویدن)",
    }
    question_comparisons: list[dict[str, Any]] = []
    rt_comparisons: list[dict[str, Any]] = []

    for qid, qtitle in question_meta.items():
        q_rows = [r for r in all_rows if r["question_id"] == qid]
        n_total_q = len(q_rows)
        n_missing_q = sum(1 for r in q_rows if r["is_missing"] or r["is_timed_out"] or r["is_aborted"])
        n_not_app_q = sum(1 for r in q_rows if r["is_applicable_snapshot"] == 0)
        scored_rows = [r for r in q_rows if r["is_correct"] is not None]

        # Participant-level aggregation (accuracy & RT)
        hc_subj_acc: dict[str, list[int]] = {}
        pdd_subj_acc: dict[str, list[int]] = {}
        hc_subj_rt: dict[str, list[float]] = {}
        pdd_subj_rt: dict[str, list[float]] = {}

        for r in scored_rows:
            pid = r["participant_id"]
            if r["group_type"] == "HC":
                hc_subj_acc.setdefault(pid, []).append(int(r["is_correct"]))
            elif r["group_type"] == "PDD":
                pdd_subj_acc.setdefault(pid, []).append(int(r["is_correct"]))

        for r in q_rows:
            if r[rt_flag_col] and r["reaction_time_ms"] is not None:
                pid = r["participant_id"]
                if r["group_type"] == "HC":
                    hc_subj_rt.setdefault(pid, []).append(float(r["reaction_time_ms"]))
                elif r["group_type"] == "PDD":
                    pdd_subj_rt.setdefault(pid, []).append(float(r["reaction_time_ms"]))

        hc_acc_arr = np.array([np.mean(v) for v in hc_subj_acc.values()], dtype=np.float64)
        pdd_acc_arr = np.array([np.mean(v) for v in pdd_subj_acc.values()], dtype=np.float64)
        cmp_acc = _compare_two_subject_clusters(hc_acc_arr, pdd_acc_arr, f"{qid}_accuracy")
        cmp_acc["question_id"] = qid
        cmp_acc["question_title"] = qtitle
        cmp_acc["n_total_responses"] = n_total_q
        cmp_acc["n_scored_valid"] = len(scored_rows)
        cmp_acc["n_missing_or_aborted"] = n_missing_q
        cmp_acc["n_not_applicable"] = n_not_app_q
        question_comparisons.append(cmp_acc)

        hc_rt_arr = np.array([np.median(v) for v in hc_subj_rt.values()], dtype=np.float64)
        pdd_rt_arr = np.array([np.median(v) for v in pdd_subj_rt.values()], dtype=np.float64)
        cmp_rt = _compare_two_subject_clusters(hc_rt_arr, pdd_rt_arr, f"{qid}_median_rt_ms")
        cmp_rt["question_id"] = qid
        cmp_rt["question_title"] = qtitle
        cmp_rt["n_valid_rt"] = sum(len(v) for v in hc_subj_rt.values()) + sum(len(v) for v in pdd_subj_rt.values())
        rt_comparisons.append(cmp_rt)

    # Confusion matrices separated by cohort
    confusion_matrices: dict[str, Any] = {}
    cm_specs = [
        ("q2", ["بله", "خیر"]),
        ("q3", ["آهسته", "سریع"]),
        ("q4", ["چپ", "راست"]),
        ("q5", ["راه رفتن", "دویدن"]),
    ]
    for grp in ("ALL", "HC", "PDD"):
        sub_rows = all_rows if grp == "ALL" else [r for r in all_rows if r["group_type"] == grp]
        confusion_matrices[grp] = {
            qid: _confusion_matrix_for_question(sub_rows, qid, labels) for qid, labels in cm_specs
        }

    # Per-participant table
    p_sql = "SELECT * FROM participants"
    if not include_synthetic:
        p_sql += " WHERE is_synthetic_test = 0"
    p_sql += " ORDER BY group_type, participant_id"
    p_list = [dict(r) for r in conn.execute(p_sql).fetchall()]

    per_participant: list[dict[str, Any]] = []
    for p in p_list:
        pid = p["participant_id"]
        pr = [r for r in all_rows if r["participant_id"] == pid]
        if group_filter in ("HC", "PDD") and p["group_type"] != group_filter:
            continue
        if participant_filter != "ALL" and pid != participant_filter:
            continue
        valid_rts = [float(r["reaction_time_ms"]) for r in pr if r[rt_flag_col] and r["reaction_time_ms"] is not None]
        def _q_acc(qid: str) -> float | None:
            vals = [int(r["is_correct"]) for r in pr if r["question_id"] == qid and r["is_correct"] is not None]
            return round(float(np.mean(vals)), 4) if vals else None

        n_miss = sum(1 for r in pr if r["is_missing"] or r["is_timed_out"] or r["is_aborted"])
        per_participant.append(
            {
                "participant_id": pid,
                "group_type": p["group_type"],
                "is_synthetic_test": bool(p["is_synthetic_test"]),
                "cognitive_test": p["cognitive_test_name"],
                "cognitive_score": p["cognitive_score"],
                "total_responses": len(pr),
                "missing_count": n_miss,
                "missing_rate": round(n_miss / len(pr), 4) if pr else 0.0,
                "q2_acc": _q_acc("q2"),
                "q3_acc": _q_acc("q3"),
                "q4_acc": _q_acc("q4"),
                "q5_acc": _q_acc("q5"),
                "median_rt_ms": round(float(np.median(valid_rts)), 1) if valid_rts else None,
            }
        )

    # Per-stimulus summary
    stim_groups: dict[str, list[dict[str, Any]]] = {}
    for r in all_rows:
        stim_groups.setdefault(r["stimulus_id"], []).append(r)

    per_stimulus: list[dict[str, Any]] = []
    for sid, srows in sorted(stim_groups.items()):
        s0 = srows[0]
        scored = [int(r["is_correct"]) for r in srows if r["is_correct"] is not None]
        rts = [float(r["reaction_time_ms"]) for r in srows if r[rt_flag_col] and r["reaction_time_ms"] is not None]
        q2_hc = [int(r["is_correct"]) for r in srows if r["question_id"] == "q2" and r["group_type"] == "HC" and r["is_correct"] is not None]
        q2_pdd = [int(r["is_correct"]) for r in srows if r["question_id"] == "q2" and r["group_type"] == "PDD" and r["is_correct"] is not None]
        n_miss = sum(1 for r in srows if r["is_missing"] or r["is_timed_out"] or r["is_aborted"])
        per_stimulus.append(
            {
                "stimulus_id": sid,
                "title_fa": s0["title_fa"],
                "is_biological": s0["is_biological"],
                "activity": s0["activity"],
                "speed_category": s0["speed_category"],
                "direction_screen": s0["direction_screen"],
                "n_responses": len(srows),
                "overall_scored_acc": round(float(np.mean(scored)), 4) if scored else None,
                "q2_hc_acc": round(float(np.mean(q2_hc)), 4) if q2_hc else None,
                "q2_pdd_acc": round(float(np.mean(q2_pdd)), 4) if q2_pdd else None,
                "missing_rate": round(n_miss / len(srows), 4) if srows else 0.0,
                "median_rt_ms": round(float(np.median(rts)), 1) if rts else None,
            }
        )

    # Q1 open-ended qualitative table
    q2_by_trial = {
        str(r["trial_id"]): (
            "(بی‌پاسخ)" if r["is_missing"] else str(r["selected_answer_raw"] or "")
        )
        for r in all_rows
        if r["question_id"] == "q2"
    }
    q1_responses = [
        {
            "response_id": r["response_id"],
            "participant_id": r["participant_id"],
            "group_type": r["group_type"],
            "age": r["age"],
            "sex": r["sex"],
            "education_years": r["education_years"],
            "cognitive_test_name": r["cognitive_test_name"],
            "cognitive_score": r["cognitive_score"],
            "disease_stage": r["disease_stage"],
            "medication_state": r["medication_state"],
            "stimulus_id": r["stimulus_id"],
            "stimulus_title": r["title_fa"],
            "is_biological": r["is_biological"],
            "ans_q2": q2_by_trial.get(str(r["trial_id"]), ""),
            "free_text_raw": r["free_text_raw"],
            "reaction_time_ms": r["reaction_time_ms"],
            "timing_method": r["timing_method"],
            "qualitative_category": r["qualitative_category"],
            "qualitative_coder": r["qualitative_coder"],
            "qualitative_note": r["qualitative_note"],
        }
        for r in all_rows
        if r["question_id"] == "q1"
    ]

    # Power & unbalanced sample caution
    real_hc_with_data = len({r["participant_id"] for r in all_rows if r["group_type"] == "HC" and not r["participant_synthetic"]})
    real_pdd_with_data = len({r["participant_id"] for r in all_rows if r["group_type"] == "PDD" and not r["participant_synthetic"]})
    warnings: list[str] = []
    if include_synthetic:
        warnings.append(
            "حالت ممیزی/آزمایشی فعال است: داده‌های TEST/SYNTHETIC در این تحلیل گنجانده شده‌اند و نماینده بیماران یا افراد واقعی نیستند!"
        )
    if real_hc_with_data == 0 and real_pdd_with_data == 0 and not include_synthetic:
        warnings.append(
            "هیچ داده رفتاری واقعی انسانی در پایگاه داده ثبت نشده است. داشبورد تحلیلی هرگز داده واقعی تولید یا شبیه‌سازی جعلی نمی‌کند."
        )
    if real_hc_with_data < int(settings["target_hc"]) or real_pdd_with_data < int(settings["target_pdd"]):
        warnings.append(
            f"تحلیل اکتشافی با حجم نمونه واقعی فعلی (HC={real_hc_with_data}/{settings['target_hc']}، PDD={real_pdd_with_data}/{settings['target_pdd']}). "
            f"طرح نامتعادل {settings['target_hc']} سالم در برابر {settings['target_pdd']} بیمار توان آماری محدودی دارد و نتایج باید با احتیاط تفسیر شوند."
        )

    return {
        "study_id": settings["study_id"],
        "protocol_version": settings["protocol_version"],
        "analysis_version": settings["analysis_version"],
        "include_synthetic": include_synthetic,
        "rt_mode": rt_mode,
        "rt_rules": {"rt_min_ms": rt_min, "rt_max_ms": rt_max, "iqr_multiplier": iqr_k, "trimmed_out_count": n_rt_trimmed_out},
        "recruitment": recruitment,
        "active_real_subjects": {"HC": real_hc_with_data, "PDD": real_pdd_with_data},
        "total_responses_analyzed": len(all_rows),
        "warnings": warnings,
        "question_comparisons": question_comparisons,
        "rt_comparisons": rt_comparisons,
        "confusion_matrices": confusion_matrices,
        "per_participant": per_participant,
        "per_stimulus": per_stimulus,
        "q1_qualitative_rows": q1_responses,
    }
