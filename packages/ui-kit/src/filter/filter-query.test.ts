import { describe, expect, it } from 'vitest';

import {
  conditionsOf,
  fieldTerm,
  isFieldTerm,
  passesField,
  sameQuery,
  sameTerm,
  termKey,
  textOf,
  textTerm,
  withoutTerm,
  withTerm,
  withTermAt,
  type FilterQuery,
  type FilterTerm,
} from './filter-query';

const ldap = fieldTerm('idProvider', 'ldap');
const entra = fieldTerm('idProvider', 'entraid');
const custom = fieldTerm('scope', 'custom');
const alice: FilterTerm = { kind: 'text', text: 'alice' };
const ward: FilterTerm = { kind: 'text', text: 'ward' };

const query: FilterQuery = [ldap, alice, entra, custom, ward];

describe('textOf', () => {
  it('joins the text terms with a space, in the order they were added', () => {
    expect(textOf(query)).toBe('alice ward');
  });

  it('is empty when the query holds no text', () => {
    expect(textOf([ldap, custom])).toBe('');
  });
});

describe('conditionsOf', () => {
  it('keeps the conditions on one field apart, in the order they were added', () => {
    const either = fieldTerm('idProvider', 'ldap', 'entraid');

    expect(conditionsOf([either, alice, ldap, custom], 'idProvider')).toEqual([
      new Set(['ldap', 'entraid']),
      new Set(['ldap']),
    ]);
  });

  it('is empty for a field the query does not narrow by', () => {
    expect(conditionsOf(query, 'application')).toEqual([]);
  });
});

describe('passesField', () => {
  const roles: FilterQuery = [fieldTerm('role', 'a', 'b'), fieldTerm('role', 'a', 'c')];

  it('passes a row that has a value from every condition on the field', () => {
    expect(passesField(roles, 'role', 'b', 'c')).toBe(true);
    expect(passesField(roles, 'role', 'a')).toBe(true);
  });

  it('fails a row that misses one of the conditions', () => {
    expect(passesField(roles, 'role', 'b')).toBe(false);
    expect(passesField(roles, 'role')).toBe(false);
  });

  it('gives the intersection for a row with one value, and nothing for conditions that exclude each other', () => {
    const states: FilterQuery = [fieldTerm('state', 'started'), fieldTerm('state', 'stopped')];

    expect(passesField(states, 'state', 'started')).toBe(false);
    expect(passesField(states, 'state', 'stopped')).toBe(false);
  });

  it('passes every row for a field the query holds no condition on', () => {
    expect(passesField(roles, 'state', 'started')).toBe(true);
    expect(passesField(roles, 'state')).toBe(true);
  });

  it('reads a condition held twice as held once', () => {
    expect(passesField([ldap, ldap], 'idProvider', 'ldap')).toBe(true);
    expect(passesField([ldap, ldap], 'idProvider', 'entraid')).toBe(false);
  });
});

describe('fieldTerm', () => {
  it('holds a value given twice once', () => {
    expect(fieldTerm('idProvider', 'ldap', 'ldap').values).toEqual(['ldap']);
  });
});

describe('sameTerm', () => {
  it('matches a field term by field and values, in any order', () => {
    expect(sameTerm(ldap, fieldTerm('idProvider', 'ldap'))).toBe(true);
    expect(sameTerm(ldap, fieldTerm('scope', 'ldap'))).toBe(false);
    expect(sameTerm(ldap, fieldTerm('idProvider', 'ldap', 'entraid'))).toBe(false);
    expect(
      sameTerm(
        fieldTerm('idProvider', 'entraid', 'ldap'),
        fieldTerm('idProvider', 'ldap', 'entraid'),
      ),
    ).toBe(true);
  });

  it('never matches a text term against a field term', () => {
    expect(sameTerm(alice, fieldTerm('alice', 'alice'))).toBe(false);
    expect(sameTerm(alice, { kind: 'text', text: 'Alice' })).toBe(true);
  });
});

describe('termKey', () => {
  it('is the same for the terms sameTerm reads as equal', () => {
    expect(termKey(alice)).toBe(termKey({ kind: 'text', text: 'ALICE' }));
    expect(termKey(ldap)).not.toBe(termKey(entra));
    expect(termKey(alice)).not.toBe(termKey(fieldTerm('text', 'alice')));
  });

  it('keeps a separator inside an id from colliding with another term', () => {
    expect(termKey({ kind: 'text', text: 'a=b' })).not.toBe(termKey(fieldTerm('text:a', 'b')));
    expect(termKey(fieldTerm('a', 'b=c'))).not.toBe(termKey(fieldTerm('a=b', 'c')));
  });
});

describe('isFieldTerm', () => {
  it('narrows by kind', () => {
    expect(isFieldTerm(ldap)).toBe(true);
    expect(isFieldTerm(alice)).toBe(false);
  });
});

describe('textTerm', () => {
  it('trims what was typed', () => {
    expect(textTerm('  alice ')).toEqual({ kind: 'text', text: 'alice' });
  });

  it('makes nothing of a blank', () => {
    expect(textTerm('   ')).toBeUndefined();
  });
});

describe('withTerm', () => {
  it('adds a term at the end', () => {
    expect(withTerm([ldap], alice)).toEqual([ldap, alice]);
  });

  it('leaves a query alone that already holds the term', () => {
    expect(withTerm(query, ldap)).toBe(query);
    expect(withTerm(query, { kind: 'text', text: 'alice' })).toBe(query);
  });

  // The matching ignores case, so `Foo` and `foo` would narrow by the same word twice.
  it('reads a text term that differs only in case as the one already held', () => {
    expect(withTerm(query, { kind: 'text', text: 'ALICE' })).toBe(query);
    expect(withTerm(query, fieldTerm('idProvider', 'LDAP'))).toHaveLength(query.length + 1);
  });

  it('leaves the query it was given alone', () => {
    const original = [ldap];
    withTerm(original, alice);

    expect(original).toEqual([ldap]);
  });
});

describe('withoutTerm', () => {
  it('drops the term at an index', () => {
    expect(withoutTerm(query, 1)).toEqual([ldap, entra, custom, ward]);
  });

  it('ignores an index the query has no term at', () => {
    expect(withoutTerm(query, 9)).toEqual(query);
  });
});

describe('withTermAt', () => {
  it('replaces the term at an index, in place', () => {
    const both = fieldTerm('idProvider', 'ldap', 'entraid');

    expect(withTermAt(query, 2, both)).toEqual([ldap, alice, both, custom, ward]);
  });
});

describe('sameQuery', () => {
  it('compares the terms in order', () => {
    expect(sameQuery([ldap, alice], [fieldTerm('idProvider', 'ldap'), alice])).toBe(true);
    expect(sameQuery([ldap, alice], [alice, ldap])).toBe(false);
    expect(sameQuery([ldap], [ldap, alice])).toBe(false);
  });
});
