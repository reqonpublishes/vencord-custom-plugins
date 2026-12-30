/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import type { PickedFile } from "../files";

/**
 * What is made up in a chat: fake messages and fake calls. Each plugin that does says here how to ask
 * it about one of its own, and tells when you add one.
 */

interface Maker {
    has(channelId: string, id: string): boolean;
    /** Open the window one is changed in */
    edit(channelId: string, id: string): void;
}

type Hear = (channelId: string, id: string) => void;

const makers = new Set<Maker>();
const listeners = new Set<Hear>();

/** Say how to ask about yours */
export const makes = (maker: Maker) => void makers.add(maker);

const makerOf = (channelId: string, id: string) => [...makers].find(maker => maker.has(channelId, id));

/** Whether a message in a chat was made up, on screen or not */
export const isMade = (channelId: string, id: string) => !!makerOf(channelId, id);

/** Open the window something made up is changed in. False for anything else */
export function editMade(channelId: string, id: string): boolean {
    const maker = makerOf(channelId, id);
    maker?.edit(channelId, id);
    return !!maker;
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

/** What Inspect Messages shows otherwise on a message */
export interface Changes {
    content?: string;
    /** When it was sent, in milliseconds */
    timestamp?: number;
    /** When it was edited. Null when it shows no "(edited)" */
    editedTimestamp?: number | null;
    highlight?: boolean;
    files?: PickedFile[];
}

interface Changer {
    /** What shows otherwise on this message right now */
    of(id: string): Changes | undefined;
    /** Forget all of it. Hand back how to undo that */
    drop(id: string): () => void;
}

let changer: Changer | null = null;

/**
 * Something made up was once changed with Inspect Messages, like any other message, and that is still
 * kept there. It is changed in its own window now, which begins with those changes and takes them over.
 */
export const changesWith = (how: Changer) => void (changer = how);
export const changesOn = (id: string) => changer?.of(id);
export const dropChanges = (id: string) => changer?.drop(id);
