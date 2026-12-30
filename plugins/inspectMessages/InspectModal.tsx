/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { Message, ModalAction, RenderModalProps } from "@vencord/discord-types";
import { openModal, useState } from "@webpack/common";

import { DateField } from "../_shared/DateField";
import { fromAttachment, PickedFile } from "../_shared/files";
import { FilesField } from "../_shared/FilesField";
import { MessageText, Nested, TimeField } from "../_shared/form";
import { editMade } from "../_shared/made";
import { SwitchRow } from "../_shared/native";
import { MessagePreview } from "../_shared/Stage";
import { Group, Section } from "../_shared/ui";
import { remember } from "../_shared/undo";
import { Window } from "../_shared/Window";
import { change, lookInto, revert, wouldMention } from "./store";

/** Change what a message shows: its text, its files, when it was sent and how it looks */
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
    const [error, setError] = useState("");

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
            variant: "critical-secondary",
            onClick() {
                remember("Revert Message", revert(real.id));
                rootProps.onClose();
            }
        });
    }

    return (
        <Window {...rootProps} size="md" title="Inspect Message" notice={error ? { message: error, type: "critical" } : undefined} actions={actions}>
            <MessagePreview
                authorId={real.author?.id}
                at={sentAt}
                content={content}
                edited={showsEdited}
                highlight={highlight ?? wouldMention(real, content)}
                files={files}
            />
            <Section>
                <MessageText value={content} onChange={setContent} onDone={apply} />
            </Section>
            <TimeField label="Sent" value={sentAt} to={["Real Time", was.reallySentAt]} onChange={setSentAt} />
            <FilesField files={files} onChange={setFiles} onError={setError} />
            <Group>
                <SwitchRow label="Mentions you" checked={highlight ?? wouldMention(real, content)} onChange={setHighlight} />
                <SwitchRow label="Edited" checked={showsEdited} onChange={setShowsEdited} />
                {showsEdited && <Nested><DateField value={editedAt} onChange={setEditedAt} withTime /></Nested>}
            </Group>
        </Window>
    );
}

/** Open the window a message is changed in. A fake message or call has its own */
export function inspect(message: Message) {
    if (!editMade(message.channel_id, message.id)) openModal(rootProps => <InspectModal rootProps={rootProps} message={message} />);
}
