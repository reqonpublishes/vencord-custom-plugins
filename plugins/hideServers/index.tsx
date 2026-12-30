/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { NavContextMenuPatchCallback } from "@api/ContextMenu";
import { migratePluginSettings } from "@api/Settings";
import definePlugin from "@utils/types";
import { Channel, Guild } from "@vencord/discord-types";

import { early } from "../_shared/atLoad";
import { EyeIcon, HashIcon, ServerOffIcon } from "../_shared/icons";
import { place, undoable } from "../_shared/menu";
import { leaveOutResults, switcherPatch } from "../_shared/switcher";
import { settings } from "./settings";
import { canHide, channels, count, hideChannel, hideServer, isServerAway, isShowing, load, markedFolders, problem, reload, servers, shortcutOrder, show, start, stop, unhide } from "./store";

const guildCtx: NavContextMenuPatchCallback = (children, { guild }: { guild?: Guild; }) => {
    if (!guild?.id) return;

    place(children, 20, servers.has(guild.id)
        ? undoable("vc-chs-server", "Unhide Server", EyeIcon, () => unhide({ guildId: guild.id }))
        : undoable("vc-chs-server", "Hide Server", ServerOffIcon, () => hideServer(guild.id)));
};

/** A channel in a server: taken off the channel list, or put back */
const channelCtx: NavContextMenuPatchCallback = (children, { channel }: { channel?: Channel; }) => {
    if (!channel || !canHide(channel)) return;

    place(children, 21, channels.has(channel.id)
        ? undoable("vc-chs-channel", "Unhide Channel", EyeIcon, () => unhide({ channelId: channel.id }))
        : undoable("vc-chs-channel", "Hide Channel", HashIcon, () => hideChannel(channel)));
};

migratePluginSettings("HideServers", "CustomPluginHideServers");

// Read while Discord is still loading, whether the plugin is on or not: the settings page lists them
setTimeout(() => void load(), 0);

/**
 * The keyboard shortcuts that go from server to server, by what the part of Discord each is in has in
 * it: Ctrl+1 to 9, Ctrl+Alt+Up and Down, and Alt+Shift+Up and Down to the next unread channel.
 */
const SHORTCUTS = ['.split("+")[1],10)', '"mod+alt+down"', '"alt+shift+down"'];

export default definePlugin({
    name: "HideServers",
    description: "Hide servers and channels from your lists",
    authors: [{ name: "reqon", id: 497562304498368513n }],
    enabledByDefault: true,
    // Its lists have to be right before Discord draws them, not a moment after
    get startAt() { return early("HideServers"); },

    settings,

    // Only the quick switcher, the shortcuts and the markers. The lists themselves need none of these,
    // so a Discord update that changes one of them never brings a hidden server back
    patches: [
        switcherPatch(),
        ...SHORTCUTS.map(find => ({
            find,
            noWarn: true,
            replacement: {
                match: /\i\.\i\.getFlattenedGuildIds\(\)/g,
                replace: "$self.shortcutOrder($&)"
            }
        })),
        {
            find: '"app-download-item"',
            noWarn: true,
            replacement: {
                match: /\i\.\i\.getGuildFolders\(\)(?=,\i\.\i\.getUnreadPrivateChannelIds\(\))/,
                replace: "$self.markedFolders($&)"
            }
        }
    ],

    /** The quick switcher (Ctrl+K). A channel hidden by itself is left in: only the channel list leaves those out */
    leaveOutHidden(results: any) {
        leaveOutResults(results, ({ record }) => isServerAway(record?.id) || isServerAway(record?.guild_id));
    },

    shortcutOrder,
    markedFolders,

    /** The lists work without the patches, so switching on never waits for a reload */
    patchesLive: () => true,

    /** What is wrong right now, for Reqord Settings. Empty when nothing is */
    hubProblem: problem,

    /** How many are hidden, for Reqord Settings */
    hubStatus: count,

    /** For Show Hidden: whether it is showing what it hides for now, and a way to switch */
    hubShowing: isShowing,
    hubShow: show,

    contextMenus: {
        "guild-context": guildCtx,
        "channel-context": channelCtx
    },

    /** Told by Cloud Sync that the saved copy was replaced */
    dataChanged: reload,

    start,
    stop
});
