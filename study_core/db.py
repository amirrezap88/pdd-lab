"""SQLite database management, non-destructive migrations, PII segregation, backup/restore, and audit logging."""

from __future__ import annotations

from datetime import datetime, timezone
import hashlib
import json
from pathlib import Path
import shutil
import sqlite3
from typing import Any

from study_core import ANALYSIS_VERSION, PROTOCOL_VERSION

DEFAULT_QUESTIONS_FA: list[dict[str, Any]] = [
    {
        "id": "q1",
        "order": 1,
        "text": "این ویدیو چه چیزی را نشان می‌دهد؟",
        "type": "open_text",
        "required": True,
        "options": [],
        "applicable_filter": "all",
    },
    {
        "id": "q2",
        "order": 2,
        "text": "آیا حرکت نمایش‌داده‌شده، حرکت انسان است؟",
        "type": "single_choice",
        "required": True,
        "options": ["بله", "خیر"],
        "applicable_filter": "all",
    },
    {
        "id": "q3",
        "order": 3,
        "text": "سرعت حرکت نمایش‌داده‌شده چگونه است؟",
        "type": "single_choice",
        "required": True,
        "options": ["آهسته", "سریع"],
        "applicable_filter": "biological_only",
    },
    {
        "id": "q4",
        "order": 4,
        "text": "جهت حرکت فرد در تصویر به کدام سمت است؟",
        "type": "single_choice",
        "required": True,
        "options": ["چپ", "راست"],
        "applicable_filter": "directional_only",
    },
    {
        "id": "q5",
        "order": 5,
        "text": "فرد در این ویدیو چه نوع حرکتی انجام می‌دهد؟",
        "type": "single_choice",
        "required": True,
        "options": ["راه رفتن", "دویدن"],
        "applicable_filter": "biological_only",
    },
]

DEFAULT_INSTRUCTIONS_FA = (
    "شرکت‌کننده گرامی،\n"
    "در این آزمایش چند کلیپ کوتاه نقطه‌نورانی (نقاط سفید روی زمینه سیاه) به شما نمایش داده می‌شود.\n"
    "پس از پایان هر ویدیو، درباره آن پنج پرسش کوتاه از شما پرسیده می‌شود.\n"
    "هیچ پاسخ درست یا غلط اجباری وجود ندارد؛ لطفاً دقیق و طبیعی طبق برداشت خودتان پاسخ دهید."
)

DEFAULT_TIMING_DISCLAIMER_FA = (
    "تذکر فنی زمان‌سنجی: زمان واکنش (RT) در رابط وب/الکترون بر مبنای ساعت با دقت بالای مرورگر (performance.now) "
    "از لحظه نمایش سوال تا ثبت پاسخ محاسبه می‌شود. دقت نمایش فریم‌ها وابسته به نرخ تازه‌سازی مانیتور (معمولاً ۶۰Hz ≈ ۱۶.۷ms) "
    "و بار پردازشی سیستم است و برای اندازه‌گیری‌های دقیق میلی‌ثانیه‌ای زیر ۱۶ms طراحی سخت‌افزاری آزمایشگاهی نیست."
)

DEFAULT_ETHICS_NOTE_FA = (
    "پروتکل اخلاقی: داده‌های تحلیلی تنها با شناسه ناشناس (مانند HC-001 و PDD-001) ثبت می‌شوند. "
    "برای بیماران مبتلا به دمانس پارکینسون (PDD)، اخذ رضایت آگاهانه کتبی همراه با بررسی کفایت شناختی یا رضایت نماینده قانونی الزامی است."
)

ALLOWED_ROLES = {"researcher", "experimenter", "analyst", "principal_investigator"}


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat()


def get_research_dirs(base_data_dir: str | Path | None = None) -> dict[str, Path]:
    base = Path(base_data_dir) if base_data_dir else Path.cwd() / "outputs"
    study_root = (base / "research_study").resolve()
    stim_dir = study_root / "stimuli_library"
    backups_dir = study_root / "db_backups"
    exports_dir = study_root / "exports"
    for d in (study_root, stim_dir, backups_dir, exports_dir):
        d.mkdir(parents=True, exist_ok=True)
    return {
        "study_root": study_root,
        "db_path": study_root / "study.sqlite",
        "stimuli_dir": stim_dir,
        "backups_dir": backups_dir,
        "exports_dir": exports_dir,
    }


