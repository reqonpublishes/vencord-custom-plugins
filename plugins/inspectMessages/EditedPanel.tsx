/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { ChatGroups, ChatItem } from "../_shared/chats";
import { InspectIcon, UndoIcon } from "../_shared/icons";
import { movedBy } from "../_shared/shown";
import { useRedraw } from "../_shared/ui";
import { plural } from "../_shared/words";
import { allEdits, type Edit, onChange, revert } from "./store";

/** What was changed besides the text, which says so by itself */
function notesOn({ timestamp, editedTimestamp, highlight, files }: Edit) {
    const notes: string[] = [];
    if (timestamp !== undefined) notes.push("time changed");
    if (editedTimestamp !== undefined) notes.push(editedTimestamp === null ? "not edited" : "edited");
    if (highlight !== undefined) notes.push(highlight ? "mentions you" : "no mention");
    if (files) notes.push(files.length ? plural(files.length, "file") : "files removed");
    return notes;
}

/** Every changed message, by chat: what it shows and what it really says */
export function EditedPanel() {
    useRedraw(onChange);

    const items = allEdits().map(({ id, edit }): ChatItem & { edited: Edit; } => {
        const { channelId, author, original, content = original.content, timestamp = original.timestamp } = edit;
        return {
            key: id,
            channelId,
            messageId: id,
            authorId: author?.id,
            name: author?.global_name ?? author?.username,
            at: timestamp + movedBy(channelId, id),
            text: content,
            was: content === original.content ? undefined : original.content,
            tags: notesOn(edit),
            edited: edit
        };
    });

    return (
        <ChatGroups
            items={items}
            count={n => plural(n, "changed message")}
            filters={[
                { label: "Text", test: ({ edited }) => edited.content !== undefined },
                { label: "Time", test: ({ edited }) => edited.timestamp !== undefined },
                { label: "Files", test: ({ edited }) => !!edited.files }
            ]}
            clear={{ label: "Revert", icon: UndoIcon, text: "They show what was really sent again.", run: gone => revert(...gone.map(({ key }) => key)) }}
            empty={{ icon: InspectIcon, title: "No changed messages", text: "Right-click a message to change it" }}
        />
    );
}
