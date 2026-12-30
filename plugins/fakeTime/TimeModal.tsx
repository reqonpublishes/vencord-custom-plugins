/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { ModalAction, RenderModalProps } from "@vencord/discord-types";
import { ChannelStore, MessageStore, openModal, useState } from "@webpack/common";

import { Clock } from "../_shared/Clock";
import { cl } from "../_shared/classes";
import { TimeField } from "../_shared/form";
import { GoIcon } from "../_shared/icons";
import { placeOf } from "../_shared/places";
import { Stage } from "../_shared/Stage";
import { Hint } from "../_shared/ui";
import { remember } from "../_shared/undo";
import { Window } from "../_shared/Window";
import { describe, isWhole, latestReal, moveOf, msFor, outOfOrder, Part, realTimeOf, removeMoves, setMove, whichPart } from "./store";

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
 * It is asked as "when was it sent" rather than "how far", as that is the one moment you can picture:
 * the latest message of a whole conversation, the first one of a part. Every other message moves with
 * it, with the gaps between them kept.
 */
function TimeModal({ rootProps, channelId, part }: { rootProps: RenderModalProps; channelId: string; part: Part; }) {
    const whole = isWhole(part);
    const own = moveOf(channelId, part);

    // From the list in the settings, the chat may not be loaded: then a part goes by the names it was given
    const [first, last] = [part.from, part.to].map((id, i) => {
        const message = id && MessageStore.getMessage(channelId, id);
        return message ? snippet(message) : [own?.first, own?.last][i];
    });

    const anchorId = part.from ?? part.to;
    const real = anchorId ? realTimeOf(channelId, anchorId) : latestReal(channelId, (ChannelStore.getChannel(channelId) as any)?.lastMessageId);
    // Where it reads now: its own move, or the one it is under. A part of a moved chat starts there
    const under = anchorId ? msFor(channelId, anchorId) : 0;
    const [shift, setShift] = useState(own?.ms ?? under);
    const clash = !whole && outOfOrder(channelId, part, shift);

    const apply = () => {
        if (own || shift !== under) remember("Fake Time", setMove(channelId, whole ? {} : { ...part, first, last }, shift));
        rootProps.onClose();
    };

    const actions: ModalAction[] = [
        { text: "Apply", variant: "primary", onClick: apply },
        { text: "Cancel", variant: "secondary", onClick: rootProps.onClose }
    ];
    if (own) {
        actions.push({
            text: "Reset",
            variant: "critical-secondary",
            onClick() {
                remember("Reset Fake Time", removeMoves([{ channelId, move: own }]));
                rootProps.onClose();
            }
        });
    }

    return (
        <Window
            {...rootProps}
            size="lg"
            title="Fake Time"
            subtitle={[placeOf(channelId).name, whichPart({ ...part, first, last })].filter(Boolean).join(" · ")}
            actions={actions}
        >
            <Stage>
                <div className={cl("clocks")}>
                    <Clock label="Real time" at={real} />
                    <GoIcon size="lg" />
                    <Clock label="Shows as" at={real + shift} lit />
                </div>
            </Stage>
            <TimeField label={whole ? "Latest message" : "First message"} value={real + shift} to={["Real Time", real]} onChange={next => setShift(next - real)}>
                {clash
                    ? <Hint warns>{clash === "after" ? "Later than the message after it" : "Earlier than the message before it"}</Hint>
                    : !!shift && <Hint>{whole ? "Every message shows" : "These messages show"} {describe(shift)}</Hint>}
            </TimeField>
        </Window>
    );
}

export const openFakeTime = (channelId: string, part: Part = {}) =>
    openModal(rootProps => <TimeModal rootProps={rootProps} channelId={channelId} part={part} />);
