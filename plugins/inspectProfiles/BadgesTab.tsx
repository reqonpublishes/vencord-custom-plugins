/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { Tooltip } from "@webpack/common";

import { TextButton } from "../_shared/native";
import { Section } from "../_shared/ui";
import { plural } from "../_shared/words";
import { BADGES, GROUPS, withBadge } from "./badges";
import { Part } from "./Part";
import { badgeIcon, cl, Edit, realOf } from "./profile";

export function BadgesTab(edit: Edit) {
    const { userId, look, set } = edit;
    const real = realOf(userId).badges;
    const worn = look.badges ?? real;

    const toggle = (key: string) => set(({ badges = real }) => ({ badges: badges.includes(key) ? badges.filter(one => one !== key) : withBadge(badges, key) }));

    return (
        <>
            <Part
                title={worn.length ? plural(worn.length, "badge") : "No badges"}
                of={["badges"]}
                action={!!worn.length && <TextButton text="Remove All" onClick={() => set({ badges: [] })} />}
                {...edit}
            />
            {GROUPS.map(({ id, title }) => (
                <Section key={id} title={title}>
                    <div className={cl("badges")}>
                        {BADGES.filter(({ group }) => group === id).map(({ key, label, icon }) => (
                            <Tooltip key={key} text={label}>
                                {props => (
                                    <button {...props} type="button" aria-label={label} aria-pressed={worn.includes(key)} className={cl("badge", worn.includes(key) ? "on" : "")} onClick={() => toggle(key)}>
                                        <img src={badgeIcon(icon)} alt="" />
                                    </button>
                                )}
                            </Tooltip>
                        ))}
                    </div>
                </Section>
            ))}
        </>
    );
}
