/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import "./art.css";

import { cl } from "./classes";
import { PICTURES } from "./pictures";

/** The picture of a plugin, over all of what it is in. Grey while the plugin is off */
export const Art = ({ of, off, className = "" }: { of: string; off?: boolean; className?: string; }) => (
    <div className={`${cl("art", off ? "art-off" : "")} ${className}`} aria-hidden>
        <img src={PICTURES[of]} alt="" draggable={false} />
    </div>
);
