/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

/** "1 message", "3 messages" */
export const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** "2 friends, 1 request": how many there are of each, without what there is none of */
export const tally = (counts: Record<string, number>) =>
    Object.entries(counts).filter(([, n]) => n).map(([word, n]) => plural(n, word)).join(", ");
