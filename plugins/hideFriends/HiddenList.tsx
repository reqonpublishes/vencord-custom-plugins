/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { RelationshipStore, useStateFromStores } from "@webpack/common";

import { EyeIcon } from "../_shared/icons";
import type { Item } from "../_shared/Listed";
import { personOf } from "../_shared/people";
import { Sides } from "../_shared/Sides";
import { hide, hideAll, infoOf, isHidden, listed, unhide } from "./store";

const idsOf = (items: { id: string; }[]) => items.map(({ id }) => id);

/** Your friends, and everybody hidden. Those are not in your friends list to be right-clicked */
export function HiddenList() {
    // Told of every change there: somebody hidden from a menu, or a new request that came in
    const [ids, others] = useStateFromStores(
        [RelationshipStore],
        () => [listed(), ((RelationshipStore as any).getFriendIDs() as string[]).filter(id => !isHidden(id))],
        [],
        (a, b) => a.join("/") === b.join("/")
    );

    const friends = others
        .map((id): Item => {
            const { name, tag, image } = personOf(id);
            return { id, name, image, detail: tag };
        })
        .sort((a, b) => a.name.localeCompare(b.name));

    return (
        <Sides
            shown={friends}
            hidden={ids.map(infoOf)}
            hide={items => hide(...idsOf(items))}
            hideAll={hideAll}
            unhide={{ label: "Unhide", icon: EyeIcon, text: "They show in your friends list again.", run: gone => unhide(...idsOf(gone)) }}
        />
    );
}
