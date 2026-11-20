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
    edit: (next: EditAnnouncementMessages, keys?: readonly string[]) => {
      hook.result.current.markEdited(keys);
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

  it('announces only an eligible changed message', () => {
    const { result, edit } = setup({ first: 'Server error' });
    edit({ first: 'Unrelated local error', second: 'Edited row error' }, ['second']);
    expect(result.current.announcement).toEqual({ text: 'Title: Edited row error', seq: 1 });
  });

  it('records changes outside the edit scope so a later mark does not announce them', () => {
    const { result, edit } = setup({ first: 'Server error' });
    edit({ first: 'Unrelated local error' }, ['second']);
    expect(result.current.announcement).toBeUndefined();
    edit({ first: 'Unrelated local error' }, ['first']);
    expect(result.current.announcement).toBeUndefined();
  });

  it.each(['first', 'second'])('merges marks before one commit, keeping %s eligible', (key) => {
    const { result, update } = setup();
    result.current.markEdited(['first']);
    result.current.markEdited(['second']);
    update({ [key]: 'New error' });
    expect(result.current.announcement).toEqual({ text: 'Title: New error', seq: 1 });
  });

  it('lets an unrestricted mark win over scoped marks before and after it', () => {
    const { result, update } = setup();
    result.current.markEdited(['first']);
    result.current.markEdited();
    result.current.markEdited(['second']);
    update({ third: 'Another row error' });
    expect(result.current.announcement).toEqual({ text: 'Title: Another row error', seq: 1 });
  });

  it('consumes a scoped mark even when its commit does not change the errors', () => {
    const { result, edit, update } = setup({ first: 'Required' });
    edit({ first: 'Required' }, ['first']);
    update({ first: 'A later server error' });
    expect(result.current.announcement).toBeUndefined();
  });

  it('does not announce any message for an empty scope', () => {
    const { result, edit } = setup();
    edit({ first: 'New error' }, []);
    expect(result.current.announcement).toBeUndefined();
  });

  it.each([undefined, 'Rejected by server'])(
    'cancels a pending message when a silent update replaces it with %s',
    (message) => {
      const { result, edit, update } = setup();
      edit('Required');
      expect(result.current.announcement?.text).toBe('Title: Required');
      update(message);
      expect(result.current.announcement).toBeUndefined();
      edit(message);
      expect(result.current.announcement).toBeUndefined();
    },
  );

  it('cancels when the pending key disappears, even if another key has the same text', () => {
    const { result, edit, update } = setup();
    edit({ first: 'Invalid' }, ['first']);
    update({ second: 'Invalid' });
    expect(result.current.announcement).toBeUndefined();
  });

  it.each(['an edit', 'a silent update'])(
    'preserves a pending message when %s clears an unrelated error',
    (action) => {
      const { result, edit, update } = setup({ first: 'Existing error' });
      edit({ first: 'Existing error', second: 'New error' }, ['second']);
      const pending = result.current.announcement;
      expect(pending).toEqual({ text: 'Title: New error', seq: 1 });

      if (action === 'an edit') edit({ second: 'New error' }, ['first']);
      else update({ second: 'New error' });

      expect(result.current.announcement).toBe(pending);
    },
  );

  it('cancels an invalid pending message even when the edit scope is empty', () => {
    const { result, edit } = setup();
    edit({ first: 'Required' }, ['first']);
    edit({ first: 'Replaced error' }, []);
    expect(result.current.announcement).toBeUndefined();
  });

  it('can announce the same message again after a silent cancellation', () => {
    const { result, edit, update } = setup();
    edit('Required');
    update(undefined);
    expect(result.current.announcement).toBeUndefined();
    edit('Required');
    expect(result.current.announcement).toEqual({ text: 'Title: Required', seq: 2 });
  });
});
