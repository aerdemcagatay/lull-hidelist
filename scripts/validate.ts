import { readFileSync } from 'node:fs';
import { chromium } from '@playwright/test';
import { hideListFailure } from './hidelist-validate.ts';

const SITES = ['instagram', 'x'] as const;
type Site = (typeof SITES)[number];
const LIVE = 'https://aerdemcagatay.github.io/lull-hidelist/v1';
// Any real extension is older than this, so minExtensionVersion only has to be well formed.
const ANY_EXTENSION = '9999.0.0';

/** Failed rule name or null. Names only: never echo file content. */
export function checkList(raw: unknown, site: Site, liveVersion: number): string | null {
  return hideListFailure(raw, site, liveVersion, ANY_EXTENSION);
}

/** 404 means never published (version 0). Anything else that is not a valid list fails: no deploy on uncertainty. */
export async function liveVersion(site: Site): Promise<number> {
  const res = await fetch(`${LIVE}/${site}.json`, { signal: AbortSignal.timeout(15000) });
  if (res.status === 404) return 0;
  if (!res.ok) throw new Error(`live fetch status ${res.status}`);
  const v = ((await res.json()) as { version?: unknown }).version;
  if (typeof v !== 'number' || !Number.isInteger(v) || v < 0) throw new Error('live version unreadable');
  return v;
}

/** Index of the first hide selector Chromium cannot parse, or -1. */
async function firstUnsupported(selectors: string[]): Promise<number> {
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
  for (const site of SITES) {
    const raw = JSON.parse(readFileSync(new URL(`../v1/${site}.json`, import.meta.url), 'utf8'));
    const rule =
      checkList(raw, site, offline ? 0 : await liveVersion(site)) ??
      ((await firstUnsupported(raw.hide)) >= 0 ? 'css-unsupported' : null);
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
