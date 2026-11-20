import {
  closestCenter,
  DndContext,
  type DragEndEvent,
  type KeyboardCoordinateGetter,
  KeyboardSensor,
  TouchSensor,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import {
  rectSortingStrategy,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
} from '@dnd-kit/sortable';
import { cn, getIsMobile, Input, subscribeToMobileChanges, Tag, Tooltip } from '@enonic/ui';
import {
  type ClipboardEventHandler,
  type FocusEventHandler,
  type KeyboardEvent,
  type KeyboardEventHandler,
  type MouseEventHandler,
  type ReactElement,
  type RefObject,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';

import { useValidationVisibility } from '../context/validation-visibility';
import { type Value, ValueTypes } from '../data';
import type { InputTypeConfig } from '../descriptor/input-type-config';
import { resolveValidationMessage } from '../descriptor/validation-result';
import { useEditAnnouncement } from '../hooks/use-edit-announcement';
import { useInputTypesPhrases } from '../i18n/use-phrases';
import type { Occurrences } from '../schema';
import type { SelfManagedComponentProps, ElementRole } from '../types';
import { getInputAccessibleName } from '../utils/accessibility';
import { getFirstError, getOccurrenceErrorMessage } from '../utils/validation';
import { FieldError } from './field-error';
import { LiveAnnouncement } from './live-announcement';
import {
  HANDLE_TOUCH_SENSOR_OPTIONS,
  MOUSE_SENSOR_OPTIONS,
  PrimaryButtonMouseSensor,
} from './sortable-sensors';
import {
  getPastedTagLabels,
  getSuggestedTagLabels,
  getTagLabel,
  getVisibleTagLabel,
  hasPastedTagSeparators,
  hasRenderableTagLabel,
  hasTagLabel,
  isRenderableTagValue,
  isTagLabelCropped,
  normalizeTagDraft,
} from './tag-input-utils';

const TAG_INPUT_NAME = 'TagInput';

// ? No layout animation after the drop: dnd-kit's default replays the displacement there, which
// ? read as a flicker. The displacement during the drag itself comes from `transform`, not from here.
const animateLayoutChanges = ({ isSorting }: { isSorting: boolean }): boolean => isSorting;
const SUGGESTION_LIST_ID = 'tag-input-suggestions';
const SUGGESTION_DEBOUNCE_MS = 300;
const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button',
  'input:not([type="hidden"])',
  'select',
  'textarea',
  '[contenteditable]:not([contenteditable="false"])',
  '[tabindex]',
].join(',');

type SortableTransform = { x: number; y: number; scaleX: number; scaleY: number };

type TagItemProps = {
  id: string;
  label: string;
  error?: string;
  enabled: boolean;
  editing: boolean;
  editDraft: string;
  editInvalid: boolean;
  selectEditText: boolean;
  isTabStop: boolean;
  showDrag: boolean;
  showRemove: boolean;
  registerFocusableRef: (node: HTMLButtonElement | null) => void;
  registerRemoveRef: (node: HTMLButtonElement | null) => void;
  onNavigate: (direction: -1 | 1) => void;
  onDragMove: (direction: -1 | 1) => void;
  onDeleteKey: () => void;
  onEditStart: (initialDraft?: string, selectText?: boolean) => void;
  onEditChange: (value: string) => void;
  onEditCommit: (rawDraft: string, explicit?: boolean, focusTarget?: HTMLInputElement) => boolean;
  onEditCancel: () => void;
  onEditRemovePrevious: () => void;
  onRemovePointerDown: () => void;
  onRemoveKey: () => void;
  onRemove: () => void;
};

export type TagSuggester = (query: string) => Promise<string[]>;

export type TagInputProps<C extends InputTypeConfig = InputTypeConfig> =
  SelfManagedComponentProps<C> & {
    /** Completions for the draft, debounced; the tag input itself knows no source of tags. */
    suggestTags?: TagSuggester;
  };

type TagViewState = {
  canAdd: boolean;
  canRemove: boolean;
  showDrag: boolean;
};

type TagDraftInputProps = {
  draft: string;
  accessibleName: string;
  required?: boolean;
  enterKeyHint?: 'enter' | 'next';
  enabled: boolean;
  invalid: boolean;
  visible: boolean;
  inputRef: RefObject<HTMLInputElement>;
  onChange: (value: string) => void;
  onFocus: () => void;
  onKeyDown: KeyboardEventHandler<HTMLInputElement>;
  onPaste: ClipboardEventHandler<HTMLInputElement>;
  onBlur: FocusEventHandler<HTMLInputElement>;
  suggestionListId?: string;
  activeSuggestionId?: string;
  suggestionsExpanded: boolean;
};

type RemoveTagOptions = {
  activateInput?: boolean;
  focusPreviousTag?: boolean;
  commitCurrentDraft?: boolean;
};

type CommitDraftResult = {
  committed: boolean;
  usedHiddenSlot: boolean;
};

type CommitTagLabelsOptions = {
  focusTarget?: HTMLInputElement;
  clearDraft?: boolean;
};

type CommitTagLabelsResult = {
  committedCount: number;
  usedHiddenSlots: number;
};

type SortableEntryData = {
  containerId: string;
  items: Array<string | number>;
  index: number;
};

type SortableDataEntry = {
  id: string | number;
  disabled?: boolean;
  node?: { current: HTMLElement | null };
  data?: { current?: { sortable?: SortableEntryData } };
};

type SortableDataEntryWithData = SortableDataEntry & {
  data: { current: { sortable: SortableEntryData } };
};

type TagEntry = {
  value: Value;
  originalIndex: number;
  id: string;
};

type EditingState = {
  id: string;
  selectText: boolean;
};

type DragScrollListener = {
  clear: () => void;
  listen: (ownerDocument: Document, onScroll: () => void) => void;
};

export function shouldRemoveLatestTag(
  key: string,
  draft: string,
  canRemove: boolean,
  hasModifier = false,
): boolean {
  return (
    !hasModifier && canRemove && draft.length === 0 && (key === 'Backspace' || key === 'Delete')
  );
}

/** A key the IME is still composing with belongs to the IME: Enter there picks a candidate. */
function isComposing(event: KeyboardEvent<HTMLInputElement>): boolean {
  // React wraps the native event, Preact hands it over as is.
  const { isComposing, nativeEvent } = event as unknown as {
    isComposing?: boolean;
    nativeEvent?: { isComposing?: boolean };
  };
  return isComposing === true || nativeEvent?.isComposing === true || event.keyCode === 229;
}

function isRemoveButtonKey(key: string): boolean {
  return key === 'Enter' || key === ' ' || key === 'Backspace' || key === 'Delete';
}

function isArrowKey(key: string): boolean {
  return key === 'ArrowLeft' || key === 'ArrowRight' || key === 'ArrowUp' || key === 'ArrowDown';
}

function isKeyboardDragPressed(value: unknown): boolean {
  return value === true || value === 'true';
}

function hasSortableData(
  entry: SortableDataEntry | null | undefined,
): entry is SortableDataEntryWithData {
  return entry?.data?.current?.sortable != null;
}

function getSortableEntries(
  currentEntry: SortableDataEntryWithData,
  droppableContainers: { getEnabled: () => Array<SortableDataEntry | undefined> },
): SortableDataEntryWithData[] {
  return droppableContainers
    .getEnabled()
    .filter(
      (entry): entry is SortableDataEntryWithData =>
        entry != null &&
        !entry.disabled &&
        hasSortableData(entry) &&
        entry.data.current.sortable.containerId === currentEntry.data.current.sortable.containerId,
    )
    .sort(
      (first, second) => first.data.current.sortable.index - second.data.current.sortable.index,
    );
}

/** Left and right move between tags; up and down do nothing, since the tags wrap as text does. */
const tagKeyboardCoordinates: KeyboardCoordinateGetter = (event, args) => {
  const { context } = args;
  if (!isArrowKey(event.code)) {
    return sortableKeyboardCoordinates(event, args);
  }
  event.preventDefault();
  if (event.code === 'ArrowUp' || event.code === 'ArrowDown') {
    return undefined;
  }
  const { active, droppableRects, droppableContainers, over } = context;
  const currentEntry = (
    over != null ? droppableContainers.get(over.id) : droppableContainers.get(active?.id)
  ) as SortableDataEntry | undefined;
  if (!active || !currentEntry || !hasSortableData(currentEntry)) {
    return undefined;
  }
  const entries = getSortableEntries(currentEntry, droppableContainers);
  const currentIndex = entries.findIndex((entry) => entry.id === currentEntry.id);
  if (currentIndex === -1) {
    return undefined;
  }
  const target = entries[currentIndex + (event.code === 'ArrowLeft' ? -1 : 1)];
  const targetRect = target ? droppableRects.get(target.id) : undefined;
  if (targetRect == null) {
    return undefined;
  }
  return { x: targetRect.left, y: targetRect.top };
};

const KEYBOARD_SENSOR_OPTIONS = { coordinateGetter: tagKeyboardCoordinates };

function toTransformCSS(transform: SortableTransform | null): string | undefined {
  if (transform == null) return undefined;
  return `translate3d(${Math.round(transform.x)}px, ${Math.round(transform.y)}px, 0)`;
}

function getTagViewState(
  occurrences: Occurrences,
  enabled: boolean,
  valueCount: number,
): TagViewState {
  const isFixed =
    occurrences.getMinimum() > 0 && occurrences.getMinimum() === occurrences.getMaximum();
  return {
    canAdd: enabled && !occurrences.maximumReached(valueCount),
    canRemove: enabled && valueCount > 0,
    showDrag: enabled && occurrences.multiple() && valueCount >= 2 && !isFixed,
  };
}

function focusElementNextFrame(element: HTMLElement | null | undefined): void {
  requestAnimationFrame(() => element?.focus());
}

function isTabTarget(element: HTMLElement): boolean {
  if (!element.isConnected || element.tabIndex < 0 || element.matches(':disabled')) {
    return false;
  }
  if (element.closest('[hidden], [inert]') != null) {
    return false;
  }
  const style = element.ownerDocument.defaultView?.getComputedStyle(element);
  if (
    style?.display === 'none' ||
    style?.visibility === 'hidden' ||
    style?.visibility === 'collapse'
  ) {
    return false;
  }
  return element.getClientRects().length > 0;
}

function getNextFocusableElements(element: HTMLElement): HTMLElement[] {
  const container = element.closest(`[data-component="${TAG_INPUT_NAME}"]`);
  const focusableElements = Array.from(
    element.ownerDocument.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
  )
    .map((candidate, domIndex) => ({ candidate, domIndex }))
    .sort((first, second) => {
      const firstTabIndex = first.candidate.tabIndex;
      const secondTabIndex = second.candidate.tabIndex;
      const firstIsPositive = firstTabIndex > 0;
      const secondIsPositive = secondTabIndex > 0;
      if (firstIsPositive && secondIsPositive && firstTabIndex !== secondTabIndex) {
        return firstTabIndex - secondTabIndex;
      }
      if (firstIsPositive !== secondIsPositive) {
        return firstIsPositive ? -1 : 1;
      }
      return first.domIndex - second.domIndex;
    })
    .map(({ candidate }) => candidate);
  const currentIndex = focusableElements.indexOf(element);
  if (currentIndex < 0) {
    return [];
  }
  return focusableElements
    .slice(currentIndex + 1)
    .filter((candidate) => !container?.contains(candidate));
}

function focusFirstAvailable(candidates: HTMLElement[]): boolean {
  for (const candidate of candidates) {
    if (!isTabTarget(candidate)) continue;
    candidate.focus();
    if (candidate.ownerDocument.activeElement === candidate) {
      return true;
    }
  }
  return false;
}

function clearCleanupRef(cleanupRef: RefObject<(() => void) | null>): void {
  cleanupRef.current?.();
  cleanupRef.current = null;
}

/** A scroll during a drag ends it: the pointer and the lifted tag would otherwise drift apart. */
function useDragScrollListener(): DragScrollListener {
  const cleanupRef = useRef<(() => void) | null>(null);
  const clear = (): void => clearCleanupRef(cleanupRef);
  useEffect(() => () => clearCleanupRef(cleanupRef), []);
  const listen = (ownerDocument: Document, onScroll: () => void): void => {
    clear();
    ownerDocument.addEventListener('scroll', onScroll, true);
    cleanupRef.current = () => {
      ownerDocument.removeEventListener('scroll', onScroll, true);
    };
  };
  return { clear, listen };
}

function compactHiddenTagSlots(
  values: readonly Value[],
  onMove: (fromIndex: number, toIndex: number) => void,
): void {
  let targetIndex = 0;
  values.forEach((value, index) => {
    if (!isRenderableTagValue(value)) return;
    if (index !== targetIndex) {
      onMove(index, targetIndex);
    }
    targetIndex += 1;
  });
}

function getCompactedTagIndex(values: readonly Value[], index: number): number {
  let compactedIndex = 0;
  for (let currentIndex = 0; currentIndex < index; currentIndex += 1) {
    const value = values[currentIndex];
    if (value !== undefined && isRenderableTagValue(value)) {
      compactedIndex += 1;
    }
  }
  return compactedIndex;
}

function renderTagDraftInput({
  draft,
  accessibleName,
  required,
  enterKeyHint,
  enabled,
  invalid,
  visible,
  inputRef,
  onChange,
  onFocus,
  onKeyDown,
  onPaste,
  onBlur,
  suggestionListId,
  activeSuggestionId,
  suggestionsExpanded,
}: TagDraftInputProps): ReactElement {
  return (
    <li
      className={cn(
        'shrink-0 overflow-hidden',
        visible
          ? 'w-36 opacity-100'
          : 'pointer-events-none w-0 opacity-0 focus-within:pointer-events-auto focus-within:w-36 focus-within:opacity-100',
      )}
    >
      <Input
        ref={inputRef}
        data-mobile-focus-target
        aria-label={accessibleName}
        aria-required={required || undefined}
        enterKeyHint={enterKeyHint}
        className={cn(
          '[&_input]:px-2.5 [&_input]:text-sm',
          '[&>div[data-state]]:h-7 [&>div[data-state]]:border-transparent! [&>div[data-state]]::text-sm',
          '[&>div[data-state]:focus-within]:border-bdr-subtle! [&>div[data-state]]:hover:outline-none!',
          '[&>div[data-state]:focus-within]:ring-0! [&>div[data-state]:focus-within]:ring-offset-0!',
          invalid &&
            '[&>div[data-state]:focus-within]:border-error! [&>div[data-state]]:border-error!',
        )}
        value={draft}
        onChange={(event) => onChange(event.currentTarget.value)}
        onFocus={onFocus}
        onKeyDown={onKeyDown}
        onPaste={onPaste}
        onBlur={onBlur}
        disabled={!enabled}
        aria-invalid={invalid || undefined}
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={suggestionsExpanded}
        aria-controls={suggestionsExpanded ? suggestionListId : undefined}
        aria-activedescendant={activeSuggestionId}
      />
    </li>
  );
}

const TagItem = ({
  id,
  label,
  error,
  enabled,
  editing,
  editDraft,
  editInvalid,
  selectEditText,
  isTabStop,
  showDrag,
  showRemove,
  registerFocusableRef,
  registerRemoveRef,
  onNavigate,
  onDragMove,
  onDeleteKey,
  onEditStart,
  onEditChange,
  onEditCommit,
  onEditCancel,
  onEditRemovePrevious,
  onRemovePointerDown,
  onRemoveKey,
  onRemove,
}: TagItemProps): ReactElement => {
  const t = useInputTypesPhrases();
  const visibleLabel = getVisibleTagLabel(label);
  const tooltipValue = isTagLabelCropped(label) ? label : undefined;
  const editInputRef = useRef<HTMLInputElement | null>(null);
  const skipEditBlur = useRef(false);
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id,
    disabled: !showDrag || editing,
    animateLayoutChanges,
  });
  const isKeyboardDragging = isKeyboardDragPressed(attributes['aria-pressed']);

  useLayoutEffect(() => {
    if (!editing) return;
    skipEditBlur.current = false;
    editInputRef.current?.focus();
    if (selectEditText) {
      editInputRef.current?.select();
    } else {
      const draftLength = editInputRef.current?.value.length ?? 0;
      editInputRef.current?.setSelectionRange(draftLength, draftLength);
    }
  }, [editing, selectEditText]);

  const setRemoveButtonRef = (node: HTMLButtonElement | null): void => {
    registerRemoveRef(node);
    if (!showDrag) {
      registerFocusableRef(node);
    }
  };

  let dragListeners: Omit<NonNullable<typeof listeners>, 'onKeyDown'> | undefined;
  if (listeners != null) {
    const { onKeyDown: _ignored, ...rest } = listeners;
    dragListeners = rest;
  }
  const dragKeyDown = listeners?.onKeyDown as KeyboardEventHandler<HTMLButtonElement> | undefined;

  const dragAccessibilityProps = showDrag
    ? {
        role: attributes.role as ElementRole,
        tabIndex: -1,
        'aria-disabled': attributes['aria-disabled'],
        'aria-pressed': attributes['aria-pressed'],
        'aria-roledescription': attributes['aria-roledescription'],
        'aria-describedby': attributes['aria-describedby'],
      }
    : undefined;

  const handleDragButtonKeyDownCapture: KeyboardEventHandler<HTMLButtonElement> = (event) => {
    if (!event.altKey && !event.ctrlKey && !event.metaKey && isArrowKey(event.key)) {
      event.preventDefault();
    }
  };

  const handleDragButtonKeyDown: KeyboardEventHandler<HTMLButtonElement> = (event) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    if (isKeyboardDragging) {
      if (event.key === 'ArrowLeft') {
        event.preventDefault();
        onDragMove(-1);
        return;
      }
      if (event.key === 'ArrowRight') {
        event.preventDefault();
        onDragMove(1);
        return;
      }
      if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
        event.preventDefault();
        return;
      }
      dragKeyDown?.(event);
      return;
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      event.currentTarget.blur();
      return;
    }
    if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
      event.preventDefault();
      onNavigate(-1);
      return;
    }
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
      event.preventDefault();
      event.currentTarget
        .closest('li')
        ?.querySelector<HTMLButtonElement>('[data-tag-label]')
        ?.focus();
      return;
    }
    if (event.key === 'Backspace' || event.key === 'Delete') {
      event.preventDefault();
      onDeleteKey();
      return;
    }
    if (event.key === ' ' || event.key === 'Enter') {
      dragKeyDown?.(event);
    }
  };

  const handleLabelButtonKeyDown: KeyboardEventHandler<HTMLButtonElement> = (event) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.currentTarget.blur();
      return;
    }
    if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
      event.preventDefault();
      const dragButton = event.currentTarget
        .closest('li')
        ?.querySelector<HTMLButtonElement>('[data-tag-drag]');
      if (dragButton != null) {
        dragButton.focus();
      } else {
        onNavigate(-1);
      }
      return;
    }
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
      event.preventDefault();
      const removeButton = event.currentTarget
        .closest('li')
        ?.querySelector<HTMLButtonElement>('[data-tag-remove]');
      if (removeButton != null) {
        removeButton.focus();
      } else {
        onNavigate(1);
      }
      return;
    }
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      event.stopPropagation();
      onEditStart();
    } else if (event.key.length === 1) {
      event.preventDefault();
      event.stopPropagation();
      onEditStart(event.key, false);
    }
  };

  const handleRemoveButtonKeyDown: KeyboardEventHandler<HTMLButtonElement> = (event) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.currentTarget.blur();
      return;
    }
    if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
      event.preventDefault();
      event.currentTarget
        .closest('li')
        ?.querySelector<HTMLButtonElement>('[data-tag-label]')
        ?.focus();
      return;
    }
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
      event.preventDefault();
      onNavigate(1);
      return;
    }
    if (!isRemoveButtonKey(event.key)) return;
    event.preventDefault();
    event.stopPropagation();
    onRemoveKey();
  };

  const handleEditKeyDown: KeyboardEventHandler<HTMLInputElement> = (event) => {
    if (isComposing(event)) return;
    if (event.key === 'Enter') {
      event.preventDefault();
      event.stopPropagation();
      skipEditBlur.current = onEditCommit(event.currentTarget.value, true, event.currentTarget);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      skipEditBlur.current = true;
      onEditCancel();
    } else if (event.key === 'Backspace' && event.currentTarget.value.length === 0) {
      event.preventDefault();
      event.stopPropagation();
      skipEditBlur.current = true;
      onEditRemovePrevious();
    }
  };

  const handleEditBlur: FocusEventHandler<HTMLInputElement> = (event) => {
    if (skipEditBlur.current) {
      skipEditBlur.current = false;
      return;
    }
    onEditCommit(event.currentTarget.value);
  };

  const editLabel = `${t('enonic.inputTypes.action.edit')}: ${label}`;

  return (
    <Tag
      ref={setNodeRef}
      as="li"
      style={{
        transform: toTransformCSS(transform),
        transition: transition ?? undefined,
        zIndex: isDragging ? 1 : undefined,
      }}
      title={error}
      error={error !== undefined}
      disabled={!enabled}
      dragging={isDragging}
    >
      {showDrag && !editing && (
        <Tag.Handle
          ref={registerFocusableRef}
          data-tag-drag
          className={cn(enabled && (isDragging ? 'cursor-grabbing' : 'cursor-grab'))}
          aria-label={t('enonic.inputTypes.occurrence.reorder')}
          onKeyDownCapture={handleDragButtonKeyDownCapture}
          onKeyDown={handleDragButtonKeyDown}
          {...dragListeners}
          {...dragAccessibilityProps}
        />
      )}
      {editing ? (
        <input
          ref={editInputRef}
          data-tag-editor
          className={cn(
            'h-5 w-36 bg-transparent font-semibold outline-none',
            editInvalid && 'text-error',
          )}
          value={editDraft}
          disabled={!enabled}
          aria-label={editLabel}
          aria-invalid={editInvalid || undefined}
          onChange={(event) => onEditChange(event.currentTarget.value)}
          onKeyDown={handleEditKeyDown}
          onBlur={handleEditBlur}
        />
      ) : (
        <Tooltip value={tooltipValue} side="top" className="max-w-64 whitespace-normal break-words">
          <Tag.Label
            as="button"
            data-tag-label
            tabIndex={enabled && isTabStop ? 0 : -1}
            aria-label={editLabel}
            onKeyDown={handleLabelButtonKeyDown}
            onClick={() => onEditStart()}
          >
            {visibleLabel}
          </Tag.Label>
        </Tooltip>
      )}
      {showRemove && !editing && (
        <Tag.Remove
          ref={setRemoveButtonRef}
          data-tag-remove
          tabIndex={-1}
          aria-label={t('enonic.inputTypes.occurrence.remove')}
          onPointerDown={(event) => {
            event.preventDefault();
            onRemovePointerDown();
          }}
          onMouseDown={(event) => {
            event.preventDefault();
            onRemovePointerDown();
          }}
          onKeyDown={handleRemoveButtonKeyDown}
          onClick={onRemove}
        />
      )}
    </Tag>
  );
};
TagItem.displayName = 'TagItem';

