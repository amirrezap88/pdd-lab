"""Persistent local HTTP backend service for the Electron PDD Research Desktop App.

Runs completely offline on 127.0.0.1:<ephemeral_port>, manages writable userData
directories for uploads and reports, and exposes the simulation API.
"""

from __future__ import annotations

import argparse
import base64
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import logging
import os
from pathlib import Path
import re
import sys
import time
from typing import Any
from urllib.parse import urlparse


def _parse_args() -> argparse.Namespace:
    p = argparse.ArgumentParser(description="PDD Biological Motion Desktop Backend")
    p.add_argument("--port", type=int, default=0, help="Port to bind on 127.0.0.1 (0 = ephemeral)")
    p.add_argument("--data-dir", type=str, default=str(Path.cwd() / "outputs"), help="Writable workspace directory")
    p.add_argument("--samples-dir", type=str, default=str(Path.cwd() / "sample_data"), help="Bundled sample_data directory")
    p.add_argument("--check", action="store_true", help="Verify scientific imports and exit cleanly")
    return p.parse_args()


def _configure_env(data_dir: Path) -> None:
    mpl_dir = data_dir / "mplconfig"
    mpl_dir.mkdir(parents=True, exist_ok=True)
    os.environ.setdefault("MPLCONFIGDIR", str(mpl_dir))
    os.environ.setdefault("MPLBACKEND", "Agg")


class BackendState:
    def __init__(self, data_dir: Path, samples_dir: Path, logger: logging.Logger):
        self.data_dir = data_dir.resolve()
        self.samples_dir = samples_dir.resolve()
        self.uploads_dir = self.data_dir / "uploads"
        self.web_out_dir = self.data_dir / "web_run"
        self.uploads_dir.mkdir(parents=True, exist_ok=True)
        self.web_out_dir.mkdir(parents=True, exist_ok=True)
        self.logger = logger

    def resolve_input_path(self, raw_path: str) -> Path:
        raw = str(raw_path or "sample_data/walker_13pt.mp4").strip().replace("\\", "/")
        if raw.startswith("sample_data/"):
            rel = raw[len("sample_data/") :]
            cand = (self.samples_dir / rel).resolve()
            if str(cand).startswith(str(self.samples_dir)) and cand.exists():
                return cand
        # Check relative or direct file inside uploads_dir or samples_dir
        cand_path = Path(raw_path)
        if cand_path.is_absolute():
            res = cand_path.resolve()
            if (
                str(res).startswith(str(self.uploads_dir))
                or str(res).startswith(str(self.samples_dir))
            ) and res.exists():
                return res
        # Check filename inside uploads_dir
        up_cand = (self.uploads_dir / Path(raw).name).resolve()
        if str(up_cand).startswith(str(self.uploads_dir)) and up_cand.exists():
            return up_cand
        # Default fallback to bundled walker_13pt.mp4 if specifically requested
        samp_cand = (self.samples_dir / Path(raw).name).resolve()
        if str(samp_cand).startswith(str(self.samples_dir)) and samp_cand.exists():
            return samp_cand
        raise FileNotFoundError(f"Input file not found inside authorized directories: {raw_path}")


