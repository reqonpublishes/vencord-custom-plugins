/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { ChatAddIcon } from "../_shared/icons";
import { MadePanel } from "../_shared/made/Panel";
import { plural } from "../_shared/words";
import { openEditMessage } from "./MessageModal";
import { FakeMessage, messages } from "./store";

const filesOf = ({ files, forward }: FakeMessage) => (forward ?? { files }).files ?? [];

/** Every fake message, by chat */
export const AddedPanel = () => (
    <MadePanel
        list={messages}
        noun="fake message"
        icon={ChatAddIcon}
        how="Right-click a message or chat to add one"
        at={one => one.sentAt}
        view={one => ({
            text: (one.forward ?? one).content,
            tags: [
                ...filesOf(one).length ? [plural(filesOf(one).length, "file")] : [],
                ...one.forward ? ["forwarded"] : [],
                ...one.reply ? ["reply"] : [],
                ...one.edited ? ["edited"] : []
            ]
        })}
        edit={openEditMessage}
        filters={[
            { label: "With files", test: one => !!filesOf(one).length },
            { label: "Forwards", test: one => !!one.forward },
            { label: "Replies", test: one => !!one.reply }
        ]}
    />
);
