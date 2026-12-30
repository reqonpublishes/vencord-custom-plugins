/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import "./shared.css";

import { NavContextMenuPatchCallback } from "@api/ContextMenu";
import { migratePluginSettings } from "@api/Settings";
import definePlugin from "@utils/types";
import { Channel, User } from "@vencord/discord-types";
import { ChannelStore, Menu } from "@webpack/common";

import { leaveOutResults, switcherPatch } from "../_shared/switcher";
import { EyeIcon, MailOffIcon } from "./icons";
import { place } from "./menu";
import { settings } from "./settings";
import { count, dmOf, hideChat, isAway, isHidden, isShowing, load, problem, reload, show, showChat, start, stop } from "./store";
import { About } from "./ui";
import { done } from "./undo";

function entry(channelId: string) {
    const away = isHidden(channelId);
    const Icon = away ? EyeIcon : MailOffIcon;

    return (
        <Menu.MenuItem
            id="vc-chd-dm"
            key="vc-chd-dm"
            label={away ? "Unhide DM" : "Hide DM"}
            icon={Icon}
            leadingAccessory={{ type: "icon", icon: Icon }}
            action={() => away
                ? done("Unhide DM", () => showChat(channelId), () => hideChat(channelId))
                : done("Hide DM", () => hideChat(channelId), () => showChat(channelId))}
        />
    );
}

const channelCtx: NavContextMenuPatchCallback = (children, { channel }: { channel?: Channel; }) => {
    const channelId = settings.store.channelMenu && dmOf(channel);
    if (channelId) place(children, 20, entry(channelId));
};

const userCtx: NavContextMenuPatchCallback = (children, { channel, user }: { channel?: Channel; user?: User; }) => {
    const channelId = settings.store.userMenu && dmOf(channel, user);
    if (channelId) place(children, 20, entry(channelId));
};

migratePluginSettings("HideDMs", "CustomPluginHideDMs");

// Read while Discord is still loading, so what is hidden is never on screen for a moment first
setTimeout(() => void load(), 0);

export default definePlugin({
    name: "HideDMs",
    description: "Hide conversations from your DM list.",
    authors: [{ name: "reqon", id: 497562304498368513n }],
    enabledByDefault: true,

    settings,

    /** What is wrong right now, for Reqord Settings. Empty when nothing is */
    hubProblem: problem,

    /** One line for Reqord Settings: how many are hidden */
    hubSummary() {
        const n = count();
        return n ? `${n} ${n === 1 ? "DM" : "DMs"} hidden` : "";
    },

    /** For Show Hidden: whether it is showing what it hides for now, and a way to switch */
    hubShowing: isShowing,
    hubShow: show,

    settingsAboutComponent: () => (
        <About
            menus
            icon={MailOffIcon}
            title="Hide conversations from your DM list"
            steps={[
                <>Right-click a DM or a person and choose <strong>Hide DM</strong>.</>,
                <>Hidden DMs do not notify you or ring.</>,
                <>Opening one from search or a profile unhides it.</>,
                <>Unhide any of them from the list below.</>
            ]}
        />
    ),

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
