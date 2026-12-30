/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import "./styles.css";

import { classNameFactory } from "@api/Styles";
import { Message, RenderModalProps } from "@vencord/discord-types";
import { ChannelStore, MessageStore, Modal, openModal, useState } from "@webpack/common";

import type { PickedFile } from "../_shared/files";
import { FilesField } from "../_shared/FilesField";
import { MessageText, PersonField, TimeField } from "../_shared/form";
import { showsAt } from "../_shared/made/list";
import { placeAt } from "../_shared/made/place";
import { SwitchRow } from "../_shared/native";
import { myId, personOf } from "../_shared/people";
import { Group, Section } from "../_shared/ui";
import { remember } from "../_shared/undo";
import { answeredBy, FakeMessage, messages, replyOf } from "./store";

const cl = classNameFactory("vc-cfm-");

interface Seed {
    channelId: string;
    authorId?: string;
    /** When it shows as sent */
    sentAt?: number;
    /** The message it is added from */
    from?: Message;
    /** Whether it answers that one */
    reply?: boolean;
    /** The one to change, instead of adding one */
    was?: FakeMessage;
}

/** Which message it answers and whether that mentions its author, as Discord has it above the message box */
function ReplyBar({ message, ping, onPing }: { message: any; ping: boolean; onPing(on: boolean): void; }) {
    return (
        <div className={cl("reply")}>
            <span className={cl("reply-to")}>Replying to <strong>{personOf(message.author?.id).name}</strong></span>
            <button type="button" aria-pressed={ping} className={cl("ping", ping ? "ping-on" : "")} onClick={() => onPing(!ping)}>
                @ {ping ? "On" : "Off"}
            </button>
        </div>
    );
}

/** Add a message or a reply, or change one that was added */
function MessageModal({ rootProps, seed: { channelId, from, reply, was: stored, ...seed } }: { rootProps: RenderModalProps; seed: Seed; }) {
    const was = stored && messages.shown(stored);
    const me = myId()!;
    const recipients: string[] = (ChannelStore.getChannel(channelId) as any)?.recipients ?? [];

    // Everybody it would be natural for a message here to be from
    const people = [...new Set([was?.authorId, seed.authorId, ...recipients, me].filter(Boolean) as string[])];
    // A reply is usually from the other side: to theirs it is from you, to yours from them
    const replier = from?.author?.id === me ? people.find(id => id !== me) : me;

    const shows = was && showsAt(was, was.sentAt);
    // What a forward says is what the message in it says
    const says = was?.forward ?? was;
    const answered = was?.reply ? MessageStore.getMessage(channelId, was.reply.messageId) ?? answeredBy(was) : reply && from;

    const [authorId, setAuthorId] = useState(was?.authorId ?? (reply ? replier : seed.authorId) ?? people[0]);
    const [ping, setPing] = useState(was?.reply ? !!was.reply.ping : true);
    const [content, setContent] = useState(says?.content ?? "");
    const [files, setFiles] = useState<PickedFile[]>(says?.files ?? []);
    const [sentAt, setSentAt] = useState(shows ?? seed.sentAt ?? Date.now());
    const [edited, setEdited] = useState(!!was?.edited);
    const [highlight, setHighlight] = useState(!!was?.highlight);
    const [error, setError] = useState("");

    /** Change something, and take back what was wrong with it */
    const set = <T,>(change: (to: T) => void) => (to: T) => {
        change(to);
        setError("");
    };

    const save = () => {
        if (!authorId) return setError("Choose who the message is from.");
        if (!content.trim() && !files.length) return setError("Type a message or add a file.");

        // It keeps its place as long as its time is the same
        const isThere = was && sentAt === shows;
        const now = {
            ...isThere ? { id: was.id, sentAt: was.sentAt } : placeAt(channelId, sentAt, from?.id),
            channelId,
            authorId,
            edited: edited || undefined,
            // It was edited when it was, unless it shows as sent at another time now
            editedAt: edited && isThere ? was.editedAt : undefined,
            highlight: highlight || undefined,
            reply: was?.reply ? { ...was.reply, ping: ping || undefined } : reply && from ? replyOf(from, ping) : undefined
        };
        const text = { content, files: files.length ? files : undefined };
        const one: FakeMessage = was?.forward
            ? { ...was, ...now, forward: { ...was.forward, ...text } }
            : { ...was, ...now, ...text };

        if (was) remember("Edit Fake Message", messages.replace(was, one));
        else remember("Add Fake Message", messages.add(one));
        rootProps.onClose();
    };

    return (
        <Modal
            {...rootProps}
            size="md"
            title={was ? "Edit Fake Message" : reply ? "Fake Reply" : "Add Fake Message"}
            notice={error ? { message: error, type: "critical" } : undefined}
            actions={[
                { text: was ? "Save" : "Add", variant: "primary", onClick: save },
                { text: "Cancel", variant: "secondary", onClick: rootProps.onClose }
            ]}
        >
            <Section>
                {answered && <ReplyBar message={answered} ping={ping} onPing={setPing} />}
                <MessageText value={content} onChange={set(setContent)} onDone={save} />
            </Section>
            <PersonField label="From" people={people} picked={authorId} onPick={set(setAuthorId)} anyone />
            <TimeField label="Sent" value={sentAt} to={["Now", Date.now()]} onChange={setSentAt} />
            <FilesField files={files} onChange={set(setFiles)} onError={setError} />
            <Group>
                <SwitchRow label="Mentions you" checked={highlight} onChange={setHighlight} />
                <SwitchRow label="Edited" checked={edited} onChange={setEdited} />
            </Group>
        </Modal>
    );
}

const open = (seed: Seed) => void openModal(rootProps => <MessageModal rootProps={rootProps} seed={seed} />);

export const openAddMessage = (seed: Omit<Seed, "was">) => open(seed);
export const openEditMessage = (was: FakeMessage) => open({ channelId: was.channelId, was });
