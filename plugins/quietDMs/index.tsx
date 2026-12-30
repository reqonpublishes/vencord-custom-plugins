/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { findGroupChildrenByChildId, NavContextMenuPatchCallback } from "@api/ContextMenu";
import definePlugin from "@utils/types";
import { User } from "@vencord/discord-types";
import { React } from "@webpack/common";

import { openDM } from "../_shared/opened";
import { personOf } from "../_shared/people";
import { onFriendsPage } from "../_shared/places";
import { say } from "../_shared/say";

/**
 * Message on the Friends page opens the DM and leaves you there. Discord goes to it, which is a trip
 * back each time when you are going down the list. A click on somebody's row still does.
 */
const openQuietly = (id: string) => void openDM(id, () => say(`DM with ${personOf(id).name} opened`));

/** Message in the menu on somebody. Anywhere but on the Friends page it is Discord's own */
const userCtx: NavContextMenuPatchCallback = (children, { user }: { user?: User; }) => {
    if (!user || !onFriendsPage()) return;

    const group = findGroupChildrenByChildId("message-user", children);
    const at = group?.findIndex(child => child?.props?.id === "message-user") ?? -1;
    if (group && at !== -1) group[at] = React.cloneElement(group[at]!, { action: () => openQuietly(user.id) });
};

let running = false;

export default definePlugin({
    name: "QuietDMs",
    description: "Open DMs from the Friends page without leaving it",
    authors: [{ name: "reqon", id: 497562304498368513n }],
    enabledByDefault: true,

    patches: [
        {
            // The chat button on a row of the Friends page
            find: "peopleListItemRef=",
            replacement: {
                match: /handleMessageClick=(\i)=>\{/,
                replace: "handleMessageClick=$1=>{if($self.messaged($1,this.props.user))return;"
            }
        }
    ],

    /** That button was clicked. Says whether it was seen to: while the plugin is off, Discord does it */
    messaged(event: Event, user: User) {
        if (!running) return false;

        // The row around it goes to the DM
        event.stopPropagation();
        openQuietly(user.id);
        return true;
    },

    contextMenus: { "user-context": userCtx },

    start() {
        running = true;
    },

    stop() {
        running = false;
    }
});
