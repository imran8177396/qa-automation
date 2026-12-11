import type { ExplorationAction } from './types';

/** Keep the failing step and drop earlier observe-only steps. */
export function shrinkToFailingPrefix(actions: ExplorationAction[], failedIndex: number): ExplorationAction[] {
  if (actions.length === 0) return [];
  const index = Math.max(0, Math.min(failedIndex, actions.length - 1));
  const prefix = actions.slice(0, index + 1);
  const last = prefix[prefix.length - 1];
  const kept = prefix.slice(0, -1).filter((step) => step.kind !== 'observe');
  return [...kept, last].map((step, i) => ({ ...step, index: i }));
}

/**
 * Drop earlier steps while `stillFails` stays true.
 * Does not replay a browser; the caller supplies the oracle.
 */
export function shrinkWhile(
  actions: ExplorationAction[],
  stillFails: (sequence: ExplorationAction[]) => boolean
): ExplorationAction[] {
  if (actions.length <= 1 || !stillFails(actions)) return actions.map((step, i) => ({ ...step, index: i }));
  let current = actions.map((step) => ({ ...step }));
  let changed = true;
  while (changed && current.length > 1) {
    changed = false;
    for (let i = 0; i < current.length - 1; i += 1) {
      const next = current.filter((_, idx) => idx !== i);
      if (stillFails(next)) {
        current = next;
        changed = true;
        break;
      }
    }
  }
  return current.map((step, i) => ({ ...step, index: i }));
}
