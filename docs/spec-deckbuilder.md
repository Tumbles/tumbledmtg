# Spec: deckbuilder

Agreed with Brett on 2026-11-29. This is the interface spec for step 2 (Decks) in [architecture.md](architecture.md). The data model, search package and rules package are defined there.

The top priority is comfort: the deckbuilder covers browsing the pool and developing a deck idea, as well as building the list, and every step should take as few actions as possible.

Items marked **(default)** were chosen without Brett's input and can be changed without asking him.

## Layout (desktop)

```
+------------------+-----------------------------+-----------+
| Pool             | Deck header                 | Maybe-    |
|  search bar      |-----------------------------| board     |
|  filter buttons  | Main deck                   | (collapses|
|  results list    |   categories                | sideways) |
|                  |-----------------------------|           |
|                  | Sideboard                   |           |
|                  |   categories                |           |
+------------------+-----------------------------+-----------+
```

- **Pool** on the left, **deck** in the middle, **maybeboard** on the right. The maybeboard panel collapses sideways to a thin strip at the side of the screen. Its collapse arrow (▸) is at the left of its header, and is the same kind of arrow as the sideboard's.
- The sideboard section collapses downwards to its header row, and the main deck then uses the freed height.
- Clicking anywhere on the sideboard header or the maybeboard header collapses or expands it; the arrow is only an indicator. The "+ Category" button on those headers does not toggle.
- All lists are text rows: count (deck only), card name, and mana cost as mana symbols.
- Hovering a row in any list shows the card picture in a popup beside the cursor.

## Pool

- Shows only cards that are playable online (`is:online` is always applied). Unplayable cards never appear in the deckbuilder.
- Basic lands are excluded; they are added from the basics window. The standalone `/search` page still shows basics.
- The search bar uses the shared search package, and results update as the user types.
- **Filter buttons:** Colour, Type and Mana value. Each button opens a popup for setting that filter. Filters are combined with the search bar query by AND and do not change its text. A button with an active filter is highlighted. **(default: the set of buttons and the popup contents)**
- Each result row shows the number of copies already in the deck. **(default)**

## Sections and categories

A format defines the deck's sections. For Standard these are Main, Sideboard (at most 15 cards) and Maybeboard. The maybeboard does not count toward the deck or its validity.

- Each section contains user-made **categories**. Each card row belongs to at most one category.
- A category is shown as a marker row (its name and card count) followed by its cards.
- Cards that are not in a category are shown at the top of the section's first column, under no marker. **(default)**
- **Stable layout:** a section's categories are stacked in as many columns as fit its width (at least 260 px each). The category at position *i* in the section's order is always in column *i* mod *n*, below the categories before it in that column. Adding or removing cards, or showing or hiding the uncategorised cards, therefore moves only the categories below the change in the same column; no category switches columns until the user reorders categories or the width changes the number of columns. **(default)**
- Each section header shows the section name, its card count and then the **+ Category** button, left-aligned straight after the count.
- A new deck starts with two categories in the main deck, **Lands** and then **Stuff**. Stuff is last because a card dropped on a section's blank space lands in the section's last category, so cards dragged in at once collect in Stuff and not in Lands.
- Categories can be created, renamed, deleted and dragged to reorder them. Deleting a category leaves its cards uncategorised. **(default: the controls for these actions)**
- A new category's name, and any name being renamed, opens in a text field with the whole name selected, so typing replaces it.
- **Reordering by drag:** a category can be dropped anywhere over its own section's list, including the blank space and the section header; no part of the list refuses it. Over a category (its marker or its cards) the upper half means before it and the lower half means after it. Between categories it lands before the next one; in the blank space below a column it lands after that column's last category; on the section header it lands first. A line shows where it will land: above the category that will follow it, which in a section with several columns can be in another column than the pointer. Dropping where the category already is does nothing. A category cannot be dropped into another section.
- A section has one row per card. Adding a card that is already in the section adds a copy to its existing row and does not move that row. **(default)**

### Selecting a category

- Clicking a category marker selects it; clicking it again, or selecting another, deselects it. At most one category in the whole deck is selected.
- Cards added by double-click go to the selected category, in the section of that category.
- With no category selected, added cards go to the main deck, uncategorised. Lands go to the main deck's Lands category instead, unless the user has deleted it.

## Adding, removing and moving cards

| Action | Result |
|---|---|
| Double-click a pool row | Add one copy (destination as in "Selecting a category") |
| Drag a pool row into a section or category | Add one copy at the drop position |
| Double-click a deck row | Add one copy |
| Right-click a deck row | Remove one copy; the row stays when it reaches 0. Right-clicking a row at 0 removes it |
| `+` / `-` key | Add / remove one copy of the hovered row (`-` removes a row at its last copy or at 0) |
| Drag a deck row to another category in the same section | Move the row |
| Drag a deck row to another section | Move one copy **(default)** |
| Drag a deck row onto the pool | Remove one copy; a row down to its last copy, or at 0, is removed |

