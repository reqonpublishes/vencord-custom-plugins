/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { definePluginSettings } from "@api/Settings";
import { OptionType } from "@utils/types";

import { forgetSaved, keepSaved } from "../_shared/friends";
import { menuChips } from "../_shared/ui";
import { HiddenList } from "./HiddenList";
import { startImplicit, stopImplicit } from "./implicit";

/** Whether the plugin is running, so a setting changed while it is off waits for it to be on */
let running = false;

/** Told by the plugin as it starts and stops */
export function setRunning(on: boolean) {
    running = on;
    setImplicit(on && settings.store.hideImplicit !== false);
}

function setImplicit(on: boolean) {
    if (on && running) startImplicit();
    else stopImplicit();
}

export const settings = definePluginSettings({
    menus: {
        type: OptionType.COMPONENT,
        component: menuChips(() => settings, "Show in menus", "Which menus show Hide Friend.", [{ key: "userMenu", label: "People" }, { key: "profileMenu", label: "Profiles" }])
    },
    userMenu: {
        type: OptionType.BOOLEAN,
        hidden: true,
        description: "Show when you right-click someone",
        default: true
    },
    profileMenu: {
        type: OptionType.BOOLEAN,
        hidden: true,
        description: "Show in the ... menu on a profile",
        default: true
    },
    hideNew: {
        type: OptionType.BOOLEAN,
        displayName: "Hide new friends when turned back on",
        description: "Friends and requests from while it was off are hidden too.",
        default: false
    },
    persist: {
        type: OptionType.BOOLEAN,
        displayName: "Keep after restart",
        description: "Hidden friends stay hidden after a restart.",
        default: true,
        // switching it off should not leave the old list sitting on disk
        onChange: (value: boolean) => value ? keepSaved("hide") : forgetSaved("hide")
    },
    hideImplicit: {
        type: OptionType.BOOLEAN,
        displayName: "Hide the Implicit tab",
        description: "Removes the Implicit tab ImplicitRelationships adds to Friends.",
        default: true,
        onChange: (value: boolean) => setImplicit(value)
    },
    people: {
        type: OptionType.COMPONENT,
        component: HiddenList
    }
});
