/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { i18n } from "@webpack/common";

/** Dates and times the way Discord writes them: in its language, by the clock picked in its settings */

type How = Intl.DateTimeFormatOptions;

const DAY = 24 * 60 * 60_000;

function writer(how: How) {
    const { currentLocale, formatConfig }: any = i18n.intl;
    return new Intl.DateTimeFormat(currentLocale, { ...how, hourCycle: formatConfig?.time?.short?.hourCycle });
}

export const write = (at: number, how: How) => writer(how).format(at);

/** Whether that clock goes to 12, with AM and PM */
export const goesTo12 = () => !!writer({ hour: "numeric" }).resolvedOptions().hour12;

const isSameDay = (a: number, b: number) => new Date(a).toDateString() === new Date(b).toDateString();
/** The year, unless it is this one */
const yearOf = (at: number) => new Date(at).getFullYear() === new Date().getFullYear() ? undefined : "numeric";

/** "4:53 PM" */
export const timeOfDay = (at: number) => write(at, { hour: "numeric", minute: "2-digit" });

/** "Oct 5, 4:53 PM" */
export const dayAndTime = (at: number) => write(at, { day: "numeric", month: "short", year: yearOf(at), hour: "numeric", minute: "2-digit" });

/** "Today", "Yesterday" or "Monday, October 5", as a chat says which day it is */
export function dayOf(at: number) {
    if (isSameDay(at, Date.now())) return "Today";
    if (isSameDay(at, Date.now() - DAY)) return "Yesterday";
    return write(at, { weekday: "long", day: "numeric", month: "long", year: yearOf(at) });
}

/** As short as it can be said: "4:53 PM" today, "Mon 4:53 PM" this week, "Oct 5" before that */
export function shortTime(at: number) {
    const ago = Date.now() - at;
    if (isSameDay(at, Date.now())) return timeOfDay(at);
    if (ago > 0 && ago < 6 * DAY) return write(at, { weekday: "short", hour: "numeric", minute: "2-digit" });
    return write(at, { day: "numeric", month: "short", year: yearOf(at) });
}
