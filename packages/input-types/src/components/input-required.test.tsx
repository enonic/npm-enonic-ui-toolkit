// @vitest-environment happy-dom
import { I18nProvider } from '@enonic/ui';
import { act, cleanup, render, screen } from '@testing-library/preact';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { InputTypeRegistryProvider } from '../context/input-type-registry-context';
import { PropertyTree } from '../data';
import { SetHeader } from '../form/set-header';
import { registerBuiltInTypes } from '../register-built-in-types';
import { InputTypeRegistry } from '../registry';
import { InputBuilder, InputTypeName, Occurrences } from '../schema';
import { getNextMobileFocusTarget } from '../utils/accessibility';
import { InputField } from './input-field';

afterEach(cleanup);

function field(
  type: string,
  minimum = 1,
  config = {},
  { maximum = 1, enabled = true }: { maximum?: number; enabled?: boolean } = {},
) {
  const registry = new InputTypeRegistry();
  registerBuiltInTypes(registry);
  const input = new InputBuilder()
    .setName('title')
    .setLabel('Title')
    .setInputType(new InputTypeName(type, false))
    .setOccurrences(Occurrences.minmax(minimum, maximum))
    .setInputTypeConfig(config)
    .build();
  const propertySet = new PropertyTree().getRoot();
  render(
    <InputTypeRegistryProvider registry={registry}>
      <InputField input={input} propertySet={propertySet} enabled={enabled} />
    </InputTypeRegistryProvider>,
  );
  return propertySet;
}

