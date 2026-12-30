/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { NavContextMenuPatchCallback } from "@api/ContextMenu";
import { migratePluginSettings } from "@api/Settings";
import definePlugin from "@utils/types";
import { User } from "@vencord/discord-types";
import { UserStore } from "@webpack/common";

import { early } from "../_shared/atLoad";
import { FRIEND, INCOMING, realType } from "../_shared/friends/people";
import { searchPatch } from "../_shared/friends/search";
import { EyeIcon, IconComponent, PersonOffIcon, PersonRemoveIcon } from "../_shared/icons";
import { place, undoable } from "../_shared/menu";
import { settings } from "./settings";
import { hide, isHidden, isRequestHidden, isShowing, listed, load, problem, reload, show, start, stop, unhide } from "./store";

const item = (label: string, icon: IconComponent, run: () => () => void) => undoable("vc-chf-person", label, icon, run);

/** Each entry is offered only where it would do something */
const userCtx: NavContextMenuPatchCallback = (children, { user }: { user?: User; }) => {
    if (!user || user.id === UserStore.getCurrentUser()?.id) return;

    const { id } = user;
    const type = realType(id);

    if (isHidden(id)) place(children, 30, item("Unhide Friend", EyeIcon, () => unhide(id)));
    else if (type === FRIEND) place(children, 30, item("Hide Friend", PersonOffIcon, () => hide(id)));
    else if (isRequestHidden(id)) place(children, 31, item("Unhide Friend Request", EyeIcon, () => unhide(id)));
    else if (type === INCOMING) place(children, 31, item("Hide Friend Request", PersonRemoveIcon, () => hide(id)));
};

migratePluginSettings("HideFriends", "CustomPluginHideFriends");

// Read while Discord is still loading, whether the plugin is on or not: the settings page lists them
setTimeout(() => void load(), 0);

export default definePlugin({
    name: "HideFriends",
    description: "Hide friends and friend requests",
    authors: [{ name: "reqon", id: 497562304498368513n }],
    enabledByDefault: true,

    // Before Discord connects, so nobody hidden is ever on screen for a moment first
    get startAt() { return early("HideFriends"); },

    settings,

    // Search keeps its own copy of who is a friend - see searchPatch
    patches: [searchPatch()],

    /** Everything but search works without the patch, so switching on never waits for a reload */
    patchesLive: () => true,

    /** What is wrong right now, for Reqord Settings. Empty when nothing is */
    hubProblem: problem,

    /** How many are hidden, for Reqord Settings */
    hubStatus: () => listed().length,

    /** For Show Hidden: whether it is showing what it hides for now, and a way to switch */
    hubShowing: isShowing,
    hubShow: show,

    contextMenus: {
        "user-context": userCtx,
        // the ... menu on a profile, which hands over a person the same way
        "user-profile-actions": userCtx,
        "user-profile-overflow-menu": userCtx
    },

    /** Told by Cloud Sync that the saved copy was replaced */
    dataChanged: reload,

    start,
    stop
});
