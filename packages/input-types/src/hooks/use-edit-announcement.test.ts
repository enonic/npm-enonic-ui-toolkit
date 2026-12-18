// @vitest-environment happy-dom
import { cleanup, renderHook } from '@testing-library/preact';
import { afterEach, describe, expect, it } from 'vitest';

import { type EditAnnouncementMessages, useEditAnnouncement } from './use-edit-announcement';

afterEach(cleanup);

function setup(messages?: EditAnnouncementMessages) {
  const hook = renderHook((next) => useEditAnnouncement('Title', next), { initialProps: messages });
  return {
    result: hook.result,
    update: (next: EditAnnouncementMessages) => hook.rerender(next),
    edit: (next: EditAnnouncementMessages) => {
      hook.result.current.markEdited();
      hook.rerender(next);
    },
  };
}

describe('useEditAnnouncement', () => {
  it('records opening, Save, server errors and external values silently', () => {
    const { result, update, edit } = setup('Invalid on open');
    expect(result.current.announcement).toBeUndefined();
    update('Shown on Save');
    update('Rejected by server');
    update(undefined);
    update('External value is invalid');
    expect(result.current.announcement).toBeUndefined();
    edit('External value is invalid');
    expect(result.current.announcement).toBeUndefined();
  });

  it('announces changed errors once, and repeats one after a correction', () => {
    const { result, edit } = setup();
    edit('Required');
    expect(result.current.announcement).toEqual({ text: 'Title: Required', seq: 1 });
    const first = result.current.announcement;
    edit('Required');
    expect(result.current.announcement).toBe(first);
    edit(undefined);
    expect(result.current.announcement).toBeUndefined();
    edit('Required');
    expect(result.current.announcement).toEqual({ text: 'Title: Required', seq: 2 });
  });

  it('consumes an edit even when its commit does not change the errors', () => {
    const { result, edit, update } = setup('Required');
    edit('Required');
    update('A later server error');
    expect(result.current.announcement).toBeUndefined();
  });

  it('uses occurrence identities when rows move or disappear', () => {
    const { result, edit } = setup({ first: 'First error', second: 'Second error' });
    edit({ second: 'Second error', first: 'First error' });
    expect(result.current.announcement).toBeUndefined();
    edit({ second: 'Second error' });
    expect(result.current.announcement).toBeUndefined();
    edit({ second: 'Changed error' });
    expect(result.current.announcement).toEqual({ text: 'Title: Changed error', seq: 1 });
  });

  it('prefers the first changed non-empty message over a cleared error', () => {
    const { result, edit } = setup({ first: 'Old error', second: 'Unchanged' });
    edit({ first: undefined, second: 'Unchanged', third: 'New error', fourth: 'Another error' });
    expect(result.current.announcement).toEqual({ text: 'Title: New error', seq: 1 });
    edit({ second: 'Unchanged', fourth: 'Another error' });
    expect(result.current.announcement).toBeUndefined();
  });

  it('announces the local error when an edit clears a server error', () => {
    const { result, edit } = setup({ occurrence: 'Server error' });
    edit({ occurrence: 'Local error' });
    expect(result.current.announcement).toEqual({ text: 'Title: Local error', seq: 1 });
  });
});
