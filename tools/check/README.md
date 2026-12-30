# Checks

GitHub runs these on every push to `main` and once a day - see `.github/workflows/check.yml`.
What passes goes to the `stable` branch, which is where everybody updates from. To run them
yourself, set `VENCORD_DIR` to a Vencord folder where `pnpm install` has been run:

```powershell
$env:VENCORD_DIR = "$HOME\Vencord"
node tools/check/copies.mjs
node --test --test-timeout=20000 (Get-ChildItem tools\check\*.test.mjs).FullName
node tools/check/patches.mjs "$env:TEMP\discord-scripts"
```

| Check | What it catches |
| --- | --- |
| `copies.mjs` | A shared file changed in one plugin and not the others. Needs no Vencord. |
| `plugins.test.mjs` | Saved data being lost, a sync erasing things, and fake friend buttons reaching Discord. |
| `dms.test.mjs`, `servers.test.mjs` | Something hidden showing up, something not hidden going missing, and Show Hidden not showing everything. |
| `shared.test.mjs` | The parts every plugin uses: changing what Discord is told and giving it back. |
| `patches.mjs` | A patch that no longer fits Discord, and a Discord change that would get round what keeps fakes from reaching it. Also anything the plugins ask of Discord that is no longer there. |

`patches.mjs` downloads Discord's public scripts (about 180 MB the first time, after that only
what changed) and searches them as text. None of it is run, and no account is used. It checks
the stable version; set `DISCORD_URL` to `https://ptb.discord.com` or
`https://canary.discord.com` for the others.

The tests run the plugins' own code with stand-ins for Vencord and Discord. They do not show
that something looks right in Discord.
