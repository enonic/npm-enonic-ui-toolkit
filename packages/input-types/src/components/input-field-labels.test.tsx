// @vitest-environment happy-dom
import { cleanup, render, screen } from '@testing-library/preact';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { PropertyTree } from '../data';
import { FormRenderer } from '../form/form-renderer';
import { registerBuiltInTypes } from '../register-built-in-types';
import { InputTypeRegistry } from '../registry';
import { Form, Input, InputTypeName, Occurrences } from '../schema';
import type { SelfManagedComponentProps } from '../types';
import { getInputAccessibleName } from '../utils/accessibility';
import { ComboBoxInput } from './combo-box-input';

afterEach(cleanup);

function makeInput(name: string, label: string, helpText = 'Choose an item'): Input {
  return Input.create()
    .setName(name)
    .setLabel(label)
    .setHelpText(helpText)
    .setInputType(new InputTypeName('ComboBox'))
    .setOccurrences(Occurrences.minmax(0, 0))
    .build();
}

function renderFields(inputs: Input[]) {
  const registry = new InputTypeRegistry();
  registerBuiltInTypes(registry);
  const propertySet = new PropertyTree().getRoot();
  return {
    registry,
    propertySet,
    ...render(
      <FormRenderer form={new Form(inputs)} propertySet={propertySet} registry={registry} />,
    ),
  };
}

describe('InputField label references', () => {
  it('gives each combobox its own visible field label', () => {
    renderFields([makeInput('featured', 'Featured image'), makeInput('author', 'Author')]);

    const ids = ['Featured image', 'Author'].map((name) => {
      const control = screen.getByRole('combobox', { name });
      const id = control.getAttribute('aria-labelledby');
      expect(id).toBeTruthy();
      expect(document.getElementById(id!)?.textContent).toBe(name);
      expect(document.getElementById(id!)?.closest('[data-component="InputLabel"]')).toBeTruthy();
      expect(control.hasAttribute('aria-label')).toBe(false);
      return id;
    });
    expect(new Set(ids).size).toBe(2);
  });

  it('keeps label IDs unique when identical schema fields mount in separate Preact roots', () => {
    renderFields([makeInput('related', 'Related content')]);
    renderFields([makeInput('related', 'Related content')]);

    const ids = screen
      .getAllByRole('combobox', { name: 'Related content' })
      .map((control) => control.getAttribute('aria-labelledby'));
    expect(new Set(ids).size).toBe(2);
    ids.forEach((id) => expect(document.getElementById(id!)?.textContent).toBe('Related content'));
  });

  it('retains the label reference when the field label changes', () => {
    const { rerender, registry, propertySet } = renderFields([
      makeInput('related', 'Related content'),
    ]);
    const id = screen
      .getByRole('combobox', { name: 'Related content' })
      .getAttribute('aria-labelledby');

    rerender(
      <FormRenderer
        form={new Form([makeInput('related', 'Relatert innhold')])}
        propertySet={propertySet}
        registry={registry}
      />,
    );

    expect(
      screen.getByRole('combobox', { name: 'Relatert innhold' }).getAttribute('aria-labelledby'),
    ).toBe(id);
    expect(document.getElementById(id!)?.textContent).toBe('Relatert innhold');
  });

  it.each(['', 'Help without a label'])(
    'falls back to the schema name with help text %j',
    (helpText) => {
      renderFields([makeInput('category', '', helpText)]);

      const control = screen.getByRole('combobox', { name: 'category' });
      expect(control.hasAttribute('aria-labelledby')).toBe(false);
      expect(control.getAttribute('aria-label')).toBe('category');
    },
  );

  it('passes the same label reference to registered internal input types', () => {
    const registry = new InputTypeRegistry();
    registerBuiltInTypes(registry);
    const definition = registry.getDefinition('ComboBox')!;
    const Selector = ({ labelId, input }: SelfManagedComponentProps) => (
      <input
        role="combobox"
        aria-labelledby={labelId}
        aria-label={labelId ? undefined : getInputAccessibleName(input)}
      />
    );
    registry.registerType(
      { mode: 'internal', descriptor: definition.descriptor, component: Selector },
      true,
    );
    render(
      <FormRenderer
        form={new Form([makeInput('related', 'Related content')])}
        propertySet={new PropertyTree().getRoot()}
        registry={registry}
      />,
    );

    const control = screen.getByRole('combobox', { name: 'Related content' });
    expect(document.getElementById(control.getAttribute('aria-labelledby')!)?.textContent).toBe(
      'Related content',
    );
  });

  it.each(['Category', ''])(
    'names a standalone combobox without labelId using label %j',
    (label) => {
      const input = makeInput('category', label);
      render(
        <ComboBoxInput
          input={input}
          values={[]}
          occurrenceIds={[]}
          occurrences={input.getOccurrences()}
          config={{ options: [] }}
          errors={[]}
          enabled
          onChange={vi.fn()}
          onAdd={vi.fn()}
          onRemove={vi.fn()}
          onMove={vi.fn()}
        />,
      );

      const control = screen.getByRole('combobox', { name: label || 'category' });
      expect(control.hasAttribute('aria-labelledby')).toBe(false);
    },
  );
});
