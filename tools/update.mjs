// Gets the newest plugins that passed every check, and rebuilds if there is anything new.
//
//   node tools/update.mjs          update now
//   node tools/update.mjs --on     update by itself once a day (Windows)
//   node tools/update.mjs --off    stop doing that
//
// An update shows the next time Discord is reloaded. Discord is never closed or restarted.

import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const TASK = "Vencord Custom Plugins update";

/** The commit that was last built, inside .git so it is never part of the plugins */
const BUILT = join(HERE, ".git", "vc-built");

const git = (...args) => execFileSync("git", ["-C", HERE, ...args], { encoding: "utf8" }).trim();

function schedule(on) {
    if (process.platform !== "win32") throw new Error("Updating by itself is only set up on Windows. Elsewhere, run this from cron.");

    // Names and paths go in as variables, so nothing in them can be read as a command
    const script = on
        ? `$ErrorActionPreference = 'Stop'
$action = New-ScheduledTaskAction -Execute 'conhost.exe' -Argument ('--headless "' + $env:VC_NODE + '" "' + $env:VC_SCRIPT + '"')
$trigger = New-ScheduledTaskTrigger -Daily -At '12:00'
$options = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -RunOnlyIfNetworkAvailable -ExecutionTimeLimit (New-TimeSpan -Minutes 30)
Register-ScheduledTask -TaskName $env:VC_TASK -Action $action -Trigger $trigger -Settings $options -Force | Out-Null`
        : `$ErrorActionPreference = 'Stop'
if (Get-ScheduledTask -TaskName $env:VC_TASK -ErrorAction SilentlyContinue) { Unregister-ScheduledTask -TaskName $env:VC_TASK -Confirm:$false }`;

    execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script], {
        stdio: "inherit",
        env: { ...process.env, VC_TASK: TASK, VC_NODE: process.execPath, VC_SCRIPT: fileURLToPath(import.meta.url) }
    });
    console.log(on ? "Updates will be installed once a day." : "Updates will no longer be installed by themselves.");
}

function built() {
    try {
        return readFileSync(BUILT, "utf8").trim();
    } catch {
        return "";
    }
}

function update() {
    // Only ever forwards. A folder that is already past stable, from when updates came from
    // main, is left where it is until stable has caught up.
    git("fetch", "--quiet", "origin", "+refs/heads/stable:refs/remotes/origin/stable");
    git("merge", "--ff-only", "--quiet", "refs/remotes/origin/stable");

    const now = git("rev-parse", "HEAD");
    if (built() === now) return console.log("Already up to date.");

    // A new process, so it is the install script that was just fetched that runs. Forgotten
    // first, so one that fails is tried again next time.
    rmSync(BUILT, { force: true });
    const { status } = spawnSync(process.execPath, [join(HERE, "tools", "install.mjs")], { stdio: "inherit" });
    if (status !== 0) throw new Error("The update could not be built. It will be tried again next time.");

    writeFileSync(BUILT, now);
    console.log("Updated. Reload Discord with Ctrl+R to use it.");
}

try {
    if (process.argv.includes("--on")) schedule(true);
    else if (process.argv.includes("--off")) schedule(false);
    else update();
} catch (e) {
    console.error(e.message);
    process.exit(1);
}
