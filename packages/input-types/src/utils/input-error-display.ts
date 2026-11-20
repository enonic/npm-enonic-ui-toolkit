import type { OccurrenceManagerState } from '../descriptor/occurrence-manager';
import { type ResolvePhrase, resolveValidationMessage } from '../descriptor/validation-result';
import type { Occurrences } from '../schema';
import { getFirstError, getOccurrenceError } from './validation';

/** The errors rendered by both InputField and OccurrenceList, keyed by occurrence identity. */
export function getInputErrorDisplay(
  occurrences: Occurrences,
  state: Pick<OccurrenceManagerState, 'ids' | 'occurrenceValidation'>,
  t: ResolvePhrase,
  processingIds?: ReadonlySet<string>,
) {
  const occurrenceError = getOccurrenceError(occurrences, state.occurrenceValidation);
  const multiple = occurrences.multiple();
  const errors = state.occurrenceValidation.map((entry, index) =>
    !multiple && index === 0 && occurrenceError !== undefined
      ? [...entry.validationResults, occurrenceError]
      : entry.validationResults,
  );
  const messages: Record<string, string | undefined> = {};
  state.ids.forEach((id, index) => {
    messages[id] = processingIds?.has(id) ? undefined : getFirstError(errors[index] ?? [], t);
  });
  if (multiple) {
    messages.occurrences =
      occurrenceError === undefined ? undefined : resolveValidationMessage(occurrenceError, t);
  }
  return { errors, occurrenceError, messages };
}
