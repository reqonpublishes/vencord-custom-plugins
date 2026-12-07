/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { NavContextMenuPatchCallback } from "@api/ContextMenu";
import { Menu } from "@webpack/common";

import { ENTRIES, pluginOf } from "./hub";
import { isProtecting } from "./protect";

/**
 * One option on a right-click of your own account in the bottom left: Show Hidden.
 *
 * Choosing it shows everything the Hide plugins hide, for the moment, and leaves them all on, so
 * their menus still work: hide another DM while they show and it goes out of sight with the
 * rest once Hide Again is chosen. Switching a plugin off is still on Reqord Settings.
 *
 * While a screen is shared the option is not there at all, so the menu is Discord's own, and a
 * share starting hides everything again (see endShowing).
 *
 * The menu is Vencord's own AccountPanelServerProfile one (View Server Profile), which Reqord
 * switches on, so the normal options are always there beside this.
 */
export const ACCOUNT_MENU = "vc-ap-server-profile";

/** The Hide plugins that are on and can show what they hide for a moment */
function hiders() {
    return ENTRIES
        .filter(entry => entry.section === "hide")
        .map(entry => ({ entry, plugin: pluginOf(entry.plugin) }))
        .filter(({ plugin }) => plugin?.started && plugin.hubShow);
}

const showing = () => hiders().some(({ plugin }) => plugin.hubShowing?.());

function setShowing(next: boolean) {
    for (const { plugin } of hiders()) plugin.hubShow(next);
}

/** Whether any of them has something hidden right now */
const anyHidden = () => hiders().some(({ plugin }) => {
    try { return !!plugin.hubSummary?.(); } catch { return false; }
});

/**
 * Made like the two options above it: one line whose words say what it will do, greyed out
 * when there is nothing for it to do. Nothing at all while a screen is shared or no Hide plugin
 * is on, so the menu is only the normal one then.
 */
export const quickToggles: NavContextMenuPatchCallback = children => {
    if (isProtecting() || !hiders().length) return;
    const on = showing();
    children.push(
        <Menu.MenuGroup key="vc-hub-quick">
            <Menu.MenuItem
                id="vc-hub-show-hidden"
                label={on ? "Hide Again" : "Show Hidden"}
                disabled={!on && !anyHidden()}
                action={() => setShowing(!on)}
            />
        </Menu.MenuGroup>
    );
};

/** A screen share starting: everything that was showing for the moment goes back out of sight */
export function endShowing() {
    for (const entry of ENTRIES) {
        const plugin = pluginOf(entry.plugin);
        if (plugin?.started && plugin.hubShowing?.()) plugin.hubShow(false);
    }
}
