import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { checkList, cssSelectors, firstUnsupported, icuFailure } from './validate.ts';

const root = fileURLToPath(new URL('..', import.meta.url));
const load = (site: string) => JSON.parse(readFileSync(`${root}v1/${site}.json`, 'utf8'));

test('committed files pass against version 0', () => {
  assert.equal(checkList(load('instagram'), 'instagram', 0), null);
  assert.equal(checkList(load('x'), 'x', 0), null);
  assert.equal(checkList(load('youtube'), 'youtube', 0), null);
});

test('the lists carry the new fields', () => {
  const ig = load('instagram');
  assert.ok(ig.self && Array.isArray(ig.allow));
  assert.ok(cssSelectors(ig).includes(ig.self));
  assert.ok(load('youtube').groups.comments.length > 0);
  assert.ok(cssSelectors(load('youtube')).includes(load('youtube').groups.comments[0]));
});

test('a custom-element selector fails in x.json and passes in youtube.json', () => {
  assert.equal(checkList({ ...load('x'), hide: ['ytd-shorts'] }, 'x', 0), 'selector');
  assert.equal(checkList({ ...load('youtube'), hide: ['ytd-shorts'] }, 'youtube', 0), null);
});

test('unbalanced brackets and unpaired quotes fail the selector rule', () => {
  for (const s of ['a.x) or selector(b.y', 'a.x:has(b', "a.x[href='y", 'a.x[href="y'])
    assert.equal(checkList({ ...load('x'), hide: [s] }, 'x', 0), 'selector', s);
});

test('a selector whose target is only a pseudo-class fails (it would match html/body)', () => {
  for (const s of [':not(.zz)', ':has(.x)', ':where(:not(#a))', ':scope', '.a :not(.b)'])
    assert.equal(checkList({ ...load('x'), hide: [s] }, 'x', 0), 'selector', s);
  for (const s of ['.a:not(.b)', 'div.x', "form:has(textarea[aria-label='x'])"])
    assert.equal(checkList({ ...load('x'), hide: [s] }, 'x', 0), null, s);
});

test('a non-empty allow fails in x.json and youtube.json', () => {
  assert.notEqual(checkList({ ...load('x'), allow: ['^/a/$'] }, 'x', 0), null);
  assert.notEqual(checkList({ ...load('youtube'), allow: ['^/a/$'] }, 'youtube', 0), null);
});

test('a file with a lower or equal version fails', () => {
  const x = load('x');
  assert.equal(checkList(x, 'x', x.version), 'version-not-higher');
  assert.equal(checkList(x, 'x', x.version + 5), 'version-not-higher');
});

test('content identical to the live list passes; changed content still needs a higher version', () => {
  const x = load('x');
  const live = structuredClone(x);
  assert.equal(checkList(x, 'x', x.version, live), null);
  assert.equal(checkList({ ...x, hide: [...x.hide, '.extra'] }, 'x', x.version, live), 'version-not-higher');
  assert.equal(checkList({ ...x, hide: ['body'] }, 'x', x.version, { ...x, hide: ['body'] }), 'selector');
});

test('a file hiding body fails', () => {
  const x = { ...load('x'), hide: ['body'] };
  assert.equal(checkList(x, 'x', 0), 'selector');
});

test('a deny pattern matching a safety path fails', () => {
  const x = { ...load('x'), deny: ['^/messages/'] };
  assert.equal(checkList(x, 'x', 0), 'safety');
});

test('CLI --offline passes on the committed files', () => {
  const r = spawnSync(process.execPath, ['scripts/validate.ts', '--offline'], { cwd: root, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
});

test('copied validator files differ from lull only by header and import', { timeout: 20000 }, (t) => {
  const lull = new URL('../../lull/utils/', import.meta.url);
  if (!existsSync(new URL('safety.ts', lull))) return t.skip('../lull not present');
  const norm = (s: string) => s.split('\n').slice(1).join('\n').replace("from './safety.ts'", "from './safety'");
  for (const [mine, theirs] of [['hidelist-validate.ts', 'hidelist-validate.ts'], ['safety.ts', 'safety.ts']]) {
    const copy = readFileSync(new URL(mine, import.meta.url), 'utf8');
    assert.match(copy.split('\n')[0], /^\/\/ copied from lull@[0-9a-f]{7,}$/);
    assert.equal(norm(copy), readFileSync(new URL(theirs, lull), 'utf8'), mine);
  }
});

test('the CSS check covers note selectors as the extension uses them (::before)', { timeout: 30000 }, async () => {
  const list = { hide: ['a.ok'], notes: { 'a:not-a-real-pseudo': 'Hi' } };
  assert.deepEqual(cssSelectors(list), ['a.ok', 'a:not-a-real-pseudo::before']);
  assert.deepEqual(cssSelectors({ hide: ['a.ok'] }), ['a.ok']);
  assert.equal(await firstUnsupported(cssSelectors(list)), 1);
  assert.equal(await firstUnsupported(cssSelectors(load('x'))), -1);
  assert.equal(await firstUnsupported(cssSelectors(load('youtube'))), -1);
});

test('the CSS check also covers comment groups and the self selector', () => {
  const list = { hide: ['a.h'], groups: { comments: ['a.c'] }, self: 'a.s' };
  assert.deepEqual(cssSelectors(list), ['a.h', 'a.c', 'a.s']);
});

const loadIos = (site: string) => JSON.parse(readFileSync(`${root}ios/v1/${site}.json`, 'utf8'));

test('validates ios lists with webkit', { timeout: 60000 }, async () => {
  for (const site of ['instagram', 'x', 'youtube'] as const) {
    const list = loadIos(site);
    assert.equal(checkList(list, site, 0), null, site);
    assert.equal(icuFailure(list), null, site);
    assert.equal(await firstUnsupported(cssSelectors(list), 'webkit'), -1, site);
  }
  const bad = { hide: ['a.ok', 'a:not-a-real-pseudo'] };
  assert.equal(await firstUnsupported(cssSelectors(bad), 'webkit'), 1);
});

test('ios regexes ICU rejects are refused: literal { and [^]', () => {
  const x = loadIos('x');
  assert.equal(icuFailure({ ...x, deny: ['^/a{'] }), 'icu-regex');
  assert.equal(icuFailure({ ...x, deny: ['^/a[^]b'] }), 'icu-regex');
  assert.equal(icuFailure({ ...x, deny: ['^/a{2}$', '^/a{1,3}', '^/a\\{', '^/[{]'] }), null);
});

test('CLI --offline also validates ios/v1', () => {
  const r = spawnSync(process.execPath, ['scripts/validate.ts', '--offline'], { cwd: root, encoding: 'utf8' });
  assert.match(r.stdout, /ok ios\/x/);
});
