/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { definePluginSettings } from "@api/Settings";
import { OptionType } from "@utils/types";

import { menuChips } from "../_shared/ui";
import { ShiftedList } from "./ShiftedList";
import { forgetSaved, keepSaved } from "./store";

export const settings = definePluginSettings({
    menus: {
        type: OptionType.COMPONENT,
        component: menuChips(() => settings, "Show in menus", "Which menus show Fake Time.", [{ key: "messageMenu", label: "Messages" }, { key: "channelMenu", label: "Conversations" }, { key: "userMenu", label: "People" }])
    },
    messageMenu: {
        type: OptionType.BOOLEAN,
        hidden: true,
        description: "Fake Time From Here and Up To Here on messages",
        default: true
    },
    channelMenu: {
        type: OptionType.BOOLEAN,
        hidden: true,
        description: "Fake Time on DMs and channels",
        default: true
    },
    userMenu: {
        type: OptionType.BOOLEAN,
        hidden: true,
        description: "Fake Time on people, for your DM with them",
        default: true
    },
    persist: {
        type: OptionType.BOOLEAN,
        displayName: "Keep after restart",
        description: "Moved conversations and parts stay moved after a restart.",
        default: true,
        // switching it off should not leave the old list sitting on disk
        onChange: (value: boolean) => value ? keepSaved() : forgetSaved()
    },
    list: {
        type: OptionType.COMPONENT,
        component: ShiftedList
    }
});
