/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { SelectedGuildStore, SortedGuildStore, useStateFromStores } from "@webpack/common";

import { Listed } from "../_shared/Listed";
import { Button } from "../_shared/native";
import { remember } from "../_shared/undo";
import { channelInfo, channels, hideAll, serverInfo, servers, unhide } from "./store";

/** The servers and channels that are hidden, each with a way back */
export function HiddenList() {
    // Told of every change there, also of one made from a menu
    const [guildIds, channelIds] = useStateFromStores([SortedGuildStore], () => [servers.ids(), channels.ids()], [], (a, b) => a.join("/") === b.join("/"));
    const items = [...guildIds.map(serverInfo), ...channelIds.map(channelInfo)];

    return (
        <Listed
            title={items.length ? `${items.length} hidden` : "Nothing hidden"}
            items={items}
            clear={{ label: "Unhide", text: "They show in your lists again.", run: gone => unhide(...gone) }}
        >
            <Button text="Hide All" onClick={() => remember("Hide All", hideAll(SelectedGuildStore.getGuildId()))} />
        </Listed>
    );
}
