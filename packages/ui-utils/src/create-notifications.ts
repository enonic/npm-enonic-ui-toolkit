import type { Readable, ToastTone } from '@enonic/ui-types';

import {
  admit,
  EMPTY_STATE,
  findDuplicate,
  lifetimeFor,
  type NotificationCountdown,
  type NotificationData,
  type NotificationOptions,
  type NotificationsState,
  remove,
} from './notifications';

export type Notifications = {
  /**
   * Shows a toast and returns its dismiss. One just like it — same tone, message and owner — is
   * not shown twice: the dismiss of the one already up comes back instead, and its options stand.
   * The duplicate's own are dropped, its `onClose` with them, and the lifetime is not restarted.
   */
  notify(tone: ToastTone, message: string, options?: NotificationOptions): () => void;
  dismiss(id: number): void;
  /** Takes down everything one owner raised — a mount being revoked. */
  dismissOwned(owner: string): void;
  clear(): void;
  /** Holds one notification independently of any stack-wide pauses. */
  pause(id: number): void;
  /** Resumes with the time that was left, not a fresh lifetime. */
  resume(id: number): void;
  /** Holds current and future visible timers until the returned, idempotent release is called. */
  pauseAll(): () => void;
  /** What is on screen, in order; what is queued behind it is not shown until it is. */
  notifications: Readable<readonly NotificationData[]> & {
    /** Keeps stack pause leases available through adapters exposing only the original methods. */
    pauseAll?: Notifications['pauseAll'];
  };
};

type Timer = {
  countdown: NotificationCountdown;
  paused: boolean;
  id?: ReturnType<typeof setTimeout>;
};

/**
 * A toast stack's state: the entries on screen, the queue behind them, each entry's lifetime and
 * its pause. An application creates one, hands it to the stack component and to every host it
 * creates for a mount; the toolkit holds no instance.
 */
export function createNotifications(): Notifications {
  let state = EMPTY_STATE;
  let lastId = 0;
  const timers = new Map<number, Timer>();
  const pauses = new Set<symbol>();
  let visible: readonly NotificationData[] = [];
  const listeners = new Set<(value: readonly NotificationData[]) => void>();

  function dismiss(id: number): void {
    settle(remove(state, id));
  }

  function startTimer(id: number): void {
    const timer = timers.get(id);
    if (timer == null || timer.id != null || timer.paused || pauses.size > 0) {
      return;
    }

    if (timer.countdown.remainingMs <= 0) {
      dismiss(id);
      return;
    }

    timer.countdown = { ...timer.countdown, startedAt: Date.now() };
    timer.id = setTimeout(() => dismiss(id), timer.countdown.remainingMs);
  }

  function stopTimer(timer: Timer): void {
    const { durationMs, remainingMs, startedAt } = timer.countdown;
    if (timer.id == null || startedAt == null) {
      return;
    }
    clearTimeout(timer.id);
    timer.id = undefined;
    timer.countdown = {
      durationMs,
      remainingMs: Math.max(0, remainingMs - Math.max(0, Date.now() - startedAt)),
    };
  }

  function publish(): void {
    const next = state.visible.map((notification) => {
      const countdown = timers.get(notification.id)?.countdown;
      const previous = visible.find(({ id }) => id === notification.id);
      return previous != null && previous.countdown === countdown
        ? previous
        : countdown == null
          ? notification
          : { ...notification, countdown };
    });
    if (next.length === visible.length && next.every((item, index) => item === visible[index])) {
      return;
    }
    visible = next;

    // A reentrant listener may already have delivered a newer snapshot to everyone.
    for (const listener of listeners) {
      if (visible !== next) {
        break;
      }
      try {
        listener(next);
      } catch (cause: unknown) {
        console.error('A notifications listener failed:', cause);
      }
    }
  }

  // One pass after every change: a notification promoted out of the queue starts its lifetime
  // here, so it gets the full one rather than what was left of the one it replaced.
  function syncTimers(): void {
    const shown = new Set(state.visible.map(({ id }) => id));

    timers.forEach((timer, id) => {
      if (shown.has(id)) {
        return;
      }
      if (timer.id != null) {
        clearTimeout(timer.id);
      }
      timers.delete(id);
    });

    state.visible.forEach(({ id, autoHide, lifetimeMs }) => {
      if (!autoHide || timers.has(id)) {
        return;
      }

      timers.set(id, {
        countdown: { durationMs: lifetimeMs, remainingMs: lifetimeMs },
        paused: false,
      });
      startTimer(id);
    });
  }

  function settle(next: NotificationsState): void {
    const previous = state;
    state = next;
    syncTimers();

    publish();

    const kept = new Set([...next.visible, ...next.queued].map(({ id }) => id));
    [...previous.visible, ...previous.queued]
      .filter(({ id }) => !kept.has(id))
      .forEach(({ id, onClose }) => {
        try {
          onClose?.();
        } catch (cause: unknown) {
          console.error(`The onClose of notification ${id} failed:`, cause);
        }
      });
  }

  function pauseAll(): () => void {
    const reason = Symbol();
    pauses.add(reason);
    timers.forEach(stopTimer);
    publish();
    return () => {
      if (!pauses.delete(reason) || pauses.size > 0) {
        return;
      }
      [...timers.keys()].forEach(startTimer);
      publish();
    };
  }

  return {
    notify(tone, message, options = {}) {
      const { autoHide = true, lifetimeMs, actions = [], owner, onClose } = options;

      const duplicate = findDuplicate(state, { tone, message, owner });
      if (duplicate != null) {
        return () => dismiss(duplicate.id);
      }

      lastId += 1;
      const notification: NotificationData = {
        id: lastId,
        tone,
        message,
        autoHide,
        lifetimeMs: lifetimeFor(tone, lifetimeMs),
        actions,
        owner,
        onClose,
      };

      settle(admit(state, notification));

      return () => dismiss(notification.id);
    },

    dismiss,

    dismissOwned(owner) {
      [...state.visible, ...state.queued]
        .filter((notification) => notification.owner === owner)
        .forEach(({ id }) => dismiss(id));
    },

    clear() {
      settle(EMPTY_STATE);
    },

    pause(id) {
      const timer = timers.get(id);
      if (timer == null || timer.paused) {
        return;
      }
      timer.paused = true;
      stopTimer(timer);
      publish();
    },

    resume(id) {
      const timer = timers.get(id);
      if (timer == null) {
        return;
      }
      timer.paused = false;
      startTimer(id);
      publish();
    },

    pauseAll,

    notifications: {
      pauseAll,
      get: () => visible,
      listen: (listener) => {
        listeners.add(listener);
        return () => {
          listeners.delete(listener);
        };
      },
    },
  };
}
