/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { RenderModalProps } from "@vencord/discord-types";
import { ChannelStore, Modal, openModal, showToast, TextArea, useState } from "@webpack/common";

import { Choice, Choices, Private, Section, TextBox } from "../_shared/form";
import { ChatIcon, GroupIcon } from "../_shared/icons";
import { placeAt } from "../_shared/made/place";
import { myId, personOf } from "../_shared/people";
import { placeOf } from "../_shared/places";
import { plural } from "../_shared/words";
import { FakeMessage, messages } from "./store";

const GROUP = 3;
/** The most chats listed at once. A search finds the others */
const MOST = 40;

/** A chat to forward to, as the list shows it */
function describe(channel: any) {
    const { name, image } = placeOf(channel.id);
    return channel.type === GROUP
        ? { id: channel.id, name, image, icon: GroupIcon, detail: plural(channel.recipients.length + 1, "member") }
        : { id: channel.id, name, image, icon: ChatIcon, detail: personOf(channel.recipients?.[0]).tag };
}

/**
 * Forward a fake message the way Discord's own Forward does. Discord has no such message to send
 * on, so each chat picked gets a fake one from you with this one in it.
 */
function ForwardModal({ rootProps, of }: { rootProps: RenderModalProps; of: NonNullable<FakeMessage["forward"]>; }) {
    const [query, setQuery] = useState("");
    const [picked, setPicked] = useState<string[]>([]);
    const [note, setNote] = useState("");

    const wanted = query.trim().toLowerCase();
    const chats = (ChannelStore as any).getSortedPrivateChannels()
        .map(describe)
        .filter((one: any) => [one.name, one.detail].some(text => text.toLowerCase().includes(wanted)))
        .slice(0, MOST);

    const send = () => {
        if (!picked.length) return;

        const authorId = myId()!;
        for (const channelId of picked) {
            messages.add({ ...placeAt(channelId, Date.now()), channelId, authorId, content: "", forward: of });
            // Discord sends the note after it, as a message of its own
            if (note.trim()) messages.add({ ...placeAt(channelId, Date.now() + 1000), channelId, authorId, content: note.trim() });
        }

        rootProps.onClose();
        showToast({ text: picked.length === 1 ? "Forwarded" : `Forwarded to ${plural(picked.length, "conversation")}`, variant: "success" });
    };

    return (
        <Modal
            {...rootProps}
            size="md"
            title="Forward To"
            actions={[
                { text: picked.length > 1 ? `Send to ${picked.length}` : "Send", variant: "primary", onClick: send },
                { text: "Cancel", variant: "secondary", onClick: rootProps.onClose }
            ]}
        >
            <Section>
                <TextBox placeholder="Search" aria-label="Search conversations" value={query} onChange={setQuery} />
            </Section>

            <Section>
                <Choices list>
                    {chats.map(({ id, ...chat }: any) => {
                        const on = picked.includes(id);
                        return <Choice key={id} {...chat} many on={on} onPick={() => setPicked(on ? picked.filter(other => other !== id) : [...picked, id])} />;
                    })}
                </Choices>
            </Section>

            <Section>
                <TextArea value={note} onChange={setNote} placeholder="Add an optional message..." rows={2} />
                <Private>Only you see this forward. Nothing is sent to Discord.</Private>
            </Section>
        </Modal>
    );
}

export const openForward = (of: NonNullable<FakeMessage["forward"]>) =>
    void openModal(rootProps => <ForwardModal rootProps={rootProps} of={of} />);
