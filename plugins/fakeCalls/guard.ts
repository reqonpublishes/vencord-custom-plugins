/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { Logger } from "@utils/Logger";
import { MessageStore, RestAPI } from "@webpack/common";

const logger = new Logger("FakeGuard");

type Method = "get" | "post" | "put" | "patch" | "del";
const METHODS: Method[] = ["get", "post", "put", "patch", "del"];

/** What is to be done with a request: send it (changed or not), answer it here, or fail it here */
type Verdict = { send: any; } | { answer: any; } | { fail: true; };

interface Guard {
    /**
     * The id of everything made up that has been on screen since Discord loaded, and how to
     * take it away. One that has been removed stays: Discord waits a few seconds before it
     * marks a chat as read, and can still be holding its id.
     */
    ids: Map<string, () => void>;
    installed: boolean;
}

/** On the window, so every plugin with this file shares one guard and one list */
const G: Guard = (window as any).__vcFakeGuard ??= { ids: new Map(), installed: false };

const isFake = (id: unknown): id is string => typeof id === "string" && G.ids.has(id);

/** Longer is newer, then the digits decide: these are numbers too long for a plain number */
const compare = (a: string, b: string) => a.length - b.length || (a < b ? -1 : a > b ? 1 : 0);

/** The nearest real message to a made up one, among those loaded, on one side of it */
function realBeside(channelId: string, id: string, side: "older" | "newer"): string | undefined {
    const loaded: any[] = (MessageStore.getMessages(channelId) as any)?._array ?? [];
    const real = loaded
        .map(message => String(message?.id))
        .filter(one => /^\d+$/.test(one) && !isFake(one) && (side === "older" ? compare(one, id) < 0 : compare(one, id) > 0))
        .sort(compare);

    return side === "older" ? real[real.length - 1] : real[0];
}

/** Whether a made up id is anywhere in what is being sent. What somebody typed is not looked at */
function mentions(value: any, depth = 0): boolean {
    if (isFake(value)) return true;
    if (!value || typeof value !== "object" || depth > 6) return false;

    return Array.isArray(value)
        ? value.some(one => mentions(one, depth + 1))
        : Object.entries(value).some(([key, one]) => key !== "content" && mentions(one, depth + 1));
}

/** The blunt way to look, for when the careful one could not. What cannot be read could hold one */
function couldHold(request: any): boolean {
    try {
        const text = JSON.stringify(request) ?? "";
        return [...G.ids.keys()].some(id => text.includes(id));
    } catch {
        return true;
    }
}

const done = (body: any = {}, status = 200) => ({ answer: { ok: true, status, body, text: "", headers: {} } });

/** Decide about one request. Anything with nothing made up in it goes exactly as it was */
export function judge(method: Method, request: any): Verdict {
    const url: string = typeof request === "string" ? request : request?.url;
    if (!G.ids.size || typeof url !== "string") return { send: request };

    const [path] = url.split("?");
    const opts = typeof request === "string" ? { url } : request;

    // Marking a chat as read, or unread, names the newest message. Without the made up one
    // that would have been the real one before it, so that is the one named.
    const ack = /^(.*\/channels\/(\d+)\/messages\/)(\d+)(\/ack)$/.exec(path);
    if (method === "post" && ack && isFake(ack[3])) {
        const real = realBeside(ack[2], ack[3], "older");
        // the token is handed back, as Discord keeps whichever it was last given
        return real ? { send: { ...opts, url: url.replace(path, ack[1] + real + ack[4]) } } : done({ token: opts.body?.token ?? null });
    }

    if (method === "post" && path.endsWith("/read-states/ack-bulk") && Array.isArray(opts.body?.read_states)) {
        const all: any[] = opts.body.read_states;
        if (!all.some(one => isFake(one?.message_id))) return { send: request };

        const states = all
            .map(one => isFake(one?.message_id) ? { ...one, message_id: realBeside(one.channel_id, one.message_id, "older") } : one)
            .filter(one => one.message_id !== undefined);
        return states.length ? { send: { ...opts, body: { ...opts.body, read_states: states } } } : done();
    }

    if (url.split(/[/?&=]/).some(isFake)) {
        const deleted = method === "del" && /\/channels\/\d+\/messages\/(\d+)$/.exec(path);
        if (deleted) G.ids.get(deleted[1])?.();

        // A reaction, a pin, a delete: done as far as this client is concerned
        return method === "put" || method === "del" ? done({}, 204) : { fail: true };
    }

    if (mentions(opts.body)) return { fail: true };

    // More of a chat is asked for from the message at the edge of what is loaded. From the
    // real one next to it comes the same page.
    if (method === "get" && opts.query && typeof opts.query === "object") {
        const channelId = /\/channels\/(\d+)\/messages$/.exec(path)?.[1];
        const { before, after, around } = opts.query;

        if (channelId && [before, after, around].some(isFake)) {
            const query = { ...opts.query };
            if (isFake(before)) query.before = realBeside(channelId, before, "newer");
            if (isFake(after)) query.after = realBeside(channelId, after, "older");
            if (isFake(around)) query.around = realBeside(channelId, around, "older") ?? realBeside(channelId, around, "newer");
            for (const key of ["before", "after", "around"]) if (query[key] === undefined) delete query[key];

            return { send: { ...opts, query } };
        }

        if (mentions(opts.query)) return { fail: true };
    }

    return { send: request };
}