def create_handler(state: BackendState):
    from analysis.kinematics import compute_kinematics
    from analysis.pipeline import load_input_trajectories, run_full_pipeline
    from config.defaults import (
        DEFAULT_N_TRIALS,
        DEFAULT_SEED,
        DEFAULT_TASK_MODE,
        MANIPULATION_CONDITIONS,
        presets_as_dict,
    )
    from data.schemas import ObserverParameters, RealBehavioralData
    from models.observer import load_observer_params_from_file
    from stimuli.manipulations import apply_manipulation

    class RequestHandler(BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"

        def log_message(self, format: str, *args: Any) -> None:
            state.logger.info("HTTP %s - %s", self.address_string(), format % args)

        def _send_json(self, status: int, payload: Any) -> None:
            body = json.dumps(payload, default=str).encode("utf-8")
            self.send_response(status)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(body)

        def _send_file(self, path: Path, content_type: str) -> None:
            if not path.exists() or not path.is_file():
                self._send_json(404, {"error": f"Artifact not found: {path.name}"})
                return
            data = path.read_bytes()
            self.send_response(200)
            self.send_header("Content-Type", content_type)
            self.send_header("Content-Length", str(len(data)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(data)

        def _read_json(self) -> dict[str, Any]:
            length = int(self.headers.get("Content-Length", "0") or 0)
            raw = self.rfile.read(length) if length > 0 else b"{}"
            return json.loads(raw.decode("utf-8"))

        def do_GET(self) -> None:
            parsed = urlparse(self.path)
            p = parsed.path
            try:
                if p == "/api/health":
                    self._send_json(
                        200,
                        {
                            "status": "ok",
                            "data_dir": str(state.data_dir),
                            "samples_dir": str(state.samples_dir),
                        },
                    )
                    return

                if p == "/api/defaults":
                    out = presets_as_dict()
                    out["manipulations"] = MANIPULATION_CONDITIONS
                    out["defaults"] = {
                        "seed": DEFAULT_SEED,
                        "n_trials": DEFAULT_N_TRIALS,
                        "task_mode": DEFAULT_TASK_MODE,
                    }
                    self._send_json(200, out)
                    return

                if p.startswith("/api/artifacts/figure/"):
                    safe = Path(p.split("/api/artifacts/figure/", 1)[1]).name
                    self._send_file(state.web_out_dir / "figures" / safe, "image/png")
                    return

                if p.startswith("/api/artifacts/csv/"):
                    safe = Path(p.split("/api/artifacts/csv/", 1)[1]).name
                    target = (
                        state.web_out_dir / safe
                        if safe == "tracked_trajectories.csv"
                        else state.web_out_dir / "csv" / safe
                    )
                    self._send_file(target, "text/csv; charset=utf-8")
                    return

                if p == "/api/artifacts/pdf":
                    self._send_file(state.web_out_dir / "PDD_Biological_Motion_Report.pdf", "application/pdf")
                    return
                if p == "/api/artifacts/pdf-fa":
                    self._send_file(state.web_out_dir / "PDD_Biological_Motion_Report_fa.pdf", "application/pdf")
                    return
                if p == "/api/artifacts/markdown":
                    self._send_file(state.web_out_dir / "report.md", "text/markdown; charset=utf-8")
                    return
                if p == "/api/artifacts/markdown-fa":
                    self._send_file(state.web_out_dir / "report_fa.md", "text/markdown; charset=utf-8")
                    return
                if p == "/api/artifacts/html-fa":
                    self._send_file(state.web_out_dir / "report_fa.html", "text/html; charset=utf-8")
                    return
                if p == "/api/artifacts/json":
                    self._send_file(state.web_out_dir / "report.json", "application/json; charset=utf-8")
                    return

                study_root = state.data_dir / "research_study"
                if p.startswith("/api/study/video/"):
                    sid = re.sub(r"[^a-zA-Z0-9_-]", "_", Path(p.split("/api/study/video/", 1)[1]).name)
                    self._send_file(study_root / "stimuli_library" / sid / f"{sid}.mp4", "video/mp4")
                    return

                if p.startswith("/api/study/figure/"):
                    safe = Path(p.split("/api/study/figure/", 1)[1]).name
                    self._send_file(study_root / "exports" / "figures" / safe, "image/png")
                    return

                if p.startswith("/api/study/backup/"):
                    safe = Path(p.split("/api/study/backup/", 1)[1]).name
                    self._send_file(study_root / "db_backups" / safe, "application/octet-stream")
                    return

                if p.startswith("/api/study/export/"):
                    kind = p.split("/api/study/export/", 1)[1]
                    exp_map = {
                        "xlsx": ("PDD_Human_Behavioral_Study_Export.xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"),
                        "raw-csv": ("study_raw_responses.csv", "text/csv; charset=utf-8"),
                        "cleaned-csv": ("study_cleaned_participant_summary.csv", "text/csv; charset=utf-8"),
                        "stats-csv": ("study_question_statistics.csv", "text/csv; charset=utf-8"),
                        "pdf-fa": ("PDD_Behavioral_Study_Report_fa.pdf", "application/pdf"),
                        "pdf-en": ("PDD_Behavioral_Study_Report_en.pdf", "application/pdf"),
                        "html-fa": ("PDD_Behavioral_Study_Report_fa.html", "text/html; charset=utf-8"),
                    }
                    if kind in exp_map:
                        fname, mime = exp_map[kind]
                        self._send_file(study_root / "exports" / fname, mime)
                        return

                self._send_json(404, {"error": f"Unknown endpoint: {p}"})
            except Exception as exc:
                state.logger.exception("GET %s failed", p)
                self._send_json(500, {"error": str(exc)})

        def do_POST(self) -> None:
            parsed = urlparse(self.path)
            p = parsed.path
            try:
                body = self._read_json()

                if p == "/api/preview-input":
                    target = state.resolve_input_path(body.get("inputPath", "sample_data/walker_13pt.mp4"))
                    traj, qual, label = load_input_trajectories(target)
                    props, details = compute_kinematics(traj, fps=qual.fps)
                    self._send_json(
                        200,
                        {
                            "input_path": str(target),
                            "source_label": label,
                            "tracking_quality": qual.to_dict(),
                            "stimulus_properties": props.to_dict(),
                            "trajectories_preview": details["clean_trajectories"].round(2).tolist(),
                            "kinematics_series": {
                                "speed_per_frame": details["speed_per_frame"].round(2).tolist(),
                                "accel_per_frame": details["accel_per_frame"].round(2).tolist(),
                                "freqs_hz": details["freqs_hz"][details["freqs_hz"] <= 6.0].round(3).tolist(),
                                "power_spectrum": details["power_spectrum"][details["freqs_hz"] <= 6.0].round(3).tolist(),
                            },
                        },
                    )
                    return

                if p == "/api/upload":
                    filename = body.get("filename")
                    b64 = body.get("base64")
                    if not filename or not b64:
                        self._send_json(400, {"error": "Missing filename or file content."})
                        return
                    safe_name = re.sub(r"[^a-zA-Z0-9._-]", "_", Path(str(filename)).name)
                    ext = Path(safe_name).suffix.lower()
                    if ext not in (".mp4", ".avi", ".mov", ".mkv", ".csv"):
                        self._send_json(400, {"error": f"Unsupported file type: {ext}"})
                        return
                    dest = state.uploads_dir / f"{int(time.time() * 1000)}_{safe_name}"
                    dest.write_bytes(base64.b64decode(str(b64)))
                    traj, qual, label = load_input_trajectories(dest)
                    props, details = compute_kinematics(traj, fps=qual.fps)
                    self._send_json(
                        200,
                        {
                            "input_path": str(dest),
                            "source_label": label,
                            "tracking_quality": qual.to_dict(),
                            "stimulus_properties": props.to_dict(),
                            "trajectories_preview": details["clean_trajectories"].round(2).tolist(),
                            "kinematics_series": {
                                "speed_per_frame": details["speed_per_frame"].round(2).tolist(),
                                "accel_per_frame": details["accel_per_frame"].round(2).tolist(),
                                "freqs_hz": details["freqs_hz"][details["freqs_hz"] <= 6.0].round(3).tolist(),
                                "power_spectrum": details["power_spectrum"][details["freqs_hz"] <= 6.0].round(3).tolist(),
                            },
                        },
                    )
                    return

                if p == "/api/parse-observer-params":
                    filename = body.get("filename")
                    content = body.get("content")
                    if not filename or not content:
                        self._send_json(400, {"error": "Missing filename or content."})
                        return
                    safe_name = re.sub(r"[^a-zA-Z0-9._-]", "_", Path(str(filename)).name)
                    dest = state.uploads_dir / f"obs_{int(time.time() * 1000)}_{safe_name}"
                    dest.write_text(str(content), encoding="utf-8")
                    params = load_observer_params_from_file(dest)
                    self._send_json(200, params.to_dict())
                    return

                if p == "/api/manipulate":
                    target = state.resolve_input_path(body.get("inputPath", "sample_data/walker_13pt.mp4"))
                    traj, qual, _ = load_input_trajectories(target)
                    cid = str(body.get("manipulationId", "original"))
                    manip_id = "duration_manipulation" if cid in ("short_duration", "long_duration") else cid
                    m_traj, m_fps = apply_manipulation(
                        traj,
                        manip_id,
                        body.get("params") or {},
                        fps=qual.fps,
                        seed=int(body.get("seed", 42)),
                    )
                    m_props, m_details = compute_kinematics(m_traj, fps=m_fps)
                    self._send_json(
                        200,
                        {
                            "manipulation_id": cid,
                            "fps": m_fps,
                            "stimulus_properties": m_props.to_dict(),
                            "trajectories_preview": m_details["clean_trajectories"].round(2).tolist(),
                        },
                    )
                    return

                if p == "/api/run":
                    target = state.resolve_input_path(body.get("inputPath", "sample_data/walker_13pt.mp4"))
                    h_raw = body.get("healthyParams")
                    p_raw = body.get("pddParams")
                    h_obj = ObserverParameters(**h_raw) if h_raw else None
                    p_obj = ObserverParameters(**p_raw) if p_raw else None
                    real_list = [RealBehavioralData(**r) for r in (body.get("realBehavioralData") or [])]
                    report = run_full_pipeline(
                        input_path=target,
                        output_dir=state.web_out_dir,
                        healthy_params=h_obj,
                        pdd_params=p_obj,
                        pdd_preset=str(body.get("pddPreset", "moderate")),
                        n_trials=int(body.get("nTrials", 200)),
                        task_mode=str(body.get("taskMode", "2afc")),
                        seed=int(body.get("seed", 42)),
                        real_behavioral_data=real_list,
                    )
                    self._send_json(200, report)
                    return

                if p == "/api/study/upload-stimulus":
                    from study_core.api_dispatch import dispatch_study_action

                    filename = body.get("filename")
                    b64 = body.get("base64")
                    if not filename or not b64:
                        self._send_json(400, {"error": "Missing filename or file content."})
                        return
                    safe_name = re.sub(r"[^a-zA-Z0-9._-]", "_", Path(str(filename)).name)
                    ext = Path(safe_name).suffix.lower()
                    if ext not in (".mp4", ".avi", ".mov", ".mkv", ".csv"):
                        self._send_json(400, {"error": f"Unsupported file type: {ext}"})
                        return
                    dest = state.uploads_dir / f"study_{int(time.time() * 1000)}_{safe_name}"
                    dest.write_bytes(base64.b64decode(str(b64)))
                    meta = dict(body.get("metadata") or {})
                    meta["file_path"] = str(dest)
                    actor_role = str(self.headers.get("X-Actor-Role") or body.get("actorRole") or "researcher")
                    out = dispatch_study_action("stimulus_import", meta, actor_role=actor_role, base_data_dir=state.data_dir)
                    self._send_json(200, out)
                    return

                if p.startswith("/api/study/"):
                    from study_core.api_dispatch import dispatch_study_action

                    action = p.split("/api/study/", 1)[1].strip("/")
                    if not re.match(r"^[a-z0-9_]+$", action):
                        self._send_json(400, {"error": "Invalid study action."})
                        return
                    actor_role = str(self.headers.get("X-Actor-Role") or body.get("actorRole") or "researcher")
                    payload = body.get("payload") if isinstance(body, dict) and "payload" in body else body
                    out = dispatch_study_action(action, payload or {}, actor_role=actor_role, base_data_dir=state.data_dir)
                    self._send_json(200, out)
                    return

                self._send_json(404, {"error": f"Unknown endpoint: {p}"})
            except Exception as exc:
                state.logger.exception("POST %s failed", p)
                self._send_json(500, {"error": str(exc)})

    return RequestHandler


def main() -> int:
    args = _parse_args()
    data_dir = Path(args.data_dir).resolve()
    samples_dir = Path(args.samples_dir).resolve()
    data_dir.mkdir(parents=True, exist_ok=True)
    log_dir = data_dir / "logs"
    log_dir.mkdir(parents=True, exist_ok=True)

    _configure_env(data_dir)

    logging.basicConfig(
        level=logging.INFO,
        format="%(asctime)s [%(levelname)s] %(message)s",
        handlers=[
            logging.FileHandler(log_dir / "backend.log", encoding="utf-8"),
            logging.StreamHandler(sys.stderr),
        ],
    )
    logger = logging.getLogger("pdd_backend")

    if args.check:
        import cv2
        import matplotlib
        import numpy
        import openpyxl
        import pandas
        import reportlab
        import scipy
        import sklearn
        from analysis.pipeline import run_full_pipeline  # noqa: F401
        from study_core.api_dispatch import dispatch_study_action  # noqa: F401

        print(
            json.dumps(
                {
                    "check": "ok",
                    "numpy": numpy.__version__,
                    "scipy": scipy.__version__,
                    "cv2": cv2.__version__,
                    "matplotlib": matplotlib.__version__,
                    "pandas": pandas.__version__,
                    "sklearn": sklearn.__version__,
                    "reportlab": reportlab.__version__,
                    "openpyxl": openpyxl.__version__,
                }
            ),
            flush=True,
        )
        return 0

    state = BackendState(data_dir=data_dir, samples_dir=samples_dir, logger=logger)
    handler_cls = create_handler(state)
    server = ThreadingHTTPServer(("127.0.0.1", int(args.port)), handler_cls)
    actual_port = server.server_address[1]
    logger.info("Backend server started on 127.0.0.1:%s (data_dir=%s)", actual_port, data_dir)
    print(f"PDD_BACKEND_READY:{json.dumps({'port': actual_port, 'pid': os.getpid()})}", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
        logger.info("Backend server stopped cleanly.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
