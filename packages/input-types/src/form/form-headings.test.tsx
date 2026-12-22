// @vitest-environment happy-dom
import { cleanup, render, screen } from '@testing-library/preact';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { PropertyTree } from '../data';
import { FieldSet, Form, FormItemSet, FormOptionSet, Occurrences } from '../schema';
import { FormRenderer } from './form-renderer';
import { SetHeader } from './set-header';

afterEach(cleanup);

describe('Form section headings', () => {
  it('exposes fieldset, item set and option set titles as level-three headings', () => {
    const form = new Form([
      new FieldSet({ label: 'Details' }),
      new FormItemSet({ name: 'authors', label: 'Authors', occurrences: Occurrences.minmax(0, 0) }),
      new FormOptionSet({
        name: 'layout',
        label: 'Layout',
        occurrences: Occurrences.minmax(0, 0),
        multiselection: Occurrences.minmax(0, 1),
      }),
    ]);
    render(<FormRenderer form={form} propertySet={new PropertyTree().getRoot()} />);

    const details = screen.getByRole('heading', { name: 'Details', level: 3 });
    expect(details.parentElement?.tagName).toBe('LEGEND');
    expect(screen.getByRole('group', { name: 'Details' }).contains(details)).toBe(true);
    expect(screen.getByRole('heading', { name: 'Authors', level: 3 })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Layout', level: 3 })).toBeTruthy();
    expect(screen.getAllByRole('heading')).toHaveLength(3);
  });

  it('does not create headings for sections without labels', () => {
    const form = new Form([
      new FieldSet(),
      new FormItemSet({ name: 'authors', label: '', occurrences: Occurrences.minmax(0, 0) }),
      new FormOptionSet({
        name: 'layout',
        label: '',
        occurrences: Occurrences.minmax(0, 0),
        multiselection: Occurrences.minmax(0, 1),
      }),
    ]);
    render(<FormRenderer form={form} propertySet={new PropertyTree().getRoot()} />);

    expect(screen.queryByRole('heading')).toBeNull();
    expect(document.querySelector('legend')).toBeNull();
  });

  it('preserves required text and expand/collapse behavior in a set heading', () => {
    const onExpandAll = vi.fn();
    const onCollapseAll = vi.fn();
    const props = {
      label: 'Authors',
      occurrences: Occurrences.minmax(1, 3),
      description: 'People who wrote this content',
      isAllExpanded: false,
      showToggle: true,
      onExpandAll,
      onCollapseAll,
    };
    const { rerender } = render(<SetHeader {...props} />);

    const heading = screen.getByRole('heading', { name: 'Authors (Required)', level: 3 });
    expect(heading.getAttribute('data-mobile-focus-target')).toBe('false');
    expect(heading.contains(screen.getByText('People who wrote this content'))).toBe(false);
    screen.getByRole('button', { name: 'Expand all' }).click();
    expect(onExpandAll).toHaveBeenCalledOnce();
    expect(onCollapseAll).not.toHaveBeenCalled();

    rerender(<SetHeader {...props} isAllExpanded />);
    screen.getByRole('button', { name: 'Collapse all' }).click();
    expect(onCollapseAll).toHaveBeenCalledOnce();
  });
});
