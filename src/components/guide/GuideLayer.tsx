import React, { createContext, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, ChevronLeft, ChevronRight, Eye, EyeOff, GraduationCap, Info, RotateCcw, Settings, X } from 'lucide-react';
import { useERP } from '../../context/ERPContext';
import { LAB_META, STEPS, stepIndex } from '../../guide/curriculum';
import { AssistFeatures, AssistStyle, shadeBands } from '../../guide/assist';
import { CssBox, fixedScale, toCssBox } from '../../guide/zoom';
import { AssistExtras } from './AssistExtras';
import { emitGuide } from '../../guide/events';
import { formatHash, parseHash } from '../../guide/hash';
import { ClassroomToolbar } from '../ClassroomToolbar';

function assistOn(assist: AssistStyle, part: 'arrow' | 'highlighter' | 'blinker' | 'spotlight') {
  if (assist === 'off') return false;
  if (assist === 'all') return part === 'arrow' || part === 'highlighter';
  return assist === part;
}

function boxesHit(
  a: { left: number; top: number; right: number; bottom: number } | null | undefined,
  b: { left: number; top: number; right: number; bottom: number } | null | undefined,
) {
  if (!a || !b) return false;
  return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
}

/** Short arrow sits beside the control, clear of the lesson text, the Do this line, and the control itself. */
function placeArrow(rect: CssBox, stageLeft: number, stageWidth: number) {
  const scale = fixedScale();
  const lessonEl = document.querySelector('[data-testid="lesson-bar"]')?.getBoundingClientRect();
  const noteEl = document.querySelector('[data-testid="coach-do"]')?.getBoundingClientRect();
  const lesson = lessonEl ? toCssBox(lessonEl, scale) : null;
  const note = noteEl ? toCssBox(noteEl, scale) : null;
  const viewHeight = window.innerHeight / scale;
  const size = 72;
  const candidates = [
    { top: rect.top + rect.height / 2 - 36, left: rect.left - size - 12, rotate: '0deg', dx: '10px', dy: '0px' },
    { top: rect.top + rect.height / 2 - 36, left: rect.right + 12, rotate: '180deg', dx: '-10px', dy: '0px' },
    { top: rect.bottom + 8, left: rect.left + rect.width / 2 - 36, rotate: '-90deg', dx: '0px', dy: '-10px' },
  ];
  const stageRight = stageLeft + Math.max(stageWidth, 80);
  for (const spot of candidates) {
    const box = { left: spot.left, top: spot.top, right: spot.left + size, bottom: spot.top + size };
    const onScreen = box.left >= stageLeft && box.right <= stageRight && box.top >= 0 && box.bottom <= viewHeight - 4;
    if (onScreen && !boxesHit(box, rect) && !boxesHit(box, lesson) && !boxesHit(box, note)) return spot;
  }
  return candidates[0];
}

interface GuideApi {
  stepId: string;
  index: number;
  isTeacher: boolean;
}

const GuideCtx = createContext<GuideApi>({ stepId: STEPS[0].id, index: 0, isTeacher: false });
export const useGuide = () => useContext(GuideCtx);

function visibleCoach(id: string): HTMLElement | null {
  const nodes = document.querySelectorAll<HTMLElement>(`[data-coach="${id}"]`);
  for (const el of nodes) {
    const r = el.getBoundingClientRect();
    if (r.width > 2 && r.height > 2) return el;
  }
  return null;
}

function findCoach(ids: string[]): HTMLElement | null {
  const back = visibleCoach('switch-to-fusion');
  if (back) return back;
  for (const id of ids) {
    const el = visibleCoach(id);
    if (el) return el;
  }
  return visibleCoach('guide-next');
}

function sameBox<T extends Record<string, number>>(prev: T | null, next: T) {
  if (!prev) return false;
  return Object.keys(next).every((key) => Math.abs(prev[key] - next[key]) < 1);
}

const PRESENTER_KEY = 'oracle_fusion_presenter';
export const EXPLAIN_KEY = 'oracle_fusion_explain';
export const EXPANDED_KEY = 'oracle_fusion_guide_expanded';
export const HIDDEN_KEY = 'oracle_fusion_guide_hidden';
export const SETTINGS_KEY = 'oracle_fusion_settings_bar';
type ExplainMode = 'short' | 'full';
/** Pause after a correct click, so the student sees the result before the next Do this. */
const ADVANCE_MS = 700;
const WIDE_QUERY = '(min-width: 1100px)';

