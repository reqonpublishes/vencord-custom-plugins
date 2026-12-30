/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { definePluginSettings } from "@api/Settings";
import { OptionType } from "@utils/types";

import { keepSetting, menuSettings } from "../_shared/settings";
import { FakeList } from "./FakeList";
import { keep } from "./store";

export const settings = definePluginSettings({
    ...menuSettings(() => settings, "Fake Options", { userMenu: "People", profileMenu: "Profiles" }),
    ...keepSetting("Fake friends, requests and blocks stay", on => keep(on)),
    people: {
        type: OptionType.COMPONENT,
        component: FakeList
    }
});
