/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import "./art.css";

import { cl } from "./classes";
import {
    BellIcon, BoltIcon, BookmarkIcon, ChatAddIcon, ChatIcon, ClockIcon, CloudIcon, EyeOffIcon, GavelIcon, IconComponent, IdIcon, MailIcon, PencilIcon, PersonAddIcon, PersonIcon, PhoneIcon, PuzzleIcon, ScreenIcon, ServerIcon, SpeedIcon, TimerIcon
} from "./icons";

/** Colors that are all as bright as each other, by where they are on the color wheel */
const color = (hue: number) => `oklch(0.62 0.15 ${hue})`;

/** The icon of a plugin and its color. Each group has colors of its own, next to each other on the wheel */
const ART: Record<string, [icon: IconComponent, color: string]> = {
    All: [PuzzleIcon, color(275)],
    ShareProtection: [ScreenIcon, color(155)],

    InspectMessages: [PencilIcon, color(250)],
    InspectProfiles: [IdIcon, color(232)],

    HideMessages: [ChatIcon, color(278)],
    HideDMs: [MailIcon, color(288)],
    HideFriends: [PersonIcon, color(298)],
    HideServers: [ServerIcon, color(308)],
    HideCall: [PhoneIcon, color(318)],

    FakeMessages: [ChatAddIcon, color(345)],
    FakeFriends: [PersonAddIcon, color(355)],
    FakeCalls: [PhoneIcon, color(5)],
    FakeTime: [ClockIcon, color(40)],
    FakeNotifications: [BellIcon, color(52)],
    FakeMod: [GavelIcon, color(64)],

    Bookmarks: [BookmarkIcon, color(150)],
    QuietDMs: [MailIcon, color(162)],
    CallLength: [TimerIcon, color(174)],
    QuickRestart: [BoltIcon, color(190)],
    Performance: [SpeedIcon, color(208)],

    CloudSync: [CloudIcon, color(240)]
};

/** A plugin's icon on its color, like an app's. The Hide ones have a crossed out eye in the corner. Grey while the plugin is off */
export function Art({ of, off, big }: { of: string; off?: boolean; big?: boolean; }) {
    if (!ART[of]) return null;
    const [Icon, color] = ART[of];

    return (
        <span className={cl("art", big ? "art-big" : "", off ? "art-off" : "")} style={{ "--art": color } as any} aria-hidden>
            <Icon height={big ? 40 : 28} width={big ? 40 : 28} />
            {of.startsWith("Hide") && <span className={cl("art-eye")}><EyeOffIcon height={big ? 18 : 14} width={big ? 18 : 14} /></span>}
        </span>
    );
}
