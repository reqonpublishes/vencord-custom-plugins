/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { get } from "@api/DataStore";
import { Logger } from "@utils/Logger";
import { MessageStore } from "@webpack/common";

import { saved } from "../_shared/saved";
import { touch as touchShown } from "../_shared/shown";
import { compareIds, idNow } from "../_shared/snowflake";
import { cleanRules, cleanWord, Rule, Span } from "./words";

/**
 * Everything you hid: single messages, stretches of them, whole chats, and words. Kept on disk.
 *
 * This only says what is hidden. What Discord shows because of it is up to shown.ts. Everything
 * that changes it hands back how to undo exactly that, whatever else was changed since.
 */

const logger = new Logger("HideMessages");

/** Two message ids, oldest first. It takes in both, and everything in between */
export type Range = [from: string, to: string];

/** What is hidden in one chat. Never changed in place, so an older one can be gone back to */
export interface Chat {
    /** One by one */
    messages: string[];
    /**
     * Stretches, oldest first, none reaching into the next. Ids sort by when a message was sent, so
     * these also take in messages that have not loaded yet.
     */
    ranges: Range[];
    /** The whole chat up to this id. Whatever was sent later shows */
    upTo: string | null;
    /** In there, but shown: made up since, or unhidden one by one */
    spared: string[];
    words: Rule[];
    /** Whether the words for every chat leave this one alone */
    allowed: boolean;
    /** Left out of search results. It shows as ever in the chat itself */
    offSearch: boolean;
}

interface All {
    chats: ReadonlyMap<string, Chat>;
    /** The words for every chat */
    words: Rule[];
}

const NOTHING: Chat = { messages: [], ranges: [], upTo: null, spared: [], words: [], allowed: false, offSearch: false };

let all: All = { chats: new Map(), words: [] };

const chatIn = (from: All, channelId: string) => from.chats.get(channelId) ?? NOTHING;

/** Whether an id is somewhere that is hidden as a whole */
const inWhole = ({ ranges, upTo }: Pick<Chat, "ranges" | "upTo">, id: string) =>
    (upTo !== null && compareIds(id, upTo) <= 0) || ranges.some(([from, to]) => compareIds(id, from) >= 0 && compareIds(id, to) <= 0);

// ---------------------------------------------------------------- what is hidden in a chat

/** What hides messages in one chat, ready to be asked about many of them */
export interface Hides {
    ids: Set<string>;
    ranges: Range[];
    upTo: string | null;
    spared: Set<string>;
    rules: Rule[];
}

let ready = new Map<string, Hides | null>();

/** Something else may be hidden, or in sight */
export function touch() {
    ready = new Map();
    touchShown();
}

function prepare(channelId: string): Hides | null {
    const { messages, ranges, upTo, spared, words, allowed } = chatIn(all, channelId);
    const rules = allowed ? words : [...all.words, ...words];
    if (!messages.length && !ranges.length && upTo === null && !rules.length) return null;

    return { ids: new Set(messages), ranges, upTo, spared: new Set(spared), rules };
}

/** What hides messages in this chat. Null when nothing does */
export function hidesIn(channelId: string): Hides | null {
    let hides = ready.get(channelId);
    if (hides === undefined) ready.set(channelId, hides = prepare(channelId));
    return hides;
}

/** Whether a message is hidden by its id. A word can still hide it when it is not */
export const hidesId = (hides: Hides, id: string) =>
    hides.ids.has(id) || (inWhole(hides, id) && !hides.spared.has(id));

// ---------------------------------------------------------------- changing it

const listeners = new Set<() => void>();

/** Told when something else is hidden. Hand back what this gives to stop */
export function onHides(run: () => void) {
    listeners.add(run);
    return () => void listeners.delete(run);
}

function tell() {
    touch();
    for (const run of [...listeners]) run();
}

/** What was done since the saved list was last asked for, to be done again to what that says */
let since: ((was: All) => All)[] = [];

const changedIn = (before: All, after: All) =>
    [...new Set([...before.chats.keys(), ...after.chats.keys()])].filter(id => before.chats.get(id) !== after.chats.get(id));

