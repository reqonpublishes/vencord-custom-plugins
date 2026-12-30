/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { definePluginSettings } from "@api/Settings";
import { OptionType } from "@utils/types";

import { keepSetting, menuSettings } from "../_shared/settings";
import { AddedSetting } from "./AddedPanel";
import { calls } from "./store";

export const settings = definePluginSettings({
    ...menuSettings(() => settings, "Add Fake Call", { messageMenu: "Messages", channelMenu: "Conversations and people" }),
    ...keepSetting("Fake calls stay", on => calls.keep(on)),
    clearAll: {
        type: OptionType.COMPONENT,
        component: AddedSetting
    }
});
