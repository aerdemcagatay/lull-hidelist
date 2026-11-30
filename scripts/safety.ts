// copied from lull@8071b58
// No imports: this file is copied verbatim to another repo.
type SiteName = 'instagram' | 'x';

export const SAFETY_PATHS: Record<SiteName, string[]> = {
  instagram: ['^/direct/', '^/accounts/(?!activity/)', '^/challenge/'],
  x: [
    '^/i/flow/',
    '^/i/jf/',
    '^/messages/',
    '^/i/chat/',
    '^/settings/',
    '^/account/',
    '^/login/',
    '^/logout/',
    '^/i/oauth2/',
    '^/oauth/',
  ],
};

/** Paths no remote deny pattern may match; used by the hide list validator. */
export const SAFETY_SAMPLES: Record<SiteName, string[]> = {
  instagram: [
    '/direct/inbox/',
    '/direct/t/1/',
    '/accounts/login/',
    '/accounts/edit/',
    '/challenge/x/',
  ],
  x: [
    '/messages/',
    '/i/chat/',
    '/i/flow/login/',
    '/settings/account/',
    '/login/',
    '/i/oauth2/authorize/',
    '/oauth/authorize/',
  ],
};

const DM_PATHS: Record<SiteName, string[]> = {
  instagram: ['^/direct/'],
  x: ['^/messages/', '^/i/chat/'],
};

function anyMatch(patterns: string[], path: string): boolean {
  return patterns.some((p) => new RegExp(p, 'i').test(path));
}

/** Login, DMs and settings must always load, whatever a remote deny list says. `path` is normalized. */
export function isSafePath(site: SiteName, path: string): boolean {
  return anyMatch(SAFETY_PATHS[site], path);
}

export function isDmPath(site: SiteName, path: string): boolean {
  return anyMatch(DM_PATHS[site], path);
}
