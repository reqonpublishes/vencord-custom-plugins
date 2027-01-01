/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { NavContextMenuPatchCallback } from "@api/ContextMenu";
import { Menu, UserStore } from "@webpack/common";

import { ENTRIES, isOn, pluginOf, statusOf } from "./hub";
import { lookingPlain } from "./plain";

/**
 * One option on a right-click of your own account in the bottom left, or of yourself anywhere: Show Hidden.
 *
 * Choosing it shows everything the Hide plugins hide, for the moment, and leaves them all on, so
 * their menus still work: hide another DM while they show and it goes out of sight with the
 * rest once Hide Again is chosen. Switching a plugin off is still on Reqord Settings.
 *
 * It is there while you share your screen too, unless that is to look like plain Discord. A share or
 * Streamer Mode starting hides everything again (see endShowing).
 *
 * The menu is Vencord's own AccountPanelServerProfile one (View Server Profile), which Reqord
 * switches on, so the normal options are always there beside this.
 */
export const ACCOUNT_MENU = "vc-ap-server-profile";

/** The Hide plugins that are on and can show what they hide for a moment */
const hiders = () => ENTRIES.map(({ plugin }) => plugin).filter(name => isOn(name) && pluginOf(name).hubShow);

const showing = () => hiders().some(name => pluginOf(name).hubShowing());

function setShowing(next: boolean) {
    for (const name of hiders()) pluginOf(name).hubShow(next);
}

/**
 * Made like the two options above it: one line whose words say what it will do, greyed out
 * when there is nothing for it to do. Nothing at all while this looks like plain Discord or no Hide
 * plugin is on, so the menu is only the normal one then.
 */
export const quickToggles: NavContextMenuPatchCallback = children => {
    if (lookingPlain() || !hiders().length) return;
    const on = showing();
    children.push(
        <Menu.MenuGroup key="vc-hub-quick">
            <Menu.MenuItem
                id="vc-hub-show-hidden"
                label={on ? "Hide Again" : "Show Hidden"}
                disabled={!on && !hiders().some(statusOf)}
                action={() => setShowing(!on)}
            />
        </Menu.MenuGroup>
    );
};

/** The same on yourself in a chat or a list of members */
export const quickTogglesOnYou: NavContextMenuPatchCallback = (children, props) => {
    if (props?.user?.id && props.user.id === UserStore.getCurrentUser()?.id) quickToggles(children, props);
};

/** A screen share starting: everything that was showing for the moment goes back out of sight */
export const endShowing = () => showing() && setShowing(false);
