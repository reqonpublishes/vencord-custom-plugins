// Every plugin carries its own copy of the shared files. This checks they are all the same
// as the one in tools/gen, which regen.py copies from.

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const SHARED = ["ask.ts", "files.css", "files.tsx", "friends.ts", "guard.ts", "known.ts", "menu.tsx", "placeIn.ts", "saved.ts", "say.ts", "searchWatch.ts", "undo.ts"];

const read = path => readFileSync(path, "utf8").replaceAll("\r\n", "\n");

let copies = 0;
let different = 0;

for (const name of SHARED) {
    const master = read(join(ROOT, "tools", "gen", name));

    for (const plugin of readdirSync(join(ROOT, "plugins"))) {
        const copy = join(ROOT, "plugins", plugin, name);
        if (!existsSync(copy)) continue;

        copies++;
        if (read(copy) === master) continue;

        different++;
        console.error(`plugins/${plugin}/${name} is not the same as tools/gen/${name}`);
    }
}

if (different) console.error("\nChange the one in tools/gen, then run: python tools/gen/regen.py");
else console.log(`All ${copies} copies of the shared files match.`);

process.exitCode = different ? 1 : 0;