def connect_db(db_path: str | Path) -> sqlite3.Connection:
    p = Path(db_path)
    p.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(p), timeout=30.0)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode = WAL;")
    conn.execute("PRAGMA foreign_keys = ON;")
    return conn


def _sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def create_database_backup(db_path: str | Path, backups_dir: str | Path, reason: str = "manual") -> dict[str, Any]:
    src = Path(db_path)
    bdir = Path(backups_dir)
    bdir.mkdir(parents=True, exist_ok=True)
    if not src.exists() or src.stat().st_size == 0:
        return {"created": False, "reason": "Database file does not exist yet."}

    # Flush WAL cleanly before copying
    with connect_db(src) as conn:
        conn.execute("PRAGMA wal_checkpoint(TRUNCATE);")

    ts = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    safe_reason = "".join(c if c.isalnum() or c in ("-", "_") else "_" for c in reason)[:32]
    dest = bdir / f"study_backup_{ts}_{safe_reason}.sqlite"
    shutil.copy2(src, dest)
    digest = _sha256_file(dest)
    size = dest.stat().st_size

    with connect_db(src) as conn:
        conn.execute(
            """
            INSERT INTO backups_registry (backup_path, reason, size_bytes, sha256, created_at)
            VALUES (?, ?, ?, ?, ?)
            """,
            (str(dest), reason, size, digest, utc_now_iso()),
        )
        conn.commit()
    return {
        "created": True,
        "backup_path": str(dest),
        "filename": dest.name,
        "reason": reason,
        "size_bytes": size,
        "sha256": digest,
        "created_at": utc_now_iso(),
    }


def list_database_backups(backups_dir: str | Path) -> list[dict[str, Any]]:
    bdir = Path(backups_dir)
    if not bdir.exists():
        return []
    out: list[dict[str, Any]] = []
    for p in sorted(bdir.glob("study_backup_*.sqlite"), reverse=True):
        out.append(
            {
                "filename": p.name,
                "backup_path": str(p),
                "size_bytes": p.stat().st_size,
                "modified_at": datetime.fromtimestamp(p.stat().st_mtime, tz=timezone.utc).isoformat(),
            }
        )
    return out


def restore_database_backup(db_path: str | Path, backups_dir: str | Path, backup_filename: str) -> dict[str, Any]:
    src = Path(backups_dir) / Path(backup_filename).name
    if not src.exists() or not src.is_file():
        raise FileNotFoundError(f"فایل پشتیبان یافت نشد: {backup_filename}")

    target = Path(db_path)
    # Safety snapshot prior to restore
    if target.exists() and target.stat().st_size > 0:
        create_database_backup(target, backups_dir, reason="pre_restore_snapshot")

    shutil.copy2(src, target)
    for ext in ("-wal", "-shm"):
        side = Path(str(target) + ext)
        if side.exists():
            side.unlink()
    init_study_db(target, backups_dir)
    return {"restored": True, "backup_filename": src.name, "restored_at": utc_now_iso()}


def log_event(
    conn: sqlite3.Connection,
    event_type: str,
    actor_role: str,
    entity_type: str,
    entity_id: str,
    summary: str,
    details: dict[str, Any] | None = None,
) -> None:
    role = actor_role if actor_role in ALLOWED_ROLES else "researcher"
    conn.execute(
        """
        INSERT INTO event_logs (event_type, actor_role, entity_type, entity_id, summary, details_json, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
        """,
        (
            event_type,
            role,
            entity_type,
            entity_id,
            summary,
            json.dumps(details or {}, ensure_ascii=False, default=str),
            utc_now_iso(),
        ),
    )


