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
import { About } from "../_shared/ui";
import { tally } from "../_shared/words";
import { settings } from "./settings";
import { friends, hiddenRequests, hide, isHidden, isRequestHidden, isShowing, load, problem, reload, show, start, stop, unhide } from "./store";

const item = (label: string, icon: IconComponent, run: () => () => void) => undoable("vc-chf-person", label, icon, run);

/** Each entry is offered only where it would do something */
const userCtx = (wanted: () => boolean): NavContextMenuPatchCallback => (children, { user }: { user?: User; }) => {
    if (!user || !wanted() || user.id === UserStore.getCurrentUser()?.id) return;

    const { id } = user;
    const type = realType(id);

    if (isHidden(id)) place(children, 30, item("Unhide Friend", EyeIcon, () => unhide(id)));
    else if (type === FRIEND) place(children, 30, item("Hide Friend", PersonOffIcon, () => hide(id)));
    else if (isRequestHidden(id)) place(children, 31, item("Unhide Friend Request", EyeIcon, () => unhide(id)));
    else if (type === INCOMING) place(children, 31, item("Hide Friend Request", PersonRemoveIcon, () => hide(id)));
};

const inProfiles = userCtx(() => settings.store.profileMenu);

migratePluginSettings("HideFriends", "CustomPluginHideFriends");

// Read while Discord is still loading, whether the plugin is on or not: the settings page lists them
setTimeout(() => void load(), 0);

export default definePlugin({
    name: "HideFriends",
    description: "Hide friends and friend requests.",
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

    /** One line for Reqord Settings: how many are hidden */
    hubSummary() {
        const hidden = tally({ friend: friends().length, request: hiddenRequests().length });
        return hidden && hidden + " hidden";
    },

    /** For Show Hidden: whether it is showing what it hides for now, and a way to switch */
    hubShowing: isShowing,
    hubShow: show,

    settingsAboutComponent: () => (
        <About
            icon={PersonOffIcon}
            title="Hide friends and friend requests"
            steps={[
                <>Right-click a friend and choose <strong>Hide Friend</strong>. They show as not added until you unhide them.</>,
                <>Right-click someone who sent you a request and choose <strong>Hide Friend Request</strong>. It is not answered.</>,
                <>Hide everyone at once, or unhide any of them, from the list below.</>
            ]}
        />
    ),

    contextMenus: {
        "user-context": userCtx(() => settings.store.userMenu),
        // the ... menu on a profile, which hands over a person the same way
        "user-profile-actions": inProfiles,
        "user-profile-overflow-menu": inProfiles
    },

    /** Told by Cloud Sync that the saved copy was replaced */
    dataChanged: reload,

    start,
    stop
});
