/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

/**
 * Discord's ids. Each one counts the milliseconds since the start of 2015, shifted up 22 places,
 * so an id says when it was made and sorting by id sorts by time.
 */

/** The start of 2015, where Discord's ids count from */
export const DISCORD_EPOCH = 1420070400000;

const EPOCH = BigInt(DISCORD_EPOCH);

/**
 * The id something made at that moment would have had.
 *
 * Discord sorts a channel by id, not by timestamp, so anything made up needs an id that puts it
 * where its clock says it belongs. Built from the time rather than at random, so the same moment
 * is always the same id, and the order survives a reload. A time that is not a number gives now.
 */
export function idAt(at: number): string {
    try {
        return String((BigInt(Math.floor(at)) - EPOCH) << 22n);
    } catch {
        return String((BigInt(Date.now()) - EPOCH) << 22n);
    }
}

/** The id something made right now would have, give or take the last few bits */
export const idNow = () => idAt(Date.now());

/** When an id was made, in milliseconds. Throws for anything that is not an id */
export const timeOf = (id: string) => Number(BigInt(id) >> 22n) + DISCORD_EPOCH;

/** Which of two ids is older: below 0 when a is, above 0 when b is. A longer id is newer */
export function compareIds(a: string, b: string) {
    if (a.length !== b.length) return a.length - b.length;
    return a < b ? -1 : a > b ? 1 : 0;
}
