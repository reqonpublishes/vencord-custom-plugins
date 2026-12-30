/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { definePluginSettings } from "@api/Settings";
import { OptionType } from "@utils/types";

import { hoverSettings, keepSetting, menuSettings } from "../_shared/settings";
import { AddedSetting } from "./AddedPanel";
import { messages } from "./store";

export const settings = definePluginSettings({
    ...menuSettings(() => settings, "Add Fake Message", { messageMenu: "Messages", channelMenu: "Conversations" }),
    ...hoverSettings(() => settings, "Add Fake Message"),
    ...keepSetting("Fake messages stay", on => messages.keep(on)),
    clearAll: {
        type: OptionType.COMPONENT,
        component: AddedSetting
    }
});