export const GuideProvider: React.FC<{
  children: React.ReactNode;
  fontScale: string;
  onFont: (value: string) => void;
  dark: boolean;
  onToggleTheme: () => void;
  assist: AssistStyle;
  onAssist: (value: AssistStyle) => void;
  features: AssistFeatures;
  onFeatures: (value: AssistFeatures) => void;
  voiceNotice?: string;
  onVoiceNotice: (text: string) => void;
}> = ({ children, fontScale, onFont, dark, onToggleTheme, assist, onAssist, features, onFeatures, voiceNotice, onVoiceNotice }) => {
  const { isSignedIn, currentUser, navigate, currentRoute, selectedId, resetDemoData } = useERP();
  const [index, setIndex] = useState(() => stepIndex(parseHash()?.stepId));
  const [phase, setPhase] = useState<'act' | 'done'>('act');
  const [explain, setExplainState] = useState<ExplainMode>(() => {
    try {
      return localStorage.getItem(EXPLAIN_KEY) === 'full' ? 'full' : 'short';
    } catch {
      return 'short';
    }
  });
  const [settingsOpen, setSettingsOpenState] = useState<boolean>(() => {
    try {
      return localStorage.getItem(SETTINGS_KEY) === 'shown';
    } catch {
      return false;
    }
  });
  const setSettingsOpen = (open: boolean) => {
    setSettingsOpenState(open);
    try {
      localStorage.setItem(SETTINGS_KEY, open ? 'shown' : 'hidden');
    } catch {
      /* private mode: keep it for this visit only */
    }
  };
  const [infoOpen, setInfoOpen] = useState(false);
  const [finished, setFinished] = useState(false);
  const advanceTimer = useRef<number | null>(null);
  const forwardRef = useRef(false);
  const advanceRef = useRef<() => void>(() => undefined);
  const explainRef = useRef<ExplainMode>('full');
  const readFlag = (key: string, fallback: boolean) => {
    try {
      const v = localStorage.getItem(key);
      return v == null ? fallback : v === '1';
    } catch {
      return fallback;
    }
  };
  const writeFlag = (key: string, value: boolean) => {
    try {
      localStorage.setItem(key, value ? '1' : '0');
    } catch {
      /* private mode: keep it for this visit only */
    }
  };
  // The guide bar is one line by default; the arrow button opens "What will happen" + the CA point.
  const [expanded, setExpandedState] = useState<boolean>(() => readFlag(EXPANDED_KEY, false));
  const setExpanded = (open: boolean) => {
    setExpandedState(open);
    writeFlag(EXPANDED_KEY, open);
  };
  const [guideHidden, setGuideHiddenState] = useState<boolean>(() => readFlag(HIDDEN_KEY, false));
  const setGuideHidden = (hide: boolean) => {
    setGuideHiddenState(hide);
    writeFlag(HIDDEN_KEY, hide);
  };
  // Short = one line, Full = opened with the full wording
  const setExplain = (mode: ExplainMode) => {
    setExplainState(mode);
    try {
      localStorage.setItem(EXPLAIN_KEY, mode);
    } catch {
      /* ignore */
    }
    setExpanded(mode === 'full');
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'h' && e.key !== 'H') return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const el = e.target as HTMLElement | null;
      if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))) return;
      setGuideHiddenState((prev) => {
        writeFlag(HIDDEN_KEY, !prev);
        return !prev;
      });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  const [freeExplore, setFreeExplore] = useState(false);
  const [teacherOpen, setTeacherOpen] = useState(false);
  const [wide, setWide] = useState(true);
  const [rect, setRect] = useState<CssBox | null>(null);
  const [guideClicked, setGuideClicked] = useState(false);
  const [ripple, setRipple] = useState<{ x: number; y: number; id: number } | null>(null);
  const [wrongToast, setWrongToast] = useState(0);
  const [targetId, setTargetId] = useState<string | null>(null);
  const [stage, setStage] = useState({ left: 0, width: 0, top: 0, barTop: 0 });
  const lessonRef = useRef<HTMLDivElement>(null);
  const columnRef = useRef<HTMLDivElement>(null);
  const bottomBarRef = useRef<HTMLDivElement>(null);
  const dockRef = useRef<HTMLDivElement>(null);
  const detailsRef = useRef<HTMLDivElement>(null);
  const [dockH, setDockH] = useState(112);
  const [detailsMax, setDetailsMax] = useState<number | null>(null);
  const presenterRef = useRef<HTMLElement>(null);
  const step = STEPS[index];
  explainRef.current = explain;
  // Keep page content clear of the docked guide bar (it changes height when opened, hidden or closed)
  useEffect(() => {
    if (!isSignedIn) return;
    const node = bottomBarRef.current;
    if (!node) return;
    const apply = () => {
      const height = Math.ceil(node.getBoundingClientRect().height) + 8;
      setDockH(height);
      document.documentElement.style.setProperty('--guide-dock-h', `${height}px`);
      document.documentElement.style.setProperty('--lesson-h', `${Math.ceil(lessonRef.current?.getBoundingClientRect().height ?? 0)}px`);
    };
    apply();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(apply) : null;
    ro?.observe(node);
    return () => {
      ro?.disconnect();
    };
  }, [isSignedIn, expanded, guideHidden, infoOpen, assist]);
  const isTeacher = !!currentUser.isTeacher;

  useEffect(() => {
    if (!isTeacher) {
      setTeacherOpen(false);
      setFreeExplore(false);
      return;
    }
    setTeacherOpen(localStorage.getItem(PRESENTER_KEY) !== 'closed');
  }, [isTeacher, currentUser.email]);

  useLayoutEffect(() => {
    const mq = window.matchMedia(WIDE_QUERY);
    const apply = () => setWide(mq.matches);
    apply();
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, []);

  const setPresenter = (open: boolean) => {
    setTeacherOpen(open);
    if (isTeacher) localStorage.setItem(PRESENTER_KEY, open ? 'open' : 'closed');
  };

  const scheduleAdvance = () => {
    if (advanceTimer.current != null) return;
    setPhase('done');
    advanceTimer.current = window.setTimeout(() => {
      advanceTimer.current = null;
      advanceRef.current();
    }, ADVANCE_MS);
  };

  useEffect(() => {
    if (advanceTimer.current != null) {
      window.clearTimeout(advanceTimer.current);
      advanceTimer.current = null;
    }
    setInfoOpen(false);
    setFinished(false);
  }, [index]);

  useEffect(() => () => {
    if (advanceTimer.current != null) window.clearTimeout(advanceTimer.current);
  }, []);

  useEffect(() => {
    const onReset = () => {
      setIndex(0);
      setPhase('act');
    };
    window.addEventListener('fusion-guide-reset', onReset);
    return () => window.removeEventListener('fusion-guide-reset', onReset);
  }, []);

  useEffect(() => {
    const apply = () => {
      const parsed = parseHash();
      if (!parsed?.stepId) return;
      const next = stepIndex(parsed.stepId);
      if (STEPS[next]?.id !== parsed.stepId) return;
      setIndex((prev) => (prev === next ? prev : next));
      setPhase('act');
      window.dispatchEvent(new Event('fusion-show-fusion'));
    };
    window.addEventListener('hashchange', apply);
    return () => window.removeEventListener('hashchange', apply);
  }, []);

  useEffect(() => {
    const onEvt = (e: Event) => {
      const name = (e as CustomEvent<string>).detail;
      if (name === step.completeOn && name !== 'next') scheduleAdvance();
    };
    window.addEventListener('fusion-guide', onEvt as EventListener);
    return () => window.removeEventListener('fusion-guide', onEvt as EventListener);
  }, [step.completeOn, index]);

  useEffect(() => {
    if (forwardRef.current && step.completeOn.startsWith('role-') && currentUser.roleId === step.completeOn.slice(5)) {
      scheduleAdvance();
    }
  }, [index, currentUser.roleId, step.completeOn]);

  useEffect(() => {
    setGuideClicked(false);
  }, [index, targetId]);

  useEffect(() => {
    if (!wrongToast) return;
    const timer = window.setTimeout(() => setWrongToast(0), 2200);
    return () => window.clearTimeout(timer);
  }, [wrongToast]);

  useEffect(() => {
    if (!ripple) return;
    const timer = window.setTimeout(() => setRipple(null), 900);
    return () => window.clearTimeout(timer);
  }, [ripple]);

  useEffect(() => {
    if (!isSignedIn || assist === 'off' || phase !== 'act') return;
    const onPointer = (event: PointerEvent) => {
      const node = event.target as Element | null;
      if (!node || node.closest('[data-assist-ui]')) return;
      const coach = targetId ? document.querySelector(`[data-coach="${targetId}"]`) : null;
      const onTarget = !!(coach && (coach === node || coach.contains(node)));
      if (onTarget) {
        setGuideClicked(true);
        if (features.feedback) setRipple({ x: event.clientX, y: event.clientY, id: Date.now() });
        return;
      }
      if (!features.feedback) return;
      const wrong = node.closest('button, a, input, select, textarea, [role="button"]');
      if (!wrong || wrong.closest('[data-assist-ui]')) return;
      wrong.classList.add('assist-shake');
      window.setTimeout(() => wrong.classList.remove('assist-shake'), 450);
      setWrongToast(Date.now());
    };
    document.addEventListener('pointerdown', onPointer, true);
    return () => document.removeEventListener('pointerdown', onPointer, true);
  }, [isSignedIn, assist, phase, targetId, features.feedback]);

  useEffect(() => {
    if (!teacherOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPresenter(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [teacherOpen, isTeacher]);

  useLayoutEffect(() => {
    if (!isSignedIn) return;
    const place = () => {
      const el = findCoach(step.coach);
      const id = el?.getAttribute('data-coach') ?? null;
      setTargetId((prev) => (prev === id ? prev : id));
      if (!el) {
        setRect(null);
      } else {
        // The lesson bar only stays on screen (sticky) in tall windows; in short ones it scrolls away so the lab gets the room.
        const scale = fixedScale();
        const lessonSticky = !!lessonRef.current && getComputedStyle(lessonRef.current).position === 'sticky';
        const lessonBottom = lessonSticky ? lessonRef.current!.getBoundingClientRect().bottom : 0;
        const barTop = bottomBarRef.current?.getBoundingClientRect().top ?? window.innerHeight;
        const r = el.getBoundingClientRect();
        const inMenu = !!el.closest('header');
        const inDock = !!el.closest('[data-testid="guide-dock"]');
        const inView = r.top >= lessonBottom - 1 && r.bottom <= barTop - 1 && r.left >= 0 && r.right <= window.innerWidth;
        if (!inView && inMenu && r.top < lessonBottom) window.scrollTo({ top: 0, left: 0 });
        else if (!inView && !inDock) {
          // centre the control in the free band between the lesson bar and the docked guide bar
          const regionTop = lessonBottom + 8;
          const regionHeight = Math.max(0, barTop - 8 - regionTop);
          const desiredTop = regionTop + Math.max(0, (regionHeight - r.height) / 2);
          window.scrollBy({ top: (r.top - desiredTop) / scale, left: 0, behavior: 'instant' as ScrollBehavior });
        }
        setRect(toCssBox(el.getBoundingClientRect(), scale));
      }

      const scale = fixedScale();
      const column = columnRef.current?.getBoundingClientRect();
      const barTop = bottomBarRef.current?.getBoundingClientRect().top ?? window.innerHeight;
      const nextStage = {
        left: (column?.left ?? 0) / scale,
        width: (column?.width ?? window.innerWidth) / scale,
        top: (column?.top ?? 0) / scale,
        barTop: barTop / scale,
      };
      setStage((prev) => (sameBox(prev, nextStage) ? prev : nextStage));

      // The opened bar must not climb over the control the student has to click: cap its text area, which then scrolls.
      const dockBox = dockRef.current?.getBoundingClientRect();
      const detailsBox = detailsRef.current?.getBoundingClientRect();
      if (dockBox) {
        const fixedHeight = dockBox.height - (detailsBox?.height ?? 0) + (bottomBarRef.current ? bottomBarRef.current.getBoundingClientRect().height - dockBox.height : 0);
        const base = Math.round(window.innerHeight * 0.38);
        const tb = el?.getBoundingClientRect();
        const room = tb && tb.bottom < window.innerHeight ? window.innerHeight - (tb.bottom + 10) - fixedHeight : base;
        const next = Math.max(48, Math.min(base, Math.floor(room)));
        setDetailsMax((prev) => (prev === next ? prev : next));
      }

    };
    place();
    const iv = window.setInterval(place, 500);
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      clearInterval(iv);
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [index, phase, isSignedIn, currentRoute, step.coach, teacherOpen, assist, explain, infoOpen]);

  const goTo = (i: number, forward = false) => {
    forwardRef.current = forward;
    const next = Math.max(0, Math.min(STEPS.length - 1, i));
    const target = STEPS[next];
    setIndex(next);
    setPhase('act');
    window.dispatchEvent(new Event('fusion-close-overlays'));
    window.dispatchEvent(new Event('fusion-show-fusion'));
    if (window.location.hash.startsWith('#ebs-replica')) {
      window.location.hash = formatHash(target.route, null, target.id);
    }
    const parsed = parseHash();
    if (freeExplore && isTeacher) {
      history.replaceState(null, '', formatHash(parsed?.route || target.route, parsed?.id, target.id));
      return;
    }
    const keepId = parsed?.route === target.route ? parsed?.id ?? selectedId : null;
    navigate(target.route, keepId);
    history.replaceState(null, '', formatHash(target.route, keepId, target.id));
  };

  advanceRef.current = () => {
    if (index >= STEPS.length - 1) {
      setPhase('act');
      setFinished(true);
      return;
    }
    goTo(index + 1, true);
  };

  if (!isSignedIn) {
    return <GuideCtx.Provider value={{ stepId: step.id, index, isTeacher: false }}>{children}</GuideCtx.Provider>;
  }

  const moduleSteps = STEPS.filter((s) => s.moduleId === step.moduleId);
  const modulePos = moduleSteps.findIndex((s) => s.id === step.id) + 1;
  const labPos = LAB_META.findIndex((m) => m.id === step.moduleId) + 1;
  const ebsHint = targetId === 'switch-to-fusion';
  const coachCopy = ebsHint
    ? 'This is the older EBS screen. Press Switch to Oracle Fusion Cloud UI to come back to the lesson.'
    : step.preview.do;

  const lessonBar = (
      <div ref={lessonRef} data-testid="lesson-bar" className="sticky top-0 z-[60] border-b border-sky-700 bg-slate-950 text-slate-50">
        <div className="mx-auto max-w-6xl px-4 py-2">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-[12rem] flex-1">
              <div className="text-base font-semibold text-sky-300">
                Module {labPos} of {LAB_META.length} · Step {modulePos} of {moduleSteps.length}
              </div>
              <div data-testid="step-title" data-complete={step.completeOn} data-coaches={step.coach.join(' ')} className="text-xl font-semibold leading-tight">{step.title}</div>
            </div>
            <div className="relative">
              <button
                type="button"
                data-testid="settings-toggle"
                data-assist-ui
                aria-expanded={settingsOpen}
                aria-label="Settings"
                onClick={() => setSettingsOpen(!settingsOpen)}
                className="inline-flex items-center gap-2 rounded-md border border-slate-500 bg-slate-800 px-3 py-2 text-lg font-semibold text-slate-100"
              >
                <Settings className="h-5 w-5" /> Settings
              </button>
              {settingsOpen && createPortal(
                <div
                  data-testid="settings-panel"
                  data-assist-ui
                  className="fixed right-3 z-[90] flex w-[min(40rem,92vw)] flex-col gap-3 overflow-y-auto rounded-lg border border-slate-500 bg-slate-900 p-3 shadow-2xl"
                  style={{ top: 'calc(var(--lesson-h, 9rem) + 8px)', maxHeight: 'calc(100vh - var(--lesson-h, 9rem) - var(--guide-dock-h, 140px) - 24px)' }}
                >
                  <ClassroomToolbar
                    fontScale={fontScale}
                    onFont={onFont}
                    dark={dark}
                    onToggleTheme={onToggleTheme}
                    assist={assist}
                    onAssist={onAssist}
                    features={features}
                    onFeatures={onFeatures}
                    voiceNotice={voiceNotice}
                  />
                  <div data-testid="explain-switch" role="group" aria-label="Explanations" className="inline-flex items-center gap-1">
                    <span className="text-base text-slate-200">Explanations</span>
                    {(['short', 'full'] as const).map((mode) => (
                      <button
                        key={mode}
                        type="button"
                        data-testid={`explain-${mode}`}
                        aria-pressed={explain === mode}
                        onClick={() => setExplain(mode)}
                        className={`rounded px-2 py-1 text-base font-semibold ${explain === mode ? 'bg-amber-400 text-slate-950' : 'bg-slate-800 text-slate-100'}`}
                      >
                        {mode === 'short' ? 'Short' : 'Full'}
                      </button>
                    ))}
                  </div>
                  {isTeacher && (
                    <button
                      type="button"
                      aria-expanded={teacherOpen}
                      onClick={() => setPresenter(!teacherOpen)}
                      className="inline-flex w-fit items-center gap-2 rounded-md bg-amber-400 px-3 py-2 text-lg font-semibold text-slate-950"
                    >
                      <GraduationCap className="h-5 w-5" /> Presenter
                    </button>
                  )}
                </div>,
                document.body,
              )}
            </div>
          </div>
          <p data-testid="step-plain" className="mt-1 max-w-4xl text-lg leading-snug text-slate-100">{step.plain}</p>
        </div>
      </div>
  );

  const notes = (
    <>
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-slate-600 px-4 py-3">
        <div className="text-2xl font-semibold text-amber-300">Teacher notes</div>
        <button
          type="button"
          data-testid="presenter-close"
          aria-label="Close notes"
          onClick={() => setPresenter(false)}
          className="rounded p-1 text-slate-100 hover:bg-slate-700"
        >
          <X className="h-7 w-7" />
        </button>
      </div>
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-3">
        <p className="text-xl leading-snug">{step.teacher}</p>
        <label className="block text-lg text-slate-300">
          Assist style
          <select
            data-testid="teacher-assist"
            className="mt-1 w-full rounded border border-slate-500 bg-slate-950 p-2 text-lg"
            value={assist}
            onChange={(e) => onAssist(e.target.value as AssistStyle)}
          >
            <option value="all">All combined</option>
            <option value="arrow">Animated arrow</option>
            <option value="highlighter">Highlighter</option>
            <option value="blinker">Blinker</option>
            <option value="spotlight">Spotlight</option>
            <option value="off">Off</option>
          </select>
        </label>
        <div data-assist-ui className="flex flex-col gap-2 text-base">
          {([
            ['longArrow', 'assist-opt-long-arrow', 'Long pointing arrow'],
            ['hand', 'assist-opt-hand', 'Moving hand'],
            ['feedback', 'assist-opt-feedback', 'Click feedback'],
            ['dim', 'assist-opt-dim', 'Dim the rest'],
            ['counter', 'assist-opt-counter', 'Step counter'],
            ['magnifier', 'assist-opt-magnifier', 'Magnifier'],
          ] as const).map(([key, id, label]) => (
            <label key={id} className="inline-flex items-center gap-2">
              <input data-testid={`teacher-${id}`} type="checkbox" checked={features[key]} onChange={(e) => onFeatures({ ...features, [key]: e.target.checked })} />
              {label}
            </label>
          ))}
        </div>
        <label className="flex items-center gap-2 text-lg">
          <input type="checkbox" checked={freeExplore} onChange={(e) => setFreeExplore(e.target.checked)} />
          Free explore — jump without moving the class screen
        </label>
        <label className="block text-lg text-slate-300">Jump to a step</label>
        <select
          data-testid="teacher-jump"
          className="w-full rounded border border-slate-500 bg-slate-950 p-2 text-lg"
          value={step.id}
          onChange={(e) => goTo(STEPS.findIndex((s) => s.id === e.target.value))}
        >
          {LAB_META.map((lab) => (
            <optgroup key={lab.id} label={lab.label}>
              {STEPS.filter((s) => s.moduleId === lab.id).map((s) => (
                <option key={s.id} value={s.id}>
                  {s.title}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
        <button
          type="button"
          onClick={() => {
            resetDemoData();
            goTo(0);
          }}
          className="inline-flex items-center gap-2 rounded bg-rose-700 px-3 py-2 text-lg font-semibold"
        >
          <RotateCcw className="h-5 w-5" /> Reset demo data
        </button>
        <p className="border-t border-slate-600 pt-3 text-lg leading-snug text-slate-200">
          Sign-in records name, email and role (Student or Teacher) on the sheet “Adv ITT - Oracle Fusion”.
        </p>
      </div>
    </>
  );

  const spotlightOn = phase === 'act' && !!rect && assistOn(assist, 'spotlight');
  const lessonBottom = document.querySelector('[data-testid="lesson-bar"]')?.getBoundingClientRect().bottom ?? stage.top;
  const spotTop = Math.max(stage.top, lessonBottom);
  const maskHeight = Math.max(0, stage.barTop - spotTop);
  const arrowSpot = rect && assistOn(assist, 'arrow') ? placeArrow(rect, stage.left, stage.width) : null;

  return (
    <GuideCtx.Provider value={{ stepId: step.id, index, isTeacher }}>
      <div className="flex min-h-screen items-stretch">
        <div ref={columnRef} data-testid="lesson-column" className="min-w-0 flex-1">
          {lessonBar}
          {isTeacher && teacherOpen && !wide && (
            <aside
              ref={presenterRef}
              data-assist-ui
              data-testid="presenter-panel"
              data-layout="flow"
              style={{ bottom: dockH + 8 }}
              className="fixed left-3 z-[70] flex max-h-[40vh] w-[min(16rem,46vw)] flex-col overflow-hidden rounded-lg border border-amber-300 bg-slate-900 text-slate-50 shadow-xl"
            >
              {notes}
            </aside>
          )}
          <div data-testid="lesson-content" className="pb-28" style={{ paddingBottom: Math.max(112, dockH) }}>{children}</div>
        </div>
        {isTeacher && teacherOpen && wide && (
          <aside
            ref={presenterRef}
            data-assist-ui
            data-testid="presenter-panel"
            data-layout="push"
            className="sticky top-0 z-[70] flex h-dvh max-h-dvh w-[min(26rem,38vw)] shrink-0 flex-col overflow-hidden border-l border-amber-300 bg-slate-900 text-slate-50"
          >
            {notes}
          </aside>
        )}
      </div>
      {isTeacher && !teacherOpen && !wide && (
        <button
          type="button"
          data-testid="presenter-tab"
          onClick={() => setPresenter(true)}
          style={{ bottom: dockH + 8 }}
          className="fixed left-3 z-[70] rounded-full bg-amber-400 px-4 py-2 text-lg font-semibold text-slate-950 shadow-lg"
        >
          Notes
        </button>
      )}
      {createPortal(
        <>
      {spotlightOn && (
        <>
          <div
            data-testid="assist-spotlight-mask"
            className="pointer-events-none fixed z-[40]"
            style={{ left: stage.left, top: spotTop, width: stage.width, height: maskHeight }}
          />
          <div
            data-testid="assist-spotlight"
            className="pointer-events-none fixed z-[40] rounded-lg border-4 border-yellow-300"
            style={{ left: rect!.left, top: rect!.top, width: rect!.width, height: rect!.height }}
          />
          {shadeBands(
            { left: stage.left, top: spotTop, right: stage.left + stage.width, bottom: spotTop + maskHeight },
            { left: rect!.left - 8, top: rect!.top - 8, right: rect!.right + 8, bottom: rect!.bottom + 8 },
          ).map((band, bandIndex) => (
            <div key={bandIndex} className="assist-shade pointer-events-none fixed z-[40]" style={band} />
          ))}
        </>
      )}
      {phase === 'act' && rect && assist !== 'off' && (
        <div data-testid="assist-layer" data-assist={assist} data-target={targetId || ''} className="pointer-events-none fixed z-[100]" style={{ top: rect.top, left: rect.left, width: rect.width, height: rect.height }}>
          {assistOn(assist, 'highlighter') && <div data-testid="assist-highlighter" className="assist-highlighter absolute inset-0" />}
          {assistOn(assist, 'blinker') && <div data-testid="assist-blinker" className="assist-blinker absolute -inset-1" />}
          <div data-testid="coach-ring" className="absolute inset-0" />
        </div>
      )}
      {phase === 'act' && rect && arrowSpot && (
        <div
          data-testid="assist-arrow"
          className="assist-arrow pointer-events-none fixed z-[101]"
          style={{
            top: arrowSpot.top,
            left: arrowSpot.left,
            ['--assist-rotate' as string]: arrowSpot.rotate,
            ['--assist-dx' as string]: arrowSpot.dx,
            ['--assist-dy' as string]: arrowSpot.dy,
          }}
        >
          <svg viewBox="0 0 72 72" aria-hidden="true">
            <path d="M8 28h34L32 14l10 22L32 58l10-14H8z" fill="#fde047" stroke="#22d3ee" strokeWidth="4" />
          </svg>
        </div>
      )}
      <AssistExtras
        show={phase === 'act' && assist !== 'off'}
        features={features}
        rect={rect}
        targetId={targetId}
        stepIndex={index}
        stepTotal={STEPS.length}
        stepId={step.id}
        plain={step.plain}
        dismissed={guideClicked}
        onVoiceNotice={onVoiceNotice}
      />
      {ripple && features.feedback && (
        <>
          <div key={`rip-${ripple.id}`} data-testid="assist-ripple" className="assist-ripple pointer-events-none fixed z-[120]" style={{ left: ripple.x, top: ripple.y }} />
          <div key={`tick-${ripple.id}`} data-testid="assist-tick" className="assist-tick pointer-events-none fixed z-[121]" style={{ left: ripple.x, top: ripple.y }}>✓</div>
        </>
      )}
      {wrongToast > 0 && features.feedback && (
        <div data-testid="assist-wrong-toast" className="pointer-events-none fixed right-3 z-[122] max-w-sm rounded-lg bg-amber-300 px-4 py-3 text-xl font-bold text-slate-950 shadow-2xl" style={{ bottom: 'calc(var(--guide-dock-h, 140px) + 12px)' }}>
          Not this one - look for the arrow
        </div>
      )}
      <div
        ref={bottomBarRef}
        data-testid="guide-dock"
        className="fixed bottom-0 z-[80] text-slate-50"
        style={{ left: stage.width ? stage.left : 0, width: stage.width || '100%' }}
      >
        {assist !== 'off' && !guideHidden && (
          <div
            ref={dockRef}
            data-testid="coach-callout"
            data-assist-ui
            data-explain={explain}
            data-expanded={expanded}
            data-phase={phase}
            className="border-t-2 border-amber-300 bg-slate-950 text-amber-50 shadow-[0_-6px_18px_rgba(0,0,0,0.5)]"
          >
            {(expanded || infoOpen) && !ebsHint && (
              <div ref={detailsRef} style={{ maxHeight: detailsMax ?? undefined }} className="max-h-[38vh] overflow-y-auto border-b border-amber-300/40 px-4 py-2">
                {expanded && (
                  <>
                    <p data-testid="coach-will" className="text-lg leading-snug text-slate-100">
                      <span className="font-semibold text-amber-300">What will happen. </span>
                      {explain === 'full' ? step.preview.full : step.preview.short}
                    </p>
                    <p data-testid="coach-ca" className="mt-1 text-lg leading-snug text-sky-200">
                      <span className="font-semibold text-sky-300">CA point. </span>
                      {step.preview.ca}
                    </p>
                  </>
                )}
                {infoOpen && (
                  <div data-testid="coach-info-panel" className="mt-2 space-y-1 border-t border-amber-300/50 pt-2 text-lg leading-snug text-slate-100">
                    <p><strong className="text-amber-300">What you did. </strong>{step.bubble.did}</p>
                    <p><strong className="text-amber-300">Why a business does it. </strong>{step.bubble.why}</p>
                    <p><strong className="text-amber-300">The entry. </strong>{step.bubble.entry}</p>
                    <p><strong className="text-amber-300">The CA point. </strong>{step.bubble.ca}</p>
                  </div>
                )}
              </div>
            )}
            <div className="flex items-center gap-2 px-4 py-1.5">
              <p data-testid="coach-do" className="min-w-0 flex-1 text-xl font-semibold leading-snug">
                <span className="text-amber-300">{phase === 'done' ? '✓ Done. ' : 'Do this: '}</span>
                {phase === 'done' ? 'Next step coming up' : coachCopy}
              </p>
              {!ebsHint && (
                <button
                  type="button"
                  data-testid="coach-expand"
                  aria-expanded={expanded}
                  aria-label={expanded ? 'Hide what will happen' : 'Show what will happen and the CA point'}
                  title={expanded ? 'Hide what will happen' : 'What will happen + CA point'}
                  onClick={() => setExpanded(!expanded)}
                  className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border-2 border-amber-300 text-amber-300"
                >
                  <ChevronDown className={`h-5 w-5 transition-transform ${expanded ? '' : 'rotate-180'}`} />
                </button>
              )}
              {!ebsHint && (
                <button
                  type="button"
                  data-testid="coach-info"
                  aria-expanded={infoOpen}
                  aria-label="Full explanation: what you did, why, the entry, the CA point"
                  title="Full explanation"
                  onClick={() => setInfoOpen((v) => !v)}
                  className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border-2 border-amber-300 ${infoOpen ? 'bg-amber-300 text-slate-950' : 'text-amber-300'}`}
                >
                  <Info className="h-5 w-5" />
                </button>
              )}
              <button
                type="button"
                data-testid="coach-hide"
                aria-label="Hide the guide bar (press H)"
                title="Hide the guide bar (press H)"
                onClick={() => setGuideHidden(true)}
                className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border-2 border-slate-400 text-slate-200"
              >
                <EyeOff className="h-5 w-5" />
              </button>
            </div>
          </div>
        )}
        {assist !== 'off' && guideHidden && (
          <button
            type="button"
            data-testid="coach-hidden-pill"
            data-assist-ui
            onClick={() => setGuideHidden(false)}
            className="absolute bottom-full right-3 mb-1 inline-flex items-center gap-1.5 rounded-full border border-amber-300 bg-slate-950 px-3 py-1 text-base font-semibold text-amber-200 shadow-lg"
          >
            <Eye className="h-4 w-4" /> Guide hidden — press H
          </button>
        )}
        <div
          data-testid="guide-bar"
          className="flex items-center justify-between gap-3 border-t border-sky-700 bg-slate-950 px-4 py-3 text-slate-50"
        >
        <button
          type="button"
          onClick={() => goTo(index - 1)}
          disabled={index === 0}
          className="inline-flex items-center gap-2 rounded-md bg-slate-200 px-4 py-3 text-lg font-semibold text-slate-950 disabled:opacity-40"
        >
          <ChevronLeft className="h-6 w-6" /> Previous
        </button>
        <div className="hidden text-center text-base text-slate-300 sm:block">
          {finished ? <span data-testid="class-complete" className="text-lg font-semibold text-emerald-300">Class complete. The four labs are done.</span> : LAB_META.find((m) => m.id === step.moduleId)?.label}
        </div>
        <button
          type="button"
          data-coach="guide-next"
          onClick={() => {
            if (advanceTimer.current != null) {
              window.clearTimeout(advanceTimer.current);
              advanceTimer.current = null;
            }
            if (step.completeOn === 'next') emitGuide('next');
            advanceRef.current();
          }}
          disabled={finished}
          className="inline-flex items-center gap-2 rounded-md bg-amber-400 px-4 py-3 text-lg font-semibold text-slate-950 disabled:opacity-40"
        >
          {index >= STEPS.length - 1 ? 'Finish' : 'Next'} <ChevronRight className="h-6 w-6" />
        </button>
      </div>
      </div>
        </>,
        document.body,
      )}
    </GuideCtx.Provider>
  );
};
