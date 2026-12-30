/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import "./art.css";

import { cl } from "./classes";
import {
    BellIcon, BoltIcon, BookmarkIcon, ChatAddIcon, ChatOffIcon, ClockIcon, CloudIcon, GavelIcon, IconComponent, IdIcon, MailIcon, MailOffIcon, PencilIcon, PersonAddIcon, PersonOffIcon, PhoneIcon, PhoneOffIcon, PuzzleIcon, ScreenIcon, ServerOffIcon, SpeedIcon, TimerIcon
} from "./icons";

/** The icon of each plugin */
const ART: Record<string, IconComponent> = {
    All: PuzzleIcon,
    ShareProtection: ScreenIcon,

    InspectMessages: PencilIcon,
    InspectProfiles: IdIcon,

    HideMessages: ChatOffIcon,
    HideDMs: MailOffIcon,
    HideFriends: PersonOffIcon,
    HideServers: ServerOffIcon,
    HideCall: PhoneOffIcon,

    FakeMessages: ChatAddIcon,
    FakeFriends: PersonAddIcon,
    FakeCalls: PhoneIcon,
    FakeTime: ClockIcon,
    FakeNotifications: BellIcon,
    FakeMod: GavelIcon,

    Bookmarks: BookmarkIcon,
    QuietDMs: MailIcon,
    CallLength: TimerIcon,
    QuickRestart: BoltIcon,
    Performance: SpeedIcon,

    CloudSync: CloudIcon
};

/** A plugin's icon, in the color of Discord's own. Darker while the plugin is off */
export function Art({ of, off, big }: { of: string; off?: boolean; big?: boolean; }) {
    const Icon = ART[of];
    const size = big ? 40 : 24;
    return Icon ? <span className={cl("art", off ? "art-off" : "")} aria-hidden><Icon height={size} width={size} /></span> : null;
}
