"""رابط گرافیکی ۹ صفحه‌ای Streamlit به زبان فارسی برای شبیه‌ساز محاسباتی حرکت بیولوژیک در PDD."""

from __future__ import annotations

import tempfile
from pathlib import Path

import matplotlib.pyplot as plt
import pandas as pd
import streamlit as st

from analysis.kinematics import compute_kinematics
from analysis.pipeline import load_input_trajectories, run_full_pipeline
from config.defaults import (
    DEFAULT_N_TRIALS,
    DEFAULT_SEED,
    DEFAULT_TASK_MODE,
    HEALTHY_BASELINE_PARAMS,
    MANIPULATION_CONDITIONS,
    PDD_HYPOTHETICAL_PRESETS,
)
from data.schemas import ObserverParameters
from models.observer import load_observer_params_from_file
from stimuli.manipulations import apply_manipulation


PAGES = [
    "۱. داشبورد",
    "۲. بارگذاری ویدیو",
    "۳. تحلیل حرکت",
    "۴. دست‌کاری محرک",
    "۵. پیکربندی مشاهده‌گر",
    "۶. اجرای شبیه‌سازی",
    "۷. نتایج آماری",
    "۸. پاسخ‌ها (Q1–Q9)",
    "۹. خروجی فایل‌ها",
]

MANIP_LABELS_FA = {
    "original": "حرکت بیولوژیک سالم",
    "spatial_scramble": "درهم‌ریختگی فضایی",
    "temporal_scramble": "درهم‌ریختگی زمانی",
    "spatial_noise": "نویز فضایی (σ=12 px)",
    "temporal_noise": "نویز زمانی (jitter=0.45)",
    "point_removal": "حذف تصادفی نقاط (45%)",
    "speed_change": "تغییر سرعت (2.0x)",
    "short_duration": "مدت کوتاه (0.50 s)",
    "long_duration": "مدت طولانی (2.50 s)",
}


def _init_state() -> None:
    if "input_path" not in st.session_state:
        default_sample = Path("sample_data/walker_13pt.mp4")
        st.session_state["input_path"] = str(default_sample) if default_sample.exists() else ""
    if "healthy_params" not in st.session_state:
        st.session_state["healthy_params"] = HEALTHY_BASELINE_PARAMS
    if "pdd_params" not in st.session_state:
        st.session_state["pdd_params"] = PDD_HYPOTHETICAL_PRESETS["moderate"]
    if "pdd_preset" not in st.session_state:
        st.session_state["pdd_preset"] = "moderate"
    if "seed" not in st.session_state:
        st.session_state["seed"] = DEFAULT_SEED
    if "n_trials" not in st.session_state:
        st.session_state["n_trials"] = DEFAULT_N_TRIALS
    if "task_mode" not in st.session_state:
        st.session_state["task_mode"] = DEFAULT_TASK_MODE
    if "real_behavioral_data" not in st.session_state:
        st.session_state["real_behavioral_data"] = []
    if "report_data" not in st.session_state:
        st.session_state["report_data"] = None
    if "preview_trajectories" not in st.session_state:
        st.session_state["preview_trajectories"] = None
    if "preview_quality" not in st.session_state:
        st.session_state["preview_quality"] = None


def _ensure_preview_loaded() -> bool:
    if st.session_state["preview_trajectories"] is not None:
        return True
    p = st.session_state.get("input_path") or ""
    if p and Path(p).exists():
        traj, qual, _ = load_input_trajectories(p)
        st.session_state["preview_trajectories"] = traj
        st.session_state["preview_quality"] = qual.to_dict()
        return True
    return False