/**
 * A list of string occurrences edited as chips: typed, pasted with separators, suggested,
 * edited in place, reordered. Empty occurrences the engine keeps for the minimum stay hidden
 * and are the first slots a new tag fills.
 */
export const TagInput = ({
  occurrenceIds,
  values,
  onChange,
  onAdd,
  onRemove,
  onMove,
  occurrences,
  input,
  enabled,
  errors,
  occurrenceErrorMessage,
  suggestTags,
}: TagInputProps): ReactElement => {
  const t = useInputTypesPhrases();
  const visibility = useValidationVisibility();
  const isMobile = useSyncExternalStore(subscribeToMobileChanges, getIsMobile);
  const suggestionListId = `${SUGGESTION_LIST_ID}-${useId()}`;
  const [draft, setDraft] = useState('');
  const [isInputActive, setIsInputActive] = useState(false);
  const [hasFocusWithin, setHasFocusWithin] = useState(false);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const tagRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const removeTagRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const draftRef = useRef(draft);
  const skipBlurCommit = useRef(false);
  const isDraggingRef = useRef(false);
  const suggestTagsRef = useRef(suggestTags);
  suggestTagsRef.current = suggestTags;
  const dragScrollListener = useDragScrollListener();
  draftRef.current = draft;

  const tagEntries = values.reduce<TagEntry[]>((entries, value, index) => {
    if (isRenderableTagValue(value)) {
      entries.push({ value, originalIndex: index, id: occurrenceIds[index] ?? String(index) });
    }
    return entries;
  }, []);
  const visibleTagIndexes = new Set(tagEntries.map((entry) => entry.originalIndex));
  const visibleErrors = tagEntries.flatMap((entry) => {
    const error = errors[entry.originalIndex];
    return error != null ? [error] : [];
  });
  const hiddenErrors = errors.filter((_, index) => !visibleTagIndexes.has(index));
  const visibleTagCount = tagEntries.length;
  const { canAdd, canRemove, showDrag } = getTagViewState(occurrences, enabled, visibleTagCount);
  const maximum = occurrences.getMaximum();
  const nextTagReachesMaximum = maximum > 0 && visibleTagCount + 1 >= maximum;
  const enterKeyHint = isMobile ? (nextTagReachesMaximum ? 'next' : 'enter') : undefined;
  const isDraftInputVisible = isInputActive || draft.length > 0;
  const [dragContextKey, setDragContextKey] = useState(0);
  const [suggestedLabels, setSuggestedLabels] = useState<string[]>([]);
  const [activeSuggestionIndex, setActiveSuggestionIndex] = useState(-1);
  const [touched, setTouched] = useState(false);
  const [editingState, setEditingState] = useState<EditingState | null>(null);
  const [editDraft, setEditDraft] = useState('');
  const showInlineInput = canAdd && editingState == null;

  const sensors = useSensors(
    useSensor(PrimaryButtonMouseSensor, MOUSE_SENSOR_OPTIONS),
    useSensor(TouchSensor, HANDLE_TOUCH_SENSOR_OPTIONS),
    useSensor(KeyboardSensor, KEYBOARD_SENSOR_OPTIONS),
  );

  const ids = tagEntries.map((entry) => entry.id);
  const normalizedDraft = normalizeTagDraft(draft);
  const suggestions = getSuggestedTagLabels(suggestedLabels, values, normalizedDraft);
  const suggestionsVisible =
    editingState == null &&
    enabled &&
    canAdd &&
    hasRenderableTagLabel(normalizedDraft) &&
    suggestions.length > 0;
  const activeSuggestion =
    suggestionsVisible && activeSuggestionIndex >= 0
      ? suggestions[activeSuggestionIndex]
      : undefined;
  const activeSuggestionId =
    activeSuggestion != null ? `${suggestionListId}-${activeSuggestionIndex}` : undefined;
  const isDraftDuplicate = hasTagLabel(
    tagEntries.map((entry) => entry.value),
    normalizedDraft,
  );
  const normalizedEditDraft = normalizeTagDraft(editDraft);
  const editingEntry = tagEntries.find((entry) => entry.id === editingState?.id);
  const isEditInvalid =
    editingEntry != null &&
    (!hasRenderableTagLabel(normalizedEditDraft) ||
      hasTagLabel(values, normalizedEditDraft, editingEntry.originalIndex));

  const hasSuppressedHiddenEntries = hiddenErrors.some(
    (entry) => !entry.breaksRequired && entry.validationResults.length === 0,
  );
  const occurrenceErrorVisible = visibility === 'all' || (visibility === 'interactive' && touched);
  const occurrenceError =
    !occurrenceErrorVisible || hasSuppressedHiddenEntries
      ? undefined
      : getOccurrenceErrorMessage(occurrences, visibleErrors, t);
  const firstVisibleFieldError = tagEntries
    .map((entry) => getFirstError(errors[entry.originalIndex]?.validationResults ?? [], t))
    .find(Boolean);
  const hiddenCustomError = hiddenErrors
    .flatMap((entry) => entry.validationResults.filter((result) => result.custom))
    .map((result) => resolveValidationMessage(result, t))
    .find(Boolean);
  const fieldErrorText = firstVisibleFieldError ?? hiddenCustomError;
  const fieldMessage = fieldErrorText ?? (visibility !== 'all' ? occurrenceError : undefined);
  const { markEdited, announcement } = useEditAnnouncement(
    input.getLabel(),
    fieldMessage ?? occurrenceErrorMessage,
  );
  const hasErrors = fieldErrorText != null || occurrenceError != null;

  const focusInput = (): void => {
    setIsInputActive(true);
    inputRef.current?.focus();
  };

  const hasSuggester = suggestTags != null;
  useEffect(() => {
    if (!hasSuggester || !enabled || !canAdd || !hasRenderableTagLabel(normalizedDraft)) {
      setSuggestedLabels([]);
      setActiveSuggestionIndex(-1);
      return undefined;
    }
    let stale = false;
    setSuggestedLabels([]);
    setActiveSuggestionIndex(-1);
    const timeoutId = setTimeout(() => {
      suggestTagsRef.current?.(normalizedDraft).then(
        (labels) => {
          if (!stale) setSuggestedLabels(labels);
        },
        () => {
          if (!stale) setSuggestedLabels([]);
        },
      );
    }, SUGGESTION_DEBOUNCE_MS);
    return () => {
      stale = true;
      clearTimeout(timeoutId);
    };
  }, [hasSuggester, normalizedDraft, enabled, canAdd]);

  const handleFieldActivate = (): void => {
    if (!canAdd || !enabled) return;
    focusInput();
  };

  const handleInputFocus = (): void => {
    skipBlurCommit.current = false;
    setIsInputActive(true);
  };

  const focusTagAt = (index: number): void => {
    requestAnimationFrame(() => {
      if (index < 0) return;
      if (index >= visibleTagCount) {
        inputRef.current?.focus();
        return;
      }
      tagRefs.current[index]?.focus();
    });
  };

  const focusLabelAt = (index: number): void => {
    requestAnimationFrame(() => {
      if (index < 0) return;
      if (index >= visibleTagCount) {
        inputRef.current?.focus();
        return;
      }
      wrapperRef.current
        ?.querySelectorAll<HTMLButtonElement>('[data-tag-label]')
        .item(index)
        ?.focus();
    });
  };

  const focusRemoveAt = (index: number): void => {
    requestAnimationFrame(() => {
      if (index < 0) return;
      if (index >= visibleTagCount) {
        inputRef.current?.focus();
        return;
      }
      (removeTagRefs.current[index] ?? tagRefs.current[index])?.focus();
    });
  };

  const focusTagIndexNextFrame = (index: number): void => {
    requestAnimationFrame(() => {
      if (index < 0) return;
      tagRefs.current[index]?.focus();
    });
  };

  const setDraftValue = (value: string): void => {
    draftRef.current = value;
    setDraft(value);
  };

  const commitTagLabels = (
    rawLabels: string[],
    { focusTarget, clearDraft = false }: CommitTagLabelsOptions = {},
  ): CommitTagLabelsResult => {
    setTouched(true);
    const remainingCapacity =
      maximum === 0 ? Number.POSITIVE_INFINITY : Math.max(maximum - visibleTagCount, 0);
    if (remainingCapacity === 0) {
      return { committedCount: 0, usedHiddenSlots: 0 };
    }
    const knownLabels = new Set(
      values.map((value) => normalizeTagDraft(getTagLabel(value))).filter(hasRenderableTagLabel),
    );
    const labelsToCommit: string[] = [];
    rawLabels.forEach((rawLabel) => {
      if (labelsToCommit.length >= remainingCapacity) return;
      const normalizedLabel = normalizeTagDraft(rawLabel);
      if (!hasRenderableTagLabel(normalizedLabel) || knownLabels.has(normalizedLabel)) return;
      knownLabels.add(normalizedLabel);
      labelsToCommit.push(normalizedLabel);
    });
    if (labelsToCommit.length === 0) {
      return { committedCount: 0, usedHiddenSlots: 0 };
    }
    markEdited();
    const nextVisibleTagCount = visibleTagCount + labelsToCommit.length;
    const hasRoomForAnother = maximum === 0 || nextVisibleTagCount < maximum;
    const nextFocusableElements =
      isMobile && focusTarget != null && !hasRoomForAnother
        ? getNextFocusableElements(focusTarget)
        : [];
    const usedHiddenSlots = Math.min(
      Math.max(values.length - visibleTagCount, 0),
      labelsToCommit.length,
    );
    if (usedHiddenSlots > 0) {
      compactHiddenTagSlots(values, onMove);
    }
    labelsToCommit.forEach((label, index) => {
      const nextValue = ValueTypes.STRING.newValue(label);
      if (index < usedHiddenSlots) {
        onChange(visibleTagCount + index, nextValue, label);
        return;
      }
      onAdd(nextValue);
    });
    if (clearDraft || !hasRoomForAnother) {
      setDraftValue('');
    }
    if (focusTarget != null) {
      if (hasRoomForAnother) {
        focusElementNextFrame(focusTarget);
      } else {
        skipBlurCommit.current = true;
        setIsInputActive(false);
        const lastTagIndex = nextVisibleTagCount - 1;
        requestAnimationFrame(() => {
          requestAnimationFrame(() => {
            if (!focusFirstAvailable(nextFocusableElements)) {
              (removeTagRefs.current[lastTagIndex] ?? tagRefs.current[lastTagIndex])?.focus();
            }
          });
        });
      }
    }
    return { committedCount: labelsToCommit.length, usedHiddenSlots };
  };

  const commitDraft = (
    focusTarget?: HTMLInputElement,
    excludedIndex?: number,
    rawDraft = draftRef.current,
  ): CommitDraftResult => {
    const normalized = normalizeTagDraft(rawDraft);
    if (normalized.length === 0) {
      setDraftValue('');
      return { committed: false, usedHiddenSlot: false };
    }
    if (hasTagLabel(values, normalized, excludedIndex) || !canAdd) {
      return { committed: false, usedHiddenSlot: false };
    }
    const { committedCount, usedHiddenSlots } = commitTagLabels([normalized], {
      focusTarget,
      clearDraft: true,
    });
    return { committed: committedCount > 0, usedHiddenSlot: usedHiddenSlots > 0 };
  };

  const commitSuggestion = (
    label: string,
    focusTarget: HTMLInputElement | null = inputRef.current,
  ): void => {
    commitTagLabels([label], { focusTarget: focusTarget ?? undefined, clearDraft: true });
    setSuggestedLabels([]);
    setActiveSuggestionIndex(-1);
  };

  const prepareRemove = (): void => {
    skipBlurCommit.current = true;
  };

  const handleRemove = (index: number, options: RemoveTagOptions = {}): void => {
    if (values[index] === undefined) return;
    setTouched(true);
    markEdited();
    const { activateInput = false, focusPreviousTag = false, commitCurrentDraft = false } = options;
    let removeIndex = index;
    if (commitCurrentDraft) {
      const { usedHiddenSlot } = commitDraft(undefined, index);
      if (usedHiddenSlot) {
        removeIndex = getCompactedTagIndex(values, index);
      }
    }
    onRemove(removeIndex);
    if (focusPreviousTag) {
      const compactedIndex = getCompactedTagIndex(values, index);
      const targetIndex = Math.max(0, compactedIndex - 1);
      requestAnimationFrame(() => {
        (removeTagRefs.current[targetIndex] ?? tagRefs.current[targetIndex])?.focus();
      });
      return;
    }
    if (activateInput) {
      focusInput();
      return;
    }
    setIsInputActive(false);
  };

  const handleTagNavigate = (index: number, direction: -1 | 1): void => {
    if (direction === -1) {
      focusRemoveAt(index + direction);
    } else {
      focusTagAt(index + direction);
    }
  };

  const handleKeyboardDragMove = (index: number, direction: -1 | 1): void => {
    const targetIndex = index + direction;
    const from = tagEntries[index];
    const to = tagEntries[targetIndex];
    if (from === undefined || to === undefined) return;
    onMove(from.originalIndex, to.originalIndex);
    focusTagAt(targetIndex);
  };

  const startEditing = (id: string, label: string, selectText = true): void => {
    setEditingState({ id, selectText });
    setEditDraft(label);
    setIsInputActive(false);
  };

  const cancelEditing = (focusIndex?: number): void => {
    setEditingState(null);
    setEditDraft('');
    if (focusIndex != null) {
      focusLabelAt(focusIndex);
    }
  };

  const focusDraftInput = (): void => {
    setIsInputActive(true);
    requestAnimationFrame(() => inputRef.current?.focus());
  };

  const commitEditing = (
    rawDraft: string,
    explicit = false,
    focusTarget?: HTMLInputElement,
  ): boolean => {
    if (editingEntry == null) return false;
    const normalized = normalizeTagDraft(rawDraft);
    if (!hasRenderableTagLabel(normalized)) {
      markEdited();
      onRemove(editingEntry.originalIndex);
      cancelEditing();
      if (explicit) focusDraftInput();
      return true;
    }
    if (hasTagLabel(values, normalized, editingEntry.originalIndex)) {
      if (!explicit) {
        cancelEditing();
        return true;
      }
      return false;
    }
    const editingVisibleIndex = tagEntries.findIndex((entry) => entry.id === editingEntry.id);
    const nextFocusableElements =
      explicit && isMobile && !canAdd && focusTarget != null
        ? getNextFocusableElements(focusTarget)
        : [];
    const currentLabel = normalizeTagDraft(getTagLabel(editingEntry.value));
    if (normalized !== currentLabel) {
      markEdited();
      onChange(editingEntry.originalIndex, ValueTypes.STRING.newValue(normalized), normalized);
    }
    cancelEditing();
    if (explicit) {
      if (canAdd) {
        focusDraftInput();
      } else {
        requestAnimationFrame(() => {
          requestAnimationFrame(() => {
            if (!focusFirstAvailable(nextFocusableElements)) {
              (
                removeTagRefs.current[editingVisibleIndex] ?? tagRefs.current[editingVisibleIndex]
              )?.focus();
            }
          });
        });
      }
    }
    return true;
  };

  const removeEditingAndEditPrevious = (): void => {
    if (editingEntry == null) return;
    markEdited();
    const visibleIndex = tagEntries.findIndex((entry) => entry.id === editingEntry.id);
    const previousEntry = tagEntries[visibleIndex - 1];
    onRemove(editingEntry.originalIndex);
    if (previousEntry != null) {
      startEditing(previousEntry.id, getTagLabel(previousEntry.value));
    } else {
      cancelEditing();
      focusDraftInput();
    }
  };

  const editLastTagFromInput = (draftInput: HTMLInputElement): void => {
    const lastEntry = tagEntries[visibleTagCount - 1];
    if (lastEntry == null) return;
    skipBlurCommit.current = true;
    draftInput.blur();
    startEditing(lastEntry.id, getTagLabel(lastEntry.value));
  };

  const handleFieldClick: MouseEventHandler<HTMLElement> = (event) => {
    if (event.target === event.currentTarget) {
      handleFieldActivate();
    }
  };

  const getTagItemProps = (entry: TagEntry, index: number): TagItemProps => ({
    id: entry.id,
    label: getTagLabel(entry.value),
    error: getFirstError(errors[entry.originalIndex]?.validationResults ?? [], t),
    enabled,
    editing: editingState?.id === entry.id,
    editDraft,
    editInvalid: editingState?.id === entry.id && isEditInvalid,
    selectEditText: editingState?.selectText ?? true,
    isTabStop: !showInlineInput && !hasFocusWithin && index === visibleTagCount - 1,
    showDrag,
    showRemove: canRemove,
    registerFocusableRef: (node) => {
      tagRefs.current[index] = node;
    },
    registerRemoveRef: (node) => {
      removeTagRefs.current[index] = node;
    },
    onNavigate: (direction) => handleTagNavigate(index, direction),
    onDragMove: (direction) => handleKeyboardDragMove(index, direction),
    onDeleteKey: () => handleRemove(entry.originalIndex, { focusPreviousTag: true }),
    onEditStart: (initialDraft = getTagLabel(entry.value), selectText = true) =>
      startEditing(entry.id, initialDraft, selectText),
    onEditChange: setEditDraft,
    onEditCommit: commitEditing,
    onEditCancel: () => cancelEditing(index),
    onEditRemovePrevious: removeEditingAndEditPrevious,
    onRemovePointerDown: prepareRemove,
    onRemoveKey: () =>
      handleRemove(entry.originalIndex, { activateInput: true, commitCurrentDraft: true }),
    onRemove: () => {
      handleRemove(entry.originalIndex, { commitCurrentDraft: true });
      skipBlurCommit.current = false;
    },
  });

  const commitAndLeaveInput = (
    draftInput: HTMLInputElement,
    focusFn: (index: number) => void,
  ): void => {
    const { committed } = commitDraft(undefined, undefined, draftInput.value);
    const focusIndex = committed && visibleTagCount === 0 ? 0 : visibleTagCount - 1;
    skipBlurCommit.current = true;
    setIsInputActive(false);
    draftInput.blur();
    focusFn(focusIndex);
  };

  const handleKeyDown: KeyboardEventHandler<HTMLInputElement> = (event) => {
    if (isComposing(event)) return;
    if (isMobile && event.key === 'Enter') {
      event.stopPropagation();
    }
    if (suggestionsVisible && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
      event.preventDefault();
      setActiveSuggestionIndex((current) => {
        if (event.key === 'ArrowDown') {
          return current < suggestions.length - 1 ? current + 1 : 0;
        }
        return current > 0 ? current - 1 : suggestions.length - 1;
      });
      return;
    }
    if (event.key === 'Enter' && activeSuggestion != null) {
      event.preventDefault();
      commitSuggestion(activeSuggestion, event.currentTarget);
      return;
    }
    if (event.key === 'Escape' && suggestionsVisible) {
      event.preventDefault();
      setSuggestedLabels([]);
      setActiveSuggestionIndex(-1);
      return;
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      commitAndLeaveInput(event.currentTarget, focusTagIndexNextFrame);
      return;
    }
    const isAtStart =
      event.currentTarget.selectionStart === 0 && event.currentTarget.selectionEnd === 0;
    if (
      visibleTagCount > 0 &&
      isAtStart &&
      (event.key === 'ArrowLeft' || event.key === 'ArrowUp')
    ) {
      event.preventDefault();
      commitAndLeaveInput(
        event.currentTarget,
        event.key === 'ArrowLeft' && draftRef.current.length === 0 ? focusLabelAt : focusRemoveAt,
      );
      return;
    }
    if (visibleTagCount > 0 && isAtStart && event.key === 'Backspace') {
      event.preventDefault();
      if (draftRef.current.length === 0) {
        editLastTagFromInput(event.currentTarget);
      } else {
        commitAndLeaveInput(event.currentTarget, focusRemoveAt);
      }
      return;
    }
    if (event.key !== 'Enter' && event.key !== ',') return;
    event.preventDefault();
    commitDraft(event.currentTarget);
  };

  const handlePaste: ClipboardEventHandler<HTMLInputElement> = (event) => {
    const pastedText = event.clipboardData?.getData('text/plain');
    if (pastedText == null || !hasPastedTagSeparators(pastedText)) return;
    event.preventDefault();
    const pastedLabels = getPastedTagLabels(pastedText);
    if (pastedLabels.length === 0) return;
    const currentDraft = normalizeTagDraft(draftRef.current);
    const labelsToCommit = hasRenderableTagLabel(currentDraft)
      ? [currentDraft, ...pastedLabels]
      : pastedLabels;
    commitTagLabels(labelsToCommit, { focusTarget: event.currentTarget, clearDraft: true });
  };

  const handleBlur: FocusEventHandler<HTMLInputElement> = (event) => {
    if (skipBlurCommit.current) {
      skipBlurCommit.current = false;
      return;
    }
    setTouched(true);
    commitDraft(undefined, undefined, event.currentTarget.value);
    setIsInputActive(false);
  };

  const handleDragEnd = (event: DragEndEvent): void => {
    isDraggingRef.current = false;
    dragScrollListener.clear();
    const { active, over } = event;
    if (over == null || active.id === over.id) return;
    const from = tagEntries[ids.indexOf(String(active.id))];
    const to = tagEntries[ids.indexOf(String(over.id))];
    if (from === undefined || to === undefined) return;
    onMove(from.originalIndex, to.originalIndex);
  };

  const handleDragStart = (): void => {
    isDraggingRef.current = true;
    dragScrollListener.clear();
    const ownerDocument = wrapperRef.current?.ownerDocument;
    if (ownerDocument == null) return;
    dragScrollListener.listen(ownerDocument, () => {
      if (!isDraggingRef.current) return;
      isDraggingRef.current = false;
      dragScrollListener.clear();
      setDragContextKey((current) => current + 1);
    });
  };

  const handleDragCancel = (): void => {
    isDraggingRef.current = false;
    dragScrollListener.clear();
  };

  return (
    <div data-component={TAG_INPUT_NAME} className="flex flex-col gap-y-2">
      <div
        ref={wrapperRef}
        className={cn(
          'rounded border border-bdr-subtle px-2 py-2',
          'hover:outline-2 hover:outline-bdr-subtle hover:-outline-offset-1',
          'focus-within:border-bdr-solid focus-within:outline-none',
          'focus-within:ring-3 focus-within:ring-ring focus-within:ring-offset-3 focus-within:ring-offset-ring-offset',
          'transition-highlight',
          canAdd && 'cursor-text',
          hasErrors &&
            'border-error focus-within:border-error focus-within:ring-error hover:outline-error',
        )}
        onClick={handleFieldClick}
        onFocus={() => setHasFocusWithin(true)}
        onBlur={() => {
          requestAnimationFrame(() => {
            const wrapper = wrapperRef.current;
            if (!wrapper?.contains(wrapper.ownerDocument.activeElement)) {
              setHasFocusWithin(false);
            }
          });
        }}
      >
        <DndContext
          key={dragContextKey}
          sensors={sensors}
          collisionDetection={closestCenter}
          autoScroll={false}
          onDragStart={handleDragStart}
          onDragEnd={handleDragEnd}
          onDragCancel={handleDragCancel}
        >
          <SortableContext items={ids} strategy={rectSortingStrategy}>
            <ul className="flex flex-wrap items-center gap-2" onClick={handleFieldClick}>
              {tagEntries.map((entry, index) => (
                <TagItem key={entry.id} {...getTagItemProps(entry, index)} />
              ))}
              {showInlineInput &&
                renderTagDraftInput({
                  draft,
                  accessibleName: getInputAccessibleName(input),
                  required: occurrences.minimumBreached(visibleTagCount),
                  enterKeyHint,
                  enabled,
                  invalid: isDraftDuplicate,
                  visible: isDraftInputVisible,
                  inputRef,
                  onChange: setDraftValue,
                  onFocus: handleInputFocus,
                  onKeyDown: handleKeyDown,
                  onPaste: handlePaste,
                  onBlur: handleBlur,
                  suggestionListId,
                  activeSuggestionId,
                  suggestionsExpanded: suggestionsVisible,
                })}
            </ul>
          </SortableContext>
        </DndContext>
        {suggestionsVisible ? (
          <ul
            id={suggestionListId}
            role="listbox"
            className="mt-2 max-h-48 overflow-y-auto rounded border border-bdr-subtle bg-surface-primary shadow-md"
          >
            {suggestions.map((suggestion, index) => (
              <li
                key={suggestion}
                id={`${suggestionListId}-${index}`}
                role="option"
                aria-selected={activeSuggestionIndex === index}
              >
                <button
                  type="button"
                  tabIndex={-1}
                  className={cn(
                    'block w-full px-3 py-1.5 text-left text-sm',
                    activeSuggestionIndex === index
                      ? 'bg-surface-selected text-alt'
                      : 'hover:bg-surface-neutral',
                  )}
                  onPointerDown={(event) => event.preventDefault()}
                  onMouseDown={(event) => event.preventDefault()}
                  onMouseEnter={() => setActiveSuggestionIndex(index)}
                  onClick={() => commitSuggestion(suggestion)}
                >
                  {suggestion}
                </button>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
      <FieldError message={fieldMessage} />
      <LiveAnnouncement announcement={announcement} />
    </div>
  );
};
TagInput.displayName = TAG_INPUT_NAME;
