# Plugin Hub

Adds **Reqord Settings** to Discord's settings, under **Vencord**: every one of these
plugins in one place, each with an on/off switch.

> [!NOTE]
> Turning a plugin off does not forget anything. What you hid or faked is kept, and is back
> the moment you turn it on again.
>
> Off here is not off in Vencord. The plugin stays enabled on Vencord's own Plugins page and
> is only stopped, which is why it can be switched back on without restarting Discord. It
> stays off across restarts until you turn it on here.

## How it starts

| | |
| --- | --- |
| **On** | Everything under Inspect, Hide and Tools |
| **Off** | Everything under Fake. Switch on the ones you want; none of them needs a reload |
| **Menu buttons** | Always |
| **Hover buttons** | Holding Ctrl |
| **Screen Share Protection** | On, for everything under Inspect and Hide |

This is only for choices you have not made yet. Anything already saved stays as it is.

## Using it

Open Discord's settings → **Vencord** → **Reqord Settings**.

| | |
| --- | --- |
| **Turn Off** | Turns off every plugin that changes what you see, so you are looking at your real friends, messages, calls, DMs, servers and badges |
| **Turn On** | Brings back the ones that were on when you pressed Turn Off. If there are none to bring back, it turns on Inspect and Hide, not Fake |
| **The switch on a row** | Turns that one plugin off or on |
| **The cog on a row** | Opens that plugin's settings |
| **Tweaks** | The small fixes and extras - Quick Restart, Performance, Call Length, Undo - folded into one row; open it to switch them |
| **Sync** | [Cloud Sync](../cloudSync), with its Sync button - or **Set Up**, until there is a code |

**Reset choices** puts everything on this page back to how it starts. What you have hidden,
changed or faked is kept. **Delete all data** is the one that erases it.

## Screen Share Protection

On by default. While you share your screen, everything under Inspect and Hide is switched on,
including the ones you had turned off, so your real DMs, friends and messages are not on the
stream. When you stop sharing, everything goes back to how you had it.

The Fake plugins are left as they are: off stays off, and one you had on stays on rather than
showing what it covers in the middle of a share. Choose which plugins are switched on under
**Turn on while sharing**.

It also counts **Streamer Mode** as sharing. Discord can turn Streamer Mode on by itself when
it sees OBS or another recorder running (Discord's settings, under Streamer Mode), which is how
recording outside Discord is caught. That part can be switched off on its own in this plugin's
settings.

**Hide new DMs and friend requests** keeps what turns up during a share out of sight until you
stop sharing. It is off unless you turn it on.

Nothing pops up when it happens, because a notice would be on the stream too. Turn the whole
thing off with the **Screen Share Protection** switch at the top of Reqord Settings.

## Is this safe?

Yes. It only switches plugins on and off, the same way Vencord's own Plugins page does.

## Ctrl+Z

Ctrl+Z takes back the last thing you hid, faked, inspected or moved in time - whichever plugin
did it, up to 30 steps back. In a text box with something typed in it, Ctrl+Z still undoes
your typing. Switch it off on Reqord Settings under **Ctrl+Z undo**.
