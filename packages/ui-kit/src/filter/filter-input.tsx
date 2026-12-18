import {
  Button,
  cn,
  Combobox,
  FilledSquareCheck,
  IconButton,
  Listbox,
  Tag,
  useCombobox,
  useComposedRefs,
  useControlledState,
  usePhrases,
} from '@enonic/ui';
import { Check, Square, X } from 'lucide-react';
import {
  forwardRef,
  type KeyboardEvent,
  type PointerEvent,
  type ReactElement,
  type Ref,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import {
  fieldTyped,
  groupedValues,
  isOffered,
  matchingFields,
  matchingValues,
  termLabel,
  type FilterField,
  type FilterValue,
} from './filter-fields';
import { filterInputPhrases } from './filter-input.phrases';
import {
  EMPTY_FILTER,
  fieldTerm,
  isFieldTerm,
  sameQuery,
  sameTerm,
  termKey,
  textTerm,
  withoutTerm,
  withTerm,
  withTermAt,
  type FieldTerm,
  type FilterQuery,
  type FilterTerm,
  type TextTerm,
} from './filter-query';

export type FilterInputProps = {
  /** What the dropdown offers. None leaves the input a free-text search. */
  fields: readonly FilterField[];
  /** The query, controlled; leave it out and the input keeps its own, starting from `defaultValue`. */
  value?: FilterQuery;
  defaultValue?: FilterQuery;
  onChange?: (query: FilterQuery) => void;
  /** What the empty input invites, named for the list: `Search users`. Defaults to the kit's "Search". */
  placeholder?: string;
  /**
   * The typed text narrows the list without Enter: once the typing pauses, the query carries it as
   * its last text term, replaced as the text changes and gone when it is deleted. `true` waits
   * 300 ms, a number that many. Enter still turns the text into a tag.
   */
  autoSearch?: boolean | number;
  disabled?: boolean;
  /** The tags are the whole content: no input, no crosses, no clearing. */
  readOnly?: boolean;
  /** The box reads as invalid; what is wrong with the query is the caller's to say beside it. */
  error?: boolean;
  className?: string;
  'data-component'?: string;
};

const FILTER_INPUT_NAME = 'FilterInput';

// One listbox holds both stages, so the ids say which kind of option was picked.
const FIELD_OPTION = 'field:';
const VALUE_OPTION = 'value:';

const AUTO_SEARCH_DELAY = 300;

/**
 * The tag whose condition is being changed: where it stands among the tags, what it held when it
 * was opened, and the tags it stands among — as the component last knew them.
 */
type EditTarget = { index: number; term: FieldTerm; query: FilterQuery };
const NO_SELECTION: readonly string[] = [];

/**
 * The filter of a list: values of predefined fields combined with free text, a tag for every term —
 * a text, or a condition on a field with its values listed in it. The dropdown opens on a click, a
 * keystroke or an arrow — not on focus, so the focus the library returns to the input on Escape does
 * not reopen it. The fields come first; picking one or typing its label and a colon opens its values
 * with their hit counts for a new condition, which is added to the ones the query holds, on the same
 * field or another; clicking a tag opens the values of its condition, to change it. A field that takes several values ticks them and narrows
 * nothing until they are applied — Enter or the Apply button; a single-choice field takes the value
 * picked. Enter in the input applies what is ticked, takes the value named by typing when nothing
 * is, or adds typed text as a tag when no field is entered. The ref is the text input's.
 */
const FilterInput = forwardRef<HTMLInputElement, FilterInputProps>(
  (
    {
      fields,
      value: controlledValue,
      defaultValue = EMPTY_FILTER,
      onChange: onValueChange,
      placeholder: ownPlaceholder,
      autoSearch = false,
      disabled = false,
      readOnly = false,
      error = false,
      className,
      'data-component': componentName = FILTER_INPUT_NAME,
    },
    ref,
  ): ReactElement => {
    const inputRef = useRef<HTMLInputElement>(null);
    const composedRef = useComposedRefs(ref, inputRef);
    const stopRefs = useRef(new Map<string, HTMLElement>());
    const controlRef = useRef<HTMLDivElement>(null);
    const pickedRef = useRef(false);
    const headingId = useId();
    const [value, onChange] = useControlledState(controlledValue, defaultValue, onValueChange);
    const [text, setText] = useState('');
    const [open, setOpen] = useState(false);
    const [fieldId, setFieldId] = useState<string>();
    const [activeOption, setActiveOption] = useState<string | null>(null);
    const [announcement, setAnnouncement] = useState({ text: '', key: 0 });
    const [draft, setDraft] = useState<TextTerm>();
    const [target, setTarget] = useState<EditTarget>();
    const [session, setSession] = useState(0);
    const [focusList, setFocusList] = useState(false);

    const t = usePhrases(filterInputPhrases);
    const filterLabel = t('enonic.uiKit.filterInput.label');
    const placeholder = ownPlaceholder ?? t('enonic.uiKit.filterInput.placeholder');
    const valuePlaceholder = t('enonic.uiKit.filterInput.valuePlaceholder');
    const clearLabel = t('enonic.uiKit.filterInput.clear');
    const clearedLabel = t('enonic.uiKit.filterInput.cleared');
    const noMatchesLabel = t('enonic.uiKit.filterInput.noMatches');
    const loadingLabel = t('enonic.uiKit.filterInput.loading');
    const applyLabel = t('enonic.uiKit.filterInput.apply');
    const separator = t('enonic.uiKit.filterInput.valueSeparator');

    // The text auto-search put into the query is the input's, not a tag: the tags and every
    // operation on them read the query without it, and it is put back on the way out.
    const held =
      draft !== undefined && value.some((term) => sameTerm(term, draft)) ? draft : undefined;
    const committed = held === undefined ? value : value.filter((term) => !sameTerm(term, held));
    const tags = committed;
    const searchDelay =
      autoSearch === false ? undefined : autoSearch === true ? AUTO_SEARCH_DELAY : autoSearch;

    const field = fields.find(({ id }) => id === fieldId);
    const staged = field !== undefined && field.multiple !== false;
    const stage = field === undefined ? 'fields' : 'values';
    const offeredFields = field === undefined ? matchingFields(fields, text) : [];
    const offeredGroups =
      field === undefined ? [] : groupedValues(matchingValues(field.values, text));
    const offeredValues = offeredGroups.flatMap(({ values }) => values);
    // The tag whose values are open. A field entered any other way is a new condition, with nothing
    // picked yet. The tag is the one at the index it was opened at, as long as it holds what it held
    // then: a query changed from outside may have another condition there, and that one is not to
    // be changed in its place. An equal one would pass for it, so where the tags are not the ones
    // the component knew and the condition is held more than once, the tag counts as gone.
    const opened = target === undefined ? undefined : committed[target.index];
    const repeated = (query: FilterQuery, term: FieldTerm): boolean =>
      query.filter((held) => sameTerm(held, term)).length > 1;
    const edited =
      field !== undefined &&
      target !== undefined &&
      opened !== undefined &&
      isFieldTerm(opened) &&
      opened.field === field.id &&
      sameTerm(opened, target.term) &&
      (sameQuery(committed, target.query) ||
        !(repeated(committed, target.term) || repeated(target.query, target.term)))
        ? opened
        : undefined;
    const editedIndex = edited === undefined ? undefined : target?.index;
    const lost = target !== undefined && edited === undefined;
    const picked = field === undefined ? undefined : new Set(edited?.values);
    // The values stage always has something to say — a value, "no matches", the field's notice.
    const inert = disabled || readOnly;
    const shown = !inert && !lost && open && (stage === 'values' || offeredFields.length > 0);
    const active = !inert && (value.length > 0 || text.length > 0 || field !== undefined);

    // ? The library highlights an option only while it has the focus, so from the input Enter would act
    // ? on nothing the user can see. The active option is held here instead: the first one the list
    // ? offers, until the user moves it — except in the fields stage with text typed, where Enter is
    // ? the search and nothing is highlighted.
    const optionIds =
      field === undefined
        ? text.length === 0
          ? offeredFields.map(({ id }) => `${FIELD_OPTION}${id}`)
          : []
        : offeredValues
            .filter((candidate) => isOffered(candidate) || picked?.has(candidate.id) === true)
            .map(({ id }) => `${VALUE_OPTION}${id}`);
    const highlighted =
      activeOption !== null && optionIds.includes(activeOption)
        ? activeOption
        : (optionIds[0] ?? null);

    const fieldPrefixes = (label: string): string[] => [
      t('enonic.uiKit.filterInput.fieldPrefix', label),
      `${label}:`,
    ];

    // ! Memoized on the entering of the field and the values the tag held when it was opened, not on
    // ! the query or the tag's index: the library takes a new array for a new selection and drops
    // ! what was ticked. A field entered again is one; another tag taken back is not, though it moves
    // ! this one, nor are the same values handed back in another order. The values are in the order
    // ! the query held them, which Apply keeps.
    const heldIds =
      staged && fieldId !== undefined
        ? JSON.stringify([String(session), ...(target?.term.values ?? [])])
        : undefined;
    const selection = useMemo(
      () =>
        heldIds === undefined
          ? NO_SELECTION
          : (JSON.parse(heldIds) as string[]).slice(1).map((id) => `${VALUE_OPTION}${id}`),
      [heldIds],
    );

    const nameOf = (term: FilterTerm): string => {
      const { field: fieldName, value: valueName } = termLabel(term, fields, separator);
      return fieldName === undefined
        ? valueName
        : t('enonic.uiKit.filterInput.term', fieldName, valueName);
    };

    // The committed terms, with the input's own text put back behind them.
    const emit = (terms: FilterQuery): void => {
      onChange(held === undefined ? terms : withTerm(terms, held));
    };

    // The content of the query, not the array: a parent may build an equal one on every render,
    // and the pause is counted from the typing.
    const queryKey = JSON.stringify(value);

    useEffect(() => {
      if (searchDelay === undefined || inert) {
        return undefined;
      }

      // The query came back without the text it was given: it was reset from outside.
      if (draft !== undefined && held === undefined) {
        setDraft(undefined);
        if (fieldId === undefined) {
          setText('');
        }
        return undefined;
      }

      const typed = fieldId === undefined ? textTerm(text) : undefined;
      const live =
        typed !== undefined && !committed.some((term) => sameTerm(term, typed)) ? typed : undefined;
      if (live?.text === held?.text) {
        return undefined;
      }

      const timer = setTimeout(
        () => {
          setDraft(live);
          onChange(live === undefined ? committed : [...committed, live]);
        },
        live === undefined ? 0 : searchDelay,
      );
      return () => clearTimeout(timer);
    }, [text, queryKey, draft, fieldId, searchDelay, inert]);

    // A filter that takes nothing has no list to take it from: the field is left as on a blur.
    useEffect(() => {
      if (!inert) {
        return;
      }

      setOpen(false);
      if (fieldId !== undefined) {
        setFieldId(undefined);
        setTarget(undefined);
        setText('');
      }
    }, [inert]);

    // The tag being changed is gone from where it was: there is nothing left to apply to.
    useEffect(() => {
      if (lost) {
        setFieldId(undefined);
        setTarget(undefined);
        setText('');
        setOpen(false);
      }
    }, [lost]);

    const focusInput = (): void => {
      inputRef.current?.focus();
    };

    // Keyed, so the same message twice in a row is a new node the live region speaks again.
    const announce = (text: string): void => {
      setAnnouncement((previous) => ({ text, key: previous.key + 1 }));
    };

    const openList = (): void => {
      setOpen(true);
    };

    const enterField = (next: FilterField | undefined, typed = ''): void => {
      setFieldId(next?.id);
      setTarget(undefined);
      setText(typed);
      if (next !== undefined) {
        setSession((previous) => previous + 1);
        setActiveOption(null);
        openList();
      }
    };

    // The typed text becomes a tag, and stops being the input's.
    const addText = (term: TextTerm): void => {
      setDraft(undefined);
      const next = withTerm(committed, term);
      if (next === committed) {
        // A tag repeated: nothing to add, but the text typed on the way is no longer the input's.
        if (held !== undefined) {
          onChange(committed);
        }
        return;
      }

      onChange(next);
      announce(t('enonic.uiKit.filterInput.added', term.text));
    };

    const remove = (index: number): void => {
      const term = tags[index];
      if (term === undefined) {
        return;
      }

      // The tag being changed follows the tags that are left, with what is ticked for it; taken
      // back itself, it leaves nothing to change.
      const next = withoutTerm(committed, index);
      if (target !== undefined && index === target.index) {
        enterField(undefined);
        setOpen(false);
      } else if (target !== undefined) {
        setTarget({
          ...target,
          index: index < target.index ? target.index - 1 : target.index,
          query: next,
        });
      }
      emit(next);
      announce(t('enonic.uiKit.filterInput.removed', nameOf(term)));
    };

    // The values applied for the entered field. Opened from a tag, they replace that condition's,
    // and none takes it out. Otherwise they are a new condition, added to whatever the query holds
    // for the field, the very same one included.
    const applyValues = (ids: readonly string[]): void => {
      if (field === undefined) {
        return;
      }

      if (lost) {
        return;
      }

      const [first, ...rest] = ids;
      const term = first === undefined ? undefined : fieldTerm(field.id, first, ...rest);
      if (edited === undefined || editedIndex === undefined) {
        if (term !== undefined) {
          emit([...committed, term]);
          announce(t('enonic.uiKit.filterInput.added', nameOf(term)));
        }
        return;
      }

      const before = nameOf(edited);
      if (term === undefined) {
        setTarget(undefined);
        emit(withoutTerm(committed, editedIndex));
        announce(t('enonic.uiKit.filterInput.removed', before));
      } else if (!sameTerm(term, edited)) {
        const next = withTermAt(committed, editedIndex, term);
        setTarget({ index: editedIndex, term, query: next });
        emit(next);
        announce(t('enonic.uiKit.filterInput.replaced', before, nameOf(term)));
      }
    };

    // One value taken at once, with nothing to apply: a single-choice field swaps its value, and
    // Enter in the input takes the one named by typing. A value the field already holds stays — a
    // single choice is a radio button, and the tag's cross is what takes it back. Either way the
    // pick leaves the field and closes the list.
    const pickValue = (candidate: FilterValue): void => {
      if (field === undefined) {
        return;
      }

      if (picked?.has(candidate.id) !== true) {
        applyValues(field.multiple === false ? [candidate.id] : [...(picked ?? []), candidate.id]);
      }
      setActiveOption(null);
      enterField(undefined);
      setOpen(false);
    };

    const handleTextChange = (typed: string | undefined): void => {
      const named =
        field === undefined ? fieldTyped(fields, typed ?? '', fieldPrefixes) : undefined;
      if (named !== undefined) {
        enterField(named.field, named.text);
        return;
      }

      setText(typed ?? '');
      openList();
    };

    const handlePick = (ids: readonly string[]): void => {
      // Staged, the library hands over everything ticked, once, on Apply; it closes the list itself.
      if (staged) {
        applyValues(ids.map((id) => id.slice(VALUE_OPTION.length)));
        return;
      }

      const [id] = ids;
      if (id === undefined) {
        return;
      }

      if (id.startsWith(FIELD_OPTION)) {
        pickedRef.current = true;
        enterField(fields.find((candidate) => candidate.id === id.slice(FIELD_OPTION.length)));
        setFocusList(true);
      } else if (field !== undefined) {
        const candidate = field.values.find(
          ({ id: valueId }) => valueId === id.slice(VALUE_OPTION.length),
        );
        if (candidate !== undefined) {
          pickValue(candidate);
        }
      }
      // ! Synchronously, before the library's blur check runs: the option that was clicked is about to
      // ! unmount with the focus on it, and a focus that landed on the body would read as leaving.
      focusInput();
    };

    const handleOpenChange = (next: boolean): void => {
      // ! A single-select combobox closes on a pick. Picking a field swaps the stage instead, so the
      // ! close that pick asks for is the one to ignore.
      if (!next && pickedRef.current) {
        pickedRef.current = false;
        return;
      }

      // Leaving the filter abandons a field no value was picked for: a bare `Field:` prefix left in
      // the input would read as a term that narrows nothing.
      if (!next && field !== undefined) {
        enterField(undefined);
      }

      setOpen(next);
    };

    // Enter in the input with nothing ticked to apply. In a field it is what it is in the list —
    // done — except that typing names a value: in the input Space types, so there is no other key
    // to tick with. With no field entered it enters the highlighted field, or typed text becomes a
    // search term, and the list closes: a term is taken, not a field asked for. Typed text that
    // matches nothing keeps the stage — the "no matches" row says why — and a closed list opens.
    const handleEnter = (listOpen: boolean): void => {
      if (field !== undefined) {
        if (!listOpen) {
          openList();
          return;
        }

        const candidate = offeredValues.find(({ id }) => `${VALUE_OPTION}${id}` === highlighted);
        const held = candidate !== undefined && picked?.has(candidate.id) === true;
        const named = text.trim().length > 0;
        if (named && candidate === undefined) {
          return;
        }

        // Ticks are applied, not picked: with none to apply Enter is done with the field, unless
        // the value was named by typing. A single-choice field takes the highlighted value. Either
        // way a value the field already holds is left alone, not taken back.
        if (candidate !== undefined && !held && (named || !staged)) {
          pickValue(candidate);
        } else {
          enterField(undefined);
          setOpen(false);
        }
        return;
      }

      const term = textTerm(text);
      if (term !== undefined) {
        addText(term);
        setText('');
        setOpen(false);
        return;
      }

      const named = fields.find(({ id }) => `${FIELD_OPTION}${id}` === highlighted);
      if (listOpen && named !== undefined) {
        enterField(named);
      } else {
        openList();
      }
    };

    // Where a pick is taken at once Enter is the one key that picks: Space, which the listbox would
    // take for the same, is kept for the lists it ticks in.
    const handlePickKeyDown = (event: KeyboardEvent<HTMLElement>): void => {
      if (event.key === ' ') {
        event.preventDefault();
        event.stopPropagation();
      }
    };

    const handleBackspace = (): void => {
      if (field !== undefined) {
        enterField(undefined);
      } else if (tags.length > 0) {
        remove(tags.length - 1);
      }
    };

    const handleEscape = (): boolean => {
      if (field === undefined) {
        return false;
      }

      enterField(undefined);
      return true;
    };

    // The tags are one tab stop with the input, walked the way the tag input's are: arrows stop on
    // a field tag's label, where Enter or Space opens its values, then on its cross, where Enter,
    // Space, Backspace or Delete takes the tag back; a tag with nothing to open has the cross alone.
    // Unlike there, ArrowDown is not a step right: a field's tag has a list under it, and the key
    // opens it, from the label or the cross.
    const ownerOf = (term: FilterTerm): FilterField | undefined =>
      inert || !isFieldTerm(term) ? undefined : fields.find(({ id }) => id === term.field);

    const stops = tags.flatMap((term, index) =>
      ownerOf(term) === undefined ? [`remove:${index}`] : [`label:${index}`, `remove:${index}`],
    );

    // Stable while a condition's values change; conditions on one field are told apart by their order.
    const tagKeys = tags.map((term, index) =>
      isFieldTerm(term)
        ? JSON.stringify([
            term.kind,
            term.field,
            tags.slice(0, index).filter((prior) => isFieldTerm(prior) && prior.field === term.field)
              .length,
          ])
        : termKey(term),
    );

    const registerStop =
      (stop: string) =>
      (node: HTMLElement | null): void => {
        if (node === null) {
          stopRefs.current.delete(stop);
        } else {
          stopRefs.current.set(stop, node);
        }
      };

    const focusStop = (stop: string | undefined): boolean => {
      const node = stop === undefined ? undefined : stopRefs.current.get(stop);
      if (node === undefined) {
        return false;
      }

      node.focus();
      return true;
    };

    const handleArrowLeft = (): boolean => focusStop(stops[stops.length - 1]);

    // A condition opened from its tag lists its values under the tag, not under the caret.
    // Values opened from a tag, or from a field picked in the list, are worked in the list: only a
    // field named by typing keeps the focus in the input.
    const editTerm = (owner: FilterField, index: number): void => {
      const term = committed[index];
      if (term === undefined || !isFieldTerm(term)) {
        return;
      }

      // The tag already open keeps what is ticked for it.
      if (index !== editedIndex) {
        enterField(owner);
        setTarget({ index, term, query: committed });
      }
      openList();
      setFocusList(true);
    };

    const anchoredTag = editedIndex;
    // ! Found in the DOM, not kept in a ref: React attaches a ref after the anchor's layout effect ran.
    const popupTarget = (box: HTMLElement): HTMLElement | null =>
      (anchoredTag === undefined
        ? undefined
        : box.querySelector<HTMLElement>(`[data-filter-term="${anchoredTag}"]`)) ??
      controlRef.current;

    const handleStopKeyDown =
      (stop: string, index: number) =>
      (event: KeyboardEvent<HTMLButtonElement>): void => {
        if (event.altKey || event.ctrlKey || event.metaKey) {
          return;
        }

        const at = stops.indexOf(stop);
        const term = tags[index];
        const owner = term === undefined ? undefined : ownerOf(term);
        if (event.key === 'ArrowLeft') {
          event.preventDefault();
          focusStop(stops[at - 1]);
        } else if (event.key === 'ArrowRight') {
          event.preventDefault();
          if (!focusStop(stops[at + 1])) {
            focusInput();
          }
        } else if (event.key === 'ArrowDown' && owner !== undefined) {
          event.preventDefault();
          editTerm(owner, index);
        } else if (event.key === 'Escape') {
          event.preventDefault();
          focusInput();
        } else if (
          stop.startsWith('remove:') &&
          (event.key === 'Backspace' || event.key === 'Delete')
        ) {
          event.preventDefault();
          remove(index);
          if (!focusStop(`remove:${index - 1}`)) {
            focusInput();
          }
        }
      };

    // A click on the box's own padding is a click on the field: the input takes the focus the body
    // would otherwise get, and the list opens.
    const handleBoxPointerDown = (event: PointerEvent<HTMLDivElement>): void => {
      if (inert || !(event.target instanceof Element) || event.target.closest('button, input')) {
        return;
      }

      event.preventDefault();
      focusInput();
      openList();
    };

    const clear = (): void => {
      setDraft(undefined);
      if (value.length > 0) {
        onChange([]);
      }
      announce(clearedLabel);
      enterField(undefined);
      focusInput();
    };

    return (
      <Combobox
        open={shown}
        onOpenChange={handleOpenChange}
        value={text}
        onChange={handleTextChange}
        selectionMode={staged ? 'staged' : 'single'}
        selection={selection}
        onSelectionChange={handlePick}
        active={highlighted}
        setActive={setActiveOption}
        contentType="listbox"
        disabled={disabled}
        error={error}
      >
        {/*
          ! The box is the Content and there is no `Combobox.Control`: the library anchors its popup to
          ! the Control and gives it the Control's width, and here the anchor is `FilterAnchor` — the
          ! part of the box the popup belongs under, the input or a tag. The border, hover and focus
          ! ring the Control would have drawn are the box's, the one the user sees as the field.
          ! `data-click-outside-ignore` makes the whole box "inside" for the library's outside-click
          ! check, which otherwise knows only the anchor: a click on a tag or its cross would close
          ! the list and drop the field.
        */}
        <Combobox.Content
          data-component={componentName}
          data-click-outside-ignore
          onPointerDown={handleBoxPointerDown}
          className={cn(
            'bg-surface-neutral border-bdr-subtle flex min-h-12 shrink-0 items-start gap-1.5 rounded-sm border p-1.5',
            'hover:outline-bdr-subtle hover:outline-2',
            'focus-within:ring-ring focus-within:ring-offset-ring-offset focus-within:ring-3 focus-within:ring-offset-3 focus-within:outline-none',
            'transition-highlight',
            shown && 'border-bdr-strong',
            error && 'border-error focus-within:ring-error hover:outline-error',
            disabled && 'pointer-events-none opacity-50',
            className,
          )}
        >
          <FilterAnchor target={popupTarget} />
          <FilterListFocus
            pending={focusList && shown && stage === 'values'}
            onDone={() => setFocusList(false)}
          />

          {/* Only this middle wraps; the cross stays on the first line, at the edge. */}
          <div className="flex min-h-9 min-w-0 flex-1 flex-wrap content-center items-center gap-x-2 gap-y-1.5 pl-1.5">
            {tags.map((term, index) => {
              const { field: fieldName, value: valueName } = termLabel(term, fields, separator);
              const prefix =
                fieldName === undefined ? undefined : (
                  <Tag.Prefix>{t('enonic.uiKit.filterInput.fieldPrefix', fieldName)}</Tag.Prefix>
                );
              const owner = ownerOf(term);
              const expanded = shown && index === editedIndex;

              return (
                <Tag
                  key={tagKeys[index]}
                  data-filter-term={index}
                  data-filter-field={isFieldTerm(term) ? term.field : undefined}
                  disabled={disabled}
                  // The tag whose values are open wears the ring the library gives a tag in hand.
                  className={cn(expanded && 'ring-1')}
                >
                  {owner === undefined ? (
                    <>
                      {prefix}
                      <Tag.Label>{valueName}</Tag.Label>
                    </>
                  ) : (
                    // The button is the tag up to its cross, the padding included.
                    <Tag.Label
                      as="button"
                      ref={registerStop(`label:${index}`)}
                      tabIndex={-1}
                      aria-label={t('enonic.uiKit.filterInput.edit', nameOf(term))}
                      aria-haspopup="listbox"
                      aria-expanded={expanded}
                      onKeyDown={handleStopKeyDown(`label:${index}`, index)}
                      onClick={() => {
                        editTerm(owner, index);
                      }}
                      className="-my-0.75 -ml-2.5 flex min-w-0 cursor-pointer items-center gap-1.5 py-0.75 pl-2.5 font-normal"
                    >
                      {prefix}
                      <span className="truncate font-semibold">{valueName}</span>
                    </Tag.Label>
                  )}
                  {!readOnly && (
                    <Tag.Remove
                      ref={registerStop(`remove:${index}`)}
                      tabIndex={-1}
                      onKeyDown={handleStopKeyDown(`remove:${index}`, index)}
                      aria-label={t('enonic.uiKit.filterInput.remove', nameOf(term))}
                      disabled={disabled}
                      onClick={() => {
                        remove(index);
                        focusInput();
                      }}
                    />
                  )}
                </Tag>
              );
            })}

            {/* Read-only, the tags are the whole content: an input that takes nothing would be a
                focus stop with nothing to do, and a placeholder that invites a search it cannot take. */}
            {!readOnly && (
              <div ref={controlRef} className="flex min-w-40 flex-1 items-center gap-x-2">
                {field !== undefined && target === undefined && (
                  <span className="text-subtle shrink-0 leading-5.5 whitespace-nowrap">
                    {t('enonic.uiKit.filterInput.fieldPrefix', field.label)}
                  </span>
                )}
                <Combobox.Search className="h-auto min-w-24 flex-1 bg-transparent px-1 py-0 hover:outline-none">
                  <FilterTextInput
                    inputRef={composedRef}
                    text={text}
                    placeholder={
                      tags.length > 0 ? '' : field === undefined ? placeholder : valuePlaceholder
                    }
                    // The field the values belong to is in the name, since the prefix beside the
                    // input is not associated with it.
                    label={
                      field === undefined
                        ? placeholder
                        : t('enonic.uiKit.filterInput.term', field.label, valuePlaceholder)
                    }
                    onOpen={openList}
                    onEnter={handleEnter}
                    onBackspace={handleBackspace}
                    onEscape={handleEscape}
                    onArrowLeft={handleArrowLeft}
                  />
                </Combobox.Search>
              </div>
            )}
          </div>

          {active && (
            <IconButton
              icon={X}
              variant="text"
              iconSize={28}
              iconStrokeWidth={1.25}
              title={clearLabel}
              aria-label={clearLabel}
              disabled={disabled}
              onClick={clear}
              className="text-subtle my-1 mr-1 size-7 shrink-0"
            />
          )}

          <div aria-live="polite" className="sr-only">
            <span key={announcement.key}>{announcement.text}</span>
          </div>

          <Combobox.Portal>
            {/*
              ? `width: auto` undoes the anchor's width the library sets inline; the list sizes to its labels.
              ? No margin in place of the library's 8px gap: the anchor is as tall as the box, so the
              ? popup opens clear of the box's focus ring. Keyed by what it was opened under: the library places a popup
              ? when it opens, and a list that moves from the input to a tag has to be placed again.
            */}
            <Combobox.Popup
              key={anchoredTag === undefined ? 'input' : `tag:${session}`}
              style={{ width: 'auto' }}
              className="max-w-md min-w-72 data-[side=bottom]:mt-0 data-[side=top]:mt-0"
            >
              {/* Keyed by stage, so the list activates its first option again when the options swap. */}
              <Combobox.ListContent
                key={stage}
                aria-label={field === undefined ? filterLabel : field.label}
                className="max-h-72 gap-y-0.5 overflow-y-auto p-2"
              >
                {offeredFields.map(({ id, label, icon: Icon }) => (
                  <Listbox.Item
                    key={id}
                    value={`${FIELD_OPTION}${id}`}
                    onKeyDown={handlePickKeyDown}
                    className="data-[active]:bg-surface-neutral-hover gap-2.5 rounded-sm px-3 py-2"
                  >
                    {Icon !== undefined && (
                      <Icon
                        size={16}
                        strokeWidth={1.5}
                        className="text-subtle shrink-0"
                        aria-hidden
                      />
                    )}
                    <span className="truncate">{label}</span>
                  </Listbox.Item>
                ))}

                {field?.notice !== undefined && (
                  <div role="presentation" className="text-subtle px-3 py-2 text-xs">
                    {field.notice}
                  </div>
                )}

                {field?.loading === true && (
                  <div role="presentation" aria-busy className="text-subtle px-3 py-2">
                    {loadingLabel}
                  </div>
                )}

                {field !== undefined && field.loading !== true && offeredValues.length === 0 && (
                  <div role="presentation" className="text-subtle px-3 py-2">
                    {noMatchesLabel}
                  </div>
                )}

                {offeredGroups.map(({ label: groupLabel, values }, groupIndex) => {
                  const groupHeadingId =
                    groupLabel === undefined ? undefined : `${headingId}-group-${groupIndex}`;

                  return (
                    <div
                      key={groupLabel === undefined ? 'ungrouped' : `group:${groupLabel}`}
                      role="group"
                      aria-labelledby={groupHeadingId}
                      className="contents"
                    >
                      {groupLabel !== undefined && (
                        <div
                          role="presentation"
                          className="flex w-full items-baseline gap-2.5 px-3 pt-2.5 pb-1"
                        >
                          <span
                            id={groupHeadingId}
                            className="text-subtle min-w-0 truncate text-xs tracking-wider uppercase"
                          >
                            {groupLabel}
                          </span>
                          <span className="border-bdr-subtle min-w-6 flex-1 border-b" />
                        </div>
                      )}

                      {values.map((candidate) => {
                        const selected = picked?.has(candidate.id) === true;

                        return (
                          <Listbox.Item
                            key={candidate.id}
                            value={`${VALUE_OPTION}${candidate.id}`}
                            // A value the query holds stays reachable whatever its count: unticked, or picked
                            // again to no effect.
                            disabled={!selected && !isOffered(candidate)}
                            // ? A single-choice field leaves the listbox's own selection empty, so Enter
                            // ? keeps picking the option; the item spreads props after its own, which is
                            // ? what lets the state be said here. Staged, the item says what is ticked.
                            {...(staged
                              ? {}
                              : { 'aria-selected': selected, onKeyDown: handlePickKeyDown })}
                            // The tick is the checkbox's to show, not an inverse row's.
                            data-tone={undefined}
                            className={cn(
                              'data-[active]:bg-surface-neutral-hover rounded-sm px-3 py-2',
                              staged && 'text-main hover:bg-surface-neutral-hover bg-transparent',
                            )}
                          >
                            {staged && (
                              <>
                                <Square
                                  size={16}
                                  className="shrink-0 group-aria-selected:hidden"
                                  aria-hidden
                                />
                                <FilledSquareCheck
                                  size={16}
                                  className="hidden shrink-0 group-aria-selected:block"
                                  aria-hidden
                                />
                              </>
                            )}
                            <span className="grow truncate">{candidate.label}</span>
                            {!staged && selected && (
                              <Check size={16} strokeWidth={2} className="shrink-0" aria-hidden />
                            )}
                            {candidate.count !== undefined && (
                              <span className="text-subtle tabular-nums">({candidate.count})</span>
                            )}
                          </Listbox.Item>
                        );
                      })}
                    </div>
                  );
                })}
              </Combobox.ListContent>
              {staged && <FilterApply label={applyLabel} />}
            </Combobox.Popup>
          </Combobox.Portal>
        </Combobox.Content>
      </Combobox>
    );
  },
);

FilterInput.displayName = FILTER_INPUT_NAME;

export { FilterInput };

//
// * Internal
//

/**
 * Whether the key belongs to an IME composition. React keeps the flag on `nativeEvent`, Preact on
 * the event itself; 229 is the key code every browser reports for a composing key.
 */
function isComposing(event: {
  isComposing?: boolean;
  keyCode?: number;
  nativeEvent?: { isComposing?: boolean; keyCode?: number };
}): boolean {
  const native = event.nativeEvent ?? event;
  return native.isComposing === true || native.keyCode === 229;
}

type FilterTextInputProps = {
  inputRef: Ref<HTMLInputElement>;
  text: string;
  placeholder: string;
  label: string;
  onOpen: () => void;
  /** With whether the list is open. */
  onEnter: (listOpen: boolean) => void;
  onBackspace: () => void;
  /** Answers whether it consumed the key; otherwise the library closes the dropdown. */
  onEscape: () => boolean;
  /** Answers whether a tag took the focus. */
  onArrowLeft: () => boolean;
};

/**
 * The input, with the keys a tag input adds to a combobox's: Enter applies, picks or commits, Tab
 * reaches an Apply button that has something to apply, Backspace on an
 * empty input takes the last tag back, Escape steps out of a field, ArrowLeft at the start walks into
 * the tags. Everything else — the arrows into the list, Escape closing — is the library's, reached
 * through its context. A key pressed mid-composition is the IME's.
 */
const FilterTextInput = ({
  inputRef,
  text,
  placeholder,
  label,
  onOpen,
  onEnter,
  onBackspace,
  onEscape,
  onArrowLeft,
}: FilterTextInputProps): ReactElement => {
  const { keyHandler, open, setOpen, hasStagedChanges, applyStagedSelection, applyRef } =
    useCombobox();

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (isComposing(event)) {
      return;
    }

    if (event.key === 'Enter') {
      event.preventDefault();
      if (open && hasStagedChanges) {
        applyStagedSelection();
      } else {
        onEnter(open);
      }
      return;
    }

    // With something to apply, the button is the next stop, not whatever follows the filter.
    if (event.key === 'Tab' && !event.shiftKey && open && hasStagedChanges && applyRef.current) {
      event.preventDefault();
      applyRef.current.focus();
      return;
    }

    if (event.key === 'Backspace' && text.length === 0 && !event.repeat) {
      onBackspace();
      return;
    }

    if (event.key === 'Escape' && onEscape()) {
      event.preventDefault();
      return;
    }

    const atStart =
      event.currentTarget.selectionStart === 0 && event.currentTarget.selectionEnd === 0;
    if (event.key === 'ArrowLeft' && atStart && onArrowLeft()) {
      event.preventDefault();
      // The list belongs to the input: on a tag its keys do nothing, so it does not stay open
      // there. Closed through the library, which would otherwise hand the focus back to the input.
      setOpen(false, { restoreFocus: false });
      return;
    }

    keyHandler(event);
  };

  return (
    <Combobox.Input
      ref={inputRef}
      // The library's input names itself `Search` in English; the caller's own prompt is the name here.
      aria-label={label}
      placeholder={placeholder}
      className="bg-transparent"
      onClick={onOpen}
      onKeyDown={handleKeyDown}
    />
  );
};
FilterTextInput.displayName = 'FilterInput.TextInput';

