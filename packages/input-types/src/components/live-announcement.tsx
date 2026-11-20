import { type ReactElement, useEffect, useRef } from 'react';

import type { Announcement } from '../hooks/use-edit-announcement';

export type LiveAnnouncementProps = { announcement?: Announcement };

const IDLE = '\u00a0';
const ANNOUNCE_DELAY = 500;
const CLEAR_DELAY = 5000;

/** Keep this mounted beside the field, inside any dialog's accessible subtree. */
export const LiveAnnouncement = ({ announcement }: LiveAnnouncementProps): ReactElement => {
  const regionRef = useRef<HTMLSpanElement>(null);
  const text = announcement?.text;
  const seq = announcement?.seq;

  useEffect(() => {
    const region = regionRef.current;
    if (region === null) return;
    // An empty idle region can make VoiceOver suppress a repeated error.
    region.textContent = IDLE;
    if (!text) return;

    let clearTimer: ReturnType<typeof setTimeout> | undefined;
    const timer = setTimeout(() => {
      region.textContent = text;
      clearTimer = setTimeout(() => {
        region.textContent = IDLE;
      }, CLEAR_DELAY);
    }, ANNOUNCE_DELAY);
    return () => {
      clearTimeout(timer);
      clearTimeout(clearTimer);
    };
  }, [text, seq]);

  return (
    <span
      data-component="LiveAnnouncement"
      ref={regionRef}
      role="status"
      aria-live="polite"
      aria-atomic="true"
      className="sr-only"
    >
      {IDLE}
    </span>
  );
};
LiveAnnouncement.displayName = 'LiveAnnouncement';
