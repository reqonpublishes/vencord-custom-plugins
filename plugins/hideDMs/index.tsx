/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { NavContextMenuPatchCallback } from "@api/ContextMenu";
import { migratePluginSettings } from "@api/Settings";
import definePlugin from "@utils/types";
import { Channel, User } from "@vencord/discord-types";
import { ChannelStore } from "@webpack/common";

import { early } from "../_shared/atLoad";
import { EyeIcon, MailOffIcon } from "../_shared/icons";
import { place, undoable } from "../_shared/menu";
import { leaveOutResults, switcherPatch } from "../_shared/switcher";
import { settings } from "./settings";
import { count, dmOf, hideChat, isAway, isHidden, isShowing, load, problem, reload, show, showChat, start, stop } from "./store";

const forChat = (channelId: string) => isHidden(channelId)
    ? undoable("vc-chd-dm", "Unhide DM", EyeIcon, () => showChat(channelId))
    : undoable("vc-chd-dm", "Hide DM", MailOffIcon, () => hideChat(channelId));

const channelCtx: NavContextMenuPatchCallback = (children, { channel }: { channel?: Channel; }) => {
    const channelId = dmOf(channel);
    if (channelId) place(children, 20, forChat(channelId));
};

const userCtx: NavContextMenuPatchCallback = (children, { channel, user }: { channel?: Channel; user?: User; }) => {
    const channelId = dmOf(channel, user);
    if (channelId) place(children, 20, forChat(channelId));
};

migratePluginSettings("HideDMs", "CustomPluginHideDMs");

// Read while Discord is still loading, whether the plugin is on or not: the settings page lists them
setTimeout(() => void load(), 0);

export default definePlugin({
    name: "HideDMs",
    description: "Hide DMs from your DM list",
    authors: [{ name: "reqon", id: 497562304498368513n }],
    enabledByDefault: true,
    // Its lists have to be right before Discord draws them, not a moment after
    get startAt() { return early("HideDMs"); },

    settings,

    /** What is wrong right now, for Reqord Settings. Empty when nothing is */
    hubProblem: problem,

    /** How many are hidden, for Reqord Settings */
    hubStatus: count,

    /** For Show Hidden: whether it is showing what it hides for now, and a way to switch */
    hubShowing: isShowing,
    hubShow: show,

    contextMenus: {
        "channel-context": channelCtx,
        "gdm-context": channelCtx,
        "user-context": userCtx,
        // the ... menu on a profile, which hands over a person the same way
        "user-profile-actions": userCtx,
        "user-profile-overflow-menu": userCtx
    },

    patches: [switcherPatch()],

    /**
     * The quick switcher (Ctrl+K). Suggestions leave out every hidden DM. Typing somebody's name
     * still finds them, which is one way to open their DM again.
     */
    leaveOutHidden(results: any, typed: string) {
        leaveOutResults(results, ({ type, record }) =>
            type === "GROUP_DM" ? isAway(record?.id) :
                type === "USER" && !typed && isAway(ChannelStore.getDMFromUserId(record?.id)));
    },

    /** Everything but the quick switcher works without the patch, so switching on never waits for a reload */
    patchesLive: () => true,

    /** Told by Cloud Sync that the saved copy was replaced */
    dataChanged: reload,

    start,
    stop
});
