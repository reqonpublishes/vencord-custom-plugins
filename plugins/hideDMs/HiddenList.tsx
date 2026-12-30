/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { PrivateChannelSortStore, useStateFromStores } from "@webpack/common";

import { EyeIcon } from "../_shared/icons";
import { Sides } from "../_shared/Sides";
import { hideAll, hideChat, infoOf, isHidden, listed, showChat } from "./store";

const idsOf = (items: { id: string; }[]) => items.map(({ id }) => id);

/** Your DMs, and those that are hidden right now */
export function HiddenList() {
    // Told of every change there: a DM hidden from a menu, or a new one that came in
    const [ids, others] = useStateFromStores(
        [PrivateChannelSortStore],
        () => [listed(), ((PrivateChannelSortStore as any).getPrivateChannelIds() as string[]).filter(id => !isHidden(id))],
        [],
        (a, b) => a.join("/") === b.join("/")
    );

    return (
        <Sides
            shown={others.map(infoOf)}
            hidden={ids.map(infoOf)}
            hide={items => hideChat(...idsOf(items))}
            hideAll={hideAll}
            unhide={{ label: "Unhide", icon: EyeIcon, text: "They show in your DM list again.", run: gone => showChat(...idsOf(gone)) }}
        />
    );
}
