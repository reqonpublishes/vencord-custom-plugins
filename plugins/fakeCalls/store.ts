/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { Logger } from "@utils/Logger";
import { Flux, FluxDispatcher, UserStore } from "@webpack/common";

import { guarded, noteFake } from "./guard";
import { placeIn } from "./placeIn";
import { saved } from "./saved";
import { settings } from "./settings";

const logger = new Logger("FakeCalls");

const KEY = "FakeCalls_Added";

/** Marks a dispatch as ours, so the interceptor leaves it alone */
const SYNTHETIC = "__vcFakeCalls";

export interface FakeCall {
    /** built from startedAt, which is what puts the call in the right place */
    id: string;
    channelId: string;
    /** who started it - the author of the call, as far as Discord is concerned */
    authorId: string;
    /** epoch ms, so it survives a trip through storage */
    startedAt: number;
    /** null means it is still going, which is what makes the timer count up */
    endedAt: number | null;
    /** everybody who was on it; you being absent is what makes it a missed call */
    participants: string[];
}

/** channelId -> the calls invented in it, oldest first */
let added = new Map<string, FakeCall[]>();

const DISCORD_EPOCH = 1420070400000n;

/** The id a call started at that moment would have had - see the same note in Fake Messages */
function idAt(at: number): string {
    try {
        return String((BigInt(Math.floor(at)) - DISCORD_EPOCH) << 22n);
    } catch {
        return String((BigInt(Date.now()) - DISCORD_EPOCH) << 22n);
    }
}

/** An added call with no end: one that should look as though it is still going */
export const isLive = (channelId: string, messageId: string) =>
    !!added.get(channelId)?.some(one => one.id === messageId && one.endedAt === null);

export const isFake = (channelId: string, messageId: string) =>
    !!added.get(channelId)?.some(one => one.id === messageId);

/** Whether the plugin is on. The interceptor outlives a stop, so it has to ask */
let running = false;
export const setRunning = (on: boolean) => void (running = on);
export const isRunning = () => running;

export const countIn = (channelId: string) => added.get(channelId)?.length ?? 0;

export const total = () => {
    let n = 0;
    for (const list of added.values()) n += list.length;
    return n;
};

/** How many conversations have at least one */
export const chats = () => added.size;

/** Each conversation with fake calls in it, and how many */
export const perChat = (): [string, number][] => [...added].map(([channelId, list]) => [channelId, list.length]);

// ---------------------------------------------------------------- persistence

const disk = saved<[string, FakeCall[]][] | Record<string, FakeCall[]>>({
    key: KEY,
    logger,
    keeps: () => settings.store.persist,
    take(stored) {
        for (const [channelId, list] of Array.isArray(stored) ? stored : Object.entries(stored)) {
            if (!Array.isArray(list)) continue;

            // one added while this was being read stays, in its place among the rest
            const mine = added.get(channelId) ?? [];
            const ids = new Set(mine.map(one => one.id));
            const all = [...list.filter(one => one?.id && !ids.has(one.id)), ...mine];
            if (all.length) added.set(channelId, all.sort((a, b) => (BigInt(a.id) < BigInt(b.id) ? -1 : 1)));
        }
    },
    current: () => [...added],
    clear: () => void (added = new Map())
});

const { save } = disk;
export const { invalidate, problem } = disk;

/**
 * Read the list if it has not been, or null when it is already here - not waiting is what
 * lets switching back on happen at once.
 */
export const load = (): Promise<void> | null => disk.isLoaded() ? null : disk.load();

/** "Keep after restart" was switched on or off */
export const keepSaved = disk.keep;
export const forgetSaved = disk.forget;

/**
 * Do several things to the client and let it redraw once at the end.
 *
 * Every dispatch makes Discord's stores tell React to draw again. Hiding fifty of something
 * one at a time is fifty redraws of the same list, which is where switching this on and off
 * used to spend its time. Held back until the last one, it is a single redraw.
 */
function batched(run: () => void) {
    const emitter = (Flux as any)?.Emitter;
    if (typeof emitter?.batched === "function") emitter.batched(run);
    else run();
}

// ---------------------------------------------------------------- adding and removing

export function addCall(call: Omit<FakeCall, "id">): FakeCall {
    const one: FakeCall = { ...call, id: idAt(call.startedAt) };
    const list = added.get(one.channelId) ?? [];

    // Two started in the same second would share an id, and a channel cannot hold one twice.
    while (list.some(held => held.id === one.id)) {
        one.id = String(BigInt(one.id) + 1n);
    }

    list.push(one);
    list.sort((a, b) => (BigInt(a.id) < BigInt(b.id) ? -1 : 1));
    added.set(one.channelId, list);

    save();
    show(one.channelId, [one]);

    return one;
}

/** The calls added in a chat, for taking one back after it is removed */
export const callsIn = (channelId: string): FakeCall[] => [...(added.get(channelId) ?? [])];

export function removeCall(channelId: string, messageId: string): boolean {
    const list = added.get(channelId);
    if (!list) return false;

    const kept = list.filter(one => one.id !== messageId);
    if (kept.length === list.length) return false;

    if (kept.length) added.set(channelId, kept);
    else added.delete(channelId);

    save();
    hideNow(channelId, messageId);

    return true;
}

