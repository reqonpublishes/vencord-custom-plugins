/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { definePluginSettings } from "@api/Settings";
import { OptionType } from "@utils/types";

import { hoverSettings, keepSetting, menuSettings } from "../_shared/settings";
import { EditedSetting } from "./EditedPanel";
import { keep } from "./store";

export const settings = definePluginSettings({
    ...menuSettings(() => settings, "Inspect Message", { messageMenu: "Messages" }),
    ...hoverSettings(() => settings, "Inspect"),
    ...keepSetting("Changed messages stay changed", on => keep(on)),
    clearAll: {
        type: OptionType.COMPONENT,
        component: EditedSetting
    }
});