function put(was: All, channelId: string, change: (chat: Chat) => Partial<Chat>): All {
    const before = chatIn(was, channelId);
    const chat = { ...before, ...change(before) };
    // Only for as long as there is something to spare them from
    if (chat.spared.length) chat.spared = chat.spared.filter(id => inWhole(chat, id));

    const chats = new Map(was.chats);
    if (chat.messages.length || chat.ranges.length || chat.upTo !== null || chat.words.length || chat.allowed || chat.offSearch) chats.set(channelId, chat);
    else chats.delete(channelId);

    return { ...was, chats };
}

const ruleKey = ({ word, span }: Rule) => `${word}|${span?.[0] ?? ""}|${span?.[1] ?? ""}`;
const rangeKey = ([from, to]: Range) => `${from}-${to}`;

/** A list as it is now, without what one change did to it: that is how it was before and after */
function takenBack<T>(before: T[], after: T[], now: T[], key: (one: T) => string): T[] {
    if (now === after) return before;

    const [had, got, there] = [before, after, now].map(list => new Set(list.map(key)));
    return [
        ...now.filter(one => had.has(key(one)) || !got.has(key(one))),
        ...before.filter(one => !got.has(key(one)) && !there.has(key(one)))
    ];
}

function chatTakenBack(before: Chat, after: Chat, now: Chat): Chat {
    const one = <K extends "upTo" | "allowed" | "offSearch">(what: K) => now[what] === after[what] ? before[what] : now[what];
    const same = (id: string) => id;

    return {
        messages: takenBack(before.messages, after.messages, now.messages, same),
        ranges: merged(takenBack(before.ranges, after.ranges, now.ranges, rangeKey)),
        upTo: one("upTo"),
        spared: takenBack(before.spared, after.spared, now.spared, same),
        words: cleanRules(takenBack(before.words, after.words, now.words, ruleKey)),
        allowed: one("allowed"),
        offSearch: one("offSearch")
    };
}

/** A chat is left alone by the words for every chat, for as long as there are any */
const tidied = (now: All): All => now.words.length ? now : [...now.chats].filter(([, { allowed }]) => allowed)
    .reduce((was, [channelId]) => put(was, channelId, () => ({ allowed: false })), now);

function edit(change: (was: All) => All): () => void {
    const before = all;
    const after = all = tidied(change(before));
    if (!disk.isLoaded()) since.push(change);

    disk.save();
    previewsDisk.save();
    tell();

    return () => void edit(now => {
        const next = changedIn(before, after).reduce((was, id) => put(was, id, chat => chatTakenBack(chatIn(before, id), chatIn(after, id), chat)), now);
        return before.words === after.words ? next : { ...next, words: cleanRules(takenBack(before.words, after.words, now.words, ruleKey)) };
    });
}

const inChat = (channelId: string, change: (chat: Chat) => Partial<Chat>) => edit(was => put(was, channelId, change));

const added = (list: string[], ...ids: string[]) => [...new Set([...list, ...ids])];

/** Stretches oldest first, those that reach into each other made one */
function merged(ranges: Range[]): Range[] {
    const out: Range[] = [];

    for (const [from, to] of [...ranges].sort((a, b) => compareIds(a[0], b[0]))) {
        const last = out[out.length - 1];
        if (!last || compareIds(from, last[1]) > 0) out.push([from, to]);
        else if (compareIds(to, last[1]) > 0) out[out.length - 1] = [last[0], to];
    }

    return out;
}

export function hideMessage(message: any) {
    note(message);
    return inChat(message.channel_id, ({ messages }) => ({ messages: added(messages, message.id) }));
}

const withoutMessage = (chat: Chat, id: string) => ({
    messages: chat.messages.filter(one => one !== id),
    spared: inWhole(chat, id) ? added(chat.spared, id) : chat.spared
});

/** One message, whether it was hidden by itself or with others. A word in it still hides it */
export const showMessage = (channelId: string, id: string) => inChat(channelId, chat => withoutMessage(chat, id));

