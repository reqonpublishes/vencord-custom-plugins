/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { NavContextMenuPatchCallback } from "@api/ContextMenu";
import { ContextMenuApi, Menu } from "@webpack/common";
import type { UIEvent } from "react";

import { ENTRIES, pluginOf } from "./hub";
import { isProtecting } from "./protect";

/**
 * One switch on a right-click of your own account in the bottom left: Show Hidden.
 *
 * Ticking it shows everything the Hide plugins hide, for the moment, and leaves them all on, so
 * their menus still work: hide another DM while it is ticked and it goes out of sight with the
 * rest once the tick comes off. Switching a plugin off is still on Reqord Settings.
 *
 * While a screen is shared the switch is not there at all, so the menu is Discord's own, and a
 * share starting hides everything again (see endShowing).
 *
 * Vencord's own AccountPanelServerProfile has a menu there already, and this joins it. Without
 * that plugin this one opens a menu of the same name, so both ways end up the same.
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

/** The switch, or nothing while a screen is shared or no Hide plugin is on */
function item() {
    if (isProtecting() || !hiders().length) return null;
    const on = showing();
    return (
        <Menu.MenuCheckboxItem
            id="vc-hub-show-hidden"
            label="Show Hidden"
            subtext={on ? "Hidden again when you untick it or share your screen" : "Show what Hide plugins hide, for now"}
            checked={on}
            action={() => {
                setShowing(!on);
                // the menu does not draw itself again, so it closes on what was chosen
                ContextMenuApi.closeContextMenu();
            }}
        />
    );
}

export const quickToggles: NavContextMenuPatchCallback = children => {
    const switcher = item();
    if (switcher) children.push(<Menu.MenuGroup key="vc-hub-quick">{switcher}</Menu.MenuGroup>);
};

/** The menu of the same name, for when AccountPanelServerProfile is not there to open one */
export function openAccountMenu(event: UIEvent) {
    // nothing to show: the right-click is left to Discord, as if Reqord were not there
    if (!item()) return;

    ContextMenuApi.openContextMenu(event as any, () => (
        <Menu.Menu navId={ACCOUNT_MENU} onClose={ContextMenuApi.closeContextMenu}>
            {[]}
        </Menu.Menu>
    ));
}

/** A screen share starting: everything that was showing for the moment goes back out of sight */
export function endShowing() {
    for (const entry of ENTRIES) {
        const plugin = pluginOf(entry.plugin);
        if (plugin?.started && plugin.hubShowing?.()) plugin.hubShow(false);
    }
}
