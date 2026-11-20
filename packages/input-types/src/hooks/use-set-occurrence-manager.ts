import { useCallback, useMemo, useState } from 'react';

import type { PropertySet } from '../data';
import {
  SetOccurrenceManager,
  type SetOccurrenceManagerState,
} from '../descriptor/set-occurrence-manager';
import type { Occurrences } from '../schema';

export type UseSetOccurrenceManagerResult = {
  state: SetOccurrenceManagerState;
  add: () => { id: string } | undefined;
  remove: (index: number) => boolean;
  move: (fromIndex: number, toIndex: number) => boolean;
};

/** Does not seed: the caller keeps the array at the minimum. */
export function useSetOccurrenceManager(
  occurrences: Occurrences,
  propertySets: PropertySet[],
): UseSetOccurrenceManagerResult {
  const manager = useMemo(() => new SetOccurrenceManager(occurrences, propertySets), [occurrences]);
  const [, setTick] = useState(0);

  // Validation must see the new count in this commit, before an edit can announce stale errors.
  useMemo(() => manager.syncPropertySets(propertySets), [manager, propertySets]);

  const add = useCallback((): { id: string } | undefined => {
    const result = manager.add();
    if (result !== undefined) setTick((tick) => tick + 1);
    return result;
  }, [manager]);

  const remove = useCallback(
    (index: number): boolean => {
      const removed = manager.remove(index);
      if (removed) setTick((tick) => tick + 1);
      return removed;
    },
    [manager],
  );

  const move = useCallback(
    (fromIndex: number, toIndex: number): boolean => {
      const moved = manager.move(fromIndex, toIndex);
      if (moved) setTick((tick) => tick + 1);
      return moved;
    },
    [manager],
  );

  return { state: manager.getState(), add, remove, move };
}
