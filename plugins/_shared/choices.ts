/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

export type When = "always" | "ctrl" | "never";

/** What is chosen on Reqord Settings for all of these plugins at once. Without that they do this */
export const usual = {
    /** When right-click entries show */
    menus: "always" as When,
    /** When the buttons in the bar above a message show */
    buttons: "ctrl" as When,
    /** Whether Ctrl+Z takes back the last hide or fake */
    undo: true
};

export const choices = { ...usual };
