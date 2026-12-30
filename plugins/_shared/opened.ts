/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

/**
 * DMs you asked for without going to them.
 *
 * Quiet DMs opens one in the list and leaves you where you are, so there is nothing for Hide DMs to
 * notice: you never arrive there. It is told here instead, so that a hidden one comes back.
 */
const listeners = new Set<(channelId: string) => void>();

/** Told of every one. Hand back what this gives to stop */
export function onOpened(run: (channelId: string) => void) {
    listeners.add(run);
    return () => void listeners.delete(run);
}

export function opened(channelId: string) {
    for (const run of [...listeners]) run(channelId);
}
