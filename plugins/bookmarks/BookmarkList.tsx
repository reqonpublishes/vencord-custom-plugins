/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { openUserProfile } from "@utils/discord";
import { UserStore } from "@webpack/common";

import { BookmarkOffIcon, ChatIcon } from "../_shared/icons";
import { Listed } from "../_shared/Listed";
import { openDM } from "../_shared/opened";
import { faceOf, findPeople } from "../_shared/people";
import { SearchFaces } from "../_shared/pick";
import { openChat } from "../_shared/places";
import { Section, useRedraw } from "../_shared/ui";
import { remember } from "../_shared/undo";
import { plural } from "../_shared/words";
import { add, all, describe, isBookmarked, onChange, remove } from "./store";

/** Everybody bookmarked. The Bookmarked tab is not there while the plugin is off or a screen is shared, and this is */
export function BookmarkList() {
    useRedraw(onChange);
    const people = all().map(describe).sort((a, b) => a.name.localeCompare(b.name));

    return (
        <>
            <Section title="Bookmark someone">
                <SearchFaces
                    label="Bookmark someone"
                    find={words => findPeople(words, id => !isBookmarked(id)).map(faceOf)}
                    onPick={id => remember("Add Bookmark", add(UserStore.getUser(id)))}
                />
            </Section>
            {!!people.length && (
                <Listed
                    title={plural(people.length, "bookmark")}
                    items={people.map(({ id, name, username, image }) => ({
                        id,
                        name,
                        image,
                        detail: "@" + username,
                        open: () => openUserProfile(id),
                        more: { text: "Message", icon: ChatIcon, run: () => void openDM(id, openChat) }
                    }))}
                    clear={{ label: "Remove", icon: BookmarkOffIcon, text: "They are taken off your bookmarks.", run: gone => remove(...gone.map(({ id }) => id)) }}
                />
            )}
        </>
    );
}
