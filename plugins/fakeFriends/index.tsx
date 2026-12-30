/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { NavContextMenuPatchCallback } from "@api/ContextMenu";
import { isPluginEnabled } from "@api/PluginManager";
import definePlugin from "@utils/types";
import { User } from "@vencord/discord-types";
import { Menu, UserStore } from "@webpack/common";

import { early } from "../_shared/atLoad";
import { searchPatch } from "../_shared/friends/search";
import { BlockIcon, IconComponent, MailIcon, PersonAddIcon, PersonRemoveIcon, SendIcon } from "../_shared/icons";
import { place } from "../_shared/menu";
import { About } from "../_shared/ui";
import { remember } from "../_shared/undo";
import { settings } from "./settings";
import { Fake, fakeAs, fakeOf, listed, load, problem, reload, start, stop, unfake, wouldShow } from "./store";

/** Each kind of fake, what it is called, and where it sits in the menu */
const KINDS: { fake: Fake; add: string; remove: string; icon: IconComponent; rank: number; }[] = [
    { fake: "friended", add: "Fake Friend", remove: "Remove Fake Friend", icon: PersonAddIcon, rank: 35 },
    { fake: "incoming", add: "Fake Incoming Request", remove: "Remove Fake Request", icon: MailIcon, rank: 36 },
    { fake: "pending", add: "Fake Outgoing Request", remove: "Remove Fake Request", icon: SendIcon, rank: 37 },
    { fake: "blocked", add: "Fake Block", remove: "Remove Fake Block", icon: BlockIcon, rank: 38 }
];

/** One entry, with its icon on both sides of the label the way Discord draws its own */
const item = (id: string, label: string, Icon: IconComponent, action: () => () => void) => (
    <Menu.MenuItem
        id={"vc-cff-" + id}
        key={id}
        label={label}
        icon={Icon}
        leadingAccessory={{ type: "icon", icon: Icon }}
        action={() => remember(label, action())}
    />
);

/** Somebody faked shows the one way back. Anybody else shows what can be faked about them */
const userCtx = (wanted: () => boolean): NavContextMenuPatchCallback => (children, { user }: { user?: User; }) => {
    if (!user || !wanted() || user.id === UserStore.getCurrentUser()?.id) return;

    const { id } = user;
    const now = KINDS.find(kind => kind.fake === fakeOf(id));
    if (now) return place(children, now.rank, item("remove", now.remove, PersonRemoveIcon, () => unfake(id)));

    for (const { fake, add, icon, rank } of KINDS) {
        if (wouldShow(id, fake)) place(children, rank, item(fake, add, icon, () => fakeAs(id, fake)));
    }
};

const inProfiles = userCtx(() => settings.store.profileMenu);

// Read while Discord is still loading, whether the plugin is on or not: the settings page lists them
setTimeout(() => void load(), 0);

const plural = (n: number, word: string) => n ? `${n} ${word}${n === 1 ? "" : "s"}` : "";

export default definePlugin({
    name: "FakeFriends",
    description: "Add friends, requests and blocks that are not real.",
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

    /** One line for Reqord Settings: how much is faked */
    hubSummary: () => [
        plural(listed("friended").length, "friend"),
        plural(listed("incoming").length + listed("pending").length, "request"),
        plural(listed("blocked").length, "block")
    ].filter(Boolean).join(", "),

    settingsAboutComponent: () => (
        <About
            icon={PersonAddIcon}
            title="Fake friends, requests and blocks"
            steps={[
                <>Right-click someone and open <strong>Fake Options</strong>.</>,
                <>Make them a friend, a request to or from you, or blocked.</>,
                <>To add someone you share nothing with, use their user ID below.</>,
                <>Accept, Decline, Remove and Unblock on anything fake never reach Discord.</>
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
