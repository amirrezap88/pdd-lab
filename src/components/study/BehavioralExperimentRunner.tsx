import React, { useEffect, useRef, useState } from 'react';
import { Maximize2, Minimize2, PauseCircle, Play, RotateCcw, XCircle } from 'lucide-react';
import { apiStudyAction, getStudyVideoUrl } from '../../utils/apiClient';
import { computeReactionTimeMs } from '../../utils/studyRules';
import type { ActorRole, ExperimentSessionState, ParticipantSafeStimulus, StudyParticipant } from '../../types';

interface Props {
  actorRole: ActorRole;
  preselectedParticipantId?: string | null;
  onExitParticipantMode?: () => void;
}

type Stage = 'setup' | 'instructions' | 'stimulus' | 'question' | 'iti' | 'finished';

const ACTIVE_SESSION_STORAGE_KEY = 'pdd_active_experiment_session_id';

export function BehavioralExperimentRunner({ actorRole, preselectedParticipantId }: Props) {
  const [participants, setParticipants] = useState<StudyParticipant[]>([]);
  const [selectedPid, setSelectedPid] = useState<string>(preselectedParticipantId || '');
  const [randomSeed, setRandomSeed] = useState<number>(2026);
  const [session, setSession] = useState<ExperimentSessionState | null>(null);
  const [stage, setStage] = useState<Stage>('setup');
  const [isPracticePhase, setIsPracticePhase] = useState<boolean>(false);
  const [trialIndex, setTrialIndex] = useState<number>(0);

  // Question state
  const [qIndex, setQIndex] = useState<number>(0);
  const [questionShownMs, setQuestionShownMs] = useState<number>(0);
  const [textDraft, setTextDraft] = useState<string>('');
  const [collectedResponses, setCollectedResponses] = useState<Array<Record<string, unknown>>>([]);
  const [submitting, setSubmitting] = useState<boolean>(false);

  // Playback telemetry
  const [replayCount, setReplayCount] = useState<number>(0);
  const [pauseCount, setPauseCount] = useState<number>(0);
  const [focusLosses, setFocusLosses] = useState<number>(0);
  const [videoLoadOk, setVideoLoadOk] = useState<boolean>(true);
  const [videoErrMsg, setVideoErrMsg] = useState<string>('');
  const [videoStartedMs, setVideoStartedMs] = useState<number>(0);
  const [videoEndedMs, setVideoEndedMs] = useState<number>(0);
  const [playbackDone, setPlaybackDone] = useState<boolean>(false);
  const [isPaused, setIsPaused] = useState<boolean>(false);

  // Fullscreen & crash recovery
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const elapsedBeforePauseMsRef = useRef<number>(0);
  const itiTimerRef = useRef<number | null>(null);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [recoverableSessionId, setRecoverableSessionId] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (preselectedParticipantId) setSelectedPid(preselectedParticipantId);
  }, [preselectedParticipantId]);

  useEffect(() => {
    void (async () => {
      try {
        const res = await apiStudyAction<{ participants: StudyParticipant[] }>(
          'participants_list',
          { include_synthetic: true },
          actorRole
        );
        setParticipants(res.participants || []);
        if (!selectedPid && res.participants?.length) {
          const ready = res.participants.find((p) => p.consent_confirmed);
          if (ready) setSelectedPid(ready.participant_id);
        }
      } catch (e: any) {
        setErr(e.message);
      }
    })();

    const saved = window.localStorage.getItem(ACTIVE_SESSION_STORAGE_KEY);
    if (saved) setRecoverableSessionId(saved);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Track browser focus losses strictly during active trial stages
  useEffect(() => {
    const onVis = () => {
      if (document.hidden && (stage === 'stimulus' || stage === 'question')) {
        setFocusLosses((c) => c + 1);
      }
    };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, [stage]);

  useEffect(() => {
    const onFs = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFs);
    return () => document.removeEventListener('fullscreenchange', onFs);
  }, []);

  const activeList: ParticipantSafeStimulus[] = session
    ? isPracticePhase
      ? session.practice_stimuli
      : session.main_stimuli
    : [];
  const currentStimulus: ParticipantSafeStimulus | null = activeList[trialIndex] || null;

  useEffect(() => {
    return () => {
      if (itiTimerRef.current !== null) {
        window.clearTimeout(itiTimerRef.current);
      }
    };
  }, []);

  // Stimulus black-background crisp dot renderer (exact native FPS timing + H.264 probe + pause/resume preservation)
  useEffect(() => {
    if (stage !== 'stimulus' || !currentStimulus) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const frames = currentStimulus.trajectories_preview || [];
    if (!frames.length) {
      setVideoLoadOk(false);
      setVideoErrMsg('فریم‌های محرک در دسترس نیست.');
      setPlaybackDone(true);
      return;
    }

    const fps = currentStimulus.fps || 30;
    const frameIntervalMs = 1000 / fps;

    const drawFrame = (fIdx: number) => {
      const safeIdx = Math.max(0, Math.min(frames.length - 1, fIdx));
      const w = canvas.width;
      const h = canvas.height;
      ctx.fillStyle = '#000000';
      ctx.fillRect(0, 0, w, h);

      const pts = frames[safeIdx] || [];
      const sx = w / Math.max(1, currentStimulus.width || 480);
      const sy = h / Math.max(1, currentStimulus.height || 480);
      const rad = Math.max(3.5, (currentStimulus.dot_radius || 4) * ((sx + sy) * 0.5));

      ctx.fillStyle = '#FFFFFF';
      for (let i = 0; i < pts.length; i++) {
        const [px, py] = pts[i];
        if (!Number.isFinite(px) || !Number.isFinite(py)) continue;
        ctx.beginPath();
        ctx.arc(px * sx, py * sy, rad, 0, Math.PI * 2);
        ctx.fill();
      }
    };

    if (isPaused) {
      drawFrame(Math.floor(elapsedBeforePauseMsRef.current / frameIntervalMs));
      return;
    }

    // Background async check that MP4 video asset also resolves cleanly on server on initial trial play
    if (elapsedBeforePauseMsRef.current === 0) {
      fetch(getStudyVideoUrl(currentStimulus.stimulus_id), { method: 'HEAD' }).then(
        (r) => {
          if (!r.ok) {
            setVideoLoadOk(false);
            setVideoErrMsg(`HTTP ${r.status} loading MP4`);
          }
        },
        () => {
          // Fallback already renders trajectories cleanly on canvas
        }
      );
    }

    const resumeOffset = elapsedBeforePauseMsRef.current;
    const startOrigin = performance.now() - resumeOffset;
    if (resumeOffset === 0) {
      setVideoStartedMs(startOrigin);
    }
    setPlaybackDone(false);

    let rafId = 0;
    let finished = false;
    let lastElapsed = resumeOffset;

    const tick = (now: number) => {
      const elapsed = now - startOrigin;
      lastElapsed = elapsed;
      const fIdx = Math.floor(elapsed / frameIntervalMs);
      if (fIdx >= frames.length) {
        if (!finished) {
          finished = true;
          elapsedBeforePauseMsRef.current = 0;
          setVideoEndedMs(now);
          setPlaybackDone(true);
        }
        return;
      }
      drawFrame(fIdx);
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(rafId);
      if (!finished) {
        elapsedBeforePauseMsRef.current = lastElapsed;
      }
    };
  }, [stage, currentStimulus, replayCount, isPaused]);

  async function toggleFullscreen() {
    try {
      if (!document.fullscreenElement && containerRef.current) {
        await containerRef.current.requestFullscreen();
      } else if (document.fullscreenElement) {
        await document.exitFullscreen();
      }
    } catch {
      // Fullscreen may be restricted in iframe previews; remain calm and continue cleanly
    }
  }

  async function handleStartOrResume(resumeId?: string) {
    setErr(null);
    try {
      const res = await apiStudyAction<{ session: ExperimentSessionState }>(
        'session_start',
        resumeId
          ? { participant_id: selectedPid || 'RESUME', resume_session_id: resumeId }
          : {
              participant_id: selectedPid,
              random_seed: randomSeed,
              display_width: window.screen.width,
              display_height: window.screen.height,
            },
        actorRole
      );
      const sess = res.session;
      setSession(sess);
      window.localStorage.setItem(ACTIVE_SESSION_STORAGE_KEY, sess.session_id);
      setRecoverableSessionId(null);

      // Resume position cleanly
      if (sess.completed_main_trials > 0 || sess.practice_completed) {
        setIsPracticePhase(false);
        setTrialIndex(sess.current_trial_index);
      } else {
        setIsPracticePhase(sess.practice_enabled && !sess.practice_completed);
        setTrialIndex(0);
      }
      setStage('instructions');
    } catch (e: any) {
      setErr(e.message);
    }
  }

  function beginTrial(practice: boolean, idx: number) {
    if (itiTimerRef.current !== null) {
      window.clearTimeout(itiTimerRef.current);
      itiTimerRef.current = null;
    }
    elapsedBeforePauseMsRef.current = 0;
    setIsPracticePhase(practice);
    setTrialIndex(idx);
    setReplayCount(0);
    setPauseCount(0);
    setFocusLosses(0);
    setVideoLoadOk(true);
    setVideoErrMsg('');
    setCollectedResponses([]);
    setQIndex(0);
    setTextDraft('');
    setPlaybackDone(false);
    setIsPaused(false);
    setStage('stimulus');
  }

  function proceedToQuestions() {
    setQIndex(0);
    setTextDraft('');
    setCollectedResponses([]);
    setQuestionShownMs(performance.now());
    setStage('question');
  }

  async function handleAnswerQuestion(selectedValue: string, freeText: string = '', isMissing = false) {
    if (!session || !currentStimulus || submitting) return;
    const q = session.questions[qIndex];
    const submittedMs = performance.now();
    const rt = computeReactionTimeMs(questionShownMs, submittedMs);

    const record: Record<string, unknown> = {
      question_id: q.id,
      selected_answer_raw: selectedValue,
      free_text_raw: freeText,
      is_missing: isMissing,
      is_timed_out: false,
      is_aborted: false,
      question_shown_ms: questionShownMs,
      response_submitted_ms: submittedMs,
      reaction_time_ms: rt,
    };

    const updated = [...collectedResponses, record];
    if (qIndex + 1 < session.questions.length) {
      setCollectedResponses(updated);
      setQIndex(qIndex + 1);
      setTextDraft('');
      setQuestionShownMs(performance.now());
      return;
    }

    // All 5 questions answered -> persist atomic trial + responses
    setSubmitting(true);
    setErr(null);
    try {
      const res = await apiStudyAction<{ session: ExperimentSessionState }>(
        'session_submit_trial',
        {
          session_id: session.session_id,
          stimulus_id: currentStimulus.stimulus_id,
          trial_order: trialIndex,
          is_practice: isPracticePhase,
          video_load_ok: videoLoadOk,
          video_error_msg: videoErrMsg,
          video_started_ms: videoStartedMs,
          video_ended_ms: videoEndedMs,
          video_duration_measured_ms: videoEndedMs > videoStartedMs ? Math.round(videoEndedMs - videoStartedMs) : 0,
          replay_count: replayCount,
          pause_count: pauseCount,
          browser_focus_losses: focusLosses,
          trial_status: 'completed',
          responses: updated,
        },
        actorRole
      );
      const nextSess = res.session;
      setSession(nextSess);

      if (isPracticePhase) {
        if (trialIndex + 1 < nextSess.practice_stimuli.length) {
          setStage('iti');
          itiTimerRef.current = window.setTimeout(() => beginTrial(true, trialIndex + 1), 650);
        } else {
          // Practice completed; transition cleanly to first main trial
          setStage('iti');
          itiTimerRef.current = window.setTimeout(() => beginTrial(false, nextSess.current_trial_index), 900);
        }
      } else {
        if (nextSess.status === 'completed' || trialIndex + 1 >= nextSess.main_stimuli.length) {
          window.localStorage.removeItem(ACTIVE_SESSION_STORAGE_KEY);
          setStage('finished');
        } else {
          setStage('iti');
          itiTimerRef.current = window.setTimeout(() => beginTrial(false, trialIndex + 1), 650);
        }
      }
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleAbortSession() {
    if (!session) return;
    if (itiTimerRef.current !== null) {
      window.clearTimeout(itiTimerRef.current);
      itiTimerRef.current = null;
    }
    try {
      await apiStudyAction(
        'session_status',
        { session_id: session.session_id, status: 'aborted', reason: 'Experimenter aborted active run' },
        actorRole
      );
      window.localStorage.removeItem(ACTIVE_SESSION_STORAGE_KEY);
      setSession(null);
      setStage('setup');
    } catch (e: any) {
      setErr(e.message);
    }
  }

  return (
    <div ref={containerRef} className="space-y-6 rounded-2xl">
      {/* Experimenter Setup View */}
      {stage === 'setup' && (
        <div className="space-y-6">
          <div>
            <h1 className="text-xl font-bold text-slate-900">اجرای آزمایش رفتاری انسانی (محیط ایزوله شرکت‌کننده)</h1>
            <p className="text-xs text-slate-600 mt-1">
              پس از شروع آزمایش، محیط نمایش به حالت کاملاً بدون حواس‌پرتی تغییر می‌کند و هیچ پاسخ صحیح یا برچسب تشخیصی نمایش داده نمی‌شود.
            </p>
          </div>

          {err && <div className="glass-card border-rose-300 bg-rose-50/80 text-rose-900 px-4 py-2.5 rounded-xl text-xs">{err}</div>}

          {recoverableSessionId && (
            <div className="glass-tint-sky rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
              <span className="text-sky-950 font-medium">
                یک نشست ناتمام قبلی (<span className="font-mono" dir="ltr">{recoverableSessionId}</span>) برای بازیابی ایمن موجود است.
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => void handleStartOrResume(recoverableSessionId)}
                  className="px-3 py-1.5 bg-teal-700 text-white rounded-lg font-semibold hover:bg-teal-800"
                >
                  بازیابی و ادامه نشست ناتمام
                </button>
                <button
                  type="button"
                  onClick={() => {
                    window.localStorage.removeItem(ACTIVE_SESSION_STORAGE_KEY);
                    setRecoverableSessionId(null);
                  }}
                  className="px-3 py-1.5 border border-sky-300 bg-white/80 text-sky-950 rounded-lg"
                >
                  نادیده گرفتن
                </button>
              </div>
            </div>
          )}

          <div className="glass-card rounded-2xl p-6 space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
              <div>
                <label className="block font-medium text-slate-700 mb-1">انتخاب شرکت‌کننده واجد شرایط</label>
                <select
                  value={selectedPid}
                  onChange={(e) => setSelectedPid(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300/80 rounded-lg bg-white/85"
                >
                  <option value="">-- انتخاب کنید --</option>
                  {participants.map((p) => {
                    const completed = Boolean(p.sessions?.some((s) => s.status === 'completed'));
                    return (
                      <option key={p.participant_id} value={p.participant_id}>
                        {p.participant_id} ({p.group_type})
                        {completed ? ' — ✓ تکمیل‌شده' : ''}
                        {!p.consent_confirmed ? ' — ⚠ بدون رضایت‌نامه' : ''}
                        {p.is_synthetic_test ? ' [TEST/SYNTHETIC]' : ''}
                      </option>
                    );
                  })}
                </select>
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">
                  بذر تصادفی ترتیب محرک‌ها (<bdi dir="ltr">Random Seed</bdi>)
                </label>
                <input
                  type="number"
                  dir="ltr"
                  value={randomSeed}
                  onChange={(e) => setRandomSeed(Number(e.target.value))}
                  className="w-full px-3 py-2 border border-slate-300/80 bg-white/85 rounded-lg font-mono"
                />
              </div>
            </div>

            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                disabled={!selectedPid}
                onClick={() => void handleStartOrResume()}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold bg-teal-700 text-white rounded-xl hover:bg-teal-800 disabled:opacity-50 shadow-sm"
              >
                <Play className="w-3.5 h-3.5" />
                آغاز نشست آزمایشی شرکت‌کننده
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Clean Distraction-Free Participant Viewport */}
      {stage !== 'setup' && session && (
        <div className="min-h-[640px] flex flex-col justify-between bg-slate-950 text-white rounded-lg p-6 md:p-10 shadow-sm">
          {/* Minimal Top Participant Bar */}
          <div className="flex items-center justify-between text-xs text-slate-400 border-b border-slate-800 pb-3">
            <div className="flex items-center gap-4">
              <span className="font-mono text-slate-300" dir="ltr">
                ID: {session.participant_id}
              </span>
              {stage !== 'finished' && (
                <span>
                  {isPracticePhase
                    ? `آزمایش تمرینی ${trialIndex + 1} از ${session.practice_stimuli.length}`
                    : `بخش اصلی: محرک ${trialIndex + 1} از ${session.main_stimuli.length}`}
                </span>
              )}
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void toggleFullscreen()}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200"
              >
                {isFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
                {isFullscreen ? 'خروج از تمام‌صفحه' : 'تمام‌صفحه'}
              </button>
              {stage !== 'finished' && (
                <button
                  type="button"
                  onClick={() => void handleAbortSession()}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-rose-900/60 hover:bg-rose-800 text-rose-100"
                >
                  <XCircle className="w-3.5 h-3.5" />
                  توقف نشست
                </button>
              )}
            </div>
          </div>

          {err && <div className="my-3 border border-rose-500 bg-rose-950 text-rose-200 px-4 py-2 rounded text-xs">{err}</div>}

          {/* Instructions */}
          {stage === 'instructions' && (
            <div className="max-w-2xl mx-auto text-center space-y-6 py-8">
              <h2 className="text-2xl font-bold text-white">راهنمای شرکت در آزمایش</h2>
              <p className="text-base leading-loose text-slate-200 whitespace-pre-line">{session.instructions_fa}</p>
              <div className="flex flex-wrap justify-center gap-4 pt-4">
                {session.practice_enabled && !session.practice_completed && session.practice_stimuli.length > 0 ? (
                  <button
                    type="button"
                    onClick={() => beginTrial(true, 0)}
                    className="px-6 py-3 text-sm font-semibold bg-blue-600 hover:bg-blue-500 text-white rounded-md"
                  >
                    شروع مرحله تمرینی ({session.practice_stimuli.length} کلیپ کوتاه)
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => beginTrial(false, session.current_trial_index)}
                    className="px-6 py-3 text-sm font-semibold bg-blue-600 hover:bg-blue-500 text-white rounded-md"
                  >
                    شروع آزمایش اصلی ({session.main_stimuli.length} کلیپ)
                  </button>
                )}
              </div>
              <p className="text-[11px] text-slate-500 pt-2">{session.timing_precision_disclaimer}</p>
            </div>
          )}

          {/* Stimulus Playback (Pure Black #000000 + Crisp White Dots) */}
          {stage === 'stimulus' && currentStimulus && (
            <div className="flex flex-col items-center justify-center space-y-5 my-auto py-4">
              <canvas
                ref={canvasRef}
                width={480}
                height={480}
                className="bg-black border border-slate-800 rounded w-[360px] h-[360px] md:w-[440px] md:h-[440px]"
              />
              <div className="flex flex-wrap items-center justify-center gap-3 text-xs">
                {!playbackDone ? (
                  <button
                    type="button"
                    onClick={() => {
                      if (!isPaused) {
                        setPauseCount((c) => c + 1);
                      }
                      setIsPaused((p) => !p);
                    }}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded bg-slate-800 hover:bg-slate-700 text-slate-200"
                  >
                    <PauseCircle className="w-4 h-4" />
                    {isPaused ? 'ادامه پخش' : 'مکث موقت'}
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={proceedToQuestions}
                      className="px-6 py-2.5 text-sm font-semibold bg-blue-600 hover:bg-blue-500 text-white rounded-md"
                    >
                      ادامه و پاسخ به پرسش‌ها
                    </button>
                    {session.allow_replay && replayCount < session.max_replays && (
                      <button
                        type="button"
                        onClick={() => {
                          elapsedBeforePauseMsRef.current = 0;
                          setIsPaused(false);
                          setReplayCount((c) => c + 1);
                          setPlaybackDone(false);
                        }}
                        className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-200"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        پخش مجدد ({session.max_replays - replayCount} باقی‌مانده)
                      </button>
                    )}
                  </>
                )}
              </div>
            </div>
          )}

          {/* Sequential 5 Questions */}
          {stage === 'question' && session.questions[qIndex] && (
            <div className="max-w-xl w-full mx-auto bg-slate-900 border border-slate-800 rounded-lg p-6 md:p-8 space-y-6 my-auto">
              <div className="text-xs text-slate-400">
                پرسش {qIndex + 1} از {session.questions.length}
              </div>
              <h3 className="text-xl font-bold text-white leading-relaxed">{session.questions[qIndex].text}</h3>

              {session.questions[qIndex].type === 'open_text' ? (
                <div className="space-y-4">
                  <textarea
                    rows={3}
                    value={textDraft}
                    onChange={(e) => setTextDraft(e.target.value)}
                    placeholder="لطفاً برداشت خود را به فارسی بنویسید..."
                    className="w-full px-3.5 py-2.5 rounded bg-slate-950 border border-slate-700 text-white text-sm focus:outline-none focus:border-blue-500"
                  />
                  <div className="flex justify-between gap-3">
                    <button
                      type="button"
                      disabled={submitting || !textDraft.trim()}
                      onClick={() => void handleAnswerQuestion(textDraft.trim(), textDraft.trim(), false)}
                      className="px-6 py-2.5 text-sm font-semibold bg-blue-600 hover:bg-blue-500 text-white rounded-md disabled:opacity-50"
                    >
                      ثبت پاسخ و ادامه
                    </button>
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => void handleAnswerQuestion('', '', true)}
                      className="px-4 py-2 text-xs text-slate-400 hover:text-slate-200 border border-slate-700 rounded"
                    >
                      پاسخ‌داده‌نشده / رد شدن
                    </button>
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {session.questions[qIndex].options.map((opt) => (
                      <button
                        key={opt}
                        type="button"
                        disabled={submitting}
                        onClick={() => void handleAnswerQuestion(opt, '', false)}
                        className="py-4 px-5 text-base font-semibold rounded-md border border-slate-700 bg-slate-800 hover:bg-blue-700 hover:border-blue-500 text-white transition-colors"
                      >
                        {opt}
                      </button>
                    ))}
                  </div>
                  <div className="pt-2 text-left">
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => void handleAnswerQuestion('', '', true)}
                      className="text-xs text-slate-400 hover:text-slate-200 underline"
                    >
                      ثبت به‌عنوان بی‌پاسخ (Missing)
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Inter-Trial Interval */}
          {stage === 'iti' && (
            <div className="my-auto text-center text-slate-300 space-y-2 py-12">
              <div className="text-3xl font-bold">+</div>
              <p className="text-xs text-slate-400">در حال آماده‌سازی محرک بعدی...</p>
            </div>
          )}

          {/* Completion Screen */}
          {stage === 'finished' && (
            <div className="max-w-lg mx-auto text-center space-y-5 my-auto py-10">
              <h2 className="text-2xl font-bold text-emerald-400">آزمایش با موفقیت به پایان رسید</h2>
              <p className="text-sm text-slate-300 leading-relaxed">
                از همکاری ارزشمند شما سپاسگزاریم. تمام پاسخ‌ها و زمان‌های واکنش با شناسه ناشناس ذخیره شدند.
              </p>
              <button
                type="button"
                onClick={() => {
                  setSession(null);
                  setStage('setup');
                }}
                className="px-6 py-2.5 text-sm font-semibold bg-blue-600 hover:bg-blue-500 text-white rounded-md"
              >
                بازگشت به پنل مجری آزمایش
              </button>
            </div>
          )}

          <div className="text-[11px] text-slate-600 border-t border-slate-900 pt-2 flex justify-between">
            <span>پروتکل: {session.protocol_version}</span>
            <span dir="ltr">Seed #{session.random_seed}</span>
          </div>
        </div>
      )}
    </div>
  );
}
