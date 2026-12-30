/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { definePluginSettings } from "@api/Settings";
import { OptionType } from "@utils/types";

import { keepSetting, menuSettings } from "../_shared/settings";
import { ShiftedList } from "./ShiftedList";
import { keep } from "./store";

export const settings = definePluginSettings({
    ...menuSettings(() => settings, "Fake Time", { messageMenu: "Messages", channelMenu: "Conversations", userMenu: "People" }),
    ...keepSetting("Moved conversations stay moved", on => keep(on)),
    list: {
        type: OptionType.COMPONENT,
        component: ShiftedList
    }
});
