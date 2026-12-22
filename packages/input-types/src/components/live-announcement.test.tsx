// @vitest-environment happy-dom
import { act, cleanup, render, screen } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { LiveAnnouncement } from './live-announcement';

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const advance = (ms: number) =>
  act(() => {
    vi.advanceTimersByTime(ms);
  });

describe('LiveAnnouncement', () => {
  it('stays mounted locally and idle without an announcement', () => {
    render(
      <div role="dialog" aria-modal="true">
        <LiveAnnouncement />
      </div>,
    );
    const region = screen.getByRole('status');
    expect(screen.getByRole('dialog').contains(region)).toBe(true);
    expect(region.textContent).toBe('\u00a0');
    expect(region.getAttribute('aria-live')).toBe('polite');
    expect(region.getAttribute('aria-atomic')).toBe('true');
    expect(region.className).toBe('sr-only');
    expect(vi.getTimerCount()).toBe(0);
  });

  it('debounces edits, clears to NBSP, and repeats the same text for a new sequence', async () => {
    const { rerender } = render(
      <LiveAnnouncement announcement={{ text: 'Title: Required', seq: 1 }} />,
    );
    const region = screen.getByRole('status');
    await advance(300);
    rerender(<LiveAnnouncement announcement={{ text: 'Title: Too short', seq: 2 }} />);
    await advance(499);
    expect(region.textContent).toBe('\u00a0');
    await advance(1);
    expect(region.textContent).toBe('Title: Too short');
    await advance(5000);
    expect(region.textContent).toBe('\u00a0');
    rerender(<LiveAnnouncement announcement={{ text: 'Title: Too short', seq: 3 }} />);
    await advance(500);
    expect(region.textContent).toBe('Title: Too short');
    expect(screen.getByRole('status')).toBe(region);
  });

  it('cancels pending speech on correction and both timers on unmount', async () => {
    const { rerender, unmount } = render(
      <LiveAnnouncement announcement={{ text: 'Old', seq: 1 }} />,
    );
    const region = screen.getByRole('status');
    await advance(250);
    rerender(<LiveAnnouncement />);
    await advance(500);
    expect(region.textContent).toBe('\u00a0');
    expect(vi.getTimerCount()).toBe(0);
    rerender(<LiveAnnouncement announcement={{ text: 'New', seq: 2 }} />);
    await advance(500);
    expect(region.textContent).toBe('New');
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });
});
