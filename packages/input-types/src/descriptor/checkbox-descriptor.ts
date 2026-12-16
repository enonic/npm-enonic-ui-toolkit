import { type Value, type ValueType, ValueTypes } from '../data';
import type { Input } from '../schema';
import type { Alignment, CheckboxConfig, InputConfigEntries } from './input-type-config';
import type { InputTypeDescriptor } from './input-type-descriptor';
import type { ValidationResult } from './validation-result';

const ALIGNMENTS: readonly string[] = ['LEFT', 'RIGHT', 'TOP', 'BOTTOM'];

export const CheckboxDescriptor: InputTypeDescriptor<CheckboxConfig> = {
  name: 'Checkbox',

  getValueType(): ValueType {
    return ValueTypes.BOOLEAN;
  },

  readConfig(raw: InputConfigEntries): CheckboxConfig {
    const value = raw.alignment?.[0]?.value;
    const normalized = typeof value === 'string' ? value.toUpperCase() : '';
    return { alignment: ALIGNMENTS.includes(normalized) ? (normalized as Alignment) : 'LEFT' };
  },

  /** The schema's default is the word `checked`, not a boolean. */
  createDefaultValue(raw: unknown): Value {
    return ValueTypes.BOOLEAN.newBoolean(raw === 'checked');
  },

  /** A required checkbox stays null: the server counts `false` as a filled occurrence. */
  createInitialValue(input: Input): Value {
    return input.getOccurrences().getMinimum() > 0
      ? ValueTypes.BOOLEAN.newNullValue()
      : ValueTypes.BOOLEAN.newBoolean(false);
  },

  validate(): ValidationResult[] {
    return [];
  },

  /** A required checkbox is one that is ticked. */
  valueBreaksRequired(value: Value): boolean {
    return (
      value.isNull() || !value.getType().equals(ValueTypes.BOOLEAN) || value.getBoolean() !== true
    );
  },
};
