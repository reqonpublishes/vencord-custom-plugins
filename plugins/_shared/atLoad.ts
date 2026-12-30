/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

/**
 * Which plugins were on when Discord loaded.
 *
 * What a plugin changes in Discord's own code can only go in as that code loads, so one that was off
 * then has to wait until the next time. Looked at right after Vencord has started, before anything
 * can be switched on or off, and when it knows which ones start on for somebody new.
 */
const on = new Set<string>();

setTimeout(() => {
    const manager = (window as any).Vencord?.Plugins;
    for (const name in manager?.plugins) if (manager.isPluginEnabled(name)) on.add(name);
}, 0);

export const onAtLoad = (plugin: string) => on.has(plugin);
