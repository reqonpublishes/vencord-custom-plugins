/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { openUserProfile } from "@utils/discord";

import { Listed } from "../_shared/Listed";
import { openDM } from "../_shared/opened";
import { openChat } from "../_shared/places";
import { useRedraw } from "../_shared/ui";
import { plural } from "../_shared/words";
import { all, describe, onChange, remove } from "./store";

/** Everybody bookmarked. The Bookmarked tab is not there while the plugin is off or a screen is shared, and this is */
export function BookmarkList() {
    useRedraw(onChange);
    const people = all().map(describe).sort((a, b) => a.name.localeCompare(b.name));

    return (
        <Listed
            title={people.length ? plural(people.length, "bookmark") : "Nobody bookmarked"}
            items={people.map(({ id, name, username, image }) => ({
                id,
                name,
                image,
                detail: "@" + username,
                open: () => openUserProfile(id),
                more: { text: "Message", run: () => void openDM(id, openChat) }
            }))}
            clear={{ label: "Remove", text: "They are taken off your bookmarks.", run: gone => remove(...gone.map(({ id }) => id)) }}
        />
    );
}
