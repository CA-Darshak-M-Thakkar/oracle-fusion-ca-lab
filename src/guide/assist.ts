export const ASSIST_KEY = 'oracle_fusion_assist';
export const FEATURES_KEY = 'oracle_fusion_assist_features';
/** Bump when saved guide choices should be replaced by the quiet default. */
export const UI_VERSION = '2';
export const UI_VERSION_KEY = 'oracle_fusion_ui_version';

export const ASSIST_STYLES = [
  { id: 'all', label: 'All combined' },
  { id: 'arrow', label: 'Animated arrow' },
  { id: 'highlighter', label: 'Highlighter' },
  { id: 'blinker', label: 'Blinker' },
  { id: 'spotlight', label: 'Spotlight' },
  { id: 'off', label: 'Off' },
] as const;

export type AssistStyle = (typeof ASSIST_STYLES)[number]['id'];

export type AssistFeatures = {
  longArrow: boolean;
  hand: boolean;
  feedback: boolean;
  dim: boolean;
  counter: boolean;
  voice: boolean;
  magnifier: boolean;
  voiceLang: 'en' | 'gu';
};

export const VISUAL_FEATURES = ['longArrow', 'hand', 'feedback', 'dim', 'counter', 'magnifier'] as const;

export function isAssistStyle(value: string | null | undefined): value is AssistStyle {
  return ASSIST_STYLES.some((style) => style.id === value);
}

/** Old saves turned on the long arrow, hand, dim and magnifier. Version 2 is arrow + outline only. */
export function migrateAssistSettings(): void {
  try {
    if (localStorage.getItem(UI_VERSION_KEY) === UI_VERSION) return;
    localStorage.setItem(ASSIST_KEY, 'all');
    localStorage.removeItem(FEATURES_KEY);
    localStorage.setItem('oracle_fusion_settings_bar', 'hidden');
    localStorage.setItem(UI_VERSION_KEY, UI_VERSION);
  } catch {
    /* private mode */
  }
}

export function readAssist(): AssistStyle {
  migrateAssistSettings();
  try {
    const stored = localStorage.getItem(ASSIST_KEY);
    return isAssistStyle(stored) ? stored : 'all';
  } catch {
    return 'all';
  }
}

/** Extra guides stay off. All combined does not turn them on. */
export function defaultFeatures(_style: AssistStyle, prev?: Partial<AssistFeatures>): AssistFeatures {
  return {
    longArrow: false,
    hand: false,
    feedback: false,
    dim: false,
    counter: false,
    voice: false,
    magnifier: false,
    voiceLang: prev?.voiceLang === 'gu' ? 'gu' : 'en',
  };
}

/** Dark bands around a control. They stay inside the region, so they cannot cover the lesson or the note. */
export function shadeBands(
  region: { left: number; top: number; right: number; bottom: number },
  hole: { left: number; top: number; right: number; bottom: number },
): { left: number; top: number; width: number; height: number }[] {
  const top = Math.max(region.top, Math.min(hole.top, region.bottom));
  const bottom = Math.max(region.top, Math.min(hole.bottom, region.bottom));
  const left = Math.max(region.left, Math.min(hole.left, region.right));
  const right = Math.max(region.left, Math.min(hole.right, region.right));
  const width = region.right - region.left;
  const bands = [
    { left: region.left, top: region.top, width, height: top - region.top },
    { left: region.left, top: bottom, width, height: region.bottom - bottom },
    { left: region.left, top, width: left - region.left, height: bottom - top },
    { left: right, top, width: region.right - right, height: bottom - top },
  ];
  return bands.filter((band) => band.width > 1 && band.height > 1);
}

function flag(value: unknown, fallback: boolean) {
  return typeof value === 'boolean' ? value : fallback;
}

export function readFeatures(style: AssistStyle): AssistFeatures {
  migrateAssistSettings();
  const base = defaultFeatures(style);
  try {
    const raw = localStorage.getItem(FEATURES_KEY);
    if (!raw) return base;
    const parsed = JSON.parse(raw) as Partial<AssistFeatures>;
    if (!parsed || typeof parsed !== 'object') return base;
    return {
      longArrow: flag(parsed.longArrow, base.longArrow),
      hand: flag(parsed.hand, base.hand),
      feedback: flag(parsed.feedback, base.feedback),
      dim: flag(parsed.dim, base.dim),
      counter: flag(parsed.counter, base.counter),
      voice: flag(parsed.voice, false),
      magnifier: flag(parsed.magnifier, base.magnifier),
      voiceLang: parsed.voiceLang === 'gu' ? 'gu' : 'en',
    };
  } catch {
    return base;
  }
}
