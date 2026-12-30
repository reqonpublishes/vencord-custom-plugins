/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { del, get, set } from "@api/DataStore";
import { Logger } from "@utils/Logger";
import { MessageStore } from "@webpack/common";

import { answersFor, truly } from "../_shared/answers";
import { saved } from "../_shared/saved";
import * as messages from "../_shared/shown";
import { compareIds, timeOf } from "../_shared/snowflake";
import { redraw } from "../_shared/stores";
import { settings } from "./settings";

/**
 * Conversations, and parts of them, moved to another time.
 *
 * Each is a move: the messages it covers show that much earlier or later, so the gaps between
 * them, their order and the day breaks all stay true to each other. A move covers a whole
 * conversation, or the messages from one to another - by id, which is when a message was sent,
 * so a fake message or call placed in between is covered too. A message takes the newest move
 * that covers it, which lets a part be moved inside a conversation that is moved as a whole.
 *
 * Nothing is changed where Discord keeps it. This only says how much later a message shows, and
 * _shared/shown shows it like that.
 */

const logger = new Logger("FakeTime");

const KEY = "FakeTime_Moves";
/** Where the moves were kept when a conversation could only move as a whole */
const OLD_KEY = "FakeTime_Shifts";

export interface Move {
    /** First message covered, by id. None means from the very start */
    from?: string;
    /** Last message covered, by id. None means up to the newest */
    to?: string;
    /** How far, in milliseconds. Below 0 is earlier */
    ms: number;
    /** The first and last message as you picked them, so a list can say which part this is */
    first?: string;
    last?: string;
}

export type Part = Pick<Move, "from" | "to">;

/** The moves in each chat, oldest first */
let moves = new Map<string, Move[]>();

const listeners = new Set<() => void>();
export const onChange = (listener: () => void) => (listeners.add(listener), () => void listeners.delete(listener));

export const isWhole = (move: Part) => !move.from && !move.to;
export const movesOf = (channelId?: string | null): Move[] => (channelId && moves.get(channelId)) || [];

const isSame = (a: Part, b: Part) => (a.from ?? "") === (b.from ?? "") && (a.to ?? "") === (b.to ?? "");

/** The move of exactly this part, if it has one */
export const moveOf = (channelId: string, part: Part) => movesOf(channelId).find(move => isSame(move, part));

/** How far the whole conversation is moved */
export const shiftOf = (channelId?: string | null) => movesOf(channelId).find(isWhole)?.ms ?? 0;

/** Every move, the newest of each conversation last */
export const allMoves = () => [...moves].flatMap(([channelId, list]) => list.map(move => ({ channelId, move })));
export const movedChats = () => [...moves.keys()];

// ---------------------------------------------------------------- which move a message takes

export const covers = ({ from, to }: Part, id: string) => (!from || compareIds(id, from) >= 0) && (!to || compareIds(id, to) <= 0);

/** How far one message is moved: by the newest move that covers it */
export const msFor = (channelId: string, id: string): number => movesOf(channelId).findLast(move => covers(move, id))?.ms ?? 0;

// ---------------------------------------------------------------- on disk

const disk = saved<[string, Move[]][]>({
    key: KEY,
    logger,
    keeps: () => settings.store.persist,
    async read() {
        const stored = await get<[string, Move[]][]>(KEY);
        if (Array.isArray(stored)) return stored;

        // From before parts could move: one move of the whole conversation per chat
        const old = await get<[string, number][]>(OLD_KEY);
        if (!Array.isArray(old)) return null;

        const moved = old.filter(([, ms]) => typeof ms === "number" && ms).map(([channelId, ms]): [string, Move[]] => [channelId, [{ ms }]]);

        // The old copy goes only once the new one is down
        await set(KEY, moved);
        await del(OLD_KEY);
        return moved;
    },
    take(stored) {
        moves = new Map([...stored.filter(([, list]) => Array.isArray(list) && list.length), ...moves]);
        tell();
    },
    current: () => [...moves],
    clear: () => void (moves = new Map())
});

export const { load } = disk;

/** "Keep after restart" was switched on or off */
/** "Keep after restart" was switched on or off */
export const { keep } = disk;

// ---------------------------------------------------------------- showing it

const part: messages.Part = { plugin: "FakeTime", moves: msFor };
const answers = answersFor("FakeTime");

/** What is wrong right now, for Reqord Settings. Empty when nothing is */
export const problem = () => disk.problem() || messages.problemOf(part) || answers.problem();

