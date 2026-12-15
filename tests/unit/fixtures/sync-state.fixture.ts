/**
 * FABRICATED FIXTURES for unit tests of the sync comparison and stale checks.
 * None of this data comes from Azure DevOps; IDs 1001-1006 and all text are invented.
 */
import { contentOf, hashContent, type HashedContent } from '../../../utils/content-hash';
import type { CaseState, FetchedCase, SuiteState } from '../../../utils/sync';

export function content(title: string, steps: [string, string][], extra: Partial<HashedContent> = {}): HashedContent {
  return {
    ...contentOf({
      title,
      priority: '2',
      sections: { prerequisites: 'Fabricated prerequisite', testData: 'Fabricated data', other: [] },
      steps: steps.map(([action, expected]) => ({ action, expected })),
    }),
    ...extra,
  };
}

export function fetched(id: number, rev: number, c: HashedContent, hasSharedSteps = false): FetchedCase {
  return { id, rev, changedDate: `2026-01-0${rev}T00:00:00Z`, title: c.title, contentHash: hashContent(c), content: c, hasSharedSteps };
}

export function saved(id: number, rev: number, c: HashedContent, extra: Partial<CaseState> = {}): CaseState {
  return {
    rev,
    lastSeenRev: rev,
    changedDate: `2026-01-0${rev}T00:00:00Z`,
    contentHash: hashContent(c),
    title: c.title,
    fetchedAt: '2026-01-01T00:00:00Z',
    content: c,
    hasSharedSteps: false,
    removedAt: null,
    ...extra,
  };
}

export const A = content('Fabricated case A', [['Open page', 'Page opens'], ['Click Save', 'Saved']]);
export const B = content('Fabricated case B', [['Open form', 'Form opens']]);
export const B_CHANGED = content('Fabricated case B', [['Open form', 'Form opens with all fields']]);
export const C = content('Fabricated case C', [['Do C', 'C done']]);
export const D = content('Fabricated case D', [['Do D', 'D done']]);

/** Saved state: A, B, C, D active; 1005 previously removed. */
export function baseState(): SuiteState {
  return {
    plan: 1,
    suite: 2,
    hashVersion: 1,
    updatedAt: '2026-01-01T00:00:00Z',
    cases: {
      '1001': saved(1001, 3, A),
      '1002': saved(1002, 4, B),
      '1003': saved(1003, 5, C),
      '1004': saved(1004, 2, D),
      '1005': saved(1005, 1, content('Fabricated case E', [['Do E', 'E done']]), { removedAt: '2026-01-02T00:00:00Z' }),
    },
  };
}
