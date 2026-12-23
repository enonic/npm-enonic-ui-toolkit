// @vitest-environment happy-dom
import { I18nProvider, PortalProvider, useClickOutside } from '@enonic/ui';
import { createNotifications, type Notifications, SHORT_LIFETIME_MS } from '@enonic/ui-utils';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/preact';
import userEvent from '@testing-library/user-event';
import { useRef } from 'react';
import { createPortal } from 'react-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { NotificationList } from './notification-list';

let store: Notifications;
let user: ReturnType<typeof userEvent.setup>;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(0);
  // happy-dom rejects Animation.finished on cancellation even when nobody reads that promise.
  vi.spyOn(HTMLElement.prototype, 'animate').mockReturnValue({
    cancel: vi.fn(),
  } as unknown as Animation);
  store = createNotifications();
  user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const messages = () =>
  screen.queryAllByRole('status').map((toast) => toast.querySelector('p')?.textContent);

const closeOf = (message: string) =>
  screen
    .getAllByRole('status')
    .find((toast) => toast.querySelector('p')?.textContent === message)!
    .querySelector<HTMLButtonElement>('button[aria-label="Close notification"]')!;

const stack = () =>
  screen.getByRole('region').querySelector<HTMLDivElement>('[data-click-outside-ignore]')!;
const pin = () => screen.getByRole('button', { name: /^(Unpin|Pin) notifications$/ });
const tick = async (ms: number) =>
  act(() => {
    vi.advanceTimersByTime(ms);
  });

