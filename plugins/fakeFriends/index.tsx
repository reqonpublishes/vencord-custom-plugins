/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { NavContextMenuPatchCallback } from "@api/ContextMenu";
import { isPluginEnabled } from "@api/PluginManager";
import definePlugin from "@utils/types";
import { Guild, User } from "@vencord/discord-types";
import { UserStore } from "@webpack/common";

import { early } from "../_shared/atLoad";
import { searchPatch } from "../_shared/friends/search";
import { BlockIcon, IconComponent, MailIcon, PersonAddIcon, PersonRemoveIcon, SendIcon } from "../_shared/icons";
import { entry, place, undoable } from "../_shared/menu";
import { openFakeRequests } from "./ServerModal";
import { settings } from "./settings";
import { Fake, fakeAs, fakeOf, listed, load, problem, reload, start, stop, unfake, wouldShow } from "./store";

/** Each kind of fake, what it is called, and where it sits in the menu */
const KINDS: { fake: Fake; add: string; remove: string; icon: IconComponent; rank: number; }[] = [
    { fake: "friended", add: "Fake Friend", remove: "Remove Fake Friend", icon: PersonAddIcon, rank: 35 },
    { fake: "incoming", add: "Fake Incoming Request", remove: "Remove Fake Request", icon: MailIcon, rank: 36 },
    { fake: "pending", add: "Fake Outgoing Request", remove: "Remove Fake Request", icon: SendIcon, rank: 37 },
    { fake: "blocked", add: "Fake Block", remove: "Remove Fake Block", icon: BlockIcon, rank: 38 }
];

const item = (id: string, label: string, icon: IconComponent, run: () => () => void) => undoable("vc-cff-" + id, label, icon, run);

/** Somebody faked shows the one way back. Anybody else shows what can be faked about them */
const userCtx: NavContextMenuPatchCallback = (children, { user }: { user?: User; }) => {
    if (!user || user.id === UserStore.getCurrentUser()?.id) return;

    const { id } = user;
    const now = KINDS.find(kind => kind.fake === fakeOf(id));
    if (now) return place(children, now.rank, item("remove", now.remove, PersonRemoveIcon, () => unfake(id)));

    for (const { fake, add, icon, rank } of KINDS) {
        if (wouldShow(id, fake)) place(children, rank, item(fake, add, icon, () => fakeAs(id, fake)));
    }
};

/** A server: requests from many people in it at once */
const guildCtx: NavContextMenuPatchCallback = (children, { guild }: { guild?: Guild; }) => {
    if (guild?.id) place(children, 36, entry("vc-cff-server", "Fake Friend Requests", MailIcon, () => openFakeRequests(guild.id)));
};

// Read while Discord is still loading, whether the plugin is on or not: the settings page lists them
setTimeout(() => void load(), 0);

export default definePlugin({
    name: "FakeFriends",
    description: "Add fake friends, friend requests and blocks",
    authors: [{ name: "reqon", id: 497562304498368513n }],
    enabledByDefault: true,

    // Before Discord connects, so everybody faked is there from the start
    get startAt() { return early("FakeFriends"); },

    settings,

    // Hide Friends has the same patch, and only one of them puts it in
    patches: [searchPatch(() => !isPluginEnabled("HideFriends"))],

    /** Everything but search works without the patch, so switching on never waits for a reload */
    patchesLive: () => true,

    /** What is wrong right now, for Reqord Settings. Empty when nothing is */
    hubProblem: problem,

    /** How many there are, for Reqord Settings */
    hubStatus: () => listed().length,

    contextMenus: {
        "user-context": userCtx,
        "guild-context": guildCtx,
        // the ... menu on a profile, which hands over a person the same way
        "user-profile-actions": userCtx,
        "user-profile-overflow-menu": userCtx
    },

    /** Told by Cloud Sync that the saved copy was replaced */
    dataChanged: reload,

    start,
    stop
});
