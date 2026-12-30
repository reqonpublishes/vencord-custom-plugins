/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { Logger } from "@utils/Logger";
import { ChannelActionCreators } from "@webpack/common";

import { say } from "./say";

/**
 * Opening the DM with somebody without going to it.
 *
 * That leaves Hide DMs with nothing to notice: you never arrive there. So it is told here instead,
 * and one that was hidden comes back.
 */

const logger = new Logger("OpenDM");
const listeners = new Set<(channelId: string) => void>();

/** Told of every one. Hand back what this gives to stop */
export function onOpened(run: (channelId: string) => void) {
    listeners.add(run);
    return () => void listeners.delete(run);
}

/** Have somebody's DM in the list, opened again if it was closed, and then do something with it */
export async function openDM(userId: string, then: (channelId: string) => void) {
    try {
        const channelId: string = await (ChannelActionCreators as any).getOrEnsurePrivateChannel(userId);
        for (const run of [...listeners]) run(channelId);
        then(channelId);
    } catch (e) {
        logger.error("Could not open the DM", e);
        say("Could not open the DM", "critical");
    }
}
