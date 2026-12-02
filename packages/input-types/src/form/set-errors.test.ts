// @vitest-environment happy-dom
import { act, cleanup, renderHook } from '@testing-library/preact';
import { createElement, type ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { type ServerErrorEntry, ServerErrorsProvider } from '../context/server-errors';
import {
  type ValidationVisibility,
  ValidationVisibilityProvider,
} from '../context/validation-visibility';
import { type PropertyArray, PropertyTree } from '../data';
import { FormRenderProvider } from './form-render-context';
import {
  effectiveOccurrenceVisibility,
  useFreshlySelectedOptions,
  useSetChildShowErrors,
  useSetServerErrors,
} from './set-errors';

vi.mock('@enonic/ui', () => ({}));

afterEach(cleanup);

describe('effectiveOccurrenceVisibility', () => {
  it('keeps what was recorded for the occurrence, a form-wide all included', () => {
    expect(effectiveOccurrenceVisibility('interactive', 'none', false)).toBe('none');
    expect(effectiveOccurrenceVisibility('all', 'none', false)).toBe('none');
    expect(effectiveOccurrenceVisibility('all', 'interactive', false)).toBe('interactive');
    expect(effectiveOccurrenceVisibility('interactive', 'all', false)).toBe('all');
  });

  it('lets a form-wide all reach a fresh occurrence when the form reveals them', () => {
    expect(effectiveOccurrenceVisibility('all', 'none', true)).toBe('all');
    expect(effectiveOccurrenceVisibility('all', 'interactive', true)).toBe('all');
    expect(effectiveOccurrenceVisibility('interactive', 'none', true)).toBe('none');
  });
});

describe('useSetChildShowErrors', () => {
  function renderShowErrors(array: PropertyArray, initial: ValidationVisibility) {
    let visibility = initial;
    const sets = () => array.getProperties().map((property) => property.getPropertySet()!);
    const hook = renderHook(() => useSetChildShowErrors(array, sets()), {
      wrapper: ({ children }: { children?: ReactNode }) =>
        createElement(ValidationVisibilityProvider, { visibility }, children),
    });
    return {
      result: hook.result,
      rerender: (next: ValidationVisibility) => {
        visibility = next;
        hook.rerender();
      },
    };
  }

  it('shows the errors of an occurrence that existed at mount once a save reveals all', () => {
    const root = new PropertyTree().getRoot();
    root.addPropertySet('items');
    const array = root.getPropertyArray('items')!;

    const { result, rerender } = renderShowErrors(array, 'interactive');
    expect(result.current.childShowErrors.get(0)).toBe(false);

    rerender('all');

    expect(result.current.childValidationVisibility.get(0)).toBe('all');
    expect(result.current.childShowErrors.get(0)).toBe(true);
  });

  it('keeps the badge off an occurrence added during the session when the form shows all', () => {
    const root = new PropertyTree().getRoot();
    root.addPropertySet('items');
    const array = root.getPropertyArray('items')!;

    const { result, rerender } = renderShowErrors(array, 'interactive');
    root.addPropertySet('items');
    rerender('all');

    expect(result.current.childShowErrors.get(0)).toBe(true);
    expect(result.current.childShowErrors.get(1)).toBe(false);
  });

  it('shows an occurrence added during the session with the interactive visibility, edited or not', () => {
    const root = new PropertyTree().getRoot();
    root.addPropertySet('items');
    const array = root.getPropertyArray('items')!;

    const { result, rerender } = renderShowErrors(array, 'all');
    const fresh = root.addPropertySet('items');
    fresh.addString('name', '');
    rerender('all');

    expect(result.current.childValidationVisibility.get(1)).toBe('interactive');
    expect(result.current.childShowErrors.get(1)).toBe(false);

    fresh.setString('name', 0, 'value');
    rerender('all');

    expect(result.current.childValidationVisibility.get(0)).toBe('all');
    expect(result.current.childValidationVisibility.get(1)).toBe('interactive');
    expect(result.current.childShowErrors.get(0)).toBe(true);
    expect(result.current.childShowErrors.get(1)).toBe(false);
  });

  it('lets an occurrence added during the session follow the form once the key changes', () => {
    const root = new PropertyTree().getRoot();
    root.addPropertySet('items');
    const array = root.getPropertyArray('items')!;
    let freshOccurrencesKey = 0;
    const sets = () => array.getProperties().map((property) => property.getPropertySet()!);
    const { result, rerender } = renderHook(() => useSetChildShowErrors(array, sets()), {
      wrapper: ({ children }: { children?: ReactNode }) =>
        createElement(
          ValidationVisibilityProvider,
          { visibility: 'all' },
          createElement(FormRenderProvider, { enabled: true, freshOccurrencesKey }, children),
        ),
    });

    const fresh = root.addPropertySet('items');
    fresh.addString('name', '');
    fresh.setString('name', 0, 'value');
    root.addPropertySet('items');
    rerender();

    expect(result.current.childValidationVisibility.get(1)).toBe('interactive');
    expect(result.current.childValidationVisibility.get(2)).toBe('interactive');
    expect(result.current.childShowErrors.get(1)).toBe(false);

    freshOccurrencesKey = 1;
    rerender();

    expect(result.current.childValidationVisibility.get(1)).toBe('all');
    expect(result.current.childValidationVisibility.get(2)).toBe('all');
    expect(result.current.childShowErrors.get(1)).toBe(true);
    expect(result.current.childShowErrors.get(2)).toBe(true);

    root.addPropertySet('items');
    rerender();

    expect(result.current.childValidationVisibility.get(3)).toBe('interactive');
  });
});

describe('useSetChildShowErrors in a form that shows no errors yet', () => {
  function renderHidden() {
    const root = new PropertyTree().getRoot();
    const edited = root.addPropertySet('items');
    edited.addString('name', '');
    root.addPropertySet('items');
    const array = root.getPropertyArray('items')!;
    let visibility: ValidationVisibility = 'none';
    const sets = () => array.getProperties().map((property) => property.getPropertySet()!);
    const hook = renderHook(() => useSetChildShowErrors(array, sets()), {
      wrapper: ({ children }: { children?: ReactNode }) =>
        createElement(ValidationVisibilityProvider, { visibility }, children),
    });
    return {
      result: hook.result,
      edited,
      rerender: (next: ValidationVisibility) => {
        visibility = next;
        hook.rerender();
      },
    };
  }

  it('moves an occurrence to the interactive visibility on its first edit', () => {
    const { result, edited, rerender } = renderHidden();
    expect(result.current.childValidationVisibility.get(0)).toBe('none');

    edited.setString('name', 0, 'value');
    rerender('none');

    expect(result.current.childValidationVisibility.get(0)).toBe('interactive');
    expect(result.current.childValidationVisibility.get(1)).toBe('none');
  });

  it('lets the edited occurrence follow the form once the form shows all', () => {
    const { result, edited, rerender } = renderHidden();
    edited.setString('name', 0, 'value');
    rerender('none');

    rerender('all');

    expect(result.current.childValidationVisibility.get(0)).toBe('all');
    expect(result.current.childShowErrors.get(0)).toBe(true);
    expect(result.current.childValidationVisibility.get(1)).toBe('all');
  });
});

describe('useFreshlySelectedOptions', () => {
  function renderFreshlySelected() {
    let freshOccurrencesKey = 0;
    const hook = renderHook(() => useFreshlySelectedOptions(), {
      wrapper: ({ children }: { children?: ReactNode }) =>
        createElement(FormRenderProvider, { enabled: true, freshOccurrencesKey }, children),
    });
    return {
      result: hook.result,
      changeKey: () => {
        freshOccurrencesKey += 1;
        hook.rerender();
      },
    };
  }

  it('holds an option from when it is checked until it is unchecked', async () => {
    const { result } = renderFreshlySelected();
    expect(result.current.isFresh('sponsor')).toBe(false);

    await act(() => result.current.mark('sponsor', true));
    expect(result.current.isFresh('sponsor')).toBe(true);
    expect(result.current.isFresh('comments')).toBe(false);

    await act(() => result.current.mark('sponsor', false));
    expect(result.current.isFresh('sponsor')).toBe(false);
  });

  it('forgets the checked options once the key changes', async () => {
    const { result, changeKey } = renderFreshlySelected();
    await act(() => result.current.mark('sponsor', true));

    changeKey();

    expect(result.current.isFresh('sponsor')).toBe(false);
  });
});

describe('useSetServerErrors', () => {
  function renderServerErrors(entries: ServerErrorEntry[] | undefined) {
    const root = new PropertyTree().getRoot();
    root.addPropertySet('choice');
    root.addPropertySet('choice');
    const sets = root
      .getPropertyArray('choice')!
      .getProperties()
      .map((property) => property.getPropertySet()!);
    return renderHook(() => useSetServerErrors(sets), {
      wrapper: ({ children }: { children?: ReactNode }) =>
        entries === undefined
          ? createElement('div', null, children)
          : createElement(
              ServerErrorsProvider,
              { entries, clear: () => undefined, clearField: () => undefined },
              children,
            ),
    }).result;
  }

  it('marks the occurrence a nested server error sits under', () => {
    const first = renderServerErrors([{ path: 'choice.color.value', message: 'no' }]);
    expect(first.current.get(0)).toBe(true);
    expect(first.current.get(1)).toBe(false);

    const second = renderServerErrors([{ path: 'choice[1].color.value', message: 'no' }]);
    expect(second.current.get(0)).toBe(false);
    expect(second.current.get(1)).toBe(true);
  });

  it('marks nothing for errors elsewhere or without a provider', () => {
    expect(renderServerErrors([{ path: 'choices.value', message: 'no' }]).current.get(0)).toBe(
      false,
    );
    expect(renderServerErrors(undefined).current.size).toBe(0);
  });
});
