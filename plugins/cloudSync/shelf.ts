/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

/**
 * The shelf: one address holding one blob of JSON.
 *
 * This client and the phone keep the same things in different shapes - a desktop list of
 * hidden messages is not laid out like a phone's - so neither can read the other's storage
 * directly. What they can agree on is a single document in the middle, in one shape both
 * know how to read and write.
 *
 * The code is the whole of the security. There is no account and no password: a code is a
 * long random word, and holding it is what lets you read and write that shelf. That is why
 * it should be treated like a password.
 *
 * Only the code is ever shown or kept, never the server's address. The address is named once,
 * here, so moving to another server is a change to this line and nobody's code changes.
 */

import { PluginNative } from "@utils/types";

const Native = VencordNative.pluginHelpers.CloudSync as PluginNative<typeof import("./native")>;

const SERVER = "https://veil.veil-worker.workers.dev/sync/";

/** What the server accepts as a code: 16 to 80 letters, numbers, dashes or underscores */
const CODE = /^[A-Za-z0-9_-]{16,80}$/;

/** The shape both clients write. Anything not listed here is carried across untouched. */
export interface Shelf {
    version: number;
    /** set by whichever client last sent, for the line under the buttons */
    from?: string;
    plugins: Record<string, any>;
    /**
     * Set by a client that puts changes together, and dropped by one from before that. Without
     * it, something missing here may only be something an older client never had.
     */
    merges?: boolean;
    [more: string]: any;
}

export interface Fetched {
    /** when the shelf was last written, as the server saw it */
    at: string | null;
    /**
     * Which copy this is, "none" for nothing there yet, or null from a server that does not
     * say. Sending hands it back, and is refused if the shelf has changed since.
     */
    rev: string | null;
    shelf: Shelf;
}

/** Somebody else sent since the shelf was read. Nothing was changed: read it again and redo it */
export class Changed extends Error { }

/** A new one each time: what is sent is built on top of it */
const empty = (): Shelf => ({ version: 1, plugins: {} });

/** A plain record, or null for anything else - a list, a word, nothing at all */
export const recordOf = (value: unknown): Record<string, any> | null =>
    value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, any> : null;

/** A code nobody else will guess, for somebody to put on their other device. */
export function makeCode(): string {
    const alphabet = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
    const bytes = crypto.getRandomValues(new Uint8Array(32));

    let token = "";
    for (const byte of bytes) token += alphabet[byte % alphabet.length];

    return token;
}

/**
 * The code in whatever was typed or pasted.
 *
 * Older versions kept the whole link, and a phone that has not updated still shows one, so a
 * link is read as the code at its end.
 */
export function codeOf(text: string): string {
    const held = String(text ?? "").trim();

    try {
        const url = new URL(held);
        return url.pathname.split("/").filter(Boolean).pop() ?? "";
    } catch {
        return held;
    }
}

/** Whether something is a code the server will take. Checked before anything is sent. */
export const isCode = (text: string) => CODE.test(codeOf(text));

const addressOf = (code: string) => SERVER + codeOf(code);

/** What is on the shelf now, or an empty one if nothing has been put there yet. */
export async function fetchShelf(code: string): Promise<Fetched> {
    let answer = await Native.request(addressOf(code), "GET");

    // Reading changes nothing, so a hiccup is worth one more go. Sending is never repeated by
    // itself: one that seemed to fail may have landed, and the phone may have sent since.
    if (!answer.status || answer.status >= 500) answer = await Native.request(addressOf(code), "GET");

    // Nothing there yet is an ordinary answer, not a failure: it is what a new link says.
    if (answer.status === 404) return { at: null, rev: "none", shelf: empty() };
    if (answer.status < 200 || answer.status >= 300) throw new Error(describe(answer));

    let body: any = null;
    try {
        body = JSON.parse(answer.text);
    } catch {
        throw new Error("The sync server answered with something unreadable");
    }

    const at = typeof body?.at === "string" ? body.at : null;
    const rev = typeof body?.rev === "string" ? body.rev : null;

    // the server saying outright that nothing is there
    if (recordOf(body) && body.data === null) return { at, rev, shelf: empty() };

    // Anything else has to look like a shelf. Taking something unexpected for an empty one
    // would have the next send write over everything that is really there.
    const shelf = recordOf(body?.data ?? body);
    const plugins = recordOf(shelf?.plugins);
    if (!shelf || !plugins) throw new Error("The sync server answered with something unexpected, so nothing was changed");

    return { at, rev, shelf: { ...shelf, version: Number(shelf.version) || 1, plugins } };
}

/**
 * Send, as long as the shelf is still the copy it was made from.
 *
 * Which copy goes in the address, not a header. The part of this plugin that makes requests
 * only updates when Discord restarts, so for a while it can be older than this, and an older
 * one would leave a header out - and the send would go over whatever was there.
 */
export async function sendShelf(code: string, shelf: Shelf, rev: string | null): Promise<string | null> {
    const only = rev === null ? "" : "?if=" + encodeURIComponent(rev);
    const answer = await Native.request(addressOf(code) + only, "PUT", JSON.stringify(shelf));

    if (answer.status === 412) throw new Changed("Another device kept syncing at the same time. Try again.");
    if (answer.status < 200 || answer.status >= 300) throw new Error(describe(answer));

    try {
        const body = JSON.parse(answer.text);
        return typeof body?.at === "string" ? body.at : null;
    } catch {
        return null;
    }
}

/** A failure in words. Nought is not a status: it means the request never got anywhere. */
function describe(answer: { status: number; text: string; }): string {
    if (answer.status === 413) return "There is too much to sync: the cloud holds 512 KB per code";
    if (answer.status === 429) return "Too many syncs in a row. Try again in a minute.";

    return answer.status
        ? "The sync server answered " + answer.status
        : "Could not reach the sync server - " + answer.text;
}