let leave = () => { };

export async function start() {
    leave = messages.takePart(part);
    // The bar over a chat says since when there are new messages
    answers.change("ReadStateStore", "getOldestUnreadTimestamp", (at, channelId) =>
        at && at + msFor(channelId, truly("ReadStateStore", "getOldestUnreadMessageId", channelId) ?? ""));

    await load();
}

export function stop() {
    leave();
    answers.giveBack();
}

function tell() {
    messages.changed();
    redraw("ReadStateStore");
    for (const listener of [...listeners]) listener();
}

// ---------------------------------------------------------------- changing them

/** A conversation's moves, all at once. For undo too, which puts back exactly what was there */
export function setMoves(channelId: string, list: Move[]) {
    moves = new Map(moves);
    if (list.length) moves.set(channelId, list);
    else moves.delete(channelId);

    disk.save();
    tell();
}

/** Move the messages from one to another, or the whole conversation with neither. 0 takes it off */
export function setMove(channelId: string, move: Omit<Move, "ms">, ms: number) {
    const rounded = Math.round(ms / 1000) * 1000;
    const rest = movesOf(channelId).filter(one => !isSame(one, move));
    // A changed part becomes the newest, so it wins over whatever it overlaps
    setMoves(channelId, rounded ? [...rest, { ...move, ms: rounded }] : rest);
}

export const removeMove = (channelId: string, move: Move) => setMove(channelId, move, 0);

export function resetAll() {
    moves = new Map();
    disk.save();
    tell();
}

// ---------------------------------------------------------------- the times without it

const shownAt = (message: any) => +new Date(message.timestamp);
/** When a message shows with no move on it */
const unmoved = (message: any) => shownAt(message) - messages.movedBy(message.channel_id, message.id);

export function realTimeOf(channelId: string, id: string): number {
    const message = MessageStore.getMessage(channelId, id);
    return message ? unmoved(message) : timeOf(id);
}

/** When the newest message you can see in a chat was sent, for the window to start from. Its id says so when the chat is not loaded */
export function latestReal(channelId: string, lastMessageId?: string | null): number {
    const chat: any = MessageStore.getMessages(channelId);
    const newest = !chat?.hasMoreAfter && chat?._array.at(-1);
    if (newest) return unmoved(newest);

    const made = messages.madeIn(channelId).at(-1);
    const times = [made && shownAt(made), lastMessageId && timeOf(lastMessageId)].filter(Boolean);
    return times.length ? Math.max(...times) : Date.now();
}

/** The messages of a part that are loaded, oldest first */
export const messagesIn = (channelId: string, which: Part) => messages.seenIn(channelId).filter(message => covers(which, message.id));

/**
 * Whether a part, moved this far, would read out of order with the messages around it: later
 * than the one after it, or earlier than the one before. Discord keeps them in the order they
 * were sent whatever their times say, so the times would contradict the order on screen.
 */
export function outOfOrder(channelId: string, which: Part, ms: number): "before" | "after" | null {
    const list = messages.seenIn(channelId);
    const inside = messagesIn(channelId, which);
    if (!inside.length) return null;

    const before = list[list.indexOf(inside[0]) - 1];
    const after = list[list.indexOf(inside.at(-1)) + 1];
    if (before && unmoved(inside[0]) + ms < shownAt(before)) return "before";
    if (after && unmoved(inside.at(-1)) + ms > shownAt(after)) return "after";
    return null;
}

/** Which messages a move covers, in words */
export function whichPart(move: Part & Pick<Move, "first" | "last">): string {
    if (isWhole(move)) return "Whole conversation";
    if (!move.first) return "Part of it";
    return move.last && move.last !== move.first ? `“${move.first}” to “${move.last}”` : `“${move.first}”`;
}

/** A move said in words: "2 hours 5 minutes earlier" */
export function describe(ms: number): string {
    if (!ms) return "As it really is";

    let left = Math.abs(ms) / 60_000;
    const words: string[] = [];
    for (const [size, word] of [[60 * 24, "day"], [60, "hour"], [1, "minute"]] as const) {
        const n = Math.floor(left / size);
        if (!n) continue;
        words.push(`${n} ${word}${n === 1 ? "" : "s"}`);
        left -= n * size;
    }

    return (words.join(" ") || "Under a minute") + (ms < 0 ? " earlier" : " later");
}
