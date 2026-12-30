/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { Message, ModalAction, RenderModalProps } from "@vencord/discord-types";
import { Modal, openModal, useState } from "@webpack/common";

import { DateField } from "../_shared/DateField";
import { FilesField, fromAttachment, PickedFile } from "../_shared/files";
import { Chip, Chips, Hint, MessageText, Nested, Private, Section, Switch, Switches, TimeField } from "../_shared/form";
import { editMade } from "../_shared/made";
import { remember } from "../_shared/undo";
import { change, lookInto, revert, wouldMention } from "./store";

/** Change what a message shows: when it was sent, its text, its files and how it looks */
function InspectModal({ rootProps, message }: { rootProps: RenderModalProps; message: Message; }) {
    // As it was when this was opened
    const [was] = useState(() => lookInto(message));
    const { real, edit } = was;

    const [content, setContent] = useState(was.content);
    const [sentAt, setSentAt] = useState(was.sentAt);
    const [showsEdited, setShowsEdited] = useState(was.editedAt !== null);
    const [editedAt, setEditedAt] = useState(was.editedAt ?? was.sentAt);
    // Goes by what it says, until you choose
    const [highlight, setHighlight] = useState(edit?.highlight);
    const [files, setFiles] = useState<PickedFile[]>(edit?.files ?? (real.attachments ?? []).map(fromAttachment));
    const [error, setError] = useState<string | null>(null);

    const apply = () => {
        const undo = change(message, { content, sentAt, editedAt: showsEdited ? editedAt : null, highlight, files });
        if (undo) remember("Inspect Message", undo);
        rootProps.onClose();
    };

    const actions: ModalAction[] = [
        { text: "Apply", variant: "primary", onClick: apply },
        { text: "Cancel", variant: "secondary", onClick: rootProps.onClose }
    ];
    if (edit) {
        actions.push({
            text: "Revert",
            variant: "critical-primary",
            onClick() {
                remember("Revert Message", revert(real.id));
                rootProps.onClose();
            }
        });
    }

    return (
        <Modal
            {...rootProps}
            size="md"
            title="Inspect Message"
            notice={error ? { message: error, type: "critical" } : undefined}
            actions={actions}
        >
            <Section label="Message">
                <MessageText value={content} onChange={setContent} onDone={apply} />
            </Section>

            <Section label="Sent">
                <TimeField value={sentAt} onChange={setSentAt} sets={{ Now: Date.now, Original: () => was.reallySentAt }} />
            </Section>

            <Section label="Appearance">
                <Switches>
                    <Switch title="Highlighted message" detail="Looks as if it mentioned you" value={highlight ?? wouldMention(real, content)} onChange={setHighlight} />
                    <Switch title={"Show \"(edited)\" tag"} detail="Adds the edited marker" value={showsEdited} onChange={setShowsEdited} />
                    {showsEdited && (
                        <Nested>
                            <DateField value={editedAt} withTime maxToday={false} onChange={setEditedAt} />
                            <Chips>
                                <Chip wide onClick={() => setEditedAt(Date.now())}>Now</Chip>
                                <Chip wide onClick={() => setEditedAt(sentAt)}>Same as sent</Chip>
                            </Chips>
                        </Nested>
                    )}
                </Switches>
            </Section>

            <Section label="Pictures and files">
                <FilesField files={files} onChange={setFiles} onError={setError} />
                <Hint>Take any off, or pick, paste or drop new ones here.</Hint>
                <Private>Only you see this change. Nothing is sent to Discord.</Private>
            </Section>
        </Modal>
    );
}

/** Open the window a message is changed in. A fake message or call has its own */
export function inspect(message: Message) {
    if (!editMade(message.channel_id, message.id)) openModal(rootProps => <InspectModal rootProps={rootProps} message={message} />);
}
