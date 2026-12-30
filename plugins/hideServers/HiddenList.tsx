/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { SelectedGuildStore, SortedGuildStore, useStateFromStores } from "@webpack/common";

import { EyeIcon } from "../_shared/icons";
import { Listed } from "../_shared/Listed";
import { Button } from "../_shared/native";
import { SearchFaces } from "../_shared/pick";
import { Section } from "../_shared/ui";
import { remember } from "../_shared/undo";
import { channelInfo, channels, hideAll, hideServer, serverInfo, servers, unhide } from "./store";

/** The servers to hide, and the servers and channels that are hidden, each with a way back */
export function HiddenList() {
    // Told of every change there, also of one made from a menu
    const [guildIds, channelIds, others] = useStateFromStores(
        [SortedGuildStore],
        () => [servers.ids(), channels.ids(), ((SortedGuildStore as any).getFlattenedGuildIds() as string[]).filter(id => !servers.has(id))],
        [],
        (a, b) => a.join("/") === b.join("/")
    );
    const items = [...guildIds.map(serverInfo), ...channelIds.map(channelInfo)];

    const find = (words: string) => others
        .map(id => ({ ...serverInfo(id), id }))
        .filter(({ name }) => name.toLowerCase().includes(words))
        .map(({ id, name, image }) => ({ id, label: name, image, square: true }));

    return (
        <>
            <Section title="Hide a server" action={<Button text="Hide All" disabled={!others.length} onClick={() => remember("Hide All", hideAll(SelectedGuildStore.getGuildId()))} />}>
                <SearchFaces label="Hide a server" find={find} onPick={id => remember("Hide Server", hideServer(id))} empty="No servers" />
            </Section>
            {!!items.length && (
                <Listed
                    title={`${items.length} hidden`}
                    items={items}
                    clear={{ label: "Unhide", icon: EyeIcon, text: "They show in your lists again.", run: gone => unhide(...gone) }}
                />
            )}
        </>
    );
}