/**
 * The button under a multi-value field's values. Disabled until a tick differs from what the query
 * holds; the library's own `Combobox.Apply` is absent until then, and a button that appears under
 * the pointer moves the list.
 */
const FilterApply = ({ label }: { label: string }): ReactElement => {
  const { applyRef, hasStagedChanges, applyStagedSelection } = useCombobox();

  return (
    <div className="border-bdr-subtle flex justify-end border-t p-2">
      <Button
        ref={(node: HTMLButtonElement | null) => {
          applyRef.current = node;
        }}
        variant="outline"
        label={label}
        disabled={!hasStagedChanges}
        onClick={() => {
          applyStagedSelection();
        }}
        className="h-7 min-w-14 px-2.5 text-xs"
      />
    </div>
  );
};
FilterApply.displayName = 'FilterInput.Apply';

/**
 * Moves the focus onto the highlighted option once the list it asks for is rendered: the library's
 * own input takes the focus whenever the list opens, so this runs a frame later, as the library's
 * ArrowDown into the list does. An option that cannot take the focus leaves it in the input.
 */
const FilterListFocus = ({ pending, onDone }: { pending: boolean; onDone: () => void }): null => {
  const { popupRef, baseId } = useCombobox();

  useEffect(() => {
    if (!pending) {
      return;
    }

    const frame = requestAnimationFrame(() => {
      popupRef.current
        ?.querySelector<HTMLElement>(`[id="${baseId}-listbox"] [role="option"][tabindex="0"]`)
        ?.focus({ focusVisible: true });
      onDone();
    });
    return () => cancelAnimationFrame(frame);
  });

  return null;
};
FilterListFocus.displayName = 'FilterInput.ListFocus';

