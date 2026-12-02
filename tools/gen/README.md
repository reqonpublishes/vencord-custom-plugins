# Shared plugin files

Every plugin carries its own copy of the files it shares with others, so no plugin depends on
another. They all come from here - change the one here, never one plugin's copy, then run
`python regen.py`. GitHub checks that the copies match.

- `python regen.py` regenerates every plugin's `ui.tsx`, `shared.css` and `icons.tsx`,
  keeping each one's class prefix and icons. `python regen.py hideServers=Hash,Server` adds
  icons to a plugin. New icons go in `ICONS` in `gen.py`.
- It also copies these as they are into every plugin that already has one. To give a plugin
  one it does not have, copy it there by hand the first time.
  - `saved.ts` - reading and saving a plugin's data without losing any. Anything a plugin
    keeps on disk should go through it.
  - `ask.ts` - asking before something there is no way back from, in Discord's own window.
  - `friends.ts` - who shows as a friend, for Hide Friends and Fake Friends.
  - `guard.ts` - keeping anything made up out of what is sent to Discord. Anything that puts a
    made up message on screen has to go through it.
  - `known.ts` - noticing what turned up while a plugin was off.
  - `placeIn.ts` - putting made up messages into a conversation Discord already holds,
    including the parts set aside above and below what is on screen.
  - `files.tsx`, `files.css` - pictures, videos and files put on a message, and the picker for
    them. Fake Messages and Inspect Messages both use it.
  - `searchWatch.ts` - hearing what each search asks for, which Discord's search start no
    longer says. Fake Messages and Inspect Messages both need it.
  - `menu.tsx`, `say.ts`, `undo.ts` - right-click entries, messages and Ctrl+Z.
  - `DateField.tsx`, `places.ts` - the date and time picker, and the names of chats and people.
  - `chats.tsx`, `chats.css` - a long list grouped by chat, with a search: the changed messages in
    Inspect Messages and the fake ones in Fake Messages. Also the line in each plugin's own window
    that leads to its list on the Messages page of Reqord Settings.
  - `snowflake.ts` - Discord ids: the id for a moment, when an id was made, and which is older.
- `date.css` and `ctrlGate.tsx` are the same in every plugin but for the class prefix. They are
  not generated: change one, then the rest the same way. `tools/check/copies.mjs` checks them.
