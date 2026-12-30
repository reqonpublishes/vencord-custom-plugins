/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { isPluginEnabled, plugins } from "@api/PluginManager";
import { Settings } from "@api/Settings";
import { StartAt } from "@utils/types";

/**
 * The plugins switched off in Reqord Settings. Vencord has them enabled all the same, so that what
 * they change in Discord's own code is in place and switching one on needs no reload.
 */
export function offList(): string[] {
    const off = isPluginEnabled("PluginHub") && Settings.plugins.PluginHub?.off;
    return Array.isArray(off) ? off : [];
}

/**
 * When a plugin starts that changes what Discord shows: while Discord is still loading, or the real
 * thing would be on screen for a moment first. One that is switched off is not started at all, or
 * what it changes would be on screen for a moment instead.
 */
export const early = (plugin: string): StartAt => offList().includes(plugin) ? "Off" as any : StartAt.Init;

/**
 * Which plugins Vencord had enabled when Discord loaded.
 *
 * What a plugin changes in Discord's own code can only go in as that code loads, so one that was off
 * then has to wait until the next time. Looked at right after Vencord has started, before anything
 * can be switched on or off, and when it knows which ones start on for somebody new.
 */
const on = new Set<string>();

setTimeout(() => {
    for (const name in plugins) if (isPluginEnabled(name)) on.add(name);
}, 0);

export const onAtLoad = (plugin: string) => on.has(plugin);
