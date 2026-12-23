import { cn, IconButton, Toast, usePhrases } from '@enonic/ui';
import { isUrgent, type Notifications } from '@enonic/ui-utils';
import { documentVisibility } from '@enonic/ui-utils/admin-events';
import { Pin } from 'lucide-react';
import {
  type ReactElement,
  useCallback,
  useEffect,
  useLayoutEffect,
  useState,
  useSyncExternalStore,
} from 'react';

import { notificationListPhrases } from './notification-list.phrases';
import { hasFocus, useFocusHandOff } from './use-focus-hand-off';
import { useStackPause } from './use-stack-pause';

export type NotificationListProps = {
  /** The store the application created with `createNotifications`. */
  notifications: Pick<Notifications, 'notifications' | 'dismiss' | 'pause' | 'resume'> &
    Partial<Pick<Notifications, 'pauseAll'>>;
  /** Where the stack sits: the application places it, since where the corner is depends on the shell. */
  className?: string;
  'data-component'?: string;
};

const NOTIFICATION_LIST_NAME = 'NotificationList';

/**
 * The toasts on screen, one `Toast` each with its actions and a close, and two `aria-live` regions
 * that announce them. Hover, focus and the pin hold the whole stack, so an action is never pulled out
 * from under a pointer or a keyboard user halfway to it; an action taken dismisses the toast. A
 * toast closed from the keyboard hands its focus to the toast next to it, or back to where the
 * focus came from when the stack was entered.
 */
const NotificationList = ({
  notifications: store,
  className,
  'data-component': componentName = NOTIFICATION_LIST_NAME,
}: NotificationListProps): ReactElement => {
  const readable = store.notifications;
  const { stackProps, beforeChange, element } = useFocusHandOff();
  const { pinned, togglePin, setPause, reset } = useStackPause(store);
  const subscribe = useCallback(
    (onChange: () => void) =>
      readable.listen((next) => {
        beforeChange(next.map(({ id }) => id));
        if (next.length === 0) {
          reset();
        }
        onChange();
      }),
    [readable, beforeChange, reset],
  );
  const read = useCallback(() => readable.get(), [readable]);
  const notifications = useSyncExternalStore(subscribe, read);
  const t = usePhrases(notificationListPhrases);
  const pinLabel = t(
    pinned ? 'enonic.uiKit.notifications.unpin' : 'enonic.uiKit.notifications.pin',
  );

  useLayoutEffect(() => {
    const doc = element()?.ownerDocument;
    if (doc == null) {
      return;
    }
    const visibility = documentVisibility(doc);
    const syncVisibility = (visible: boolean): void => setPause('page', !visible);
    syncVisibility(visibility.get());
    return visibility.listen(syncVisibility);
  }, [element, setPause]);

  useLayoutEffect(() => {
    // Removing a focused control does not dispatch blur in every browser.
    const stack = element();
    if (stack != null) {
      setPause('focus', hasFocus(stack));
    }
    if (notifications.length === 0) {
      setPause('hover', false);
    }
  }, [notifications, element, setPause]);

  // ! Announced reliably only if the region predates its content: the regions stay mounted, the
  // ! toasts themselves are silenced with `aria-live="off"`, and what the store held before the
  // ! list mounted enters the regions one render after they appeared.
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    setMounted(true);
  }, []);
  const announced = mounted ? notifications : [];

  return (
    <div
      data-component={componentName}
      role="region"
      aria-label={t('enonic.uiKit.notifications.label')}
      className={cn('pointer-events-none', className)}
    >
      <div className="sr-only" aria-live="polite">
        {announced
          .filter(({ tone }) => !isUrgent(tone))
          .map(({ id, message }) => (
            <p key={id}>{message}</p>
          ))}
      </div>
      <div className="sr-only" aria-live="assertive">
        {announced
          .filter(({ tone }) => isUrgent(tone))
          .map(({ id, message }) => (
            <p key={id}>{message}</p>
          ))}
      </div>

      <div
        {...stackProps}
        data-click-outside-ignore
        className="pointer-events-auto flex flex-col items-end gap-2.5"
        onPointerEnter={({ pointerType }) => pointerType !== 'touch' && setPause('hover', true)}
        onPointerLeave={({ pointerType }) => pointerType !== 'touch' && setPause('hover', false)}
        onFocusCapture={(event) => {
          if (!event.currentTarget.contains(event.target as Node)) return;
          stackProps.onFocusCapture(event);
          setPause('focus', true);
        }}
        onBlurCapture={(event) => {
          if (!event.currentTarget.contains(event.target as Node)) return;
          stackProps.onBlurCapture(event);
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
            setPause('focus', false);
          }
        }}
      >
        {notifications.length > 0 && (
          <IconButton
            icon={Pin}
            iconSize="md"
            size="sm"
            variant={pinned ? 'solid' : 'text'}
            iconClassName={pinned ? 'fill-current' : undefined}
            aria-label={pinLabel}
            title={pinLabel}
            aria-pressed={pinned}
            onClick={togglePin}
          />
        )}
        {notifications.map(({ id, tone, message, actions, countdown }) => (
          <div key={id} data-notification-id={id} className="w-full">
            <Toast
              open
              withClose
              role="status"
              aria-live="off"
              countdown={countdown}
              onOpenChange={(open) => !open && store.dismiss(id)}
            >
              <Toast.Icon tone={tone} />
              <Toast.Description>{message}</Toast.Description>
              {actions.map(({ label, onClick }, index) => (
                <Toast.Button
                  key={`${index}-${label}`}
                  onClick={() => {
                    try {
                      onClick();
                    } finally {
                      store.dismiss(id);
                    }
                  }}
                >
                  {label}
                </Toast.Button>
              ))}
            </Toast>
          </div>
        ))}
      </div>
    </div>
  );
};

NotificationList.displayName = NOTIFICATION_LIST_NAME;

export { NotificationList };
