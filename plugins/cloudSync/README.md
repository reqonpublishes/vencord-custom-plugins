# Cloud Sync

Sync what you have hidden, changed and faked between your phone and this computer.

> [!NOTE]
> Nothing syncs on its own. It only happens when you press a button.

## Setting it up

**1.** Open **Settings → Vencord → Plugins → CloudSync**.

**2.** Click **Make a Code**. You get a long code nobody else will guess. You can also type
your own, as long as it is at least 16 letters and numbers.

**3.** Put that same code on your phone, in **Settings → Veil → Sync**.

That is the whole setup. The code is what joins the two - there is no account and no
password, so treat the code like one.

## Using it

**Sync** — puts this computer and the cloud together. What you added, changed or took off on
each is kept. Press it on one device and then on the other, and both have everything.

**Upload** and **Download** are under **Replace everything instead**, and ask first.

**Upload** — makes the cloud match this computer, whatever is there.

**Download** — makes this computer match the cloud, whatever is here.

Sync works by remembering how things stood last time. That decides a few cases:

- **Both devices changed the same thing:** the one you press Sync on is kept.
- **Taken off on one and changed on the other:** it stays.
- **The first Sync on a device, or after an older version uploaded:** nothing is taken off,
  because nothing says what used to be there. Something you had taken off can come back once.
- **A list of more than three things is suddenly empty:** it is taken for a reset, and comes
  back. To really clear it everywhere, clear it, then use **Upload** here and **Download** on
  your other device.

If both devices sync at the same moment, the second one starts again from what the first one
sent. That needs the sync server to be up to date. Until it is, two at the very same moment
can still go over each other.

> [!TIP]
> The plugins restart themselves after a sync, so what changed is on screen straight away.

## Moving everything with a file

**Save to File** puts your Vencord settings, Quick CSS and everything these plugins hold into
one file, with the pictures and presets from Inspect Profiles and your bookmarks. Sync does
not carry those. **Load from File** uses that file in another Discord or on another computer,
then restarts Discord. It asks first.

- Your sync code is never in the file, and loading one keeps the code you have.
- Anything a file has nothing for is left as it is.
- Only plugins that are installed there will work: the file has their settings, not the plugins.

> [!IMPORTANT]
> Some plugins keep private things in their settings, such as API keys. Do not share the file,
> and only load one of your own.

## What gets shared

| Setting | What it covers |
| --- | --- |
| **Hide Messages** | Everything Hide Messages is holding: single messages, ranges, and whole chats hidden up to a moment |
| **Inspect Messages** | Everything Inspect Messages is holding: new text, timestamps and edited markers |
| **Fake Messages** | Everything Fake Messages is holding, in every conversation |
| **Hide DMs** | Everything Hide DMs is holding |
| **Hide Friends** | Everything Hide Friends is holding |
| **Hide Servers** | Everything Hide Servers is holding |
| **Fake Calls** | Everything Fake Calls is holding |
| **Fake Notifications** | How far Fake Notifications has moved each badge |

Switch any of them off and that part is left alone in both directions.

Anything the phone has that this computer has no idea about - words it hides everywhere,
for instance - is carried across untouched rather than thrown away. Sending from here
never costs you something the phone was keeping.

## Is this safe?

Nothing is sent to Discord, no Discord API is called, it is not tied to your Discord account, and nothing here is visible to anyone else on Discord. The only thing that
leaves your computer is the data you asked to share, stored under your code.

> [!IMPORTANT]
> Anyone holding your code can read and write what is under it, so a made one is safer than
> one you type - nobody can guess it. If you ever paste it somewhere public, press
> **New Code** and put the new one on both devices.
>
> An older link (`https://.../sync/...`) still works: paste it in and only the code at its
> end is kept.
