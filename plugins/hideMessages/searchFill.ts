/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { Logger } from "@utils/Logger";
import { find } from "@webpack";
import { ChannelStore, RestAPI } from "@webpack/common";

import { settings } from "./settings";
import { cutFromSearch, hiddenInSearch, hidesVersion, queryIsHidden, searchCuts, searchFiltering } from "./store";

/**
 * Full pages of search results, with the hidden ones left out.
 *
 * Search is answered by the server, a page of 25 at a time, and the server has never heard of
 * anything being hidden. Taking hidden results out of a page after it arrives leaves it short -
 * a page of 8, or an empty one, under a count that says there are thousands - which is the
 * plainest sign there is that something is being kept from view. So a page that loses results
 * is topped up from the ones after it before Discord ever sees it, and the next page is asked
 * for from where this one really ended, not from where Discord thinks it did.
 *
 * Those are extra searches sent to Discord, sometimes dozens for one page, so this is off
 * unless it is asked for. Without it hidden results are still taken out, on the dispatch, and
 * a page can just be short.
 *
 * Done at the request, not on the dispatch: by the dispatch the page has already been fetched,
 * and there is no asking for more.
 *
 * Chats that are out of search as a block - left out of it, or hidden whole - are the case
 * that topping up alone can't keep up with: one busy chat can own thousands of results in a
 * row. Search can't leave a chat out, but it can count one, so for those the count is taken
 * off exactly, and a run of their results is stepped over by counting rather than read through.
 */

const logger = new Logger("HideMessages");

/** Pages read at once when topping one up */
const BATCH = 4;

/**
 * The most pages read to fill one, past the first. Search is rate limited, so this is a
 * ceiling, not a target: most pages need none. Runs of a chat out of search are stepped over
 * by counting instead and don't come out of this.
 */
const MAX_PAGES = 40;

/** How many times a page may step over a run of results from chats out of search */
const MAX_JUMPS = 8;

/** Requests to search in flight at once, so filling a page never trips the rate limit */
const IN_FLIGHT = 4;

/**
 * More chats than this, each needing its own count at every step, and runs are read through
 * instead of stepped over. Chats with only a few results are counted once and don't come into it.
 */
const MAX_GROUPS = 8;

/**
 * Discord's two kinds of search request: the one with "tabs" of results by POST, which DMs and
 * servers use, and the older one by GET. Both page by offset, and both send through `makeRequest`.
 */
const isTabs = (m: any) => typeof m === "function" && m.prototype?.getEndpoint && m.prototype?.makeRequest
    && String(m.prototype.getEndpoint).includes("SEARCH_TABS") && String(m.prototype.makeRequest).includes(".post(");
const isLegacy = (m: any) => typeof m === "function" && m.prototype?.getEndpoint && m.prototype?.makeRequest
    && String(m.prototype.getEndpoint).includes("SEARCH_CHANNEL") && String(m.prototype.makeRequest).includes(".get(");

/** Snowflakes are numeric strings of varying length, so compare length first */
function cmpId(a: string, b: string) {
    if (a.length !== b.length) return a.length - b.length;
    return a < b ? -1 : a > b ? 1 : 0;
}

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

// ---------------------------------------------------------------- sending

let inFlight = 0;
const waiting: (() => void)[] = [];

async function slot<T>(run: () => Promise<T>): Promise<T> {
    while (inFlight >= IN_FLIGHT) await new Promise<void>(resolve => waiting.push(resolve));
    inFlight++;
    try {
        return await run();
    } finally {
        inFlight--;
        waiting.shift()?.();
    }
}

/** A request of our own: waits its turn, and waits out a rate limit rather than failing on it */
async function send(original: (opts: any) => any, req: any, opts: any): Promise<any> {
    for (let attempt = 0; ; attempt++) {
        const res = await slot(() => Promise.resolve(original.call(req, opts)).catch(e => e));
        if (res?.status === 429 && attempt < 3) {
            await sleep((Number(res.body?.retry_after) || 1) * 1000 + 100);
            continue;
        }
        return res;
    }
}

// ---------------------------------------------------------------- the two kinds of request

/** What one kind of request holds, read and written the same way for both */
interface Shape {
    query(req: any): Record<string, any>;
    limit(req: any): number;
    withOffset(req: any, offset: number): any;
    results(res: any): any[] | undefined;
    total(res: any): number | undefined;
    set(res: any, results: any[], total: number): void;
}

