import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';

import type { NotificationListProps } from './notification-list';

type Reason = 'hover' | 'focus' | 'pin' | 'page';

export function useStackPause(store: NotificationListProps['notifications']) {
  const [pinned, setPinned] = useState(false);
  const currentStore = useRef(store);
  const readable = store.notifications;

  useLayoutEffect(() => {
    currentStore.current = store;
  }, [store]);

  const pauses = useMemo(() => {
    const reasons = new Set<Reason>();
    let release: (() => void) | undefined;

    const acquire = (): (() => void) => {
      const source = currentStore.current;
      if (source.pauseAll != null) {
        return source.pauseAll();
      }
      if (readable.pauseAll != null) {
        return readable.pauseAll();
      }
      // Older custom stores only expose per-notification pauses.
      const owned = new Set<number>();
      const pause = (): void => {
        readable.get().forEach(({ id, autoHide, countdown }) => {
          const alreadyPaused = countdown == null ? owned.has(id) : countdown.startedAt == null;
          if (!autoHide || alreadyPaused) {
            return;
          }
          owned.add(id);
          source.pause(id);
        });
      };
      const unlisten = readable.listen(pause);
      pause();
      return () => {
        unlisten();
        owned.forEach((id) => source.resume(id));
      };
    };

    return {
      set: (reason: Reason, active: boolean): void => {
        if (active) {
          reasons.add(reason);
          release ??= acquire();
        } else {
          reasons.delete(reason);
          if (reasons.size === 0) {
            const resume = release;
            release = undefined;
            resume?.();
          }
        }
      },
      clear(): void {
        reasons.clear();
        const resume = release;
        release = undefined;
        resume?.();
      },
    };
  }, [readable]);

  useLayoutEffect(() => {
    setPinned(false);
    return () => pauses.clear();
  }, [pauses]);

  const reset = useCallback((): void => {
    pauses.set('pin', false);
    setPinned(false);
  }, [pauses]);

  return {
    pinned,
    setPause: pauses.set,
    togglePin: (): void => {
      pauses.set('pin', !pinned);
      setPinned(!pinned);
    },
    reset,
  };
}
