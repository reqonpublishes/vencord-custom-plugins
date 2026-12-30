# Hide Servers

Hide servers from your server list, and channels from a server's channel list, for you only.

> [!NOTE]
> You stay in the server. Nothing is left on Discord's side, nobody is told, and you still get
> its messages and notifications. To stop those too, mute the server or channel in Discord.

## Using it

| To do this | Do this |
| --- | --- |
| Hide a server | Right-click it and choose **Hide Server** |
| Hide a channel | Right-click it and choose **Hide Channel** |
| Hide all servers | **Hide All Servers** in the plugin's settings. The one you are in is left out |
| See them for a moment | Right-click your own account in the bottom left and choose **Show Hidden** |
| Bring one back | Click **Unhide** in the plugin's settings |

A folder is hidden once every server in it is, and a category once every channel in it is. The
keyboard shortcuts for going from server to server skip hidden ones.

## Settings

| Setting | What it does |
| --- | --- |
| **Show in menus** | Which right-click menus have **Hide Server** and **Hide Channel** |
| **Hide from the quick switcher** | Hidden servers and their channels do not show in <kbd>Ctrl</kbd>+<kbd>K</kbd>. A channel hidden by itself still does |
| **Keep after restart** | Off: hidden servers and channels come back the next time Discord starts |
| **Hidden** | Every hidden server and channel, with **Unhide** |

## How it works

Discord keeps every server and channel exactly as it is. The plugin only changes what Discord's own
lists are told when they ask what to show, so nothing is sent and switching the plugin off shows
everything again. The order of your servers and channels is saved from Discord's own list, so a hidden
one keeps its place when you move the others.

## Syncing

Install **[Sync](../cloudSync)** and the servers you hide here can follow you to your phone, and back.
