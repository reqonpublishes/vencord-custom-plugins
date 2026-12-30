/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

/**
 * What is made up in a chat: fake messages and fake calls. Each plugin that does says here how to ask
 * it about one of its own, and tells when you add one.
 */

type Has = (channelId: string, id: string) => boolean;
type Hear = (channelId: string, id: string) => void;

const makers = new Set<Has>();
const listeners = new Set<Hear>();

/** Say how to ask whether an id is one of yours */
export const makes = (has: Has) => void makers.add(has);

/** Whether a message in a chat was made up, on screen or not */
export const isMade = (channelId: string, id: string) => [...makers].some(has => has(channelId, id));

/** This id for something new in a chat, or the next one that nothing made up there has. Discord only keeps one of each */
export function freeId(channelId: string, id: string): string {
    while (isMade(channelId, id)) id = String(BigInt(id) + 1n);
    return id;
}

/** Something was made up just now. One that is back in its chat after a restart is nothing new */
export function tellMade(channelId: string, id: string) {
    for (const run of [...listeners]) run(channelId, id);
}

/** Hand back what this gives to stop */
export function onMade(run: Hear) {
    listeners.add(run);
    return () => void listeners.delete(run);
}