def _migration_v1(conn: sqlite3.Connection) -> None:
    conn.executescript(
        """
        CREATE TABLE IF NOT EXISTS schema_migrations (
            version INTEGER PRIMARY KEY,
            description TEXT NOT NULL,
            applied_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS study_settings (
            id INTEGER PRIMARY KEY CHECK (id = 1),
            study_id TEXT NOT NULL,
            protocol_version TEXT NOT NULL,
            analysis_version TEXT NOT NULL,
            target_hc INTEGER NOT NULL DEFAULT 5,
            target_pdd INTEGER NOT NULL DEFAULT 20,
            experiment_instructions_fa TEXT NOT NULL,
            questions_json TEXT NOT NULL,
            speed_slow_max_hz REAL NOT NULL DEFAULT 1.10,
            speed_fast_min_hz REAL NOT NULL DEFAULT 1.35,
            speed_threshold_note TEXT NOT NULL,
            allow_replay INTEGER NOT NULL DEFAULT 0,
            max_replays INTEGER NOT NULL DEFAULT 1,
            practice_enabled INTEGER NOT NULL DEFAULT 1,
            rt_min_ms REAL NOT NULL DEFAULT 150.0,
            rt_max_ms REAL NOT NULL DEFAULT 30000.0,
            iqr_multiplier REAL NOT NULL DEFAULT 2.5,
            timing_precision_disclaimer TEXT NOT NULL,
            ethics_protocol_note TEXT NOT NULL,
            updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS stimuli (
            stimulus_id TEXT PRIMARY KEY,
            version TEXT NOT NULL DEFAULT '1.0',
            title_fa TEXT NOT NULL,
            source_type TEXT NOT NULL,
            file_path TEXT NOT NULL,
            csv_path TEXT NOT NULL DEFAULT '',
            trajectory_json_path TEXT NOT NULL DEFAULT '',
            is_biological TEXT NOT NULL CHECK (is_biological IN ('biological', 'scrambled', 'non_bio_control')),
            is_biological_detection_item INTEGER NOT NULL DEFAULT 1,
            coherence TEXT NOT NULL DEFAULT 'coherent',
            activity TEXT NOT NULL DEFAULT 'walking',
            direction_screen TEXT NOT NULL DEFAULT 'not_applicable',
            speed_category TEXT NOT NULL DEFAULT 'not_applicable',
            gait_freq_hz REAL NOT NULL DEFAULT 0.0,
            mean_speed_px_s REAL NOT NULL DEFAULT 0.0,
            fps REAL NOT NULL DEFAULT 30.0,
            width INTEGER NOT NULL DEFAULT 480,
            height INTEGER NOT NULL DEFAULT 480,
            duration_sec REAL NOT NULL DEFAULT 3.0,
            n_frames INTEGER NOT NULL DEFAULT 90,
            n_points INTEGER NOT NULL DEFAULT 13,
            dot_radius INTEGER NOT NULL DEFAULT 4,
            license_source TEXT NOT NULL DEFAULT 'Internal Biomechanical PLD Synthesizer (MIT/Academic)',
            validation_status TEXT NOT NULL DEFAULT 'validated' CHECK (validation_status IN ('validated', 'pilot_only', 'draft')),
            is_pilot_tested INTEGER NOT NULL DEFAULT 1,
            kinematics_json TEXT NOT NULL DEFAULT '{}',
            tracking_quality_json TEXT NOT NULL DEFAULT '{}',
            active INTEGER NOT NULL DEFAULT 1,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS stimulus_correct_answers (
            stimulus_id TEXT NOT NULL REFERENCES stimuli(stimulus_id) ON DELETE CASCADE,
            question_id TEXT NOT NULL,
            correct_value TEXT NOT NULL,
            is_applicable INTEGER NOT NULL DEFAULT 1,
            scoring_rule TEXT NOT NULL DEFAULT 'exact_match',
            notes TEXT NOT NULL DEFAULT '',
            PRIMARY KEY (stimulus_id, question_id)
        );

        CREATE TABLE IF NOT EXISTS participants (
            participant_id TEXT PRIMARY KEY,
            group_type TEXT NOT NULL CHECK (group_type IN ('HC', 'PDD')),
            age INTEGER,
            sex TEXT DEFAULT '',
            education_years INTEGER,
            handedness TEXT DEFAULT '',
            clinical_diagnosis_confirmed INTEGER NOT NULL DEFAULT 0,
            cognitive_test_name TEXT DEFAULT 'none',
            cognitive_score REAL,
            disease_stage TEXT DEFAULT '',
            medication_state TEXT DEFAULT 'NA',
            consent_confirmed INTEGER NOT NULL DEFAULT 0,
            consent_version TEXT DEFAULT 'v1.0',
            consent_date TEXT DEFAULT '',
            legal_rep_consent INTEGER NOT NULL DEFAULT 0,
            ethics_approval_status TEXT NOT NULL DEFAULT 'approved' CHECK (ethics_approval_status IN ('approved', 'pending', 'exempt')),
            is_synthetic_test INTEGER NOT NULL DEFAULT 0,
            notes TEXT DEFAULT '',
            created_at TEXT NOT NULL,
            created_by_role TEXT DEFAULT 'researcher'
        );

        -- Strictly segregated restricted identifier mapping: excluded from all analytical exports & logs
        CREATE TABLE IF NOT EXISTS participant_pii_restricted (
            participant_id TEXT PRIMARY KEY REFERENCES participants(participant_id) ON DELETE CASCADE,
            hospital_record_code TEXT DEFAULT '',
            restricted_label TEXT DEFAULT '',
            contact_restricted TEXT DEFAULT '',
            updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS sessions (
            session_id TEXT PRIMARY KEY,
            participant_id TEXT NOT NULL REFERENCES participants(participant_id),
            protocol_version TEXT NOT NULL,
            study_id TEXT NOT NULL,
            experimenter_role TEXT NOT NULL DEFAULT 'experimenter',
            experimenter_code TEXT NOT NULL DEFAULT '',
            status TEXT NOT NULL DEFAULT 'in_progress' CHECK (status IN ('in_progress', 'paused', 'completed', 'aborted')),
            random_seed INTEGER NOT NULL DEFAULT 42,
            stimulus_order_json TEXT NOT NULL DEFAULT '[]',
            practice_order_json TEXT NOT NULL DEFAULT '[]',
            practice_completed INTEGER NOT NULL DEFAULT 0,
            current_trial_index INTEGER NOT NULL DEFAULT 0,
            is_synthetic_test INTEGER NOT NULL DEFAULT 0,
            display_width INTEGER DEFAULT 0,
            display_height INTEGER DEFAULT 0,
            started_at TEXT NOT NULL,
            completed_at TEXT DEFAULT '',
            abort_reason TEXT DEFAULT ''
        );

        CREATE TABLE IF NOT EXISTS trials (
            trial_id TEXT PRIMARY KEY,
            session_id TEXT NOT NULL REFERENCES sessions(session_id) ON DELETE CASCADE,
            stimulus_id TEXT NOT NULL REFERENCES stimuli(stimulus_id),
            trial_order INTEGER NOT NULL,
            is_practice INTEGER NOT NULL DEFAULT 0,
            video_load_ok INTEGER NOT NULL DEFAULT 1,
            video_error_msg TEXT NOT NULL DEFAULT '',
            video_started_ms REAL DEFAULT 0.0,
            video_ended_ms REAL DEFAULT 0.0,
            video_duration_measured_ms REAL DEFAULT 0.0,
            replay_count INTEGER NOT NULL DEFAULT 0,
            pause_count INTEGER NOT NULL DEFAULT 0,
            browser_focus_losses INTEGER NOT NULL DEFAULT 0,
            trial_status TEXT NOT NULL DEFAULT 'in_progress' CHECK (trial_status IN ('in_progress', 'completed', 'timed_out', 'aborted')),
            created_at TEXT NOT NULL,
            UNIQUE (session_id, is_practice, trial_order)
        );

        CREATE TABLE IF NOT EXISTS responses (
            response_id INTEGER PRIMARY KEY AUTOINCREMENT,
            trial_id TEXT NOT NULL REFERENCES trials(trial_id) ON DELETE CASCADE,
            session_id TEXT NOT NULL REFERENCES sessions(session_id) ON DELETE CASCADE,
            participant_id TEXT NOT NULL REFERENCES participants(participant_id),
            stimulus_id TEXT NOT NULL REFERENCES stimuli(stimulus_id),
            question_id TEXT NOT NULL,
            question_text_snapshot TEXT NOT NULL,
            selected_answer_raw TEXT NOT NULL DEFAULT '',
            free_text_raw TEXT NOT NULL DEFAULT '',
            is_missing INTEGER NOT NULL DEFAULT 0,
            is_timed_out INTEGER NOT NULL DEFAULT 0,
            is_aborted INTEGER NOT NULL DEFAULT 0,
            question_shown_ms REAL DEFAULT 0.0,
            response_submitted_ms REAL DEFAULT 0.0,
            reaction_time_ms REAL,
            timing_method TEXT NOT NULL DEFAULT 'performance.now_ui_question',
            correct_answer_snapshot TEXT NOT NULL DEFAULT 'not_applicable',
            is_applicable_snapshot INTEGER NOT NULL DEFAULT 1,
            is_correct INTEGER,
            qualitative_category TEXT NOT NULL DEFAULT '',
            qualitative_coder TEXT NOT NULL DEFAULT '',
            qualitative_note TEXT NOT NULL DEFAULT '',
            created_at TEXT NOT NULL,
            UNIQUE (trial_id, question_id)
        );

        CREATE TABLE IF NOT EXISTS response_audit_log (
            audit_id INTEGER PRIMARY KEY AUTOINCREMENT,
            response_id INTEGER NOT NULL REFERENCES responses(response_id) ON DELETE CASCADE,
            action TEXT NOT NULL,
            field_name TEXT NOT NULL,
            old_value TEXT NOT NULL DEFAULT '',
            new_value TEXT NOT NULL DEFAULT '',
            reason TEXT NOT NULL,
            changed_by_role TEXT NOT NULL,
            changed_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS event_logs (
            log_id INTEGER PRIMARY KEY AUTOINCREMENT,
            event_type TEXT NOT NULL,
            actor_role TEXT NOT NULL,
            entity_type TEXT NOT NULL,
            entity_id TEXT NOT NULL,
            summary TEXT NOT NULL,
            details_json TEXT NOT NULL DEFAULT '{}',
            created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS backups_registry (
            backup_id INTEGER PRIMARY KEY AUTOINCREMENT,
            backup_path TEXT NOT NULL,
            reason TEXT NOT NULL,
            size_bytes INTEGER NOT NULL,
            sha256 TEXT NOT NULL,
            created_at TEXT NOT NULL
        );

        CREATE INDEX IF NOT EXISTS idx_sessions_participant ON sessions(participant_id);
        CREATE INDEX IF NOT EXISTS idx_trials_session ON trials(session_id);
        CREATE INDEX IF NOT EXISTS idx_responses_session ON responses(session_id);
        CREATE INDEX IF NOT EXISTS idx_responses_participant ON responses(participant_id);
        CREATE INDEX IF NOT EXISTS idx_responses_stimulus ON responses(stimulus_id);
        """
    )


