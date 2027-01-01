/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import "./styles.css";

import { classNameFactory } from "@api/Styles";
import { UserFlags } from "@vencord/discord-types/enums";
import { Popout, PresenceStore, useState } from "@webpack/common";
import type { ReactNode, RefObject } from "react";

import { FilterIcon, ImageIcon, PaletteIcon } from "../_shared/icons";
import { Button, TextButton } from "../_shared/native";

const cl = classNameFactory("vc-cff-");

/**
 * What the people in a server can be narrowed down to. All of it goes by what Discord sends about
 * everybody in the list anyway, so nobody's profile is ever asked for.
 */
export interface Filter {
    id: string;
    label: string;
    icon: ReactNode;
    /** Shown next to the name of whoever it fits */
    badge?: string;
    has(user: any, member: any): boolean;
}

const isAnimated = (picture?: string | null) => !!picture?.startsWith("a_");

const badgeUrl = (icon: string) => `https://cdn.discordapp.com/badge-icons/${icon}.png`;
const Badge = ({ icon }: { icon: string; }) => <img className={cl("badge")} src={badgeUrl(icon)} alt="" />;

/** Discord's own dots */
const DOTS = {
    online: "M6 0a6 6 0 1 0 0 12A6 6 0 0 0 6 0Z",
    idle: "M4.6.17A6 6 0 1 1 .17 7.4 5 5 0 0 0 4.6.17Z",
    dnd: "M6 0a6 6 0 1 0 0 12A6 6 0 0 0 6 0ZM3 4.75h6v2.5H3Z",
    offline: "M6 0a6 6 0 1 0 0 12A6 6 0 0 0 6 0Zm0 3a3 3 0 1 1 0 6 3 3 0 0 1 0-6Z"
};

const status = (id: keyof typeof DOTS, label: string): Filter => ({
    id, label,
    icon: <svg className={cl("dot", "dot-" + id)} viewBox="0 0 12 12" aria-hidden><path fillRule="evenodd" d={DOTS[id]} /></svg>,
    has: user => {
        const now = PresenceStore.getStatus(user.id);
        return id === (now in DOTS ? now : "offline");
    }
});

const badge = (id: string, label: string, icon: string, flag: number): Filter =>
    ({ id, label, badge: badgeUrl(icon), icon: <Badge icon={icon} />, has: user => !!(user.publicFlags & flag) });

/** Somebody fits when they are any one of what is picked in each of these */
const makeSections = (): { title: string; filters: Filter[]; }[] => [
    {
        title: "Status",
        filters: [status("online", "Online"), status("idle", "Idle"), status("dnd", "Do Not Disturb"), status("offline", "Offline")]
    },
    {
        title: "Nitro and looks",
        filters: [
            {
                // Discord only says it on their profile, so this goes by what nobody can have without it
                id: "nitro", label: "Nitro", icon: <Badge icon="7294f50817c5fe9fd98631d230ac2e5d" />,
                has: (user, member) => !!(user.premiumType || member.premiumSince || isAnimated(user.avatar) || user.banner || user.displayNameStyles || member.avatar || member.banner)
            },
            { id: "booster", label: "Server Booster", icon: <Badge icon="51040c70d4f20a921ad6674ff86fc95c" />, badge: badgeUrl("51040c70d4f20a921ad6674ff86fc95c"), has: (_, member) => !!member.premiumSince },
            { id: "decoration", label: "Avatar Decoration", icon: <PaletteIcon size="refresh_sm" />, has: user => !!user.avatarDecorationData },
            { id: "picture", label: "Has an Avatar", icon: <ImageIcon size="refresh_sm" />, has: (user, member) => !!(user.avatar || member.avatar) }
        ]
    },
    {
        title: "Badges",
        filters: [
            badge("developer", "Active Developer", "6bdc42827a38498929a4920da12695d9", UserFlags.ACTIVE_DEVELOPER),
            badge("early", "Early Supporter", "7060786766c9c840eb3019e725d2b358", UserFlags.PREMIUM_EARLY_SUPPORTER),
            badge("bravery", "HypeSquad Bravery", "8a88d63823d8a71cd5e390baa45efa02", UserFlags.HYPESQUAD_ONLINE_HOUSE_1),
            badge("brilliance", "HypeSquad Brilliance", "011940fd013da3f7fb926e4a1cd2e618", UserFlags.HYPESQUAD_ONLINE_HOUSE_2),
            badge("balance", "HypeSquad Balance", "3aa41de486fa12454c3761e8e223442e", UserFlags.HYPESQUAD_ONLINE_HOUSE_3),
            badge("events", "HypeSquad Events", "bf01d1073931f921909045f3a39fd264", UserFlags.HYPESQUAD),
            badge("botdeveloper", "Early Bot Developer", "6df5892e0f35b051f8b61eace34f4967", UserFlags.VERIFIED_DEVELOPER),
            badge("hunter", "Bug Hunter", "2717692c7dca7289b35297368a940dd0", UserFlags.BUG_HUNTER_LEVEL_1),
            badge("goldhunter", "Bug Hunter Gold", "848f79194d4be5ff5f81505cbd0ce1e6", UserFlags.BUG_HUNTER_LEVEL_2),
            badge("moderator", "Moderator Alumni", "fee1624003e2fee35cb398e125dc479b", UserFlags.CERTIFIED_MODERATOR),
            badge("partner", "Partner", "3f9748e53446a137a052f3454e2de41e", UserFlags.PARTNER),
            badge("staff", "Discord Staff", "5e74e9b61934fc1f67c65515d1f7e60d", UserFlags.STAFF)
        ]
    }
];

