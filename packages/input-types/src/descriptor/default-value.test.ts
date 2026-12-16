import { describe, expect, it } from 'vitest';

import { type Value, ValueTypes } from '../data';
import { type Input, InputBuilder, InputTypeName, Occurrences } from '../schema';
import { computeDefaultValue } from './default-value';
import type { InputConfigEntries, InputTypeConfig } from './input-type-config';
import type { InputTypeDescriptor } from './input-type-descriptor';

function makeInput(config: InputConfigEntries = {}): Input {
  return new InputBuilder()
    .setName('field')
    .setInputType(new InputTypeName('TestType', false))
    .setLabel('field')
    .setOccurrences(Occurrences.minmax(0, 1))
    .setHelpText('')
    .setInputTypeConfig(config)
    .build();
}

function makeDescriptor(
  overrides: Partial<InputTypeDescriptor> = {},
): InputTypeDescriptor<InputTypeConfig> {
  return {
    name: 'TestType',
    getValueType: () => ValueTypes.STRING,
    readConfig: () => ({}),
    createDefaultValue: (raw: unknown): Value => ValueTypes.STRING.newValue(String(raw)),
    validate: () => [],
    valueBreaksRequired: (value: Value) => value.isNull(),
    ...overrides,
  };
}

describe('computeDefaultValue', () => {
  it('returns the null value when the schema has no default and the type has no initial value', () => {
    const value = computeDefaultValue(makeInput(), makeDescriptor(), {});

    expect(value.isNull()).toBe(true);
    expect(value.getType()).toBe(ValueTypes.STRING);
  });

  it('returns the initial value of the type when the schema has no default', () => {
    const descriptor = makeDescriptor({
      createInitialValue: () => ValueTypes.STRING.newValue('initial'),
    });

    expect(computeDefaultValue(makeInput(), descriptor, {}).getString()).toBe('initial');
  });

  it('passes the input to the initial value of the type', () => {
    const input = makeInput();
    let received: Input | undefined;
    const descriptor = makeDescriptor({
      createInitialValue: (given: Input) => {
        received = given;
        return ValueTypes.STRING.newNullValue();
      },
    });

    computeDefaultValue(input, descriptor, {});

    expect(received).toBe(input);
  });

  it('prefers the default of the schema over the initial value of the type', () => {
    const descriptor = makeDescriptor({
      createInitialValue: () => ValueTypes.STRING.newValue('initial'),
    });
    const input = makeInput({ default: [{ value: 'configured' }] });

    expect(computeDefaultValue(input, descriptor, {}).getString()).toBe('configured');
  });
});
