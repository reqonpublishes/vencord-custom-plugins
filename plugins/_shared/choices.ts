/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

export type When = "always" | "ctrl" | "never";

/**
 * What is chosen on Reqord Settings for all of these plugins at once.
 *
 * Nothing is chosen while that is off, and each plugin does as it would by itself.
 */
export const choices = {
    /** When right-click entries show */
    menus: "always" as When,
    /** When the buttons in the bar above a message show. Null leaves that to each plugin */
    hover: null as When | null,
    /** Whether Ctrl+Z takes back the last hide or fake */
    undo: true,
    /** Goes to a plugin's list on the Messages page, while there is one */
    openList: null as ((plugin: string) => void) | null
};
