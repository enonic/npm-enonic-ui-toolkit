// @vitest-environment happy-dom
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/preact';
import userEvent, { type UserEvent } from '@testing-library/user-event';
import { type ReactElement, useEffect, useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { FilterField } from './filter-fields';
import { FilterInput } from './filter-input';
import { EMPTY_FILTER, type FilterQuery, textOf } from './filter-query';

const ID_PROVIDER: FilterField = {
  id: 'idProvider',
  label: 'ID provider',
  values: [
    { id: 'ldap', label: 'Company directory', count: 7 },
    { id: 'entraid', label: 'Entra ID', count: 3 },
    { id: 'guests', label: 'Guests', count: 0 },
  ],
};

const STATUS: FilterField = {
  id: 'status',
  label: 'Status',
  multiple: false,
  values: [
    { id: 'enabled', label: 'Enabled' },
    { id: 'disabled', label: 'Disabled' },
  ],
};

const SCOPE: FilterField = {
  id: 'scope',
  label: 'Scope',
  notice: 'Projects could not be loaded',
  values: [
    { id: 'system', label: 'System roles', count: 2 },
    { id: 'project:intranet', label: 'intranet', count: 1, group: 'Project roles' },
  ],
};

type HarnessProps = {
  fields?: readonly FilterField[];
  initial?: FilterQuery;
  autoSearch?: boolean | number;
  onChange?: (query: FilterQuery) => void;
  /** Hands out the setter of the query, for a change that comes from outside with no click. */
  expose?: (set: (query: FilterQuery) => void) => void;
};

const Harness = ({
  fields = [ID_PROVIDER, STATUS],
  initial = EMPTY_FILTER,
  autoSearch,
  onChange,
  expose,
}: HarnessProps): ReactElement => {
  const [query, setQuery] = useState<FilterQuery>(initial);
  expose?.(setQuery);

  return (
    <div>
      <button type="button">Elsewhere</button>
      <button type="button" onClick={() => setQuery(EMPTY_FILTER)}>
        Reset
      </button>
      <FilterInput
        fields={fields}
        autoSearch={autoSearch}
        value={query}
        onChange={(next) => {
          setQuery(next);
          onChange?.(next);
        }}
        placeholder="Search users"
      />
    </div>
  );
};

type Mounted = {
  user: UserEvent;
  input: HTMLInputElement;
  tags: () => string[];
};

function mount(props: HarnessProps = {}): Mounted {
  render(<Harness {...props} />);
  const user = userEvent.setup();
  const input = screen.getByRole('combobox');
  if (!(input instanceof HTMLInputElement)) {
    throw new Error('The filter renders no text input');
  }

  return {
    user,
    input,
    tags: () =>
      screen
        .queryAllByRole('button', { name: /^Remove / })
        .map((cross) => cross.getAttribute('aria-label')?.replace(/^Remove /, '') ?? ''),
  };
}

const listbox = (): HTMLElement | null => screen.queryByRole('listbox');
const apply = (): HTMLButtonElement =>
  screen.getByRole<HTMLButtonElement>('button', { name: 'Apply' });
const attr = (element: Element | null, name: string): string | null =>
  element?.getAttribute(name) ?? null;
const options = (): string[] =>
  screen
    .queryAllByRole('option')
    .map((option) => option.textContent?.replace(/\(\d+\)$/, '') ?? '');

afterEach(cleanup);

describe('FilterInput', () => {
  describe('opening', () => {
    it('opens the fields on a click, not on focus alone', async () => {
      const { user, input } = mount();

      input.focus();
      expect(listbox()).toBeNull();

      await user.click(input);
      expect(options()).toEqual(['ID provider', 'Status']);
    });

    it('opens on a keystroke and narrows the fields by it', async () => {
      const { user, input } = mount();

      await user.type(input, 'stat');
      expect(options()).toEqual(['Status']);
    });

    it('takes a click on the box as a click on the input', async () => {
      const { user, input } = mount();
      const box = document.querySelector('[data-component="FilterInput"]');
      if (!(box instanceof HTMLElement)) {
        throw new Error('The filter renders no box');
      }

      await user.click(box);
      expect(document.activeElement).toBe(input);
      expect(listbox()).not.toBeNull();
    });

    it('stays closed when there are no fields and nothing is typed', async () => {
      const { user, input } = mount({ fields: [] });

      await user.click(input);
      expect(listbox()).toBeNull();
    });
  });

  describe('placeholder', () => {
    it('invites a search only while the filter holds no tag', async () => {
      const { user, input } = mount();
      expect(input.placeholder).toBe('Search users');

      await user.type(input, 'alice{Enter}');
      expect(input.placeholder).toBe('');
      expect(attr(input, 'aria-label')).toBe('Search users');

      await user.type(input, 'ID provider:');
      expect(input.placeholder).toBe('');

      await user.click(screen.getByRole('button', { name: 'Clear the filter' }));
      expect(input.placeholder).toBe('Search users');
    });
  });

  describe('text terms', () => {
    it('adds typed text as a tag on Enter and clears the input', async () => {
      const { user, input, tags } = mount();

      await user.type(input, 'alice{Enter}');
      expect(tags()).toEqual(['alice']);
      expect(input.value).toBe('');
    });

    it('keeps the list closed after Enter takes the text, until the next keystroke', async () => {
      const { user, input, tags } = mount();

      await user.type(input, 'st');
      expect(options()).toEqual(['Status']);

      await user.keyboard('{Enter}');
      expect(tags()).toEqual(['st']);
      expect(listbox()).toBeNull();

      await user.keyboard('i');
      expect(options()).toEqual(['ID provider']);
    });

    it('reads a second spelling of the same word as the same tag, and says nothing of it', async () => {
      const onChange = vi.fn();
      const { user, input, tags } = mount({ onChange });

      await user.type(input, 'Alice{Enter}');
      await user.type(input, 'alice{Enter}');
      expect(tags()).toEqual(['Alice']);
      expect(onChange).toHaveBeenCalledTimes(1);
      expect(input.value).toBe('');
    });

    it('takes the last tag back on Backspace in the empty input', async () => {
      const { user, input, tags } = mount({
        initial: [
          { kind: 'text', text: 'alice' },
          { kind: 'text', text: 'ward' },
        ],
      });

      await user.type(input, '{Backspace}');
      expect(tags()).toEqual(['alice']);
    });
  });

  describe('field terms', () => {
    it('enters a field on pick and shows its values by hits, the empty one disabled', async () => {
      const { user, input } = mount();

      await user.click(input);
      await user.click(screen.getByRole('option', { name: /ID provider/ }));

      expect(options()).toEqual(['Company directory', 'Entra ID', 'Guests']);
      expect(attr(screen.getByRole('option', { name: /Guests/ }), 'aria-disabled')).toBe('true');
      expect(attr(input, 'aria-label')).toBe('ID provider: Pick a value');
      expect(attr(listbox(), 'aria-label')).toBe('ID provider');
      expect(attr(listbox(), 'aria-multiselectable')).toBe('true');
    });

    it('enters a field once its label and a colon are typed', async () => {
      const { user, input } = mount();

      await user.type(input, 'id provider:');
      expect(options()).toEqual(['Company directory', 'Entra ID', 'Guests']);
      expect(input.value).toBe('');
    });

    it('reads a pasted `Field: value` as the field with the value typed', async () => {
      const { user, input, tags } = mount();

      await user.click(input);
      await user.paste('ID provider: entra');
      expect(options()).toEqual(['Entra ID']);

      await user.keyboard('{Enter}');
      expect(tags()).toEqual(['ID provider: Entra ID']);
    });

    it('highlights the first value when the list opens from the input, and the one typed to', async () => {
      const { user, input } = mount();

      await user.type(input, 'ID provider:');
      expect(attr(screen.getByRole('option', { name: /Company directory/ }), 'data-active')).toBe(
        'true',
      );

      await user.type(input, 'entra');
      expect(attr(screen.getByRole('option', { name: /Entra ID/ }), 'data-active')).toBe('true');
    });

    it('highlights no field while a search term is typed', async () => {
      const { user, input } = mount();

      await user.click(input);
      expect(attr(screen.getByRole('option', { name: /ID provider/ }), 'data-active')).toBe('true');

      await user.type(input, 'id');
      expect(attr(screen.getByRole('option', { name: /ID provider/ }), 'data-active')).toBeNull();
    });

    it('picks the value named by typing on Enter, closes the list and leaves the field', async () => {
      const { user, input, tags } = mount();

      await user.type(input, 'ID provider:comp{Enter}');
      expect(tags()).toEqual(['ID provider: Company directory']);
      expect(listbox()).toBeNull();
      expect(input.value).toBe('');
      expect(attr(input, 'aria-label')).toBe('Search users');
      expect(document.activeElement).toBe(input);
    });

    it('ticks a clicked value and narrows nothing until Apply', async () => {
      const onChange = vi.fn();
      const { user, input, tags } = mount({ onChange });

      await user.type(input, 'ID provider:');
      expect(attr(listbox(), 'aria-multiselectable')).toBe('true');
      expect(apply().disabled).toBe(true);

      await user.click(screen.getByRole('option', { name: /Entra ID/ }));
      expect(attr(screen.getByRole('option', { name: /Entra ID/ }), 'aria-selected')).toBe('true');
      expect(tags()).toEqual([]);
      expect(onChange).not.toHaveBeenCalled();
      expect(apply().disabled).toBe(false);

      await user.click(apply());
      expect(tags()).toEqual(['ID provider: Entra ID']);
      expect(listbox()).toBeNull();
      await waitFor(() => expect(document.activeElement).toBe(input));

      await user.click(input);
      expect(options()).toEqual(['ID provider', 'Status']);
    });

    it('keeps the ticks when another tag is taken back', async () => {
      const { user, input } = mount({ initial: [{ kind: 'text', text: 'alice' }] });

      await user.type(input, 'ID provider:');
      await user.click(screen.getByRole('option', { name: /Entra ID/ }));
      await user.click(screen.getByRole('button', { name: 'Remove alice' }));

      expect(attr(screen.getByRole('option', { name: /Entra ID/ }), 'aria-selected')).toBe('true');
      expect(apply().disabled).toBe(false);
    });

    it('drops the ticks when another field is opened, though it holds the same ids', async () => {
      const onChange = vi.fn();
      const twin: FilterField = {
        id: 'twin',
        label: 'Twin',
        values: [
          { id: 'ldap', label: 'Other directory' },
          { id: 'local', label: 'Local' },
        ],
      };
      const { user } = mount({
        fields: [ID_PROVIDER, twin],
        onChange,
        initial: [
          { kind: 'field', field: 'idProvider', values: ['ldap'] },
          { kind: 'field', field: 'twin', values: ['ldap'] },
        ],
      });

      await user.click(
        screen.getByRole('button', { name: 'Change ID provider: Company directory' }),
      );
      await user.click(screen.getByRole('option', { name: /Entra ID/ }));
      await user.click(screen.getByRole('button', { name: 'Change Twin: Other directory' }));

      expect(options()).toEqual(['Other directory', 'Local']);
      expect(apply().disabled).toBe(true);
      expect(onChange).not.toHaveBeenCalled();
    });

    it('keeps the held values in their order on Apply', async () => {
      const onChange = vi.fn();
      const field: FilterField = {
        ...ID_PROVIDER,
        values: [{ id: 'aaa', label: 'First by id', count: 1 }, ...ID_PROVIDER.values],
      };
      const { user } = mount({
        fields: [field],
        onChange,
        initial: [{ kind: 'field', field: 'idProvider', values: ['ldap', 'entraid'] }],
      });

      await user.click(
        screen.getByRole('button', { name: 'Change ID provider: Company directory, Entra ID' }),
      );
      await user.click(screen.getByRole('option', { name: /First by id/ }));
      await user.click(apply());
      expect(onChange).toHaveBeenLastCalledWith([
        { kind: 'field', field: 'idProvider', values: ['ldap', 'entraid', 'aaa'] },
      ]);
    });

    it('opens the values in line with the tag they were opened from', async () => {
      const measure = vi
        .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
        .mockImplementation(function rect(this: HTMLElement) {
          return new DOMRect(0, 0, this.dataset.filterField === undefined ? 222 : 111, 10);
        });
      const { user } = mount({
        initial: [{ kind: 'field', field: 'idProvider', values: ['ldap'] }],
      });

      await user.click(
        screen.getByRole('button', { name: 'Change ID provider: Company directory' }),
      );
      const anchor = document.querySelector<HTMLElement>('[aria-hidden][class*="-inset-y-2"]');
      expect(anchor?.style.width).toBe('111px');
      measure.mockRestore();
    });

    it('measures the tag again when the window is resized with the values open', async () => {
      let width = 111;
      const measure = vi
        .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
        .mockImplementation(function rect(this: HTMLElement) {
          return new DOMRect(0, 0, this.dataset.filterField === undefined ? 222 : width, 10);
        });
      const { user } = mount({
        initial: [{ kind: 'field', field: 'idProvider', values: ['ldap'] }],
      });

      await user.click(
        screen.getByRole('button', { name: 'Change ID provider: Company directory' }),
      );
      const anchor = document.querySelector<HTMLElement>('[aria-hidden][class*="-inset-y-2"]');
      expect(anchor?.style.width).toBe('111px');

      width = 77;
      window.dispatchEvent(new Event('resize'));
      expect(anchor?.style.width).toBe('77px');
      measure.mockRestore();
    });

    it('places the open values again when their tag moves', async () => {
      let left = 200;
      const measure = vi
        .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
        .mockImplementation(function rect(this: HTMLElement) {
          return new DOMRect(this.dataset.filterField === undefined ? 0 : left, 0, 111, 10);
        });
      const onScroll = vi.fn();
      window.addEventListener('scroll', onScroll, true);
      const { user } = mount({
        initial: [
          { kind: 'text', text: 'alice' },
          { kind: 'field', field: 'idProvider', values: ['ldap'] },
        ],
      });

      await user.click(
        screen.getByRole('button', { name: 'Change ID provider: Company directory' }),
      );
      const anchor = document.querySelector<HTMLElement>('[aria-hidden][class*="-inset-y-2"]');
      expect(anchor?.style.left).toBe('200px');
      onScroll.mockClear();

      left = 20;
      await user.click(screen.getByRole('button', { name: 'Remove alice' }));
      expect(anchor?.style.left).toBe('20px');
      expect(onScroll).toHaveBeenCalled();
      expect(listbox()).not.toBeNull();
      window.removeEventListener('scroll', onScroll, true);
      measure.mockRestore();
    });

    it('ticks with Space and applies with Enter from the list, under one tag', async () => {
      const onChange = vi.fn();
      const { user, input, tags } = mount({ onChange });

      await user.type(input, 'ID provider:');
      await user.keyboard('{ArrowDown} {ArrowDown} ');
      expect(tags()).toEqual([]);

      await user.keyboard('{Enter}');
      expect(tags()).toEqual(['ID provider: Company directory, Entra ID']);
      expect(onChange).toHaveBeenCalledTimes(1);
      expect(screen.getByText('Added ID provider: Company directory, Entra ID')).toBeTruthy();
      expect(listbox()).toBeNull();
      await waitFor(() => expect(document.activeElement).toBe(input));

      await user.keyboard('s');
      expect(options()).toEqual(['Status']);
    });

    it('applies what is ticked on Enter in the input, not the highlighted value', async () => {
      const { user, input, tags } = mount();

      await user.type(input, 'ID provider:');
      await user.click(screen.getByRole('option', { name: /Entra ID/ }));
      await user.click(input);
      await user.keyboard('{Enter}');
      expect(tags()).toEqual(['ID provider: Entra ID']);
    });

    it('reaches Apply with Tab from the input once something is ticked', async () => {
      const { user, input, tags } = mount();

      await user.type(input, 'ID provider:');
      await user.click(screen.getByRole('option', { name: /Entra ID/ }));
      await user.click(input);
      await user.keyboard('{Tab}');
      expect(document.activeElement).toBe(apply());

      await user.keyboard('{Enter}');
      expect(tags()).toEqual(['ID provider: Entra ID']);
    });

    it('drops the ticks when the field is left without applying', async () => {
      const onChange = vi.fn();
      const { user, input, tags } = mount({ onChange });

      await user.type(input, 'ID provider:');
      await user.click(screen.getByRole('option', { name: /Entra ID/ }));
      await user.click(input);
      await user.keyboard('{Escape}');
      expect(tags()).toEqual([]);
      expect(onChange).not.toHaveBeenCalled();

      await user.type(input, 'ID provider:');
      expect(attr(screen.getByRole('option', { name: /Entra ID/ }), 'aria-selected')).toBe('false');
    });

    it('opens a field from its tag with the held values ticked, and replaces them on Apply', async () => {
      const { user, tags } = mount({
        initial: [
          { kind: 'field', field: 'idProvider', values: ['ldap'] },
          { kind: 'text', text: 'alice' },
        ],
      });

      const label = screen.getByRole('button', { name: 'Change ID provider: Company directory' });
      expect(attr(label, 'aria-expanded')).toBe('false');

      await user.click(label);
      expect(attr(label, 'aria-expanded')).toBe('true');
      expect(options()).toEqual(['Company directory', 'Entra ID', 'Guests']);
      expect(attr(screen.getByRole('option', { name: /Company directory/ }), 'aria-selected')).toBe(
        'true',
      );

      await user.click(screen.getByRole('option', { name: /Company directory/ }));
      await user.click(screen.getByRole('option', { name: /Entra ID/ }));
      await user.click(apply());
      expect(tags()).toEqual(['ID provider: Entra ID', 'alice']);
      expect(
        screen.getByText('Replaced ID provider: Company directory with ID provider: Entra ID'),
      ).toBeTruthy();
    });

    it('names the field beside the input for a new condition, and not for a tag being changed', async () => {
      const { user, input } = mount({
        initial: [{ kind: 'field', field: 'idProvider', values: ['ldap'] }],
      });

      await user.click(
        screen.getByRole('button', { name: 'Change ID provider: Company directory' }),
      );
      expect(options()).toEqual(['Company directory', 'Entra ID', 'Guests']);
      expect(screen.getAllByText('ID provider:')).toHaveLength(1);

      await user.keyboard('{Escape}');
      await user.type(input, 'ID provider:');
      expect(screen.getAllByText('ID provider:')).toHaveLength(2);
    });

    it('opens a field picked from the list with nothing ticked, and adds a second condition', async () => {
      const onChange = vi.fn();
      const { user, input, tags } = mount({
        onChange,
        initial: [{ kind: 'field', field: 'idProvider', values: ['ldap'] }],
      });

      await user.click(input);
      await user.click(screen.getByRole('option', { name: /ID provider/ }));
      expect(attr(screen.getByRole('option', { name: /Company directory/ }), 'aria-selected')).toBe(
        'false',
      );
      expect(
        attr(
          screen.getByRole('button', { name: 'Change ID provider: Company directory' }),
          'aria-expanded',
        ),
      ).toBe('false');

      await user.click(screen.getByRole('option', { name: /Company directory/ }));
      await user.click(screen.getByRole('option', { name: /Entra ID/ }));
      await user.click(apply());
      expect(tags()).toEqual([
        'ID provider: Company directory',
        'ID provider: Company directory, Entra ID',
      ]);
      expect(onChange).toHaveBeenLastCalledWith([
        { kind: 'field', field: 'idProvider', values: ['ldap'] },
        { kind: 'field', field: 'idProvider', values: ['ldap', 'entraid'] },
      ]);
      expect(screen.getByText('Added ID provider: Company directory, Entra ID')).toBeTruthy();
    });

    it('adds a second condition for a field named by typing', async () => {
      const { user, input, tags } = mount({
        initial: [{ kind: 'field', field: 'idProvider', values: ['ldap'] }],
      });

      await user.type(input, 'ID provider: entra{Enter}');
      expect(tags()).toEqual(['ID provider: Company directory', 'ID provider: Entra ID']);
    });

    it('adds a condition equal to one the query already holds', async () => {
      const { user, input, tags } = mount({
        initial: [{ kind: 'field', field: 'idProvider', values: ['ldap'] }],
      });

      await user.type(input, 'ID provider:');
      await user.click(screen.getByRole('option', { name: /Company directory/ }));
      await user.click(apply());
      expect(tags()).toEqual(['ID provider: Company directory', 'ID provider: Company directory']);

      await user.click(screen.getAllByRole('button', { name: /^Remove ID provider/ })[0]!);
      expect(tags()).toEqual(['ID provider: Company directory']);
    });

    it('changes the condition of the tag it was opened from, and leaves the field’s other one', async () => {
      const { user, tags } = mount({
        initial: [
          { kind: 'field', field: 'idProvider', values: ['ldap'] },
          { kind: 'text', text: 'alice' },
          { kind: 'field', field: 'idProvider', values: ['entraid'] },
        ],
      });

      const second = screen.getByRole('button', { name: 'Change ID provider: Entra ID' });
      await user.click(second);
      expect(attr(second, 'aria-expanded')).toBe('true');
      expect(
        attr(
          screen.getByRole('button', { name: 'Change ID provider: Company directory' }),
          'aria-expanded',
        ),
      ).toBe('false');
      expect(attr(screen.getByRole('option', { name: /Entra ID/ }), 'aria-selected')).toBe('true');
      expect(attr(screen.getByRole('option', { name: /Company directory/ }), 'aria-selected')).toBe(
        'false',
      );

      await user.click(screen.getByRole('option', { name: /Company directory/ }));
      await user.click(apply());
      expect(tags()).toEqual([
        'ID provider: Company directory',
        'alice',
        'ID provider: Entra ID, Company directory',
      ]);
    });

    it('keeps what is ticked for a tag when a tag ahead of it is taken back', async () => {
      const { user, tags } = mount({
        initial: [
          { kind: 'text', text: 'alice' },
          { kind: 'field', field: 'idProvider', values: ['ldap'] },
        ],
      });

      await user.click(
        screen.getByRole('button', { name: 'Change ID provider: Company directory' }),
      );
      await user.click(screen.getByRole('option', { name: /Entra ID/ }));
      await user.click(screen.getByRole('button', { name: 'Remove alice' }));
      expect(attr(screen.getByRole('option', { name: /Entra ID/ }), 'aria-selected')).toBe('true');

      await user.click(apply());
      expect(tags()).toEqual(['ID provider: Company directory, Entra ID']);
    });

    it('changes the second of two equal tags, and keeps its ticks when the first is taken back', async () => {
      const equal = { kind: 'field', field: 'idProvider', values: ['ldap'] } as const;
      const { user, tags } = mount({ initial: [equal, equal] });

      const labels = screen.getAllByRole('button', {
        name: 'Change ID provider: Company directory',
      });
      await user.click(labels[1]!);
      expect(labels.map((label) => attr(label, 'aria-expanded'))).toEqual(['false', 'true']);

      await user.click(screen.getByRole('option', { name: /Entra ID/ }));
      await user.click(
        screen.getAllByRole('button', { name: 'Remove ID provider: Company directory' })[0]!,
      );
      expect(attr(screen.getByRole('option', { name: /Entra ID/ }), 'aria-selected')).toBe('true');

      await user.click(apply());
      expect(tags()).toEqual(['ID provider: Company directory, Entra ID']);
    });

    it('keeps what is ticked when the open tag is clicked again', async () => {
      const { user } = mount({
        initial: [{ kind: 'field', field: 'idProvider', values: ['ldap'] }],
      });

      const label = screen.getByRole('button', { name: 'Change ID provider: Company directory' });
      await user.click(label);
      await user.click(screen.getByRole('option', { name: /Entra ID/ }));
      await user.click(label);
      expect(attr(screen.getByRole('option', { name: /Entra ID/ }), 'aria-selected')).toBe('true');
    });

    it('closes the values when the tag they were opened from is taken back', async () => {
      const equal = { kind: 'field', field: 'idProvider', values: ['ldap'] } as const;
      const { user, tags } = mount({ initial: [equal, equal] });

      await user.click(
        screen.getAllByRole('button', { name: 'Change ID provider: Company directory' })[0]!,
      );
      await user.click(
        screen.getAllByRole('button', { name: 'Remove ID provider: Company directory' })[0]!,
      );
      expect(tags()).toEqual(['ID provider: Company directory']);
      expect(listbox()).toBeNull();
    });

    it('closes the values of a tag when the query is reset from outside', async () => {
      let set: (query: FilterQuery) => void = () => {};
      const { user, input } = mount({
        initial: [{ kind: 'field', field: 'idProvider', values: ['ldap'] }],
        expose: (setter) => {
          set = setter;
        },
      });

      await user.click(
        screen.getByRole('button', { name: 'Change ID provider: Company directory' }),
      );
      expect(listbox()).not.toBeNull();

      await act(() => set(EMPTY_FILTER));
      await waitFor(() => expect(listbox()).toBeNull());
      expect(attr(input, 'aria-label')).toBe('Search users');
    });

    it('never applies to another tag that an outside change moved into the place of the open one', async () => {
      let set: (query: FilterQuery) => void = () => {};
      const onChange = vi.fn();
      const { user, tags } = mount({
        onChange,
        initial: [
          { kind: 'text', text: 'alice' },
          { kind: 'field', field: 'idProvider', values: ['ldap'] },
          { kind: 'field', field: 'idProvider', values: ['entraid'] },
        ],
        expose: (setter) => {
          set = setter;
        },
      });

      await user.click(
        screen.getByRole('button', { name: 'Change ID provider: Company directory' }),
      );
      await user.click(screen.getByRole('option', { name: /Entra ID/ }));
      await act(() =>
        set([
          { kind: 'field', field: 'idProvider', values: ['ldap'] },
          { kind: 'field', field: 'idProvider', values: ['entraid'] },
        ]),
      );

      await waitFor(() => expect(listbox()).toBeNull());
      expect(tags()).toEqual(['ID provider: Company directory', 'ID provider: Entra ID']);
      expect(onChange).not.toHaveBeenCalled();
    });

    it('closes the values when an outside change takes back one of two equal tags', async () => {
      let set: (query: FilterQuery) => void = () => {};
      const onChange = vi.fn();
      const equal = { kind: 'field', field: 'idProvider', values: ['ldap'] } as const;
      const { user, tags } = mount({
        onChange,
        initial: [equal, equal],
        expose: (setter) => {
          set = setter;
        },
      });

      await user.click(
        screen.getAllByRole('button', { name: 'Change ID provider: Company directory' })[0]!,
      );
      await user.click(screen.getByRole('option', { name: /Entra ID/ }));
      await act(() => set([equal]));

      await waitFor(() => expect(listbox()).toBeNull());
      expect(tags()).toEqual(['ID provider: Company directory']);
      expect(onChange).not.toHaveBeenCalled();
    });

    it('keeps what is ticked when an outside change hands the same values back in another order', async () => {
      let set: (query: FilterQuery) => void = () => {};
      const { user, tags } = mount({
        initial: [{ kind: 'field', field: 'idProvider', values: ['ldap', 'entraid'] }],
        expose: (setter) => {
          set = setter;
        },
      });

      await user.click(
        screen.getByRole('button', { name: 'Change ID provider: Company directory, Entra ID' }),
      );
      await user.click(screen.getByRole('option', { name: /Entra ID/ }));
      await act(() => set([{ kind: 'field', field: 'idProvider', values: ['entraid', 'ldap'] }]));
      expect(attr(screen.getByRole('option', { name: /Entra ID/ }), 'aria-selected')).toBe('false');

      await user.click(apply());
      expect(tags()).toEqual(['ID provider: Company directory']);
    });

    it('goes on with a tag that an outside change left where it was', async () => {
      let set: (query: FilterQuery) => void = () => {};
      const { user, tags } = mount({
        initial: [{ kind: 'field', field: 'idProvider', values: ['ldap'] }],
        expose: (setter) => {
          set = setter;
        },
      });

      await user.click(
        screen.getByRole('button', { name: 'Change ID provider: Company directory' }),
      );
      await user.click(screen.getByRole('option', { name: /Entra ID/ }));
      await act(() =>
        set([
          { kind: 'field', field: 'idProvider', values: ['ldap'] },
          { kind: 'text', text: 'alice' },
        ]),
      );
      expect(attr(screen.getByRole('option', { name: /Entra ID/ }), 'aria-selected')).toBe('true');

      await user.click(apply());
      expect(tags()).toEqual(['ID provider: Company directory, Entra ID', 'alice']);
    });

    it('takes the condition out when every value is unticked and applied', async () => {
      const { user, tags } = mount({
        initial: [{ kind: 'field', field: 'idProvider', values: ['ldap'] }],
      });

      await user.click(
        screen.getByRole('button', { name: 'Change ID provider: Company directory' }),
      );
      await user.click(screen.getByRole('option', { name: /Company directory/ }));
      await user.click(apply());
      expect(tags()).toEqual([]);
      expect(screen.getByText('Removed ID provider: Company directory')).toBeTruthy();
    });

    it('is done with the field on Enter with nothing ticked, in the list or the input', async () => {
      const onChange = vi.fn();
      const { user, input, tags } = mount({ onChange });

      await user.type(input, 'ID provider:');
      await user.keyboard('{ArrowDown}{ArrowDown}{Enter}');
      expect(tags()).toEqual([]);
      expect(listbox()).toBeNull();
      await waitFor(() => expect(document.activeElement).toBe(input));

      await user.type(input, 'ID provider:{Enter}');
      expect(tags()).toEqual([]);
      expect(listbox()).toBeNull();
      expect(attr(input, 'aria-label')).toBe('Search users');
      expect(onChange).not.toHaveBeenCalled();
    });

    it('leaves a value the condition holds alone when it is named again', async () => {
      const { user, input, tags } = mount({
        initial: [{ kind: 'field', field: 'idProvider', values: ['ldap'] }],
      });

      await user.click(
        screen.getByRole('button', { name: 'Change ID provider: Company directory' }),
      );
      await user.type(input, 'comp{Enter}');
      expect(tags()).toEqual(['ID provider: Company directory']);
      expect(listbox()).toBeNull();
    });

    it('leaves a field that holds values alone on Enter with nothing changed', async () => {
      const onChange = vi.fn();
      const { user, input, tags } = mount({
        onChange,
        initial: [{ kind: 'field', field: 'idProvider', values: ['ldap'] }],
      });

      await user.type(input, 'ID provider:{Enter}');
      expect(tags()).toEqual(['ID provider: Company directory']);
      expect(listbox()).toBeNull();
      expect(attr(input, 'aria-label')).toBe('Search users');

      await user.type(input, 'ID provider:');
      await user.keyboard('{ArrowDown}{ArrowDown}{Enter}');
      expect(tags()).toEqual(['ID provider: Company directory']);
      expect(listbox()).toBeNull();
      expect(onChange).not.toHaveBeenCalled();
      await waitFor(() => expect(document.activeElement).toBe(input));
    });

    it('picks with Enter alone where a pick is taken at once: Space does nothing', async () => {
      const { user, input, tags } = mount();

      await user.click(input);
      await user.keyboard('{ArrowDown}{ArrowDown} ');
      expect(options()).toEqual(['ID provider', 'Status']);
      expect(attr(input, 'aria-label')).toBe('Search users');

      await user.keyboard('{Enter}');
      expect(options()).toEqual(['Enabled', 'Disabled']);

      await user.keyboard('{ArrowDown}{ArrowDown} ');
      expect(tags()).toEqual([]);
      expect(listbox()).not.toBeNull();

      await user.keyboard('{Enter}');
      expect(tags()).toEqual(['Status: Disabled']);
    });

    it('leaves the held value of a single-choice field alone on Enter', async () => {
      const { user, tags } = mount({
        initial: [{ kind: 'field', field: 'status', values: ['enabled'] }],
      });

      await user.click(screen.getByRole('button', { name: 'Change Status: Enabled' }));
      await user.keyboard('{Enter}');
      expect(tags()).toEqual(['Status: Enabled']);
      expect(listbox()).toBeNull();
    });

    it('adds a single-choice field a second time, with the same value or another', async () => {
      const { user, input, tags } = mount({
        initial: [{ kind: 'field', field: 'status', values: ['enabled'] }],
      });

      await user.type(input, 'Status:{Enter}');
      await user.type(input, 'Status: dis{Enter}');
      expect(tags()).toEqual(['Status: Enabled', 'Status: Enabled', 'Status: Disabled']);
    });

    it('swaps the value of a single-choice field', async () => {
      const { user, input, tags } = mount({
        initial: [{ kind: 'field', field: 'status', values: ['enabled'] }],
      });

      await user.click(screen.getByRole('button', { name: 'Change Status: Enabled' }));
      expect(attr(listbox(), 'aria-multiselectable')).toBeNull();

      await user.click(screen.getByRole('option', { name: /Disabled/ }));
      expect(tags()).toEqual(['Status: Disabled']);
      expect(screen.getByText('Replaced Status: Enabled with Status: Disabled')).toBeTruthy();
      expect(listbox()).toBeNull();
      expect(document.activeElement).toBe(input);
    });

    it('drops every held value of a single-choice field on a swap', async () => {
      const withLocked = {
        ...STATUS,
        values: [...STATUS.values, { id: 'locked', label: 'Locked' }],
      };
      const { user, tags } = mount({
        fields: [withLocked],
        initial: [{ kind: 'field', field: 'status', values: ['enabled', 'disabled'] }],
      });

      await user.click(screen.getByRole('button', { name: 'Change Status: Enabled, Disabled' }));
      await user.click(screen.getByRole('option', { name: /Locked/ }));
      expect(tags()).toEqual(['Status: Locked']);
    });

    it('says when nothing matches and keeps the field on Enter', async () => {
      const { user, input, tags } = mount();

      await user.type(input, 'ID provider:zzz');
      expect(options()).toEqual([]);
      expect(screen.getByText('No matches')).toBeTruthy();

      await user.keyboard('{Enter}');
      expect(tags()).toEqual([]);
      expect(attr(input, 'aria-label')).toBe('ID provider: Pick a value');
    });

    it('shows the field’s notice above its values and groups them under a labelled heading', async () => {
      const { user, input } = mount({ fields: [SCOPE] });

      await user.type(input, 'Scope:');
      expect(screen.getByText('Projects could not be loaded')).toBeTruthy();

      const group = screen.getByRole('group', { name: 'Project roles' });
      expect(
        within(group)
          .getAllByRole('option')
          .map((o) => o.textContent),
      ).toEqual(['intranet(1)']);
    });

    it('steps out of the field on Escape and closes on the second', async () => {
      const { user, input } = mount();

      await user.type(input, 'ID provider:');
      await user.keyboard('{Escape}');
      expect(options()).toEqual(['ID provider', 'Status']);

      await user.keyboard('{Escape}');
      expect(listbox()).toBeNull();
    });

    it('closes on Escape from inside the list and stays closed', async () => {
      const { user, input } = mount();

      await user.click(input);
      await user.keyboard('{ArrowDown}');
      await vi.waitFor(() => {
        expect(document.activeElement?.getAttribute('role')).toBe('option');
      });

      await user.keyboard('{Escape}');
      expect(listbox()).toBeNull();
      expect(document.activeElement).toBe(input);
    });

    it('stops a held Backspace at the empty input', async () => {
      const { user, input, tags } = mount({ initial: [{ kind: 'text', text: 'alice' }] });

      await user.type(input, 'ab');
      await user.keyboard('{Backspace>4/}');
      expect(input.value).toBe('');
      expect(tags()).toEqual(['alice']);
    });

    it('steps out of the field on Backspace in the empty input', async () => {
      const { user, input } = mount();

      await user.type(input, 'ID provider:{Backspace}');
      expect(options()).toEqual(['ID provider', 'Status']);
    });

    it('drops a field no value was picked for when the filter is left', async () => {
      const { user, input } = mount();

      await user.type(input, 'ID provider:');
      await user.click(screen.getByRole('button', { name: 'Elsewhere' }));
      expect(attr(input, 'aria-label')).toBe('Search users');
    });

    it('keeps the field when a tag’s cross is clicked', async () => {
      const { user, input, tags } = mount({ initial: [{ kind: 'text', text: 'alice' }] });

      await user.type(input, 'ID provider:');

      await user.click(screen.getByRole('button', { name: 'Remove alice' }));
      expect(tags()).toEqual([]);
      expect(attr(input, 'aria-label')).toBe('ID provider: Pick a value');
    });
  });

  describe('props', () => {
    it('keeps its own query from defaultValue when uncontrolled', async () => {
      const onChange = vi.fn();
      render(
        <FilterInput
          fields={[ID_PROVIDER]}
          defaultValue={[{ kind: 'text', text: 'alice' }]}
          onChange={onChange}
        />,
      );
      const user = userEvent.setup();

      await user.type(screen.getByRole('combobox'), 'ward{Enter}');
      expect(screen.getAllByRole('button', { name: /^Remove / })).toHaveLength(2);
      expect(onChange).toHaveBeenLastCalledWith([
        { kind: 'text', text: 'alice' },
        { kind: 'text', text: 'ward' },
      ]);
    });

    it('shows the tags read-only: no input, no crosses, no clearing', async () => {
      render(
        <FilterInput
          fields={[ID_PROVIDER]}
          value={[{ kind: 'text', text: 'alice' }]}
          onChange={vi.fn()}
          readOnly
        />,
      );
      const user = userEvent.setup();

      expect(screen.getByText('alice')).toBeTruthy();
      expect(screen.queryByRole('combobox')).toBeNull();
      expect(screen.queryByRole('button', { name: /^Remove / })).toBeNull();
      expect(screen.queryByRole('button', { name: 'Clear the filter' })).toBeNull();

      await user.click(screen.getByText('alice'));
      expect(listbox()).toBeNull();
    });

    it('reads as invalid with error', () => {
      render(<FilterInput fields={[ID_PROVIDER]} value={EMPTY_FILTER} onChange={vi.fn()} error />);

      expect(attr(screen.getByRole('combobox'), 'aria-invalid')).toBe('true');
      expect(document.querySelector('[data-component="FilterInput"]')?.className).toContain(
        'border-error',
      );
    });

    it('says a field is loading instead of "no matches"', async () => {
      const { user, input } = mount({ fields: [{ ...ID_PROVIDER, values: [], loading: true }] });

      await user.type(input, 'ID provider:');
      expect(screen.getByText('Loading…')).toBeTruthy();
      expect(screen.queryByText('No matches')).toBeNull();
    });
  });

  describe('disabled while in use', () => {
    it('closes the values, so nothing ticked can be applied', async () => {
      const onChange = vi.fn();
      const { rerender } = render(<FilterInput fields={[ID_PROVIDER]} onChange={onChange} />);
      const user = userEvent.setup();

      await user.click(screen.getByRole('combobox'));
      await user.click(screen.getByRole('option', { name: /ID provider/ }));
      await user.click(screen.getByRole('option', { name: /Company directory/ }));
      rerender(<FilterInput fields={[ID_PROVIDER]} onChange={onChange} disabled />);
      expect(listbox()).toBeNull();
      expect(screen.queryByRole('button', { name: 'Apply' })).toBeNull();

      rerender(<FilterInput fields={[ID_PROVIDER]} onChange={onChange} />);
      expect(listbox()).toBeNull();
      expect(onChange).not.toHaveBeenCalled();
    });

    it('holds the auto-search until the filter takes input again', async () => {
      const onChange = vi.fn();
      const { rerender } = render(<FilterInput fields={[]} autoSearch={20} onChange={onChange} />);
      const user = userEvent.setup();

      await user.type(screen.getByRole('combobox'), 'alice');
      rerender(<FilterInput fields={[]} autoSearch={20} onChange={onChange} disabled />);
      await new Promise((resolve) => setTimeout(resolve, 80));
      expect(onChange).not.toHaveBeenCalled();

      rerender(<FilterInput fields={[]} autoSearch={20} onChange={onChange} />);
      await waitFor(() => expect(onChange).toHaveBeenCalledWith([{ kind: 'text', text: 'alice' }]));
    });
  });

  describe('a value with no onChange', () => {
    it('keeps the tag a cross was clicked on', async () => {
      render(<FilterInput fields={[ID_PROVIDER]} value={[{ kind: 'text', text: 'alice' }]} />);

      await userEvent.setup().click(screen.getByRole('button', { name: 'Remove alice' }));
      expect(screen.queryByRole('button', { name: 'Remove alice' })).not.toBeNull();
    });
  });

  describe('auto-search', () => {
    it('puts the typed text into the query once the typing pauses, without a tag', async () => {
      const onChange = vi.fn();
      const { user, input, tags } = mount({ autoSearch: 20, onChange });

      await user.type(input, 'ali');
      await waitFor(() =>
        expect(onChange).toHaveBeenLastCalledWith([{ kind: 'text', text: 'ali' }]),
      );
      expect(onChange).toHaveBeenCalledTimes(1);
      expect(tags()).toEqual([]);
      expect(input.value).toBe('ali');

      await user.type(input, 'ce');
      await waitFor(() =>
        expect(onChange).toHaveBeenLastCalledWith([{ kind: 'text', text: 'alice' }]),
      );

      await user.clear(input);
      await waitFor(() => expect(onChange).toHaveBeenLastCalledWith([]));
    });

    it('keeps the tags ahead of the typed text and removes them without it', async () => {
      const onChange = vi.fn();
      const { user, input, tags } = mount({
        autoSearch: 20,
        onChange,
        initial: [{ kind: 'field', field: 'idProvider', values: ['ldap'] }],
      });

      await user.type(input, 'ali');
      await waitFor(() =>
        expect(onChange).toHaveBeenLastCalledWith([
          { kind: 'field', field: 'idProvider', values: ['ldap'] },
          { kind: 'text', text: 'ali' },
        ]),
      );

      await user.click(
        screen.getByRole('button', { name: 'Remove ID provider: Company directory' }),
      );
      expect(onChange).toHaveBeenLastCalledWith([{ kind: 'text', text: 'ali' }]);
      expect(tags()).toEqual([]);
      expect(input.value).toBe('ali');
    });

    it('turns the typed text into a tag on Enter', async () => {
      const onChange = vi.fn();
      const { user, input, tags } = mount({ autoSearch: 20, onChange });

      await user.type(input, 'ali');
      await waitFor(() => expect(onChange).toHaveBeenCalledTimes(1));

      await user.keyboard('{Enter}');
      expect(tags()).toEqual(['ali']);
      expect(input.value).toBe('');
      expect(onChange).toHaveBeenLastCalledWith([{ kind: 'text', text: 'ali' }]);
    });

    it('drops the typed text from the query when a field is entered', async () => {
      const onChange = vi.fn();
      const { user, input } = mount({ autoSearch: 20, onChange });

      await user.type(input, 'ali');
      await waitFor(() => expect(onChange).toHaveBeenCalledTimes(1));

      await user.clear(input);
      await user.type(input, 'Status:');
      await waitFor(() => expect(onChange).toHaveBeenLastCalledWith([]));
    });

    it('empties the input when the query is reset from outside', async () => {
      const onChange = vi.fn();
      const { user, input } = mount({ autoSearch: 20, onChange });

      await user.type(input, 'ali');
      await waitFor(() => expect(onChange).toHaveBeenCalledTimes(1));

      await user.click(screen.getByRole('button', { name: 'Reset' }));
      await waitFor(() => expect(input.value).toBe(''));
      await new Promise((resolve) => setTimeout(resolve, 60));
      expect(onChange).toHaveBeenCalledTimes(1);
    });

    it('keeps the typed text beside a tag when the query is kept in an outside store', async () => {
      // The shape of a nanostores `useStore`: a listener forces a render, the render reads the store.
      let stored: FilterQuery = EMPTY_FILTER;
      const listeners = new Set<() => void>();
      const store = (next: FilterQuery): void => {
        stored = next;
        listeners.forEach((listener) => listener());
      };
      const Stored = (): ReactElement => {
        const [, force] = useState({});
        useEffect(() => {
          const listener = (): void => force({});
          listeners.add(listener);
          return () => {
            listeners.delete(listener);
          };
        }, []);

        return <FilterInput fields={[]} autoSearch={20} value={stored} onChange={store} />;
      };
      render(<Stored />);
      const user = userEvent.setup();
      const input = screen.getByRole<HTMLInputElement>('combobox');

      await user.type(input, 'ali{Enter}');
      await user.type(input, 'wa');
      await waitFor(() => expect(textOf(stored)).toBe('ali wa'));
      await user.type(input, 'rd');
      await waitFor(() => expect(textOf(stored)).toBe('ali ward'));

      expect(input.value).toBe('ward');
      expect(screen.getAllByRole('button', { name: /^Remove / })).toHaveLength(1);
    });

    it('takes the typed text out of the query when Enter repeats a tag', async () => {
      const onChange = vi.fn();
      const { input, tags } = mount({
        autoSearch: 20,
        onChange,
        initial: [{ kind: 'text', text: 'alice' }],
      });
      const user = userEvent.setup({ delay: null });

      await user.type(input, 'al');
      await waitFor(() =>
        expect(onChange).toHaveBeenLastCalledWith([
          { kind: 'text', text: 'alice' },
          { kind: 'text', text: 'al' },
        ]),
      );

      await user.type(input, 'ice{Enter}');
      await waitFor(() =>
        expect(onChange).toHaveBeenLastCalledWith([{ kind: 'text', text: 'alice' }]),
      );
      expect(tags()).toEqual(['alice']);
    });

    it('waits for Enter without the option', async () => {
      const onChange = vi.fn();
      const { user, input } = mount({ onChange });

      await user.type(input, 'ali');
      await new Promise((resolve) => setTimeout(resolve, 60));
      expect(onChange).not.toHaveBeenCalled();
    });
  });

  describe('auto-search under a parent that renders often', () => {
    it('counts the pause from the typing, not from an equal query in a new array', async () => {
      const onChange = vi.fn();
      const Often = (): ReactElement => {
        const [query, setQuery] = useState<FilterQuery>(EMPTY_FILTER);
        const [, setCount] = useState(0);

        useEffect(() => {
          const timer = setInterval(() => setCount((count) => count + 1), 20);
          return () => clearInterval(timer);
        }, []);

        return (
          <FilterInput
            fields={[]}
            autoSearch={60}
            value={[...query]}
            onChange={(next) => {
              setQuery(next);
              onChange(next);
            }}
          />
        );
      };
      render(<Often />);
      const user = userEvent.setup();

      await user.type(screen.getByRole('combobox'), 'alice');
      await waitFor(() => expect(onChange).toHaveBeenCalledWith([{ kind: 'text', text: 'alice' }]));
    });
  });

  describe('tags', () => {
    it('lists every value of a field in one tag, removed as one', async () => {
      const { user, tags } = mount({
        initial: [
          { kind: 'field', field: 'idProvider', values: ['ldap', 'entraid'] },
          { kind: 'text', text: 'alice' },
        ],
      });
      expect(tags()).toEqual(['ID provider: Company directory, Entra ID', 'alice']);

      await user.click(
        screen.getByRole('button', { name: 'Remove ID provider: Company directory, Entra ID' }),
      );
      expect(tags()).toEqual(['alice']);
      expect(screen.getByText('Removed ID provider: Company directory, Entra ID')).toBeTruthy();
    });

    it('walks the tags with arrows, label then cross, and takes one back with Delete', async () => {
      const { user, input, tags } = mount({
        initial: [
          { kind: 'text', text: 'alice' },
          { kind: 'field', field: 'idProvider', values: ['ldap'] },
        ],
      });
      const button = (name: string): HTMLElement => screen.getByRole('button', { name });

      await user.click(input);
      await user.keyboard('{Escape}{ArrowLeft}');
      expect(document.activeElement).toBe(button('Remove ID provider: Company directory'));

      await user.keyboard('{ArrowLeft}');
      expect(document.activeElement).toBe(button('Change ID provider: Company directory'));

      await user.keyboard('{ArrowLeft}');
      expect(document.activeElement).toBe(button('Remove alice'));

      await user.keyboard('{ArrowRight}{ArrowRight}{Delete}');
      expect(tags()).toEqual(['alice']);
      expect(document.activeElement).toBe(button('Remove alice'));

      await user.keyboard('{ArrowRight}');
      expect(document.activeElement).toBe(input);
    });

    it('opens the values of a field with Enter on its tag’s label', async () => {
      const { user, input } = mount({
        initial: [{ kind: 'field', field: 'idProvider', values: ['ldap'] }],
      });

      await user.click(input);
      await user.keyboard('{Escape}{ArrowLeft}{ArrowLeft}{Enter}');
      await waitFor(() =>
        expect(document.activeElement).toBe(
          screen.getByRole('option', { name: /Company directory/ }),
        ),
      );
      expect(attr(input, 'aria-label')).toBe('ID provider: Pick a value');
      expect(attr(screen.getByRole('option', { name: /Company directory/ }), 'aria-selected')).toBe(
        'true',
      );
    });

    it('opens the values of a field with ArrowDown on its tag, and nothing on a text tag', async () => {
      const { user, input } = mount({
        initial: [
          { kind: 'text', text: 'alice' },
          { kind: 'field', field: 'idProvider', values: ['ldap'] },
        ],
      });

      await user.click(input);
      await user.keyboard('{Escape}{ArrowLeft}{ArrowDown}');
      await waitFor(() =>
        expect(document.activeElement).toBe(
          screen.getByRole('option', { name: /Company directory/ }),
        ),
      );
      expect(attr(input, 'aria-label')).toBe('ID provider: Pick a value');
      expect(options()).toEqual(['Company directory', 'Entra ID', 'Guests']);

      await user.keyboard('{Escape}{Escape}{ArrowLeft}{ArrowLeft}{ArrowLeft}{ArrowDown}');
      expect(listbox()).toBeNull();
      expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Remove alice' }));
    });

    it('closes the list, and leaves an opened field, when the focus walks to a tag', async () => {
      const { user, input } = mount({
        initial: [{ kind: 'field', field: 'idProvider', values: ['ldap'] }],
      });

      await user.click(input);
      expect(listbox()).not.toBeNull();

      await user.keyboard('{ArrowLeft}');
      expect(listbox()).toBeNull();

      await user.keyboard('{ArrowRight}{ArrowRight}');
      await user.type(input, 'ID provider:');
      expect(listbox()).not.toBeNull();

      await user.keyboard('{ArrowLeft}');
      expect(listbox()).toBeNull();
      expect(attr(screen.getByRole('button', { name: /^Change/ }), 'aria-expanded')).toBe('false');

      await user.keyboard('{ArrowRight}{ArrowRight}');
      expect(document.activeElement).toBe(input);
      expect(attr(input, 'aria-label')).not.toBe('ID provider: Pick a value');
    });

    it('moves the focus into the values of a field picked in the list, and leaves it in the input for a typed one', async () => {
      const { user, input } = mount();

      await user.click(input);
      await user.keyboard('{ArrowDown}{Enter}');
      await waitFor(() =>
        expect(document.activeElement).toBe(
          screen.getByRole('option', { name: /Company directory/ }),
        ),
      );

      await user.keyboard('{Escape}');
      await user.click(input);
      await user.click(screen.getByRole('option', { name: /ID provider/ }));
      await waitFor(() =>
        expect(document.activeElement).toBe(
          screen.getByRole('option', { name: /Company directory/ }),
        ),
      );

      await user.keyboard('{Escape}');
      await user.type(input, 'ID provider:');
      await new Promise((resolve) => requestAnimationFrame(resolve));
      expect(document.activeElement).toBe(input);
    });

    it('keeps the crosses out of the tab order', () => {
      mount({ initial: [{ kind: 'text', text: 'alice' }] });

      expect(attr(screen.getByRole('button', { name: 'Remove alice' }), 'tabindex')).toBe('-1');
    });

    it('announces what was added and removed', async () => {
      const { user, input } = mount();

      await user.type(input, 'alice{Enter}');
      expect(screen.getByText('Added alice')).toBeTruthy();

      await user.keyboard('{Backspace}');
      expect(screen.getByText('Removed alice')).toBeTruthy();
    });

    it('clears everything from the cross at the edge', async () => {
      const onChange = vi.fn();
      const { user, tags } = mount({
        initial: [
          { kind: 'text', text: 'alice' },
          { kind: 'field', field: 'idProvider', values: ['ldap'] },
        ],
        onChange,
      });

      await user.click(screen.getByRole('button', { name: 'Clear the filter' }));
      expect(tags()).toEqual([]);
      expect(onChange).toHaveBeenLastCalledWith([]);
      expect(screen.getByText('Filter cleared')).toBeTruthy();
    });

    it('announces a clearing that only dropped typed text', async () => {
      const { user, input } = mount();

      await user.type(input, 'ali');
      await user.click(screen.getByRole('button', { name: 'Clear the filter' }));
      expect(input.value).toBe('');
      expect(screen.getByText('Filter cleared')).toBeTruthy();
    });

    it('speaks a second clearing again', async () => {
      const { user, input } = mount();

      await user.type(input, 'ali');
      await user.click(screen.getByRole('button', { name: 'Clear the filter' }));
      const first = screen.getByText('Filter cleared');

      await user.type(input, 'x');
      await user.click(screen.getByRole('button', { name: 'Clear the filter' }));
      expect(screen.getByText('Filter cleared')).not.toBe(first);
    });

    it('leaves a composing Enter to the IME', async () => {
      const { user, input, tags } = mount();

      await user.type(input, 'alice');
      input.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true }),
      );
      expect(tags()).toEqual([]);
    });
  });
});
