// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/preact';
import { afterEach, describe, expect, it } from 'vitest';

import { PropertyTree } from '../data';
import { registerBuiltInTypes } from '../register-built-in-types';
import { InputTypeRegistry } from '../registry';
import {
  Form,
  FormItemSet,
  FormOptionSet,
  FormOptionSetOption,
  Input,
  Occurrences,
} from '../schema';
import { FormRenderer } from './form-renderer';

afterEach(cleanup);

function renderSet(kind: 'item' | 'option', count: number, enabled = true) {
  const input = Input.create()
    .setName('name')
    .setLabel('Name')
    .setOccurrences(Occurrences.minmax(1, 3))
    .build();
  const init = { name: 'entries', label: 'Entries', occurrences: Occurrences.minmax(count, 3) };
  const set =
    kind === 'item'
      ? new FormItemSet({ ...init, items: [input] })
      : new FormOptionSet({
          ...init,
          multiselection: Occurrences.minmax(0, 1),
          options: [
            new FormOptionSetOption({
              name: 'details',
              label: 'Details',
              defaultOption: true,
              items: [input],
            }),
          ],
        });
  const registry = new InputTypeRegistry();
  registerBuiltInTypes(registry);
  const result = render(
    <FormRenderer
      form={new Form([set])}
      propertySet={new PropertyTree().getRoot()}
      registry={registry}
      enabled={enabled}
    />,
  );
  const expandAll = screen.queryByRole('button', { name: 'Expand all' });
  if (expandAll) fireEvent.click(expandAll);
  return result;
}

describe.each(['item', 'option'] as const)('%s set sorting accessibility', (kind) => {
  it.each([1, 2])('keeps fields editable inside %i occurrence(s)', (count) => {
    renderSet(kind, count);
    const fields = screen.getAllByRole('textbox') as HTMLInputElement[];
    expect(fields).toHaveLength(count);
    for (const field of fields) {
      expect(field.closest('[aria-disabled="true"]')).toBeNull();
      expect(field.disabled).toBe(false);
      fireEvent.input(field, { target: { value: 'Edited name' } });
      expect(field.value).toBe('Edited name');
    }
  });

  it('preserves disabled fields in a disabled form', () => {
    renderSet(kind, 1, false);
    const field = screen.getByRole('textbox') as HTMLInputElement;
    expect(field.disabled).toBe(true);
  });
});
