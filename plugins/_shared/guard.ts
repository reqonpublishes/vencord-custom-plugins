/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { Logger } from "@utils/Logger";
import { waitFor } from "@webpack";

import { loadedIn } from "./messages";
import { compareIds, idAt, timeOf } from "./snowflake";

const logger = new Logger("FakeGuard");

type Method = "get" | "post" | "put" | "patch" | "del";
const METHODS: Method[] = ["get", "post", "put", "patch", "del"];

/** What every request to Discord's server goes through. There once that part of Discord's code has run, which is before any chat is */
let api: any = null;
const waiting: (() => void)[] = [];

waitFor((found: any) => typeof found === "object" && found.del && found.put, (found: any) => {
    api = found;
    for (const run of waiting.splice(0)) run();
});

/** What is to be done with a request: send it (changed or not), answer it here, or fail it here */
type Verdict = { send: any; } | { answer: any; } | { fail: true; };

/** Says what to send to change this message: something else than this, null for nothing at all, or undefined for just this */
type Rule = (channelId: string, messageId: string, body: any) => any;
const rules = new Set<Rule>();

/** Have a say in how a real message is changed at Discord. Hand back what this gives to stop */
export function onEdit(rule: Rule) {
    rules.add(rule);
    return () => void rules.delete(rule);
}

/**
 * The id of everything made up that has been on screen since Discord loaded, and how to take it
 * away. One that has been removed stays: Discord waits a few seconds before it marks a chat as
 * read, and can still be holding its id.
 */
const ids = new Map<string, () => void>();

let installed = false;

/** Whether this is the id of something made up, that has been on screen */
export const isMadeUp = (id: unknown): id is string => typeof id === "string" && ids.has(id);

/** The newest real message before a made up one, among those loaded */
const realBefore = (channelId: string, id: string): string | undefined => loadedIn(channelId)
    .map(message => String(message?.id))
    .filter(one => /^\d+$/.test(one) && !isMadeUp(one) && compareIds(one, id) < 0)
    .sort(compareIds)
    .at(-1);

/** The moment something made up was sent, in its place. Discord's server looks by time, so it comes to the same page */
const momentOf = (id: string) => idAt(timeOf(id) + 1);

/** Whether a made up id is anywhere in what is being sent. What somebody typed is not looked at */
function mentions(value: any, depth = 0): boolean {
    if (isMadeUp(value)) return true;
    if (!value || typeof value !== "object" || depth > 6) return false;

    return Array.isArray(value)
        ? value.some(one => mentions(one, depth + 1))
        : Object.entries(value).some(([key, one]) => key !== "content" && mentions(one, depth + 1));
}

/** The blunt way to look, for when the careful one could not. What cannot be read could hold one */
function couldHold(request: any): boolean {
    try {
        const text = JSON.stringify(request) ?? "";
        return [...ids.keys()].some(id => text.includes(id));
    } catch {
        return true;
    }
}

const done = (body: any = {}, status = 200) => ({ answer: { ok: true, status, body, text: "", headers: {} } });

/** Decide about one request. Anything with nothing made up in it goes exactly as it was */
export function judge(method: Method, request: any): Verdict {
    const url: string = typeof request === "string" ? request : request?.url;
    if (typeof url !== "string" || (!ids.size && !rules.size)) return { send: request };

    const [path] = url.split("?");
    const opts = typeof request === "string" ? { url } : request;

    const [, channelId, messageId] = method === "patch" && /\/channels\/(\d+)\/messages\/(\d+)$/.exec(path) || [];
    if (messageId) {
        for (const rule of rules) {
            const body = rule(channelId, messageId, opts.body ?? {});
            if (body === null) return done();
            if (body !== undefined) return { send: { ...opts, body } };
        }
    }

    // Marking a chat as read, or unread, names the newest message. Without the made up one
    // that would have been the real one before it, so that is the one named.
    const ack = /^(.*\/channels\/(\d+)\/messages\/)(\d+)(\/ack)$/.exec(path);
    if (method === "post" && ack && isMadeUp(ack[3])) {
        const real = realBefore(ack[2], ack[3]);
        // the token is handed back, as Discord keeps whichever it was last given
        return real ? { send: { ...opts, url: url.replace(path, ack[1] + real + ack[4]) } } : done({ token: opts.body?.token ?? null });
    }

    if (method === "post" && path.endsWith("/read-states/ack-bulk") && Array.isArray(opts.body?.read_states)) {
        const all: any[] = opts.body.read_states;
        if (!all.some(one => isMadeUp(one?.message_id))) return { send: request };

        const states = all
            .map(one => isMadeUp(one?.message_id) ? { ...one, message_id: realBefore(one.channel_id, one.message_id) } : one)
            .filter(one => one.message_id !== undefined);
        return states.length ? { send: { ...opts, body: { ...opts.body, read_states: states } } } : done();
    }

    if (url.split(/[/?&=]/).some(isMadeUp)) {
        const deleted = method === "del" && /\/channels\/\d+\/messages\/(\d+)$/.exec(path);
        if (deleted) ids.get(deleted[1])?.();

        // A reaction, a pin, a delete: done as far as this client is concerned
        return method === "put" || method === "del" ? done({}, 204) : { fail: true };
    }

    if (mentions(opts.body)) return { fail: true };

    if (method === "get" && opts.query && typeof opts.query === "object") {
        // Going to a made up message asks for the part of its chat it is in
        const query = { ...opts.query };
        if (/\/channels\/\d+\/messages$/.test(path)) {
            for (const from of ["before", "after", "around"]) if (isMadeUp(query[from])) query[from] = momentOf(query[from]);
        }

        if (mentions(query)) return { fail: true };
        if (mentions(opts.query)) return { send: { ...opts, query } };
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
    if (installed) return true;
    if (!api) return false;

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
        installed = METHODS.every(method => api[method] === ours[method]);
    } catch (e) {
        logger.error("Could not guard what is sent to Discord", e);
    } finally {
        // all of them or none
        if (!installed) {
            for (const method of METHODS) {
                try {
                    if (ours[method] && api[method] === ours[method]) api[method] = real[method];
                } catch { /* it passes everything on with nothing made up on screen */ }
            }
        }
    }

    return installed;
}

/** Something made up is about to go on screen. `remove` takes it away for good */
export function noteFake(id: string, remove: () => void) {
    ids.set(id, remove);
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
    if (!api) return void waiting.push(() => whenGuarded(wanted, run, wait));

    setTimeout(() => whenGuarded(wanted, run, Math.min(wait * 2, SLOWEST)), wait);
}