describe('NotificationList', () => {
  it('renders what the store shows, in order, and follows a change', async () => {
    render(<NotificationList notifications={store} />);
    expect(messages()).toEqual([]);

    await act(() => {
      store.notify('success', 'Saved');
      store.notify('error', 'Could not start');
    });
    expect(messages()).toEqual(['Saved', 'Could not start']);

    await act(() => {
      vi.advanceTimersByTime(SHORT_LIFETIME_MS);
    });
    expect(messages()).toEqual(['Could not start']);
  });

  it('is a labelled region, with the polite and the assertive announcements apart', async () => {
    await act(() => {
      store.notify('info', 'Reindexing');
      store.notify('warning', 'Running out of space');
    });
    const { container } = render(<NotificationList notifications={store} />);

    expect(screen.getByRole('region', { name: 'Notifications' })).toBeTruthy();
    expect(container.querySelector('[aria-live="polite"]')?.textContent).toBe('Reindexing');
    expect(container.querySelector('[aria-live="assertive"]')?.textContent).toBe(
      'Running out of space',
    );
  });

  it('dismisses through the close button', async () => {
    await act(() => {
      store.notify('info', 'Saved', { autoHide: false });
    });
    render(<NotificationList notifications={store} />);

    await user.click(screen.getByRole('button', { name: 'Close notification' }));

    expect(messages()).toEqual([]);
    expect(store.notifications.get()).toEqual([]);
  });

  it('renders the actions, and an action taken runs and dismisses the toast', async () => {
    const onClick = vi.fn();
    const onClose = vi.fn();
    await act(() => {
      store.notify('success', 'Deleted', {
        autoHide: false,
        actions: [{ label: 'Undo', onClick }],
        onClose,
      });
    });
    render(<NotificationList notifications={store} />);

    await user.click(screen.getByRole('button', { name: 'Undo' }));

    expect(onClick).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(messages()).toEqual([]);
    expect(store.notifications.get()).toEqual([]);
  });

  it('dismisses the toast even when its action throws', async () => {
    const onClose = vi.fn();
    await act(() => {
      store.notify('success', 'Deleted', {
        autoHide: false,
        actions: [
          {
            label: 'Undo',
            onClick: () => {
              throw new Error('boom');
            },
          },
        ],
        onClose,
      });
    });
    render(<NotificationList notifications={store} />);

    await expect(user.click(screen.getByRole('button', { name: 'Undo' }))).rejects.toThrow('boom');

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(messages()).toEqual([]);
    expect(store.notifications.get()).toEqual([]);
  });

  it('pauses the lifetime while hovered and resumes it after', async () => {
    await act(() => {
      store.notify('info', 'Saved');
    });
    render(<NotificationList notifications={store} />);
    // The handlers sit on the wrapper, where a browser fires enter and leave for the toast inside.
    const wrapper = screen.getByRole('status').parentElement!;

    await user.hover(wrapper);
    await act(() => {
      vi.advanceTimersByTime(SHORT_LIFETIME_MS * 2);
    });
    expect(messages()).toEqual(['Saved']);

    await user.unhover(wrapper);
    await act(() => {
      vi.advanceTimersByTime(SHORT_LIFETIME_MS);
    });
    expect(messages()).toEqual([]);
  });

  it('pauses the lifetime while an action has the focus', async () => {
    await act(() => {
      store.notify('success', 'Deleted', { actions: [{ label: 'Undo', onClick: () => {} }] });
    });
    render(<NotificationList notifications={store} />);

    await user.tab();
    await user.tab();
    await user.tab();
    expect(document.activeElement?.textContent).toBe('Undo');

    await act(() => {
      vi.advanceTimersByTime(SHORT_LIFETIME_MS * 2);
    });
    expect(messages()).toEqual(['Deleted']);
  });

  it('keeps a focused toast up when the pointer leaves it inside a shadow root', async () => {
    const host = document.body.appendChild(document.createElement('div'));
    const root = host.attachShadow({ mode: 'open' });
    await act(() => {
      store.notify('success', 'Deleted', { actions: [{ label: 'Undo', onClick: () => {} }] });
    });
    render(<NotificationList notifications={store} />, { container: root as unknown as Element });
    const undo = root.querySelector<HTMLButtonElement>('[data-component="Toast.Button"]')!;
    const wrapper = root.querySelector('[role="status"]')!.parentElement!;

    await user.hover(wrapper);
    undo.focus();
    expect(document.activeElement).toBe(host);
    expect(root.activeElement).toBe(undo);
    await user.unhover(wrapper);

    await act(() => {
      vi.advanceTimersByTime(SHORT_LIFETIME_MS * 2);
    });
    expect(store.notifications.get().map(({ message }) => message)).toEqual(['Deleted']);

    host.remove();
  });

  it('hands the focus of a toast closed from the keyboard to the toast next to it', async () => {
    await act(() => {
      store.notify('info', 'first', { autoHide: false });
      store.notify('success', 'second', {
        autoHide: false,
        actions: [{ label: 'Undo', onClick: () => {} }],
      });
      store.notify('info', 'third', { autoHide: false });
    });
    render(<NotificationList notifications={store} />);

    closeOf('first').focus();
    await user.keyboard('{Enter}');
    expect(messages()).toEqual(['second', 'third']);
    expect(document.activeElement).toBe(closeOf('second'));

    closeOf('third').focus();
    await user.keyboard('{Enter}');
    expect(messages()).toEqual(['second']);
    expect(document.activeElement).toBe(closeOf('second'));
  });

  it('hands the focus of the last toast back to where the stack was entered from', async () => {
    const before = document.body.appendChild(document.createElement('button'));
    before.textContent = 'before';
    await act(() => {
      store.notify('success', 'Deleted', {
        autoHide: false,
        actions: [{ label: 'Undo', onClick: () => {} }],
      });
    });
    render(<NotificationList notifications={store} />);

    before.focus();
    await user.tab();
    await user.tab();
    await user.tab();
    expect(document.activeElement?.textContent).toBe('Undo');
    await user.keyboard('{Enter}');

    expect(messages()).toEqual([]);
    expect(document.activeElement).toBe(before);

    before.remove();
  });

  it('keeps the entry across the window losing and regaining the focus', async () => {
    const before = document.body.appendChild(document.createElement('button'));
    await act(() => {
      store.notify('success', 'Deleted', {
        autoHide: false,
        actions: [{ label: 'Undo', onClick: () => {} }],
      });
    });
    render(<NotificationList notifications={store} />);

    before.focus();
    await user.tab();
    await user.tab();
    await user.tab();
    const undo = document.activeElement!;
    expect(undo.textContent).toBe('Undo');
    fireEvent.blur(undo, { relatedTarget: null });
    fireEvent.focus(undo, { relatedTarget: null });
    await user.keyboard('{Enter}');

    expect(messages()).toEqual([]);
    expect(document.activeElement).toBe(before);

    before.remove();
  });

  it('lets the next toast go when a toast is closed with the pointer', async () => {
    await act(() => {
      store.notify('info', 'first');
      store.notify('success', 'second');
    });
    render(<NotificationList notifications={store} />);

    await user.click(closeOf('first'));
    expect(messages()).toEqual(['second']);
    expect(document.activeElement).not.toBe(closeOf('second'));
    fireEvent.pointerLeave(stack(), { pointerType: 'mouse' });

    await act(() => {
      vi.advanceTimersByTime(SHORT_LIFETIME_MS * 2);
    });
    expect(messages()).toEqual([]);
  });

  it('leaves a focus outside the stack alone when a toast is closed', async () => {
    const elsewhere = document.body.appendChild(document.createElement('button'));
    await act(() => {
      store.notify('info', 'first', { autoHide: false });
      store.notify('info', 'second', { autoHide: false });
    });
    render(<NotificationList notifications={store} />);
    elsewhere.focus();

    await act(() => {
      fireEvent.click(closeOf('first'));
    });

    expect(messages()).toEqual(['second']);
    expect(document.activeElement).toBe(elsewhere);

    elsewhere.remove();
  });

  it('takes the class and the component name it is given', async () => {
    const { container } = render(
      <NotificationList notifications={store} className="fixed right-4 bottom-4" />,
    );
    const region = container.firstElementChild!;

    expect(region.getAttribute('data-component')).toBe('NotificationList');
    expect(region.classList.contains('fixed')).toBe(true);
    expect(region.classList.contains('pointer-events-none')).toBe(true);
  });

  it('pauses the entire stack over gaps and the pin, without resuming during internal moves', async () => {
    store.notify('info', 'first');
    store.notify('info', 'second');
    render(<NotificationList notifications={store} />);
    await tick(1000);
    await user.hover(stack());
    const snapshots: (number | undefined)[] = [];
    store.notifications.listen((items) => snapshots.push(items[0]?.countdown?.startedAt));
    await user.hover(pin());
    await user.hover(closeOf('second'));
    await user.hover(stack());
    await tick(20_000);
    expect(messages()).toEqual(['first', 'second']);
    expect(store.notifications.get().map(({ countdown }) => countdown?.remainingMs)).toEqual([
      4000, 4000,
    ]);
    expect(snapshots.every((startedAt) => startedAt == null)).toBe(true);
    await user.unhover(stack());
    await tick(3999);
    expect(messages()).toHaveLength(2);
    await tick(1);
    expect(messages()).toEqual([]);
  });

  it('keeps the pin and remaining lifetime when the store wrapper is recreated', async () => {
    store.notify('info', 'Saved');
    const view = () => (
      <>
        <button>Outside</button>
        <NotificationList notifications={{ ...store }} />
      </>
    );
    const { rerender } = render(view());
    const outside = screen.getByRole('button', { name: 'Outside' });
    const remainingMs = SHORT_LIFETIME_MS - 1000;

    await tick(1000);
    await user.click(pin());
    await user.unhover(pin());
    outside.focus();
    rerender(view());

    expect(pin().getAttribute('aria-pressed')).toBe('true');
    await tick(SHORT_LIFETIME_MS * 2);
    expect(messages()).toEqual(['Saved']);
    expect(store.notifications.get()[0]?.countdown).toEqual({
      durationMs: SHORT_LIFETIME_MS,
      remainingMs,
    });

    await user.click(pin());
    await user.unhover(pin());
    outside.focus();
    await tick(remainingMs - 1);
    expect(messages()).toEqual(['Saved']);
    await tick(1);
    expect(messages()).toEqual([]);
  });

  it('keeps an active hover pause without restarting timers when the store wrapper is recreated', async () => {
    store.notify('info', 'Saved');
    const { rerender } = render(<NotificationList notifications={{ ...store }} />);
    const remainingMs = SHORT_LIFETIME_MS - 1000;
    await tick(1000);
    await user.hover(stack());
    const snapshot = store.notifications.get();

    rerender(<NotificationList notifications={{ ...store }} />);

    expect(store.notifications.get()).toBe(snapshot);
    await tick(SHORT_LIFETIME_MS * 2);
    expect(messages()).toEqual(['Saved']);
    expect(store.notifications.get()[0]?.countdown).toEqual({
      durationMs: SHORT_LIFETIME_MS,
      remainingMs,
    });
    await user.unhover(stack());
    await tick(remainingMs - 1);
    expect(messages()).toEqual(['Saved']);
    await tick(1);
    expect(messages()).toEqual([]);
  });

  it('keeps hover, focus and pin independent, including after unpinning', async () => {
    store.notify('info', 'first');
    store.notify('info', 'second');
    render(
      <>
        <button>Outside</button>
        <NotificationList notifications={store} />
      </>,
    );
    const outside = screen.getByRole('button', { name: 'Outside' });
    await tick(1000);
    await user.click(pin());
    expect(pin().getAttribute('aria-pressed')).toBe('true');
    await user.unhover(pin());
    outside.focus();
    await tick(20_000);
    expect(messages()).toHaveLength(2);
    await user.click(pin());
    expect(pin().getAttribute('aria-pressed')).toBe('false');
    await tick(20_000);
    expect(messages()).toHaveLength(2);
    await user.unhover(pin());
    await tick(20_000);
    expect(messages()).toHaveLength(2);
    outside.focus();
    await tick(3999);
    expect(messages()).toHaveLength(2);
    await tick(1);
    expect(messages()).toEqual([]);
  });

  it('uses native Tab, Shift+Tab, Enter and Space for the pin and toast controls', async () => {
    store.notify('info', 'first', { actions: [{ label: 'Undo', onClick: vi.fn() }] });
    store.notify('info', 'second');
    render(<NotificationList notifications={store} />);
    await user.tab();
    expect(document.activeElement).toBe(pin());
    await user.keyboard(' ');
    expect(pin().getAttribute('aria-pressed')).toBe('true');
    await user.keyboard('{Enter}');
    expect(pin().getAttribute('aria-pressed')).toBe('false');
    await user.tab();
    expect(document.activeElement).toBe(closeOf('first'));
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Undo' }));
    await user.tab();
    expect(document.activeElement).toBe(closeOf('second'));
    await user.tab({ shift: true });
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Undo' }));
    expect(screen.getAllByRole('status').every((toast) => !toast.hasAttribute('tabindex'))).toBe(
      true,
    );
    expect(document.querySelectorAll('[aria-pressed]')).toHaveLength(1);
  });

  it('pins with touch without treating a tap on a toast body as a pause', async () => {
    store.notify('info', 'first');
    render(
      <>
        <button>Outside</button>
        <NotificationList notifications={store} />
      </>,
    );
    const outside = screen.getByRole('button', { name: 'Outside' });
    outside.focus();
    fireEvent.pointerEnter(stack(), { pointerType: 'touch' });
    fireEvent.click(screen.getByRole('status'));
    fireEvent.keyDown(screen.getByRole('status'), { key: ' ' });
    await tick(1000);
    expect(store.notifications.get()[0]?.countdown?.startedAt).toBe(0);
    await user.pointer([{ target: pin(), keys: '[TouchA>]' }, { keys: '[/TouchA]' }]);
    expect(pin().getAttribute('aria-pressed')).toBe('true');
    outside.focus();
    await tick(20_000);
    expect(messages()).toEqual(['first']);
  });

  it('inherits the pin on arrivals and queue promotion, preserving per-notification pauses', async () => {
    store.notify('info', 'first');
    render(
      <>
        <button>Outside</button>
        <NotificationList notifications={store} />
      </>,
    );
    await user.click(pin());
    await user.unhover(pin());
    screen.getByRole('button', { name: 'Outside' }).focus();
    await act(() => {
      store.notify('info', 'second');
      store.notify('info', 'third');
      store.notify('info', 'fourth');
      store.pause(2);
      store.dismiss(1);
    });
    await tick(20_000);
    expect(messages()).toEqual(['second', 'third', 'fourth']);
    expect(
      store.notifications
        .get()
        .every(({ countdown }) => countdown?.remainingMs === 5000 && countdown.startedAt == null),
    ).toBe(true);
    await user.click(pin());
    await user.unhover(pin());
    screen.getByRole('button', { name: 'Outside' }).focus();
    await tick(5000);
    expect(messages()).toEqual(['second']);
    await act(() => store.resume(2));
    await tick(5000);
    expect(messages()).toEqual([]);
  });

  it('keeps page visibility and hover pauses independent', async () => {
    store.notify('info', 'first');
    render(<NotificationList notifications={store} />);
    await tick(1000);
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    fireEvent(document, new Event('visibilitychange'));
    await user.hover(stack());
    await tick(20_000);
    expect(messages()).toEqual(['first']);
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
    fireEvent(document, new Event('visibilitychange'));
    await tick(20_000);
    expect(messages()).toEqual(['first']);
    await user.unhover(stack());
    await tick(4000);
    expect(messages()).toEqual([]);
  });

  it('does not pause timers on window blur', async () => {
    store.notify('info', 'first');
    render(<NotificationList notifications={store} />);
    await tick(1000);
    fireEvent(window, new Event('blur'));
    await tick(SHORT_LIFETIME_MS - 1000);
    expect(messages()).toEqual([]);
  });

  it('holds notifications raised while the page is initially hidden', async () => {
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    render(<NotificationList notifications={store} />);
    await act(() => {
      store.notify('info', 'Arrived while hidden');
    });
    await tick(SHORT_LIFETIME_MS * 2);
    expect(messages()).toEqual(['Arrived while hidden']);
    expect(store.notifications.get()[0]?.countdown).toEqual({
      durationMs: SHORT_LIFETIME_MS,
      remainingMs: SHORT_LIFETIME_MS,
    });
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
    fireEvent(document, new Event('visibilitychange'));
    await tick(SHORT_LIFETIME_MS);
    expect(messages()).toEqual([]);
  });

  it('holds existing and new timers while the tab is hidden', async () => {
    store.notify('info', 'first');
    render(<NotificationList notifications={store} />);
    const remainingMs = SHORT_LIFETIME_MS - 1000;
    await tick(1000);
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    fireEvent(document, new Event('visibilitychange'));
    await act(() => {
      store.notify('info', 'Arrived while inactive');
    });
    await tick(SHORT_LIFETIME_MS * 2);
    expect(messages()).toEqual(['first', 'Arrived while inactive']);
    expect(store.notifications.get().map(({ countdown }) => countdown)).toEqual([
      { durationMs: SHORT_LIFETIME_MS, remainingMs },
      { durationMs: SHORT_LIFETIME_MS, remainingMs: SHORT_LIFETIME_MS },
    ]);
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
    fireEvent(document, new Event('visibilitychange'));
    await tick(remainingMs - 1);
    expect(messages()).toHaveLength(2);
    await tick(1);
    expect(messages()).toEqual(['Arrived while inactive']);
    await tick(999);
    expect(messages()).toHaveLength(1);
    await tick(1);
    expect(messages()).toEqual([]);
  });

  it('passes UI countdowns only for timed toasts and preserves message and announcement nodes', async () => {
    store.notify('info', 'Timed');
    store.notify('info', 'Untimed', { autoHide: false });
    const { container } = render(<NotificationList notifications={store} />);
    const toasts = screen.getAllByRole('status');
    expect(toasts[0]?.querySelector('[data-component="Toast.Progress"]')).toBeTruthy();
    expect(toasts[1]?.querySelector('[data-component="Toast.Progress"]')).toBeNull();
    const message = toasts[0]?.querySelector('p');
    const announcement = container.querySelector('[aria-live="polite"] p');
    const changes = vi.fn();
    const observer = new MutationObserver(changes);
    observer.observe(container.querySelector('[aria-live="polite"]')!, {
      subtree: true,
      childList: true,
      characterData: true,
    });
    await tick(1000);
    await user.hover(stack());
    expect(
      toasts[0]?.querySelector('[data-component="Toast.Progress"]')?.getAttribute('data-paused'),
    ).toBe('true');
    await user.unhover(stack());
    expect(screen.getAllByRole('status')[0]).toBe(toasts[0]);
    expect(toasts[0]?.querySelector('p')).toBe(message);
    expect(container.querySelector('[aria-live="polite"] p')).toBe(announcement);
    expect(changes).not.toHaveBeenCalled();
    observer.disconnect();
  });

  it('resets the pin synchronously when empty, before an onClose raises the next batch', async () => {
    store.notify('info', 'first', { owner: 'owner', onClose: () => store.notify('info', 'next') });
    render(
      <>
        <button>Outside</button>
        <NotificationList notifications={store} />
      </>,
    );
    await user.click(pin());
    await act(() => store.dismissOwned('owner'));
    expect(pin().getAttribute('aria-pressed')).toBe('false');
    expect(messages()).toEqual(['next']);
    expect(store.notifications.get()[0]?.countdown).toEqual({
      durationMs: 5000,
      remainingMs: 5000,
    });
    await user.unhover(pin());
    screen.getByRole('button', { name: 'Outside' }).focus();
    await tick(5000);
    expect(messages()).toEqual([]);
  });

  it('restores focus when the focused pin disappears on external clear', async () => {
    store.notify('info', 'first');
    render(
      <>
        <button>Before</button>
        <NotificationList notifications={store} />
      </>,
    );
    const before = screen.getByRole('button', { name: 'Before' });
    before.focus();
    await user.tab();
    expect(document.activeElement).toBe(pin());
    await user.keyboard(' ');
    await act(() => store.clear());
    expect(document.activeElement).toBe(before);
    expect(screen.queryByRole('button', { name: /notifications$/ })).toBeNull();
  });

  it('releases only its own pauses and removes inactivity listeners on unmount', async () => {
    store.notify('info', 'first');
    const { unmount } = render(<NotificationList notifications={store} />);
    await tick(1000);
    await user.click(pin());
    const releaseExternal = store.pauseAll();
    unmount();
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    fireEvent(document, new Event('visibilitychange'));
    await tick(20_000);
    expect(messages()).toEqual([]);
    expect(store.notifications.get()[0]?.countdown?.remainingMs).toBe(4000);
    releaseExternal();
    await tick(4000);
    expect(store.notifications.get()).toEqual([]);
  });

  it('localizes pin labels through a provider and restores focus inside a shadow-root portal', async () => {
    const host = document.body.appendChild(document.createElement('div'));
    const root = host.attachShadow({ mode: 'open' });
    const before = root.appendChild(document.createElement('button'));
    const portal = root.appendChild(document.createElement('div'));
    store.notify('info', 'Saved');
    render(
      <I18nProvider
        translate={(key, { defaultValue }) =>
          ({
            'enonic.uiKit.notifications.pin': 'Fest varsler',
            'enonic.uiKit.notifications.unpin': 'Løsne varsler',
          })[key] ?? defaultValue
        }
      >
        <PortalProvider container={portal}>
          {createPortal(<NotificationList notifications={store} />, portal)}
        </PortalProvider>
      </I18nProvider>,
    );
    const button = root.querySelector<HTMLButtonElement>('[aria-pressed]')!;
    expect(button.getAttribute('aria-label')).toBe('Fest varsler');
    before.focus();
    button.focus();
    fireEvent.click(button);
    expect(button.getAttribute('aria-label')).toBe('Løsne varsler');
    expect(button.getAttribute('title')).toBe('Løsne varsler');
    await act(() => store.clear());
    expect(root.activeElement).toBe(before);
    host.remove();
  });

  it('protects the pin and stack gaps from the UI outside-click handler', async () => {
    const onClose = vi.fn();
    const OutsideProbe = () => {
      const contentRef = useRef<HTMLDivElement>(null);
      useClickOutside({ enabled: true, contentRef, onClose });
      return <div ref={contentRef}>Overlay</div>;
    };
    store.notify('info', 'Saved');
    render(
      <>
        <OutsideProbe />
        <NotificationList notifications={store} />
        <button>Outside</button>
      </>,
    );
    await user.click(pin());
    fireEvent.pointerDown(stack());
    expect(onClose).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Outside' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('accepts the original custom-store interface', async () => {
    const legacy = {
      notifications: store.notifications,
      dismiss: (id: number) => store.dismiss(id),
      pause: (id: number) => store.pause(id),
      resume: (id: number) => store.resume(id),
    };
    store.notify('info', 'first');
    render(<NotificationList notifications={legacy} />);
    await user.hover(stack());
    await act(() => {
      store.notify('info', 'second');
    });
    await tick(20_000);
    expect(messages()).toEqual(['first', 'second']);
    await user.unhover(stack());
    await tick(5000);
    expect(messages()).toEqual([]);
  });

  it.each(['before', 'during'] as const)(
    'keeps a caller-owned pause set %s a stack pause through an adapter',
    async (when) => {
      const adapter = {
        notifications: store.notifications,
        dismiss: (id: number) => store.dismiss(id),
        pause: (id: number) => store.pause(id),
        resume: (id: number) => store.resume(id),
      };
      store.notify('info', 'Caller paused');
      store.notify('info', 'Stack paused');
      render(<NotificationList notifications={adapter} />);
      const remainingMs = SHORT_LIFETIME_MS - 1000;
      await tick(1000);
      if (when === 'before') {
        await act(() => store.pause(1));
      }
      await user.hover(stack());
      if (when === 'during') {
        await act(() => store.pause(1));
      }
      await tick(SHORT_LIFETIME_MS * 2);
      await user.unhover(stack());
      await tick(remainingMs);

      expect(messages()).toEqual(['Caller paused']);
      await tick(SHORT_LIFETIME_MS * 2);
      expect(messages()).toEqual(['Caller paused']);
      expect(store.notifications.get()[0]?.countdown).toEqual({
        durationMs: SHORT_LIFETIME_MS,
        remainingMs,
      });
      await act(() => store.resume(1));
      await tick(remainingMs - 1);
      expect(messages()).toEqual(['Caller paused']);
      await tick(1);
      expect(messages()).toEqual([]);
    },
  );

  it('restores the focused pin to its origin when the list unmounts', async () => {
    const before = document.body.appendChild(document.createElement('button'));
    store.notify('info', 'Saved');
    const { unmount } = render(<NotificationList notifications={store} />);
    before.focus();
    await user.tab();
    expect(document.activeElement).toBe(pin());
    unmount();
    expect(document.activeElement).toBe(before);
    before.remove();
  });
});
