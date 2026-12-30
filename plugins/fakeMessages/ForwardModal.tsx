/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { RenderModalProps } from "@vencord/discord-types";
import { ChannelStore, openModal, showToast, TextInput, useState } from "@webpack/common";

import { GroupIcon } from "../_shared/icons";
import { SearchField } from "../_shared/Listed";
import { placeAt } from "../_shared/made/place";
import { Checkbox } from "../_shared/native";
import { myId, personOf } from "../_shared/people";
import { placeOf } from "../_shared/places";
import { Row } from "../_shared/ui";
import { remember } from "../_shared/undo";
import { Window } from "../_shared/Window";
import { plural } from "../_shared/words";
import { FakeMessage, messages } from "./store";

const GROUP = 3;
/** The most chats listed at once. A search finds the others */
const MOST = 40;

/** A chat to forward to, as the list shows it */
const describe = ({ id, type, recipients }: any) => ({
    id: id as string,
    ...placeOf(id),
    icon: type === GROUP ? GroupIcon : undefined,
    detail: type === GROUP ? plural(recipients.length + 1, "member") : personOf(recipients[0]).tag
});

/**
 * Forward a fake message the way Discord's own Forward does. Discord has no such message to send on, so
 * each chat picked gets a fake one from you with this one in it.
 */
function ForwardModal({ rootProps, of }: { rootProps: RenderModalProps; of: NonNullable<FakeMessage["forward"]>; }) {
    const [query, setQuery] = useState("");
    const [picked, setPicked] = useState<string[]>([]);
    const [note, setNote] = useState("");

    const wanted = query.trim().toLowerCase();
    const chats = (ChannelStore as any).getSortedPrivateChannels()
        .map(describe)
        .filter(({ name, detail }: ReturnType<typeof describe>) => [name, detail].some(text => text.toLowerCase().includes(wanted)))
        .slice(0, MOST) as ReturnType<typeof describe>[];

    const send = () => {
        const mine = { authorId: myId()! };
        const undos = picked.flatMap(channelId => [
            messages.add({ ...placeAt(channelId, Date.now()), ...mine, channelId, content: "", forward: of }),
            // Discord sends the note after it, as a message of its own
            ...note.trim() ? [messages.add({ ...placeAt(channelId, Date.now() + 1000), ...mine, channelId, content: note.trim() })] : []
        ]);

        remember("Forward Fake Message", () => undos.forEach(undo => undo()));
        rootProps.onClose();
        showToast({ text: "Forwarded", variant: "success" });
    };

    return (
        <Window
            {...rootProps}
            size="md"
            title="Forward To"
            input={<SearchField value={query} onChange={setQuery} autoFocus />}
            actionBarInput={<TextInput placeholder="Add an optional message..." aria-label="Message" value={note} onChange={setNote} fullWidth />}
            actionBarInputLayout="chat-input"
            actions={[{ text: "Send", variant: "primary", disabled: !picked.length, onClick: send }]}
        >
            {chats.map(({ id, ...chat }) => {
                const on = picked.includes(id);
                return (
                    <Row key={id} {...chat} onClick={() => setPicked(on ? picked.filter(other => other !== id) : [...picked, id])}>
                        <Checkbox checked={on} displayOnly />
                    </Row>
                );
            })}
        </Window>
    );
}

export const openForward = (of: NonNullable<FakeMessage["forward"]>) =>
    void openModal(rootProps => <ForwardModal rootProps={rootProps} of={of} />);
