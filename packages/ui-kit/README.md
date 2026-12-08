# @enonic/ui-kit

Composite React components for Enonic applications — what
[`@enonic/ui`](https://www.npmjs.com/package/@enonic/ui) would be if its parts carried behaviour.
The dialog with an outcome and its confirmations are here, the filter input of a browse screen,
the theme switcher and the toast stack; layouts, toolbars and the rest of the browse screen follow.

A component belongs here when it holds state, coordinates several base components, or encodes a
screen pattern more than one application repeats. Props in, callbacks out: nothing here reaches
into a host application's configuration, stores, router or phrase keys.

## Install

Pick one framework — the same contract as `@enonic/ui`:

```sh
pnpm add @enonic/ui-kit @enonic/ui react react-dom   # React
pnpm add @enonic/ui-kit @enonic/ui preact            # Preact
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

## Styles

The components carry Tailwind classes and ship no CSS: the application's Tailwind build generates
what they use. Import the kit's preset after `@enonic/ui`'s — it points the build at the package's
`dist`, and the tokens the classes use are `@enonic/ui`'s:

```css
@import 'tailwindcss';
@import '@enonic/ui/preset.css';
@import '@enonic/ui-kit/preset.css';
```

## Labels

Every text a component renders on its own — a Cancel, a Confirm, the gate's hint — is English in
`uiKitPhrases`, keyed `enonic.uiKit.<area>.<name>`, and goes through the `Translate` the
application hands `@enonic/ui`'s `I18nProvider`; a key the application has no text for renders the
English. Titles, questions and target labels are props. `comparePhrases` from `@enonic/ui-utils`
tells an application which keys its bundle lacks.

## What is here

| Export                                         | What it does                                                                                                                                                                                                                                          |
| ---------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ActionDialog`                                 | `Dialog` from `@enonic/ui` plus an outcome: a `Content` whose own controls take no focus from a field (so validate on confirm, not on blur alone), a `Body` inert while the footer asks, a `Footer` that takes the action or asks                     |
| `ActionDialog.Footer`                          | Cancel and Confirm when given `onConfirm`, or the controls it is given as children — a wizard's step indicator; `intent`, `error`, `confirmRef`; `question` asks in place of the controls                                                             |
| `ActionDialog.Action`                          | a further button of the footer, enabled by the content like Confirm; `intent`, `closeOnClick`                                                                                                                                                         |
| `useCloseGuard({ dirty, open, onOpenChange })` | the dirty-close question: the mask, the X, `Escape` and Cancel ask before a close that would lose something; `asking` feeds the footer's `question`, `keep` returns the focus                                                                         |
| `Gate`                                         | `Root`, `Hint` naming what to type back, `Input` that enables the confirm button on a match and locks                                                                                                                                                 |
| `DialogPreset.Confirm`                         | the plain question: title, question, two answers of equal weight                                                                                                                                                                                      |
| `DeleteConfirm`                                | the delete view: question, targets, the gate asking for the one name or the count, a red button — the first view, or the view after a list, with `closeOnCancel` off to go back to it                                                                 |
| `deleteExpectation(targets)`                   | the one name, or the count                                                                                                                                                                                                                            |
| `matchesExpected(typed, expected)`             | the gate's comparison, spaces around the entry forgiven                                                                                                                                                                                               |
| `fillPhrase(phrase, values)`                   | a phrase with its `{n}` placeholders replaced by nodes                                                                                                                                                                                                |
| `uiKitPhrases`, `useUiKitPhrases()`            | the catalogue, and the hook that resolves it through the application's `Translate`                                                                                                                                                                    |
| `useActionDialog()`                            | the content's state, for anything inside it that enables the action                                                                                                                                                                                   |
| `FilterInput`                                  | one input for a list's filter: values of predefined `fields` combined with free text, every term a `Tag`; `value`/`onChange` or `defaultValue`; `autoSearch`; `disabled`, `readOnly` (the tags alone, no input), `error`; the ref is the text input's |
| `FilterField`, `FilterValue`                   | what the dropdown offers: a field with an id, a label, an icon, its values, `multiple` (on unless `false`) and a `notice`; a value with a `count`, a `group` and `disabled`                                                                           |
| `FilterQuery`, `FilterTerm`                    | what the list is narrowed by: `FieldTerm` and `TextTerm`, discriminated by `kind`, ids never labels, in the order they were added; `fieldTerm`, `textTerm`, `termKey`                                                                                 |
| `textOf(query)`, `valuesOf(query, field)`      | the two readings a list takes of a query: the free text as one string, and every value picked for a field — empty narrows nothing                                                                                                                     |
| `withTerm`, `withoutTerm`, `toggledTerm`       | pure operations on a query, with `sameTerm`, `isTextTerm`, `isFieldTerm` and `EMPTY_FILTER`                                                                                                                                                           |
| `filterInputPhrases`                           | the input's English, part of `uiKitPhrases`                                                                                                                                                                                                           |
| `ThemeSwitcher`                                | the button that cycles the shared theme — light, dark, system — reading and writing it itself; `className`                                                                                                                                            |
| `useResolvedTheme()`                           | the theme to paint, `light` or `dark`, re-rendering when the user switches here or in another tab, or the OS does on `system`                                                                                                                         |
| `themeSwitcherPhrases`                         | the switcher's English, part of `uiKitPhrases`                                                                                                                                                                                                        |
| `NotificationList`                             | the toast stack over a store from `createNotifications`: one `Toast` per entry with its actions and a close, an action taken dismissing it, two `aria-live` regions announcing them, hover and focus holding a lifetime; `className` places it        |
| `notificationListPhrases`                      | the stack's English, part of `uiKitPhrases`                                                                                                                                                                                                           |

## The filter

`FilterInput` is the GitHub-style filter of a browse screen. Its dropdown offers the `fields` the
caller passes — each with an id, a label, an icon and the values it can take; a value carries a
`count` where the list knows its hits, a `group` where values are listed under a labelled heading,
and `disabled` where it is withheld for another reason; a field with `multiple: false` holds one
value at a time, one with a `notice` says above its values why they may be short or stale, and one
with `loading` says its values are still on their way. The
dropdown opens just outside the box's focus ring, under the input, on a click, a keystroke or an arrow, not on focus. The fields come
first; picking one, or typing its label and a colon — or pasting `Field: value` whole — opens its
values ordered by hits, the empty ones last and disabled, with a `No matches` row when the typed
text finds none.

A field takes several values unless it says `multiple: false`. Its values are checkboxes: a click
or Space ticks one, and nothing narrows until the ticks are applied — Enter, or the `Apply` button
under the list, disabled until a tick differs from what the query holds and reached with Tab.
Enter never ticks: with nothing changed it is done with the field and closes the list — except in
the input, where typing names a value and Enter takes the highlighted match, so `Field: value` and
Enter is still one step. Escape or a click elsewhere drops the ticks. A single-choice field has no
checkboxes: it works as radio buttons do — a pick is taken at once and replaces the value held, and
picking the held value again changes nothing; the tag's cross takes it back. In a list a pick is
taken from — the fields, a single-choice field's values — Enter picks and Space does nothing.

The tags show one term each for text, and one tag for a field with every value it holds,
comma-separated; the tag's cross takes the whole field back. Clicking a field's tag opens its values
under the tag, with the held ones ticked, and the tag wears a ring while they are open. Values opened from a tag, or from a field picked in the list, take the focus onto the first value; a field named by typing keeps it in the input. Typed text with no field entered becomes a tag on Enter, and the list stays closed. Backspace in the
empty input steps out of a field, or takes the last tag back; ArrowLeft at the start of the input
walks onto the tags the way the tag input's are walked: arrows stop on a field tag's label, where
Enter or Space opens its values, then on its cross, where Backspace or Delete removes the tag;
ArrowDown on either opens the values. Walking onto the tags closes the dropdown, and steps out of a
field. The right-hand cross clears everything, and leaving the filter drops a field nothing was applied for.
Every add, remove, change and clearing is announced to assistive technology.

With `autoSearch` the typed text narrows the list without Enter: 300 ms after the typing pauses —
or the number of milliseconds given — the query carries it as its last text term, replaced as the
text changes and taken out when it is deleted. It stays in the input, not in a tag, until Enter
makes it one. A query that comes back without it — a reset from outside — empties the input. So
`value` is the query `onChange` gave, term for term, by the next render. A parent that keeps it
somewhere slower — a URL, a request — or in another shape — one search string — holds the query in
its own state too, and writes the rest from that.

The query is a list of terms, and the component decides nothing about what they mean. The helpers
encode one reading: values of one field are ORed, fields are ANDed, and free text is ANDed with
everything. How the text itself matches is the consumer's to decide: whole words or fragments,
quoted phrases or none. `textOf` hands it over as one string, the text tags joined by a space.

```tsx
const [query, setQuery] = useState<FilterQuery>(EMPTY_FILTER);
const providers = valuesOf(query, 'idProvider'); // a Set of ids; empty narrows nothing
const text = textOf(query); // 'alice ward'

<FilterInput fields={fields} value={query} onChange={setQuery} placeholder="Search users" />;
```

## The theme

The theme is the one state here that is not the caller's: XP's admin applications share it through
one stored entry, the contract `@enonic/ui-utils` keeps. So `ThemeSwitcher` takes no value and no
callback — it reads the stored theme, writes the next one on a click, and follows a switch made
by another switcher on the page or in another tab. An application only paints:

```tsx
const theme = useResolvedTheme(); // 'light' | 'dark'

useEffect(() => {
  document.documentElement.classList.toggle('dark', theme === 'dark');
}, [theme]);

<ThemeSwitcher className="ml-auto" />;
```

Outside a render — a host's `theme`, a script with no framework — `readResolvedTheme` and
`subscribeResolvedTheme` from `@enonic/ui-utils` answer the same.

## The notifications

`NotificationList` renders a store the application created with `createNotifications` from
`@enonic/ui-utils` — the same split as the theme, store below and component above — and nothing
else: the kit holds no instance. The application exports its one store, renders the list once
where its shell puts the corner, and hands the same store to every `Host` it creates for a mount.
An action taken dismisses the toast, and so does the close; a toast raised with `autoHide: false`
stays until one or the other; a hovered or focused toast holds its lifetime; a toast closed from
the keyboard hands its focus to the toast next to it, or back to where the stack was entered from;
the stack announces an info or a success politely and a warning or an error assertively.

```tsx
export const notifications = createNotifications();

<NotificationList
  notifications={notifications}
  className="fixed right-6 bottom-6 z-60 max-w-115"
/>;

notifications.notify('success', 'Deleted', { actions: [{ label: 'Undo', onClick: undo }] });
```

Part of the [Enonic UI Toolkit](https://github.com/enonic/npm-enonic-ui-toolkit).
