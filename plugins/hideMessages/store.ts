/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { Logger } from "@utils/Logger";
import { Message } from "@vencord/discord-types";
import { findByPropsLazy } from "@webpack";
import { FluxDispatcher, MessageCache, MessageStore, SelectedChannelStore, UserStore } from "@webpack/common";

import { saved } from "./saved";
import { settings } from "./settings";

/**
 * Every module that might know how to load a channel.
 *
 * Discord's message action creators have moved around, and betting on a single lookup
 * meant a silent no-op whenever it guessed wrong - which is exactly what left channels
 * empty after unhiding. Each is tried in turn instead.
 */
const Loaders = [
    // both props together is unmistakably MessageActionCreators, not some other module
    // that happens to expose a `fetchMessages`
    findByPropsLazy("fetchMessages", "jumpToPresent"),
    findByPropsLazy("fetchMessages"),
    findByPropsLazy("jumpToPresent")
];

/** Call the first loader that actually has `method`, and say whether anything ran */
function callLoader(method: "fetchMessages" | "jumpToPresent", channelId: string) {
    for (const loader of Loaders) {
        try {
            const target: any = loader;
            if (typeof target?.[method] !== "function") continue;

            if (method === "fetchMessages") target.fetchMessages({ channelId, limit: 50 });
            else target.jumpToPresent(channelId, 50);

            return true;
        } catch {
            // not on this build, keep looking
        }
    }

    return false;
}

const SCROLLER = '[data-list-id^="chat-messages"]';

/** Marks a load we dispatched ourselves, so the interceptor leaves it alone */
const SYNTHETIC = "__vcHideMessages";

const KEY = "HideMessages_Hidden";

/**
 * Who sent each hidden message and what it said, as it was when hidden - so the list in
 * settings can show the message rather than a number. Kept on this computer only: the phone
 * shares which messages are hidden, not what they said.
 */
const PREVIEWS_KEY = "HideMessages_Previews";

export interface Preview {
    /** author id, for their picture */
    a: string;
    /** author's name */
    n: string;
    /** the text, cut short */
    t: string;
}

let previews: Record<string, Preview> = {};
const logger = new Logger("HideMessages");

type Range = [from: string, to: string];

interface Stored {
    messages: string[];
    ranges: [string, Range[]][];
    /** channel id -> the cutoff it was hidden at */
    channels: [string, string][];
    /** channel id -> words that hide a message there. Absent until words are first used. */
    keywords?: [string, string[]][];
    /** words that hide a message in every conversation */
    globalWords?: string[];
    /** conversations the words for everywhere leave alone */
    allowedChats?: string[];
    /** "<channel id or *>|<word>" -> the time frame that word hides in. PC only: the phone hides the word at any time. */
    wordTimes?: [string, Span][];
    /** conversations left out of search results, and nothing else. PC only. */
    searchOff?: string[];
}

/** When a word hides messages, as two moments in ms; null leaves that end open */
export type Span = [from: number | null, to: number | null];

/**
 * Individually hidden message ids, grouped by channel.
 *
 * Nested rather than one flat `channel:message` set so lookups are two map hits and no
 * string building.
 */
let hiddenMessages = new Map<string, Set<string>>();

/**
 * Hidden spans, as pairs of message ids, grouped by channel.
 *
 * Stored as endpoints rather than as the list of ids between them, because that list isn't
 * knowable: most of a span usually isn't loaded. Message ids are snowflakes, so they sort
 * by time and "is this message in the span" is just a comparison against the two ends.
 * That holds for messages loaded later or never loaded at all.
 */
let hiddenRanges = new Map<string, Range[]>();

/**
 * Channels hidden wholesale -> the moment they were hidden, as a snowflake.
 *
 * A cutoff rather than a list of messages to spare. Keeping an allowlist of what should
 * stay visible sounds equivalent and isn't: it can only ever record messages this client
 * watched arrive, so everything sent while Discord was closed came back hidden, and the
 * chat you unhid nothing in stayed blank as it filled up. A cutoff needs no bookkeeping
 * and can't miss anything - "sent before I hid this" is a comparison, and it answers the
 * same for a message from a week ago as for one that arrived overnight.
 */
let hiddenChannels = new Map<string, string>();

/**
 * Words that hide a message in one conversation, as the phone keeps them: lower case, matched
 * anywhere in the text, so "baby" catches "Baby" and "babyyy" alike.
 */
let keywords = new Map<string, string[]>();

/** Words that hide a message in every conversation */
let globalWords: string[] = [];

/**
 * Conversations the words for everywhere do not reach. The chat's own words still apply:
 * letting a chat through is about the rules written for everywhere else.
 */
let allowedChats = new Set<string>();

/**
 * Time frames for words, keyed "<channel id>|<word>" for one chat's words and "*|<word>" for
 * the ones for everywhere. A word with no entry hides at any time.
 */
let wordTimes = new Map<string, Span>();

/**
 * Conversations left out of search. Nothing in them is hidden in the chat itself: this is a
 * filter on search, for finding what is left once the chats you are not after are out of it.
 */
let searchOff = new Set<string>();

/**
 * Chats left out of the search being looked at, from the Not In filter. Kept only for that
 * search, never saved: it goes when the search is cleared.
 */
let searchExcluded = new Set<string>();

/**
 * Whether the saved list has the word fields. Until words are used on this computer or come
 * from the phone, they are left out of it, so a sync from here cannot wipe the phone's.
 */
let wordsKnown = false;

/**
 * Messages hidden because of a word, per channel. Worked out from what each message says
 * whenever it loads, arrives or is edited, never saved: a word is the rule, and these are
 * only what it has caught so far.
 */
const wordHits = new Map<string, Set<string>>();

/**
 * Chats a new message was kept out of because of a word. It never reached Discord's copy of
 * the chat, so taking the word away has to load the chat again to bring it back.
 */
const swallowed = new Set<string>();

/**
 * Consecutive fully hidden pages per channel, reset as soon as one has something to show.
 *
 * Hiding a long stretch leaves the viewport underfull, so Discord pages backwards to fill
 * it. That is correct, and is how it reaches the messages before the stretch, but in a
 * very large channel it could keep going for a while, so it gets a ceiling.
 */
const blankPages = new Map<string, number>();

/** When a jump into a hidden chat's history was last turned into a load of its newest messages */
const rescued = new Map<string, number>();

/** ~300 messages of hidden stretch to page past before giving up on older history */
const MAX_BLANK_PAGES = 6;

/** Channels whose history loading we switched off, so it can be switched back on */
const clamped = new Set<string>();

/** `${channelId}:${messageId}` for every rule currently in the stylesheet */
const appliedRules = new Set<string>();

let styleEl: HTMLStyleElement | null = null;
let observer: MutationObserver | null = null;
let observed: Element | null = null;
let enabled = false;

const keyFor = (channelId: string, messageId: string) => `${channelId}:${messageId}`;

/** Discord's epoch: snowflakes count milliseconds from the start of 2015, shifted up 22 */
const DISCORD_EPOCH = 1420070400000n;

/** The snowflake a message sent right now would have, give or take the counter bits */
const snowflakeNow = () => String((BigInt(Date.now()) - DISCORD_EPOCH) << 22n);

/** Snowflakes are numeric strings of varying length, so compare length first */
function cmpId(a: string, b: string) {
    if (a.length !== b.length) return a.length - b.length;
    return a < b ? -1 : a > b ? 1 : 0;
}