/**
 * What the popup is placed against: the library's "control", here an invisible strip as tall as
 * the box with its focus ring and as wide as the target — the input, or the tag whose values are
 * open. The popup then opens clear of the ring, under or above, in line with the part of the box it
 * belongs to, on whichever line of tags that part is.
 */
const FilterAnchor = ({
  target,
}: {
  target: (box: HTMLElement) => HTMLElement | null;
}): ReactElement => {
  const { controlRef } = useCombobox();
  const ownRef = useRef<HTMLDivElement>(null);
  const composedRef = useComposedRefs(controlRef, ownRef);

  const measureRef = useRef<(() => void) | null>(null);

  // Every render, before the popup measures: tags come and go, and the target with them.
  useLayoutEffect(() => {
    const measure = (): void => {
      const anchor = ownRef.current;
      const box = anchor?.parentElement;
      const element = box === null || box === undefined ? null : target(box);
      if (anchor === null || box === null || box === undefined || element === null) {
        return;
      }

      const boxRect = box.getBoundingClientRect();
      const rect = element.getBoundingClientRect();
      const left = `${rect.left - boxRect.left - box.clientLeft}px`;
      const moved = anchor.style.left !== '' && anchor.style.left !== left;
      anchor.style.left = left;
      anchor.style.width = `${rect.width}px`;
      // ! The popup places itself again on a resize of the anchor or a scroll above it, and a tag
      // ! that moves when another is taken back is neither. The scroll event says so in its terms.
      if (moved) {
        anchor.dispatchEvent(new Event('scroll'));
      }
    };

    measureRef.current = measure;
    measure();
  });

  // ! A resize wraps the tags with no render. Listening from the mount puts this ahead of the
  // ! popup's own listener, so the popup places itself against the new measure.
  useEffect(() => {
    const handleResize = (): void => {
      measureRef.current?.();
    };

    window.addEventListener('resize', handleResize);
    return () => {
      window.removeEventListener('resize', handleResize);
    };
  }, []);

  return (
    <div
      ref={composedRef}
      aria-hidden // The border, the focus ring with its offset, and the popup's own ring: 1 + 6 + 1.
      className="pointer-events-none absolute -inset-y-2"
    />
  );
};
FilterAnchor.displayName = 'FilterInput.Anchor';
