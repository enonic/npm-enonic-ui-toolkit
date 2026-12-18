import { useCallback, useEffect, useRef, useState } from 'react';

export type Announcement = { text: string; seq: number };

export type EditAnnouncementMessages =
  | string
  | undefined
  | Readonly<Record<string, string | undefined>>;

export type UseEditAnnouncementResult = {
  markEdited: () => void;
  announcement: Announcement | undefined;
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
  const edited = useRef(false);
  const sequence = useRef(0);
  const [announcement, setAnnouncement] = useState<Announcement>();
  const markEdited = useCallback(() => {
    edited.current = true;
  }, []);

  useEffect(() => {
    const before = previous.current;
    const current = messageMap(messages);
    previous.current = { ...current };
    if (!edited.current) return;
    edited.current = false;

    for (const [key, text] of Object.entries(current)) {
      if (text && text !== before[key]) {
        setAnnouncement({ text: label ? `${label}: ${text}` : text, seq: ++sequence.current });
        return;
      }
    }
    if (Object.keys(before).some((key) => before[key] && !current[key])) {
      setAnnouncement(undefined);
    }
  });

  return { markEdited, announcement };
}
