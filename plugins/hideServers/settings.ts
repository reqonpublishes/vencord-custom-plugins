/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { definePluginSettings } from "@api/Settings";
import { OptionType } from "@utils/types";

import { keepSetting, menuSettings } from "../_shared/settings";
import { HiddenList } from "./HiddenList";
import { keep } from "./store";

export const settings = definePluginSettings({
    ...menuSettings(() => settings, "Hide Server and Hide Channel", { guildMenu: "Servers", channelMenu: "Channels" }),
    switcher: {
        type: OptionType.BOOLEAN,
        displayName: "Hide from the quick switcher",
        description: "Hidden servers and their channels do not show in Ctrl+K.",
        default: true
    },
    ...keepSetting("Hidden servers and channels stay hidden", on => keep(on)),
    hidden: {
        type: OptionType.COMPONENT,
        component: HiddenList
    }
});
