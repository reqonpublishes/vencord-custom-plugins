/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { NavContextMenuPatchCallback } from "@api/ContextMenu";
import { ContextMenuApi, Menu } from "@webpack/common";
import type { UIEvent } from "react";

import { ENTRIES, isEnabled, pluginOf, setOn, summaryOf } from "./hub";
import { isProtecting } from "./protect";

/**
 * Quick switches for the Hide plugins, on a right-click of your own account in the bottom left.
 *
 * Unticking one shows what it hides for now and leaves the plugin on, so its menus still work:
 * hide another DM while they are all showing and it goes out of sight with the rest once the
 * tick goes back. Switching the plugin off is still on Reqord Settings.
 *
 * Vencord's own AccountPanelServerProfile has a menu there already, and these join it. Without
 * that plugin this one opens a menu of the same name, so both ways end up the same.
 */
export const ACCOUNT_MENU = "vc-ap-server-profile";

/** Whether one is hiding right now: on, and not showing for the moment */
function hiding(name: string) {
    const plugin = pluginOf(name);
    if (!plugin?.started) return false;
    if (plugin.hubShow) return !plugin.hubShowing?.();
    return !!plugin.hubHiding?.();
}

function flip(name: string) {
    const plugin = pluginOf(name);
    // Switched off on Reqord Settings: ticking it is asking for it on, and on is hiding
    if (!plugin?.started) setOn(name, true);
    else if (plugin.hubShow) plugin.hubShow(!plugin.hubShowing?.());
    else plugin.hubSetHiding?.(!plugin.hubHiding?.());
}

/** The switches there are to show: none while a screen is shared, when hiding is not to be undone */
function items() {
    if (isProtecting()) return [];

    return ENTRIES
        .filter(entry => entry.section === "hide" && isEnabled(entry.plugin))
        .filter(entry => pluginOf(entry.plugin)?.hubShow || pluginOf(entry.plugin)?.hubSetHiding)
        .map(entry => {
            const on = hiding(entry.plugin);
            const showing = pluginOf(entry.plugin)?.started && !on && !!pluginOf(entry.plugin)?.hubShow;
            return (
                <Menu.MenuCheckboxItem
                    key={entry.plugin}
                    id={`vc-hub-quick-${entry.plugin}`}
                    label={entry.label}
                    subtext={showing ? "Showing them for now" : on ? summaryOf(entry) || undefined : undefined}
                    checked={on}
                    action={() => {
                        flip(entry.plugin);
                        // the menu does not draw itself again, so it closes on what was chosen
                        ContextMenuApi.closeContextMenu();
                    }}
                />
            );
        });
}

export const quickToggles: NavContextMenuPatchCallback = children => {
    const list = items();
    if (list.length) children.push(<Menu.MenuGroup key="vc-hub-quick" label="Reqord">{list}</Menu.MenuGroup>);
};

/** The menu of the same name, for when AccountPanelServerProfile is not there to open one */
export function openAccountMenu(event: UIEvent) {
    if (!items().length) return;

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
