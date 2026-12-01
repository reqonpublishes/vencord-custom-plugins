// Puts the plugins into a Vencord folder and builds it. install.bat and update.mjs run this.
//
// Vencord is put at the version in vencord-version.txt, the newest one these plugins have
// been tested with. Only folders that came from here are ever replaced or removed: any other
// plugin in src/userplugins is left alone, and so are changes of your own to Vencord.

import { execFileSync, spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const VENCORD = resolve(process.env.VENCORD_DIR || join(homedir(), "Vencord"));
const TARGET = join(VENCORD, "src", "userplugins");
const PATCH = join(HERE, "vencord-core", "faster-patcher.patch");

/** What was put in last time, so what has since been renamed or removed can be taken out */
const RECORD = join(VENCORD, ".vc-custom-plugins.json");

const FOLDER = /^[A-Za-z0-9_-]+$/;

function git(...args) {
    return execFileSync("git", ["-C", VENCORD, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
}

function works(...args) {
    try {
        git(...args);
        return true;
    } catch {
        return false;
    }
}

function pnpm(...args) {
    // pnpm is a .cmd on Windows, which only starts through a shell. Nothing here is typed in.
    const { status, error } = spawnSync(["pnpm", ...args].join(" "), { cwd: VENCORD, stdio: "inherit", shell: true });
    if (error || status !== 0) throw new Error(`pnpm ${args.join(" ")} failed`);
}

function readRecord() {
    try {
        const { folders } = JSON.parse(readFileSync(RECORD, "utf8"));
        return Array.isArray(folders) ? folders.filter(name => typeof name === "string" && FOLDER.test(name)) : [];
    } catch {
        return [];
    }
}

/** Put Vencord at the tested version, carrying our own patch across if it is in */
function moveVencord() {
    const wanted = readFileSync(join(HERE, "vencord-version.txt"), "utf8").trim();
    if (!/^[0-9a-f]{40}$/.test(wanted)) throw new Error("vencord-version.txt is not a commit");
    if (git("rev-parse", "HEAD") === wanted) return;

    if (!works("cat-file", "-e", `${wanted}^{commit}`)) git("fetch", "--depth", "1", "origin", wanted);

    // Our patch changes one of Vencord's files, which would stop Git from moving. It comes
    // out first and goes back after, even when the move fails.
    const patched = works("apply", "--reverse", "--check", PATCH);
    if (patched) git("apply", "--reverse", PATCH);

    try {
        const changed = git("status", "--porcelain", "--untracked-files=no");
        if (changed) throw new Error(`Vencord has changes of your own, so it was not updated:\n${changed}\nUndo or commit them in ${VENCORD}, then try again.`);

        git("checkout", "--quiet", "--detach", wanted);
    } finally {
        if (patched) {
            if (works("apply", "--check", PATCH)) git("apply", PATCH);
            else console.warn("  faster-patcher.patch does not fit this version of Vencord, so it was left out.");
        }
    }
}

function copyPlugins() {
    const from = join(HERE, "plugins");
    const folders = readdirSync(from, { withFileTypes: true }).filter(e => e.isDirectory() && FOLDER.test(e.name)).map(e => e.name);
    if (!folders.length) throw new Error("There are no plugins to install");

    const before = readRecord();
    mkdirSync(TARGET, { recursive: true });

    // Written down before anything is copied: if this stops half way, the next run still
    // knows every folder that came from here.
    writeFileSync(RECORD, JSON.stringify({ folders: [...new Set([...before, ...folders])] }));

    for (const name of new Set([...before, ...folders])) rmSync(join(TARGET, name), { recursive: true, force: true });
    for (const name of folders) cpSync(join(from, name), join(TARGET, name), { recursive: true });

    writeFileSync(RECORD, JSON.stringify({ folders }));
}

try {
    if (!existsSync(join(VENCORD, ".git"))) throw new Error(`There is no Vencord in ${VENCORD}`);

    moveVencord();
    copyPlugins();
    pnpm("install", "--frozen-lockfile");
    pnpm("build");
} catch (e) {
    console.error(`\n  ${e.stderr?.toString().trim() || e.message}`);
    process.exit(1);
}
