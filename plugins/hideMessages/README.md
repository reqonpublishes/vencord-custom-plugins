# Hide Messages

Hide messages, or a whole chat, for you only.

> [!NOTE]
> Nothing is deleted. The other person still sees everything, and every message is back as soon as
> you unhide it.

## Using it

| To do this | Do this |
| --- | --- |
| Hide a message | Right-click it and choose **Hide Message**, or hold <kbd>Ctrl</kbd> over it and click the eye |
| Hide a range | Right-click the first message and choose **Hide From Here...**, then the last one and choose **Hide Up To Here** |
| Hide a whole chat | Right-click the DM, channel or person and choose **Hide Messages**. New messages still show |
| Hide words | Right-click a chat or a message and choose **Hide Words...** |
| Leave a chat out of search | Right-click it and choose **Hide From Search** |
| See them for a moment | Right-click your own account in the bottom left and choose **Show Hidden** |
| Bring one back | While they show, right-click it and choose **Unhide Message** |
| Bring a chat back | Right-click it and choose **Unhide Messages** |

The entries are under **Hide Options**. Everything hidden is also on a list in **Reqord Settings**,
on the **Messages** page, with **Unhide** next to each.

A hidden message is also gone from search, pins, the inbox and saved messages. A reply to it says the
original message was deleted.

## Hiding words

- A word counts anywhere and in any case: "baby" also hides "Baby" and "babyyy".
- **Every chat** hides the words everywhere. **Show them in this chat** leaves one chat out.
- **Only between two dates** hides only messages sent in between.
- A new message with a hidden word does not notify you.
- Edited to have no hidden word in it, a message shows again.

## Search

**Not In**, in search's **Filters** window, leaves DMs out of one search. It is there when you
search all your DMs. To do that, search something, click the cog above the results and choose
**Search all DMs**.

Hidden results are left out, so a page can be short. **Fill search pages** in the plugin's settings
fills it up.

> [!IMPORTANT]
> Filling pages sends Discord extra searches, sometimes dozens for one page. They say nothing about
> what you hide. It is off unless you turn it on.

## Settings

| Setting | What it does |
| --- | --- |
| **Hover button** | When the button above a message shows. Only here without **Reqord Settings** |
| **Show in menus** | Which right-click menus have the entries |
| **Fill search pages** | Off: pages with hidden results are short |
| **Keep after restart** | Off: hidden messages come back the next time Discord starts |
| **Hidden** | Everything hidden, with **Unhide** |

## How it works

Discord keeps every message exactly as it is. The plugin only changes what Discord's own chat is told
when it asks which messages to show, so nothing is sent, nothing is deleted, and switching the plugin
off shows everything again.

A range is kept as its first and last message, so it also hides what was not loaded yet. Scrolling
back skips a long hidden range instead of loading all of it.

## Syncing

Install **[Sync](../cloudSync)** and what you hide here can follow you to your phone, and back.