/** One tab of a tabs request; a request for several at once is filled for this tab only */
const tabsShape = (name: string): Shape => ({
    query: req => ({ ...req.payload, tabs: undefined, tab: name, ...req.payload?.tabs?.[name] }),
    limit: req => req.payload.tabs[name]?.limit ?? 25,
    withOffset: (req, offset) => ({ ...req, payload: { ...req.payload, tabs: { [name]: { ...req.payload.tabs[name], offset } } } }),
    results: res => res?.body?.tabs?.[name]?.messages,
    total: res => res?.body?.tabs?.[name]?.total_results,
    set: (res, results, total) => {
        const tab = res.body.tabs[name];
        tab.messages = results;
        tab.total_results = total;
    }
});

/** A server or one chat: the older request, always 25 to a page */
const LEGACY: Shape = {
    query: req => ({ ...req.query }),
    limit: () => 25,
    withOffset: (req, offset) => ({ ...req, query: { ...req.query, offset } }),
    results: res => res?.body?.messages,
    total: res => res?.body?.total_results,
    set: (res, results, total) => {
        res.body.messages = results;
        res.body.total_results = total;
    }
};

/** A copy of a request with some of it changed, leaving Discord's own untouched */
const copyOf = (req: any, fields: any) => Object.assign(Object.create(Object.getPrototypeOf(req)), fields);

const hitOf = (group: any) => (Array.isArray(group) ? group.find(m => m?.hit) ?? group[0] : group);

// ---------------------------------------------------------------- one search

/** A chat out of search as a block, counted on its own */
interface Group {
    ids: string[];
    /** only results up to this message id, inclusive, are out */
    before?: string;
    /** all its results in this search, once counted */
    total?: number;
    /** a result id that all of the chat's results are newer than: from there on it counts in full without asking */
    doneBy?: string;
    /** its newest results, newest first: all of them when there are only a few, so they count without asking */
    known?: string[];
}

interface Session {
    /** where a page Discord asks for really starts: offset it asked for -> offset sent */
    starts: Map<number, number>;
    /** ids of results hidden one by one (not with their whole chat) seen so far */
    hidden: Set<string>;
    /** how many can be shown in all, once a page has reached the end */
    exact?: number;
    /** pages already fetched, by the offset they start at */
    pages: Map<number, Promise<any[] | null>>;
    /** the chats out of search, when they can be counted */
    groups: Group[] | null;
    /** results in those chats, all told and newer than a given id */
    cut?: Promise<number | null>;
    ranks: Map<string, Promise<number | null>>;
    /** the hides these sums were made with */
    version: number;
}

/** One per search, so paging back and forth lands where it did before */
const sessions = new Map<string, Session>();

/**
 * One search, whatever page: the request minus the things that change from page to page. The
 * hides are not part of it: hiding something mid-search, or a sync bringing in the phone's
 * hides, keeps where each page started, so Next carries on from where the last page ended
 * rather than starting the sums over and showing results already passed.
 */
function keyOf(endpoint: string, query: Record<string, any>) {
    const { offset: _o, limit: _l, attempts: _a, search_query_id: _q, search_session_id: _s, ...rest } = query;
    return `${endpoint}|${JSON.stringify(rest)}`;
}

/**
 * The chats whose results can be counted out of a DMs search, one count each: search asked to
 * count several chats at once counts only one of them. A chat hidden whole is counted up to
 * when it was hidden, unless nothing has been sent there since.
 *
 * Counting needs the results in date order, newest first, Discord's default: by relevance, or
 * oldest first, "newer than" says nothing about where a result sits.
 */
function groupsFor(req: any, query: any): Group[] | null {
    if (req.searchType !== "DMS") return null;
    if ((query.sort_by ?? "timestamp") !== "timestamp" || (query.sort_order ?? "desc") !== "desc") return null;

    const groups: Group[] = [];
    for (const { channelId, before } of searchCuts()) {
        const channel: any = ChannelStore.getChannel(channelId);
        if (channel?.guild_id) continue;

        const last = channel?.lastMessageId ?? channel?.last_message_id;
        groups.push(!before || (last && cmpId(last, before) <= 0) ? { ids: [channelId] } : { ids: [channelId], before });
    }

    return groups.length ? groups : null;
}