function inRanges(ranges: Range[] | undefined, id: string) {
    if (!ranges) return false;

    for (const [from, to] of ranges) {
        if (cmpId(id, from) >= 0 && cmpId(id, to) <= 0) return true;
    }

    return false;
}

/**
 * Individual and range hides only.
 *
 * A wholly hidden channel is handled by emptying the load instead: it never pages
 * backwards, so there's no anchor to keep moving, and dropping the messages outright is
 * what makes the channel read as untouched - no rows, no date separators, just the intro.
 */
function isHidden(channelId: string, id: string) {
    return !!hiddenMessages.get(channelId)?.has(id)
        || inRanges(hiddenRanges.get(channelId), id)
        || !!wordHits.get(channelId)?.has(id);
}

/** Whether this channel has anything hidden at all, wholesale, piecemeal or by its own words */
export const hasHidesIn = (channelId: string) =>
    hiddenChannels.has(channelId)
    || !!hiddenMessages.get(channelId)?.size
    || !!hiddenRanges.get(channelId)?.length
    || !!keywords.get(channelId)?.length
    || allowedChats.has(channelId);

// ---------------------------------------------------------------- words

interface Rule {
    word: string;
    span?: Span;
}

/** Every word that hides a message here, with its time frame: this chat's own, and the ones for everywhere unless it is let through */
export function wordsFor(channelId: string): Rule[] {
    const rules: Rule[] = [];
    if (!allowedChats.has(channelId)) for (const word of globalWords) rules.push({ word, span: wordTimes.get("*|" + word) });
    for (const word of keywords.get(channelId) ?? []) rules.push({ word, span: wordTimes.get(channelId + "|" + word) });
    return rules;
}

/** A rule as one string, so two sets of them can be compared */
const ruleKey = ({ word, span }: Rule) => `${word}|${span?.[0] ?? ""}|${span?.[1] ?? ""}`;

/** When a message was sent, read off its id, which counts milliseconds from Discord's epoch */
function sentAt(message: any): number {
    try {
        return Number(BigInt(message.id) >> 22n) + 1420070400000;
    } catch {
        const parsed = Date.parse(message?.timestamp);
        return isNaN(parsed) ? Date.now() : parsed;
    }
}

const inSpan = (span: Span | undefined, at: number) =>
    !span || ((span[0] === null || at >= span[0]) && (span[1] === null || at <= span[1]));

/** Whether anything here has to be looked at: something hidden, or a word that applies */
const needsWork = (channelId: string) => hasHidesIn(channelId) || !!wordsFor(channelId).length;

/**
 * Everything a message shows as text: what it says, its link previews, and whatever it
 * forwards. A word in any of them is a word on screen.
 */
function textOf(message: any): string {
    const parts: unknown[] = [message?.content];

    for (const embed of Array.isArray(message?.embeds) ? message.embeds : []) {
        parts.push(embed?.title, embed?.rawTitle, embed?.description, embed?.rawDescription, embed?.author?.name, embed?.footer?.text);
        for (const field of Array.isArray(embed?.fields) ? embed.fields : []) parts.push(field?.name, field?.value, field?.rawName, field?.rawValue);
    }

    for (const snapshot of message?.message_snapshots ?? message?.messageSnapshots ?? []) {
        parts.push(snapshot?.message?.content);
    }

    return parts.filter(part => typeof part === "string" && part).join("\n").toLowerCase();
}

/** Case-insensitive and anywhere in the text, the same as on the phone */
function matchesWord(channelId: string, message: any): boolean {
    const words = wordsFor(channelId);
    if (!words.length || !message) return false;

    const text = textOf(message);
    if (!text) return false;

    const at = sentAt(message);
    return words.some(({ word, span }) => inSpan(span, at) && text.includes(word));
}

function addHit(channelId: string, messageId: string) {
    let ids = wordHits.get(channelId);
    if (!ids) wordHits.set(channelId, ids = new Set());
    ids.add(messageId);
}

/**
 * Note whether a message is caught by a word, as it is now. Returns whether it is.
 *
 * The answer can change: an edit can bring a word in or take it out, so a message that no
 * longer matches is let go as well as a new match being added.
 */
function judge(channelId: string, message: any): boolean {
    if (!message?.id) return false;

    if (matchesWord(channelId, message)) {
        addHit(channelId, message.id);
        return true;
    }

    const ids = wordHits.get(channelId);
    if (ids?.delete(message.id) && !ids.size) wordHits.delete(channelId);
    return false;
}

/**
 * A reply shows the start of the message it answers. When that one is hidden by a word, the
 * reply shows what Discord shows for a reply to a deleted message instead.
 */
function hideQuote(channelId: string, message: any) {
    const quoted = message?.referenced_message;
    if (quoted && matchesWord(channelId, quoted)) message.referenced_message = null;
}

export interface Words {
    here: string[];
    everywhere: string[];
    allowed: boolean;
    /**
     * Time frames, keyed "here|<word>" and "all|<word>". Left out, every word kept keeps the
     * time frame it has.
     */
    spans?: Record<string, Span>;
}

/** The words that reach one chat, for the window that edits them */
export function wordsOf(channelId: string): Words {
    const spans: Record<string, Span> = {};
    for (const word of keywords.get(channelId) ?? []) {
        const span = wordTimes.get(channelId + "|" + word);
        if (span) spans["here|" + word] = [...span];
    }
    for (const word of globalWords) {
        const span = wordTimes.get("*|" + word);
        if (span) spans["all|" + word] = [...span];
    }

    return {
        here: [...keywords.get(channelId) ?? []],
        everywhere: [...globalWords],
        allowed: allowedChats.has(channelId),
        spans
    };
}

/** The time frames for everywhere, for the settings list */
export const everywhereSpans = (): Record<string, Span> =>
    Object.fromEntries(globalWords.flatMap(word => wordTimes.has("*|" + word) ? [[word, [...wordTimes.get("*|" + word)!] as Span]] : []));

/** Write one scope's time frames: what is given for the words kept, nothing for the rest */
function putSpans(scope: string, words: string[], prefix: "here" | "all", spans: Record<string, Span> | undefined) {
    const old = new Map(words.map(word => [word, wordTimes.get(scope + "|" + word)]));
    for (const key of [...wordTimes.keys()]) if (key.startsWith(scope + "|")) wordTimes.delete(key);

    for (const word of words) {
        const span = spans ? spans[prefix + "|" + cleanWord(word)] ?? spans[prefix + "|" + word] : old.get(word);
        if (span && (span[0] !== null || span[1] !== null)) wordTimes.set(scope + "|" + word, [span[0], span[1]]);
    }
}

/** A word as it is kept: trimmed and lower case */
export const cleanWord = (word: string) => word.replace(/\s+/g, " ").trim().toLowerCase();

const unique = (words: string[]) => [...new Set(words.map(cleanWord).filter(Boolean))];

/**
 * Set the words for one chat, and the ones for everywhere, in one go. With no chat, only the
 * ones for everywhere change.
 *
 * Whatever they now catch is hidden straight away. Whatever they let go comes back, and a
 * chat that had a new message kept out by a word is loaded again so it has that message.
 */
