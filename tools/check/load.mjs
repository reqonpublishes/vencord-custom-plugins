// Runs a plugin's own code outside Discord: its files are the real ones, and everything it
// imports from Vencord or Discord is a stand-in. Used by the tests and the patch check.

import { readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
export const PLUGINS = join(ROOT, "plugins");

if (!process.env.VENCORD_DIR) {
    console.error("Set VENCORD_DIR to a Vencord folder that pnpm install has been run in.");
    process.exit(2);
}
export const VENCORD = resolve(process.env.VENCORD_DIR);

/** Something from Vencord's own node_modules, so there is nothing more to install here */
export const fromVencord = createRequire(pathToFileURL(join(VENCORD, "package.json")));
const esbuild = fromVencord("esbuild");

/** Every plugin. A folder starting with _ holds what they share, and is not one */
export const pluginFolders = () => readdirSync(PLUGINS, { withFileTypes: true })
    .filter(e => e.isDirectory() && !e.name.startsWith("_"))
    .map(e => e.name)
    .sort();

// Every name imported anywhere. esbuild copies a module's names when it loads it, so a
// stand-in has to be able to list them.
const names = new Set(["default"]);
for (const file of readdirSync(PLUGINS, { recursive: true })) {
    if (!/\.tsx?$/.test(file)) continue;

    for (const [, list] of readFileSync(join(PLUGINS, file), "utf8").matchAll(/import\s+(?:\w+\s*,\s*)?\{([^}]*)\}\s*from/g)) {
        for (const one of list.split(",")) {
            const name = one.trim().replace(/^type\s+/, "").split(/\s+as\s+/)[0];
            if (name) names.add(name);
        }
    }
}

/** Stands in for anything: can be called, built, read from and looped over */
const anything = new Proxy(function () { }, {
    get(_, key) {
        if (key === "then") return undefined;
        if (key === Symbol.toPrimitive) return () => "";
        if (key === Symbol.iterator) return function* () { };
        return anything;
    },
    set: () => true,
    apply: () => anything,
    construct: () => anything
});

const standIn = given => new Proxy({}, {
    get: (_, key) => key === "__esModule" ? true : given && key in given ? given[key] : anything,
    ownKeys: () => [...names],
    getOwnPropertyDescriptor: () => ({ enumerable: true, configurable: true })
});

/** What a page keeps until it is closed */
function storage() {
    const kept = new Map();
    return {
        getItem: key => kept.get(key) ?? null,
        setItem: (key, value) => void kept.set(key, String(value)),
        removeItem: key => void kept.delete(key)
    };
}

class Logger {
    error() { }
    warn() { }
    info() { }
}

/**
 * Load one file of a plugin, fresh: nothing is shared with an earlier load.
 *
 * `modules` gives the parts of Vencord a test cares about, by import path; `globals` the
 * same for things on the window.
 */
export const loadPlugin = (file, given) => load({ entryPoints: [join(PLUGINS, file)] }, given);

/** The same for several at once, sharing what is in plugins/_shared the way they do in Discord */
export async function loadTogether(files, given) {
    const contents = files.map((file, i) => `export * as file${i} from "./${file}";`).join("\n");
    const all = await load({ stdin: { contents, resolveDir: PLUGINS } }, given);
    return files.map((_, i) => all[`file${i}`]);
}

async function load(entry, { modules = {}, globals = {} } = {}) {
    const built = await esbuild.build({
        ...entry,
        bundle: true,
        write: false,
        format: "cjs",
        platform: "node",
        target: "esnext",
        logLevel: "silent",
        jsx: "transform",
        jsxFactory: "createElement",
        jsxFragment: "Fragment",
        tsconfigRaw: "{}",
        loader: { ".css": "empty" },
        plugins: [{
            name: "outside",
            setup: build => build.onResolve({ filter: /^[^./]/ }, args => args.kind === "entry-point" ? null : { path: args.path, external: true })
        }]
    });

    const given = {
        "@utils/Logger": { Logger },
        "@utils/types": { default: plugin => plugin, StartAt: { Init: "Init", DOMContentLoaded: "DOMContentLoaded", WebpackReady: "WebpackReady" } },
        "@api/Settings": { definePluginSettings: () => ({ store: {}, use: () => ({}) }), Settings: { plugins: {} }, migratePluginSettings() { } },
        ...modules,
        "@webpack/common": { i18n: { intl: { currentLocale: "en-US" } }, ...modules["@webpack/common"] }
    };

    const page = { addEventListener() { }, removeEventListener() { }, sessionStorage: storage(), ...globals };
    const module = { exports: {} };
    const scope = {
        module,
        exports: module.exports,
        require: path => standIn(given[path]),
        window: page,
        document: anything,
        sessionStorage: page.sessionStorage,
        location: { pathname: "/channels/@me" },
        VencordNative: anything,
        IS_DEV: false,
        createElement: anything,
        Fragment: anything,
        ...globals
    };

    new Function(...Object.keys(scope), built.outputFiles[0].text)(...Object.values(scope));
    return module.exports;
}

/** Vencord's own way of reading a patch, so the check reads them exactly as Vencord does */
export async function vencordPatchTools() {
    const built = await esbuild.build({
        entryPoints: [join(VENCORD, "src/utils/patches.ts")],
        bundle: true,
        write: false,
        format: "cjs",
        platform: "node",
        logLevel: "silent"
    });

    const module = { exports: {} };
    new Function("module", "exports", "require", built.outputFiles[0].text)(module, module.exports, fromVencord);
    return module.exports;
}
