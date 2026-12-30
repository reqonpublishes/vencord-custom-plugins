/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { RelationshipStore, useStateFromStores } from "@webpack/common";

import { EyeIcon } from "../_shared/icons";
import { Listed } from "../_shared/Listed";
import { Button } from "../_shared/native";
import { faceOf } from "../_shared/people";
import { SearchFaces } from "../_shared/pick";
import { Section } from "../_shared/ui";
import { remember } from "../_shared/undo";
import { hide, hideAll, infoOf, isHidden, listed, unhide } from "./store";

/** The friends to hide, and everybody hidden, each with a way back. Those are not in your friends list to be right-clicked */
export function HiddenList() {
    // Told of every change there: somebody hidden from a menu, or a new request that came in
    const [ids, others] = useStateFromStores(
        [RelationshipStore],
        () => [listed(), ((RelationshipStore as any).getFriendIDs() as string[]).filter(id => !isHidden(id))],
        [],
        (a, b) => a.join("/") === b.join("/")
    );

    const find = (words: string) => others
        .map(faceOf)
        .filter(({ label }) => label.toLowerCase().includes(words))
        .sort((a, b) => a.label.localeCompare(b.label));

    return (
        <>
            <Section title="Hide a friend" action={<Button text="Hide All" disabled={!others.length} onClick={() => remember("Hide All", hideAll())} />}>
                <SearchFaces label="Hide a friend" find={find} onPick={id => remember("Hide Friend", hide(id))} empty="No friends" />
            </Section>
            {!!ids.length && (
                <Listed
                    title={`${ids.length} hidden`}
                    items={ids.map(infoOf)}
                    clear={{ label: "Unhide", icon: EyeIcon, text: "They show in your friends list again.", run: gone => unhide(...gone.map(({ id }) => id)) }}
                />
            )}
        </>
    );
}