def _render_provenance_legend() -> None:
    st.info(
        "**تفکیک سطوح علمی**: "
        "(۱) **ویژگی‌های محرک** = سنجش عینی بینایی ماشین و سینماتیک؛ "
        "(۲) **پارامترهای مشاهده‌گر** = تنظیمات مدل محاسباتی؛ "
        "(۳) **پیش‌بینی‌های مدل** = **شبیه‌سازی فرضی - داده بالینی بیمار نیست** مگر آنکه برازش تجربی انجام شده باشد؛ "
        "(۴) **داده‌های رفتاری واقعی** = داده‌های انسانی واردشده به‌صورت مجزا."
    )


def run_streamlit_app() -> None:
    st.set_page_config(
        page_title="شبیه‌ساز محاسباتی حرکت بیولوژیک در PDD",
        layout="wide",
        initial_sidebar_state="expanded",
    )
    st.markdown(
        "<style>.stApp { direction: rtl; text-align: right; }</style>",
        unsafe_allow_html=True,
    )
    _init_state()

    st.sidebar.title("شبیه‌ساز حرکت بیولوژیک PDD")
    st.sidebar.caption("میز کار علوم اعصاب محاسباتی")
    page = st.sidebar.radio("ناوبری صفحات", PAGES, index=0)

    st.sidebar.markdown("---")
    st.sidebar.subheader("کنترل‌های سراسری اجرا")
    st.session_state["seed"] = int(
        st.sidebar.number_input("بذر تصادفی (Seed)", min_value=0, max_value=999999, value=int(st.session_state["seed"]), step=1)
    )
    st.session_state["n_trials"] = int(
        st.sidebar.slider("تعداد آزمایش در هر شرط", min_value=40, max_value=400, value=int(st.session_state["n_trials"]), step=20)
    )
    st.session_state["task_mode"] = st.sidebar.selectbox(
        "پارادایم تکلیف ادراکی",
        ["2afc", "yes_no"],
        index=0 if st.session_state["task_mode"] == "2afc" else 1,
    )

    if st.sidebar.button("اجرای خط لوله کامل", type="primary", use_container_width=True):
        inp = st.session_state.get("input_path", "")
        if not inp or not Path(inp).exists():
            st.sidebar.error("ویدیو یا فایل CSV معتبری انتخاب نشده است.")
        else:
            with st.spinner("در حال ردیابی نقاط، تحلیل سینماتیک، شبیه‌سازی ۲۰۰ آزمایشی، روان‌سنجی و تولید گزارش فارسی..."):
                report = run_full_pipeline(
                    input_path=inp,
                    output_dir="outputs/streamlit_run",
                    healthy_params=st.session_state["healthy_params"],
                    pdd_params=st.session_state["pdd_params"],
                    n_trials=st.session_state["n_trials"],
                    task_mode=st.session_state["task_mode"],
                    seed=st.session_state["seed"],
                    real_behavioral_data=st.session_state["real_behavioral_data"],
                )
                st.session_state["report_data"] = report
                traj, qual, _ = load_input_trajectories(inp)
                st.session_state["preview_trajectories"] = traj
                st.session_state["preview_quality"] = qual.to_dict()
            st.sidebar.success("تحلیل کامل شد! وارد بخش «۸. پاسخ‌ها» یا «۹. خروجی فایل‌ها» شوید.")

    if page == "۱. داشبورد":
        st.title("شبیه‌ساز محاسباتی حرکت بیولوژیک در PDD")
        _render_provenance_legend()
        col1, col2, col3, col4 = st.columns(4)
        inp_label = Path(st.session_state["input_path"]).name if st.session_state["input_path"] else "ندارد"
        col1.metric("محرک فعال", inp_label)
        col2.metric("پارادایم تکلیف", st.session_state["task_mode"].upper())
        col3.metric("آزمایش در هر شرط", st.session_state["n_trials"])
        col4.metric("بذر تکرارپذیری", st.session_state["seed"])

        st.markdown("### راهنمای شروع سریع")
        st.write(
            "۱. به صفحه **۲. بارگذاری ویدیو** بروید (یا ویدیوی نمونه ۱۳ نقطه‌ای `walker_13pt.mp4` را نگه دارید).\n"
            "۲. در **۵. پیکربندی مشاهده‌گر**، پارامترهای مشاهده‌گر سالم و مدل فرضی PDD را تنظیم یا از JSON/CSV وارد کنید.\n"
            "۳. دکمه **اجرای خط لوله کامل** را بزنید.\n"
            "۴. گزارش فارسی پرسش‌های ۱ تا ۹ را در **۸. پاسخ‌ها** مطالعه و فایل‌های PDF/CSV/PNG را در **۹. خروجی فایل‌ها** دانلود کنید."
        )

        if st.button("اجرای فوری تحلیل روی محرک فعال", type="primary"):
            inp = st.session_state.get("input_path", "")
            if inp and Path(inp).exists():
                with st.spinner("در حال اجرای خط لوله شبیه‌سازی..."):
                    st.session_state["report_data"] = run_full_pipeline(
                        input_path=inp,
                        output_dir="outputs/streamlit_run",
                        healthy_params=st.session_state["healthy_params"],
                        pdd_params=st.session_state["pdd_params"],
                        n_trials=st.session_state["n_trials"],
                        task_mode=st.session_state["task_mode"],
                        seed=st.session_state["seed"],
                        real_behavioral_data=st.session_state["real_behavioral_data"],
                    )
                st.success("اجرا کامل شد! برای مشاهده پاسخ‌های Q1–Q9 به بخش «۸. پاسخ‌ها» بروید.")

        if st.session_state["report_data"] is not None:
            rep = st.session_state["report_data"]
            st.markdown("### خلاصه آخرین اجرا")
            c1, c2, c3, c4 = st.columns(4)
            c1.metric("دقت مشاهده‌گر سالم", f"{rep['healthy_baseline_sdt']['accuracy']:.1%}")
            c2.metric("دقت PDD (فرضی)", f"{rep['pdd_baseline_sdt']['accuracy']:.1%}")
            c3.metric("شکاف d-prime (سالم - PDD)", f"{rep['comparison_stats']['d_prime_diff_healthy_minus_pdd']:+.3f}")
            c4.metric("اندازه اثر Cohen's d", f"{rep['comparison_stats']['cohens_d']:+.3f}")

    elif page == "۲. بارگذاری ویدیو":
        st.title("۲. ورودی ویدیو یا فایل مختصات (CSV)")
        st.caption("دسته ۱: ویژگی‌های محرک و کیفیت ردیابی بینایی ماشین (هرگز به‌عنوان نقص ادراکی تفسیر نمی‌شود)")

        if st.button("بارگذاری ویدیوی نمونه ۱۳ نقطه‌ای (sample_data/walker_13pt.mp4)"):
            st.session_state["input_path"] = "sample_data/walker_13pt.mp4"
            st.session_state["preview_trajectories"] = None
            _ensure_preview_loaded()
            st.success("ویدیوی نمونه walker_13pt.mp4 بارگذاری شد.")

        uploaded = st.file_uploader(
            "بارگذاری ویدیوی حرکت بیولوژیک نقطه‌نورانی (MP4/AVI/MOV) یا فایل CSV مختصات (frame, point_id, x, y)",
            type=["mp4", "avi", "mov", "csv"],
        )
        if uploaded is not None:
            tmp_dir = Path(tempfile.gettempdir()) / "pdd_biomotion_uploads"
            tmp_dir.mkdir(parents=True, exist_ok=True)
            dest = tmp_dir / uploaded.name
            dest.write_bytes(uploaded.getvalue())
            st.session_state["input_path"] = str(dest)
            st.session_state["preview_trajectories"] = None
            _ensure_preview_loaded()
            st.success(f"بارگذاری و ردیابی انجام شد: {uploaded.name}")

        if _ensure_preview_loaded():
            qual = st.session_state["preview_quality"]
            st.subheader("کیفیت ردیابی بینایی ماشین (پیش‌نمایش Q1)")
            st.dataframe(pd.DataFrame([qual]), use_container_width=True)

    elif page == "۳. تحلیل حرکت":
        st.title("۳. تحلیل حرکت و سینماتیک")
        st.caption("دسته ۱: ویژگی‌های عینی فیزیکی مسیرهای استخراج‌شده")
        if not _ensure_preview_loaded():
            st.warning("ابتدا در صفحه ۲ یک ویدیو یا فایل CSV بارگذاری کنید.")
        else:
            traj = st.session_state["preview_trajectories"]
            fps = float(st.session_state["preview_quality"]["fps"])
            props, details = compute_kinematics(traj, fps=fps)
            st.dataframe(pd.DataFrame([props.to_dict()]), use_container_width=True)

            col_a, col_b = st.columns(2)
            with col_a:
                fig, ax = plt.subplots(figsize=(5.5, 4.2))
                clean = details["clean_trajectories"]
                for j in range(clean.shape[1]):
                    ax.plot(clean[:, j, 0], clean[:, j, 1], alpha=0.6)
                ax.scatter(clean[0, :, 0], clean[0, :, 1], c="#0F172A", s=24)
                ax.invert_yaxis()
                ax.set_title("Tracked Point Trajectories")
                ax.set_xlabel("X (px)")
                ax.set_ylabel("Y (px)")
                st.pyplot(fig)
                plt.close(fig)
            with col_b:
                fig, ax = plt.subplots(figsize=(5.5, 4.2))
                im = ax.imshow(details["corr_matrix"], cmap="RdBu_r", vmin=-1, vmax=1)
                ax.set_title("Inter-Point Speed Cross-Correlation")
                fig.colorbar(im, ax=ax)
                st.pyplot(fig)
                plt.close(fig)

    elif page == "۴. دست‌کاری محرک":
        st.title("۴. کاوشگر دست‌کاری کنترل‌شده محرک")
        st.caption("دسته ۱: ویژگی‌های محرک (نسخه اصلی تغییر نمی‌کند؛ تبدیل‌ها از بذر تصادفی بازتولید می‌شوند)")
        if not _ensure_preview_loaded():
            st.warning("ابتدا یک محرک بارگذاری کنید.")
        else:
            traj = st.session_state["preview_trajectories"]
            fps = float(st.session_state["preview_quality"]["fps"])
            cond_map = {MANIP_LABELS_FA.get(c["id"], c["label"]): c for c in MANIPULATION_CONDITIONS}
            chosen = st.selectbox("انتخاب شرط دست‌کاری", list(cond_map.keys()))
            c_spec = cond_map[chosen]
            manip_id = "duration_manipulation" if c_spec["id"] in ("short_duration", "long_duration") else c_spec["id"]
            m_traj, m_fps = apply_manipulation(
                traj, manip_id, c_spec["params"], fps=fps, seed=int(st.session_state["seed"])
            )
            m_props, _ = compute_kinematics(m_traj, fps=m_fps)
            st.write(f"ابعاد محرک دست‌کاری‌شده: `{m_traj.shape}` با نرخ `{m_fps:.1f}` فریم بر ثانیه")
            st.dataframe(pd.DataFrame([m_props.to_dict()]), use_container_width=True)

            fig, ax = plt.subplots(figsize=(5.5, 4.5))
            frame_idx = st.slider("انتخاب فریم", 0, max(0, m_traj.shape[0] - 1), 0)
            ax.scatter(m_traj[frame_idx, :, 0], m_traj[frame_idx, :, 1], c="#1D4ED8", s=45)
            ax.invert_yaxis()
            ax.set_title(f"{c_spec['label']} — Frame {frame_idx}")
            ax.set_xlabel("X (px)")
            ax.set_ylabel("Y (px)")
            st.pyplot(fig)
            plt.close(fig)

    elif page == "۵. پیکربندی مشاهده‌گر":
        st.title("۵. پیکربندی مشاهده‌گرهای محاسباتی")
        st.caption("دسته ۲: پارامترهای مشاهده‌گر (کاملاً مجزا از ویژگی‌های محرک و داده‌های بالینی واقعی)")
        st.warning("تمامی پیش‌فرض‌های PDD مفروضات فرضی هستند و حقایق بالینی نیستند. امکان ورود پارامترهای تجربی از فایل JSON/CSV نیز فراهم است.")

        col_h, col_p = st.columns(2)
        with col_h:
            st.subheader("مشاهده‌گر پایه سالم")
            h = st.session_state["healthy_params"]
            h_sens = st.slider("نویز حسی (سالم)", 0.05, 1.0, float(h.sensory_noise), 0.01)
            h_mot = st.slider("حساسیت حرکتی (سالم)", 0.1, 1.5, float(h.motion_sensitivity), 0.02)
            h_temp = st.slider("یکپارچه‌سازی زمانی (سالم)", 0.1, 1.0, float(h.temporal_integration), 0.02)
            h_spat = st.slider("یکپارچه‌سازی فضایی (سالم)", 0.1, 1.0, float(h.spatial_integration), 0.02)
            h_att = st.slider("ظرفیت توجه (سالم)", 0.1, 1.0, float(h.attention), 0.02)
            h_dec = st.slider("عدم قطعیت تصمیم‌گیری (سالم)", 0.02, 1.0, float(h.decision_uncertainty), 0.01)
            st.session_state["healthy_params"] = ObserverParameters(
                name="Healthy Observer",
                role="healthy",
                provenance="baseline_healthy",
                provenance_note="پارامترهای مرجع محاسباتی سالم",
                sensory_noise=h_sens,
                motion_sensitivity=h_mot,
                temporal_integration=h_temp,
                spatial_integration=h_spat,
                attention=h_att,
                decision_uncertainty=h_dec,
            )

        with col_p:
            st.subheader("مشاهده‌گر PDD (شبیه‌سازی فرضی)")
            preset_choice = st.selectbox(
                "پیش‌فرض فرضی PDD (مفروض مدل، نه داده بالینی)",
                ["mild", "moderate", "strong", "custom"],
                index=["mild", "moderate", "strong", "custom"].index(
                    st.session_state["pdd_preset"] if st.session_state["pdd_preset"] in ["mild", "moderate", "strong", "custom"] else "moderate"
                ),
            )
            if preset_choice != st.session_state["pdd_preset"] and preset_choice in PDD_HYPOTHETICAL_PRESETS:
                st.session_state["pdd_preset"] = preset_choice
                st.session_state["pdd_params"] = PDD_HYPOTHETICAL_PRESETS[preset_choice]

            p = st.session_state["pdd_params"]
            p_sens = st.slider("نویز حسی (PDD)", 0.05, 1.0, float(p.sensory_noise), 0.01)
            p_mot = st.slider("حساسیت حرکتی (PDD)", 0.1, 1.5, float(p.motion_sensitivity), 0.02)
            p_temp = st.slider("یکپارچه‌سازی زمانی (PDD)", 0.1, 1.0, float(p.temporal_integration), 0.02)
            p_spat = st.slider("یکپارچه‌سازی فضایی (PDD)", 0.1, 1.0, float(p.spatial_integration), 0.02)
            p_att = st.slider("ظرفیت توجه (PDD)", 0.1, 1.0, float(p.attention), 0.02)
            p_dec = st.slider("عدم قطعیت تصمیم‌گیری (PDD)", 0.02, 1.0, float(p.decision_uncertainty), 0.01)
            st.session_state["pdd_params"] = ObserverParameters(
                name=p.name,
                role="pdd",
                provenance=p.provenance if p.provenance == "empirical_imported" else "hypothetical_preset",
                provenance_note=p.provenance_note,
                sensory_noise=p_sens,
                motion_sensitivity=p_mot,
                temporal_integration=p_temp,
                spatial_integration=p_spat,
                attention=p_att,
                decision_uncertainty=p_dec,
            )

            param_file = st.file_uploader("ورود پارامترهای تجربی PDD (JSON یا CSV)", type=["json", "csv"])
            if param_file is not None:
                tmp_p = Path(tempfile.gettempdir()) / param_file.name
                tmp_p.write_bytes(param_file.getvalue())
                try:
                    loaded_p = load_observer_params_from_file(tmp_p)
                    st.session_state["pdd_params"] = loaded_p
                    st.session_state["pdd_preset"] = "custom"
                    st.success(f"پارامترهای تجربی بارگذاری شدند: {loaded_p.name}")
                except Exception as exc:
                    st.error(f"خطا در بارگذاری پارامترها: {exc}")

    elif page == "۶. اجرای شبیه‌سازی":
        st.title("۶. اجرای شبیه‌سازی محاسباتی")
        _render_provenance_legend()
        if st.button("اجرای شبیه‌سازی تکرارپذیر کامل", type="primary"):
            inp = st.session_state.get("input_path", "")
            if not inp or not Path(inp).exists():
                st.error("ابتدا یک ویدیو یا فایل CSV انتخاب یا بارگذاری کنید.")
            else:
                with st.spinner("در حال اجرای خط لوله کامل شبیه‌سازی..."):
                    st.session_state["report_data"] = run_full_pipeline(
                        input_path=inp,
                        output_dir="outputs/streamlit_run",
                        healthy_params=st.session_state["healthy_params"],
                        pdd_params=st.session_state["pdd_params"],
                        n_trials=st.session_state["n_trials"],
                        task_mode=st.session_state["task_mode"],
                        seed=st.session_state["seed"],
                        real_behavioral_data=st.session_state["real_behavioral_data"],
                    )
                st.success("شبیه‌سازی با موفقیت انجام شد!")

        if st.session_state["report_data"] is not None:
            rep = st.session_state["report_data"]
            st.subheader("پیش‌بینی‌های پایه SDT و بیزی (شبیه‌سازی فرضی - داده بالینی بیمار نیست)")
            st.dataframe(
                pd.DataFrame([rep["healthy_baseline_sdt"], rep["pdd_baseline_sdt"]]),
                use_container_width=True,
            )

    elif page == "۷. نتایج آماری":
        st.title("۷. مقایسه‌های آماری، روان‌سنجی و حساسیت")
        rep = st.session_state.get("report_data")
        if rep is None:
            st.info("ابتدا شبیه‌سازی را از منوی کناری یا صفحه ۶ اجرا کنید.")
        else:
            st.warning("پیش‌بینی‌های مدل زیر: شبیه‌سازی فرضی - داده بالینی بیمار نیست")
            st.subheader("مقایسه بوت‌استرپ (بازه اطمینان ۹۵٪ و اندازه اثر)")
            st.json(rep["comparison_stats"])
            st.subheader("شکاف عملکردی در دست‌کاری‌های محرک")
            st.dataframe(pd.DataFrame(rep["manipulation_rows"]), use_container_width=True)
            st.subheader("تحلیل حساسیت پارامترها")
            st.dataframe(pd.DataFrame(rep["sensitivity_rows"]), use_container_width=True)

            figs = rep["artifacts"]["figures"]
            for fname in [
                "fig3_observer_sdt_comparison.png",
                "fig4_stimulus_manipulations.png",
                "fig5_psychometric_functions.png",
                "fig6_parameter_sensitivity.png",
            ]:
                if fname in figs and Path(figs[fname]).exists():
                    st.image(figs[fname], use_container_width=True)

    elif page == "۸. پاسخ‌ها (Q1–Q9)":
        st.title("۸. گزارش پاسخ‌ها (سوال‌های ۱ تا ۹)")
        rep = st.session_state.get("report_data")
        if rep is None:
            st.info("ابتدا دکمه «اجرای خط لوله کامل» را بزنید تا گزارش Q1–Q9 تولید شود.")
        else:
            lang_choice = st.radio("زبان گزارش / Report Language", ["فارسی (Persian)", "English"], horizontal=True)
            is_fa = lang_choice.startswith("فارسی") and bool(rep.get("answers_fa"))
            _render_provenance_legend()
            figs = rep["artifacts"]["figures"]
            items = rep["answers_fa"] if is_fa else rep["answers"]
            for ans in items:
                with st.container(border=True):
                    if is_fa:
                        st.markdown(
                            f'<div dir="rtl" style="text-align:right"><h4>{ans["id"]}. {ans["title"]}</h4><p>{ans["answer"]}</p></div>',
                            unsafe_allow_html=True,
                        )
                    else:
                        st.subheader(f"{ans['id']}. {ans['title']}")
                        st.caption(f"Category: {ans['category']}")
                        st.write(ans["answer"])
                    if ans["numbers_table"]:
                        st.dataframe(pd.DataFrame(ans["numbers_table"]), use_container_width=True)
                    fig_key = ans.get("figure")
                    if fig_key and fig_key in figs and Path(figs[fig_key]).exists():
                        st.image(figs[fig_key], use_container_width=True)

    elif page == "۹. خروجی فایل‌ها":
        st.title("۹. دریافت گزارش، جدول‌های CSV و نمودارها")
        rep = st.session_state.get("report_data")
        if rep is None:
            st.info("ابتدا شبیه‌سازی را اجرا کنید تا فایل‌های خروجی ساخته شوند.")
        else:
            arts = rep["artifacts"]
            col_fa, col_en = st.columns(2)
            with col_fa:
                pdf_fa_str = arts.get("pdf_report_fa") or ""
                if pdf_fa_str and Path(pdf_fa_str).exists():
                    pdf_fa_p = Path(pdf_fa_str)
                    st.download_button(
                        "دانلود گزارش کامل PDF (فارسی)",
                        data=pdf_fa_p.read_bytes(),
                        file_name=pdf_fa_p.name,
                        mime="application/pdf",
                        type="primary",
                    )
                md_fa_str = arts.get("markdown_report_fa") or ""
                if md_fa_str and Path(md_fa_str).exists():
                    st.download_button("دانلود Markdown فارسی", data=Path(md_fa_str).read_bytes(), file_name="report_fa.md", mime="text/markdown")
                html_fa_str = arts.get("html_report_fa") or ""
                if html_fa_str and Path(html_fa_str).exists():
                    st.download_button("دانلود HTML فارسی", data=Path(html_fa_str).read_bytes(), file_name="report_fa.html", mime="text/html")
            with col_en:
                pdf_p = Path(arts["pdf_report"])
                if pdf_p.exists():
                    st.download_button(
                        "Download Full PDF Answer Report (English)",
                        data=pdf_p.read_bytes(),
                        file_name=pdf_p.name,
                        mime="application/pdf",
                    )
                md_p = Path(arts["markdown_report"])
                if md_p.exists():
                    st.download_button("Download Markdown Report (EN)", data=md_p.read_bytes(), file_name="report.md", mime="text/markdown")

            st.subheader("جدول‌های CSV")
            for cname, cpath in arts["csv_tables"].items():
                cp = Path(cpath)
                if cp.exists():
                    st.download_button(f"دانلود {cname}", data=cp.read_bytes(), file_name=cname, mime="text/csv")

            st.subheader("نمودارهای PNG")
            for fname, fpath in arts["figures"].items():
                fp = Path(fpath)
                if fp.exists():
                    st.download_button(f"دانلود {fname}", data=fp.read_bytes(), file_name=fname, mime="image/png")
