// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/preact';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { InputTypeRegistryProvider } from '../context/input-type-registry-context';
import { ServerErrorsProvider } from '../context/server-errors';
import {
  type ValidationVisibility,
  ValidationVisibilityProvider,
} from '../context/validation-visibility';
import { PropertyTree } from '../data';
import { registerBuiltInTypes } from '../register-built-in-types';
import { InputTypeRegistry } from '../registry';
import { InputBuilder, InputTypeName, Occurrences } from '../schema';
import { InputField } from './input-field';

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const advance = (ms = 500) =>
  act(() => {
    vi.advanceTimersByTime(ms);
  });

function setup(
  type: 'ComboBox' | 'Tag',
  { values = ['valid'], minimum = 1, maximum = 0, regexp = '', maxLength = -1 } = {},
) {
  const input = new InputBuilder()
    .setName('title')
    .setInputType(new InputTypeName(type, false))
    .setLabel('Title')
    .setOccurrences(Occurrences.minmax(minimum, maximum))
    .setInputTypeConfig({ options: [{ label: 'Valid', value: 'valid' }], regexp, maxLength })
    .build();
  const propertySet = new PropertyTree().getRoot();
  for (const value of values) propertySet.addString('title', value);
  const registry = new InputTypeRegistry();
  registerBuiltInTypes(registry);

  function Harness({
    visibility = 'all',
    serverError,
  }: {
    visibility?: ValidationVisibility;
    serverError?: string;
  }) {
    const [cleared, setCleared] = useState(false);
    return (
      <InputTypeRegistryProvider registry={registry}>
        <ValidationVisibilityProvider visibility={visibility}>
          <ServerErrorsProvider
            entries={serverError && !cleared ? [{ path: 'title', message: serverError }] : []}
            clear={() => setCleared(true)}
            clearField={() => setCleared(true)}
          >
            <InputField input={input} propertySet={propertySet} enabled />
          </ServerErrorsProvider>
        </ValidationVisibilityProvider>
      </InputTypeRegistryProvider>
    );
  }

  return { Harness, propertySet };
}

function getRegion(container: Element): HTMLElement {
  const region = container.querySelector<HTMLElement>('[data-component="LiveAnnouncement"]');
  expect(region).not.toBeNull();
  return region!;
}

async function reorderTags(container: Element, method: 'keyboard' | 'drag'): Promise<void> {
  const handles = container.querySelectorAll<HTMLButtonElement>('[data-tag-drag]');
  expect(handles).toHaveLength(2);
  const first = handles[0]!;
  if (method === 'keyboard') {
    first.focus();
    fireEvent.keyDown(first, { key: ' ', code: 'Space' });
    await advance(20);
    expect(first.getAttribute('aria-pressed')).toBe('true');
    fireEvent.keyDown(first, { key: 'ArrowRight', code: 'ArrowRight' });
    fireEvent.keyDown(first, { key: 'Escape', code: 'Escape' });
    return;
  }

  handles.forEach((handle, index) => {
    vi.spyOn(handle.closest('li')!, 'getBoundingClientRect').mockReturnValue(
      new DOMRect(index * 120, 0, 100, 30),
    );
  });
  fireEvent.mouseDown(first, { button: 0, clientX: 10, clientY: 10 });
  fireEvent.mouseMove(document, { buttons: 1, clientX: 20, clientY: 10 });
  await advance(20);
  expect(first.getAttribute('aria-pressed')).toBe('true');
  fireEvent.mouseMove(document, { buttons: 1, clientX: 140, clientY: 10 });
  await advance(20);
  fireEvent.mouseUp(document, { button: 0, clientX: 140, clientY: 10 });
}

