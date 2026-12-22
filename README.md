# lull-hidelist

Remote hide lists for the Lull browser extension, served from GitHub Pages at
`https://aerdemcagatay.github.io/lull-hidelist/v1/<site>.json` (`instagram`, `x`, `youtube`).

Every push to `main` is validated first (same rules the extension applies, plus a
Chromium `CSS.supports` check on each hide and note selector). If validation fails,
nothing deploys.

## Ship a fix

1. Edit `v1/instagram.json`, `v1/x.json` or `v1/youtube.json`.
2. Bump `version` and `updated`. The version must be higher than the live one AND higher
   than the version bundled in the latest extension release (`hidelist/<site>.json` in
   lull); clients ignore a remote list that is not newer than their bundled copy. The
   validator only checks the live version.
3. `npm ci && npx playwright install chromium && npm test && node scripts/validate.ts`
   (`--offline` skips the live version check).
4. Push to `main`.

## Mobile lists

`ios/v1/<site>.json` are the lists for Lull on iPhone, served at
`https://aerdemcagatay.github.io/lull-hidelist/ios/v1/<site>.json`. Same format and ship/rollback
steps as above (own `version`, checked against the live `ios/v1` file). They are validated with
WebKit (`CSS.supports` in Playwright `webkit`, so run `npx playwright install chromium webkit`),
and regexes in `deny`/`allow` must also compile in Apple's ICU engine: a literal `{` (escape it as
`\{`) and `[^]` are rejected. The app bundles the same files.

## Roll back

Republish the old content with a HIGHER `version`. Clients ignore any version that is not
higher than what they hold, and the validator rejects it too, so reverting the version
number does not work.

## Setup

In the repo settings, set Pages source to "GitHub Actions" (never "Deploy from branch").
The workflow publishes only `v1/*.json`, `ios/v1/*.json` and root `*.html`.

`scripts/hidelist-validate.ts` and `scripts/safety.ts` are copies from the lull repo; do not
edit them here.
