/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { migratePluginSettings } from "@api/Settings";
import { Logger } from "@utils/Logger";
import definePlugin from "@utils/types";

const logger = new Logger("Performance");

/** How far one scroll may carry on by itself: 20 pages of 28 is 560 messages */
const PAGES_PER_SCROLL = 20;

let running = false;

/**
 * The chat you last scrolled in, and how many more pages it may load without you.
 *
 * Discord loads older messages as you reach the top, then measures how much taller the list
 * got. Under 100 pixels and it decides the load showed nothing new, and waits for you to scroll
 * again. Blocked and ignored messages all fold into one row, so a page of them adds next to
 * nothing - measured: 28 more blocked messages made the list 52 px taller. Discord also keeps
 * only 60 messages loaded, so the row reads "60 blocked messages" however far back it goes.
 * Every scroll quietly pages a little further and nothing on screen changes: it looks stuck.
 *
 * A scroll now carries on by itself, a page at a time, while each page is still all hidden.
 * The moment a page has something to show, Discord takes over as it always does.
 */
let scrolled: { manager: any; channelId: string | undefined; pages: number; } | null = null;

/** Discord's own handler for the wheel, touch, scroll keys and the scrollbar */
function onGesture(manager: any) {
    scrolled = { manager, channelId: manager?.props?.channel?.id, pages: PAGES_PER_SCROLL };
}

/** Asked after a load that made the list under 100 px taller. True keeps loading going */
function keepLoading(manager: any): boolean {
    try {
        if (!running || !scrolled) return false;

        const { messages, channel } = manager?.props ?? {};
        // the same scroller is reused from chat to chat, so the chat has to match too
        if (scrolled.manager !== manager || scrolled.channelId !== channel?.id) return false;
        if (scrolled.pages <= 0 || messages?.error) return false;

        scrolled.pages--;
        // Discord's own scroll check decides: it loads only if you are still at the edge, there
        // is more to fetch, and nothing is loading. Run after the update that got us here.
        setTimeout(() => manager.handleScroll?.(), 0);
        return true;
    } catch (e) {
        logger.error("Could not keep loading", e);
        return false;
    }
}

migratePluginSettings("Performance", "Smoother");

export default definePlugin({
    name: "Performance",
    description: "Keeps chats loading past blocked messages",
    authors: [{ name: "reqon", id: 497562304498368513n }],
    // a fix for Discord, not something to opt into
    enabledByDefault: true,

    patches: [
        {
            find: "loadMorePausedUntilUserScroll=this.loadMorePausedUntilUserScroll||",
            replacement: [
                {
                    // after a load: pause unless the list grew 100 px, now unless a scroll is still carrying on
                    match: /(loadMorePausedUntilUserScroll=this\.loadMorePausedUntilUserScroll\|\|)(\i<100)/,
                    replace: "$1($2&&!$self.keepLoading(this))"
                },
                {
                    match: /handleUserScrollGesture=\(\)=>\{/,
                    replace: "$&$self.onGesture(this);"
                }
            ]
        }
    ],

    onGesture,
    keepLoading,

    start() {
        running = true;
    },

    stop() {
        running = false;
        scrolled = null;
    }
});
