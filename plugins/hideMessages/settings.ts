/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { definePluginSettings } from "@api/Settings";
import { OptionType } from "@utils/types";

import { hoverSettings, keepSetting, menuSettings } from "../_shared/settings";
import { keep } from "./hidden";
import { HiddenSetting } from "./HiddenPanel";

export const settings = definePluginSettings({
    ...menuSettings(() => settings, "Hide Message", { messageMenu: "Messages", channelMenu: "Conversations", userMenu: "People", profileMenu: "Profiles" }),
    ...hoverSettings(() => settings, "Hide"),
    fillSearch: {
        type: OptionType.BOOLEAN,
        displayName: "Fill search pages",
        description: "Sends Discord extra searches to fill the gaps hidden results leave. Off, they stay hidden and some pages are short.",
        default: false
    },
    ...keepSetting("Hidden messages stay hidden", on => keep(on)),
    clearAll: {
        type: OptionType.COMPONENT,
        component: HiddenSetting
    }
});
