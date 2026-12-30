# Checks

GitHub runs these on every push to `main` and once a day - see `.github/workflows/check.yml`.
What passes goes to the `stable` branch, which is where everybody updates from. To run them
yourself, set `VENCORD_DIR` to a Vencord folder where `pnpm install` has been run:

```powershell
$env:VENCORD_DIR = "$HOME\Vencord"
node --test --test-timeout=20000 (Get-ChildItem tools\check\*.test.mjs).FullName
node tools/check/patches.mjs "$env:TEMP\discord-scripts"
```

| Check | What it catches |
| --- | --- |
| `plugins.test.mjs` | Saved data being lost, and a sync erasing things. |
| `dms.test.mjs`, `servers.test.mjs`, `friends.test.mjs`, `messages.test.mjs` | Something hidden showing up, something not hidden going missing, Show Hidden not showing everything, and the buttons on fake friends reaching Discord. |
| `fakes.test.mjs` | Fake messages, fake calls, moved times and changed messages: in the wrong place, gone after a restart, or reaching Discord. |
| `shared.test.mjs` | The parts every plugin uses: changing what Discord is told and giving it back. |
| `patches.mjs` | A patch that no longer fits Discord, and a Discord change that would get round what keeps fakes from reaching it. Also anything the plugins ask of Discord that is no longer there, and the controls and icons of Discord's they are drawn with. |
| `live/` | What the others cannot see: whether it is right on screen, in the real app. Not run by GitHub. |

`patches.mjs` downloads Discord's public scripts (about 180 MB the first time, after that only
what changed) and searches them as text. None of it is run, and no account is used. It checks
the stable version; set `DISCORD_URL` to `https://ptb.discord.com` or
`https://canary.discord.com` for the others. One marked `extra` is a patch the plugin does without,
so it does not fail the check.

The tests run the plugins' own code with stand-ins for Vencord and Discord. They do not show
that something looks right in Discord. For that there is `live/`.

## In the real app

`live/` opens the real Discord app in a hidden Edge or Chrome, signed in to a made-up account on a
made-up server on this PC. It clicks through it like a person would and looks at what is on screen.
Nothing is sent to Discord, and no real account is used.

It needs the plugins built into the browser version of Vencord first, so copy them into
`src/userplugins` there, then:

```powershell
pnpm --dir $env:VENCORD_DIR buildWeb
$env:DISCORD_SCRIPTS = "$env:TEMP\discord-scripts"
node --test --test-concurrency=1 (Get-ChildItem tools\check\live\*.test.mjs).FullName
```

This takes about six minutes. When a test fails, a picture of the screen is kept in
`%TEMP%\vencord-live-tests`.