export function setWords(channelId: string | null, next: Words) {
    const here = unique(next.here);
    const everywhere = unique(next.everywhere);

    const open = SelectedChannelStore.getChannelId();
    const globalSpans = () => globalWords.map(word => ruleKey({ word, span: wordTimes.get("*|" + word) })).join("\n");
    const globalBefore = globalSpans();
    const globalChanged = everywhere.join("\n") !== globalWords.join("\n")
        || (!!next.spans && everywhere.map(word => ruleKey({ word, span: next.spans!["all|" + word] })).join("\n") !== globalBefore);
    const touched = new Set<string>(globalChanged ? [...keywords.keys(), ...wordHits.keys(), ...swallowed] : []);
    if (channelId) touched.add(channelId);
    if (globalChanged && open) touched.add(open);
    const was = new Map([...touched].map(id => [id, wordsFor(id).map(ruleKey)]));

    if (channelId) {
        putSpans(channelId, here, "here", next.spans);
        if (here.length) keywords.set(channelId, here);
        else keywords.delete(channelId);
        if (next.allowed) allowedChats.add(channelId);
        else allowedChats.delete(channelId);
    }
    if (globalChanged) putSpans("*", everywhere, "all", next.spans);
    globalWords = everywhere;
    wordsKnown = true;

    for (const id of touched) {
        rematch(id);

        // A word taken away can free a message that never reached the chat, or a reply shown
        // as answering a deleted message. Only loading the chat again brings either back.
        const now = wordsFor(id).map(ruleKey);
        const loosened = (was.get(id) ?? []).some(rule => !now.includes(rule));
        if (loosened && enabled && (swallowed.has(id) || id === open)) bringBack(id, id === open);
    }

    writeNow();
}

/** Work out again which loaded messages here are caught by a word, and show or hide them to match */
function rematch(channelId: string) {
    wordHits.delete(channelId);
    blankPages.delete(channelId);
    if (enabled) {
        applyToLoaded(channelId);
        dropShown(channelId);
    }
}

/**
 * Load a chat again so the messages a word kept out of it reach it after all: the open one
 * straight away, any other the next time you go to it.
 */
function bringBack(channelId: string, open: boolean) {
    swallowed.delete(channelId);
    try {
        if (open) refresh(channelId);
        else (MessageCache as any).clear(channelId);
    } catch (e) {
        logger.error("Could not reload a chat after unhiding a word", e);
    }
}

/** What is hidden in each conversation, for the settings page */
export function perChat(): { channelId: string; messages: number; ranges: number; whole: boolean; words: number; allowed: boolean; search: boolean; }[] {
    const ids = new Set([...hiddenChannels.keys(), ...hiddenMessages.keys(), ...hiddenRanges.keys(), ...keywords.keys(), ...allowedChats, ...searchOff]);
    return [...ids].map(channelId => ({
        channelId,
        messages: hiddenMessages.get(channelId)?.size ?? 0,
        ranges: hiddenRanges.get(channelId)?.length ?? 0,
        whole: hiddenChannels.has(channelId),
        words: keywords.get(channelId)?.length ?? 0,
        allowed: allowedChats.has(channelId),
        search: searchOff.has(channelId)
    })).filter(entry => entry.whole || entry.messages || entry.ranges || entry.words || entry.allowed || entry.search);
}

/** The words hidden in every conversation, for the settings page */
export const everywhereWords = () => [...globalWords];

/** What is hidden right now, for the settings page */
export function stats() {
    let messages = 0;
    for (const set of hiddenMessages.values()) messages += set.size;

    let ranges = 0;
    for (const list of hiddenRanges.values()) ranges += list.length;

    let words = globalWords.length;
    for (const list of keywords.values()) words += list.length;

    return { messages, ranges, channels: hiddenChannels.size, words, search: searchOff.size };
}

// ---------------------------------------------------------------- state helpers

function addHidden(channelId: string, messageId: string) {
    let ids = hiddenMessages.get(channelId);
    if (!ids) hiddenMessages.set(channelId, ids = new Set());

    ids.add(messageId);
}

/** Keep spans sorted and non-overlapping, so the list can't grow without bound */
function mergeRanges(ranges: Range[]) {
    ranges.sort((a, b) => cmpId(a[0], b[0]));

    const merged: Range[] = [];
    for (const range of ranges) {
        const last = merged[merged.length - 1];

        if (last && cmpId(range[0], last[1]) <= 0) {
            if (cmpId(range[1], last[1]) > 0) last[1] = range[1];
        } else {
            merged.push(range);
        }
    }

    return merged;
}

function addRange(channelId: string, a: string, b: string) {
    // whichever end was picked first, store it oldest to newest
    const range: Range = cmpId(a, b) <= 0 ? [a, b] : [b, a];

    hiddenRanges.set(channelId, mergeRanges([...(hiddenRanges.get(channelId) ?? []), range]));
}

// ---------------------------------------------------------------- styling

const selectorFor = (key: string) => `#chat-messages-${key.replace(":", "-")}`;

/**
 * Whether the chat should leave this message out entirely, for Discord's message list.
 *
 * A hidden message is left out of the list Discord draws, as if it had never been sent. The
 * messages either side then join up the way they would have: two from the same person with
 * yours hidden between them read as one, under one name and time, and a day with nothing
 * left in it has no date. Messages from someone blocked or ignored need it most - they are
 * folded into "N blocked messages - Show" before any row is drawn, so a hidden one would be
 * counted there and come back with Show.
 *
 * Only the drawn list leaves it out. The message stays loaded, so scrolling up still pages
 * past it, and the style sheet keeps hiding its row in the moment before the list is redrawn.
 */
export function leftOutOfChat(message: any) {
    return !!message && appliedRules.has(keyFor(message.channel_id, message.id));
}

let regroupQueued = false;

/**
 * Have the open chat build its message list again, so what is hidden now is left out and the
 * messages around it join up. The list only rebuilds when the chat's messages change, so the
 * same messages are put back as a new copy. Only the chat on screen is touched.
 */
function regroup(channelId: string) {
    if (regroupQueued || channelId !== SelectedChannelStore.getChannelId()) return;
    regroupQueued = true;

    setTimeout(() => {
        regroupQueued = false;
        try {
            const id = SelectedChannelStore.getChannelId();
            const cache: any = id && MessageCache.getOrCreate(id);
            if (!cache) return;

            MessageCache.commit(cache.mutate(() => { }));
            MessageStore.emitChange();
        } catch (e) {
            logger.error("Failed to redraw blocked messages", e);
        }
    }, 0);
}

/**
 * Hide one row, once.
 *
 * Rows are hidden rather than dropped from the payload because Discord pages backwards
 * from the oldest message it is holding. Filter a page down to nothing and that anchor
 * never moves, so the next request asks for the very same page, and the one after that,
 * forever. Leaving the messages in the store keeps paging moving, which is what lets it
 * walk past a hidden stretch and reach the messages underneath.
 */
function addRule(channelId: string, messageId: string) {
    const key = keyFor(channelId, messageId);
    if (appliedRules.has(key)) return;

    appliedRules.add(key);
    regroup(channelId);

    /*
     * Appending one rule is cheaper than rewriting the sheet, but it can't be trusted on
     * its own: `sheet` is null until the browser has parsed the element, and marking the
     * key applied above means a later call would skip it and the row would never hide.
     * Writing the whole set out instead is the self-healing path, so a rule can't be lost.
     */
    const sheet = styleEl?.sheet;
    if (sheet) {
        try {
            sheet.insertRule(`${selectorFor(key)}{display:none !important}`, sheet.cssRules.length);
        } catch (e) {
            logger.error("Failed to hide a message", e);
            rebuildStyle();
        }
    } else {
        rebuildStyle();
    }

    startObserver();
}

const ROW_PREFIX = "chat-messages-";

/**
 * The element the message rows actually live in.
 *
 * Found through a row rather than by a container selector: the scroller is several
 * wrappers deep and its markup moves between builds, but a row's parent is by definition
 * the level its sibling date separators sit at. Hidden rows still match, so this keeps
 * working when everything on screen is hidden.
 */
