import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { useServerErrors } from '../context/server-errors';
import {
  useValidationVisibility,
  type ValidationVisibility,
} from '../context/validation-visibility';
import type {
  PropertyAddedEvent,
  PropertyArray,
  PropertySet,
  PropertyValueChangedEvent,
} from '../data';
import type { SetOccurrenceManagerState } from '../descriptor/set-occurrence-manager';
import { validateFormItemsValid } from '../descriptor/validate-form';
import { useInputTypesPhrases } from '../i18n/use-phrases';
import type { FormItem, FormOptionSet, Occurrences } from '../schema';
import { matchesOccurrencePath } from '../utils/server-errors';
import { useOptionalFormRender } from './form-render-context';
import { SELECTED_NAME } from './option-set-selection';

const EMPTY = new Map<number, boolean>();

/** The min/max breach of a set's occurrence count as text, or `undefined` when within bounds. */
export function useSetOccurrenceError(
  occurrences: Occurrences,
  state: SetOccurrenceManagerState,
): string | undefined {
  const t = useInputTypesPhrases();
  return useMemo(() => {
    const min = occurrences.getMinimum();
    const max = occurrences.getMaximum();
    if (state.isMinimumBreached) {
      return min === 1
        ? t('enonic.inputTypes.validation.required')
        : t('enonic.inputTypes.occurrence.breaksMin', min);
    }
    if (state.isMaximumBreached) {
      return max === 1
        ? t('enonic.inputTypes.occurrence.breaksMaxOne')
        : t('enonic.inputTypes.occurrence.breaksMaxMany', max);
    }
    return undefined;
  }, [state.isMinimumBreached, state.isMaximumBreached, occurrences, t]);
}

/** The min/max breach of an occurrence's selection as text, once errors are to be shown. */
export function useOptionSetMultiselectionError(
  optionSet: FormOptionSet,
  showErrors: boolean,
  selectedNames: string[],
): string | undefined {
  const t = useInputTypesPhrases();
  const multiselection = optionSet.getMultiselection();
  return useMemo(() => {
    if (!showErrors) return undefined;
    const count = selectedNames.length;
    const min = multiselection.getMinimum();
    const max = multiselection.getMaximum();
    if (multiselection.minimumBreached(count)) {
      return min === 1
        ? t('enonic.inputTypes.optionSet.selectionBreaksMinOne')
        : t('enonic.inputTypes.optionSet.selectionBreaksMin', min);
    }
    if (multiselection.maximumBreached(count)) {
      return max === 1
        ? t('enonic.inputTypes.optionSet.selectionBreaksMaxOne')
        : t('enonic.inputTypes.optionSet.selectionBreaksMax', max);
    }
    return undefined;
  }, [showErrors, selectedNames, multiselection, t]);
}

function useOccurrenceChangeTick(propertySets: PropertySet[]): number {
  const [tick, setTick] = useState(0);
  const bump = useCallback(() => setTick((t) => t + 1), []);

  useEffect(() => {
    if (propertySets.length === 0) return undefined;
    for (const set of propertySets) set.onChanged(bump);
    return () => {
      for (const set of propertySets) set.unChanged(bump);
    };
  }, [bump, propertySets]);

  return tick;
}

/** Whether each item set occurrence has an invalid item, for the badge on a collapsed one. */
export function useItemSetChildErrors(
  formItems: FormItem[],
  propertySets: PropertySet[],
): Map<number, boolean> {
  const tick = useOccurrenceChangeTick(propertySets);
  return useMemo(() => {
    if (propertySets.length === 0) return EMPTY;
    const next = new Map<number, boolean>();
    propertySets.forEach((set, i) => next.set(i, !validateFormItemsValid(formItems, set)));
    return next;
  }, [formItems, propertySets, tick]);
}

