// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/preact';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { SortableGridList } from './sortable-grid-list';
import { SortableList } from './sortable-list';

const ITEMS = ['first', 'second'];
type ListKind = 'list' | 'grid';

afterEach(cleanup);

function EditableList({
  kind,
  items = ITEMS,
  enabled = true,
  fullRowDraggable = false,
  isItemMovable,
  onMove = () => {},
}: {
  kind: ListKind;
  items?: string[];
  enabled?: boolean;
  fullRowDraggable?: boolean;
  isItemMovable?: (item: string, index: number) => boolean;
  onMove?: (from: number, to: number) => void;
}) {
  const props = {
    items,
    enabled,
    fullRowDraggable,
    isItemMovable,
    onMove,
    keyExtractor: (item: string) => item,
    dragLabel: 'Reorder occurrence',
    renderItem: ({ item }: { item: string }) => (
      <>
        <input aria-label={`Name ${item}`} defaultValue={item} />
        <input type="checkbox" aria-label={`Selected ${item}`} />
        <button type="button">Remove {item}</button>
      </>
    ),
  };
  return kind === 'list' ? <SortableList {...props} /> : <SortableGridList {...props} />;
}

function getRow(kind: ListKind): HTMLElement {
  return document.querySelector<HTMLElement>(
    `[data-component="${kind === 'list' ? 'SortableList' : 'SortableGridList'}"] > div`,
  )!;
}

async function pickUp(row: HTMLElement): Promise<void> {
  row.focus();
  fireEvent.keyDown(row, { key: ' ', code: 'Space' });
  await waitFor(() => expect(row.parentElement?.getAttribute('data-drag-active')).toBe('true'));
  // KeyboardSensor installs its document listeners in the next task.
  await new Promise((resolve) => setTimeout(resolve, 0));
}

function expectEditableFields(): void {
  for (const input of screen.getAllByRole('textbox')) {
    expect(input.closest('[aria-disabled="true"]')).toBeNull();
    expect((input as HTMLInputElement).disabled).toBe(false);
  }
}

