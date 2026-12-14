"use client";

/* eslint-disable @next/next/no-img-element -- Camera previews use short-lived data URLs. */

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useSearchParams } from "next/navigation";
import { AlertCircle, ArrowDown, ArrowUp, BookOpen, ChevronLeft, ChevronRight, Camera, ImagePlus, Lightbulb, Loader2, Save, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { MathFormula, MathText } from "@/components/math-formula";
import { MathInputPreview } from "@/components/math-input-preview";
import { MathQuestionInput } from "@/components/math-question-input";
import { RecentQuestions, SolveHistory, type SolveHistoryHandle } from "@/components/solve-history";
import "./solve-composer.css";
import { hasUnfilledMathSlot } from "@/lib/math-input";
import { QuestionPhotoCrop } from "@/components/question-photo-crop";
import { VisualExperiment } from "@/components/visual-experiment";
import { graphLayerColor, layerFormula, progressiveVisualization } from "@/lib/step-visualization";
import { defaultStepReason, SolutionFeedback, type StepFeedback } from "@/components/step-tutoring-panel";
import { convertQuestionPhoto, maxQuestionImageBytes, readQuestionPhoto, type PhotoSelection } from "@/lib/question-photo";
import { MultiMethodPanel } from "@/components/multi-method-panel";
import { SolutionAnswer } from "@/components/solution-answer";
import { QuestionClarification } from "@/components/question-clarification";
import { HandwritingWorkspace } from "@/components/handwriting-workspace";
import { RagInspector } from "@/components/rag-inspector";
import type { RagProgress, SolveProgress } from "@/lib/rag/progress";
import { clarificationQuestionsFor, type ClarificationDraft } from "@/lib/question-clarification";
import { SolutionStepContent } from "@/components/solution-step-content";
import { defaultParameterValues } from "@/lib/math";
import type { ExplainResult, ExplanationMode, ExplanationSelection, PracticeResult, SolveResult, TutoringStyle, VisualizationSpec } from "@/lib/math-schema";
import { buildLearningContext, tutoringStyleLabels } from "@/lib/personalization";
import { appropriateVisualization } from "@/lib/visualization-policy";
import { asksToOmitGraph, plotFromQuestion, questionPlotLayers } from "@/lib/question-visualization";
import { recordPracticeBasis } from "@/lib/practice-basis";
import { recordSolveHistory, updateHistoryGraph } from "@/lib/solve-history";
import { getApiKey, getTutorProvider } from "@/lib/storage";
import { tutorProviders, type TutorProvider } from "@/lib/tutor-providers";
import { consumePhotoHandoff } from "@/lib/solve-handoff";
import type { PhotoTutorResult, PhotoWork } from "@/lib/photo-tutoring";
import { emptyHandwritingSession, type HandwritingSession } from "@/lib/handwriting-session";
import { isRetiredSolveDemo, readSolveSession, writeSolveSession, type SolveSession } from "@/lib/solve-session";
import { questionSolveHref } from "@/lib/solve-links";
import { solveResultSchema } from "@/lib/math-schema";
import { useMathLabStore } from "@/lib/store";
import { callTutor, TutorError } from "@/lib/tutor-client";
import { cn } from "@/lib/utils";
import { parseTutorMode, TUTOR_MODE_EVENT } from "@/lib/tutor-navigation";

const modeLabels: Record<ExplanationMode, string> = { concise: "简洁", detailed: "详细", visual: "可视化" };
const reasons = ["概念没有理解", "公式不会使用", "计算过程出错", "图像与公式联系不清", "其他"];
const blankCanvas: VisualizationSpec = { kind: "cartesian", title: "二维坐标画布", xLabel: "x", yLabel: "y", xDomain: [-5, 5], yDomain: [-5, 5], parameters: [], layers: [] };

const blankSpace: VisualizationSpec = { ...blankCanvas, kind: "space", title: "三维坐标画布", zDomain: [-5, 5] };
const blankDraft: SolveResult = { id: "blank-draft", normalizedQuestion: "", subject: "其他", questionType: "",
  topics: [], difficulty: "基础", status: "needs_more_info", steps: [], finalAnswerLatex: "", commonMistakes: [], limitations: [] };

const timingLabels = { assessment: "题目核对", retrieval: "教材检索", generation: "生成与校验", graph: "补充图形" };
type SolveTiming = Extract<SolveProgress, { type: "timing" }>;

function initialRevealCount(style: TutoringStyle, solution: SolveResult) {
  if (solution.status !== "solved") return solution.steps.length;
  if (style === "complete") return solution.steps.length;
  if (style === "guided") return Math.min(1, solution.steps.length);
  return 0;
}

function subscribeToQuestionFragment(onChange: () => void) {
  window.addEventListener("hashchange", onChange);
  return () => window.removeEventListener("hashchange", onChange);
}

export function SolveWorkspace() {
  const hasDraftLink = useSearchParams().get("draft") === "1";
  const hash = useSyncExternalStore(subscribeToQuestionFragment, () => window.location.hash, () => null);
  if (hasDraftLink && hash === null) return null;
  const question = hasDraftLink ? new URLSearchParams(hash?.slice(1)).get("question") ?? "" : null;
  return <SolveWorkspaceBody key={question ?? undefined} linkedQuestion={question} />;
}

function SolveWorkspaceBody({ linkedQuestion }: { linkedQuestion: string | null }) {
  const searchParams = useSearchParams();
  const storeSolution = useMathLabStore((state) => state.currentSolution);
  const setStoreSolution = useMathLabStore((state) => state.setCurrentSolution);
  const addMistake = useMathLabStore((state) => state.addMistake);
  const settings = useMathLabStore((state) => state.settings);
  const mistakes = useMathLabStore((state) => state.mistakes);
  const hydrated = useMathLabStore((state) => state.hydrated);
  const practiceMistake = useMathLabStore((state) => state.practiceMistake);

  const mistakeId = searchParams.get("mistake");
  const viewMistake = searchParams.get("view") === "1";
  const customQuestion = linkedQuestion ?? searchParams.get("question");
  const autoStart = searchParams.get("auto") === "1";
  const handoffToken = searchParams.get("handoff");
  const requestedMode = parseTutorMode(searchParams.get("mode"));
  const mistakeEntryKey = mistakeId ? `${viewMistake ? "mistake-view" : "mistake"}:${mistakeId}` : "";
  const requestedEntryKey = handoffToken ? `handoff:${handoffToken}` : customQuestion !== null ? `question:${customQuestion}` : mistakeEntryKey;
  const sessionEntryRef = useRef(requestedEntryKey);
  const sessionSnapshotRef = useRef<SolveSession | null>(null);
  const mountedRef = useRef(true);
  const solveTicket = useRef({ id: 0 });
  const [draftSteps, setDraftSteps] = useState<SolveResult["steps"]>([]);
  const [timings, setTimings] = useState<SolveTiming[]>([]);
  const [drawing, setDrawing] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [sessionReady, setSessionReady] = useState(false);
  const historyRef = useRef<SolveHistoryHandle>(null);
  const [answerMethod, setAnswerMethod] = useState<"standard" | "handwriting">("standard");
  const [photoReview, setPhotoReview] = useState<PhotoWork | null>(null);
  const [initialWork, setInitialWork] = useState<{ id: string; handwriting: HandwritingSession }>();
  const [ragEnabled, setRagEnabled] = useState(true);
  const [sessionSaveFailed, setSessionSaveFailed] = useState(false);
  const consumedHandoffRef = useRef<string | null>(null);
  const practicedRef = useRef<string | null>(null);
  const autoStartedRef = useRef(false);
  const solveRef = useRef<() => Promise<void>>(async () => undefined);
  const navigationModeRef = useRef<(selection: ExplanationMode) => void>(() => undefined);
  const initialModeChangeRef = useRef<ExplanationMode | null>(null);
  const mistake = mistakes.find((item) => item.id === mistakeId);
  const initial = mistake?.solution ?? (isRetiredSolveDemo(storeSolution?.id) ? null : storeSolution) ?? blankDraft;
  const [question, setQuestion] = useState(customQuestion ?? (mistakeId ? mistake?.solution.normalizedQuestion ?? "" : initial.normalizedQuestion));
  const [solution, setSolution] = useState(initial);
  const [mode, setMode] = useState<ExplanationMode>(requestedMode ?? initial.explanationMode ?? initial.recommendedMode ?? (initial.visualization ? "visual" : settings.defaultMode));
  const [modeSelection, setModeSelection] = useState<ExplanationSelection>(requestedMode ?? "auto");
  const [resultReady, setResultReady] = useState(customQuestion === null && !handoffToken && (!mistakeId || !!mistake) && solveResultSchema.safeParse(initial).success);
  const [tutoringStyleOverride, setTutoringStyleOverride] = useState<TutoringStyle | null>(null);
  const [progressCount, setProgressCount] = useState(0);
  const [activeStep, setActiveStep] = useState(0);
  const sharedPlotRef = useRef<HTMLElement>(null);
  const [freePlot, setFreePlot] = useState<{ solutionId: string; kind: VisualizationSpec["kind"] }>();
  const [fullGraphSolution, setFullGraphSolution] = useState("");
  const stepRefs = useRef(new Map<number, HTMLElement>());
  const [parameters, setParameters] = useState<Record<string, number>>(defaultParameterValues(initial.visualization));
  const [loading, setLoading] = useState(false);
  const [ragProgress, setRagProgress] = useState<RagProgress | null>(null);
  const [retrievalAttempt, setRetrievalAttempt] = useState(0);
  const [error, setError] = useState("");
  const [errorCode, setErrorCode] = useState("");
  const [mobileView, setMobileView] = useState<"input" | "steps">("input");
  const mobileResultFocus = useRef(false);
  const resultHeaderRef = useRef<HTMLHeadingElement>(null);
  const [errorReason, setErrorReason] = useState(reasons[0]);
  const [note, setNote] = useState("");
  const [detailReason, setDetailReason] = useState(defaultStepReason);
  const [detail, setDetail] = useState<ExplainResult | null>(null);
  const [stepFeedback, setStepFeedback] = useState<Record<string, StepFeedback>>({});
  const [photoReading, setPhotoReading] = useState(false);
  const [requestNotice, setRequestNotice] = useState("");
  const photoReadId = useRef(0);
  const hintRequest = useRef<{ id: number; controller?: AbortController }>({ id: 0 });
  const [practice, setPractice] = useState<PracticeResult | null>(null);
  const [secondaryLoading, setSecondaryLoading] = useState<"detail" | "practice" | "">("");
  const [configuredProvider, setConfiguredProvider] = useState<TutorProvider | null>(null);
  const [usesSiteFreeTutor, setUsesSiteFreeTutor] = useState(false);
  const [photo, setPhoto] = useState<{
    dataUrl: string; name: string; size: number;
    original?: { dataUrl: string; size: number };
    selection?: PhotoSelection;
  } | null>(null);
  const [clarificationDraft, setClarificationDraft] = useState<ClarificationDraft>({});

  const learningContext = useMemo(() => buildLearningContext({ ...settings.learnerProfile, tutoringStyle: tutoringStyleOverride ?? settings.learnerProfile.tutoringStyle }, mistakes), [settings.learnerProfile, tutoringStyleOverride, mistakes]);
  const tutoringStyle = tutoringStyleOverride ?? settings.learnerProfile.tutoringStyle;
  const revealedCount = solution.status !== "solved"
    ? solution.steps.length
    : tutoringStyle === "complete"
      ? solution.steps.length
      : Math.min(solution.steps.length, Math.max(progressCount, tutoringStyle === "guided" ? 1 : 0));
  const completedFlow = solution.steps.length === 0 || revealedCount >= solution.steps.length;
  const visibleSteps = solution.steps.slice(0, revealedCount);
  const step = visibleSteps[Math.min(activeStep, revealedCount - 1)];
  const displayGraph = useMemo(() => {
    const visual = appropriateVisualization(solution);
    if (visual || solution.status !== "solved" || asksToOmitGraph(solution.normalizedQuestion)) return { visual, steps: solution.steps };
    const plot = plotFromQuestion(solution.normalizedQuestion);
    return plot
      ? { visual: plot.spec, steps: solution.steps.map((item) => ({ ...item, visualLayerIds: questionPlotLayers(plot, item) })) }
      : { visual: undefined, steps: solution.steps };
  }, [solution]);
  const { visual } = displayGraph;
  const statusText = solution.status === "solved" ? "解析完成" : solution.status === "needs_more_info" ? "需要补充条件" : "暂不支持";
  const showResult = resultReady && question.trim() === solution.normalizedQuestion.trim();
  const previewSteps = draftSteps.slice(0, tutoringStyle === "complete" ? 12 : tutoringStyle === "guided" ? 1 : 0);
  const pendingText = retrying ? "正在重新核对解析…" : draftSteps.length ? "正在生成后续内容并核对答案…"
    : ragProgress?.type === "searching" ? "正在查找教材依据…" : timings.length ? "正在推导解题步骤…" : "正在核对题目条件…";
  const hasLesson = loading || showResult;
  const composing = answerMethod === "standard" && !hasLesson;
  const answerFirst = showResult && solution.status === "solved" && tutoringStyle === "complete";
  const showPlot = showResult && solution.status === "solved" && Boolean(visual);
  const selectedIndex = Math.min(activeStep, revealedCount - 1);
  const graphStep = displayGraph.steps[selectedIndex];
  const fullGraph = fullGraphSolution === solution.id;
  const graph = useMemo(() => showPlot && visual ? progressiveVisualization(visual, displayGraph.steps, selectedIndex, fullGraph) : undefined,
    [showPlot, visual, displayGraph.steps, selectedIndex, fullGraph]);
  const freeKind = freePlot?.solutionId === solution.id ? freePlot.kind : undefined;
  const graphSpec = freeKind ? freeKind === "space" ? blankSpace : blankCanvas : graph?.spec;

  function openFreePlot(kind: VisualizationSpec["kind"]) {
    setFreePlot({ solutionId: solution.id, kind });
  }

  function showStepOnSharedPlot(index: number) {
    setActiveStep(index);
    setFreePlot(undefined);
    const figure = sharedPlotRef.current;
    figure?.focus({ preventScroll: true });
    figure?.scrollIntoView?.({ block: "nearest" });
  }
  solveRef.current = () => solve();

  useEffect(() => {
    if (mobileView !== "steps" || !mobileResultFocus.current) return;
    mobileResultFocus.current = false;
    if (!window.matchMedia?.("(max-width: 1023px)").matches) return;
    const heading = resultHeaderRef.current;
    heading?.focus({ preventScroll: true });
    heading?.scrollIntoView?.({ block: "start" });
  }, [mobileView, hasLesson]);
  navigationModeRef.current = changeMode;

  // Restore after hydration, before auto-start, practice counting or draft writes.
  // Plain /solve resumes the last draft; a DIFFERENT explicit entry opens a new task.
  /* eslint-disable react-hooks/set-state-in-effect -- Hydration synchronizes the browser-only tab snapshot before any draft can be written. */
  useEffect(() => {
    mountedRef.current = true;
    const hintState = hintRequest.current;
    const solving = solveTicket.current;
    const saved = readSolveSession();
    if (saved && !handoffToken && (!requestedEntryKey || saved.entryKey === requestedEntryKey)) {
      sessionEntryRef.current = saved.entryKey;
      setQuestion(saved.question); setSolution(saved.solution ?? blankDraft); setStoreSolution(saved.resultReady ? saved.solution : null);
      setResultReady(saved.resultReady); setMode(saved.mode); setModeSelection(requestedMode ?? saved.modeSelection);
      if (requestedMode && requestedMode !== saved.mode && saved.resultReady && saved.solution?.status === "solved") initialModeChangeRef.current = requestedMode;
      setTutoringStyleOverride(saved.tutoringStyle); setProgressCount(saved.progressCount); setActiveStep(saved.activeStep);
      setParameters(saved.parameters); setMobileView(saved.mobileView === "visual" ? "steps" : saved.mobileView); setErrorReason(saved.errorReason); setNote(saved.note);
      setDetailReason(saved.detailReason); setDetail(saved.detail);
      const legacyStep = saved.solution?.steps[saved.activeStep];
      setStepFeedback(saved.stepFeedback ?? (legacyStep ? { [legacyStep.id]: { reason: saved.detailReason, detail: saved.detail } } : {}));
      setPractice(saved.practice);
      setClarificationDraft(saved.clarificationDraft ?? {});
      setAnswerMethod(saved.answerMethod ?? "standard");
      setPhotoReview(saved.photoReview ?? null);
      setRagEnabled(saved.ragEnabled ?? true);
      setError(saved.hadPhoto ? "文字和进度已恢复；为保护隐私，照片未暂存，请重新选择图片。"
        : saved.pendingAction ? "上次请求在离开页面时中断，题目和进度已保留，请手动重试。" : saved.error);
      setErrorCode(saved.pendingAction || saved.hadPhoto ? "interrupted" : saved.errorCode);
      autoStartedRef.current = true;
      practicedRef.current = mistakeId;
      consumedHandoffRef.current = handoffToken;
    }
    if (mistakeId && mistakes.find((item) => item.id === mistakeId)?.handwriting) setAnswerMethod("handwriting");
    setSessionReady(true);
    return () => { mountedRef.current = false; solving.id++; hintState.id++; hintState.controller?.abort(); };
    // Restoration is for this document mount, not each local history change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  /* eslint-enable react-hooks/set-state-in-effect */

  useEffect(() => {
    if (!sessionReady) return;
    const selectMode = (event: Event) => {
      const selection = parseTutorMode((event as CustomEvent<{ mode?: unknown }>).detail?.mode);
      if (!selection) return;
      event.preventDefault();
      navigationModeRef.current(selection);
    };
    window.addEventListener(TUTOR_MODE_EVENT, selectMode);
    const timer = window.setTimeout(() => {
      const selection = initialModeChangeRef.current;
      initialModeChangeRef.current = null;
      if (selection) navigationModeRef.current(selection);
    }, 0);
    return () => { window.removeEventListener(TUTOR_MODE_EVENT, selectMode); window.clearTimeout(timer); };
  }, [sessionReady]);

  const sessionSnapshot: SolveSession = {
    version: 1, entryKey: sessionEntryRef.current, question,
    solution: solveResultSchema.safeParse(solution).success ? solution : null,
    resultReady: resultReady && solveResultSchema.safeParse(solution).success, mode, modeSelection, tutoringStyle,
    progressCount, activeStep, parameters, mobileView: mobileView as SolveSession["mobileView"], error, errorCode,
    errorReason, note, detailReason, detail, practice,
    pendingAction: loading ? "solve" : secondaryLoading, hadPhoto: !!photo, clarificationDraft, answerMethod, ragEnabled, photoReview, stepFeedback,
  };
  sessionSnapshotRef.current = sessionReady ? sessionSnapshot : null;
  useEffect(() => {
    if (!sessionReady) return;
    setSessionSaveFailed(!writeSolveSession(sessionSnapshotRef.current!));
  }, [sessionReady, question, solution, resultReady, mode, modeSelection, tutoringStyle, progressCount, activeStep, parameters,
    mobileView, error, errorCode, errorReason, note, detailReason, detail, practice, loading, secondaryLoading, photo, clarificationDraft, answerMethod, ragEnabled, photoReview, stepFeedback]);

  useEffect(() => {
    const flush = () => { if (sessionSnapshotRef.current) writeSolveSession(sessionSnapshotRef.current); };
    window.addEventListener("pagehide", flush);
    return () => { flush(); window.removeEventListener("pagehide", flush); };
  }, []);

  useEffect(() => {
    const update = () => {
      const provider = getTutorProvider();
      const hasKey = !!getApiKey(provider);
      setConfiguredProvider(hasKey ? provider : null);
      setUsesSiteFreeTutor(provider === "glm" && !hasKey);
    };
    update();
    window.addEventListener("mathlab:key-change", update);
    window.addEventListener("storage", update);
    return () => {
      window.removeEventListener("mathlab:key-change", update);
      window.removeEventListener("storage", update);
    };
  }, []);

  useEffect(() => {
    if (!sessionReady || !mistakeId || practicedRef.current === mistakeId) return;
    if (!mistake && !hydrated) return;
    const timer = window.setTimeout(() => {
      practicedRef.current = mistakeId;
      if (!mistake) { setError("找不到这道错题。请从错题集打开当前浏览器中的记录。"); return; }
      applySolution(mistake.solution);
      setQuestion(mistake.solution.normalizedQuestion || mistake.question);
      if (viewMistake) setMobileView("steps");
      if (!viewMistake) practiceMistake(mistakeId);
    }, 0);
    return () => window.clearTimeout(timer);
    // applySolution is local and intentionally not a dependency.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionReady, mistakeId, mistake, hydrated, viewMistake, practiceMistake]);

  useEffect(() => {
    if (!sessionReady || !handoffToken || consumedHandoffRef.current === handoffToken) return;
    const timer = window.setTimeout(() => {
      consumedHandoffRef.current = handoffToken;
      const next = consumePhotoHandoff(handoffToken);
      if (next) {
        applyPhotoResult(next);
        setMobileView("steps");
        sessionEntryRef.current = "";
        window.history.replaceState(null, "", "/solve");
      } else {
        setError("照片解析结果已失效，请重新上传照片。");
      }
    }, 0);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionReady, handoffToken]);

  useEffect(() => {
    if (!sessionReady || !autoStart || !customQuestion || autoStartedRef.current) return;
    const timer = window.setTimeout(() => {
      if (autoStartedRef.current) return;
      autoStartedRef.current = true;
      void solveRef.current();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [sessionReady, autoStart, customQuestion]);

  function clearFollowUps() {
    hintRequest.current.id++; hintRequest.current.controller?.abort(); setSecondaryLoading("");
    setStepFeedback({});
    setDetail(null);
    setPractice(null);
  }

  function applySolution(next: SolveResult, originalQuestion?: string) {
    const validated = solveResultSchema.safeParse(next);
    if (!validated.success) {
      setResultReady(false);
      setError("这份历史解析缺少可靠步骤或答案，请重新解析。原题与错题记录已保留。");
      return;
    }
    setSolution(next);
    setStoreSolution(next);
    const answerMode = next.explanationMode ?? next.recommendedMode ?? (next.visualization ? "visual" : settings.defaultMode === "concise" ? "concise" : "detailed");
    if (originalQuestion !== undefined && next.status === "solved") {
      recordPracticeBasis(next);
      if (!recordSolveHistory(originalQuestion, validated.data, answerMode)) {
        toast.warning("本次解析未能保存到答疑历史，请检查浏览器存储空间。");
      }
    }
    setResultReady(true);
    setMode(answerMode);
    setParameters(defaultParameterValues(next.visualization));
    setProgressCount(initialRevealCount(tutoringStyle, next));
    setActiveStep(0);
    setClarificationDraft({});
    clearFollowUps();
  }

  function openStudentWork(work: PhotoWork) {
    const id = "photo:" + crypto.randomUUID();
    const recognition = work.recognition;
    setInitialWork({ id, handwriting: { ...emptyHandwritingSession(), entryKey: id,
      question: recognition.question || question, conditions: recognition.conditions,
      steps: recognition.steps.map(({ id, text, formulas }) => ({ id, text, formulas })), recognition } });
    sessionEntryRef.current = "";
    setPhotoReview(null); setResultReady(false); setStoreSolution(null);
    setPhoto(null); setAnswerMethod("handwriting"); setError(""); setErrorCode("");
  }

  function applyPhotoResult(result: PhotoTutorResult) {
    sessionEntryRef.current = "";
    window.history.replaceState(null, "", "/solve");
    if (result.kind === "solution") {
      setPhotoReview(null); setAnswerMethod("standard");
      applySolution(result.solution, result.solution.normalizedQuestion); setQuestion(result.solution.normalizedQuestion);
      if (result.solution.status === "solved") removePhoto();
    } else if (result.kind === "student_work") {
      openStudentWork(result);
    } else {
      setResultReady(false); setStoreSolution(null); setPhotoReview({ ...result, recognition: { ...result.recognition, question: result.recognition.question || question } });
      // The ambiguity itself is retained without the original image on refresh.
      setPhoto(null);
    }
  }

  function solveQuestionOnly(text: string) {
    setPhotoReview(null); setAnswerMethod("standard"); setPhoto(null);
    setQuestion(text);
    void solve(modeSelection, text);
  }

  function showError(caught: unknown, fallback: string) {
    if (caught instanceof TutorError) {
      setError(caught.message);
      setErrorCode(caught.code);
    } else {
      setError(fallback);
      setErrorCode("unknown");
    }
  }

  async function solve(selection: ExplanationSelection = modeSelection, confirmedQuestion?: string) {
    if (loading || photoReading) return;
    const trimmed = (confirmedQuestion ?? question).trim();
    if (trimmed.length > 2000) { setError("题目超过 2000 字，请保留本次要解析的部分后再提交。"); setErrorCode(""); return; }
    if (hasUnfilledMathSlot(trimmed)) { setError("公式还有空格待填，请填完后再解析。"); setErrorCode(""); return; }
    // Confirmed supplements use the transcribed text, not the old ambiguous image.
    const solvePhoto = confirmedQuestion === undefined ? photo : null;
    if (photoReview && !solvePhoto && confirmedQuestion === undefined) { setError("请先确认图片是否包含你的解题过程，或重新上传。"); return; }
    if (!trimmed && !solvePhoto) { setError("请输入数学问题，或拍照上传题目。"); return; }
    mobileResultFocus.current = mobileView === "input" || !hasLesson;
    setMobileView("steps"); setError(""); setErrorCode(""); setRequestNotice(""); clearFollowUps();
    setRagProgress(null);
    setRetrievalAttempt((previous) => previous + 1);
    const ticket = ++solveTicket.current.id;
    const current = () => mountedRef.current && ticket === solveTicket.current.id;
    let earlyId: string | undefined;
    setDraftSteps([]); setTimings([]); setDrawing(false); setRetrying(false);
    setLoading(true); setResultReady(false); setStoreSolution(null);
    function acceptAnswer(next: SolveResult) {
      if (solvePhoto) applyPhotoResult({ kind: "solution", solution: next });
      else {
        setAnswerMethod("standard"); setPhotoReview(null);
        applySolution(next, trimmed);
        setQuestion(next.normalizedQuestion);
        if (next.status === "solved") setPhoto(null);
        else toast.message(next.status === "needs_more_info" ? "请补充题目条件" : "请输入数学问题");
      }
      setRagProgress(null); setMobileView("steps");
    }
    const requestOptions = {
      onNotice: setRequestNotice,
      onRagProgress: (progress: RagProgress) => { if (current()) setRagProgress(progress); },
      onSolveProgress: (event: SolveProgress) => {
        if (!current()) return;
        if (event.type === "timing") setTimings((items) => [...items, event]);
        if (event.type === "retry") { setDraftSteps([]); setRetrying(true); }
        if (event.type === "step") {
          setRetrying(false);
          setDraftSteps((steps) => [...steps, event.step].slice(0, 12));
        }
        if (event.type === "answer" && !earlyId) {
          earlyId = event.solution.id;
          acceptAnswer(event.solution);
          setDraftSteps([]); setLoading(false); setDrawing(true);
        }
      },
    };
    try {
      const result = solvePhoto
        ? await callTutor({ action: "photo-tutor", question: trimmed, mode: selection, imageDataUrl: solvePhoto.dataUrl, learningContext, ragEnabled }, requestOptions) as PhotoTutorResult
        : await callTutor({ action: "solve", question: trimmed, mode: selection, imageDataUrl: undefined, learningContext, ragEnabled }, requestOptions) as SolveResult;
      if (!current()) return;
      if ("kind" in result && result.kind !== "solution") {
        applyPhotoResult(result); setRagProgress(null); setMobileView("steps");
        return;
      }
      const next = "kind" in result ? result.solution : result;
      if (!earlyId) acceptAnswer(next);
      else if (next.id === earlyId && next.visualization) {
        setSolution(next); setStoreSolution(next);
        setParameters(defaultParameterValues(next.visualization));
        updateHistoryGraph(next);
      }
    } catch (caught) {
      if (current() && !earlyId) {
        setMobileView("input");
        showError(caught, "本次未获得有效解析。输入已保留，可修改或重试。");
      }
    }
    finally {
      if (current()) { setLoading(false); setDrawing(false); setDraftSteps([]); }
    }
  }

  function confirmClarification(confirmedQuestion: string) {
    if (loading) return;
    setQuestion(confirmedQuestion);
    setPhoto(null);
    void solve(modeSelection, confirmedQuestion);
  }

  function changeMode(selection: ExplanationSelection) {
    if (loading || photoReading || answerMethod === "handwriting" || photoReview) {
      toast.message(answerMethod === "handwriting" || photoReview ? "请先完成解题过程核对，或返回普通答疑后切换。" : "当前请求正在进行，请完成后再切换答疑方式。");
      return;
    }
    const url = new URL(window.location.href);
    if (selection === "auto") url.searchParams.delete("mode");
    else url.searchParams.set("mode", selection);
    window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
    setModeSelection(selection);
    if (selection !== "auto") setMode(selection);
    if (showResult && solution.status === "solved" && (selection === "auto" ? modeSelection !== "auto" : mode !== selection)) void solve(selection);
  }

  function changeTutoringStyle(value: TutoringStyle) {
    if (tutoringStyle === "complete" && value !== "complete") setProgressCount(solution.steps.length);
    setTutoringStyleOverride(value);
  }

  function revealNextStep() {
    const nextCount = Math.min(revealedCount + 1, solution.steps.length);
    setProgressCount(nextCount);
    setActiveStep(Math.max(0, nextCount - 1));
    setDetail(null);
  }

  function removePhoto() {
    photoReadId.current++; setPhotoReading(false);
    setPhoto(null);
  }

  async function selectPhoto(file: File) {
    const ticket = ++photoReadId.current;
    setPhotoReading(true); setError(""); setErrorCode("");
    try {
      const highEfficiency = /^image\/hei[cf](?:-sequence)?$/i.test(file.type) || /\.hei[cf]$/i.test(file.name);
      const largeImage = file.size > maxQuestionImageBytes && /^image\/(jpeg|png|webp|gif)$/i.test(file.type);
      const image = highEfficiency || largeImage
        ? await convertQuestionPhoto(file)
        : { dataUrl: await readQuestionPhoto(file), size: file.size };
      if (ticket !== photoReadId.current || !mountedRef.current) return;
      setPhoto({ ...image, name: file.name });
      // Clear only the untouched old example, not a caption typed while reading.
      if (drawing) { solveTicket.current.id++; setDrawing(false); }
      if (showResult) setQuestion((current) => current.trim() === solution.normalizedQuestion.trim() ? "" : current);
      setPhotoReview(null); setResultReady(false);
    } catch (caught) {
      if (ticket === photoReadId.current && mountedRef.current) setError(caught instanceof Error ? caught.message : "图片读取失败，请重新选择。");
    } finally { if (ticket === photoReadId.current && mountedRef.current) setPhotoReading(false); }
  }

  function handlePhoto(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (file) void selectPhoto(file);
    event.target.value = "";
  }

  async function explainStep(perspective?: "alternative" | "visual" | "foundation" | "hint-only") {
    if (!step) return;
    hintRequest.current.controller?.abort();
    const controller = new AbortController();
    const ticket = ++hintRequest.current.id;
    hintRequest.current.controller = controller;
    setSecondaryLoading("detail"); setError(""); setErrorCode("");
    try {
      const result = await callTutor({ action: "explain-step", question: solution.normalizedQuestion, step, reason: stepFeedback[step.id]?.reason ?? detailReason, mode, perspective, learningContext }, { signal: controller.signal }) as ExplainResult;
      if (!mountedRef.current || ticket !== hintRequest.current.id) return;
      setDetail(result);
      setStepFeedback((previous) => ({ ...previous, [step.id]: { reason: previous[step.id]?.reason ?? detailReason, detail: result } }));
      toast.success(perspective === "hint-only" ? "提示已生成" : "专属讲解已生成");
    } catch (caught) { if (mountedRef.current && ticket === hintRequest.current.id) showError(caught, "无法生成讲解。"); }
    finally { if (mountedRef.current && ticket === hintRequest.current.id) setSecondaryLoading(""); }
  }

  async function makePractice() {
    setSecondaryLoading("practice"); setError(""); setErrorCode("");
    try {
      setPractice(await callTutor({ action: "similar-practice", sourceQuestion: solution.normalizedQuestion, topics: solution.topics, difficulty: solution.difficulty, learningContext }) as PracticeResult);
      toast.success("相似练习已生成");
    } catch (caught) { showError(caught, "无法生成练习题。"); }
    finally { setSecondaryLoading(""); }
  }

  function saveMistake() {
    addMistake({ solution, errorReason, note });
    toast.success("已加入错题集");
    setNote("");
  }

  if (!sessionReady) return <main className="mx-auto max-w-[1540px] p-8 text-muted-foreground" role="status">正在恢复本次答疑…</main>;

  return (
    <main className={cn("solve-workspace mx-auto px-4 py-6 lg:px-8 lg:py-8", composing ? "solve-compose" : "max-w-[1440px]")}>
      <header className="solve-page-header">
        <h1>智能答疑</h1>
        <div className="solve-page-actions">
          <a href="/settings">{configuredProvider ? tutorProviders[configuredProvider].label + " 已配置" : usesSiteFreeTutor ? "智谱 GLM · 免费模式" : "配置答疑密钥"}</a>
          <SolveHistory ref={historyRef} />
        </div>
      </header>

      {answerMethod === "handwriting" ? <>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3"><p role="status" className="text-sm text-muted-foreground">已转入过程辅导：核对你的步骤后，检查思路并获取下一步提示。</p><Button variant="outline" onClick={() => { setAnswerMethod("standard"); setMobileView("input"); }}>重新输入或上传题目</Button></div>
        <HandwritingWorkspace key={initialWork?.id ?? "restored-work"} embedded onUseQuestion={solveQuestionOnly} initialRecord={initialWork ?? (mistakeEntryKey && sessionEntryRef.current === mistakeEntryKey && mistake?.handwriting ? { id: mistake.id, handwriting: mistake.handwriting } : undefined)} />
      </> : <>
      {photoReview && <section aria-label="核对图片内容" className="mb-5 space-y-3 rounded-xl border border-amber-500/30 bg-card p-4">
        <h2 className="font-medium">图片里包含你的解题过程吗？</h2><p className="text-sm text-muted-foreground"><MathText value={photoReview.reason} /></p>
        <label className="block space-y-2 text-sm">核对原题<Textarea aria-label="图片核对题目" maxLength={2000} spellCheck={false} value={photoReview.recognition.question} onChange={(e) => setPhotoReview({ ...photoReview, recognition: { ...photoReview.recognition, question: e.target.value } })} /><MathInputPreview value={photoReview.recognition.question} /></label>
        {photoReview.recognition.steps.map((step, i) => <div key={step.id} className="rounded-lg border p-3 text-sm"><span>可能的步骤 {i + 1}：</span><MathText value={step.text} />{step.formulas.map((formula, j) => <MathFormula key={j} value={formula} />)}</div>)}
        {[...photoReview.recognition.warnings, ...photoReview.recognition.uncertainties.map((a) => a.description)].map((warning, i) => <p key={i} className="text-sm text-muted-foreground"><MathText value={warning} /></p>)}
        <div className="flex flex-wrap gap-2"><Button disabled={loading || !photoReview.recognition.question.trim()} onClick={() => solveQuestionOnly(photoReview.recognition.question)}>只有题目，开始普通答疑</Button><Button variant="outline" disabled={loading} onClick={() => openStudentWork(photoReview)}>包含我的解题过程，先帮我点拨</Button><Button variant="ghost" disabled={loading} onClick={() => { setPhotoReview(null); setMobileView("input"); }}>重新上传</Button></div>
      </section>}
      {hasLesson && <div className="solve-pane-switch" role="group" aria-label="答疑区域切换">
        {([["input", "题目"], ["steps", "解析"]] as const).map(([value, label]) => <button key={value} type="button" aria-pressed={mobileView === value} aria-controls={"solve-pane-" + value} onClick={() => setMobileView(value)}>{label}</button>)}
      </div>}

      {error && <div role="alert" className="mb-4 flex flex-col gap-3 rounded-xl border border-amber-500/30 bg-amber-500/8 p-4 text-sm text-amber-800 dark:text-amber-200 sm:flex-row sm:items-start"><div className="flex flex-1 items-start gap-2"><AlertCircle className="mt-0.5 size-4 shrink-0" /><span>{errorCode && composing && <strong className="mb-1 block">本次解析未完成</strong>}{error}</span></div>{["missing_key", "missing_workspace", "free_tutor_unavailable"].includes(errorCode) && <Button asChild size="sm" variant="outline"><a href="/settings">前往设置</a></Button>}</div>}
      {composing && error && ragProgress && <RagInspector progress={ragProgress} loading={false} failed />}
      {requestNotice && <p role="status" className="mb-4 rounded-lg bg-muted p-3 text-sm text-muted-foreground">{requestNotice}</p>}
      {sessionSaveFailed && <p role="status" className="mb-4 text-sm text-amber-800 dark:text-amber-200">浏览器无法暂存本次答疑，切换页面前请复制题目和笔记，或检查会话存储权限。</p>}

      <div className={cn(hasLesson && "solve-layout grid items-start gap-6")}>
        <Card id="solve-pane-input" className={cn("solve-question min-w-0 gap-0 py-0", hasLesson && "solve-input", hasLesson && mobileView !== "input" && "hidden lg:flex")}>
          {hasLesson && <CardHeader className="border-b px-4 py-3"><CardTitle>题目</CardTitle></CardHeader>}
          <CardContent className="min-w-0 space-y-3 p-3 sm:p-4">
            <MathQuestionInput value={question} maxLength={2000} disabled={loading} spellCheck={false} onPaste={(event) => { const image = Array.from(event.clipboardData.files).find((file) => file.type.startsWith("image/")); if (image) { event.preventDefault(); void selectPhoto(image); } }} onSubmitShortcut={() => void solve()} onValueChange={(value) => {
              setQuestion(value);
              setPhotoReview(null);
              if (!loading) {
                solveTicket.current.id++; setDrawing(false);
                setRagProgress(null);
                setError("");
                setErrorCode("");
                setRequestNotice("");
              }
              if (resultReady) setResultReady(false);
            }} className="min-h-36 resize-none text-base leading-7 md:text-base" aria-label="数学题目" placeholder="输入或粘贴数学题目"
            inputActions={<div className="ml-auto flex items-center gap-1">
              <Button asChild variant="ghost" size="sm" className="relative focus-within:ring-2 focus-within:ring-ring">
                <label title="相册 / 选择图片">
                  <ImagePlus aria-hidden="true" /><span>上传图片</span>
                  <input className="absolute inset-0 size-full cursor-pointer opacity-0 disabled:cursor-not-allowed"
                    type="file" accept="image/*" onChange={handlePhoto} disabled={loading} aria-label="相册 / 选择图片" />
                </label>
              </Button>
              <Button asChild variant="ghost" size="sm" className="relative focus-within:ring-2 focus-within:ring-ring">
                <label title="拍照">
                  <Camera aria-hidden="true" /><span>拍照</span>
                  <input className="absolute inset-0 size-full cursor-pointer opacity-0 disabled:cursor-not-allowed"
                    type="file" accept="image/*" capture="environment" onChange={handlePhoto} disabled={loading} aria-label="拍照" />
                </label>
              </Button>
            </div>} />
            {photo && <div className="overflow-hidden rounded-xl border border-primary/30 bg-primary/[0.05]">
              <div className="relative aspect-[16/9] bg-slate-950/5 dark:bg-slate-950/40">
                <img src={photo.dataUrl} alt="待识别题目预览" className="size-full object-contain" />
                <Button type="button" variant="secondary" size="icon" className="absolute right-2 top-2 size-8 rounded-full" onClick={removePhoto} disabled={loading} aria-label="移除题目图片"><X /></Button>
              </div>
              <div className="space-y-2 p-3">
                <p className="break-all text-xs text-muted-foreground"><span>{photo.name}</span> · {(photo.size / 1024 / 1024).toFixed(1)} MB</p>
                <div className="flex flex-wrap items-center gap-2">
                  <QuestionPhotoCrop src={photo.original?.dataUrl ?? photo.dataUrl} initial={photo.selection} disabled={loading || photoReading}
                    onApply={(image, selection) => setPhoto((current) => current === photo ? {
                      ...current, ...image, selection, original: current.original ?? { dataUrl: current.dataUrl, size: current.size },
                    } : current)} />
                  {photo.original && <Button type="button" variant="ghost" size="sm" disabled={loading || photoReading}
                    onClick={() => setPhoto({ ...photo, ...photo.original, original: undefined, selection: undefined })}>恢复整图</Button>}
                </div>
                {photo.selection && <p role="status" className="text-xs text-muted-foreground">已框选，识别时只发送当前预览。</p>}
              </div>
            </div>}

            {showResult && solution.status === "solved" && solution.recommendedMode && <p className="text-sm leading-6 text-muted-foreground">推荐讲解：{modeLabels[solution.recommendedMode]}{solution.modeReason && ` · ${solution.modeReason}`}{solution.explanationMode !== solution.recommendedMode && <span className="block">当前采用：{modeLabels[mode]}</span>}</p>}
            <div className="solve-options">
              <div className="solve-preferences">
                <Select value={modeSelection} disabled={loading || photoReading || !!photoReview} onValueChange={(value) => changeMode(value as ExplanationSelection)}>
                  <SelectTrigger aria-label="当前答疑方式"><SelectValue /></SelectTrigger>
                  <SelectContent position="popper" align="start">
                    <SelectItem value="auto">自动匹配</SelectItem>
                    {Object.entries(modeLabels).map(([value, label]) => <SelectItem key={value} value={value}>{label}答疑</SelectItem>)}
                  </SelectContent>
                </Select>
                <Select value={tutoringStyle} disabled={loading} onValueChange={(value) => changeTutoringStyle(value as TutoringStyle)}>
                  <SelectTrigger aria-label="辅导方式"><SelectValue /></SelectTrigger>
                  <SelectContent position="popper" align="start">{Object.entries(tutoringStyleLabels).map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}</SelectContent>
                </Select>
              </div>
              <label className="solve-knowledge">
                <BookOpen aria-hidden="true" className="size-4" />知识库辅助
                <input type="checkbox" aria-label="使用课程知识库辅助解题" checked={ragEnabled} disabled={loading} onChange={(event) => setRagEnabled(event.target.checked)} />
              </label>
              <Button size="lg" className="solve-submit" onClick={() => void solve()} disabled={loading || photoReading || !!photoReview || hasUnfilledMathSlot(question)}>
                {photoReading ? <><Loader2 className="animate-spin" />正在读取图片…</> : loading ? <><Loader2 className="animate-spin" />{photo ? "正在识别图片并选择辅导方式" : "正在核对题目并生成解析"}</> : <>{photo ? "识别并解析" : "开始解析"}<ArrowUp aria-hidden="true" /></>}
              </Button>
            </div>
          </CardContent>
        </Card>

        {hasLesson && <Card id="solve-pane-steps" className={cn("solve-lesson min-w-0 gap-0 py-0", mobileView !== "steps" && "hidden lg:flex")}>
          <CardHeader className="border-b py-4">
            <div className="solve-result-header">
              <h2 ref={resultHeaderRef} tabIndex={-1}>{loading ? "正在生成解析…" : drawing ? "正在补充图形…" : statusText}</h2>
              {showResult && solution.status === "solved" && <ul aria-label="题目信息">
                {[...new Set([solution.subject, solution.questionType, solution.difficulty])].map((item) => <li key={item}>{item}</li>)}
              </ul>}
            </div>
          </CardHeader>
          <CardContent className="p-5">
            {showResult && timings.length > 0 && <details className="mb-3 text-xs text-muted-foreground">
              <summary className="w-fit cursor-pointer py-1">服务端耗时 {(timings.reduce((sum, item) => sum + item.ms, 0) / 1000).toFixed(2)} 秒</summary>
              <ul className="flex flex-wrap gap-x-4 gap-y-1 py-1 tabular-nums">
                {timings.map(({ stage, ms }) => <li key={stage}>{timingLabels[stage]} {ms} ms</li>)}
              </ul>
            </details>}
            {answerFirst && <SolutionAnswer latex={solution.finalAnswerLatex} text={solution.finalAnswerText} derivationHref="#solve-derivation" />}
            {showResult && <div className="solve-result-question"><MathText value={solution.normalizedQuestion} /></div>}
            {((loading && ragEnabled) || (showResult && solution.rag) || ragProgress) && <RagInspector
              key={retrievalAttempt} progress={ragProgress} loading={loading} failed={!!error}
              solution={showResult ? solution : undefined} />}
            {!showResult ? <>
              {previewSteps.length > 0 && <section aria-label="步骤预览" className="divide-y">
                <p className="pb-2 text-xs text-muted-foreground">步骤预览 · 仍在校验</p>
                {previewSteps.map((item, index) => <div key={index} className="space-y-2 py-4">
                  <h3 className="font-medium">{index + 1}. <MathText value={item.title} /></h3>
                  <MathText value={item.explanation} />
                  {item.formulas.map((formula, i) => <MathFormula key={i} value={formula} />)}
                </div>)}
              </section>}
              <div role="status" className="flex min-h-24 items-center justify-center gap-2 text-sm text-muted-foreground"><Loader2 className="size-4 motion-safe:animate-spin" />{pendingText}</div>
            </> : <>
            {solution.status !== "solved" && <div role="status" className="mb-4 rounded-xl bg-amber-500/8 p-4 text-sm text-amber-800 dark:text-amber-200"><p><MathText value={solution.inputAssessment?.classification !== "complete" && solution.inputAssessment?.message || solution.limitations.join("；") || "请补充题目条件后重新提交。"} /></p></div>}
            {solution.status === "needs_more_info" && <QuestionClarification question={solution.normalizedQuestion} questions={clarificationQuestionsFor(solution)} value={clarificationDraft} onChange={setClarificationDraft} onConfirm={confirmClarification} disabled={loading} />}
            {solution.status === "solved" && <div className={cn(graphSpec && "solve-result-with-figure")}>
              {graphSpec && <figure ref={sharedPlotRef} tabIndex={-1} aria-label={freeKind ? "自由绘图工作台" : graphSpec.kind === "space" ? "本题共享三维图形" : "本题绘图工作台"}
                className="shared-problem-figure" key={solution.id}>
                {freeKind ? <div className="shared-figure-actions" role="group" aria-label="画布维度">
                  {graph && <Button type="button" size="sm" variant="outline" onClick={() => setFreePlot(undefined)}>返回题目图解</Button>}
                  <Button type="button" size="sm" variant="outline" aria-pressed={freeKind === "cartesian"} onClick={() => openFreePlot("cartesian")}>二维画布</Button>
                  <Button type="button" size="sm" variant="outline" aria-pressed={freeKind === "space"} onClick={() => openFreePlot("space")}>三维画布</Button>
                </div> : <div className="shared-problem-step">
                  <div className="shared-figure-actions">
                    <div role="group" aria-label="图层呈现">
                      <Button type="button" size="sm" variant="outline" aria-pressed={!fullGraph} onClick={() => setFullGraphSolution("")}>当前步渐进</Button>
                      <Button type="button" size="sm" variant="outline" aria-pressed={fullGraph} onClick={() => setFullGraphSolution(solution.id)}>完整全图</Button>
                    </div>
                    <Button type="button" size="sm" variant="ghost" onClick={() => openFreePlot(graphSpec.kind)}>自由画布</Button>
                  </div>
                  {graph && graphStep && <div className="shared-step-guide">
                    <div className="shared-figure-actions">
                      <Button type="button" size="icon-sm" variant="outline" aria-label="图解上一步" disabled={selectedIndex <= 0} onClick={() => setActiveStep(selectedIndex - 1)}><ChevronLeft /></Button>
                      <select aria-label="图形对应步骤" value={selectedIndex} onChange={(event) => setActiveStep(Number(event.target.value))}>
                        {displayGraph.steps.slice(0, revealedCount).map((item, index) => <option key={item.id} value={index}>第 {index + 1} 步 · {item.title}</option>)}
                      </select>
                      <Button type="button" size="icon-sm" variant="outline" aria-label="图解下一步" disabled={selectedIndex >= solution.steps.length - 1} onClick={() => {
                        if (selectedIndex + 1 >= revealedCount) revealNextStep();
                        else setActiveStep(selectedIndex + 1);
                      }}><ChevronRight /></Button>
                      <Button type="button" size="sm" variant="ghost" onClick={() => {
                        const article = stepRefs.current.get(selectedIndex);
                        article?.focus({ preventScroll: true }); article?.scrollIntoView?.({ block: "nearest" });
                      }}><ArrowDown />查看本步解析</Button>
                    </div>
                    <div aria-live="polite" className="shared-step-focus">
                      <h3>本步看图</h3>
                      <p><MathText value={graphStep.visualFocus ?? (graph.highlighted.length
                        ? graphStep.goal ?? graphStep.summary ?? graphStep.explanation
                        : graph.context.length ? "这一步沿用已有图形。请对照本步公式和文字推导。" : "这一步没有独立图层。请结合解析查看题目图形。")} /></p>
                      {graph.highlighted.length > 0 && <ul className="shared-step-layers" aria-label="本步高亮图层">
                        {graph.highlighted.map((layer) => <li key={layer.id}>
                          <span className="construction-swatch" aria-hidden="true" style={{ backgroundColor: graphLayerColor(layer.color) }} />
                          <span>{layer.label}{graph.added.includes(layer) && <small>新增</small>}</span>
                          <code>{layerFormula(layer, graphSpec.kind === "space")}</code>
                        </li>)}
                      </ul>}
                      {graph.context.length > 0 && <p className="shared-step-context">前序图层 · {graph.context.map(({ label }) => label).join("、")}</p>}
                    </div>
                  </div>}
                </div>}
                <VisualExperiment solution={solution} specOverride={graphSpec} parameters={parameters} workspaceKey={freeKind ? "free-" + freeKind : "problem"}
                  onChange={(next) => setParameters((current) => ({ ...current, ...next }))} inline construction
                  activeLayerIds={!freeKind ? graph?.activeIds ?? [] : []} spatialLesson={!freeKind ? graph?.lesson : undefined} />
              </figure>}
              {!graphSpec && <div className="shared-figure-actions mb-5" role="group" aria-label="打开绘图工作台">
                <Button type="button" size="sm" variant="outline" onClick={() => openFreePlot("cartesian")}>打开二维绘图工作台</Button>
                <Button type="button" size="sm" variant="outline" onClick={() => openFreePlot("space")}>打开三维绘图工作台</Button>
              </div>}
              <div className="min-w-0" id="solve-derivation" tabIndex={-1}><MultiMethodPanel
              key={solution.id + ":" + mode}
              solution={solution} mode={mode} learningContext={learningContext} complete={completedFlow} answerFirst={answerFirst}
              primaryFeedback={<SolutionFeedback key="first" steps={visibleSteps} selectedIndex={activeStep} onSelectStep={setActiveStep}
                question={solution.normalizedQuestion} mode={mode} learningContext={learningContext} feedback={stepFeedback}
                onChange={(item, next) => {
                  setStepFeedback((previous) => ({ ...previous, [item.id]: next }));
                  setDetailReason(next.reason);
                  setDetail(next.detail);
                }} />}
              footer={
                  <section aria-label="练习与收藏" className="lesson-collection mt-6"><h2 className="px-5 pt-5 text-lg">练习与收藏</h2>
                    <div className="space-y-3 border-t p-5"><p className="text-sm font-medium">加入错题集</p><Select value={errorReason} onValueChange={setErrorReason}><SelectTrigger className="w-full"><SelectValue /></SelectTrigger><SelectContent>{reasons.map((reason) => <SelectItem key={reason} value={reason}>{reason}</SelectItem>)}</SelectContent></Select><Textarea value={note} onChange={(event) => setNote(event.target.value)} className="min-h-20" placeholder="写下当时的错误思路或复习提醒（可选）" /><div className="grid grid-cols-2 gap-2"><Button variant="outline" onClick={makePractice} disabled={secondaryLoading === "practice" || solution.status !== "solved"}>{secondaryLoading === "practice" && <Loader2 className="animate-spin" />}相似练习</Button><Button onClick={saveMistake} disabled={solution.status !== "solved"}><Save />收藏错题</Button></div>{practice && <div className="rounded-xl border border-primary/25 bg-primary/[0.05] p-4"><p className="text-xs font-medium text-primary dark:text-primary">相似练习 · {practice.difficulty}</p><a href={questionSolveHref(practice.question)} className="mt-2 block rounded-sm text-sm leading-6 underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-ring"><MathText value={practice.question} /></a><details className="mt-3 text-sm"><summary className="cursor-pointer text-muted-foreground">查看提示和答案</summary><p className="mt-2 text-muted-foreground"><MathText value={practice.hint} /></p><div className="mt-2"><MathFormula value={practice.answerLatex} /></div></details></div>}</div>
                    {practice && <Button asChild variant="outline" className="mx-5 mb-5"><a href={questionSolveHref(practice.question, true)}>继续解析这道相似题</a></Button>}
                  </section>
              }>
              <div className="solve-derivation-header"><h3>解题过程</h3>{!completedFlow && <p><span>{tutoringStyleLabels[tutoringStyle]}</span><span>已展开 {revealedCount}/{solution.steps.length} 步</span></p>}</div>
              {revealedCount === 0 && <div className="rounded-xl border border-primary/25 bg-primary/[0.05] p-5"><p className="flex items-center gap-2 text-sm font-medium text-primary dark:text-primary"><Lightbulb className="size-4" />先想一想</p><p className="mt-3 text-sm leading-7">这是一道关于“{solution.topics.join("、")}”的题。你准备从哪个已知条件或基本公式开始？</p>{solution.steps[0]?.basis && <p className="mt-3 text-xs leading-5 text-muted-foreground">小提示：回忆 <MathText value={solution.steps[0].basis} /></p>}<Button className="mt-4 w-full" variant="secondary" onClick={revealNextStep}>查看第一步</Button></div>}
              <div className={cn("lesson-steps", mode === "concise" ? "space-y-3" : "space-y-6")}>{visibleSteps.map((item, index) => <article key={solution.id + ":" + item.id} className="lesson-step" tabIndex={-1} aria-current={selectedIndex === index ? "step" : undefined} ref={(node) => {
                if (node) stepRefs.current.set(index, node);
                else stepRefs.current.delete(index);
              }} data-step-id={item.id} aria-label={`第${index + 1}步：${item.title}`}>
                <div className="flex items-start gap-3"><span className="step-number">{index + 1}</span><h4 className="lesson-step-title min-w-0 text-lg font-medium"><MathText value={item.title} /></h4></div>
                <SolutionStepContent step={item} mode={mode} rag={solution.rag} />
                {graph && <Button
                  type="button" variant="outline" size="sm" className="mt-3" aria-pressed={!freeKind && selectedIndex === index}
                  onClick={() => showStepOnSharedPlot(index)}>在图中看这一步</Button>}
              </article>)}</div>
              {revealedCount > 0 && !completedFlow && <div className="mt-4 grid gap-2 sm:grid-cols-2"><Button variant="outline" className="min-h-11" onClick={() => explainStep("hint-only")} disabled={!step || secondaryLoading === "detail"}>{secondaryLoading === "detail" ? <Loader2 className="animate-spin" /> : <Lightbulb />}给更小提示</Button><Button className="min-h-11" onClick={revealNextStep}>我理解了，继续</Button></div>}
              {completedFlow && !answerFirst && <SolutionAnswer latex={solution.finalAnswerLatex} text={solution.finalAnswerText} />}
            </MultiMethodPanel></div></div>}
            </>}
          </CardContent>
        </Card>}
      </div>
      {composing && !photoReview && <RecentQuestions history={historyRef} />}
      </>}
    </main>
  );
}
