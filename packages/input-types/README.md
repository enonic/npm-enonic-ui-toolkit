# @enonic/input-types

Enonic XP's input types as React components, and the form that composes them from a schema.

Separate from [`@enonic/ui-kit`](https://www.npmjs.com/package/@enonic/ui-kit) because the audience
is narrower and the dependency runs one way: a form is a screen element, but XP's schema model is a
domain the rest of the toolkit knows nothing about.

> **Status**: pre-1.0. The model, the built-in input types and the form are in
> (npm-enonic-ui-toolkit#18); lib-admin-ui and Content Studio are switching to them.

## Install

Pick one framework — the same contract as `@enonic/ui`:

```sh
pnpm add @enonic/input-types react react-dom   # React
pnpm add @enonic/input-types preact            # Preact
```

The components are written as React code. On Preact, map React's names to `preact/compat` in the
application's bundler — the real React never installs:

```ts
// vite.config.ts of the consuming application
resolve: {
  alias: {
    react: 'preact/compat',
    'react-dom': 'preact/compat',
    'react-dom/client': 'preact/compat/client',
  },
},
```

## The model

Two framework-free entries carry what the form edits and what describes it. A store or a test
imports them without the components, and a consumer without lib-admin-ui uses two calls and looks
at nothing in between: `fromJson` in, `toJson` out.

```ts
import { PropertyTree, ValueTypes } from '@enonic/input-types/data';
import { Form } from '@enonic/input-types/schema';

const form = Form.fromJson(schema.form); // XP's dialect: items by `formItemType`
const tree = PropertyTree.fromJson(content.data); // `[{ name, type, values: [{ v } | { set }] }]`
tree.setStringByPath('address.zip', '0150');
tree.onChanged((event) => console.log(event.getType(), event.getPath().toString()));
save(tree.toJson());
```

| Entry                        | What is there                                                                                                                                                                                                                    |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@enonic/input-types/data`   | `PropertyTree`, `PropertySet`, `PropertyArray`, `Property`, `PropertyPath`; `Value` and `ValueTypes`, one instance per XP value type; `ValueTypeConverter`; the four events every change reports up to the root                  |
| `@enonic/input-types/schema` | `Form` and its items — `Input`, `FieldSet`, `FormItemSet`, `FormOptionSet` with `FormOptionSetOption` — each with a `kind` to switch on; `Occurrences`, `InputTypeName`, `FormItemPath`; `Form.fromJson` over `@enonic/ui-types` |

The classes are lib-admin-ui's `data/` and `form/` with the same method surface and without its
idioms: no `Equitable`, no `iFrameSafeInstanceOf`, `equals(other)` on every class, `undefined`
where a lookup finds nothing, and a `kind` on `FormItem` in place of `instanceof`.

## The components

Thirteen of XP's input types, each a component reading and writing a `Value`, and the call that
puts them all in the registry:

```tsx
import { I18nProvider } from '@enonic/ui';
import { InputField, registerBuiltInTypes } from '@enonic/input-types';

registerBuiltInTypes();

<I18nProvider translate={translate}>
  <InputField input={form.getInputByName('title')} propertySet={tree.getRoot()} enabled />
</I18nProvider>;
```

| Mode       | Components                                                                                                                               |
| ---------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `list`     | `TextLineInput`, `TextAreaInput`, `LongInput`, `DoubleInput`, `GeoPointInput`, `DateInput`, `TimeInput`, `DateTimeInput`, `InstantInput` |
| `single`   | `CheckboxInput`, `RadioButtonInput`                                                                                                      |
| `internal` | `TagInput` (takes a `suggestTags` for completions), `ComboBoxInput`                                                                      |

`PrincipalSelector` and `DateTimeRange` register as descriptors only — their components need what
only an application has, a source of principals or a rich range widget — so `InputField` renders
`UnsupportedInput` for them until the application registers its own. `registerBuiltInTypes` takes
a registry, `inputTypeRegistry` by default, and replaces earlier registrations of the same names.

Every text the components render is a key under `enonic.inputTypes.*` with an English default in
`inputTypesPhrases`; an application translates through `@enonic/ui`'s `I18nProvider`, and
`comparePhrases` from `@enonic/ui-utils` tells it which keys its bundle lacks. The components have
stories: `pnpm storybook` at the workspace root.

### Validation announcements

A user edit that produces or changes a visible error announces the field label and the error
once, after a 500 ms pause. Correcting a value and breaking it again repeats the error. Opening
the form, saving, server errors, external value updates and blur without an edit stay silent.
Save feedback and focusing the first invalid field belong to the application.

`FieldError` only displays an error and accepts native `div` props, including an `id` for
`aria-describedby`. Custom input types can use `useEditAnnouncement` with the same messages they
render, and keep `LiveAnnouncement` mounted next to the field, including inside modal dialogs:

```tsx
const { markEdited, announcement } = useEditAnnouncement(label, message);

<>
  <Input
    label={label}
    value={value}
    error={message}
    errorLive={false}
    onChange={(event) => {
      markEdited();
      setValue(event.currentTarget.value);
    }}
  />
  <LiveAnnouncement announcement={announcement} />
</>;
```

Mark only user edits. For several errors, pass a record keyed by stable occurrence IDs.
`markEdited(keys?: readonly string[]): void` limits announcements to the supplied keys for the
next commit; `markEdited()` permits every key. Multiple scoped calls before one commit merge
their keys, and an unrestricted call takes precedence. An empty key array permits no message.
The hook records the full message map on every commit, including keys outside the edit scope.

For a value change, call `markEdited([occurrenceId, 'occurrences'])`, where `occurrences` is the
message map's count-error key. Adding includes the new occurrence ID and the count-error key;
removing includes only the count-error key. Reordering does not mark an edit. Single-message
consumers can continue calling `markEdited()` as in the example above.

The first changed, non-empty message in the edit scope is spoken. Pending speech is canceled
when that message changes or disappears, including during a silent update. Correcting another
occurrence preserves pending speech while its message remains visible. `LiveAnnouncement` stays
inside the field's DOM subtree and debounces repeated edits; it never portals to `document.body`.

Internal-mode components receive an optional `occurrenceErrorMessage`: the count error that
`InputField` renders under `all`. Include it as a fallback in the hook's messages, as in
`useEditAnnouncement(label, fieldMessage ?? occurrenceErrorMessage)`, so the announcement uses
the text the parent displays. The component continues rendering its own `fieldMessage`.

## The form

`FormRenderer` renders a whole form over one property set, item by item as its `kind` says: an
input through `InputField`, a field set as a group, an item set and an option set as reorderable
occurrences with their own items inside.

```tsx
import { I18nProvider } from '@enonic/ui';
import {
  FormRenderer,
  LocaleProvider,
  registerBuiltInTypes,
  seedFormDefaults,
  ValidationVisibilityProvider,
} from '@enonic/input-types';
import { PropertyTree } from '@enonic/input-types/data';
import { Form } from '@enonic/input-types/schema';

registerBuiltInTypes();
const form = Form.fromJson(schema.form);
const tree = new PropertyTree();
seedFormDefaults(form, tree.getRoot());

<I18nProvider translate={translate}>
  <LocaleProvider locale={content.language}>
    <ValidationVisibilityProvider visibility="interactive">
      <FormRenderer form={form} propertySet={tree.getRoot()} notify={showWarning} />
    </ValidationVisibilityProvider>
  </LocaleProvider>
</I18nProvider>;
```

The renderer renders the items and nothing around them. What surrounds a form is the
application's: its locale, when to show errors, the server's errors and a field registry go in
as providers; a `registry` prop names another registry than the shared one; `excludeInputTypes`
leaves types out, as a nested form leaves out its host's; `notify` is where the one warning the
form raises goes — a deselected option's data is dropped on save; `revealFreshOccurrences` lets a
form-wide `all` visibility reach the occurrences added during the session, for an application
that refuses to save an invalid form and has to show why — off, a new occurrence shows the
errors of the fields the user touched and no others. `freshOccurrencesKey`
is for the application that does save an invalid form: the form does not know about a save, so
the application changes the key on one, and what was added before the change follows the
form-wide visibility from then on, while what is added after it is fresh again.

| Piece                              | What it is                                                                                                                                                      |
| ---------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `FormRenderer`, `FormItemRenderer` | the form, one item; the sets render inside as occurrences to add, reorder, collapse and delete with a confirmation, an option set with its choice among options |
| `seedFormDefaults`                 | a fresh set filled as the form would fill it on first render, so a stored config equals what is shown                                                           |
| `normalizeFormValueTypes`          | stored values converted to the types the inputs declare, after a schema or a writer changed                                                                     |
| `pruneUnselectedOptionData`        | an option set's data as it is saved                                                                                                                             |

## The engine

The root entry is what renders one input and what a form composes: `InputField` finds the input's
type in the registry, keeps its array in the tree filled to the minimum, validates every change
through the type's descriptor, and shows the server's errors on the right occurrence.

```tsx
import { I18nProvider } from '@enonic/ui';
import {
  InputField,
  inputTypeRegistry,
  TextLineDescriptor,
  validateForm,
} from '@enonic/input-types';

inputTypeRegistry.registerType({
  mode: 'list',
  descriptor: TextLineDescriptor,
  component: MyTextLine,
});

<I18nProvider translate={translate}>
  <InputField input={form.getInputByName('title')} propertySet={tree.getRoot()} enabled />
</I18nProvider>;

const { isValid, children } = validateForm(form, tree.getRoot(), { rawValues, serverErrors });
```

| Piece                                                                                     | What it is                                                                                                                                                                                                                                                                 |
| ----------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `InputTypeDescriptor`, the 15 built-in descriptors                                        | the pure half of an input type: its value type, how its config reads, its default, how a value validates                                                                                                                                                                   |
| `InputTypeRegistry`, `inputTypeRegistry`, `createInputTypeRegistry`                       | the types a form can render, by name: the shared module-level value, not a window global, and a factory for a second one — a nested form's, a test's                                                                                                                       |
| `OccurrenceManager`, `SetOccurrenceManager`, `validateForm`                               | the occurrences of an input or a set with a stable id each, and the whole form validated against its data                                                                                                                                                                  |
| `ValidationResult`                                                                        | a phrase `{ key, values }` resolved where it renders, or a text `{ message }` — a server's, a schema's own                                                                                                                                                                 |
| `InputField`, `OccurrenceList`, `InputLabel`, `FieldError`, `Counter`, `UnsupportedInput` | one input in a form, and the parts every input type is built from                                                                                                                                                                                                          |
| `SortableList`, `SortableGridList`                                                        | drag-to-reorder lists on `@dnd-kit`; the grid list keeps one tab stop for a list of editable rows                                                                                                                                                                          |
| the providers                                                                             | `ValidationVisibilityProvider`, `RawValueProvider`, `ServerErrorsProvider`, `LocaleProvider`, `FieldRegistryProvider`, `InputTypeRegistryProvider`, each with the hook that reads it                                                                                       |
| the hooks and helpers an input type is built from                                         | `useOccurrenceManager`, `usePropertyArray`, `useInputTypeDescriptor`, `computeDefaultValue`, `displayValue`, `getInputAccessibleName`, `handleMobileCompletionKeyDown`, `getLangAttributes` — what a type written outside the package reaches for, as the built-in ones do |
| `FieldRegistry`                                                                           | reaches a field from outside the form by its data path: an error to show, an occurrence to lock while something works on it, a field to reveal                                                                                                                             |
| `inputTypesPhrases`                                                                       | every text the package renders, under `enonic.inputTypes.*`, translated through `@enonic/ui`'s `I18nProvider`                                                                                                                                                              |

The components need `react`, `@enonic/ui` and the `@dnd-kit` pair as peers; the model entries
import none of them, but peers are the package's, not an entry's, so an install still asks for all
of them. `@enonic/ui-utils` is a peer of both: the model's value classes come from it and must be
the application's one copy.

Part of the [Enonic UI Toolkit](https://github.com/enonic/npm-enonic-ui-toolkit).