/**
 * How many results one chat holds, newer than `newer` if given.
 *
 * Counted with the chat's own search, not the DMs search narrowed to it: the DMs search
 * quietly drops a DM that is closed from its list of chats, and with none left answers for
 * every chat at once. A chat's own search counts it whether it is open or not.
 */
async function countGroup(req: any, name: string, group: Group, newer?: string): Promise<{ total: number; ids: string[]; }> {
    const tab = req.payload.tabs[name];
    const [id] = group.ids;
    const none = { total: 0, ids: [] };
    if (Array.isArray(req.payload.channel_ids) && !req.payload.channel_ids.includes(id)) return none;

    // the search's own date filters still apply, and ours narrow them
    let min: string | undefined = tab.min_id, max: string | undefined = tab.max_id;
    if (newer && (!min || cmpId(newer, min) > 0)) min = newer;
    const end = group.before && String(BigInt(group.before) + 1n);
    if (end && (!max || cmpId(end, max) < 0)) max = end;
    if (min && max && cmpId(min, max) >= 0) return none;

    // the rest of what was searched for - the words, from, has, mentions - asked the same way
    const { sort_by: _b, sort_order: _o, offset: _f, limit: _l, cursor: _c, min_id: _n, max_id: _x, ...filters } = tab;
    // the first count takes a page of the newest along, which is all of a chat with only a few
    const query: Record<string, any> = { ...filters, include_nsfw: true, limit: newer ? 1 : 25 };
    if (min) query.min_id = min;
    if (max) query.max_id = max;

    for (let attempt = 0; ; attempt++) {
        const res: any = await slot(() => RestAPI.get({ url: `/channels/${id}/messages/search`, query, retries: 0 }).catch(e => e));
        if (res?.status === 429 && attempt < 3) {
            await sleep((Number(res.body?.retry_after) || 1) * 1000 + 100);
            continue;
        }
        // 202 is a chat still being indexed: no count yet
        if (res?.status !== 200 || typeof res.body?.total_results !== "number") throw new Error(`count failed: ${res?.status}`);
        const ids = (res.body.messages ?? []).map((group: any) => String(hitOf(group)?.id ?? "")).filter(Boolean);
        return { total: res.body.total_results, ids };
    }
}

/** Counting can't be trusted for this search: it is read through instead */
function distrust(session: Session, why: unknown) {
    if (session.groups) logger.warn("Couldn't count the chats out of search; reading through them instead", why);
    session.groups = null;
}

/**
 * Results in every chat out of search, or null if they can't be counted. With `newer`, only
 * those newer than that result, which is how many come before it in a search newest first.
 *
 * Only chats with results in this search are asked again, and only until all of a chat's
 * results are found to be newer: past that point it holds its whole count.
 */
async function countCut(session: Session, req: any, name: string, newer?: string): Promise<number | null> {
    if (!session.groups) return null;

    if (newer === undefined) {
        try {
            const { groups } = session;
            const counts = await Promise.all(groups.map(group => countGroup(req, name, group)));
            groups.forEach((group, i) => {
                group.total = counts[i].total;
                group.known = counts[i].ids;
            });
            if (session.groups) session.groups = groups.filter(group => group.total);
            return counts.reduce((a, b) => a + b.total, 0);
        } catch (e) {
            distrust(session, e);
            return null;
        }
    }

    if (await session.cut === null) return null;
    const { groups } = session;
    if (!groups) return null;

    try {
        const counts = await Promise.all(groups.map(async group => {
            if (group.doneBy && cmpId(newer, group.doneBy) <= 0) return group.total!;
            // every result newer than the oldest one known is known
            const known = group.known ?? [];
            if (known.length && (known.length >= group.total! || cmpId(newer, known[known.length - 1]) >= 0))
                return known.filter(id => cmpId(id, newer) > 0).length;
            const { total: count } = await countGroup(req, name, group, newer);
            // more newer than some result than there are in all: the two searches disagree
            if (count > group.total!) throw new Error("a count came out over the chat's total");
            if (count === group.total && (!group.doneBy || cmpId(newer, group.doneBy) > 0)) group.doneBy = newer;
            return count;
        }));
        return counts.reduce((a, b) => a + b, 0);
    } catch (e) {
        distrust(session, e);
        return null;
    }
}

/**
 * Where to start the page that begins at `offset` in Discord's eyes, when it hasn't been
 * reached by Next and Previous: estimated from how much has been taken out per result so far,
 * or from the counts, near enough that the pages around it read as a continuous list.
 */
