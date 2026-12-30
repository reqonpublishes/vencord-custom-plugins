/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { RenderModalProps } from "@vencord/discord-types";
import { ChannelStore, Modal, openModal, TextInput, useState } from "@webpack/common";

import { PersonField, TimeField } from "../_shared/form";
import { showsAt } from "../_shared/made/list";
import { placeAt } from "../_shared/made/place";
import { Chips } from "../_shared/native";
import { myId } from "../_shared/people";
import { Section } from "../_shared/ui";
import { remember } from "../_shared/undo";
import { calls, FakeCall, isMissed } from "./store";

const MINUTE = 60_000;

type Kind = "ended" | "missed" | "ongoing";

const KINDS: { id: Kind; label: string; }[] = [
    { id: "ended", label: "Ended" },
    { id: "missed", label: "Missed" },
    { id: "ongoing", label: "Ongoing" }
];

const kindOf = (one: FakeCall): Kind => one.endedAt === null ? "ongoing" : isMissed(one) ? "missed" : "ended";

interface Seed {
    channelId: string;
    /** When it shows as started */
    startedAt?: number;
    /** The message it is added from */
    by?: string;
    /** The one to change, instead of adding one */
    was?: FakeCall;
}

/** Add a call, or change one that was added */
function CallModal({ rootProps, seed: { channelId, by, was: stored, ...seed } }: { rootProps: RenderModalProps; seed: Seed; }) {
    const was = stored && calls.shown(stored);
    const me = myId()!;
    const others: string[] = ((ChannelStore.getChannel(channelId) as any)?.recipients ?? []).filter((id: string) => id !== me);
    const shows = was && showsAt(was, was.startedAt);

    // Who rang: that decides whether it reads as a call you made or one you were given
    const [authorId, setAuthorId] = useState(was?.authorId ?? others[0] ?? me);
    const [kind, setKind] = useState<Kind>(was ? kindOf(was) : "ended");
    const [startedAt, setStartedAt] = useState(shows ?? seed.startedAt ?? Date.now());
    const [minutes, setMinutes] = useState(String(was?.endedAt ? Math.round((was.endedAt - was.startedAt) / MINUTE * 100) / 100 : 5));

    const save = () => {
        // It keeps its place as long as its time is the same
        const { id, sentAt } = was && startedAt === shows ? { id: was.id, sentAt: was.startedAt } : placeAt(channelId, startedAt, by);
        const everyone = [...new Set([authorId, ...others, me])];
        const one: FakeCall = {
            ...was,
            id,
            channelId,
            authorId,
            startedAt: sentAt,
            endedAt: kind === "ongoing" ? null : sentAt + Math.round((Number(minutes) || 0) * MINUTE),
            // There is nothing that says a call was missed. It is one you were not on
            participants: kind === "missed" ? everyone.filter(other => other !== me) : everyone
        };

        if (was) remember("Edit Fake Call", calls.replace(was, one));
        else remember("Add Fake Call", calls.add(one));
        rootProps.onClose();
    };

    return (
        <Modal
            {...rootProps}
            size="md"
            title={was ? "Edit Fake Call" : "Add Fake Call"}
            actions={[
                { text: was ? "Save" : "Add", variant: "primary", onClick: save },
                { text: "Cancel", variant: "secondary", onClick: rootProps.onClose }
            ]}
        >
            <PersonField label="Started by" people={[...others, me]} picked={authorId} onPick={setAuthorId} />
            <Section title="Call">
                <Chips label="Call" items={KINDS} picked={kind} onPick={setKind} />
            </Section>
            <TimeField label="Started" value={startedAt} to={["Now", Date.now()]} onChange={setStartedAt} />
            {kind !== "ongoing" && (
                <Section>
                    <TextInput label="Length in minutes" inputMode="decimal" value={minutes} onChange={(text: string) => setMinutes(text.replace(/[^\d.]/g, ""))} />
                </Section>
            )}
        </Modal>
    );
}

const open = (seed: Seed) => void openModal(rootProps => <CallModal rootProps={rootProps} seed={seed} />);

export const openAddCall = (seed: Omit<Seed, "was">) => open(seed);
export const openEditCall = (was: FakeCall) => open({ channelId: was.channelId, was });
