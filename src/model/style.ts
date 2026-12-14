// How a sheet is laid out and shown, in three layers: the shipped defaults (`DEFAULT_STYLE`), the user's
// defaults (Save as Defaults, kept in the browser) and the sheet's own values (kept in the link). The last two
// are overrides: only the values set there, so everything else follows the layer below. A port of Holst's
// SheetStyle.swift, without the font choice: ChordSheet always draws in Petaluma Script.

export type SheetPaper = 'automatic' | 'a4' | 'letter';
export type SheetOrientation = 'portrait' | 'landscape';
export type SheetFontSize = 'small' | 'medium' | 'large' | 'extraLarge';
export type SheetRowGap = 'small' | 'medium' | 'large';
/** The page margins: Normal, or Compact for narrower ones. */
export type SheetDensity = 'normal' | 'compact';
export type SheetFitToPage = 'off' | 'to90' | 'to85' | 'to80' | 'to75' | 'to70';
export type SheetMajorSeventh = 'maj7' | 'delta' | 'capitalM';
export type SheetMinor = 'm' | 'mi' | 'minus';
export type SheetChordsAs = 'letters' | 'roman';

export interface SheetStyle {
  paper: SheetPaper;
  orientation: SheetOrientation;
  fontSize: SheetFontSize;
  rowGap: SheetRowGap;
  /** How far a sheet that just misses one page may shrink to fit on it. */
  fitToOnePage: SheetFitToPage;
  showsTitle: boolean;
  showsArtist: boolean;
  showsNotes: boolean;
  /** Numbers print only on sheets of two pages or more. */
  pageNumbers: boolean;
  layout: SheetDensity;
  majorSeventh: SheetMajorSeventh;
  minor: SheetMinor;
  chordsAs: SheetChordsAs;
}

export type SheetSetting = keyof SheetStyle;
export type SheetStyleOverrides = Partial<SheetStyle>;

export const DEFAULT_STYLE: SheetStyle = {
  paper: 'automatic',
  orientation: 'portrait',
  fontSize: 'medium',
  rowGap: 'medium',
  fitToOnePage: 'to85',
  showsTitle: true,
  showsArtist: true,
  showsNotes: true,
  pageNumbers: true,
  layout: 'normal',
  majorSeventh: 'maj7',
  minor: 'm',
  chordsAs: 'letters',
};

/** The options of each setting, in menu order, with their names. */
export const SETTING_OPTIONS: { [K in SheetSetting]: { value: SheetStyle[K]; label: string }[] } = {
  paper: [
    { value: 'automatic', label: 'Automatic' },
    { value: 'a4', label: 'A4' },
    { value: 'letter', label: 'Letter' },
  ],
  orientation: [
    { value: 'portrait', label: 'Portrait' },
    { value: 'landscape', label: 'Landscape' },
  ],
  fontSize: [
    { value: 'small', label: 'Small' },
    { value: 'medium', label: 'Medium' },
    { value: 'large', label: 'Large' },
    { value: 'extraLarge', label: 'Extra Large' },
  ],
  rowGap: [
    { value: 'small', label: 'Small' },
    { value: 'medium', label: 'Medium' },
    { value: 'large', label: 'Large' },
  ],
  fitToOnePage: [
    { value: 'off', label: 'Off' },
    { value: 'to90', label: 'Down to 90%' },
    { value: 'to85', label: 'Down to 85%' },
    { value: 'to80', label: 'Down to 80%' },
    { value: 'to75', label: 'Down to 75%' },
    { value: 'to70', label: 'Down to 70%' },
  ],
  showsTitle: [
    { value: true, label: 'On' },
    { value: false, label: 'Off' },
  ],
  showsArtist: [
    { value: true, label: 'On' },
    { value: false, label: 'Off' },
  ],
  showsNotes: [
    { value: true, label: 'On' },
    { value: false, label: 'Off' },
  ],
  pageNumbers: [
    { value: true, label: 'On' },
    { value: false, label: 'Off' },
  ],
  layout: [
    { value: 'normal', label: 'Normal' },
    { value: 'compact', label: 'Compact' },
  ],
  majorSeventh: [
    { value: 'maj7', label: 'Cmaj7' },
    { value: 'delta', label: 'CΔ7' },
    { value: 'capitalM', label: 'CM7' },
  ],
  minor: [
    { value: 'm', label: 'Cm' },
    { value: 'mi', label: 'Cmi' },
    { value: 'minus', label: 'C−' },
  ],
  chordsAs: [
    { value: 'letters', label: 'Letters' },
    { value: 'roman', label: 'Roman' },
  ],
};