/** Everything between two messages and the two themselves, whichever was picked first */
export function hideRange(channelId: string, a: string, b: string) {
    const range: Range = compareIds(a, b) <= 0 ? [a, b] : [b, a];

    return inChat(channelId, ({ ranges, spared }) => ({
        ranges: merged([...ranges, range]),
        spared: spared.filter(id => !inWhole({ ranges: [range], upTo: null }, id))
    }));
}

/** A whole chat, up to this id. `later` are messages in it from after that which are to go as well */
export function hideUpTo(channelId: string, upTo: string, later: any[] = []) {
    for (const message of later) note(message);
    return inChat(channelId, ({ messages }) => ({ upTo, spared: [], messages: added(messages, ...later.map(({ id }) => id)) }));
}

/** Everything hidden in one chat, and its words. The ones for every chat still count there */
export const showChat = (channelId: string) => inChat(channelId, () => NOTHING);

/** Made up just now. Somewhere that is hidden as a whole it would never be seen otherwise */
export const spare = (channelId: string, id: string) => void inChat(channelId, ({ spared }) => ({ spared: added(spared, id) }));

export const setOffSearch = (channelId: string, offSearch: boolean) => inChat(channelId, () => ({ offSearch }));

/** Not set until words are used on this device, or come from the phone. See `current` below */
let wordsKnown = false;

/** The ones there were, when these are the same. Told apart from a change that way */
function newWords(was: Rule[], next: Rule[]) {
    const clean = cleanRules(next);
    return clean.map(ruleKey).join() === was.map(ruleKey).join() ? was : clean;
}

export interface Words {
    /** This chat's own */
    here: Rule[];
    /** The ones for every chat */
    everywhere: Rule[];
    /** Whether this chat is left alone by those */
    allowed: boolean;
}

export const wordsOf = (channelId: string): Words => {
    const { words, allowed } = chatIn(all, channelId);
    return { here: words, everywhere: all.words, allowed };
};

/** Set the words of one chat. The ones for every chat stay as they are unless they are given too */
export function setWords(channelId: string, { here, everywhere, allowed }: Partial<Words>) {
    wordsKnown = true;

    return edit(was => {
        const next = put(was, channelId, chat => ({ words: here ? newWords(chat.words, here) : chat.words, allowed: allowed ?? chat.allowed }));
        return everywhere ? { ...next, words: newWords(was.words, everywhere) } : next;
    });
}

// ---------------------------------------------------------------- the list of it

/** One thing you hid. Without a chat it is hidden in all of them */
export type Hidden = { channelId: string | null; } & (
    { kind: "message"; id: string; } |
    { kind: "range"; range: Range; } |
    /** The whole chat, up to this id */
    { kind: "chat"; upTo: string; } |
    { kind: "word"; rule: Rule; } |
    /** The chat, but only from search */
    { kind: "search"; }
);

/** Everything you hid, one by one */
export const everything = (): Hidden[] => [
    ...all.words.map((rule): Hidden => ({ kind: "word", channelId: null, rule })),
    ...[...all.chats].flatMap(([channelId, { messages, ranges, upTo, words, offSearch }]): Hidden[] => [
        ...upTo === null ? [] : [{ kind: "chat", channelId, upTo } as const],
        ...offSearch ? [{ kind: "search", channelId } as const] : [],
        ...words.map(rule => ({ kind: "word", channelId, rule }) as const),
        ...ranges.map(range => ({ kind: "range", channelId, range }) as const),
        ...messages.map(id => ({ kind: "message", channelId, id }) as const)
    ])
];

/** How much that is */
export const count = () => everything().length;

const without = (words: Rule[], { word }: Rule) => words.filter(one => one.word !== word);

function takeOff(was: All, one: Hidden): All {
    if (one.channelId === null) return one.kind === "word" ? { ...was, words: without(was.words, one.rule) } : was;

    return put(was, one.channelId, chat => {
        switch (one.kind) {
            case "message": return withoutMessage(chat, one.id);
            case "range": return { ranges: chat.ranges.filter(range => rangeKey(range) !== rangeKey(one.range)) };
            case "chat": return { upTo: null };
            case "word": return { words: without(chat.words, one.rule) };
            case "search": return { offSearch: false };
        }
    });
}

