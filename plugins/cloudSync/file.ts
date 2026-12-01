/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { del, entries, setMany } from "@api/DataStore";
import { exportSettings, importSettings } from "@api/SettingsSync/offline";

import { recordOf } from "./shelf";

/**
 * Everything in one file: Vencord's settings and what these plugins hold.
 *
 * For moving to another Discord or another computer. The cloud has room for lists, not for
 * the pictures Inspect Profiles keeps, so those only travel this way.
 */

const VERSION = 1;

/** What these plugins keep. Not lists that are only a cache, nor what the last sync remembers */
const OURS = /^(Bookmarks|FakeCalls|FakeFriends|FakeMessages|FakeTime|HideDMs|HideFriends|HideMessages|HideServers|InspectMessages|InspectProfiles)_/;
const CACHES = ["HideMessages_Previews", "InspectProfiles_ShopList"];

const isOurs = (key: unknown): key is string => typeof key === "string" && OURS.test(key) && !CACHES.includes(key);

/** Cloud Sync's own settings that belong to this copy of Discord. The code works like a password */
const STAYS = ["link", "lastSync", "lastUp", "lastDown"];

/** Marks something JSON has no way to write */
const KIND = "__vcKind";

async function pack(value: any): Promise<any> {
    if (value instanceof Blob) {
        const bytes = new Uint8Array(await value.arrayBuffer());
        let text = "";
        for (let at = 0; at < bytes.length; at += 0x8000) text += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
        return { [KIND]: "blob", type: value.type, data: btoa(text) };
    }
    if (value instanceof Map) return { [KIND]: "map", data: await pack([...value]) };
    if (value instanceof Set) return { [KIND]: "set", data: await pack([...value]) };
    if (Array.isArray(value)) return Promise.all(value.map(pack));
    if (!value || typeof value !== "object") return value;

    return Object.fromEntries(await Promise.all(Object.entries(value).map(async ([name, one]) => [name, await pack(one)])));
}

function unpack(value: any): any {
    if (Array.isArray(value)) return value.map(unpack);
    if (!value || typeof value !== "object") return value;

    switch (value[KIND]) {
        case "blob": return new Blob([Uint8Array.from(atob(value.data), one => one.charCodeAt(0))], { type: value.type });
        case "map": return new Map(unpack(value.data));
        case "set": return new Set(unpack(value.data));
    }
    return Object.fromEntries(Object.entries(value).map(([name, one]) => [name, unpack(one)]));
}

export async function makeFile(): Promise<string> {
    const { settings, quickCss } = JSON.parse(await exportSettings({ minify: true }));
    delete settings.cloud;
    for (const name of STAYS) delete settings.plugins?.CloudSync?.[name];

    const data: Record<string, any> = {};
    for (const [key, value] of await entries()) {
        if (isOurs(key)) data[key] = await pack(value);
    }

    return JSON.stringify({ customPlugins: VERSION, settings, quickCss, data });
}

/**
 * Make this Discord match a file. Everything is checked before any of it is saved, and what
 * the plugins hold is saved all at once or not at all.
 *
 * Discord has to restart straight after. Until it does, a plugin still has its old list, and
 * would save that over the new one.
 */
export async function useFile(text: string) {
    let file: any;
    try {
        file = JSON.parse(text);
    } catch {
        throw new Error("That file could not be read");
    }

    if (file?.customPlugins > VERSION) throw new Error("That file is from a newer version. Update first.");
    const settings = recordOf(file?.settings);
    const held = recordOf(file?.data);
    if (file?.customPlugins !== VERSION || !settings || !recordOf(settings.plugins) || !held || typeof file.quickCss !== "string") {
        throw new Error("That file was not made with Save to File");
    }

    let data: [string, any][];
    try {
        data = Object.entries(held).filter(([key]) => isOurs(key)).map(([key, value]) => [key, unpack(value)]);
    } catch {
        throw new Error("Part of that file is damaged, so nothing was changed");
    }

    const now = JSON.parse(await exportSettings({ minify: true })).settings;
    const here = now.plugins?.CloudSync ?? {};
    const sync: Record<string, any> = { ...settings.plugins.CloudSync };
    for (const name of STAYS) {
        delete sync[name];
        if (here[name] !== undefined) sync[name] = here[name];
    }
    const next: Record<string, any> = { ...settings, plugins: { ...settings.plugins, CloudSync: sync } };
    delete next.cloud;
    if (now.cloud) next.cloud = now.cloud;

    // Forgotten before anything changes. Next to an older list, it would make the next sync
    // take everything added since for something taken off, and take it off the cloud too.
    await del("CloudSync_Base");
    // This checks the settings for itself, and throws before saving any of them
    await importSettings(JSON.stringify({ settings: next, quickCss: file.quickCss }));
    if (data.length) await setMany(data);
}