describe.each(['ComboBox', 'Tag'] as const)('%s count announcements', (type) => {
  it.each([
    ['interactive', 0, 'Min 1 valid occurrence(s) required'],
    ['all', 0, 'Min 1 valid occurrence(s) required'],
    ['interactive', 1, 'This field is required'],
    ['all', 1, 'This field is required'],
  ] as const)(
    'announces the visible error after removing the last value under %s with maximum %i',
    async (visibility, maximum, message) => {
      const { Harness, propertySet } = setup(type, { maximum });
      const { container } = render(<Harness visibility={visibility} />);
      const region = getRegion(container);
      expect(screen.queryByText(message)).toBeNull();
      fireEvent.click(screen.getByRole('button', { name: 'Remove occurrence' }));
      await advance();

      expect(propertySet.getStrings('title')).toEqual([]);
      expect(screen.getAllByText(message)).toHaveLength(1);
      const error = screen.getByText(message).closest('[data-component="FieldError"]');
      expect(error?.parentElement?.dataset.component).toBe(
        visibility === 'all' ? 'InputField' : `${type}Input`,
      );
      expect(region.textContent).toBe(`Title: ${message}`);
    },
  );

  it('keeps switching to all silent when it reveals an error', async () => {
    const { Harness } = setup(type, { values: [] });
    const { container, rerender } = render(<Harness visibility="interactive" />);
    const region = getRegion(container);
    expect(screen.queryByText('Min 1 valid occurrence(s) required')).toBeNull();
    await advance();
    expect(region.textContent).toBe('\u00a0');

    rerender(<Harness visibility="all" />);
    expect(screen.getByText('Min 1 valid occurrence(s) required')).toBeDefined();
    await advance();
    expect(region.textContent).toBe('\u00a0');
  });
});

describe('Tag count message source', () => {
  it('announces the rendered parent error when a hidden value suppresses the local count error', async () => {
    const { Harness, propertySet } = setup('Tag', { values: ['valid', ','], minimum: 2 });
    const { container } = render(<Harness />);
    const region = getRegion(container);
    expect(screen.queryByText('Min 2 valid occurrence(s) required')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Remove occurrence' }));
    await advance();

    expect(propertySet.getStrings('title')).toEqual([',']);
    const error = screen.getByText('Min 2 valid occurrence(s) required');
    expect(error.closest('[data-component="FieldError"]')?.parentElement?.dataset.component).toBe(
      'InputField',
    );
    expect(region.textContent).toBe('Title: Min 2 valid occurrence(s) required');
  });

  it('does not announce a local count error when hidden invalid data suppresses the parent error', async () => {
    const { Harness, propertySet } = setup('Tag', {
      values: ['valid', ' '],
      regexp: '^[a-z]+$',
    });
    const { container } = render(<Harness />);
    const region = getRegion(container);
    fireEvent.click(screen.getByRole('button', { name: 'Remove occurrence' }));
    await advance();

    expect(propertySet.getStrings('title')).toEqual([' ']);
    expect(container.querySelector('[data-component="FieldError"]')).toBeNull();
    expect(region.textContent).toBe('\u00a0');
  });
});

describe.each(['keyboard', 'drag'] as const)('Tag %s reorder announcements', (method) => {
  it('keeps a changed first visible error silent while reordering the stored values', async () => {
    const { Harness, propertySet } = setup('Tag', {
      values: ['bad1', 'toolong'],
      regexp: '^[a-z]+$',
      maxLength: 5,
    });
    const { container } = render(<Harness />);
    const region = getRegion(container);
    expect(screen.getByText('Invalid value entered')).toBeDefined();
    await reorderTags(container, method);
    await advance();

    expect(propertySet.getStrings('title')).toEqual(['toolong', 'bad1']);
    expect(screen.getByText('Text is too long')).toBeDefined();
    expect(region.textContent).toBe('\u00a0');
  });

  it.each(['interactive', 'all'] as const)(
    'keeps a count error exposed by clearing server errors silent under %s',
    async (visibility) => {
      const { Harness, propertySet } = setup('Tag', {
        values: ['alpha', 'beta'],
        minimum: 3,
      });
      const { container } = render(
        <Harness visibility={visibility} serverError="Rejected by server" />,
      );
      const region = getRegion(container);
      expect(screen.getByText('Rejected by server')).toBeDefined();
      if (visibility === 'interactive') {
        fireEvent.focusOut(container.querySelector('input[aria-label="Title"]')!);
        expect(screen.queryByText('Min 3 valid occurrence(s) required')).toBeNull();
      }
      await reorderTags(container, method);
      await advance();

      expect(propertySet.getStrings('title')).toEqual(['beta', 'alpha']);
      expect(screen.queryByText('Rejected by server')).toBeNull();
      expect(screen.getAllByText('Min 3 valid occurrence(s) required')).toHaveLength(1);
      expect(region.textContent).toBe('\u00a0');
    },
  );
});
