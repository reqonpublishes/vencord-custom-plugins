// Every plugin carries its own copy of the shared files. This checks they are all the same
// as the one in tools/gen, which regen.py copies from.

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const SHARED = ["ask.ts", "chats.css", "chats.tsx", "DateField.tsx", "files.css", "files.tsx", "friends.ts", "guard.ts", "known.ts", "menu.tsx", "placeIn.ts", "places.ts", "saved.ts", "say.ts", "searchWatch.ts", "snowflake.ts", "undo.ts"];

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

// The same in every plugin but for its own class prefix (vc-cfm-, vc-chm- ...), so compared
// with the prefix taken out. One plugin is the model; regen.py does not make these.
const PREFIXED = ["date.css", "ctrlGate.tsx"];
const unprefixed = text => text.replace(/vc-c[a-z]{1,3}(?=[-"])/g, "vc-x");

for (const name of PREFIXED) {
    const all = readdirSync(join(ROOT, "plugins")).filter(plugin => existsSync(join(ROOT, "plugins", plugin, name)));
    const model = all.length && unprefixed(read(join(ROOT, "plugins", all[0], name)));

    for (const plugin of all.slice(1)) {
        copies++;
        if (unprefixed(read(join(ROOT, "plugins", plugin, name))) === model) continue;

        different++;
        console.error(`plugins/${plugin}/${name} is not the same as plugins/${all[0]}/${name}, apart from its prefix`);
    }
}

if (different) console.error("\nChange the one in tools/gen, then run: python tools/gen/regen.py");
else console.log(`All ${copies} copies of the shared files match.`);

process.exitCode = different ? 1 : 0;
