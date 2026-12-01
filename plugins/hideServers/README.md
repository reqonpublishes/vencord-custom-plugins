# Hide Servers

Hide servers from your server list, and channels from a server's channel list. Right-click a
channel → **Hide Options** → **Hide Channel**; unhide it from the list in settings.

Take a server off your server list — or all of them at once — in your own Discord only.

> [!NOTE]
> You stay in the server. Nothing is left, nobody is told, and you still receive everything
> from it. It is only not drawn on the bar.

## Using it

**Hiding one** — right-click a server → **Hide Server**.

**Hiding all of them** — **Settings → Vencord → Plugins → HideServers** →
**Hide All**. The one you are standing in is left alone, so you are never stranded
in a server that is no longer on the bar to leave by.

**Bringing them back** — the same settings page lists every hidden server with an **Unhide**
button, and **Unhide All** brings back the lot.

## Why it hides the row rather than removing the server

A conversation can be closed and handed back from what was written down. A server cannot:
taking one out of the client takes its channels, members and roles with it and leaves
nothing to rebuild it from, so a hide would only be undoable by restarting Discord. Hiding
the row leaves the server exactly as it is, and showing it again is instant.

## Settings

| Setting | What it does |
| --- | --- |
| **Add "Hide Server" when you right-click a server** | The entry on a server |
| **Hide from the quick switcher** | Hidden servers, and the channels in them, do not show in <kbd>Ctrl</kbd>+<kbd>K</kbd>. A channel hidden by itself still does |
| **Keep after restart** | Off means they are back next time you open Discord |
| **Servers you have hidden** | The list, **Hide All**, and the way back |

## Is this safe?

Yes. Nothing is sent anywhere — it is a rule about what your own client draws.

## Syncing

Install **[Sync](../cloudSync)** and which servers are hidden can follow you to your phone,
and back.
