/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { SelectedGuildStore, SortedGuildStore, useStateFromStores } from "@webpack/common";

import { EyeIcon } from "../_shared/icons";
import { Sides } from "../_shared/Sides";
import { channelInfo, channels, hideAll, hideServer, serverInfo, servers, unhide } from "./store";

/** Your servers, and the servers and channels that are hidden */
export function HiddenList() {
    // Told of every change there, also of one made from a menu
    const [guildIds, channelIds, others] = useStateFromStores(
        [SortedGuildStore],
        () => [servers.ids(), channels.ids(), ((SortedGuildStore as any).getFlattenedGuildIds() as string[]).filter(id => !servers.has(id))],
        [],
        (a, b) => a.join("/") === b.join("/")
    );

    return (
        <Sides
            shown={others.map(serverInfo)}
            hidden={[...guildIds.map(serverInfo), ...channelIds.map(channelInfo)]}
            hide={items => hideServer(...items.flatMap(({ guildId }) => guildId ?? []))}
            hideAll={() => hideAll(SelectedGuildStore.getGuildId())}
            unhide={{ label: "Unhide", icon: EyeIcon, text: "They show in your lists again.", run: gone => unhide(...gone) }}
        />
    );
}
