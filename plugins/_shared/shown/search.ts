/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { ChannelStore } from "@webpack/common";

import { truly } from "../answers";
import { guarded } from "../guard";
import { compareIds } from "../snowflake";
import { storeNamed } from "../stores";
import { asShown, each, isAway, realOf, shownVersion } from "./parts";

/**
 * What a search finds.
 *
 * Discord's server looks through the messages, and it only knows what was really sent. So here
 * anything made up, and anything that shows another text, is looked through as well, and what is
 * hidden is left out.
 */

/** The results on a page. Discord always asks for this many */
const PAGE = 25;

type Query = Record<string, any>;

/** How to search, rather than what for */
const HOW = new Set(["sort_by", "sort_order", "include_nsfw", "search_session_id", "search_query_id", "offset", "limit", "cursor"]);

const listOf = (value: any): any[] => Array.isArray(value) ? value : [value];

/** Everything a message says: its own text, and that of what is forwarded in it */
const textOf = (message: any) =>
    [message.content, ...(message.messageSnapshots ?? []).map((one: any) => one?.message?.content)].join("\n").toLowerCase();

const says = (message: any, content: string) => {
    const text = textOf(message);
    return content.toLowerCase().replaceAll("\"", " ").split(/\s+/).every(word => text.includes(word));
};

const hasFile = (kind: string) => (message: any) => !!message.attachments?.some((file: any) => String(file?.content_type).startsWith(kind));

const HAS: Record<string, (message: any) => boolean> = {
    link: message => /https?:\/\//i.test(textOf(message)),
    embed: message => !!message.embeds?.length,
    file: message => !!message.attachments?.length,
    image: hasFile("image/"),
    video: hasFile("video/"),
    sound: hasFile("audio/"),
    sticker: message => !!message.stickerItems?.length,
    poll: message => !!message.poll,
    snapshot: message => !!message.messageSnapshots?.length
};

const TYPES: Record<string, (message: any) => boolean> = {
    user: message => !message.webhookId && !message.author?.bot,
    bot: message => !!message.author?.bot,
    webhook: message => !!message.webhookId
};

/** Whether a message has one of these on it. With a minus in front, whether it does not */
const isOneOf = (table: Record<string, (message: any) => boolean>, wanted: any, message: any) => listOf(wanted).some(name =>
    String(name).startsWith("-") ? table[String(name).slice(1)]?.(message) === false : !!table[name]?.(message));

const CHECKS: Record<string, (message: any, wanted: any) => boolean> = {
    content: says,
    author_id: (message, ids) => listOf(ids).includes(message.author?.id),
    channel_id: (message, ids) => listOf(ids).includes(message.channel_id),
    mentions: (message, ids) => !!message.mentions?.some((one: any) => listOf(ids).includes(one?.id ?? one)),
    pinned: (message, is) => listOf(is).some(one => String(one) === String(!!message.pinned)),
    author_type: (message, types) => isOneOf(TYPES, types, message),
    has: (message, things) => isOneOf(HAS, things, message),
    min_id: (message, id) => compareIds(message.id, String(id)) > 0,
    max_id: (message, id) => compareIds(message.id, String(id)) < 0
};

/** Whether a search finds a message. One with a filter that is not known here does not */
export const finds = (query: Query, message: any) => Object.entries(query).every(([name, wanted]) =>
    HOW.has(name) || wanted === undefined || wanted === null || wanted === "" || (Array.isArray(wanted) && !wanted.length)
    || !!CHECKS[name]?.(message, wanted));

/** Whether a message is left out: hidden, or only out of search */
function isOut(message: any): boolean {
    let out = isAway(message);
    each("skips", skips => void (out ||= skips(message)));
    return out;
}

/** Whether a result was found for a text that it shows another one in place of */
const saysNoMore = (as: any, query: Query | null) =>
    !!query?.content && as.content !== realOf(as).content && !says(as, String(query.content));

/** A search is of one chat, of one server, or of all DMs */
function isIn(searchId: string, channelId: string): boolean {
    if (searchId === channelId) return true;

    const channel = ChannelStore.getChannel(channelId);
    return !!channel && (searchId === "DMS" ? !channel.guild_id : channel.guild_id === searchId);
}

