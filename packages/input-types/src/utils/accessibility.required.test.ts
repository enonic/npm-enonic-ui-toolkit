import { describe, expect, it } from 'vite-plus/test';

import { Input, InputTypeName, Occurrences } from '../schema';
import { getInputAriaRequired } from './accessibility';

const input = (minimum: number): Input =>
  Input.create()
    .setName('title')
    .setLabel('Title')
    .setInputType(new InputTypeName('TextLine'))
    .setOccurrences(Occurrences.minmax(minimum, 0))
    .build();

describe('getInputAriaRequired', () => {
  it('marks only the minimum number of occurrences required', () => {
    expect(getInputAriaRequired(input(2), 0)).toBe(true);
    expect(getInputAriaRequired(input(2), 1)).toBe(true);
    expect(getInputAriaRequired(input(2), 2)).toBeUndefined();
    expect(getInputAriaRequired(input(0), 0)).toBeUndefined();
  });
});