function findList() {
    const row = document.querySelector(`[id^="${ROW_PREFIX}"]`);
    if (row?.parentElement) return row.parentElement;

    // Nothing to anchor on: with every row hidden the scroller measures the list as empty
    // and drops the rows from the DOM, leaving only the separators. Those sit at the same
    // level, so one of them finds the container just as well.
    const scroller = document.querySelector(SCROLLER);
    return scroller?.querySelector('[class*="divider"]')?.parentElement ?? null;
}

function isDivider(el: HTMLElement) {
    if (typeof el.className === "string" && el.className.includes("divider")) return true;

    const inner = el.firstElementChild;
    return typeof inner?.className === "string" && inner.className.includes("divider");
}

function isFiller(el: HTMLElement) {
    const cls = typeof el.className === "string" ? el.className : "";
    return cls.includes("scrollerSpacer") || cls.includes("navigationDescription");
}

/** Rebuild the whole sheet from `appliedRules`. Used when rules are dropped in bulk. */
function rebuildStyle() {
    if (!styleEl) return;

    const rules = [...appliedRules].map(key => `${selectorFor(key)}{display:none !important}`);

    // Rules hidden live are inserted into the sheet, not written into the element's text, so
    // the text can still read "" while the sheet holds them. Writing "" again then changes
    // nothing and the browser keeps them: unhiding left the message hidden under a bare date
    // heading. So the sheet itself is emptied and refilled, and the text only used before
    // the browser has made one.
    const { sheet } = styleEl;
    if (sheet) {
        try {
            while (sheet.cssRules.length) sheet.deleteRule(sheet.cssRules.length - 1);
            for (const rule of rules) sheet.insertRule(rule, sheet.cssRules.length);
            return;
        } catch (e) {
            logger.error("Failed to rewrite the hidden messages", e);
        }
    }

    // A different text always makes the browser read it again; the same text would not.
    styleEl.textContent = rules.join("") + `/*${Date.now()}*/`;
}

/**
 * Date separators are rendered as their own elements, siblings of the message rows rather
 * than part of them, and they carry no message id. So hiding a row can't hide its date,
 * and a fully hidden day leaves a bare divider behind.
 *
 * They can only be judged against what's actually rendered: a divider is dropped when
 * every row between it and the next one is hidden. Runs at most once per frame, only
 * while something is hidden, and touches nothing else in the list.
 */
function sweepDividers() {
    sweepScheduled = false;

    const list = findList();
    if (!list) return;

    let divider: HTMLElement | null = null;
    let sawVisible = false;

    const settle = () => {
        if (divider) divider.style.display = sawVisible ? "" : "none";
    };

    for (const node of list.children) {
        const el = node as HTMLElement;
        const id = el.id || "";

        if (id.startsWith(ROW_PREFIX)) {
            if (!appliedRules.has(id.slice(ROW_PREFIX.length).replace("-", ":"))) sawVisible = true;
            continue;
        }

        if (isDivider(el)) {
            settle();
            divider = el;
            sawVisible = false;
            continue;
        }

        // The empty gap Discord keeps under the newest message, and the hidden screen-reader
        // note above the first, are not content. Counting the gap kept the last day's heading
        // on screen after its only message was hidden.
        if (isFiller(el)) continue;

        // the channel intro, anything unrecognised: treat as real content so a divider above
        // it is never wrongly removed
        sawVisible = true;
    }

    settle();
}

let sweepScheduled = false;
function scheduleSweep() {
    if (sweepScheduled) return;

    sweepScheduled = true;
    requestAnimationFrame(sweepDividers);
}

/**
 * Watch the message list so dividers are re-judged as rows scroll in and out.
 *
 * Scoped to the row container and to direct children only. Watching the document would
 * fire on every unrelated bit of Discord's UI; this fires only when rows change, and the
 * callback does nothing but book a sweep for the next frame.
 */
function startObserver() {
    const list = findList();
    if (!list) return;

    // The container is replaced when you change channel - and again during startup, as
    // Discord swaps the placeholder it draws first for the real list. Re-bind whenever it
    // moves, or the observer sits watching an element that left the page.
    if (observed === list) return;

    observer?.disconnect();
    observed = list;
    observer = new MutationObserver(scheduleSweep);
    // subtree, because a heading can be re-rendered inside a row rather than added
    // alongside one, and that has to book a sweep too
    observer.observe(list, { childList: true, subtree: true });

    scheduleSweep();
}

/** A cold start has a lot to get through before it draws a channel, so look for a while */
const WATCH_MS = 30_000;
const WATCH_EVERY_MS = 500;

let watchdog: ReturnType<typeof setInterval> | undefined;
let watchUntil = 0;

function stopWatchdog() {
    clearInterval(watchdog);
    watchdog = undefined;
}

/**
 * Keep binding the observer until the message list has settled.
 *
 * Looking once isn't enough, and neither is looking only until something is found. Plugins
 * start when the gateway connects, well before Discord has drawn a channel, and the first
 * thing it draws is a placeholder that is replaced moments later. Binding to that and
 * calling it done leaves the observer watching a detached element, so no sweep ever runs
 * again - which is why a hidden channel still came back with its date heading after a
 * restart even though the messages themselves were correctly hidden.
 *
 * Re-checking on a timer covers all of it: the list arriving late, the list being swapped,
 * and the list being rebuilt underneath us. `startObserver` is a comparison and a return
 * when nothing has moved, and sweeps are capped at one a frame, so this costs nothing
 * while it runs and stops on its own afterwards.
 */
function ensureObserver() {
    startObserver();
    scheduleSweep();

    watchUntil = Date.now() + WATCH_MS;
    if (watchdog) return;

    watchdog = setInterval(() => {
        if (!enabled || Date.now() > watchUntil) {
            stopWatchdog();
            return;
        }

        startObserver();
        scheduleSweep();
    }, WATCH_EVERY_MS);
}

function stopObserver() {
    stopWatchdog();
    observer?.disconnect();
    observer = null;
    observed = null;

    // one last pass with no rules left puts every divider back
    sweepDividers();
}

function dropRulesFor(channelId: string) {
    const prefix = `${channelId}:`;
    let dropped = false;

    for (const key of [...appliedRules]) {
        if (!key.startsWith(prefix)) continue;

        appliedRules.delete(key);
        dropped = true;
    }

    if (!dropped) return;

    regroup(channelId);
    rebuildStyle();
    if (appliedRules.size) scheduleSweep();
    else stopObserver();
}

const loadedIn = (channelId: string) =>
    ((MessageStore.getMessages(channelId) as any)?._array as Message[] | undefined) ?? [];

/** Hide whatever of a channel is on screen right now that should be hidden */
function applyToLoaded(channelId: string) {
    const words = !!wordsFor(channelId).length;

    for (const message of loadedIn(channelId)) {
        if (words) judge(channelId, message);
        if (isHidden(channelId, message.id)) addRule(channelId, message.id);
    }
}

/**
 * Re-apply one channel's hides to whatever is in the store right now.
 *
 * A wholly hidden channel is reloaded rather than covered up. Hiding its rows one by one
 * leaves their date headings behind - headings carry no message id, so only a DOM sweep
 * can reach them - whereas pulling the channel back through the interceptor drops
 * everything up to the cutoff and keeps everything after it, which is the same state, by
 * the same path, as hiding it live.
 */
