/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { definePluginSettings } from "@api/Settings";
import { OptionType } from "@utils/types";

import { choices, usual } from "../_shared/choices";
import { Accent, setAccent } from "../_shared/look";
import { Button } from "../_shared/native";
import { FAKES } from "./hub";
import { refresh } from "./protect";
import { openPage } from "./sidebar";

const sayAgain = () => sayChoices();

/** All of it is set on the pages under Reqord Settings. The plugin's own window only leads there */
export const settings = definePluginSettings({
    open: {
        type: OptionType.COMPONENT,
        component: () => <Button text="Open Reqord Settings" onClick={openPage} />
    },
    // Which plugins are switched off there. Vencord still has them enabled, so switching one on needs
    // no reload. The fake ones start off
    off: { type: OptionType.CUSTOM, default: [...FAKES] },
    // Which ones were on when all of them were switched off, so those come back
    paused: { type: OptionType.CUSTOM, default: [] as string[] },

    // The color of the switches and buttons on all of their pages and windows
    accent: { type: OptionType.CUSTOM, default: "green" as Accent, onChange: setAccent },

    // When right-click entries and the buttons above a message show, and whether Ctrl+Z takes back the
    // last hide or fake
    menuButtons: { type: OptionType.CUSTOM, default: usual.menus, onChange: sayAgain },
    hoverButtons: { type: OptionType.CUSTOM, default: usual.buttons, onChange: sayAgain },
    undo: { type: OptionType.CUSTOM, default: usual.undo, onChange: sayAgain },

    // Screen Share Protection, whether Streamer Mode counts as sharing, and what else it does
    shareProtection: { type: OptionType.CUSTOM, default: true, onChange: refresh },
    streamerMode: { type: OptionType.CUSTOM, default: true, onChange: refresh },
    // With OBS open Streamer Mode can be on all day, and somebody writing to you for the first time
    // would not show up
    hideNewWhileSharing: { type: OptionType.CUSTOM, default: false, onChange: refresh },
    sharePlain: { type: OptionType.CUSTOM, default: false, onChange: refresh }
});

/** Tell the other plugins what is chosen here. Without this one they do the usual */
export function sayChoices(on = true) {
    const { menuButtons, hoverButtons, undo, accent } = settings.store;
    setAccent(accent);
    Object.assign(choices, on ? { menus: menuButtons, buttons: hoverButtons, undo } : usual);
}
