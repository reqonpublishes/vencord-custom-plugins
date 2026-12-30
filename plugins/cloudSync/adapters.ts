/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { get, set, update } from "@api/DataStore";

import { recordOf } from "./shelf";

/**
 * What each plugin keeps, translated to and from the shape the shelf holds.
 *
 * The plugins are not touched directly. Each one stores its state under its own key, and
 * this reads and writes those keys - so a plugin needs to know nothing about syncing, and
 * adding one here is an adapter rather than a change to it.
 *
 * The shelf's shape is the phone's, because the phone's is the plainer of the two: records
 * keyed by id rather than the flat arrays this client unpacks into Maps at startup. Keeping
 * the simpler one in the middle means the translation lives here, once, instead of being
 * half-done on both sides.
 */

/** A hidden span, by its two ends. */
type Range = [from: string, to: string];

interface DesktopHides {
    /** "channelId:messageId" */
    messages: string[];
    ranges: [string, Range[]][];
    channels: [string, string][];
    /** absent until words are first used on this computer or come from the phone */
    keywords?: [string, string[]][];
    globalWords?: string[];
    allowedChats?: string[];
    /** "<channel id or *>|<word>" -> [from, to] in ms. The phone keeps this without using it. */
    wordTimes?: [string, [number | null, number | null]][];
    /** chats left out of search. PC only: the phone keeps it without using it. */
    searchOff?: string[];
}

export interface Adapter {
    /** the plugin whose data this is, so it can be restarted after a fetch */
    plugin: string;
    /** what it is called on the shelf, shared with the phone */
    shelfKey: string;
    /** its switch under What to sync, when that is not the shelf key - two plugins can share a record */
    option?: string;
    /** for the settings page */
    label: string;
    /** the parts of a shared record that are this plugin's, when not all of it is */
    fields?: string[];
    /** read this client's storage into the shelf's shape, or null when there is nothing */
    read(): Promise<Record<string, any> | null>;
    /**
     * Write the shelf's shape into this client's storage.
     *
     * `held` is whatever is already on the shelf for this plugin, so anything this client
     * has no concept of - words the phone hides everywhere, say - survives the round trip
     * instead of being dropped by the side that cannot show it.
     *
     * Only what is there is replaced. Something missing is something nobody has sent - the
     * other device has that plugin off, say - which is not the same as an empty list, and is
     * no reason to lose the one here. Says whether there was anything to write.
     */
    write(held: Record<string, any>): Promise<boolean>;
}

/** The entries of a record that are lists. Anything else would trip up whoever reads it */
const lists = (value: Record<string, any>): [string, any[]][] => Object.entries(value).filter(([, list]) => Array.isArray(list));

const HIDES_KEY = "HideMessages_Hidden";
const EDITS_KEY = "InspectMessages_Edits";
const FAKES_KEY = "FakeMessages_Added";
const DMS_KEY = "HideDMs_Hidden";

/** Group the flat "channel:message" list into the records the shelf holds. */
function groupHidden(flat: string[]): Record<string, string[]> {
    const out: Record<string, string[]> = {};

    for (const key of flat ?? []) {
        const at = key.indexOf(":");
        if (at === -1) continue;

        const channelId = key.slice(0, at);
        (out[channelId] ??= []).push(key.slice(at + 1));
    }

    return out;
}