function catchUpChannel(channelId: string) {
    const cutoff = hiddenChannels.get(channelId);

    if (cutoff !== undefined) {
        // only when it's actually holding something it shouldn't be
        if (loadedIn(channelId).some(m => cmpId(m.id, cutoff) <= 0)) refresh(channelId);
        else if (wordsFor(channelId).length) applyToLoaded(channelId);
        return;
    }

    applyToLoaded(channelId);
}

/**
 * Re-apply every channel we know about.
 *
 * Plugins don't start until Discord's gateway is up, which is also when Discord loads the
 * channel you had open, so the first load of a session is a race we lose about as often as
 * we win it - and losing it is what left hidden messages showing after a restart. Rather
 * than trying to win the race, this repairs whatever it missed. Channels with nothing
 * loaded cost an empty array each, so it's cheap enough to simply run on every reconnect.
 */
export function catchUpAll() {
    if (!enabled) return;

    const channelIds = new Set([
        ...hiddenChannels.keys(),
        ...hiddenMessages.keys(),
        ...hiddenRanges.keys(),
        ...keywords.keys()
    ]);

    // words for everywhere reach whatever chat is open, listed or not
    const open = SelectedChannelStore.getChannelId();
    if (open && globalWords.length) channelIds.add(open);

    for (const channelId of channelIds) catchUpChannel(channelId);

    // the list is built well after the plugin starts, so keep looking until it appears
    ensureObserver();
}

// ---------------------------------------------------------------- persistence

const disk = saved<Stored>({
    key: KEY,
    logger,
    keeps: () => settings.store.persist,
    take(stored) {
        for (const key of stored.messages ?? []) {
            const at = key.indexOf(":");
            if (at !== -1) addHidden(key.slice(0, at), key.slice(at + 1));
        }

        for (const [id, ranges] of stored.ranges ?? []) {
            if (Array.isArray(ranges) && ranges.length) hiddenRanges.set(id, mergeRanges([...ranges, ...hiddenRanges.get(id) ?? []].map(range => [...range] as Range)));
        }

        for (const [id, value] of stored.channels ?? []) if (!hiddenChannels.has(id)) hiddenChannels.set(id, toCutoff(value));

        wordsKnown ||= !!(stored.keywords || stored.globalWords || stored.allowedChats);
        for (const [id, words] of stored.keywords ?? []) {
            const all = unique([...words ?? [], ...keywords.get(id) ?? []]);
            if (all.length) keywords.set(id, all);
        }
        globalWords = unique([...stored.globalWords ?? [], ...globalWords]);
        allowedChats = new Set([...stored.allowedChats ?? [], ...allowedChats]);
        wordTimes = new Map([...(stored.wordTimes ?? []).filter(([, time]) => Array.isArray(time)), ...wordTimes]);
        searchOff = new Set([...stored.searchOff ?? [], ...searchOff]);
        wordHits.clear();
        version++;
    },
    current() {
        const messages: string[] = [];
        for (const [channelId, ids] of hiddenMessages) {
            for (const id of ids) messages.push(keyFor(channelId, id));
        }

        return {
            messages,
            ranges: [...hiddenRanges],
            channels: [...hiddenChannels],
            ...wordsKnown && {
                keywords: [...keywords],
                globalWords,
                allowedChats: [...allowedChats],
                wordTimes: [...wordTimes]
            },
            searchOff: [...searchOff]
        };
    },
    clear() {
        hiddenMessages = new Map();
        hiddenRanges = new Map();
        hiddenChannels = new Map();
        keywords = new Map();
        globalWords = [];
        allowedChats = new Set();
        wordTimes = new Map();
        searchOff = new Set();
        wordsKnown = false;
        wordHits.clear();
        version++;
    }
});

/** What the hidden messages said. Not synced, so a sync never replaces it */
const previewsDisk = saved<Record<string, Preview>>({
    key: PREVIEWS_KEY,
    logger,
    keeps: () => settings.store.persist,
    take: stored => void (previews = { ...stored, ...previews }),
    current: () => previews,
    clear: () => void (previews = {})
});

/*
 * Saved as soon as whatever made the change is done, with no wait for more: the only things
 * reaching this are ones you asked for by hand, and letting those sit in a window is how a
 * hide you just clicked went missing when Discord closed.
 */
function writeNow() {
    version++;
    disk.save();
}

export const { invalidate } = disk;
export const problem = () => disk.problem() || previewsDisk.problem();

async function load() {
    // Only the list itself is waited for: what the messages said is a nicety of the settings
    // page, and trouble reading it is no reason to leave them showing.
    void previewsDisk.load();
    await disk.load();
}

/**
 * Read a channel's cutoff, from either shape it might have been saved in.
 *
 * Earlier versions kept an allowlist of the messages to leave visible. The earliest of
 * those is the closest thing on record to the moment the channel was hidden, so a cutoff
 * just below it keeps exactly what was on screen visible. With an empty list there is
 * nothing to go on, so hide up to now and let the chat carry on from here.
 */
function toCutoff(value: string | string[]): string {
    if (typeof value === "string") return value;
    if (!Array.isArray(value) || !value.length) return snowflakeNow();

    let earliest = value[0];
    for (const id of value) {
        if (cmpId(id, earliest) < 0) earliest = id;
    }

    try {
        return String(BigInt(earliest) - 1n);
    } catch {
        return snowflakeNow();
    }
}

/** "Keep after restart" was switched on */
export function keepSaved() {
    disk.keep();
    previewsDisk.keep();
}

/** "Keep after restart" was switched off, so nothing is left behind on disk */
export function forgetSaved() {
    disk.forget();
    previewsDisk.forget();
}

// ---------------------------------------------------------------- message loads

/**
 * Watch loads so messages inside a hidden span are hidden as they arrive.
 *
 * Only whole-channel hides touch the payload. Individual hides deliberately leave it
 * alone: the messages have to reach the store for Discord's paging anchor to advance.
 */
/** Goes up whenever what is hidden changes, so a search being paged knows to start its sums again */
let version = 0;
export const hidesVersion = () => version;

/** Whether search results need looking at at all */
export const searchFiltering = () =>
    enabled && !!(hiddenChannels.size || hiddenMessages.size || hiddenRanges.size || keywords.size || globalWords.length || searchOff.size || searchExcluded.size);

/** Whether a search result is hidden, by any of the ways a message can be, or its chat is left out of search */
export const hiddenInSearch = (message: any) => enabled && (searchOff.has(message?.channel_id) || searchExcluded.has(message?.channel_id) || hiddenAnywhere(message));

/**
 * The chats whose results are out of search as a block: the ones left out of search, and the
 * ones hidden whole, up to the moment they were hidden (`before`, a message id, inclusive).
 * Search can count these on the server, a chat at a time, which is what keeps its pages full
 * and its count right however many results they hold.
 */
export function searchCuts(): { channelId: string; before?: string; }[] {
    if (!enabled) return [];
    const out = new Set([...searchOff, ...searchExcluded]);
    const cuts: { channelId: string; before?: string; }[] = [...out].map(channelId => ({ channelId }));
    for (const [channelId, before] of hiddenChannels) if (!out.has(channelId)) cuts.push({ channelId, before });
    return cuts;
}

/** Whether a result is out of search because of its chat, as searchCuts() counts it */
export function cutFromSearch(message: any) {
    const channelId = message?.channel_id, id = message?.id;
    if (!enabled || !channelId || !id) return false;
    if (searchOff.has(channelId) || searchExcluded.has(channelId)) return true;
    const cutoff = hiddenChannels.get(channelId);
    return cutoff !== undefined && cmpId(id, cutoff) <= 0;
}

