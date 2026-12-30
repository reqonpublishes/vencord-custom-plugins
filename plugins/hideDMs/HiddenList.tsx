/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { PrivateChannelSortStore, useStateFromStores } from "@webpack/common";

import { EyeIcon } from "../_shared/icons";
import { Listed } from "../_shared/Listed";
import { Button } from "../_shared/native";
import { SearchFaces } from "../_shared/pick";
import { findChats } from "../_shared/places";
import { Section } from "../_shared/ui";
import { remember } from "../_shared/undo";
import { hideAll, hideChat, infoOf, isHidden, listed, showChat } from "./store";

/** The DMs to hide, and those that are hidden right now, each with a way back */
export function HiddenList() {
    // Told of every change there: a DM hidden from a menu, or a new one that came in
    const [ids, others] = useStateFromStores(
        [PrivateChannelSortStore],
        () => [listed(), ((PrivateChannelSortStore as any).getPrivateChannelIds() as string[]).filter(id => !isHidden(id))],
        [],
        (a, b) => a.join("/") === b.join("/")
    );

    return (
        <>
            <Section title="Hide a DM" action={<Button text="Hide All" disabled={!others.length} onClick={() => remember("Hide All", hideAll())} />}>
                <SearchFaces label="Hide a DM" find={words => findChats(words, id => !isHidden(id))} onPick={id => remember("Hide DM", hideChat(id))} empty="No DMs" />
            </Section>
            {!!ids.length && (
                <Listed
                    title={`${ids.length} hidden`}
                    items={ids.map(infoOf)}
                    clear={{ label: "Unhide", icon: EyeIcon, text: "They show in your DM list again.", run: gone => showChat(...gone.map(({ id }) => id)) }}
                />
            )}
        </>
    );
}