let made: ReturnType<typeof makeSections> | undefined;
/** Made when first needed, as there is nothing to draw with while Discord starts */
export const sections = () => made ??= makeSections();

/** Whether what is picked goes by who is online, which changes all the time */
export const isByStatus = (picked: string[]) => picked.some(id => id in DOTS);

/** Whether somebody fits what is picked */
export function fits(picked: string[], user: any, member: any): boolean {
    return sections().every(({ filters }) => {
        const own = filters.filter(({ id }) => picked.includes(id));
        return !own.length || own.some(({ has }) => has(user, member));
    });
}

/** The badges to show next to a name */
export const badgesOf = (user: any, member: any): string[] =>
    sections().flatMap(({ filters }) => filters).filter(({ badge, has }) => badge && has(user, member)).map(({ badge }) => badge!).slice(0, 3);

/** A button, and under the row it is in everything to pick from, with how many of the people loaded so far that fits */
export function FilterButton({ row, people, picked, onPick }: { row: RefObject<HTMLElement | null>; people: [user: any, member: any][]; picked: string[]; onPick(ids: string[]): void; }) {
    const [open, setOpen] = useState(false);
    const toggle = (id: string) => onPick(picked.includes(id) ? picked.filter(one => one !== id) : [...picked, id]);

    const panel = () => (
        <div className={cl("filters")} role="dialog" aria-label="Filters" style={{ width: row.current?.offsetWidth }}>
            <div className={cl("filters-top")}>
                <span>Filters</span>
                {!!picked.length && <TextButton text="Clear" onClick={() => onPick([])} />}
            </div>
            {sections().map(({ title, filters }) => (
                <div key={title} role="group" aria-label={title}>
                    <div className={cl("filters-title")}>{title}</div>
                    <div className={cl("filters-grid")}>
                        {filters.map(({ id, label, icon, has }) => {
                            const on = picked.includes(id);
                            const count = people.filter(([user, member]) => has(user, member)).length;
                            return (
                                <button key={id} type="button" role="checkbox" aria-checked={on} aria-label={label} className={cl("filter", on ? "filter-on" : "")} onClick={() => toggle(id)}>
                                    <span className={cl("filter-icon")}>{icon}</span>
                                    <span className={cl("filter-label")}>{label}</span>
                                    <span className={cl("filter-count")}>{count.toLocaleString()}</span>
                                </button>
                            );
                        })}
                    </div>
                </div>
            ))}
        </div>
    );

    return (
        <Popout position="bottom" align="left" shouldShow={open} onRequestClose={() => setOpen(false)} targetElementRef={row} renderPopout={panel}>
            {() => (
                <Button size="md" icon={FilterIcon} text={picked.length ? `Filters: ${picked.length}` : "Filters"} onClick={() => setOpen(!open)} />
            )}
        </Popout>
    );
}
