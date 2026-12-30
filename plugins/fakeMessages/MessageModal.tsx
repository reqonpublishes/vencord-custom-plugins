/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { Message, RenderModalProps } from "@vencord/discord-types";
import { ChannelStore, MessageStore, Modal, openModal, UserStore, useState } from "@webpack/common";

import { FilesField, PickedFile } from "../_shared/files";
import { Choice, Choices, Hint, MessageText, Private, Section, Switch, Switches, TextBox, TimeField } from "../_shared/form";
import { ReplyIcon } from "../_shared/icons";
import { showsAt } from "../_shared/made/list";
import { placeAt } from "../_shared/made/place";
import { myId, personOf } from "../_shared/people";
import { remember } from "../_shared/undo";
import { answeredBy, FakeMessage, messages, replyOf } from "./store";
import { cl } from "./styles";

/** Past this many, the people to pick from are no quick pick any more */
const MOST_PEOPLE = 6;

interface Seed {
    channelId: string;
    authorId?: string;
    /** When it shows as sent */
    sentAt?: number;
    /** The message it is added from, which it can answer */
    from?: Message;
    /** Whether it answers that one to begin with */
    reply?: boolean;
    /** The one to change, instead of adding one */
    was?: FakeMessage;
}

/** The message a reply answers, the way Discord shows it above one */
function Answered({ message }: { message: any; }) {
    const { name, image } = personOf(message.author?.id);
    return (
        <div className={cl("reply")}>
            <ReplyIcon height={16} width={16} />
            {image && <img src={image} alt="" />}
            <span className={cl("reply-name")}>{name}</span>
            <span className={cl("reply-text")}>{message.content || (message.attachments?.length ? "Click to see attachment" : "a message")}</span>
        </div>
    );
}

/** Add a message or a reply, or change one that was added */
function MessageModal({ rootProps, seed: { channelId, from, was: stored, ...seed } }: { rootProps: RenderModalProps; seed: Seed; }) {
    const was = stored && messages.shown(stored);
    const me = myId()!;
    const recipients: string[] = (ChannelStore.getChannel(channelId) as any)?.recipients ?? [];

    // Everybody it would be natural for a message here to be from
    const people = [...new Set([was?.authorId, seed.authorId, ...recipients, me].filter(Boolean) as string[])].slice(0, MOST_PEOPLE);
    // A reply is usually from the other side: to theirs it is from you, to yours from them
    const replier = from?.author?.id === me ? people.find(id => id !== me) : me;

    const shows = was && showsAt(was, was.sentAt);
    // What a forward says is what the message in it says
    const says = was?.forward ?? was;
    const answered: any = was?.reply ? MessageStore.getMessage(channelId, was.reply.messageId) ?? answeredBy(was) : from;

    const [authorId, setAuthorId] = useState(was?.authorId ?? (seed.reply ? replier : seed.authorId) ?? people[0]);
    const [other, setOther] = useState(false);
    const [replying, setReplying] = useState(was ? !!was.reply : !!seed.reply);
    const [ping, setPing] = useState(was?.reply ? !!was.reply.ping : true);
    const [content, setContent] = useState(says?.content ?? "");
    const [files, setFiles] = useState<PickedFile[]>(says?.files ?? []);
    const [sentAt, setSentAt] = useState(shows ?? seed.sentAt ?? Date.now());
    const [edited, setEdited] = useState(!!was?.edited);
    const [highlight, setHighlight] = useState(!!was?.highlight);
    const [error, setError] = useState<string | null>(null);

    /** Change something, and take back what was wrong with it */
    const set = <T,>(change: (to: T) => void) => (to: T) => {
        change(to);
        setError(null);
    };

    const save = () => {
        if (!authorId) return setError("Choose who the message is from.");
        if (!content.trim() && !files.length) return setError("Type what the message says, or add a file.");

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
            reply: !replying ? undefined : was?.reply ? { ...was.reply, ping: ping || undefined } : from && replyOf(from, ping)
        };
        const text = { content, files: files.length ? files : undefined };
        const one: FakeMessage = was?.forward
            ? { ...was, ...now, forward: { ...was.forward, ...text } }
            : { ...was, ...now, ...text };

        if (was) remember("Edit Fake Message", messages.replace(was, one));
        else remember("Add Fake Message", messages.add(one));
        rootProps.onClose();
    };

    const typed: any = other && authorId ? UserStore.getUser(authorId) : null;

    return (
        <Modal
            {...rootProps}
            size="md"
            title={was ? "Edit Fake Message" : replying ? "Fake Reply" : "Add Fake Message"}
            notice={error ? { message: error, type: "critical" } : undefined}
            actions={[
                { text: was ? "Save" : replying ? "Add Reply" : "Add Message", variant: "primary", onClick: save },
                { text: "Cancel", variant: "secondary", onClick: rootProps.onClose }
            ]}
        >
            {answered && (
                <Section label="Reply">
                    <Switches>
                        <Answered message={answered} />
                        <Switch title="Reply to this message" value={replying} onChange={setReplying} />
                        {replying && <Switch title="Mention them" detail={"Discord's \"@ On\": the reply mentions who it answers"} value={ping} onChange={setPing} />}
                    </Switches>
                </Section>
            )}

            <Section label={was?.forward ? "Forwarded message" : "Message"}>
                <MessageText value={content} onChange={set(setContent)} onDone={save} />
            </Section>

            <Section label="From">
                <Choices>
                    {people.map(id => {
                        const { name, tag, image } = personOf(id);
                        const pick = () => {
                            setOther(false);
                            set(setAuthorId)(id);
                        };
                        return <Choice key={id} on={!other && authorId === id} onPick={pick} image={image} name={name} detail={id === me ? "You" : tag} />;
                    })}
                    <Choice
                        on={other}
                        onPick={() => {
                            setOther(true);
                            setAuthorId("");
                        }}
                        name="Someone else"
                        detail="By user ID"
                    />
                </Choices>
                {other && (
                    <>
                        <TextBox inputMode="numeric" value={authorId} placeholder="User ID" autoFocus onChange={text => set(setAuthorId)(text.replace(/[^0-9]/g, ""))} />
                        <Hint>
                            {typed
                                ? `From ${personOf(authorId!).name} (${personOf(authorId!).tag})`
                                : "Right-click a person and choose Copy User ID. The name appears once Discord has loaded them."}
                        </Hint>
                    </>
                )}
            </Section>

            <Section label="Sent">
                <TimeField value={sentAt} onChange={set(setSentAt)} />
            </Section>

            <Section label="Appearance">
                <Switches>
                    <Switch title="Highlighted message" detail="Looks as if it mentioned you" value={highlight} onChange={setHighlight} />
                    <Switch title={"Show \"(edited)\" tag"} detail="Adds the edited marker" value={edited} onChange={setEdited} />
                </Switches>
            </Section>

            <Section label="Pictures and files">
                <FilesField files={files} onChange={setFiles} onError={setError} />
                <Hint>Pick them, paste them or drop them here.</Hint>
                <Private>Only you see this message. Nothing is sent to Discord.</Private>
            </Section>
        </Modal>
    );
}

const open = (seed: Seed) => void openModal(rootProps => <MessageModal rootProps={rootProps} seed={seed} />);

export const openAddMessage = (seed: Omit<Seed, "was">) => open(seed);
export const openEditMessage = (was: FakeMessage) => open({ channelId: was.channelId, was });