function hasOptionSetOccurrenceError(optionSet: FormOptionSet, occurrence: PropertySet): boolean {
  const multiselection = optionSet.getMultiselection();
  const schemaOptionNames = optionSet.getOptions().map((o) => o.getName());
  const selectedNames =
    occurrence
      .getPropertyArray(SELECTED_NAME)
      ?.getProperties()
      .map((p) => p.getValue().getString())
      .filter((n): n is string => n != null && schemaOptionNames.includes(n)) ?? [];

  if (multiselection.minimumBreached(selectedNames.length)) return true;
  if (multiselection.maximumBreached(selectedNames.length)) return true;

  for (const selectedName of selectedNames) {
    const option = optionSet.getOptions().find((o) => o.getName() === selectedName);
    if (option === undefined || option.getFormItems().length === 0) continue;
    const optionDataSet = occurrence.getPropertyArray(selectedName)?.getSet(0);
    if (optionDataSet === undefined) return true;
    if (!validateFormItemsValid(option.getFormItems(), optionDataSet)) return true;
  }
  return false;
}

/** Whether each option set occurrence breaks its selection or holds an invalid item. */
export function useOptionSetChildErrors(
  optionSet: FormOptionSet,
  propertySets: PropertySet[],
): Map<number, boolean> {
  const tick = useOccurrenceChangeTick(propertySets);
  return useMemo(() => {
    if (propertySets.length === 0) return EMPTY;
    const next = new Map<number, boolean>();
    propertySets.forEach((set, i) => next.set(i, hasOptionSetOccurrenceError(optionSet, set)));
    return next;
  }, [optionSet, propertySets, tick]);
}

/** Whether the server reported an error on each set occurrence or on anything under it. */
export function useSetServerErrors(propertySets: PropertySet[]): Map<number, boolean> {
  const entries = useServerErrors()?.entries;
  return useMemo(() => {
    if (entries === undefined || entries.length === 0 || propertySets.length === 0) return EMPTY;
    const next = new Map<number, boolean>();
    propertySets.forEach((set, i) => {
      const path = set.getPropertyPath().toString();
      const occurrencePath = path.startsWith('.') ? path.slice(1) : path;
      next.set(
        i,
        entries.some((entry) => matchesOccurrencePath(entry.path, occurrencePath)),
      );
    });
    return next;
  }, [entries, propertySets]);
}

/** A value that starts over when the form's `freshOccurrencesKey` changes. */
function useFreshRecords<T>(create: () => T): T {
  const key = useOptionalFormRender()?.freshOccurrencesKey;
  const held = useRef<{ key: string | number | undefined; records: T } | undefined>(undefined);
  if (held.current === undefined || held.current.key !== key) {
    held.current = { key, records: create() };
  }
  return held.current.records;
}

export type UseFreshlySelectedOptionsResult = {
  isFresh: (name: string) => boolean;
  mark: (name: string, fresh: boolean) => void;
};

/** The options of an occurrence checked during the session, until the form's key changes. */
export function useFreshlySelectedOptions(): UseFreshlySelectedOptionsResult {
  const names = useFreshRecords(() => new Set<string>());
  const [, setTick] = useState(0);

  const isFresh = useCallback((name: string) => names.has(name), [names]);
  const mark = useCallback(
    (name: string, fresh: boolean) => {
      if (fresh) names.add(name);
      else names.delete(name);
      setTick((tick) => tick + 1);
    },
    [names],
  );

  return { isFresh, mark };
}

export type UseSetChildShowErrorsResult = {
  childValidationVisibility: Map<number, ValidationVisibility>;
  childShowErrors: Map<number, boolean>;
  setInteracted: boolean;
};

/**
 * The visibility an occurrence renders with: what was recorded for it, or the form-wide `all`
 * when the form reveals fresh occurrences — a refused save then shows every error, the untouched
 * occurrences' included.
 */
export function effectiveOccurrenceVisibility(
  formWide: ValidationVisibility,
  recorded: ValidationVisibility,
  revealFresh: boolean,
): ValidationVisibility {
  return revealFresh && formWide === 'all' ? 'all' : recorded;
}