describe('Required inputs', () => {
  it.each([
    'TextLine',
    'TextArea',
    'Long',
    'Double',
    'GeoPoint',
    'Date',
    'DateTime',
    'Instant',
    'Time',
  ])('%s exposes required on the actual input', (type) => {
    field(type);
    expect(screen.getByLabelText('Title').getAttribute('aria-required')).toBe('true');
    const marker = document.querySelector('[data-component="RequiredFieldIndicator"]');
    expect(marker?.textContent).toBe(' (Required)');
    expect(marker?.getAttribute('aria-hidden')).toBe('true');
    expect(marker?.hasAttribute('tabindex')).toBe(false);
  });

  it.each([
    ['Checkbox', 'checkbox'],
    ['RadioButton', 'radiogroup'],
    ['ComboBox', 'combobox'],
  ])('%s exposes required on its control', (type, role) => {
    field(type, 1, { options: [{ value: 'a', label: 'Alpha' }] });
    expect(screen.getByRole(role, { name: 'Title' }).getAttribute('aria-required')).toBe('true');
  });

  it.each(['ComboBox', 'Tag'])(
    '%s requires the draft only while values are missing',
    async (type) => {
      const propertySet = field(
        type,
        2,
        {
          options: [
            { value: 'a', label: 'Alpha' },
            { value: 'b', label: 'Beta' },
          ],
        },
        { maximum: 3 },
      );
      const draft = () => screen.getByRole('combobox', { name: 'Title' });
      expect(draft().getAttribute('aria-required')).toBe('true');

      await act(async () => {
        propertySet.addString('title', 'a');
      });
      expect(draft().getAttribute('aria-required')).toBe('true');
      await act(async () => {
        propertySet.addString('title', 'b');
      });
      expect(draft().getAttribute('aria-required')).toBeNull();
      await act(async () => {
        propertySet.removeProperty('title', 1);
      });
      expect(draft().getAttribute('aria-required')).toBe('true');
      const marker = document.querySelector('[data-component="RequiredFieldIndicator"]');
      expect(marker?.getAttribute('aria-hidden')).toBe('true');
      expect(marker?.hasAttribute('tabindex')).toBe(false);
    },
  );

  it.each([
    ['ComboBox', true],
    ['ComboBox', false],
    ['Tag', true],
    ['Tag', false],
  ] as const)('mobile next focuses the %s editor or skips it when enabled=%s', (type, enabled) => {
    render(
      <div data-component="InputField">
        <input aria-label="Previous" />
      </div>,
    );
    field(type, 1, { options: [{ value: 'a', label: 'Alpha' }] }, { enabled });
    field('TextLine', 0);

    const expected = screen.getByRole(enabled ? 'combobox' : 'textbox', { name: 'Title' });
    expect(getNextMobileFocusTarget(screen.getByLabelText('Previous'))).toBe(expected);
    const marker = document.querySelector('[data-component="RequiredFieldIndicator"]');
    expect(marker?.getAttribute('aria-hidden')).toBe('true');
    expect(marker?.hasAttribute('tabindex')).toBe(false);
  });

  it.each([0, 1])('explains a set marker only when minimum is required (%s)', (minimum) => {
    render(
      <>
        <input aria-label="Previous" />
        <SetHeader
          label="Blocks"
          occurrences={Occurrences.minmax(minimum, 2)}
          isAllExpanded={false}
          showToggle={false}
          onExpandAll={vi.fn()}
          onCollapseAll={vi.fn()}
        />
        <input aria-label="Next" />
      </>,
    );
    const hint = screen.queryByText('(Required)');
    expect(hint?.textContent).toBe(minimum ? '(Required)' : undefined);
    expect(document.querySelector('[data-component="SetHeader"]')?.textContent).toBe(
      minimum ? 'Blocks (Required)' : 'Blocks',
    );
    expect(hint?.closest('[aria-hidden="true"]')).toBe(minimum ? null : undefined);
    expect(document.querySelector('[data-component="SetHeader"] [tabindex]')).toBeNull();
    expect(getNextMobileFocusTarget(screen.getByLabelText('Previous'))).toBe(
      screen.getByLabelText('Next'),
    );
  });

  it('translates the persistent set requirement', () => {
    render(
      <I18nProvider
        translate={(key, { defaultValue }) =>
          key === 'enonic.inputTypes.set.required' ? 'Påkrevd' : defaultValue
        }
      >
        <SetHeader
          label="Blocks"
          occurrences={Occurrences.minmax(1, 2)}
          isAllExpanded={false}
          showToggle={false}
          onExpandAll={vi.fn()}
          onCollapseAll={vi.fn()}
        />
      </I18nProvider>,
    );
    expect(screen.getByText('(Påkrevd)').closest('[aria-hidden="true"]')).toBeNull();
  });

  it.each(['TextLine', 'Checkbox', 'RadioButton', 'ComboBox', 'Tag'])(
    '%s focuses its control without focusing the required text',
    async (type) => {
      field(type, 1, { options: [{ value: 'a', label: 'Alpha' }] });
      const control =
        screen.queryByRole('radio', { name: 'Alpha' }) ?? screen.getByLabelText('Title');
      await act(async () => control.focus());
      expect(document.activeElement).toBe(control);
      for (const marker of document.querySelectorAll('[data-component="RequiredFieldIndicator"]')) {
        expect(marker.textContent).toBe(' (Required)');
        expect(marker.getAttribute('aria-hidden')).toBe('true');
        expect(marker.hasAttribute('tabindex')).toBe(false);
      }
    },
  );

  it('keeps additional occurrences optional and their accessible names unchanged', async () => {
    const propertySet = field('TextLine', 1, {}, { maximum: 3 });
    await act(async () => {
      propertySet.addString('title', 'Extra');
    });
    expect(screen.getByLabelText('Title 1').getAttribute('aria-required')).toBe('true');
    expect(screen.getByLabelText('Title 2').getAttribute('aria-required')).toBeNull();
    expect(document.querySelectorAll('[data-component="RequiredFieldIndicator"]').length).toBe(1);
  });

  it('omits the marker and required state from optional fields', () => {
    field('TextLine', 0);
    expect(screen.getByLabelText('Title').getAttribute('aria-required')).toBeNull();
    expect(document.querySelector('[data-component="RequiredFieldIndicator"]')).toBeNull();
  });
});
