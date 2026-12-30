/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { definePluginSettings } from "@api/Settings";
import { OptionType } from "@utils/types";

import { keepSetting, menuSettings } from "../_shared/settings";
import { HiddenList } from "./HiddenList";
import { keep, paintImplicit } from "./store";

export const settings = definePluginSettings({
    ...menuSettings(() => settings, "Hide Friend", { userMenu: "People", profileMenu: "Profiles" }),
    hideImplicit: {
        type: OptionType.BOOLEAN,
        displayName: "Hide the Implicit tab",
        description: "Removes the Implicit tab ImplicitRelationships adds to Friends.",
        default: true,
        // after the setting itself has changed
        onChange: () => setTimeout(paintImplicit, 0)
    },
    ...keepSetting("Hidden friends stay hidden", on => keep(on)),
    people: {
        type: OptionType.COMPONENT,
        component: HiddenList
    }
});
