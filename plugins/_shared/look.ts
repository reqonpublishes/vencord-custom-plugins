/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import "./look.css";

/** The colors of these plugins' pages and windows: two that blend, and one that white text reads on */
export const THEMES = {
    sunset: { name: "Sunset", from: "#ff9a5a", to: "#e8336d", fill: "#d62a62" },
    ocean: { name: "Ocean", from: "#3fd0f5", to: "#3b62f6", fill: "#3459e6" },
    forest: { name: "Forest", from: "#a5e36b", to: "#0f9f75", fill: "#0b7f5d" },
    grape: { name: "Grape", from: "#d58bff", to: "#7140f2", fill: "#7140f2" },
    candy: { name: "Candy", from: "#ffb3dc", to: "#f2459a", fill: "#cf2b7d" },
    gold: { name: "Gold", from: "#ffdf75", to: "#f58a1f", fill: "#b45c06" },
    discord: { name: "Discord", from: "#8ea1ff", to: "#5865f2", fill: "#5865f2" },
    mono: { name: "Mono", from: "#c9ccd6", to: "#7c808c", fill: "#646873" }
};

export type Theme = keyof typeof THEMES;

/** Everything of these plugins that is on screen goes by it right away */
export function setTheme(theme: Theme) {
    const { from, to, fill } = THEMES[theme] ?? THEMES.sunset;
    const { style } = document.documentElement;

    style.setProperty("--vc-cp-from", from);
    style.setProperty("--vc-cp-to", to);
    style.setProperty("--vc-cp-fill", fill);
}