function startOf(session: Session, offset: number, total: number, cut: number | null) {
    const known = session.starts.get(offset);
    if (known !== undefined) return known;

    let from = 0, to = 0;
    for (const [shown, sent] of session.starts) {
        if (shown <= offset && shown >= from) {
            from = shown;
            to = sent;
        }
    }

    const ratio = from ? to / from : cut && total > cut ? total / (total - cut) : 1;
    return Math.max(offset, Math.round(to + (offset - from) * ratio));
}

async function fill(req: any, opts: any, original: (opts: any) => any, shape: Shape, name: string | null, prefetched?: any) {
    const query = shape.query(req);
    const limit = shape.limit(req);
    const asked = Number(query.offset) || 0;
    const key = keyOf(String(req.getEndpoint?.() ?? ""), query);

    let session = sessions.get(key);
    if (!session) {
        // only the last few searches are worth paging back into
        if (sessions.size >= 20) sessions.delete(sessions.keys().next().value!);
        sessions.set(key, session = {
            starts: new Map([[0, 0]]),
            hidden: new Set(),
            pages: new Map(),
            groups: name ? groupsFor(req, query) : null,
            ranks: new Map(),
            version: hidesVersion()
        });
    }
    const s = session;

    // The hides changed since this search was last paged: where pages up to this one started
    // still stands, so Next carries on from here; further on, and every sum, is made again with
    // the hides as they are now. A change that sends search back to page 1 starts it over.
    if (s.version !== hidesVersion()) {
        s.version = hidesVersion();
        for (const shown of [...s.starts.keys()]) if (shown > asked) s.starts.delete(shown);
        s.hidden = new Set();
        s.exact = undefined;
        s.groups = name ? groupsFor(req, query) : null;
        s.cut = undefined;
        s.ranks = new Map();
    }

    if (name && s.groups && !s.cut) s.cut = countCut(s, req, name);

    const known = s.starts.get(asked);
    const exactStart = known !== undefined;

    // Pages are only ever asked for where Discord would ask, every `limit` results. Search
    // answers an offset in between with results that don't line up with the pages around it -
    // some twice, some never - so a page that starts partway is read from the one it is in.
    const align = (offset: number) => Math.floor(offset / limit) * limit;

    // Discord's own request: sent as it is, so whatever it does on failure is what Discord expects
    // A rate limit - most likely from the pages read just before - is waited out, not handed on.
    const fetchFirst = async (offset: number) => {
        const page = copyOf(req, shape.withOffset(req, align(offset)));
        for (let attempt = 0; ; attempt++) {
            try {
                return await slot(() => Promise.resolve(original.call(page, opts)));
            } catch (e: any) {
                if (e?.status !== 429 || attempt >= 3) throw e;
                await sleep((Number(e.body?.retry_after) || 1) * 1000 + 100);
            }
        }
    };

    let first: any, firstAt: number;
    if (prefetched) {
        first = prefetched;
        firstAt = known ?? asked;
    } else if (exactStart || !s.cut) {
        firstAt = known ?? startOf(s, asked, 0, null);
        first = await fetchFirst(firstAt);
    } else {
        // A jump to a far page: where it starts is guessed from the counts, which want the total
        const total0 = await pageTotal(s, req, original, opts, shape);
        firstAt = startOf(s, asked, total0 ?? 0, await s.cut);
        first = await fetchFirst(firstAt);
    }

    // Not a page of results - still indexing, rate limited, failed: Discord handles those
    const firstPage = shape.results(first);
    if (first?.status !== 200 || !Array.isArray(firstPage)) return first;

    if (prefetched) firstAt = align(firstAt);
    s.pages.set(align(firstAt), Promise.resolve(firstPage));
    const firstList = firstPage.slice(firstAt - align(firstAt));

    const total = shape.total(first) ?? 0;

    // Every result has the hidden word in it, so none of them can be shown
    if (queryIsHidden(query.content)) {
        shape.set(first, [], 0);
        return first;
    }

    /** The page of results starting at an offset, a multiple of `limit`, fetched once */
    const pageAt = (offset: number): Promise<any[] | null> => {
        let page = s.pages.get(offset);
        if (!page) {
            page = send(original, copyOf(req, shape.withOffset(req, offset)), opts)
                .then(res => {
                    const list = shape.results(res);
                    return res?.status === 200 && Array.isArray(list) ? list : null;
                })
                .catch(() => null);
            s.pages.set(offset, page);
        }
        return page;
    };

    /** How many results before this offset, a multiple of `limit`, can be shown, counting only chats out of search */
    const shownBefore = async (offset: number): Promise<number | null> => {
        if (offset >= total) return null;
        const hit = hitOf((await pageAt(offset))?.[0]);
        if (!hit?.id || !name) return null;

        let rank = s.ranks.get(hit.id);
        if (!rank) s.ranks.set(hit.id, rank = countCut(s, req, name, String(hit.id)));
        const cut = await rank;
        if (cut === null) return null;
        // more out than come before it at all: the counts don't match this search
        if (cut > offset) {
            distrust(s, new Error("more counted out than came before"));
            return null;
        }
        return offset - cut;
    };

    /**
     * From `at`, a run of results from chats out of search: find how far it goes by counting,
     * and return where to carry on reading. Steps of 4 and 16 pages are counted, then 64 and
     * 256, again from the furthest that still has nothing to show, until one does; then
     * the gap between is halved down to the few pages where something first shows.
     */
    /** below here, a count has already shown something to show, so reading on beats counting again */
    let showsBy = -1;

    const stepOver = async (at: number): Promise<number> => {
        if (!s.groups || await s.cut === null || !s.groups) return at;
        // only chats with more results than were taken along with the first count need asking again
        if (s.groups.filter(group => (group.known?.length ?? 0) < (group.total ?? 0)).length > MAX_GROUPS) return at;
        const here = await shownBefore(at);
        if (here === null) return at;

        // `from` has nothing to show before it past `at`; something shows before `until`
        let from = at;
        let until: number | null = null;

        for (let jumps = 0; jumps < MAX_JUMPS && until === null; jumps++) {
            // near first, as most runs are a few pages; further only if those had nothing to show
            const steps = (jumps % 2 ? [64, 256] : [4, 16]).map(pages => from + pages * limit).filter(to => to < total);
            if (!steps.length) break;

            const there = await Promise.all(steps.map(shownBefore));
            if (!s.groups) return at;

            // what can be shown only ever adds up further on; if it doesn't, the counts are off
            if (there.some((n, i) => n !== null && n < (i ? there[i - 1] ?? here : here))) {
                distrust(s, new Error("counts went backwards"));
                return at;
            }

            let i = 0;
            for (; i < steps.length && there[i] === here; i++) from = steps[i];
            if (i < steps.length) until = steps[i];
        }

        if (until !== null) {
            let end = until;
            // down to a few pages, which reading at once gets through faster than halving again
            while (end - from > BATCH * limit) {
                const mid = from + Math.floor((end - from) / limit / 2) * limit;
                const n = await shownBefore(mid);
                if (!s.groups) return from;
                if (n === here) from = mid;
                else end = mid;
            }
            showsBy = end;
        }

        return from;
    };

    const kept: any[] = [];
    let at = firstAt;
    let pages = 0;
    let list: any[] = firstList;
    /** how many results the page `list` comes from had, which says whether it was the last */
    let pageLength = firstPage.length;
    let queue: Promise<any[] | null>[] = [];
    let queuedTo = align(firstAt) + limit;

    for (;;) {
        const listStart = at;
        let cutOnly = list.length > 0;
        for (const group of list) {
            at++;
            const hit = hitOf(group);
            if (hit && hiddenInSearch(hit)) {
                if (!cutFromSearch(hit)) {
                    s.hidden.add(String(hit.id));
                    cutOnly = false;
                }
                continue;
            }

            cutOnly = false;
            kept.push(group);
            if (kept.length === limit) break;
        }

        // the end only once this batch was used up: a page that filled partway through the
        // last batch still has results after it
        const usedUp = at - listStart === list.length;
        const ended = usedUp && (pageLength < limit || at >= total);
        if (kept.length >= limit || ended || pages >= MAX_PAGES) {
            if (ended) {
                // The last page: the count is now exact, and stays so for this search. Only
                // from a page whose start is known, not estimated, and never past the end.
                if (exactStart) s.exact = Math.min(s.exact ?? Infinity, asked + kept.length);
                shape.set(first, kept, s.exact ?? asked + kept.length);
                return first;
            }
            break;
        }

        // a run of results from chats out of search: step over it rather than read it
        if (cutOnly && s.groups && at % limit === 0 && at >= showsBy) {
            const to = await stepOver(at);
            if (to !== at) {
                at = to;
                queue = [];
                queuedTo = at;
            }
        }

        // read ahead a few pages at once, in order; inside a run of chats out of search, one
        // at a time, as counting is likely to step past the rest
        const ahead = cutOnly && s.groups && at >= showsBy ? 1 : BATCH;
        while (queue.length < ahead && queuedTo < total && pages + queue.length < MAX_PAGES) {
            queue.push(pageAt(queuedTo));
            queuedTo += limit;
        }
        if (!queue.length) break;

        pages++;
        const next = await queue.shift()!;
        if (!next) break;
        list = next;
        pageLength = next.length;
    }

    s.starts.set(asked + limit, at);

    const cut = s.cut ? await s.cut : null;
    const estimate = total - (cut ?? 0) - s.hidden.size;
    shape.set(first, kept, s.exact ?? Math.max(asked + kept.length, estimate));
    return first;
}