/** The chats the Not In filter leaves out of the search being looked at */
export const searchExcludedIds = () => [...searchExcluded];

/** Set the Not In filter. The search runs again, so its sums start again too. */
export function setSearchExcluded(ids: string[]) {
    const next = new Set(ids);
    if (next.size === searchExcluded.size && ids.every(id => searchExcluded.has(id))) return;
    searchExcluded = next;
    version++;
}

/** Whether a conversation is left out of search */
export const isOffSearch = (channelId: string) => searchOff.has(channelId);

/** Every conversation left out of search, for the settings page */
export const offSearch = () => [...searchOff];

/** Leave a conversation out of search, or put it back. Nothing in the chat itself changes. */
export function setOffSearch(channelId: string, off: boolean) {
    if (off === searchOff.has(channelId)) return;
    if (off) searchOff.add(channelId);
    else searchOff.delete(channelId);
    writeNow();
}

/**
 * Whether a search is for a word hidden everywhere. Every result then has the word in it, so
 * there is nothing to show and no point paging through thousands of results to find that out.
 */
export function queryIsHidden(content: unknown) {
    if (!enabled || typeof content !== "string" || !content || allowedChats.size) return false;
    const text = content.toLowerCase();
    // a word with a time frame leaves results outside it to be shown, so those are paged through
    return globalWords.some(word => !wordTimes.has("*|" + word) && text.includes(word));
}

/** Whether a message is hidden by any of the ways one can be. Takes the message, for its words. */
function hiddenAnywhere(message: any) {
    const channelId = message?.channel_id, id = message?.id;
    if (!channelId || !id) return false;

    const cutoff = hiddenChannels.get(channelId);
    if (cutoff !== undefined && cmpId(id, cutoff) <= 0) return true;

    return isHidden(channelId, id) || matchesWord(channelId, message);
}

/**
 * Keep hidden messages out of search results.
 *
 * A search is answered by the server, which has never heard that anything is hidden, so a
 * hidden message would otherwise be one search away. The result is taken out, and so is any
 * hidden message shown around a result for context.
 */
function hideFromSearch(action: any) {
    if (!Array.isArray(action?.data)) return;
    if (!searchFiltering()) return;

    try {
        for (const result of action.data) {
            if (!Array.isArray(result?.messages)) continue;

            let dropped = 0;
            const kept: any[][] = [];

            for (const group of result.messages) {
                if (!Array.isArray(group)) {
                    kept.push(group);
                    continue;
                }

                const hit = group.find(one => one?.hit) ?? group[0];
                if (hit && hiddenInSearch(hit)) {
                    dropped++;
                    continue;
                }

                kept.push(group.filter(one => !one || one === hit || !hiddenAnywhere(one)));
                for (const one of group) if (one?.channel_id) hideQuote(one.channel_id, one);
            }

            result.messages = kept;
            if (typeof result.totalResults === "number") result.totalResults = Math.max(0, result.totalResults - dropped);
        }
    } catch (e) {
        logger.error("Failed to filter a search", e);
    }
}

export function interceptor(action: any) {
    // runs for every dispatched action, so the common case bails on cheap checks
    if (!enabled) return false;
    if (action?.type === "SEARCH_MESSAGES_SUCCESS") {
        hideFromSearch(action);
        return false;
    }
    if (action?.type === "MESSAGE_CREATE") return onCreate(action);
    if (action?.type === "MESSAGE_UPDATE") {
        onUpdate(action);
        return false;
    }
    if (action?.type !== "LOAD_MESSAGES_SUCCESS") return false;
    // one of ours, emptying a channel on purpose - filtering it again achieves nothing
    // and would undo the `hasMoreBefore` it was dispatched with
    if (action[SYNTHETIC]) return false;

    try {
        const messages: Message[] = action.messages ?? [];
        if (!messages.length) return false;

        const { channelId } = action;

        const cutoff = hiddenChannels.get(channelId);
        if (cutoff !== undefined) {
            // keep whatever was sent after you hid it, so the chat carries on as normal
            action.messages = messages.filter(m => cmpId(m.id, cutoff) > 0);
            // there is nothing older worth fetching, but newer is exactly what we keep
            action.hasMoreBefore = false;

            // A jump into the hidden part - from search, a reply or a link - asks for messages
            // around one that is hidden, and every one of them is. Left like that, Discord sits
            // in its "viewing older messages" state over a column of loading placeholders,
            // waiting for newer messages from a spot that has none to show. Load the chat at
            // its newest instead, which is where a chat hidden up to now opens anyway.
            if (!action.messages.length && (action.hasMoreAfter || action.jump?.messageId)) {
                action.hasMoreAfter = false;
                action.jump = undefined;

                // once, so a reload that somehow lands the same way cannot go round again
                const last = rescued.get(channelId) ?? 0;
                if (Date.now() - last > 3000) {
                    rescued.set(channelId, Date.now());
                    setTimeout(() => refresh(channelId), 0);
                }
                return false;
            }

            // and what is kept still answers to the words
            if (wordsFor(channelId).length) {
                for (const message of action.messages) {
                    hideQuote(channelId, message);
                    if (judge(channelId, message)) addRule(channelId, message.id);
                }
            }
            return false;
        }

        if (!needsWork(channelId)) {
            blankPages.delete(channelId);
            return false;
        }

        const words = !!wordsFor(channelId).length;

        let hidden = 0;
        for (const message of messages) {
            if (words) {
                judge(channelId, message);
                hideQuote(channelId, message);
            }
            if (!isHidden(channelId, message.id)) continue;

            addRule(channelId, message.id);
            hidden++;
        }

        if (hidden < messages.length) {
            // this page has something to show, so history behaves entirely as normal
            blankPages.delete(channelId);
            return false;
        }

        // every message on this page is hidden. Discord pages back to fill the viewport,
        // which is how it gets past the stretch, but not indefinitely in a huge channel
        const blanks = (blankPages.get(channelId) ?? 0) + 1;
        blankPages.set(channelId, blanks);

        if (blanks >= MAX_BLANK_PAGES) clampBackfill(channelId);
    } catch (e) {
        logger.error("Failed to process a message load", e);
    }

    return false;
}

/**
 * A new message that a word catches.
 *
 * Someone else's is kept out of the dispatch altogether, the same as on the phone: let through,
 * it would ping, mark the chat unread and pop a notification with the very text being hidden.
 * Your own is let through and hidden on screen instead, since Discord is waiting for it to
 * replace the copy it drew while sending. Returns whether to block the dispatch.
 */
function onCreate(action: any): boolean {
    try {
        const { message } = action;
        const channelId = action.channelId ?? message?.channel_id;
        if (!channelId || !message?.id || !wordsFor(channelId).length) return false;

        hideQuote(channelId, message);
        if (!judge(channelId, message)) return false;

        const mine = message.author?.id && message.author.id === UserStore.getCurrentUser()?.id;
        if (!mine && !action.optimistic) {
            swallowed.add(channelId);
            return true;
        }

        addRule(channelId, message.id);
    } catch (e) {
        logger.error("Failed to check a new message", e);
    }

    return false;
}

/**
 * An edit, or a link preview arriving. Either can bring a word in or take one out, so the
 * message is judged again on what it will say once this lands.
 */
function onUpdate(action: any) {
    try {
        const update = action.message;
        const channelId = update?.channel_id;
        if (!channelId || !update?.id || !wordsFor(channelId).length) return;

        const stored: any = MessageStore.getMessage(channelId, update.id);
        const merged = {
            id: update.id,
            content: update.content ?? stored?.content,
            embeds: update.embeds ?? stored?.embeds,
            message_snapshots: update.message_snapshots ?? stored?.messageSnapshots
        };

        hideQuote(channelId, update);
        if (judge(channelId, merged)) addRule(channelId, update.id);
        else setTimeout(() => dropShown(channelId), 0);
    } catch (e) {
        logger.error("Failed to check an edited message", e);
    }
}