const queryOf = (searchId: string): Query | null => storeNamed("SearchQueryStore")?.getSearchResultsQuery?.(searchId) ?? null;
const offsetOf = (searchId: string): number => storeNamed("SearchQueryStore")?.getSearchResultsOffset?.(searchId) ?? 0;

/** What Discord's server gets wrong about a search: what else it would find, and what it found that does not say it any more */
function unknownTo(searchId: string, query: Query | null) {
    const added: any[] = [];
    const gone = new Set<string>();
    if (!query) return { added, gone };

    const made: any[] = [];
    each("findable", findable => void made.push(...findable()));
    const other: any[] = [];
    each("rewritten", rewritten => void other.push(...rewritten()));

    if (made.length && guarded()) {
        for (const message of made) {
            if (!isIn(searchId, message.channel_id)) continue;
            const as = asShown(message);
            if (!isOut(as) && finds(query, as)) added.push(as);
        }
    }

    for (const message of other) {
        if (!isIn(searchId, message.channel_id)) continue;
        const as = asShown(message);
        const did = finds(query, message);
        const does = finds(query, as) && !isOut(as);
        if (does && !did) added.push(as);
        if (did && !does) gone.add(message.id);
    }

    return { added, gone };
}

/** Where each page ended that was looked at, by where the next one starts. Of the last search in each place */
const looked = new Map<string, { what: string; ends: Map<number, string>; }>();

function endsOf(searchId: string, query: Query) {
    const { search_session_id: _s, search_query_id: _q, offset: _o, ...rest } = query;
    const what = JSON.stringify(rest);

    let here = looked.get(searchId);
    if (here?.what !== what) looked.set(searchId, here = { what, ends: new Map() });
    return here.ends;
}

/** The ones among these that belong on this page */
function onThisPage(added: any[], list: any[], searchId: string, query: Query, offset: number): any[] {
    // Nothing says how well these fit, so they come first
    if (query.sort_by === "relevance") return offset ? [] : added;

    const down = query.sort_order === "asc" ? 1 : -1;
    const isAfter = (a: string, b: string) => compareIds(a, b) * down > 0;

    const ends = endsOf(searchId, query);
    const last = list.at(-1)?.id;
    if (last) ends.set(offset + PAGE, last);

    const start = offset ? ends.get(offset) ?? list[0]?.id : undefined;
    const isLast = offset + PAGE >= (truly("SearchMessageStore", "getTotalCount", searchId) ?? 0);

    return added.filter(({ id }) => (!start || isAfter(id, start)) && (isLast || !last || isAfter(last, id)));
}

const made = new WeakMap<object, { at: number; asked: string; as: any[]; }>();

/** The results of a search as they show */
export function asFound(list: any, searchId: string): any {
    // Nothing yet
    if (!Array.isArray(list)) return list;

    const query = queryOf(searchId);
    const offset = offsetOf(searchId);
    const at = shownVersion();
    const asked = JSON.stringify([searchId, query, offset]);

    const before = made.get(list);
    if (before?.at === at && before.asked === asked) return before.as;

    const kept = list.map(asShown).filter(as => !isOut(as) && !saysNoMore(as, query));
    const { added } = unknownTo(searchId, query);
    const more = query ? onThisPage(added, list, searchId, query, offset).filter(({ id }) => !kept.some(one => one.id === id)) : [];

    let as = [...more, ...kept];
    if (more.length && query!.sort_by !== "relevance") {
        const down = query!.sort_order === "asc" ? 1 : -1;
        as.sort((a, b) => compareIds(a.id, b.id) * down);
    }
    if (as.length === list.length && as.every((one, i) => one === list[i])) as = list;

    made.set(list, { at, asked, as });
    return as;
}

/** How many a search found */
export function countFound(total: any, searchId: string): any {
    const list = truly("SearchMessageStore", "getMessages", searchId);
    if (typeof total !== "number" || !Array.isArray(list)) return total;

    const query = queryOf(searchId);
    const { added, gone } = unknownTo(searchId, query);
    for (const message of list) {
        const as = asShown(message);
        if (isOut(as) || saysNoMore(as, query)) gone.add(message.id);
    }

    return Math.max(0, total - gone.size) + added.length;
}
