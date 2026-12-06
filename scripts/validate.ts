import { readFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { chromium } from '@playwright/test';
import { hideListFailure } from './hidelist-validate.ts';

const SITES = ['instagram', 'x', 'youtube'] as const;
type Site = (typeof SITES)[number];
const LIVE = 'https://aerdemcagatay.github.io/lull-hidelist/v1';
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
export async function liveList(site: Site): Promise<{ version: number; raw: unknown } | null> {
  const res = await fetch(`${LIVE}/${site}.json`, { signal: AbortSignal.timeout(15000) });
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

/** Index of the first selector Chromium cannot parse, or -1. */
export async function firstUnsupported(selectors: string[]): Promise<number> {
  const browser = await chromium.launch();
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

async function main(offline: boolean): Promise<number> {
  let failed = false;
  // youtube.json is published in the next commit; until then it is not validated.
  for (const site of SITES.slice(0, 2)) {
    const raw = JSON.parse(readFileSync(new URL(`../v1/${site}.json`, import.meta.url), 'utf8'));
    const live = offline ? null : await liveList(site);
    const rule =
      checkList(raw, site, live?.version ?? 0, live?.raw) ??
      ((await firstUnsupported(cssSelectors(raw))) >= 0 ? 'css-unsupported' : null);
    if (rule) {
      console.error(`FAIL ${site}: ${rule}`);
      failed = true;
    } else console.log(`ok ${site}`);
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
