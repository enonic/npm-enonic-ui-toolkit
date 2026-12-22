// @vitest-environment happy-dom
import { cleanup, render, screen } from '@testing-library/preact';
import { afterEach, describe, expect, it } from 'vitest';

import { Input, InputTypeName, Occurrences } from '../schema';
import { InputLabel } from './input-label';

afterEach(cleanup);

function makeInput(label = 'Category', helpText = 'Choose a category') {
  return Input.create()
    .setName('category')
    .setLabel(label)
    .setHelpText(helpText)
    .setInputType(new InputTypeName('ComboBox'))
    .setOccurrences(Occurrences.minmax(1, 1))
    .build();
}

describe('InputLabel references', () => {
  it('names a control from the label without including help, actions or the required indicator', () => {
    render(
      <>
        <InputLabel input={makeInput()} labelId="category-label" id="label-wrapper">
          <InputLabel.Action>Reset</InputLabel.Action>
        </InputLabel>
        <input aria-labelledby="category-label" />
      </>,
    );

    expect(screen.getByRole('textbox', { name: 'Category' })).toBeTruthy();
    const label = document.getElementById('category-label');
    expect(label?.closest('[data-component="InputLabel"]')?.id).toBe('label-wrapper');
    expect(label?.contains(screen.getByText('Choose a category'))).toBe(false);
    expect(label?.contains(screen.getByRole('button', { name: 'Reset' }))).toBe(false);
    expect(label?.textContent).toBe('Category');
    expect(label?.querySelector('[data-component="RequiredFieldIndicator"]')).toBeNull();
    expect(
      label?.parentElement
        ?.querySelector('[data-component="RequiredFieldIndicator"]')
        ?.getAttribute('aria-hidden'),
    ).toBe('true');
    expect(document.getElementById('label-wrapper')?.hasAttribute('labelId')).toBe(false);
  });

  it('keeps labelId optional for existing consumers', () => {
    const { container } = render(<InputLabel input={makeInput('Category', '')} />);

    expect(container.querySelector('[data-component="InputLabel"]')).toBeTruthy();
    expect(container.querySelector('[id]')).toBeNull();
  });

  it('does not assign the label ID to help text when there is no label', () => {
    render(<InputLabel input={makeInput('')} labelId="missing-label" />);

    expect(screen.getByText('Choose a category')).toBeTruthy();
    expect(document.getElementById('missing-label')).toBeNull();
  });
});
