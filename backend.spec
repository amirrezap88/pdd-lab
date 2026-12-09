# -*- mode: python ; coding: utf-8 -*-
"""PyInstaller spec for bundling the PDD computational backend as pdd-backend.exe (--onedir)."""

from PyInstaller.utils.hooks import collect_data_files, collect_submodules

datas = [
    ("resources/fonts", "resources/fonts"),
    ("sample_data", "sample_data"),
]
datas += collect_data_files("reportlab")
datas += collect_data_files("matplotlib")

hiddenimports = (
    collect_submodules("scipy.special")
    + collect_submodules("scipy.optimize")
    + collect_submodules("scipy.stats")
    + collect_submodules("scipy.signal")
    + collect_submodules("sklearn.metrics")
    + collect_submodules("sklearn.utils")
    + [
        "analysis.kinematics",
        "analysis.decision_model",
        "analysis.statistics",
        "analysis.questions",
        "analysis.report_export",
        "analysis.pipeline",
        "config.defaults",
        "data.schemas",
        "models.observer",
        "preprocessing.point_tracker",
        "preprocessing.video_io",
        "stimuli.manipulations",
        "visualization.plots",
        "openpyxl",
        "study_core",
        "study_core.db",
        "study_core.stimuli_generator",
        "study_core.experiment_engine",
        "study_core.behavioral_stats",
        "study_core.comparison_engine",
        "study_core.reports_export",
        "study_core.virtual_cohort",
        "study_core.api_dispatch",
    ]
)

a = Analysis(
    ["backend_server.py"],
    pathex=["."],
    binaries=[],
    datas=datas,
    hiddenimports=hiddenimports,
    hookspath=[],
    hooksconfig={},
    runtime_hooks=[],
    excludes=["streamlit", "pytest", "tkinter", "IPython", "notebook"],
    noarchive=False,
)

pyz = PYZ(a.pure)

exe = EXE(
    pyz,
    a.scripts,
    [],
    exclude_binaries=True,
    name="pdd-backend",
    debug=False,
    bootloader_ignore_signals=False,
    strip=False,
    upx=False,
    console=True,
    icon="build/icon.ico",
)

coll = COLLECT(
    exe,
    a.binaries,
    a.datas,
    strip=False,
    upx=False,
    name="pdd-backend",
)