describe.each<ListKind>(['list', 'grid'])('sortable %s accessibility', (kind) => {
  it.each([
    { count: 1, enabled: true },
    { count: 1, enabled: false },
    { count: 2, enabled: true },
    { count: 2, enabled: false },
  ])('keeps $count occurrence(s) editable with sorting enabled: $enabled', ({ count, enabled }) => {
    render(<EditableList kind={kind} items={ITEMS.slice(0, count)} enabled={enabled} />);

    expectEditableFields();
    const input = screen.getByRole('textbox', { name: 'Name first' }) as HTMLInputElement;
    fireEvent.input(input, { target: { value: 'Changed' } });
    expect(input.value).toBe('Changed');
    const checkbox = screen.getByRole('checkbox', { name: 'Selected first' });
    checkbox.click();
    expect((checkbox as HTMLInputElement).checked).toBe(true);
  });

  it('only disables the drag handles when sorting is disabled', () => {
    render(<EditableList kind={kind} enabled={false} />);

    expectEditableFields();
    for (const handle of screen.getAllByRole('button', { name: 'Reorder occurrence' })) {
      expect((handle as HTMLButtonElement).disabled).toBe(true);
      expect(handle.getAttribute('aria-disabled')).toBe('true');
    }
    expect(
      (screen.getByRole('button', { name: 'Remove first' }) as HTMLButtonElement).disabled,
    ).toBe(false);
  });

  it('keeps fields editable in rows excluded from sorting', () => {
    render(<EditableList kind={kind} isItemMovable={() => false} />);

    expectEditableFields();
    expect(screen.queryByRole('button', { name: 'Reorder occurrence' })).toBeNull();
    fireEvent.keyDown(getRow(kind), { key: ' ', code: 'Space' });
    expect(document.querySelector('[data-drag-active="true"]')).toBeNull();
  });

  it('updates sorting availability as occurrences are added and removed', () => {
    const { rerender } = render(
      <EditableList kind={kind} items={ITEMS.slice(0, 1)} enabled={false} />,
    );
    expectEditableFields();

    rerender(<EditableList kind={kind} />);
    expectEditableFields();
    expect(screen.getAllByRole('button', { name: 'Reorder occurrence' })).toHaveLength(2);
    for (const handle of screen.getAllByRole('button', { name: 'Reorder occurrence' })) {
      expect((handle as HTMLButtonElement).disabled).toBe(false);
      expect(handle.getAttribute('aria-disabled')).toBe('false');
    }

    rerender(<EditableList kind={kind} items={ITEMS.slice(0, 1)} enabled={false} />);
    expectEditableFields();
    expect(screen.getAllByRole('textbox')).toHaveLength(1);
  });

  it('keeps sorting instructions associated with the keyboard-focusable row', () => {
    render(<EditableList kind={kind} />);
    const row = getRow(kind);
    const descriptionId = row.getAttribute('aria-describedby');
    expect(descriptionId).toBeTruthy();
    expect(document.getElementById(descriptionId!)?.textContent).toContain('space bar');
    expect(row.tabIndex).toBe(0);
    expect(row.hasAttribute('aria-disabled')).toBe(false);
    row.focus();
    expect(document.activeElement).toBe(row);
  });

  it.each([false, true])(
    'starts and cancels a keyboard drag from the row (full row: %s)',
    async (fullRowDraggable) => {
      const onMove = vi.fn();
      render(<EditableList kind={kind} fullRowDraggable={fullRowDraggable} onMove={onMove} />);
      const row = getRow(kind);
      await pickUp(row);
      fireEvent.keyDown(row, { key: 'Escape', code: 'Escape' });
      await waitFor(() => expect(row.parentElement?.getAttribute('data-drag-active')).toBeNull());
      expect(onMove).not.toHaveBeenCalled();
      await waitFor(() => expect(document.activeElement).toBe(row));
    },
  );

  it.each([false, true])(
    'drops a keyboard drag and keeps focus on the row (full row: %s)',
    async (fullRowDraggable) => {
      const onMove = vi.fn();
      render(<EditableList kind={kind} fullRowDraggable={fullRowDraggable} onMove={onMove} />);
      const row = getRow(kind);
      await pickUp(row);
      fireEvent.keyDown(row, { key: ' ', code: 'Space' });
      await waitFor(() => expect(row.parentElement?.getAttribute('data-drag-active')).toBeNull());
      expect(onMove).not.toHaveBeenCalled();
      await waitFor(() => expect(document.activeElement).toBe(row));
    },
  );

  it('does not start sorting when Space is pressed on an editable control', () => {
    render(<EditableList kind={kind} />);
    fireEvent.keyDown(screen.getByRole('textbox', { name: 'Name first' }), {
      key: ' ',
      code: 'Space',
    });
    fireEvent.keyDown(screen.getByRole('button', { name: 'Remove first' }), {
      key: ' ',
      code: 'Space',
    });
    expect(document.querySelector('[data-drag-active="true"]')).toBeNull();
  });
});

it('keeps consumer-provided tree semantics on the wrapper', () => {
  render(
    <SortableList
      items={ITEMS}
      keyExtractor={(item) => item}
      onMove={() => {}}
      enabled={false}
      dragLabel="Move component"
      containerProps={{ role: 'tree', 'aria-label': 'Page components' }}
      getItemProps={({ index }) => ({
        role: 'treeitem',
        tabIndex: index === 0 ? 0 : -1,
        'aria-level': 1,
        'aria-selected': false,
      })}
      renderItem={({ item }) => <input aria-label={item} />}
    />,
  );

  expect(screen.getByRole('tree', { name: 'Page components' })).toBeTruthy();
  for (const row of screen.getAllByRole('treeitem')) {
    expect(row.getAttribute('aria-level')).toBe('1');
    expect(row.getAttribute('aria-selected')).toBe('false');
    expect(row.hasAttribute('aria-disabled')).toBe(false);
    expect(row.hasAttribute('aria-roledescription')).toBe(false);
  }
});

it('preserves grid arrow navigation directly from the row into its editable fields', () => {
  render(<EditableList kind="grid" />);
  const row = getRow('grid');
  const handle = screen.getAllByRole('button', { name: 'Reorder occurrence' })[0]!;
  expect(handle.tabIndex).toBe(-1);
  row.focus();
  fireEvent.keyDown(row, { key: 'ArrowRight' });
  expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'Name first' }));
});

it('preserves an explicitly disabled row supplied by the consumer', () => {
  render(
    <SortableList
      items={ITEMS}
      keyExtractor={(item) => item}
      onMove={() => {}}
      enabled
      getItemProps={() => ({ role: 'treeitem', 'aria-disabled': true })}
      renderItem={({ item }) => <span>{item}</span>}
    />,
  );
  expect(
    screen.getAllByRole('treeitem').every((row) => row.getAttribute('aria-disabled') === 'true'),
  ).toBe(true);
});