/**
 * Keep anything made up from reaching Discord.
 *
 * Discord's server has never heard of a made up message, but its client has: it is marked as
 * read, can be reacted to, pinned, replied to, forwarded. Each of those would send its id, and
 * looking after them one button at a time leaves out the next one Discord adds. So it is done
 * where they all meet: the one object every request goes through.
 *
 * Put in once and left in. Says whether it is really there: nothing made up is shown without it.
 */
export function guarded(): boolean {
    if (G.installed) return true;

    const api: any = RestAPI;
    const real: Record<string, any> = {};
    const ours: Record<string, any> = {};

    try {
        for (const method of METHODS) {
            real[method] = api[method];
            if (typeof real[method] !== "function") return false;
        }

        for (const method of METHODS) {
            ours[method] = function (this: any, request: any, ...rest: any[]) {
                let verdict: Verdict;
                try {
                    verdict = judge(method, request);
                } catch (e) {
                    // Not known to be safe, so it only goes if nothing made up can be in it
                    logger.error("Could not check a request", e);
                    verdict = couldHold(request) ? { fail: true } : { send: request };
                }

                if ("send" in verdict) return real[method].call(this, verdict.send, ...rest);

                const answer = "answer" in verdict
                    ? verdict.answer
                    : { ok: false, status: 404, body: { message: "Unknown Message", code: 10008 }, text: "", headers: {} };

                // Discord's older code passes a function to be called instead of waiting
                if (typeof rest[0] === "function") rest[0](answer);
                return answer.ok ? Promise.resolve(answer) : Promise.reject(answer);
            };
            api[method] = ours[method];
        }

        // some properties take a new value without a word and keep the old one
        G.installed = METHODS.every(method => api[method] === ours[method]);
    } catch (e) {
        logger.error("Could not guard what is sent to Discord", e);
    } finally {
        // all of them or none
        if (!G.installed) {
            for (const method of METHODS) {
                try {
                    if (ours[method] && api[method] === ours[method]) api[method] = real[method];
                } catch { /* it passes everything on with nothing made up on screen */ }
            }
        }
    }

    return G.installed;
}

/** Something made up is about to go on screen. `remove` takes it away for good */
export function noteFake(id: string, remove: () => void) {
    G.ids.set(id, remove);
}

/** The longest wait between tries, in ms */
const SLOWEST = 30_000;

/**
 * Do something as soon as the guard is in: now, nearly always. If Discord is not ready for it
 * yet, it is tried again without a word, for as long as it is still wanted.
 */
export function whenGuarded(wanted: () => boolean, run: () => void, wait = 1000) {
    if (!wanted()) return;
    if (guarded()) return run();

    setTimeout(() => whenGuarded(wanted, run, Math.min(wait * 2, SLOWEST)), wait);
}
