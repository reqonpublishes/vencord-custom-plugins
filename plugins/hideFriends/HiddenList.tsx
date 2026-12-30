/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { RelationshipStore, useStateFromStores } from "@webpack/common";

import { Listed } from "../_shared/Listed";
import { Button } from "../_shared/native";
import { remember } from "../_shared/undo";
import { hideAll, infoOf, listed, unhide } from "./store";

/** Everybody hidden, each with a way back. They are not in your friends list to be right-clicked */
export function HiddenList() {
    // Told of every change there: somebody hidden from a menu, or a new request that came in
    const ids = useStateFromStores([RelationshipStore], listed, [], (a, b) => a.join() === b.join());

    return (
        <Listed
            title={ids.length ? `${ids.length} hidden` : "Nobody hidden"}
            items={ids.map(infoOf)}
            clear={{ label: "Unhide", text: "They show in your friends list again.", run: gone => unhide(...gone.map(({ id }) => id)) }}
        >
            <Button text="Hide All" onClick={() => remember("Hide All", hideAll())} />
        </Listed>
    );
}
