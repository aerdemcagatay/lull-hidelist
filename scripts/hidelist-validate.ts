// copied from lull@20c8992
// Imports only ./safety: this file is copied verbatim to another repo.
import { SAFETY_SAMPLES } from './safety.ts';

type Site = 'instagram' | 'x' | 'youtube';
interface HideList {
  schema: 1;
  site: Site;
  version: number;
  updated: string;
  minExtensionVersion: string;
  hide: string[];
  deny: string[];
  notes?: Record<string, string>;
  self?: string;
  allow?: string[];
  groups?: { comments?: string[] };
}

const BAD_CHARS = ['{', '}', ';', '@', '/*', '<', ',', '\\'];
// A type token is rejected anywhere unless directly followed by `[` (e.g. `html[data-x] .y`).
// `.body` / `#main` are class/id names and fine. Attribute blocks are blanked first so
// `[href*=x]` is not read as `*`.
const BROAD_TOKEN =
  /(?<![\w.#-])(?:html|body|head|main|:root|ytd-app|ytm-app|ytd-page-manager)(?![\w-])(?!\[)|\*(?!\[)/;
// Residual: a deliberately broad selector like `[class]` still passes (owner-authored data).
// A hyphenated type selector such as `ytd-shorts` (YouTube custom elements).
const CUSTOM_ELEMENT = /(?<![\w.#:-])[a-z][a-z0-9]*(?:-[a-z0-9]+)+(?![\w-])/;
// Tokens inside `:not(...)`, `:nth-child(n-1)` etc. are not the element the selector targets.
function outsideParens(s: string): string {
  let prev = '';
  while (prev !== s) {
    prev = s;
    s = s.replace(/\([^()]*\)/g, '()');
  }
  return s;
}
// Unbalanced ()/[] or an unpaired quote would be auto-closed by CSS.supports but break the stylesheet.
function balanced(s: string): boolean {
  const open: string[] = [];
  let quote = '';
  for (const c of s) {
    if (quote) {
      if (c === quote) quote = '';
    } else if (c === "'" || c === '"') quote = c;
    else if (c === '(' || c === '[') open.push(c === '(' ? ')' : ']');
    else if ((c === ')' || c === ']') && open.pop() !== c) return false;
  }
  return !quote && open.length === 0;
}
export function isSafeSelector(s: string, customElements = false): boolean {
  if (BAD_CHARS.some((c) => s.includes(c)) || !balanced(s)) return false;
  const lower = s.toLowerCase().replace(/\[[^\]]*\]/g, '[]');
  const flat = outsideParens(lower);
  const specific = /[[.#]/.test(lower) || (customElements && CUSTOM_ELEMENT.test(flat));
  // A target that is only pseudo-classes (`:not(.x)`, `:has(.x)`) also matches <html> and <body>.
  const subject = /[^\s>+~]*$/.exec(flat.trim())![0]; // the last compound
  return specific && !subject.startsWith(':') && !BROAD_TOKEN.test(lower);
}

// Pages no deny pattern may match, so a broad pattern cannot blank the whole site.
const ORDINARY_SAMPLES: Record<Site, string[]> = {
  instagram: ['/p/AbC123/', '/some.user/', '/reel/XyZ/'],
  x: ['/home/', '/someuser/', '/someuser/status/123/'],
  youtube: ['/watch/', '/results/', '/feed/subscriptions/', '/@somechannel/'],
};
// Instagram pages Lull keeps closed: an allow pattern must match none of them.
const CLOSED_SAMPLES = [
  '/',
  '/reels/',
  '/reels/a/',
  '/explore/',
  '/explore/search/',
  '/explore/tags/a/',
];
// Heuristic ReDoS guard: a group containing a quantifier that is itself repeated.
const NESTED_QUANTIFIER = /\((?:[^()\\]|\\.)*[+*}](?:[^()\\]|\\.)*\)\s*[+*{]/;

function versionParts(v: string): number[] | null {
  return /^\d+(\.\d+)*$/.test(v) ? v.split('.').map(Number) : null;
}

function atMost(min: string, current: string): boolean {
  const a = versionParts(min);
  const b = versionParts(current);
  if (!a || !b) return false;
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const d = (a[i] ?? 0) - (b[i] ?? 0);
    if (d !== 0) return d < 0;
  }
  return true;
}

function strings(v: unknown, max: number): v is string[] {
  return (
    Array.isArray(v) &&
    v.length <= max &&
    v.every((s) => typeof s === 'string' && s.length >= 1 && s.length <= 300)
  );
}

const NOTE_TEXT = /^[\p{L}\p{N} .,:;'!?()-]+$/u;

function validNotes(v: unknown): boolean {
  if (v === undefined) return true;
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return false;
  const e = Object.entries(v);
  return (
    e.length <= 5 &&
    e.every(
      ([k, t]) => isSafeSelector(k) && typeof t === 'string' && t.length <= 80 && NOTE_TEXT.test(t),
    )
  );
}

function validGroups(v: unknown, customElements: boolean): boolean {
  if (v === undefined) return true;
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return false;
  const e = Object.entries(v);
  return (
    e.length <= 8 &&
    e.every(
      ([k, g]) =>
        /^[a-z]{1,20}$/.test(k) &&
        strings(g, 100) &&
        g.every((x) => isSafeSelector(x, customElements)),
    )
  );
}

function compiles(p: string): RegExp | null {
  try {
    return new RegExp(p, 'i');
  } catch {
    return null;
  }
}

/** Name of the first failed rule, or null when valid. Names only: never echo file content. */
export function hideListFailure(
  raw: unknown,
  site: Site,
  currentVersion: number,
  extensionVersion: string,
): string | null {
  if (typeof raw !== 'object' || raw === null) return 'shape';
  const r = raw as Record<string, unknown>;
  if (r.schema !== 1) return 'schema';
  if (r.site !== site) return 'site';
  const v = r.version;
  if (typeof v !== 'number' || !Number.isInteger(v) || v < 1 || v > 1_000_000)
    return 'version-invalid';
  if (v <= currentVersion) return 'version-not-higher';
  if (typeof r.minExtensionVersion !== 'string' || !atMost(r.minExtensionVersion, extensionVersion))
    return 'minExtensionVersion';
  if (typeof r.updated !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(r.updated)) return 'updated';
  if (!strings(r.hide, 200)) return 'hide';
  if (!strings(r.deny, 100)) return 'deny';
  if (!r.hide.every((x) => isSafeSelector(x, site === 'youtube'))) return 'selector';
  if (!validNotes(r.notes)) return 'notes-invalid';
  if (
    r.self !== undefined &&
    (site !== 'instagram' ||
      typeof r.self !== 'string' ||
      r.self.length > 200 ||
      !isSafeSelector(r.self))
  )
    return 'self';
  if (r.allow !== undefined && !strings(r.allow, 50)) return 'allow';
  if (r.allow?.length && site !== 'instagram') return 'allow-site';
  const allowed = (r.allow ?? []).map(compiles);
  if (allowed.some((x) => x === null)) return 'allow-regex';
  if ((r.allow as string[] | undefined)?.some((p) => NESTED_QUANTIFIER.test(p)))
    return 'allow-nested-quantifier';
  if (allowed.some((x) => CLOSED_SAMPLES.some((p) => x!.test(p)))) return 'allow-opens-closed-page';
  if (!validGroups(r.groups, site === 'youtube')) return 'groups';
  const regexes = r.deny.map(compiles);
  if (regexes.some((x) => x === null)) return 'regex';
  if (r.deny.some((p) => NESTED_QUANTIFIER.test(p))) return 'deny-nested-quantifier';
  const hits = (samples: string[]) => regexes.some((x) => samples.some((p) => x!.test(p)));
  if (hits(SAFETY_SAMPLES[site])) return 'safety';
  if (hits(ORDINARY_SAMPLES[site])) return 'deny-blocks-ordinary-page';
  return null;
}

// Copy known fields only, so unknown keys never reach the cache.
export const pick = (r: HideList): HideList => ({
  ...(r.notes === undefined ? {} : { notes: r.notes }),
  schema: r.schema,
  site: r.site,
  version: r.version,
  updated: r.updated,
  minExtensionVersion: r.minExtensionVersion,
  hide: r.hide,
  deny: r.deny,
  ...(r.self === undefined ? {} : { self: r.self }),
  ...(r.allow === undefined ? {} : { allow: r.allow }),
  ...(r.groups?.comments === undefined ? {} : { groups: { comments: r.groups.comments } }),
});

export function validateHideList(
  raw: unknown,
  site: Site,
  currentVersion: number,
  extensionVersion: string,
): HideList | null {
  return hideListFailure(raw, site, currentVersion, extensionVersion) === null
    ? pick(raw as HideList)
    : null;
}
