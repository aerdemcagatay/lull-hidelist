import { readFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { chromium, webkit } from '@playwright/test';
import { hideListFailure } from './hidelist-validate.ts';

const SITES = ['instagram', 'x', 'youtube'] as const;
type Site = (typeof SITES)[number];
const LIVE = 'https://aerdemcagatay.github.io/lull-hidelist';
// Any real extension is older than this, so minExtensionVersion only has to be well formed.
const ANY_EXTENSION = '9999.0.0';

/**
 * Failed rule name or null. Names only: never echo file content.
 * A list deep-equal to the live one passes the version rule (html-only pushes, workflow re-runs);
 * every other rule still applies.
 */
export function checkList(raw: unknown, site: Site, liveVersion: number, live?: unknown): string | null {
  const unchanged = live !== undefined && isDeepStrictEqual(raw, live);
  return hideListFailure(raw, site, unchanged ? 0 : liveVersion, ANY_EXTENSION);
}

/** Live list, or null on 404 (never published). Anything else unreadable fails: no deploy on uncertainty. */
export async function liveList(site: Site, dir = 'v1'): Promise<{ version: number; raw: unknown } | null> {
  const res = await fetch(`${LIVE}/${dir}/${site}.json`, { signal: AbortSignal.timeout(15000) });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`live fetch status ${res.status}`);
  const raw = await res.json();
  const v = (raw as { version?: unknown }).version;
  if (typeof v !== 'number' || !Number.isInteger(v) || v < 0) throw new Error('live version unreadable');
  return { version: v, raw };
}

/** Every selector the extension feeds to CSS: hide rules, note keys as `::before`, comment groups and `self`. */
export function cssSelectors(list: {
  hide: string[];
  notes?: Record<string, string>;
  groups?: { comments?: string[] };
  self?: string;
}): string[] {
  return [
    ...list.hide,
    ...Object.keys(list.notes ?? {}).map((s) => `${s}::before`),
    ...(list.groups?.comments ?? []),
    ...(list.self === undefined ? [] : [list.self]),
  ];
}

/** Index of the first selector the engine cannot parse, or -1. Chromium for Chrome lists, WebKit for iPhone lists. */
export async function firstUnsupported(selectors: string[], engine: 'chromium' | 'webkit' = 'chromium'): Promise<number> {
  const browser = await (engine === 'webkit' ? webkit : chromium).launch();
  try {
    const page = await browser.newPage();
    return await page.evaluate(
      (list) => list.findIndex((s) => !CSS.supports(`selector(${s})`)),
      selectors,
    );
  } finally {
    await browser.close();
  }
}

/**
 * Rule name or null. The iPhone app compiles regexes with Apple's ICU engine, which rejects
 * a literal `{` (not a quantifier) and `[^]`, both fine in JS.
 */
export function icuFailure(list: { deny?: string[]; allow?: string[] }): string | null {
  for (const p of [...(list.deny ?? []), ...(list.allow ?? [])]) {
    let inClass = false;
    for (let i = 0; i < p.length; i++) {
      const c = p[i];
      if (c === '\\') i++;
      else if (inClass) inClass = c !== ']';
      else if (c === '[') {
        if (p.startsWith('[^]', i)) return 'icu-regex';
        inClass = true;
      } else if (c === '{' && !/^\{\d+(,\d*)?\}/.test(p.slice(i))) return 'icu-regex';
    }
  }
  return null;
}

async function main(offline: boolean): Promise<number> {
  let failed = false;
  for (const [dir, engine] of [['v1', 'chromium'], ['ios/v1', 'webkit']] as const) {
    for (const site of SITES) {
      const label = dir === 'v1' ? site : `ios/${site}`;
      const raw = JSON.parse(readFileSync(new URL(`../${dir}/${site}.json`, import.meta.url), 'utf8'));
      const live = offline ? null : await liveList(site, dir);
      const rule =
        checkList(raw, site, live?.version ?? 0, live?.raw) ??
        (dir === 'ios/v1' ? icuFailure(raw) : null) ??
        ((await firstUnsupported(cssSelectors(raw), engine)) >= 0 ? 'css-unsupported' : null);
      if (rule) {
        console.error(`FAIL ${label}: ${rule}`);
        failed = true;
      } else console.log(`ok ${label}`);
    }
  }
  return failed ? 1 : 0;
}

if (import.meta.main) {
  main(process.argv.includes('--offline')).then(
    (code) => process.exit(code),
    (e: Error) => {
      console.error(`FAIL validate: ${e.message}`);
      process.exit(1);
    },
  );
}