/**
 * Per-occurrence error visibility: an occurrence added during the session shows the errors of the
 * fields the user touched and no others, whatever the form-wide visibility says, since the form's
 * setting is not per occurrence — unless the form's `revealFreshOccurrences` lets `all` through,
 * or until its `freshOccurrencesKey` changes. Only such an occurrence has a visibility recorded;
 * the rest follow the form's, except that one edited while the form shows `none` is `interactive`
 * for as long as the form stays there.
 */
export function useSetChildShowErrors(
  propertyArray: PropertyArray,
  propertySets: PropertySet[],
): UseSetChildShowErrorsResult {
  const validationVisibility = useValidationVisibility();
  const revealFresh = useOptionalFormRender()?.revealFreshOccurrences ?? false;
  const recordedVisibility = useFreshRecords(
    () => new WeakMap<PropertySet, ValidationVisibility>(),
  );
  const [editedWhileHidden] = useState(() => new WeakSet<PropertySet>());
  const [tick, setTick] = useState(0);
  const [setInteracted, setSetInteracted] = useState(false);

  useEffect(() => {
    // Registers after `useSetPropertyArray` has seeded the minimum: the seed's synchronous adds
    // are not user interaction and must not count as one.
    const addHandler = (event: PropertyAddedEvent): void => {
      const property = event.getProperty();
      if (
        property.getParent() !== propertyArray.getParent() ||
        property.getName() !== propertyArray.getName()
      ) {
        return;
      }
      const set = property.getPropertySet();
      if (set === undefined) return;
      // Not `none`: a field keeps its own record of what was touched, a blur included, and
      // `none` would hide the error of a field that was touched without a change of its value.
      recordedVisibility.set(set, 'interactive');
      setSetInteracted(true);
      setTick((t) => t + 1);
    };

    const valueChangedHandler = (event: PropertyValueChangedEvent): void => {
      // An edit inside nested option data sits levels below the occurrence: walk up to it.
      let set: PropertySet | undefined = event.getProperty().getParent();
      while (set !== undefined) {
        const container = set.getProperty();
        if (container === undefined) return;
        if (
          container.getName() === propertyArray.getName() &&
          container.getParent() === propertyArray.getParent()
        ) {
          break;
        }
        set = container.getParent();
      }
      if (set === undefined) return;
      if (validationVisibility !== 'none' || recordedVisibility.has(set)) return;
      if (editedWhileHidden.has(set)) return;
      // Not a record of its own: once the form shows more than `none`, the occurrence follows it.
      editedWhileHidden.add(set);
      setTick((t) => t + 1);
    };

    propertyArray.onPropertyAdded(addHandler);
    propertyArray.onPropertyValueChanged(valueChangedHandler);
    return () => {
      propertyArray.unPropertyAdded(addHandler);
      propertyArray.unPropertyValueChanged(valueChangedHandler);
    };
  }, [propertyArray, validationVisibility, recordedVisibility, editedWhileHidden]);

  const childValidationVisibility = useMemo(() => {
    const map = new Map<number, ValidationVisibility>();
    propertySets.forEach((set, index) => {
      const followed =
        validationVisibility === 'none' && editedWhileHidden.has(set)
          ? 'interactive'
          : validationVisibility;
      const recorded = recordedVisibility.get(set) ?? followed;
      map.set(index, effectiveOccurrenceVisibility(validationVisibility, recorded, revealFresh));
    });
    return map;
  }, [
    propertySets,
    tick,
    validationVisibility,
    revealFresh,
    recordedVisibility,
    editedWhileHidden,
  ]);

  // The header badge counts the fields the user has not reached yet, so it waits for `all`.
  const childShowErrors = useMemo(() => {
    const map = new Map<number, boolean>();
    childValidationVisibility.forEach((visibility, index) => map.set(index, visibility === 'all'));
    return map;
  }, [childValidationVisibility]);

  return { childValidationVisibility, childShowErrors, setInteracted };
}
