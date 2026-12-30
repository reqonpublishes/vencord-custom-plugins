/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { MessageCache } from "@webpack/common";

/**
 * What Discord has loaded of a chat, as Discord itself holds it: hidden messages too.
 *
 * Asking MessageStore gives what there is to see, which Hide Messages leaves some out of.
 */
export const chatOf = (channelId: string): any => (MessageCache as any).get?.(channelId);

/** The messages that are loaded, oldest first */
export const loadedIn = (channelId: string): any[] => chatOf(channelId)?._array ?? [];
