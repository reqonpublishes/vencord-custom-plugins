/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { cl } from "./classes";
import { dayOf, timeOfDay } from "./time";

const TICKS = [...Array(12).keys()];

/** A time on a clock, with the day under it. The one to look at is `lit` */
export function Clock({ label, at, lit }: { label: string; at: number; lit?: boolean; }) {
    const date = new Date(at);
    const minutes = date.getMinutes();
    const hours = date.getHours() % 12 + minutes / 60;

    return (
        <div className={cl("clock", lit ? "clock-lit" : "")}>
            <svg viewBox="0 0 100 100" aria-hidden>
                <circle cx="50" cy="50" r="46" className={cl("clock-rim")} />
                {TICKS.map(tick => <path key={tick} d={tick % 3 ? "M50 14v3" : "M50 13v7"} transform={`rotate(${tick * 30} 50 50)`} className={cl("clock-tick")} />)}
                <path d="M50 50V30" transform={`rotate(${hours * 30} 50 50)`} className={cl("clock-hour")} />
                <path d="M50 50V20" transform={`rotate(${minutes * 6} 50 50)`} className={cl("clock-minute")} />
                <circle cx="50" cy="50" r="4" className={cl("clock-pin")} />
            </svg>
            <div>
                <div className={cl("clock-label")}>{label}</div>
                <div className={cl("clock-time")}>{timeOfDay(at)}</div>
                <div className={cl("clock-day")}>{dayOf(at)}</div>
            </div>
        </div>
    );
}