/** Unhide any of it. What else is hidden stays that way */
export const unhide = (gone: Hidden[]) => edit(was => gone.reduce(takeOff, was));

export const hiddenIn = (channelId: string): Chat => chatIn(all, channelId);

/** Whether a message is hidden for anything but a word in it, so that showMessage() brings it back */
export function canShow(channelId: string, id: string) {
    const hides = hidesIn(channelId);
    return !!hides && hidesId(hides, id);
}

/** Whether there is anything to unhide in a chat */
export function hasHides(channelId: string) {
    const { messages, ranges, upTo, words, allowed } = chatIn(all, channelId);
    return !!messages.length || !!ranges.length || upTo !== null || !!words.length || allowed;
}

// ---------------------------------------------------------------- on disk

/** As it is saved, and as the phone and Cloud Sync know it */
interface Stored {
    /** "<channel>:<message>" */
    messages?: string[];
    ranges?: [channelId: string, ranges: Range[]][];
    channels?: [channelId: string, upTo: string | string[]][];
    keywords?: [channelId: string, words: string[]][];
    globalWords?: string[];
    allowedChats?: string[];
    /** "<channel>|<word>", or "*|<word>" for one of those for every chat. Only on this device */
    wordTimes?: [key: string, span: Span][];
    searchOff?: string[];
    /** "<channel>:<message>". Only on this device */
    spared?: string[];
}

const listOf = <T,>(value: T[] | undefined): T[] => Array.isArray(value) ? value : [];

/** Message ids by chat, from "<channel>:<message>" */
function byChat(keys: string[] | undefined): Map<string, string[]> {
    const out = new Map<string, string[]>();

    for (const key of listOf(keys)) {
        const [channelId, id] = String(key).split(":");
        if (channelId && id) out.set(channelId, out.get(channelId) ?? []).get(channelId)!.push(id);
    }

    return out;
}

/**
 * How far a chat is hidden. Older versions saved the messages to leave in sight instead: just before
 * the first of those is where it was hidden. With none, everything until now goes.
 */
function upToFrom(value: string | string[]): string {
    if (typeof value === "string") return value;

    const [first] = listOf(value).map(String).sort(compareIds);
    try {
        return String(BigInt(first) - 1n);
    } catch {
        return idNow();
    }
}

function parse(stored: Stored): All {
    const spans = new Map(listOf(stored.wordTimes).filter(([, span]) => Array.isArray(span)));
    const rules = (scope: string, words?: string[]) => cleanRules(listOf(words).map(word => ({ word: String(word), span: spans.get(`${scope}|${cleanWord(String(word))}`) })));

    let out: All = { chats: new Map(), words: rules("*", stored.globalWords) };
    const set = (channelId: string, part: Partial<Chat>) => void (out = put(out, channelId, () => part));

    for (const [id, ids] of byChat(stored.messages)) set(id, { messages: added(ids) });
    for (const [id, ranges] of listOf(stored.ranges)) set(id, { ranges: merged(listOf(ranges).filter(range => Array.isArray(range) && range.length === 2)) });
    for (const [id, upTo] of listOf(stored.channels)) set(id, { upTo: upToFrom(upTo) });
    for (const [id, words] of listOf(stored.keywords)) set(id, { words: rules(id, words) });
    for (const id of listOf(stored.allowedChats)) set(id, { allowed: true });
    for (const id of listOf(stored.searchOff)) set(id, { offSearch: true });
    // Last, as they are only kept where something is hidden as a whole
    for (const [id, spared] of byChat(stored.spared)) set(id, { spared });

    return out;
}

