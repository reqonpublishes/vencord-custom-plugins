# Plugin Hub

Adds **Reqord Settings** to Discord's settings, right above Vencord's: all of these plugins in one
place, each with an on/off switch.

> [!NOTE]
> Switching a plugin off forgets nothing. What you hid or faked is kept, and is back as soon as you
> switch it on again, with no reload.

## How it starts

| | |
| --- | --- |
| **On** | Inspect, Hide, and the tools |
| **Off** | Fake. Switch on the ones you want |
| **Screen Share Protection** | On, for Inspect and Hide |
| **Menu buttons** | Always |
| **Hover buttons** | Holding Ctrl |

## The pages

| Page | What is on it |
| --- | --- |
| **Home** | The Inspect, Hide and Fake plugins, **Turn Off** for all of them at once, and Screen Share Protection |
| **Messages** | Every message you changed, faked or hid |
| **Tools** | Bookmarks and the small extras |
| **Settings** | Ctrl+Z, when the buttons show, **Reset choices** and **Delete all data** |
| **Sync** | [Cloud Sync](../cloudSync) |

**Turn Off** shows you the real Discord. **Turn On** brings back the plugins that were on.
**Reset choices** puts these pages back to how they start and keeps what you saved.
**Delete all data** erases what you saved.

## Show Hidden

Right-click your own account in the bottom left and choose **Show Hidden** to see everything the
Hide plugins hide. **Hide Again** hides it again, and so does sharing your screen.

## Screen Share Protection

While you share your screen, everything under Inspect and Hide is on, also what you had switched off.
When you stop sharing, it is all back to how you had it. Fake plugins stay as they are.

| Option | What it does |
| --- | --- |
| **Turn on while sharing** | Which plugins are switched on |
| **Also when Streamer Mode is on** | Streamer Mode counts as sharing. Discord can switch it on by itself when it sees OBS or another recorder |
| **Hide new DMs and friend requests** | Those wait until you stop sharing. Off unless you switch it on |
| **Hide plugin buttons** | Buttons and menu entries only show while you hold Ctrl |
| **Hide this page** | Takes Reqord Settings out of the sidebar |
| **Look like plain Discord** | Hides Vencord and every other plugin |
| **Switch back after** | Off: plugins switched on for a share stay on |

Nothing on screen says when it switches on or off, as that would be on the stream too.

## How it works

A plugin switched off here is still on in Vencord's own Plugins page, and only stopped. That is why it
can be switched on with no reload. It stays off when Discord restarts.
