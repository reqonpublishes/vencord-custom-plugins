/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { ModalAction, RenderModalProps } from "@vencord/discord-types";
import { ChannelStore, MessageStore, Modal, openModal, useState } from "@webpack/common";

import { Choice, Hint, Private, Section, TimeField } from "../_shared/form";
import { ChatIcon, ClockIcon } from "../_shared/icons";
import { placeOf } from "../_shared/places";
import { remember } from "../_shared/undo";
import { plural } from "../_shared/words";
import { describe, isWhole, latestReal, messagesIn, moveOf, movesOf, msFor, outOfOrder, Part, realTimeOf, setMove, setMoves, whichPart } from "./store";

/** A message in a few words, for saying which part is which */
function snippet(message: any): string {
    const text = String(message?.content ?? "").replace(/\s+/g, " ").trim();
    if (text) return text.length > 32 ? text.slice(0, 31) + "…" : text;
    if (message?.call) return "a call";
    if (message?.attachments?.length) return "an attachment";
    return "a message";
}

/**
 * Move a conversation, or part of one, in time.
 *
 * Asked as "when was it sent" rather than "how far": that is the one moment you can picture -
 * the latest message for a whole conversation, the first one for a part - and every other
 * message moves with it, the gaps between them kept.
 */
function TimeModal({ rootProps, channelId, part }: { rootProps: RenderModalProps; channelId: string; part: Part; }) {
    const channel: any = ChannelStore.getChannel(channelId);
    const whole = isWhole(part);
    const own = moveOf(channelId, part);

    // From the list in the settings, the chat may not be loaded: then a part goes by the names it was given
    const ends = [part.from, part.to].map(id => id && MessageStore.getMessage(channelId, id));
    const [first, last] = ends.map((message, i) => message ? snippet(message) : [own?.first, own?.last][i]);
    const count = ends.every(Boolean) ? messagesIn(channelId, part).length : 0;

    const anchorId = part.from ?? part.to;
    const real = anchorId ? realTimeOf(channelId, anchorId) : latestReal(channelId, channel?.lastMessageId);
    // where it reads now: its own move, or the one it is under - a part of a moved chat starts there
    const under = anchorId ? msFor(channelId, anchorId) : 0;
    const [shift, setDraft] = useState(own?.ms ?? under);
    const clash = whole ? null : outOfOrder(channelId, part, shift);

    const change = (label: string, run: () => void) => {
        const before = movesOf(channelId);
        run();
        remember(label, () => setMoves(channelId, before));
        rootProps.onClose();
    };

    const apply = () => {
        if (!own && shift === under) return rootProps.onClose();
        change("Fake Time", () => setMove(channelId, whole ? {} : { ...part, first, last }, shift));
    };

    const actions: ModalAction[] = [
        { text: "Apply", variant: "primary", onClick: apply },
        { text: "Cancel", variant: "secondary", onClick: rootProps.onClose }
    ];
    if (own) actions.push({ text: "Reset", variant: "critical-primary", onClick: () => change("Reset Fake Time", () => setMove(channelId, part, 0)) });

    return (
        <Modal {...rootProps} size="md" title="Fake Time" actions={actions}>
            <Section label="Conversation">
                <Choice {...placeOf(channelId)} icon={ChatIcon} />
            </Section>

            {!whole && (
                <Section label="Messages">
                    <Choice icon={ClockIcon} name={whichPart({ ...part, first, last })} detail={count ? plural(count, "message") : undefined} />
                </Section>
            )}

            <Section label={whole ? "Latest message" : "First message"}>
                <TimeField value={real + shift} onChange={next => setDraft(next - real)} sets={{ Real: () => real }} />
                <Hint warns={!!clash}>
                    {clash === "after"
                        ? "Now later than the message after it, so the times read out of order."
                        : clash === "before"
                            ? "Now earlier than the message before it, so the times read out of order."
                            : !shift
                                ? (whole ? "Every message shows when it was really sent." : "These messages show when they were really sent.")
                                : `${whole ? "Every message moves" : "These messages move"} ${describe(shift).toLowerCase()}, the gaps between them kept.`}
                </Hint>
                <Private>Only you see this time. Nothing is sent to Discord.</Private>
            </Section>
        </Modal>
    );
}

export const openFakeTime = (channelId: string, part: Part = {}) =>
    openModal(rootProps => <TimeModal rootProps={rootProps} channelId={channelId} part={part} />);
