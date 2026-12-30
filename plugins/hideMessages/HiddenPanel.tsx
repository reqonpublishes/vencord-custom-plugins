/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { ChatGroups, ChatItem } from "../_shared/chats";
import { ChatOffIcon, EyeIcon, SearchOffIcon, StrikeIcon } from "../_shared/icons";
import { timeOf } from "../_shared/snowflake";
import { dayAndTime } from "../_shared/time";
import { useRedraw } from "../_shared/ui";
import { everything, Hidden, onHides, previewOf, unhide } from "./hidden";
import { spanText } from "./words";

/** One thing you hid, as the list shows it */
function view(one: Hidden): Omit<ChatItem, "key" | "channelId"> {
    switch (one.kind) {
        case "message": {
            const said = previewOf(one.channelId!, one.id);
            return { authorId: said?.a, name: said?.n || "Message", icon: ChatOffIcon, at: timeOf(one.id), text: said ? said.t || "No text" : "Not loaded" };
        }
        case "range": {
            const [from, to] = one.range.map(timeOf);
            return { name: "Part of the chat", icon: ChatOffIcon, at: from, text: `${dayAndTime(from)} – ${dayAndTime(to)}` };
        }
        case "chat": return { name: "Whole chat", icon: ChatOffIcon, at: timeOf(one.upTo), text: `Until ${dayAndTime(timeOf(one.upTo))}` };
        case "word": return { name: one.rule.word, icon: StrikeIcon, text: ["Word", spanText(one.rule.span)].filter(Boolean).join(" · ") };
        case "search": return { name: "Hidden from search", icon: SearchOffIcon };
    }
}

const isOne = (...kinds: Hidden["kind"][]) => ({ one }: { one: Hidden; }) => kinds.includes(one.kind);

/** Everything you hid in chats, by chat */
export function HiddenPanel() {
    useRedraw(onHides);

    return (
        <ChatGroups<ChatItem & { one: Hidden; }>
            items={everything().map(one => ({ key: JSON.stringify(one), channelId: one.channelId, ...view(one), one }))}
            count={n => `${n} hidden`}
            filters={[
                { label: "Messages", test: isOne("message", "range") },
                { label: "Chats", test: isOne("chat", "search") },
                { label: "Words", test: isOne("word") }
            ]}
            clear={{ label: "Unhide", icon: EyeIcon, text: "They show in their chats again.", run: gone => unhide(gone.map(({ one }) => one)) }}
            empty={{ art: "HideMessages", title: "Nothing hidden", text: "Right-click a message or chat to hide it" }}
        />
    );
}