const hideMessages: Adapter = {
    plugin: "HideMessages",
    shelfKey: "hideMessages",
    label: "Hide Messages",

    async read() {
        const stored = await get<DesktopHides>(HIDES_KEY);
        if (!stored) return null;

        return {
            messages: groupHidden(stored.messages ?? []),
            ranges: Object.fromEntries(stored.ranges ?? []),
            channels: Object.fromEntries(stored.channels ?? []),
            // Only once this computer keeps words. Before that, leaving them out is what lets
            // the phone's words survive a send from here.
            ...(stored.keywords || stored.globalWords || stored.allowedChats) && {
                keywords: Object.fromEntries(stored.keywords ?? []),
                globalWords: stored.globalWords ?? [],
                allowedChats: Object.fromEntries((stored.allowedChats ?? []).map(id => [id, true])),
                wordTimes: Object.fromEntries(stored.wordTimes ?? [])
            },
            searchOff: stored.searchOff ?? []
        };
    },

    async write(held) {
        const next: Partial<DesktopHides> = {};

        const messages = recordOf(held.messages);
        if (messages) next.messages = lists(messages).flatMap(([channelId, ids]) => ids.map(id => channelId + ":" + id));

        const ranges = recordOf(held.ranges);
        if (ranges) next.ranges = lists(ranges);

        // The phone keeps a cutoff per channel, which is what this client keeps too.
        const channels = recordOf(held.channels);
        if (channels) next.channels = Object.entries(channels).map(([id, cutoff]) => [id, String(cutoff)]);

        // the phone's words: for one chat, for every chat, and the chats let through
        const keywords = recordOf(held.keywords);
        if (keywords) next.keywords = lists(keywords);
        if (Array.isArray(held.globalWords)) next.globalWords = held.globalWords;

        const allowedChats = recordOf(held.allowedChats);
        if (allowedChats) next.allowedChats = Object.entries(allowedChats).filter(([, on]) => on).map(([id]) => id);

        const wordTimes = recordOf(held.wordTimes);
        if (wordTimes) next.wordTimes = lists(wordTimes) as DesktopHides["wordTimes"];
        if (Array.isArray(held.searchOff)) next.searchOff = held.searchOff;

        if (!Object.keys(next).length) return false;

        await update<DesktopHides>(HIDES_KEY, stored => ({ messages: [], ranges: [], channels: [], ...stored, ...next }));
        return true;
    }
};

const inspectMessages: Adapter = {
    plugin: "InspectMessages",
    shelfKey: "inspectMessages",
    label: "Inspect Messages",

    async read() {
        const stored = await get<Map<string, any> | Record<string, any>>(EDITS_KEY);
        if (!stored) return null;

        const edits = stored instanceof Map ? Object.fromEntries(stored) : stored;
        return { edits };
    },

    async write(held) {
        const edits = recordOf(held.edits);
        if (!edits) return false;

        // A Map, because that is what this plugin reads back and what it keeps in memory.
        await set(EDITS_KEY, new Map(Object.entries(edits)));
        return true;
    }
};

const fakeMessages: Adapter = {
    plugin: "FakeMessages",
    shelfKey: "fakeMessages",
    label: "Fake Messages",

    async read() {
        const stored = await get<[string, any[]][] | Record<string, any[]>>(FAKES_KEY);
        if (!stored) return null;

        return { messages: Array.isArray(stored) ? Object.fromEntries(stored) : stored };
    },

    async write(held) {
        const messages = recordOf(held.messages);
        if (!messages) return false;

        // Stored as pairs, which is what this client reads back into a Map on the way up.
        await set(FAKES_KEY, lists(messages));
        return true;
    }
};

const hideDMs: Adapter = {
    plugin: "HideDMs",
    shelfKey: "hideDMs",
    label: "Hide DMs",

    async read() {
        const stored = await get<[string, string][] | Record<string, string>>(DMS_KEY);
        if (!stored) return null;

        return { chats: Array.isArray(stored) ? Object.fromEntries(stored) : stored };
    },

    async write(held) {
        const chats = recordOf(held.chats);
        if (!chats) return false;

        await set(DMS_KEY, Object.entries(chats));
        return true;
    }
};

/**
 * The phone keeps hidden and faked friends in one record, and so does the shelf. Here they are
 * two plugins - Hide Friends and Fake Friends - each with the parts of that record it owns.
 * The phone keeps more parts than either.
 */
const HIDE_FRIEND_KEYS = ["hidden", "hiddenWas", "dismissed"];
const FAKE_FRIEND_KEYS = ["blocked", "blockedWas", "pending", "incoming", "friended"];

const friendParts = (plugin: string, key: string, option: string, label: string, fields: string[]): Adapter => ({
    plugin,
    shelfKey: "hideFriends",
    option,
    label,
    fields,

    async read() {
        // Fakes were kept with Hide Friends before the split, until Fake Friends first starts
        const stored = await get<Record<string, any>>(key) ?? (key === "FakeFriends_State" ? await get<Record<string, any>>("HideFriends_State") : null);
        if (!stored) return null;

        return Object.fromEntries(fields.map(field => [field, stored[field] ?? {}]));
    },

    async write(held) {
        const next = Object.fromEntries(fields.map(field => [field, recordOf(held[field])]).filter(([, value]) => value));
        if (!Object.keys(next).length) return false;

        // Until the split's move has happened, the fakes not being replaced here are still
        // with Hide Friends - and once this key exists, that move takes it that it is done.
        const old = key === "FakeFriends_State" ? await get<Record<string, any>>("HideFriends_State") : null;
        const before = Object.fromEntries(fields.filter(field => old?.[field]).map(field => [field, old![field]]));

        // Anything else already there is left for whoever owns it
        await update<Record<string, any>>(key, stored => ({ ...stored ?? before, ...next }));
        return true;
    }
});