export function clearChannel(channelId: string): number {
    const list = added.get(channelId);
    if (!list) return 0;

    added.delete(channelId);
    save();

    batched(() => {
        for (const one of list) hideNow(channelId, one.id);
    });

    return list.length;
}

export function clearAll() {
    const held = [...added];
    added = new Map();
    save();

    batched(() => {
        for (const [channelId, list] of held) {
            for (const one of list) hideNow(channelId, one.id);
        }
    });
}

// ---------------------------------------------------------------- putting one on screen

/**
 * A call as it would have arrived from the API.
 *
 * There is no duration in it. The client works that out from the two timestamps, which is
 * why a call only needs a beginning and an end to say how long it lasted - and why an end of
 * null reads as still going, with the timer counting up by itself.
 */
function rawCall(one: FakeCall) {
    // Nothing gets on screen without coming through here, so the guard always knows it first
    noteFake(one.id, () => removeCall(one.channelId, one.id));

    const author: any = UserStore.getUser(one.authorId);

    return {
        id: one.id,
        type: 3,
        channel_id: one.channelId,
        content: "",
        timestamp: new Date(one.startedAt).toISOString(),
        edited_timestamp: null,
        author: author
            ? {
                id: author.id,
                username: author.username,
                global_name: author.globalName ?? null,
                discriminator: author.discriminator ?? "0",
                avatar: author.avatar ?? null,
                bot: !!author.bot,
                public_flags: author.publicFlags ?? 0
            }
            : { id: one.authorId, username: "unknown", global_name: null, discriminator: "0", avatar: null, bot: false },
        call: {
            ended_timestamp: one.endedAt === null ? null : new Date(one.endedAt).toISOString(),
            participants: one.participants
        },
        mentions: [],
        mention_roles: [],
        mention_everyone: false,
        attachments: [],
        embeds: [],
        components: [],
        pinned: false,
        tts: false,
        flags: 0
    };
}

function hideNow(channelId: string, messageId: string) {
    try {
        FluxDispatcher.dispatch({
            type: "MESSAGE_DELETE",
            channelId,
            id: messageId,
            otherPluginBypass: true,
            mlDeleted: true,
            [SYNTHETIC]: true
        } as any);
    } catch (e) {
        logger.error("Could not take the call off the screen", e);
    }
}

/**
 * Take every invented one off the screen, without forgetting any of them.
 *
 * For stopping, and for the moment before a different list arrives from the shelf. What is on
 * screen came from the list as it was; if the list is about to change, the screen has to stop
 * showing the old one first or the two disagree until the channel is opened again.
 */
export function takeAllOffScreen() {
    batched(() => {
        for (const [channelId, list] of added) {
            for (const one of list) hideNow(channelId, one.id);
        }
    });
}

// ---------------------------------------------------------------- message loads

/** Put the invented calls back into every page that is loaded - see Fake Messages */
export function interceptor(action: any) {
    if (action?.type !== "LOAD_MESSAGES_SUCCESS") return false;
    if (action[SYNTHETIC]) return false;

    // Switched off: a chat that reloads now should come back exactly as Discord has it. The
    // same goes while what is fake cannot be kept from reaching Discord.
    if (!running || !guarded()) return false;

    try {
        const { channelId } = action;
        const list = added.get(channelId);
        if (!list?.length || !Array.isArray(action.messages)) return false;

        const ids = new Set(action.messages.map((m: any) => String(m?.id)));

        // Only the ones inside the stretch being loaded, at either end - see Fake Messages.
        let oldest: string | null = null;
        let newest: string | null = null;
        for (const m of action.messages) {
            if (!m?.id) continue;
            if (oldest === null || BigInt(m.id) < BigInt(oldest)) oldest = String(m.id);
            if (newest === null || BigInt(m.id) > BigInt(newest)) newest = String(m.id);
        }

        const mine = list.filter(one => {
            if (ids.has(one.id)) return false;
            if (action.hasMoreBefore && oldest !== null && BigInt(one.id) < BigInt(oldest)) return false;
            if (action.hasMoreAfter && newest !== null && BigInt(one.id) > BigInt(newest)) return false;
            return true;
        });
        if (!mine.length) return false;

        action.messages = [...action.messages, ...mine.map(rawCall)]
            .sort((a: any, b: any) => (BigInt(a.id) < BigInt(b.id) ? 1 : -1));
    } catch (e) {
        logger.error("Could not add the invented calls to this page", e);
    }

    return false;
}

/**
 * Put them into every conversation that is already loaded, not only the open one. One loaded
 * before these arrived is not asked for again, so would not show them until Discord was
 * restarted - see Fake Messages.
 */
export function showLoaded() {
    for (const [channelId, list] of added) show(channelId, list);
}

/** Put some into a conversation Discord holds, quietly: nothing is told they arrived */
function show(channelId: string, list: FakeCall[]) {
    if (!guarded()) return;

    try {
        placeIn(channelId, list, rawCall);
    } catch (e) {
        logger.error("Could not add to a conversation that was already loaded", e);
    }
}