/**
 * Stop a channel pulling any more history.
 *
 * Setting `hasMoreBefore` on the payload does nothing: Discord works it out from how many
 * messages came back, and a page full of hidden ones is still a full page. The flag has to
 * be set on the channel itself, after the load has been applied. Crucially this drops no
 * messages, so unhiding still has everything to put back.
 */
function clampBackfill(channelId: string) {
    if (clamped.has(channelId)) return;
    clamped.add(channelId);

    // the load is still being applied, so flip the flag once it has settled
    setTimeout(() => {
        try {
            const cache: any = MessageCache.getOrCreate(channelId);
            if (!cache || cache.hasMoreBefore === false) return;

            cache.hasMoreBefore = false;
            MessageCache.commit(cache);
            MessageStore.emitChange();
        } catch (e) {
            logger.error("Failed to stop history loading", e);
        }
    }, 0);
}

/**
 * Empty a channel that is already loaded. Local dispatch, no network.
 *
 * `hasMoreBefore` stays off when hiding, so the blank channel doesn't go looking for
 * history to fill itself with, and goes back on when unhiding so it reloads.
 */
function clearLoadedMessages(channelId: string, hasMoreBefore = false) {
    try {
        FluxDispatcher.dispatch({
            [SYNTHETIC]: true,
            type: "LOAD_MESSAGES_SUCCESS",
            channelId,
            messages: [],
            isBefore: false,
            isAfter: false,
            hasMoreBefore,
            hasMoreAfter: false,
            limit: 50
        } as any);
    } catch (e) {
        logger.error("Failed to clear loaded messages", e);
    }
}

/**
 * Reload a channel after unhiding it.
 *
 * Not for the data - nothing was ever removed from the store - but for the scroller. It
 * caches row heights, it measured every hidden row at zero, and it drops rows it believes
 * are empty. Take the rules away and it is left rendering a collapsed list: a stack of
 * bare date headings with nothing underneath them. Only a real reload makes it measure
 * again, and it is asked for on every unhide rather than only after a whole-channel one,
 * because a long hidden range collapses the list exactly the same way.
 *
 * Both loaders are called rather than stopping at the first that exists. A loader can be
 * present and still decline to do anything - a channel that looks loaded and has no more
 * history is exactly the state it skips - and taking "the function was there" as success
 * is what silently swallowed the reload before. Marking it as having more history first is
 * what stops it being skipped.
 */
function refresh(channelId: string) {
    clearLoadedMessages(channelId, true);

    const jumped = callLoader("jumpToPresent", channelId);
    const fetched = callLoader("fetchMessages", channelId);

    // silent when it works; only speaks up if there's nothing to reload with
    if (!jumped && !fetched) {
        logger.warn("Couldn't find Discord's message loader - reopen the channel to reload it");
    }

    if (SelectedChannelStore.getChannelId() !== channelId) return;

    // put the view back at the newest messages once the reload has landed
    requestAnimationFrame(() => {
        const scroller = document.querySelector(SCROLLER) as HTMLElement | null;
        if (scroller) scroller.scrollTop = scroller.scrollHeight;
    });
}

/** Let a channel load history again once nothing in it is hidden */
function releaseBackfill(channelId: string) {
    if (!clamped.delete(channelId)) return;

    try {
        const cache: any = MessageCache.getOrCreate(channelId);
        if (!cache) return;

        cache.hasMoreBefore = true;
        MessageCache.commit(cache);
        MessageStore.emitChange();
    } catch (e) {
        logger.error("Failed to restore history loading", e);
    }
}

/**
 * Hooked to CHANNEL_SELECT. Switching to an already cached channel fires no load, so this
 * is where its rules get applied and the observer follows the new list element.
 */
export function onChannelSelect(channelId: string | null) {
    if (!enabled || !channelId || !needsWork(channelId)) return;

    // the list is rebuilt after this dispatch, so look for it on the next frame
    requestAnimationFrame(() => {
        catchUpChannel(channelId);
        ensureObserver();
    });
}

// ---------------------------------------------------------------- actions

export function hideMessage(channelId: string, messageId: string) {
    remember(channelId, messageId);
    addHidden(channelId, messageId);
    addRule(channelId, messageId);
    writeNow();
}

/**
 * Hide everything between two messages, inclusive.
 *
 * The span is remembered by its endpoints, so it covers messages that aren't loaded yet:
 * scrolling further back, or reopening the channel, keeps hiding them.
 */
export function hideRange(channelId: string, fromId: string, toId: string) {
    addRange(channelId, fromId, toId);
    applyToLoaded(channelId);
    writeNow();
}

export function hideChannel(channelId: string) {
    // everything already sent goes; everything after this moment carries on as normal
    hiddenChannels.set(channelId, snowflakeNow());
    clearLoadedMessages(channelId);
    writeNow();
}

/**
 * Bring back everything hidden in this channel, wholesale or piecemeal.
 *
 * Instant and free: the messages never left the store, so dropping their rules is all it
 * takes. Nothing is refetched, which is also why this can't half-work.
 */
export function showChannel(channelId: string) {
    forgetPreviews(channelId);
    hiddenChannels.delete(channelId);
    hiddenMessages.delete(channelId);
    hiddenRanges.delete(channelId);
    keywords.delete(channelId);
    allowedChats.delete(channelId);
    searchOff.delete(channelId);
    for (const key of [...wordTimes.keys()]) if (key.startsWith(channelId + "|")) wordTimes.delete(key);
    wordHits.delete(channelId);
    swallowed.delete(channelId);
    blankPages.delete(channelId);
    dropRulesFor(channelId);
    releaseBackfill(channelId);
    refresh(channelId);
    // the words for everywhere still reach it once it reloads
    applyToLoaded(channelId);

    writeNow();
}

/** Take every hide off the screen, leaving the lists of what is hidden as they are */
function unpaint() {
    for (const channelId of [...clamped]) releaseBackfill(channelId);
    blankPages.clear();

    appliedRules.clear();
    wordHits.clear();
    rebuildStyle();
    stopObserver();
    const open = SelectedChannelStore.getChannelId();
    if (open) regroup(open);
}

function showEverything() {
    previews = {};
    hiddenMessages.clear();
    hiddenRanges.clear();
    hiddenChannels.clear();
    keywords.clear();
    globalWords = [];
    allowedChats.clear();
    wordTimes.clear();
    searchOff.clear();

    unpaint();
}

/** Undo everything and wipe the saved list */
export function clearAll() {
    const open = SelectedChannelStore.getChannelId();

    const kept = [...swallowed];
    showEverything();
    for (const channelId of kept) if (channelId !== open && enabled) bringBack(channelId, false);
    swallowed.clear();

    // Off, the open chat is already showing all of it - switching off reloaded it - so
    // there is nothing to reload, and nothing should be said to Discord.
    if (open && enabled) refresh(open);

    savePreviews();
    writeNow();
}

// ---------------------------------------------------------------- one at a time, from settings

