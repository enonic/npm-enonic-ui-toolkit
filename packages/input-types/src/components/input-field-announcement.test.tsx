// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/preact';
import { useEffect, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { InputTypeRegistryProvider } from '../context/input-type-registry-context';
import { ServerErrorsProvider } from '../context/server-errors';
import {
  type ValidationVisibility,
  ValidationVisibilityProvider,
} from '../context/validation-visibility';
import { PropertyTree, ValueTypes } from '../data';
import { TextLineDescriptor } from '../descriptor/text-line-descriptor';
import { InputTypeRegistry } from '../registry';
import { InputBuilder, InputTypeName, Occurrences } from '../schema';
import { InputField } from './input-field';
import type { SortableGridListProps } from './sortable-grid-list';
import { TextLineInput, type TextLineInputProps } from './text-line-input';

vi.mock('./sortable-grid-list', () => ({
  SortableGridList: ({
    items,
    keyExtractor,
    renderItem,
    onMove,
  }: SortableGridListProps<unknown>) => (
    <div>
      <button onClick={() => onMove(0, 1)}>Move first</button>
      {items.map((item, index) => (
        <div key={keyExtractor(item, index)}>
          {renderItem({
            item,
            index,
            isDragging: false,
            isDragActive: false,
            isFocused: false,
            isMovable: true,
          })}
        </div>
      ))}
    </div>
  ),
}));

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const advance = (ms = 500) =>
  act(() => {
    vi.advanceTimersByTime(ms);
  });

function setup({
  values = ['valid'],
  multiple = false,
  echoOnMount = false,
  regexp = '',
  maxLength = -1,
  minimum = 1,
  descriptor = TextLineDescriptor,
} = {}) {
  const input = new InputBuilder()
    .setName('title')
    .setInputType(new InputTypeName('TextLine', false))
    .setLabel('Title')
    .setOccurrences(Occurrences.minmax(minimum, multiple ? 0 : 1))
    .setHelpText('')
    .setInputTypeConfig({ regexp, maxLength })
    .build();
  const propertySet = new PropertyTree().getRoot();
  for (const value of values) propertySet.addString('title', value);
  const types = new InputTypeRegistry();
  function EchoInput(props: TextLineInputProps) {
    useEffect(() => {
      props.onChange(props.value, props.value.getString() ?? '');
    }, []);
    return <TextLineInput {...props} />;
  }
  types.registerType({
    mode: 'list',
    descriptor,
    component: echoOnMount ? EchoInput : TextLineInput,
  });

  function Harness({
    visibility = 'all',
    serverError,
  }: {
    visibility?: ValidationVisibility;
    serverError?: string;
  }) {
    const [cleared, setCleared] = useState(false);
    return (
      <div role="dialog" aria-modal="true">
        <InputTypeRegistryProvider registry={types}>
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
      </div>
    );
  }
  return { Harness, propertySet };
}

describe('InputField edit announcements', () => {
  it('speaks once for an edit, repeats after correction, and stays inside the modal', async () => {
    const { Harness } = setup();
    render(<Harness />);
    const field = screen.getByRole('textbox');
    const region = screen.getByRole('status');
    field.focus();
    fireEvent.input(field, { target: { value: '' } });
    await advance();
    expect(region.textContent).toBe('Title: This field is required');
    expect(document.activeElement).toBe(field);
    expect(screen.getByRole('dialog').contains(region)).toBe(true);
    const errorId = field.getAttribute('aria-describedby')!;
    expect(document.getElementById(errorId)?.getAttribute('aria-live')).toBeNull();
    fireEvent.input(field, { target: { value: 'valid again' } });
    await advance();
    expect(region.textContent).toBe('\u00a0');
    fireEvent.input(field, { target: { value: '' } });
    await advance();
    expect(region.textContent).toBe('Title: This field is required');
  });

  it('keeps opening and errors revealed by Save silent', async () => {
    const { Harness } = setup({ values: [''] });
    const { rerender } = render(<Harness visibility="interactive" />);
    const region = screen.getByRole('status');
    await advance();
    expect(screen.queryByText('This field is required')).toBeNull();
    expect(region.textContent).toBe('\u00a0');
    rerender(<Harness visibility="all" />);
    await advance();
    expect(screen.getByText('This field is required')).toBeDefined();
    expect(region.textContent).toBe('\u00a0');
  });

  it('keeps an error revealed by blur under interactive visibility silent', async () => {
    const { Harness } = setup({ values: [''] });
    render(<Harness visibility="interactive" />);
    const region = screen.getByRole('status');
    expect(screen.queryByText('This field is required')).toBeNull();
    fireEvent.focusOut(screen.getByRole('textbox'));
    await advance();
    expect(screen.getByText('This field is required')).toBeDefined();
    expect(region.textContent).toBe('\u00a0');
  });

  it('keeps an arriving server error silent', async () => {
    const { Harness } = setup();
    const { rerender } = render(<Harness />);
    const region = screen.getByRole('status');
    rerender(<Harness serverError="Rejected by server" />);
    await advance();
    expect(screen.getByText('Rejected by server')).toBeDefined();
    expect(region.textContent).toBe('\u00a0');
  });

  it('cancels pending local speech when a server error replaces it before the delay ends', async () => {
    const { Harness } = setup();
    const { rerender } = render(<Harness />);
    const region = screen.getByRole('status');
    fireEvent.input(screen.getByRole('textbox'), { target: { value: '' } });
    expect(screen.getByText('This field is required')).toBeDefined();
    await advance(200);
    expect(region.textContent).toBe('\u00a0');

    rerender(<Harness serverError="Rejected by server" />);
    expect(screen.getByText('Rejected by server')).toBeDefined();
    expect(screen.queryByText('This field is required')).toBeNull();
    await advance(300);
    expect(region.textContent).toBe('\u00a0');
    await advance();
    expect(region.textContent).toBe('\u00a0');
  });

  it('cancels pending speech when visibility hides its error without an edit', async () => {
    const { Harness } = setup();
    const { rerender } = render(<Harness />);
    const region = screen.getByRole('status');
    fireEvent.input(screen.getByRole('textbox'), { target: { value: '' } });
    expect(screen.getByText('This field is required')).toBeDefined();
    await advance(200);

    rerender(<Harness visibility="none" />);
    expect(screen.queryByText('This field is required')).toBeNull();
    await advance(300);
    expect(region.textContent).toBe('\u00a0');
  });

  it("preserves another row's pending speech and its original deadline during correction", async () => {
    const { Harness } = setup({
      values: ['bad1', 'valid'],
      multiple: true,
      regexp: '^[a-z]+$',
      maxLength: 5,
    });
    render(<Harness />);
    const region = screen.getByRole('status');
    const [first, second] = screen.getAllByRole('textbox');
    fireEvent.input(second!, { target: { value: 'toolong' } });
    expect(screen.getByText('Invalid value entered')).toBeDefined();
    expect(screen.getByText('Text is too long')).toBeDefined();
    await advance(200);

    fireEvent.input(first!, { target: { value: 'valid' } });
    expect(screen.queryByText('Invalid value entered')).toBeNull();
    expect(screen.getByText('Text is too long')).toBeDefined();
    await advance(299);
    expect(region.textContent).toBe('\u00a0');
    await advance(1);
    expect(region.textContent).toBe('Title: Text is too long');
  });

  it('keeps a local error caused by an external value change silent', async () => {
    const { Harness, propertySet } = setup({ regexp: '^[a-z]+$' });
    render(<Harness />);
    const region = screen.getByRole('status');
    expect(screen.queryByText('Invalid value entered')).toBeNull();
    await act(() => {
      propertySet.setString('title', 0, 'bad1');
    });
    await advance();
    expect(screen.getByText('Invalid value entered')).toBeDefined();
    expect(region.textContent).toBe('\u00a0');
  });

  it('speaks the local error created by the edit that clears a server error', async () => {
    const { Harness } = setup();
    render(<Harness serverError="Rejected by server" />);
    const region = screen.getByRole('status');
    await advance();
    expect(region.textContent).toBe('\u00a0');
    fireEvent.input(screen.getByRole('textbox'), { target: { value: '' } });
    await advance();
    expect(screen.queryByText('Rejected by server')).toBeNull();
    expect(region.textContent).toBe('Title: This field is required');
  });

  it('does not speak errors that only move to another index', async () => {
    const { Harness } = setup({
      values: ['bad1', 'toolong'],
      multiple: true,
      regexp: '^[a-z]+$',
      maxLength: 5,
    });
    render(<Harness />);
    const region = screen.getByRole('status');
    expect(screen.getByText('Invalid value entered')).toBeDefined();
    expect(screen.getByText('Text is too long')).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: 'Move first' }));
    await advance();
    expect(screen.getAllByRole<HTMLInputElement>('textbox').map((field) => field.value)).toEqual([
      'toolong',
      'bad1',
    ]);
    expect(screen.getByText('Invalid value entered')).toBeDefined();
    expect(screen.getByText('Text is too long')).toBeDefined();
    expect(region.textContent).toBe('\u00a0');
    fireEvent.click(screen.getAllByRole('button', { name: 'Remove occurrence' })[0]!);
    await advance();
    expect(screen.getByText('Invalid value entered')).toBeDefined();
    expect(screen.queryByText('Text is too long')).toBeNull();
    expect(region.textContent).toBe('\u00a0');
  });

  it('keeps a local error exposed by clearing server errors during reorder silent', async () => {
    const { Harness } = setup({ values: ['bad1', 'valid'], multiple: true, regexp: '^[a-z]+$' });
    render(<Harness serverError="Rejected by server" />);
    const region = screen.getByRole('status');
    expect(screen.getByText('Rejected by server')).toBeDefined();
    expect(screen.queryByText('Invalid value entered')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Move first' }));
    await advance();
    expect(screen.queryByText('Rejected by server')).toBeNull();
    expect(screen.getByText('Invalid value entered')).toBeDefined();
    expect(region.textContent).toBe('\u00a0');
  });

  it.each(['Add', 'Remove'])(
    "keeps another row's exposed local error silent on %s",
    async (action) => {
      const { Harness } = setup({
        values: ['bad1', 'valid', 'valid'],
        multiple: true,
        regexp: '^[a-z]+$',
      });
      render(<Harness serverError="Rejected by server" />);
      const region = screen.getByRole('status');
      expect(screen.getByText('Rejected by server')).toBeDefined();
      expect(screen.queryByText('Invalid value entered')).toBeNull();

      fireEvent.click(
        action === 'Add'
          ? screen.getByRole('button', { name: 'Add' })
          : screen.getAllByRole('button', { name: 'Remove occurrence' })[2]!,
      );
      await advance();

      expect(screen.getAllByRole('textbox')).toHaveLength(action === 'Add' ? 4 : 2);
      expect(screen.queryByText('Rejected by server')).toBeNull();
      expect(screen.getByText('Invalid value entered')).toBeDefined();
      expect(region.textContent).toBe('\u00a0');
    },
  );

  it("announces an added occurrence's own error when another row's local error is exposed", async () => {
    const { Harness } = setup({
      values: ['bad1', 'valid', 'valid'],
      multiple: true,
      regexp: '^[a-z]+$',
      maxLength: 5,
      descriptor: {
        ...TextLineDescriptor,
        createInitialValue: () => ValueTypes.STRING.newValue('toolong'),
      },
    });
    render(<Harness serverError="Rejected by server" />);
    const region = screen.getByRole('status');
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    await advance();

    expect(screen.getAllByRole('textbox')).toHaveLength(4);
    expect(screen.queryByText('Rejected by server')).toBeNull();
    expect(screen.getByText('Invalid value entered')).toBeDefined();
    expect(screen.getByText('Text is too long')).toBeDefined();
    expect(region.textContent).toBe('Title: Text is too long');
  });

  it('still announces the count error when removing a value breaches the minimum', async () => {
    const { Harness } = setup({ values: ['valid', 'valid', ''], multiple: true, minimum: 2 });
    render(<Harness />);
    const region = screen.getByRole('status');
    expect(screen.queryByText('Min 2 valid occurrence(s) required')).toBeNull();
    fireEvent.click(screen.getAllByRole('button', { name: 'Remove occurrence' })[0]!);
    await advance();

    expect(screen.getAllByRole('textbox')).toHaveLength(2);
    expect(screen.getByText('Min 2 valid occurrence(s) required')).toBeDefined();
    expect(region.textContent).toBe('Title: Min 2 valid occurrence(s) required');
  });

  it('keeps a no-op onChange fired during mount silent', async () => {
    const { Harness } = setup({ values: [''], echoOnMount: true });
    render(<Harness visibility="interactive" />);
    await advance();
    expect(screen.getByText('This field is required')).toBeDefined();
    expect(screen.getByRole('status').textContent).toBe('\u00a0');
  });
});
