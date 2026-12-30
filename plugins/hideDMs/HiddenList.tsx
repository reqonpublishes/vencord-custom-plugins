/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { PrivateChannelSortStore, useStateFromStores } from "@webpack/common";

import { Listed } from "../_shared/Listed";
import { Button } from "../_shared/native";
import { remember } from "../_shared/undo";
import { hideAll, infoOf, listed, showChat } from "./store";

/** The DMs that are hidden right now, each with a way back */
export function HiddenList() {
    // Told of every change there: a DM hidden from a menu, or a new one that came in
    const ids = useStateFromStores([PrivateChannelSortStore], listed, [], (a, b) => a.join() === b.join());

    return (
        <Listed
            title={ids.length ? `${ids.length} hidden` : "Nothing hidden"}
            items={ids.map(infoOf)}
            clear={{ label: "Unhide", text: "They show in your DM list again.", run: gone => showChat(...gone.map(({ id }) => id)) }}
        >
            <Button text="Hide All" onClick={() => remember("Hide All", hideAll())} />
        </Listed>
    );
}
