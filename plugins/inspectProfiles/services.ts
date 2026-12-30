/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { findByPropsLazy } from "@webpack";

/** What Discord can connect an account of: their names and their logos */
const Platforms: {
    get(type: string): { name: string; icon?: { lightSVG?: string; darkSVG?: string; }; } | undefined;
    filter(test: (service: any) => boolean): any[];
} = findByPropsLazy("isSupported", "getByUrl");

export function serviceOf(type: string): { name: string; logo?: string; } {
    try {
        const { name, icon } = Platforms.get(type)!;
        return { name, logo: document.documentElement.classList.contains("theme-light") ? icon?.lightSVG : icon?.darkSVG };
    } catch {
        return { name: type };
    }
}

/** All of them, apart from Discord's own test ones */
export function services(): { value: string; label: string; }[] {
    try {
        return Platforms.filter(({ type }) => !type.endsWith("-stg"))
            .map(({ type, name }) => ({ value: type, label: name }))
            .sort((a, b) => a.label.localeCompare(b.label));
    } catch {
        return [{ value: "spotify", label: "Spotify" }];
    }
}