const hideFriends = friendParts("HideFriends", "HideFriends_State", "hideFriends", "Hide Friends", HIDE_FRIEND_KEYS);
const fakeFriends = friendParts("FakeFriends", "FakeFriends_State", "fakeFriends", "Fake Friends", FAKE_FRIEND_KEYS);

const hideServers: Adapter = {
    plugin: "HideServers",
    shelfKey: "hideServers",
    label: "Hide Servers",

    async read() {
        const stored = await get<[string, string][] | Record<string, string>>("HideServers_Hidden");
        if (!stored) return null;

        return { hidden: Array.isArray(stored) ? Object.fromEntries(stored) : stored };
    },

    async write(held) {
        const hidden = recordOf(held.hidden);
        if (!hidden) return false;

        await set("HideServers_Hidden", Object.entries(hidden));
        return true;
    }
};

const fakeCalls: Adapter = {
    plugin: "FakeCalls",
    shelfKey: "fakeCalls",
    label: "Fake Calls",

    async read() {
        const stored = await get<[string, any[]][] | Record<string, any[]>>("FakeCalls_Added");
        if (!stored) return null;

        return { calls: Array.isArray(stored) ? Object.fromEntries(stored) : stored };
    },

    async write(held) {
        const calls = recordOf(held.calls);
        if (!calls) return false;

        await set("FakeCalls_Added", lists(calls));
        return true;
    }
};

/**
 * The badge numbers, which live in this plugin's settings rather than under a key of its own.
 *
 * What is shared is how far each badge is moved, not the number it shows. The two devices are
 * the same account, so the real count underneath is the same on both and the same distance
 * lands on the same number - and a request that really arrives moves both.
 */
const fakeNotifications: Adapter = {
    plugin: "FakeNotifications",
    shelfKey: "fakeNotifications",
    label: "Fake Notifications",

    async read() {
        const held: any = (window as any).Vencord?.Settings?.plugins?.FakeNotifications;
        if (!held) return null;

        return {
            friends: typeof held.friends === "number" ? held.friends : null,
            requests: typeof held.requests === "number" ? held.requests : null
        };
    },

    async write(held) {
        const mine: any = (window as any).Vencord?.Settings?.plugins?.FakeNotifications;
        if (!mine) return false;

        // null is a real answer here - the badge is not moved - but missing is not
        const given = ["friends", "requests"].filter(name => held[name] === null || typeof held[name] === "number");
        for (const name of given) mine[name] = held[name];
        return !!given.length;
    }
};

/** In the order of the right-click menus. Hide Friends goes before Fake Friends, which shares its record */
export const ADAPTERS: Adapter[] = [
    inspectMessages, hideMessages, hideDMs, hideFriends, hideServers, fakeMessages, fakeFriends, fakeCalls, fakeNotifications
];

/** How a part is told apart from the others, and the name of the setting it is synced by */
export const partOf = ({ option, shelfKey }: Adapter) => option ?? shelfKey;

/**
 * Lay what this client has over what the shelf holds, for one plugin.
 *
 * Replacing outright would mean a message unhidden here coming back on the next fetch, and
 * merging everything would mean it never going away - so the collections this client owns
 * are replaced, and each surviving entry keeps any field it does not understand. The phone
 * records who wrote a rewritten message; this client has no use for that and must still not
 * be the reason it is lost.
 */
export function overlay(held: Record<string, any>, ours: Record<string, any>): Record<string, any> {
    const out: Record<string, any> = { ...held };

    for (const [name, value] of Object.entries(ours)) {
        const before = held?.[name];

        if (!value || typeof value !== "object" || Array.isArray(value) || !before || typeof before !== "object") {
            out[name] = value;
            continue;
        }

        const merged: Record<string, any> = {};
        for (const [id, entry] of Object.entries(value)) {
            const was = (before as Record<string, any>)[id];

            merged[id] = (entry && typeof entry === "object" && !Array.isArray(entry)
                && was && typeof was === "object" && !Array.isArray(was))
                ? { ...was, ...entry }
                : entry;
        }

        out[name] = merged;
    }

    return out;
}
