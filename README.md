# Vencord Custom Plugins

Custom plugins for [Vencord](https://vencord.dev).

> [!NOTE]
> These plugins change what *your* Discord looks like. What you hide, change or fake is never
> sent to Discord, and nobody else can see it.
> [A few features do use Discord's own requests](#what-reaches-discord).

## Plugins

| Plugin | What it does |
| --- | --- |
| **[Inspect&nbsp;Messages](https://github.com/reqonpublishes/vencord-custom-plugins/tree/main/plugins/inspectMessages)** | Change what a message says and when it was sent |
| **[Inspect&nbsp;Profiles](https://github.com/reqonpublishes/vencord-custom-plugins/tree/main/plugins/inspectProfiles)** | Change how a profile looks, or steal someone's |
| **[Hide&nbsp;Messages](https://github.com/reqonpublishes/vencord-custom-plugins/tree/main/plugins/hideMessages)** | Hide messages, whole chats and words |
| **[Hide&nbsp;DMs](https://github.com/reqonpublishes/vencord-custom-plugins/tree/main/plugins/hideDMs)** | Hide DMs from your DM list |
| **[Hide&nbsp;Friends](https://github.com/reqonpublishes/vencord-custom-plugins/tree/main/plugins/hideFriends)** | Hide friends and friend requests |
| **[Hide&nbsp;Servers](https://github.com/reqonpublishes/vencord-custom-plugins/tree/main/plugins/hideServers)** | Hide servers and channels |
| **[Hide&nbsp;Call](https://github.com/reqonpublishes/vencord-custom-plugins/tree/main/plugins/hideCall)** | Hide the call you are in |
| **[Fake&nbsp;Messages](https://github.com/reqonpublishes/vencord-custom-plugins/tree/main/plugins/fakeMessages)** | Add messages nobody sent |
| **[Fake&nbsp;Friends](https://github.com/reqonpublishes/vencord-custom-plugins/tree/main/plugins/fakeFriends)** | Add fake friends, requests and blocks |
| **[Fake&nbsp;Calls](https://github.com/reqonpublishes/vencord-custom-plugins/tree/main/plugins/fakeCalls)** | Add calls to a DM |
| **[Fake&nbsp;Time](https://github.com/reqonpublishes/vencord-custom-plugins/tree/main/plugins/fakeTime)** | Move a chat, or part of one, to another time |
| **[Fake&nbsp;Notifications](https://github.com/reqonpublishes/vencord-custom-plugins/tree/main/plugins/fakeNotifications)** | Set the numbers on your request badges |
| **[Fake&nbsp;Mod](https://github.com/reqonpublishes/vencord-custom-plugins/tree/main/plugins/fakeMod)** | Moderator options that only look real |
| **[Plugin&nbsp;Hub](https://github.com/reqonpublishes/vencord-custom-plugins/tree/main/plugins/pluginHub)** | All plugins in one place, and Screen Share Protection |
| **[Bookmarks](https://github.com/reqonpublishes/vencord-custom-plugins/tree/main/plugins/bookmarks)** | Save people and find them again on the Friends page |
| **[Quiet&nbsp;DMs](https://github.com/reqonpublishes/vencord-custom-plugins/tree/main/plugins/quietDMs)** | Open DMs from the Friends page without leaving it |
| **[Call&nbsp;Length](https://github.com/reqonpublishes/vencord-custom-plugins/tree/main/plugins/callLength)** | Shows how long a call has been going, also after a restart |
| **[Quick&nbsp;Restart](https://github.com/reqonpublishes/vencord-custom-plugins/tree/main/plugins/quickRestart)** | Ctrl+R restarts Discord about five times faster |
| **[Performance](https://github.com/reqonpublishes/vencord-custom-plugins/tree/main/plugins/performance)** | Keeps chats loading past blocked messages |
| **[Sync](https://github.com/reqonpublishes/vencord-custom-plugins/tree/main/plugins/cloudSync)** | Sync these plugins with your phone |

Click a plugin for how to use it.

## Install — Windows

**1.** Open **[install.bat](https://github.com/reqonpublishes/vencord-custom-plugins/blob/stable/install.bat)**
and click the download button — the **⤓** at the top right of the file.

**2.** Double-click the downloaded file.

**3.** Follow the prompts. When it finishes, open Discord. Every plugin is already enabled, and
**Settings → Reqord Settings** has all of them in one place. Inspect, Hide and the
tools start on. **The Fake plugins start off**: switch on the ones you want there, with no reload.

Buttons above a message show while you hold <kbd>Ctrl</kbd>. Change that under **Reqord Settings →
Settings**.

If you had these plugins before, the ones you had off stay off. Turn on **PluginHub** in
**Settings → Vencord → Plugins** to get that page.

That's it.

<details>
<summary><b>What is it actually doing?</b></summary>

In order, it:

1. installs Node.js and Git, if you don't already have them
2. downloads Vencord to `C:\Users\you\Vencord`
3. downloads these plugins to `C:\Users\you\vc-plugins`
4. builds Vencord with the plugins compiled in
5. points Discord at that build

Nothing outside those two folders is changed, and it's plain Windows commands you could
type yourself — [read it here](https://github.com/reqonpublishes/vencord-custom-plugins/blob/stable/install.bat)
before running it.

</details>

Two things that look alarming but are normal:

- **"The publisher could not be verified"** when you open it. Windows says that about every
  script downloaded from the internet. Click **Run**.
- **It asks you to close the window and run it again.** Only on the very first run, if it had
  to install Node and Git — Windows only gives new programs to new windows.

> [!IMPORTANT]
> When it asks, quit Discord *properly* — right-click its icon in the system tray, down by
> the clock, and choose **Quit Discord**. Closing the window leaves it running.

## Install — macOS and Linux

<details>
<summary><b>Terminal commands</b></summary>

Node 22+ and Git first:

```sh
brew install node git                     # macOS
sudo apt install -y nodejs git            # Debian / Ubuntu
sudo dnf install -y nodejs git            # Fedora
sudo pacman -S --needed nodejs npm git    # Arch
```

On Debian and Ubuntu the packaged Node is usually older than 22 — if `node -v` disagrees,
use [NodeSource](https://github.com/nodesource/distributions).

Then:

```sh
corepack enable
git clone https://github.com/Vendicated/Vencord ~/Vencord
git clone --branch stable https://github.com/reqonpublishes/vencord-custom-plugins ~/vc-plugins
node ~/vc-plugins/tools/install.mjs
cd ~/Vencord && pnpm inject
```

</details>

<details>
<summary><b>Windows, by hand</b></summary>

If you'd rather not run a script. In PowerShell:

```powershell
winget install -e --id OpenJS.NodeJS.LTS
winget install -e --id Git.Git
```

Close PowerShell, open it again, then:

```powershell
corepack enable
git clone https://github.com/Vendicated/Vencord "$HOME\Vencord"
git clone --branch stable https://github.com/reqonpublishes/vencord-custom-plugins "$HOME\vc-plugins"
node "$HOME\vc-plugins\tools\install.mjs"
cd "$HOME\Vencord"
```

Quit Discord from the system tray, then `pnpm inject`.

</details>

> [!NOTE]
> On Vesktop, or Discord in a browser, the last step differs — run `install.bat --no-inject`
> and see [Vencord's docs](https://docs.vencord.dev/installing/custom-plugins/).

## Update

Run `install.bat` again, or this, which does the same without the questions:

```powershell
node "$HOME\vc-plugins\tools\update.mjs"
```

On macOS and Linux it is `node ~/vc-plugins/tools/update.mjs`.

To have Windows do it once a day, add `--on` to the end. `--off` stops it again.

Updates come from the `stable` branch. A change only gets there once it passes every check, so
one that is broken never reaches you.

Update this way rather than with Vencord's own updater. Every day, the newest Vencord is
checked against these plugins and Discord, and it is only used here once everything works. Your
other plugins in `src/userplugins` are left alone. If you have changed Vencord itself, the
update stops and says so rather than losing your changes.

Then reload Discord with <kbd>Ctrl</kbd>+<kbd>R</kbd>.

## Uninstall

Delete the plugin folders from `src/userplugins` and run `pnpm build` again. To remove
Vencord itself, run `pnpm uninject` from the `Vencord` folder.

## What reaches Discord

Nothing you hide, change or fake does. Fake messages and calls are also checked for on every
request Discord's app makes: reacting to one, pinning it, deleting it or reading past it never
sends its ID. If that check cannot be put in place, they are not shown.

Some features need something from Discord, and ask for it the way its app does:

| When | What is asked for |
| --- | --- |
| A chat's loading is stuck on blocked messages (Performance) | The next older messages, as if you had scrolled |
| You steal a profile, or Discord starts while you wear one | That profile and its recent activity |
| You open Collectibles in Inspect Profiles | The shop and its pictures |
| You press Message (Quiet DMs) | To open that DM |
| You add someone to Fake Friends by user ID | Who that ID belongs to, also when Discord starts |
| You restart with Quick Restart | A new connection, as on launch |

[Sync](plugins/cloudSync) does not use Discord. When you press its buttons, it sends what
you chose to sync to its own server, under your code.

## If something goes wrong

| Problem | Fix |
| --- | --- |
| `git`, `node` or `pnpm` not recognised | Close the window and run `install.bat` again |
| It says Discord is running | Quit it from the system tray, not just the window |
| Plugins don't show up in Discord | Run `install.bat` again, then reload Discord |
| It says Vencord has changes of your own | Undo or commit them in the `Vencord` folder, then update again |
| Build fails with "could not resolve" | Only plugin *folders* may sit in `src/userplugins` — remove any loose files |
| "name too long" during install | Your Vencord folder is nested too deep — keep it at `C:\Users\you\Vencord` |

---

Using any client mod is against Discord's Terms of Service. Vencord is very widely used and
bans for it are effectively unheard of, but it's your account — decide for yourself.

[GPL-3.0-or-later](LICENSE), same as Vencord.