/** The setting's name in a sentence, as Save as Defaults lists it. */
export const SETTING_NAMES: Record<SheetSetting, string> = {
  paper: 'Paper',
  orientation: 'Orientation',
  fontSize: 'Font size',
  rowGap: 'Row gap',
  fitToOnePage: 'Fit to 1 page',
  showsTitle: 'Show title',
  showsArtist: 'Show artist',
  showsNotes: 'Show notes',
  pageNumbers: 'Page numbers',
  layout: 'Margins',
  majorSeventh: 'Major 7th',
  minor: 'Minor',
  chordsAs: 'Chords as',
};

export const SETTINGS = Object.keys(DEFAULT_STYLE) as SheetSetting[];

export function valueName<K extends SheetSetting>(setting: K, value: SheetStyle[K]): string {
  return SETTING_OPTIONS[setting].find((o) => o.value === value)?.label ?? String(value);
}

export function fitPercent(fit: SheetFitToPage): number {
  return { off: 100, to90: 90, to85: 85, to80: 80, to75: 75, to70: 70 }[fit];
}

export function majorSeventhSymbol(form: SheetMajorSeventh): string {
  return form === 'maj7' ? 'maj7' : form === 'delta' ? 'Δ' : 'M';
}

export function minorSymbol(form: SheetMinor): string {
  return form === 'm' ? 'm' : form === 'mi' ? 'mi' : '−';
}

/** Keeps only known settings with valid values: a value this build can't read follows the layer below. */
export function cleanOverrides(raw: unknown): SheetStyleOverrides {
  const result: SheetStyleOverrides = {};
  if (!raw || typeof raw !== 'object') return result;
  const record = raw as Record<string, unknown>;
  for (const setting of SETTINGS) {
    let value = record[setting];
    // Saved as text in links: "true" and "false" are booleans.
    if (typeof DEFAULT_STYLE[setting] === 'boolean' && typeof value === 'string') value = value === 'true' ? true : value === 'false' ? false : value;
    if (setting === 'chordsAs' && value === 'numbers') value = 'roman';
    // Page Numbers was Automatic, Always or Never in Holst: Never reads as off, any other word as on.
    if (setting === 'pageNumbers' && typeof value === 'string' && value !== 'true' && value !== 'false') value = value !== 'never';
    if ((SETTING_OPTIONS[setting] as { value: unknown }[]).some((o) => o.value === value)) {
      (result as Record<string, unknown>)[setting] = value;
    }
  }
  return result;
}

/** The shipped defaults, then the user's, then the sheet's own values. */
export function resolveStyle(defaults: SheetStyleOverrides, sheet: SheetStyleOverrides): SheetStyle {
  return { ...DEFAULT_STYLE, ...cleanOverrides(defaults), ...cleanOverrides(sheet) };
}

export function stylesEqual(a: SheetStyle, b: SheetStyle): boolean {
  return SETTINGS.every((s) => a[s] === b[s]);
}

/** Only the values of `overrides` that differ from `style`. */
export function differing(overrides: SheetStyleOverrides, style: SheetStyle): SheetStyleOverrides {
  const kept: SheetStyleOverrides = {};
  for (const s of SETTINGS) {
    const v = overrides[s];
    if (v !== undefined && v !== style[s]) (kept as Record<string, unknown>)[s] = v;
  }
  return kept;
}

/**
 * The sheet's own values with one value set. A choice that changes nothing stores nothing: a value the
 * sheet doesn't set yet stays unset when the layers below already give it. Letters with no key stores
 * nothing either.
 */
export function setOverride<K extends SheetSetting>(
  own: SheetStyleOverrides,
  defaults: SheetStyleOverrides,
  setting: K,
  value: SheetStyle[K],
  hasKey: boolean,
): SheetStyleOverrides {
  const next: SheetStyleOverrides = { ...own, [setting]: value };
  const asLetters = setting === 'chordsAs' && value === 'letters' && !hasKey;
  const changesNothing =
    own[setting] === undefined && (asLetters || stylesEqual(resolveStyle(defaults, next), resolveStyle(defaults, own)));
  return changesNothing ? own : next;
}

export function clearOverride(own: SheetStyleOverrides, setting: SheetSetting): SheetStyleOverrides {
  const next = { ...own };
  delete next[setting];
  return next;
}

/** Automatic follows the region: Letter in the US, Canada, Mexico and the Philippines, A4 elsewhere. */
export function likelyPaper(locale: string | undefined): 'a4' | 'letter' {
  const region = locale?.split(/[-_]/)[1]?.toUpperCase();
  return region && ['US', 'CA', 'MX', 'PH'].includes(region) ? 'letter' : 'a4';
}

export const TRANSPOSE_RANGE = { min: -11, max: 11 };

export function clampTranspose(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(TRANSPOSE_RANGE.min, Math.min(TRANSPOSE_RANGE.max, Math.round(value)));
}