const disk = saved<Stored>({
    key: "HideMessages_Hidden",
    logger,
    read: async () => await get<Stored>("HideMessages_Hidden") ?? {},
    take(stored) {
        all = since.reduce((was, change) => change(was), parse(stored));
        wordsKnown ||= !!(stored.keywords || stored.globalWords || stored.allowedChats);
    },
    current() {
        const chats = [...all.chats];
        const having = <T,>(what: (chat: Chat) => T) => chats.map(([id, chat]) => [id, what(chat)] as [string, T]);
        const some = <T,>(what: (chat: Chat) => T[]) => having(what).filter(([, list]) => list.length);
        const keys = (what: (chat: Chat) => string[]) => chats.flatMap(([id, chat]) => what(chat).map(one => `${id}:${one}`));
        const spans = (scope: string, rules: Rule[]) => rules.flatMap(({ word, span }) => span ? [[`${scope}|${word}`, span] as [string, Span]] : []);
        const spared = keys(chat => chat.spared);

        return {
            messages: keys(chat => chat.messages),
            ranges: some(chat => chat.ranges),
            channels: having(chat => chat.upTo).filter(([, upTo]) => upTo !== null) as [string, string][],
            // Left out until there is something to say about words, so that a sync from here does not
            // take the phone's away
            ...wordsKnown && {
                keywords: some(chat => chat.words.map(({ word }) => word)),
                globalWords: all.words.map(({ word }) => word),
                allowedChats: chats.filter(([, chat]) => chat.allowed).map(([id]) => id),
                wordTimes: [...spans("*", all.words), ...chats.flatMap(([id, chat]) => spans(id, chat.words))]
            },
            searchOff: chats.filter(([, chat]) => chat.offSearch).map(([id]) => id),
            ...spared.length && { spared }
        };
    },
    // The list stays as it is until the new one is read, or what is hidden would show meanwhile
    clear() {
        since = [];
        wordsKnown = false;
    }
});

/** Who sent a hidden message and what it said, so that the list in settings can show that */
export interface Preview {
    /** The author's id, for their picture */
    a: string;
    /** Their name */
    n: string;
    /** The text, cut short */
    t: string;
}

let previews: Record<string, Preview> = {};

/** Never leaves this device: the phone is told which messages are hidden, and not what is in them */
const previewsDisk = saved<Record<string, Preview>>({
    key: "HideMessages_Previews",
    logger,
    take: stored => void (previews = { ...stored, ...previews }),
    current: () => disk.isLoaded() ? Object.fromEntries(Object.entries(previews).filter(([key]) => isHiddenKey(key))) : previews,
    clear: () => void (previews = {})
});

function isHiddenKey(key: string) {
    const [channelId, id] = key.split(":");
    return !!hidesIn(channelId)?.ids.has(id);
}

function gist(message: any): Preview {
    const [snapshot] = listOf<any>(message.messageSnapshots);
    const text = String(message.content || snapshot?.message?.content || "").replace(/\s+/g, " ").trim();
    const other = message.attachments?.length ? "Attachment" : message.stickerItems?.length ? "Sticker" : message.poll ? "Poll" : message.embeds?.length ? "Embed" : "";

    return {
        a: message.author?.id ?? "",
        n: message.author?.globalName ?? message.author?.username ?? "",
        t: (text || other).slice(0, 160)
    };
}

function note(message: any) {
    previews[`${message.channel_id}:${message.id}`] = gist(message);
}

/** What a hidden message was: as it was noted, or from Discord while that has it loaded */
export function previewOf(channelId: string, id: string): Preview | null {
    const noted = previews[`${channelId}:${id}`];
    if (noted) return noted;

    const message = MessageStore.getMessage(channelId, id);
    return message ? gist(message) : null;
}

/** What is wrong with reading or saving right now, for Reqord Settings. Empty when nothing is */
export const problem = () => disk.problem() || previewsDisk.problem();

async function read() {
    // Not waited for. Only the list in settings needs what the messages said
    void previewsDisk.load();
    await disk.load();
    tell();
}

/** Read once. Whoever asks for it again waits for that same time */
let reading: Promise<void> | null = null;
export const load = () => reading ??= read();

/** What is saved was replaced by a sync */
export function reload() {
    disk.invalidate();
    reading = null;
    void load();
}
