/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { NavContextMenuPatchCallback } from "@api/ContextMenu";
import { migratePluginSettings } from "@api/Settings";
import { Logger } from "@utils/Logger";
import definePlugin from "@utils/types";
import { Message } from "@vencord/discord-types";
import { ChannelStore, FluxDispatcher, Menu } from "@webpack/common";

import { choices } from "../_shared/choices";
import { ctrlGated, GatedIcon, startCtrlTracking, stopCtrlTracking } from "../_shared/ctrlGate";
import { InspectIcon as InspectGlyph } from "../_shared/icons";
import { place } from "../_shared/menu";
import { watchSearches } from "../_shared/searchWatch";
import { hidesButtons } from "../_shared/share";
import { About } from "../_shared/ui";
import { EditedPanel } from "./EditedPanel";
import {
    countEdits,
    hasEdits,
    invalidate,
    loadEdits,
    noteSearch,
    patchRawMessage,
    patchRawMessages,
    patchSearch,
    problem,
    realTextFor,
    reapplyLoaded,
    restoreVisuals,
    startStyles,
    stopStyles
} from "./edits";
import { openInspectModal } from "./InspectModal";
import { settings } from "./settings";

const InspectIcon: GatedIcon = InspectGlyph;

const CtrlInspectIcon = ctrlGated(InspectIcon);

const logger = new Logger("InspectMessages");

let enabled = false;

/** Whether the plugin is meant to be on. Checked after waiting, in case it was switched off meanwhile */
/** Goes up on every start and stop, so a start that had to wait can tell it was overtaken */
let runs = 0;
let interceptorRegistered = false;

/**
 * Rewrite messages as they arrive, before any store or component sees them.
 *
 * Doing it here rather than after the fact is what makes edits look native: the first
 * paint of a channel already has them, so there's no frame where the real message shows
 * through. This runs for every dispatched action, so the no-edits case costs two checks.
 */
function interceptor(action: any) {
    // Noted even with nothing edited yet: the edit may come before the results do.
    if (action?.type === "SEARCH_MESSAGES_START") noteSearch(action);

    if (!enabled || !hasEdits()) return false;

    switch (action.type) {
        case "SEARCH_MESSAGES_SUCCESS":
            try {
                patchSearch(action);
            } catch (e) {
                logger.error("Could not apply edits to a search", e);
            }
            break;
        case "LOAD_MESSAGES_SUCCESS":
            patchRawMessages(action.messages);
            break;
        // a brand new message can never be one we've already edited, so MESSAGE_CREATE
        // is deliberately not handled here
        case "MESSAGE_UPDATE":
            patchRawMessage(action.message);
            break;
        // Discord's own Edit, opened on a message that was rewritten here. It starts from the
        // real text, so saving it never sends the rewritten one to Discord.
        case "MESSAGE_START_EDIT": {
            const real = realTextFor(action.messageId, action.content);
            if (real !== null) action.content = real;
            break;
        }
    }

    return false;
}

/**
 * When the hover button shows: Hover buttons on Reqord Settings, or this plugin's own
 * choice without it. Right-click entries follow Menu buttons there, in place().
 */
const hoverMode = (): string => choices.hover ?? settings.store.button ?? "ctrl";

// Whether these show at all - always, with Ctrl, never - is Reqord Settings' choice, made in place().
const messageCtx: NavContextMenuPatchCallback = (children, { message }: { message: Message; }) => {
    if (!message || !settings.store.messageMenu) return;

    const item = (
        <Menu.MenuItem
            id="vc-cim-inspect"
            key="vc-cim-inspect"
            label="Inspect Message"
            icon={InspectIcon}
            leadingAccessory={{ type: "icon", icon: InspectIcon }}
            action={() => openInspectModal(message)}
        />
    );

    place(children, 5, item);
};

migratePluginSettings("InspectMessages", "CustomPluginInspectMessages", "CustomPluginQuickInspect", "CustomQuickInspect", "QuickInspect");

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

export default definePlugin({
    name: "InspectMessages",
    description: "Change what a message says and when it was sent.",
    authors: [{ name: "reqon", id: 497562304498368513n }],
    enabledByDefault: true,
    dependencies: ["MessageUpdaterAPI"],

    settings,

    /** What is wrong right now, for Reqord Settings. Empty when nothing is */
    hubProblem: problem,

    /** The list, for the Messages page of Reqord Settings */
    hubList: { label: "Changed", count: countEdits, Panel: EditedPanel },

    /** One line for Reqord Settings: how many messages read differently */
    hubSummary() {
        const n = countEdits();
        return n ? plural(n, "changed message") : "";
    },

    settingsAboutComponent: () => (
        <About
            icon={InspectGlyph}
            title="Change how a message looks to you"
            steps={[
                <>Hover a message, or right-click it, and choose <strong>Inspect Message</strong>.</>,
                <>Change the text, the time it was sent, the edited tag or the mention highlight.</>,
                <>Open it again and press <strong>Revert</strong> to show the real message.</>
            ]}
        />
    ),

    /**
     * Rewrite a message another plugin is about to put on screen by hand.
     *
     * Messages are rewritten here as they load. One made up by Fake Messages does not load -
     * it is slipped in - so that plugin asks, and gets it back as it has been edited.
     */
    /** Open the editor on a message, for a plugin that wants to offer it somewhere of its own */
    inspect(message: Message) {
        openInspectModal(message);
    },

    patchRaw(raw: any) {
        if (enabled && hasEdits()) patchRawMessage(raw);
    },

    contextMenus: {
        "message": messageCtx
    },

    messagePopoverButton: {
        icon: InspectIcon,
        render(message: Message) {
            const mode = hoverMode();
            if (mode === "never") return null;

            return {
                label: "Inspect",
                icon: mode === "ctrl" || hidesButtons() ? CtrlInspectIcon : InspectIcon,
                message,
                channel: ChannelStore.getChannel(message.channel_id),
                onClick: () => openInspectModal(message)
            };
        }
    },

    /** Told by Cloud Sync that the saved copy was replaced */
    dataChanged: invalidate,

    async start() {
        const mine = ++runs;
        watchSearches();

        // "shift" was the held key before Ctrl
        // Older choices that no longer exist: Shift became Ctrl, and "Same as right-click
        // buttons" is simply what happens now with Reqord Settings
        if (["shift", "menus"].includes(settings.store.button as string)) settings.store.button = "ctrl";
        startCtrlTracking("InspectMessages");
        startStyles();

        await loadEdits();

        // Switched off again while the edits were being read, so it stays off.
        if (mine !== runs) return;

        enabled = true;

        // Flux has no removeInterceptor, so this is registered once for the session and
        // gated on `enabled` instead.
        if (!interceptorRegistered) {
            interceptorRegistered = true;
            FluxDispatcher.addInterceptor(interceptor);
        }

        // messages already loaded when the plugin starts predate the interceptor
        if (hasEdits()) reapplyLoaded();
    },

    stop() {
        runs++;
        enabled = false;
        stopCtrlTracking("InspectMessages");
        stopStyles();
        // put messages back as they really are, but keep the saved edits for when it's re-enabled
        restoreVisuals();
    }
});
