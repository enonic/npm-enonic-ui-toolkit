// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ValidationVisibilityProvider } from '../context/validation-visibility';
import { PropertyTree } from '../data';
import type { FormOptionSet } from '../schema';
import { FormRenderProvider } from './form-render-context';
import { OptionSetView } from './option-set-view';
import type { OptionSetConfirmAddProps } from './set-confirmation';
import { formOf, optionSetJson } from './test-form';

vi.mock('./set-confirmation', async (importOriginal) => {
  const { forwardRef } = await import('react');
  return {
    ...(await importOriginal<typeof import('./set-confirmation')>()),
    OptionSetConfirmAdd: forwardRef<HTMLDivElement, OptionSetConfirmAddProps>(
      ({ onConfirm }, ref) => (
        <div ref={ref}>
          <button onClick={() => onConfirm('first')}>Choose First</button>
        </div>
      ),
    ),
  };
});

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('OptionSet edit announcements', () => {
  it('adds the first occurrence of a required radio set without flashing or announcing required', async () => {
    const optionSet = formOf(
      optionSetJson('Choice', { minimum: 1, maximum: 0 }, { minimum: 1, maximum: 1 }, [
        { name: 'first', label: 'First' },
      ]),
    ).getFormItemByName('Choice') as FormOptionSet;
    const propertySet = new PropertyTree().getRoot();
    const { container } = render(
      <FormRenderProvider enabled>
        <ValidationVisibilityProvider visibility="interactive">
          <OptionSetView optionSet={optionSet} propertySet={propertySet} />
        </ValidationVisibilityProvider>
      </FormRenderProvider>,
    );
    const region = screen.getByRole('status');
    expect(screen.queryByText('This field is required')).toBeNull();
    const renderedErrors: string[] = [];
    const observer = new MutationObserver((records) => {
      for (const record of records) {
        for (const node of record.addedNodes) {
          if (node.textContent) renderedErrors.push(node.textContent);
        }
      }
    });
    observer.observe(container, { childList: true, subtree: true });
    try {
      fireEvent.click(screen.getByRole('button', { name: 'Add' }));
      fireEvent.click(screen.getByRole('button', { name: 'Choose First' }));
      await act(() => {
        vi.advanceTimersByTime(500);
      });
      expect(propertySet.getPropertyArray('Choice')?.getSize()).toBe(1);
      expect(propertySet.getPropertyArray('Choice')?.getSet(0)?.getString('_selected')).toBe(
        'first',
      );
      expect(screen.queryByText('This field is required')).toBeNull();
      expect(renderedErrors.join(' ')).not.toContain('This field is required');
      expect(region.textContent).toBe('\u00a0');
    } finally {
      observer.disconnect();
    }
  });
});
