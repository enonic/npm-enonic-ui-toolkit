import { useCallback, useEffect, useRef, useState } from 'react';

export type Announcement = { text: string; seq: number };

export type EditAnnouncementMessages =
  | string
  | undefined
  | Readonly<Record<string, string | undefined>>;

export type UseEditAnnouncementResult = {
  markEdited: (keys?: readonly string[]) => void;
  announcement: Announcement | undefined;
};

type EditScope = Set<string> | 'all' | null;

type PendingAnnouncement = {
  key: string;
  message: string;
  announcement: Announcement;
};

function messageMap(
  messages: EditAnnouncementMessages,
): Readonly<Record<string, string | undefined>> {
  return typeof messages === 'string' ? { field: messages } : (messages ?? {});
}

/** Marks one user edit; every commit records the visible errors, including silent updates. */
export function useEditAnnouncement(
  label: string,
  messages: EditAnnouncementMessages,
): UseEditAnnouncementResult {
  const previous = useRef({ ...messageMap(messages) });
  const editScope = useRef<EditScope>(null);
  const sequence = useRef(0);
  const [pending, setPending] = useState<PendingAnnouncement>();
  const markEdited = useCallback((keys?: readonly string[]) => {
    if (keys === undefined) {
      editScope.current = 'all';
      return;
    }
    if (editScope.current === 'all') return;
    const merged = editScope.current ?? new Set<string>();
    for (const key of keys) merged.add(key);
    editScope.current = merged;
  }, []);

  useEffect(() => {
    const before = previous.current;
    const current = messageMap(messages);
    previous.current = { ...current };
    const scope = editScope.current;
    editScope.current = null;
    if (pending && current[pending.key] !== pending.message) {
      setPending(undefined);
    }
    if (scope === null) return;

    for (const [key, text] of Object.entries(current)) {
      if (scope !== 'all' && !scope.has(key)) continue;
      if (text && text !== before[key]) {
        setPending({
          key,
          message: text,
          announcement: { text: label ? `${label}: ${text}` : text, seq: ++sequence.current },
        });
        return;
      }
    }
  });

  return { markEdited, announcement: pending?.announcement };
}