- Cards stay in the order in which they were placed.
- A row at 0 copies (after a right-click) is shown dimmed with a 0. It does not count toward section totals, the copy counts in the pool, or validity, and it is left out of exports, saves and autosaves. Adding a copy raises it to 1 in place; a basic land row at 0 remembers its last art. Dragging it into another section moves the row at 0. **(default)**
- `Ctrl+Z` undoes and `Ctrl+Shift+Z` / `Ctrl+Y` redoes, back to the time the deck was opened. **(default)**

## Sort tool

- A **Sort** button in the deck header. Clicking it once turns sort mode on. In sort mode, clicking a category sorts its cards in TBLD's default order (nonlands before lands, then mana value, then mono-coloured before multicoloured, then WUBRG).
- Clicking anywhere outside the deck lists turns sort mode off.
- Double-clicking the Sort button sorts every category and the uncategorised cards in every section.

## Basic lands

- A **Basics** button in the deck header (a mountain symbol, titled "Basic lands") opens a window with one tab per basic land type. Each tab is a scrollable gallery of that land's arts.
- Double-clicking an art adds one copy of that art, to the same destination as a double-click in the pool. Dragging an art into the deck also works. **(default)**
- The deck shows one row per basic land type (for example "Plains", with the total count). An arrow on the row expands a list of subtotal rows, one per art (for example "Plains 32 ×5", "Plains 04 ×3").
- Add and remove actions on a subtotal row act on that art. On the collapsed row they act on the art with the highest count. **(default)**

## Deck header

Deck name, format, validity status, and the buttons File, Undo, Redo, Sort, Basics and Analysis.

- **File** opens a menu with New Deck, Save (`Ctrl+S`), Import, Export and Autosaves.
- **New Deck** replaces the working deck with an empty one in the same format (new deck, no name, private, no description, no undo history; the address becomes `/build`). A signed-in user with unsaved changes is asked "Start a new deck without saving this one?" first. A visitor isn't asked, because their deck stays in this browser (listed under "Decks in this browser") and an autosave of it can still be opened.
- **Undo**, **Redo** and **Basics** are symbols (arrows and a mountain) with a hover title, not text labels.

- **Validity status:** section counts (for example "Main 58/60 · Side 15/15") and a list of rule problems from the rules package, such as too few cards or too many copies. Cards that can't be played online (for example from an imported list) are marked in the deck and listed as a problem.
- **Analysis** opens a popup about the main deck: a bar graph of card costs above 0, a pie of the colours in mana costs and a pie of the lands' search colours. Split halves and castable back sides count at their own cost. The deckbuilder shows no deck statistics on screen.

## Saving

- **Save** creates a new deck version. The header shows when there are unsaved changes, and leaving the page with unsaved changes asks for confirmation. **(default: the warning)**
- **Autosave** stores the working deck 30 seconds after the last change. Autosaves are not deck versions. The last 50 autosaves per user, across all decks, are kept, and the oldest is deleted first. **(default: 30 seconds, 50 autosaves)**
- **Autosaves** opens the list of autosaves (deck name and time). Opening one loads it into the builder as unsaved changes.

## Visitors without an account

No feature is limited to accounts unless it has to be.

- Visitors can use the whole deckbuilder. Their decks and autosaves are kept in browser storage.
- Import and export work without an account.
- Save asks a visitor to sign in or create an account, then saves the deck to that account. On first sign-in, decks in browser storage are offered for saving to the account. **(default)**
- Publishing a deck, and registering it for queues, leagues or tournaments, requires an account.

## Formats

The interface takes its sections, their limits and its rules from a format definition (sections plus the `@tbld/rules` validator), so that a format with a different deck structure can be added without changing the builder.

- **Standard** is built in full in step 2.
- **Duplex** has no interface design yet: its rules may be replaced by Commander or a variant of Commander. Step 2 gives Duplex only what the format definition produces (no extra controls such as colour restriction toggles), so that existing Duplex decklists can be imported and viewed.

## Phone

Step 2 builds the deckbuilder for desktop only. Deck pages must be readable on a phone. A phone deckbuilder is a separate design task for later, which should minimise typing in a search bar.

## Data the interface needs

In addition to the deck version model in the architecture:

- Each deck version entry has a section, a category (or none) and a position within its category.
- Each deck version stores the ordered list of categories in each section, including empty ones.
- Sections: `main`, `side`, `maybe` (and format-defined ones such as `captain`). The `maybe` section is ignored by validation, queues, leagues, tournaments and the game server.
- Autosaves are a separate table (owner, deck, time, the same entry data) and are not referenced by anything.

## Later (not step 2)

- A picture view of the deck as an alternative to the text list.
- Phone deckbuilder.
- Duplex (or Commander) interface.
- Card recommendations.