/** The total of a search, from its first page, fetched once */
async function pageTotal(s: Session, req: any, original: any, opts: any, shape: Shape): Promise<number | null> {
    const res = await send(original, copyOf(req, shape.withOffset(req, 0)), opts).catch(() => null);
    const list = shape.results(res);
    if (res?.status !== 200 || !Array.isArray(list)) return null;
    if (!s.pages.has(0)) s.pages.set(0, Promise.resolve(list));
    return shape.total(res) ?? null;
}

// ---------------------------------------------------------------- patching

const patched: { proto: any; original: any; }[] = [];

export function startSearchFill() {
    if (patched.length) return;

    for (const [filter, tabs] of [[isTabs, true], [isLegacy, false]] as const) {
        let Class: any;
        try {
            Class = find(filter, { isIndirect: true });
        } catch {
            Class = null;
        }
        if (!Class) {
            logger.warn("Couldn't find Discord's search request; search pages may come up short");
            continue;
        }

        const proto = Class.prototype;
        const original = proto.makeRequest;

        // The property itself is replaced: `fetch` calls it as this.makeRequest, which a
        // wrapper put anywhere else would never see.
        proto.makeRequest = function (this: any, opts: any) {
            if (!settings.store.fillSearch || !searchFiltering()) return original.call(this, opts);
            if (!tabs) return fill(this, opts, original, LEGACY, null).catch(e => fallback(e, this, opts, original, LEGACY));

            const names = Object.keys(this.payload?.tabs ?? {});
            if (names.length === 1) return fill(this, opts, original, tabsShape(names[0]), names[0]).catch(e => fallback(e, this, opts, original, tabsShape(names[0])));

            // The first look at a search asks for several tabs at once. Its messages tab is the
            // first page you see, so it is topped up like any other, from requests for that tab.
            if (!names.includes("messages")) return original.call(this, opts);
            const single = copyOf(this, { ...this, payload: { ...this.payload, tabs: { messages: this.payload.tabs.messages } } });

            return Promise.resolve(original.call(this, opts)).then(res =>
                fill(single, opts, original, tabsShape("messages"), "messages", res).catch(e => {
                    logger.error("Failed to fill the first page of search results", e);
                    return strip(res, tabsShape("messages"));
                })
            );
        };

        patched.push({ proto, original });
    }
}

/**
 * Filling failed: Discord's own page, still with the hidden results taken out. A page that
 * comes up short is better than one that shows what was hidden. A failure Discord would have
 * had anyway - a rate limit it couldn't wait out, an error - is handed on as it was.
 */
async function fallback(e: any, req: any, opts: any, original: any, shape: Shape) {
    if (typeof e?.status === "number") throw e;
    logger.error("Failed to fill a page of search results", e);
    return strip(await original.call(req, opts), shape);
}

/** A page with its hidden results taken out, and its count with them */
function strip(res: any, shape: Shape) {
    const list = shape.results(res);
    if (res?.status !== 200 || !Array.isArray(list)) return res;
    const kept = list.filter(group => {
        const hit = hitOf(group);
        return !hit || !hiddenInSearch(hit);
    });
    shape.set(res, kept, Math.max(0, (shape.total(res) ?? 0) - (list.length - kept.length)));
    return res;
}

export function stopSearchFill() {
    for (const { proto, original } of patched.splice(0)) proto.makeRequest = original;
    // sessions stay: Cloud Sync restarts the plugin to bring in the phone's hides, and a search
    // being paged through should carry on where it was
}