/** Write down who sent a message and what it said, while Discord still has it */
function remember(channelId: string, messageId: string) {
    const message: any = MessageStore.getMessage(channelId, messageId);
    if (!message) return;

    const text = String(message.content ?? "").replace(/\s+/g, " ").trim()
        || (message.attachments?.length ? "Attachment" : message.embeds?.length ? "Embed" : message.stickerItems?.length ? "Sticker" : "");

    previews[keyFor(channelId, messageId)] = {
        a: message.author?.id ?? "",
        n: message.author?.globalName ?? message.author?.username ?? "",
        t: text.slice(0, 160)
    };
    savePreviews();
}

function forgetPreviews(channelId: string, messageId?: string) {
    const prefix = keyFor(channelId, messageId ?? "");
    for (const key of Object.keys(previews)) if (messageId ? key === prefix : key.startsWith(prefix)) delete previews[key];
    savePreviews();
}

function savePreviews() {
    previewsDisk.save();
}

/** What one hidden message was, from what was written down or from what Discord has loaded */
export function previewOf(channelId: string, messageId: string): Preview | null {
    const saved = previews[keyFor(channelId, messageId)];
    if (saved) return saved;

    const message: any = MessageStore.getMessage(channelId, messageId);
    if (!message) return null;

    return { a: message.author?.id ?? "", n: message.author?.globalName ?? message.author?.username ?? "", t: String(message.content ?? "").slice(0, 160) };
}

/** Everything hidden in one conversation, oldest first, for the list in settings */
export function detailsFor(channelId: string) {
    return {
        messages: [...(hiddenMessages.get(channelId) ?? [])].sort(cmpId),
        ranges: [...(hiddenRanges.get(channelId) ?? [])],
        since: hiddenChannels.get(channelId) ?? null
    };
}

/** Rules for anything in this channel that is no longer hidden are taken out of the sheet */
function dropShown(channelId: string) {
    let dropped = false;

    for (const key of [...appliedRules]) {
        if (!key.startsWith(channelId + ":")) continue;
        if (isHidden(channelId, key.slice(channelId.length + 1))) continue;

        appliedRules.delete(key);
        dropped = true;
    }

    if (!dropped) return;

    regroup(channelId);
    rebuildStyle();
    if (appliedRules.size) scheduleSweep();
    else stopObserver();
}

/** Everything hidden in one chat as it is now, so it can be put back exactly - for Ctrl+Z */
export function snapshotChat(channelId: string) {
    return {
        messages: new Set(hiddenMessages.get(channelId) ?? []),
        ranges: (hiddenRanges.get(channelId) ?? []).map(range => [...range] as Range),
        cutoff: hiddenChannels.get(channelId),
        words: wordsOf(channelId),
        search: searchOff.has(channelId),
        previews: Object.fromEntries(Object.entries(previews).filter(([key]) => key.startsWith(channelId + ":")))
    };
}

/** Put a chat's hides back to a snapshot, showing and hiding whatever that changes */
export function restoreChat(channelId: string, snap: ReturnType<typeof snapshotChat>) {
    const wholeBefore = hiddenChannels.get(channelId);

    if (snap.messages.size) hiddenMessages.set(channelId, new Set(snap.messages));
    else hiddenMessages.delete(channelId);
    if (snap.ranges.length) hiddenRanges.set(channelId, snap.ranges);
    else hiddenRanges.delete(channelId);
    if (snap.cutoff !== undefined) hiddenChannels.set(channelId, snap.cutoff);
    else hiddenChannels.delete(channelId);
    if (snap.search) searchOff.add(channelId);
    else searchOff.delete(channelId);

    for (const key of Object.keys(previews)) if (key.startsWith(channelId + ":")) delete previews[key];
    Object.assign(previews, snap.previews);
    savePreviews();

    // This chat's words only: the ones for everywhere are not this chat's to put back.
    // setWords writes the list, and shows or hides whatever the words change.
    const now = wordsOf(channelId);
    const ownOf = (words: Words) => JSON.stringify([words.here, words.allowed, Object.entries(words.spans ?? {}).filter(([key]) => key.startsWith("here|"))]);
    if (snap.words && ownOf(snap.words) !== ownOf(now)) {
        const allSpans = Object.entries(now.spans ?? {}).filter(([key]) => key.startsWith("all|"));
        const hereSpans = Object.entries(snap.words.spans ?? {}).filter(([key]) => key.startsWith("here|"));
        setWords(channelId, { ...snap.words, everywhere: now.everywhere, spans: Object.fromEntries([...allSpans, ...hereSpans]) });
    }

    dropShown(channelId);
    applyToLoaded(channelId);
    if (wholeBefore !== snap.cutoff) {
        blankPages.delete(channelId);
        releaseBackfill(channelId);
        refresh(channelId);
    }

    writeNow();
}

/** Bring back one hidden message */
export function showMessage(channelId: string, messageId: string) {
    const ids = hiddenMessages.get(channelId);
    if (!ids?.delete(messageId)) return;
    if (!ids.size) hiddenMessages.delete(channelId);

    forgetPreviews(channelId, messageId);
    dropShown(channelId);
    writeNow();
}

/** Bring back one hidden stretch */
export function showRange(channelId: string, from: string, to: string) {
    const left = (hiddenRanges.get(channelId) ?? []).filter(([a, b]) => a !== from || b !== to);
    if (left.length) hiddenRanges.set(channelId, left);
    else hiddenRanges.delete(channelId);

    dropShown(channelId);
    writeNow();
}

/** Bring back a conversation hidden as a whole, leaving single messages and stretches hidden */
export function showWhole(channelId: string) {
    if (!hiddenChannels.delete(channelId)) return;

    blankPages.delete(channelId);
    releaseBackfill(channelId);
    refresh(channelId);
    writeNow();
}

// ---------------------------------------------------------------- lifecycle

/**
 * Goes up on every start and stop. A start still reading the list checks it is the latest one
 * before catching up: off and on again meanwhile is a second start, and that one catches up.
 */
let runs = 0;

export async function startStore() {
    const mine = ++runs;

    if (!styleEl) {
        styleEl = document.createElement("style");
        styleEl.id = "vc-custom-hide-messages";
        document.head.appendChild(styleEl);
    }

    /*
     * Switched on before the saved list is read, deliberately. Reading it is a trip to IndexedDB,
     * and a channel can finish loading inside that window; the interceptor simply finds
     * nothing hidden and lets it through, which is correct, and `catchUpAll` below then
     * hides it. The alternative - enabling afterwards - also leaves messages showing but
     * with nothing to repair it.
     */
    enabled = true;

    await load();
    if (mine === runs) catchUpAll();
}

export function stopStore() {
    enabled = false;
    runs++;

    const whole = [...new Set([...hiddenChannels.keys(), ...swallowed])];
    swallowed.clear();
    const open = SelectedChannelStore.getChannelId();

    // Off the screen, but still on the lists: switching off and on again - by hand, by
    // Screen Share Protection, or by a sync - should hide the same things again, and with
    // "Keep after restart" off memory is the only place they are written down.
    unpaint();

    // Switching off has to show the real chat now, not the next time it is opened. Single
    // messages and ranges were only ever hidden by a style, which is gone with the rest. A
    // chat hidden whole is different: its messages were dropped as they loaded, so there is
    // nothing on screen to reveal until it is loaded again. The open one is loaded straight
    // away. The others are forgotten rather than emptied - a chat left holding nothing looks
    // like a chat with nothing in it, where one Discord has no copy of is simply fetched the
    // next time you go to it.
    for (const channelId of whole) {
        try {
            if (channelId === open) refresh(channelId);
            else (MessageCache as any).clear(channelId);
        } catch (e) {
            logger.error("Could not reload a chat after switching off", e);
        }
    }

    styleEl?.remove();
    styleEl = null;
}
