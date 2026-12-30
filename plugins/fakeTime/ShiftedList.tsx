/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { Listed } from "../_shared/Listed";
import { placeOf } from "../_shared/places";
import { useRedraw } from "../_shared/ui";
import { plural } from "../_shared/words";
import { allMoves, describe, movedChats, onChange, removeMoves, whichPart } from "./store";
import { openFakeTime } from "./TimeModal";

/** Every chat, or part of one, that is moved in time */
export function ShiftedList() {
    useRedraw(onChange);
    const chats = movedChats().length;

    return (
        <Listed
            title={chats ? `${plural(chats, "chat")} moved` : "Nothing moved"}
            items={allMoves().map(one => {
                const { channelId, move } = one;
                const { name, image, server } = placeOf(channelId);
                return {
                    id: `${channelId}-${move.from}-${move.to}`,
                    name,
                    image,
                    detail: [server, whichPart(move), describe(move.ms)].filter(Boolean).join(" · "),
                    more: { text: "Edit", run: () => openFakeTime(channelId, { from: move.from, to: move.to }) },
                    one
                };
            })}
            clear={{ label: "Reset", text: "They show their real times again.", run: gone => removeMoves(gone.map(({ one }) => one)) }}
        />
    );
}
