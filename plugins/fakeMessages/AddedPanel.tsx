/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { ListOrLink } from "../_shared/chats";
import { ChatIcon } from "../_shared/icons";
import { MadePanel } from "../_shared/made/Panel";
import { plural } from "../_shared/words";
import { openEditMessage } from "./MessageModal";
import { messages } from "./store";

/** Every fake message, by chat */
export function AddedPanel() {
    return (
        <MadePanel
            list={messages}
            noun="fake message"
            icon={ChatIcon}
            how="Right-click a message and choose Add Fake Message."
            at={one => one.sentAt}
            view={({ content, files, edited, forward, reply }) => {
                const count = (files ?? forward?.files)?.length;
                return {
                    now: forward ? `Forwarded: ${forward.content || "a message"}` : content || <em>No text</em>,
                    words: `${content} ${forward?.content ?? ""}`,
                    tags: [count ? plural(count, "file") : "", edited ? "edited" : "", forward ? "forward" : "", reply ? "reply" : ""]
                };
            }}
            edit={openEditMessage}
            filters={[
                { label: "With files", test: one => !!(one.files ?? one.forward?.files)?.length },
                { label: "Forwards", test: one => !!one.forward },
                { label: "Replies", test: one => !!one.reply }
            ]}
        />
    );
}

/** In the plugin's own window: a way to the list on Reqord Settings, or the list itself */
export function AddedSetting() {
    return (
        <ListOrLink plugin="FakeMessages" label={messages.count() ? plural(messages.count(), "fake message") : "No fake messages"}>
            <AddedPanel />
        </ListOrLink>
    );
}
