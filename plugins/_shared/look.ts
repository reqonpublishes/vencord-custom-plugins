/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import "./look.css";

/** The color of the switches and buttons on these plugins' pages and windows. White text reads on each */
export const ACCENTS = {
    green: { name: "Green", color: "#248046" },
    blurple: { name: "Blurple", color: "#5865f2" },
    purple: { name: "Purple", color: "#8447c9" },
    pink: { name: "Pink", color: "#c2417c" },
    red: { name: "Red", color: "#c93b3e" },
    orange: { name: "Orange", color: "#b85a1b" },
    grey: { name: "Grey", color: "#6d6f78" }
};

export type Accent = keyof typeof ACCENTS;

/** Everything of these plugins that is on screen goes by it right away */
export const setAccent = (accent: Accent) =>
    document.documentElement.style.setProperty("--vc-cp-fill", (ACCENTS[accent] ?? ACCENTS.green).color);
