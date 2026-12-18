/**
 * One term of a filter: a condition on a named field, or free text. A field term holds the values
 * the field may take, ORed and at least one — a condition with none would narrow nothing; the terms
 * of a query are ANDed, two terms of one field included. Ids,
 * never labels — what a term is called is the business of whoever offers the fields. Discriminated
 * by `kind`, so a term shape added later fails to compile where it is not handled instead of
 * passing for one of these.
 */
export type FieldTerm = {
  kind: 'field';
  field: string;
  values: readonly [string, ...string[]];
};
export type TextTerm = { kind: 'text'; text: string };
export type FilterTerm = FieldTerm | TextTerm;

/** What a list is narrowed by, in the order the terms were added. */
export type FilterQuery = readonly FilterTerm[];

export const EMPTY_FILTER: FilterQuery = [];

/** A condition on a field: any of the values. A value given twice is held once. */
export function fieldTerm(field: string, first: string, ...rest: readonly string[]): FieldTerm {
  return {
    kind: 'field',
    field,
    values: [first, ...new Set(rest.filter((value) => value !== first))],
  };
}

export function isTextTerm(term: FilterTerm): term is TextTerm {
  return term.kind === 'text';
}

export function isFieldTerm(term: FilterTerm): term is FieldTerm {
  return term.kind === 'field';
}

/**
 * A key of what a term says, the same for terms `sameTerm` reads as equal; a tuple, so no id can
 * collide with another kind. Not a key of a list item on its own: a query may hold equal terms.
 */
export function termKey(term: FilterTerm): string {
  return JSON.stringify(
    isTextTerm(term)
      ? [term.kind, term.text.toLowerCase()]
      : [term.kind, term.field, ...[...new Set(term.values)].sort()],
  );
}

/** The free text of a query as one string, the text terms joined by a space. */
export function textOf(query: FilterQuery): string {
  return query
    .filter(isTextTerm)
    .map(({ text }) => text)
    .join(' ');
}

/**
 * The conditions the query holds on a field, one set of values for each, in the order they were
 * added. This is the reading of a field: each set is one "the field is one of these" clause, and
 * the clauses are ANDed. None means the field narrows nothing.
 */
export function conditionsOf(query: FilterQuery, field: string): ReadonlySet<string>[] {
  return query
    .filter(isFieldTerm)
    .filter((term) => term.field === field)
    .map((term) => new Set(term.values));
}

/**
 * Whether a row passes every condition the query holds on a field, given the values the row has in
 * that field — one, or several for a field a row holds many of. A field with no condition passes
 * every row; a row with no value passes none of its conditions.
 */
export function passesField(
  query: FilterQuery,
  field: string,
  ...rowValues: readonly string[]
): boolean {
  return conditionsOf(query, field).every((values) => rowValues.some((value) => values.has(value)));
}

/**
 * Text is compared without regard to case, as the matching reads it; a condition by its field and
 * the ids of its values, exactly and in any order.
 */
export function sameTerm(a: FilterTerm, b: FilterTerm): boolean {
  if (isTextTerm(a) || isTextTerm(b)) {
    return isTextTerm(a) && isTextTerm(b) && a.text.toLowerCase() === b.text.toLowerCase();
  }

  const values = new Set(a.values);
  return (
    a.field === b.field &&
    values.size === new Set(b.values).size &&
    b.values.every((value) => values.has(value))
  );
}

/** A text term from what was typed, or nothing for a blank. */
export function textTerm(typed: string): TextTerm | undefined {
  const text = typed.trim();
  return text.length === 0 ? undefined : { kind: 'text', text };
}

/**
 * The query with a term added at the end; one it already holds leaves it unchanged. For the text
 * the input adds: a condition on a field may repeat, and is added as it is.
 */
export function withTerm(query: FilterQuery, term: FilterTerm): FilterQuery {
  return query.some((held) => sameTerm(held, term)) ? query : [...query, term];
}

export function withoutTerm(query: FilterQuery, index: number): FilterQuery {
  return query.filter((_, at) => at !== index);
}

/** The query with the term at an index replaced by another, in place. */
export function withTermAt(query: FilterQuery, index: number, term: FilterTerm): FilterQuery {
  return query.map((held, at) => (at === index ? term : held));
}

/** Whether two queries hold the same terms in the same order. */
export function sameQuery(a: FilterQuery, b: FilterQuery): boolean {
  return (
    a.length === b.length &&
    a.every((term, index) => {
      const other = b[index];
      return other !== undefined && sameTerm(term, other);
    })
  );
}