def _migration_v2(conn: sqlite3.Connection) -> None:
    # Non-destructive upgrade of default target PDD from 20 to 25 if still at initial v1 default
    conn.execute(
        """
        UPDATE study_settings
        SET target_pdd = 25,
            updated_at = ?
        WHERE id = 1 AND target_hc = 5 AND target_pdd = 20
        """,
        (utc_now_iso(),),
    )


def init_study_db(db_path: str | Path, backups_dir: str | Path | None = None) -> None:
    p = Path(db_path)
    existed_before = p.exists() and p.stat().st_size > 0

    with connect_db(p) as conn:
        has_mig = conn.execute(
            "SELECT name FROM sqlite_master WHERE type='table' AND name='schema_migrations'"
        ).fetchone()
        applied_versions: set[int] = set()
        if has_mig:
            applied_versions = {
                int(r["version"])
                for r in conn.execute("SELECT version FROM schema_migrations").fetchall()
            }

        migrations = [
            (1, "Initial PDD Biological Motion behavioral & clinical schema", _migration_v1),
            (2, "Update default target cohort to 25 PDD + 5 HC (30 total)", _migration_v2),
        ]

        pending = [m for m in migrations if m[0] not in applied_versions]
        if pending and existed_before and backups_dir is not None:
            # Non-destructive automatic snapshot prior to any pending schema change
            conn.commit()
            create_database_backup(p, backups_dir, reason="pre_migration")

        for ver, desc, fn in pending:
            fn(conn)
            conn.execute(
                "INSERT OR IGNORE INTO schema_migrations (version, description, applied_at) VALUES (?, ?, ?)",
                (ver, desc, utc_now_iso()),
            )
            conn.commit()

        # Ensure singleton study_settings exists without overwriting customized user settings
        existing_settings = conn.execute("SELECT id FROM study_settings WHERE id = 1").fetchone()
        if existing_settings is None:
            conn.execute(
                """
                INSERT INTO study_settings (
                    id, study_id, protocol_version, analysis_version,
                    target_hc, target_pdd, experiment_instructions_fa, questions_json,
                    speed_slow_max_hz, speed_fast_min_hz, speed_threshold_note,
                    allow_replay, max_replays, practice_enabled,
                    rt_min_ms, rt_max_ms, iqr_multiplier,
                    timing_precision_disclaimer, ethics_protocol_note, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    1,
                    "PDD-BM-STUDY-2026",
                    PROTOCOL_VERSION,
                    ANALYSIS_VERSION,
                    5,
                    25,
                    DEFAULT_INSTRUCTIONS_FA,
                    json.dumps(DEFAULT_QUESTIONS_FA, ensure_ascii=False),
                    1.10,
                    1.35,
                    "آستانه عملیاتی سرعت محرک: آهسته <= 1.10 Hz (0.72-0.95 Hz)، سریع >= 1.35 Hz (1.48-1.90 Hz). فاصله میانی برای تمایز ادراکی شفاف بدون ابهام طراحی شده است.",
                    0,
                    1,
                    1,
                    150.0,
                    30000.0,
                    2.5,
                    DEFAULT_TIMING_DISCLAIMER_FA,
                    DEFAULT_ETHICS_NOTE_FA,
                    utc_now_iso(),
                ),
            )
            conn.commit()


def get_study_settings(conn: sqlite3.Connection) -> dict[str, Any]:
    row = conn.execute("SELECT * FROM study_settings WHERE id = 1").fetchone()
    if row is None:
        raise RuntimeError("تنظیمات مطالعه در پایگاه داده یافت نشد.")
    d = dict(row)
    d["questions"] = json.loads(d["questions_json"])
    d["allow_replay"] = bool(d["allow_replay"])
    d["practice_enabled"] = bool(d["practice_enabled"])
    return d


def update_study_settings(
    conn: sqlite3.Connection,
    updates: dict[str, Any],
    actor_role: str = "researcher",
) -> dict[str, Any]:
    cur = get_study_settings(conn)
    questions = updates.get("questions", cur["questions"])
    if not isinstance(questions, list) or len(questions) != 5:
        raise ValueError("پروتکل استاندارد باید دقیقاً شامل ۵ سوال باشد.")

    target_hc = max(1, int(updates.get("target_hc", cur["target_hc"])))
    target_pdd = max(1, int(updates.get("target_pdd", cur["target_pdd"])))
    speed_slow_max_hz = float(updates.get("speed_slow_max_hz", cur["speed_slow_max_hz"]))
    speed_fast_min_hz = float(updates.get("speed_fast_min_hz", cur["speed_fast_min_hz"]))
    if speed_slow_max_hz >= speed_fast_min_hz:
        raise ValueError("آستانه بیشینه سرعت آهسته باید کمتر از آستانه کمینه سرعت سریع باشد.")

    conn.execute(
        """
        UPDATE study_settings SET
            study_id = ?,
            protocol_version = ?,
            analysis_version = ?,
            target_hc = ?,
            target_pdd = ?,
            experiment_instructions_fa = ?,
            questions_json = ?,
            speed_slow_max_hz = ?,
            speed_fast_min_hz = ?,
            speed_threshold_note = ?,
            allow_replay = ?,
            max_replays = ?,
            practice_enabled = ?,
            rt_min_ms = ?,
            rt_max_ms = ?,
            iqr_multiplier = ?,
            timing_precision_disclaimer = ?,
            ethics_protocol_note = ?,
            updated_at = ?
        WHERE id = 1
        """,
        (
            str(updates.get("study_id", cur["study_id"])).strip() or cur["study_id"],
            str(updates.get("protocol_version", cur["protocol_version"])).strip() or cur["protocol_version"],
            str(updates.get("analysis_version", cur["analysis_version"])).strip() or cur["analysis_version"],
            target_hc,
            target_pdd,
            str(updates.get("experiment_instructions_fa", cur["experiment_instructions_fa"])),
            json.dumps(questions, ensure_ascii=False),
            speed_slow_max_hz,
            speed_fast_min_hz,
            str(updates.get("speed_threshold_note", cur["speed_threshold_note"])),
            1 if updates.get("allow_replay", cur["allow_replay"]) else 0,
            max(0, int(updates.get("max_replays", cur["max_replays"]))),
            1 if updates.get("practice_enabled", cur["practice_enabled"]) else 0,
            float(updates.get("rt_min_ms", cur["rt_min_ms"])),
            float(updates.get("rt_max_ms", cur["rt_max_ms"])),
            float(updates.get("iqr_multiplier", cur["iqr_multiplier"])),
            str(updates.get("timing_precision_disclaimer", cur["timing_precision_disclaimer"])),
            str(updates.get("ethics_protocol_note", cur["ethics_protocol_note"])),
            utc_now_iso(),
        ),
    )
    log_event(
        conn,
        event_type="settings_updated",
        actor_role=actor_role,
        entity_type="study_settings",
        entity_id="1",
        summary=f"Study settings updated (HC={target_hc}, PDD={target_pdd})",
        details={"target_hc": target_hc, "target_pdd": target_pdd},
    )
    conn.commit()
    return get_study_settings(conn)
