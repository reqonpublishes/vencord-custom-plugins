/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { RenderModalProps } from "@vencord/discord-types";
import { ChannelStore, openModal, TextInput, useState } from "@webpack/common";

import { PersonField, TimeField } from "../_shared/form";
import { CheckIcon, PhoneIcon, PhoneOffIcon } from "../_shared/icons";
import { showsAt } from "../_shared/made/list";
import { placeAt } from "../_shared/made/place";
import { myId, personOf } from "../_shared/people";
import { Choice, Choices } from "../_shared/pick";
import { CallPreview } from "../_shared/Stage";
import { Section } from "../_shared/ui";
import { remember } from "../_shared/undo";
import { Window } from "../_shared/Window";
import { plural } from "../_shared/words";
import { calls, FakeCall, isMissed } from "./store";

const MINUTE = 60_000;

type Kind = "ended" | "missed" | "ongoing";

const KINDS: Choice<Kind>[] = [
    { id: "ended", label: "Ended", icon: CheckIcon, tone: "info" },
    { id: "missed", label: "Missed", icon: PhoneOffIcon, tone: "bad" },
    { id: "ongoing", label: "Ongoing", icon: PhoneIcon, tone: "good" }
];

/** A length as Discord says it under a call */
function lasted(minutes: number) {
    if (minutes < 1) return "a few seconds";
    return minutes < 60 ? plural(Math.round(minutes), "minute") : plural(Math.round(minutes / 60), "hour");
}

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
        <Window
            {...rootProps}
            size="md"
            title={was ? "Edit Fake Call" : "Add Fake Call"}
            actions={[
                { text: was ? "Save" : "Add", variant: "primary", onClick: save },
                { text: "Cancel", variant: "secondary", onClick: rootProps.onClose }
            ]}
        >
            <CallPreview
                says={kind === "missed"
                    ? `You missed a call from ${personOf(authorId).name}`
                    : `${personOf(authorId).name} started a call${kind === "ended" ? ` that lasted ${lasted(Number(minutes) || 0)}` : ""}`}
                at={startedAt}
                missed={kind === "missed"}
                people={[...new Set([authorId, ...others, me])].filter(id => kind !== "missed" || id !== me)}
            />
            <PersonField label="Started by" people={[...others, me]} picked={authorId} onPick={setAuthorId} />
            <Section title="Call">
                <Choices label="Call" items={KINDS} picked={kind} onPick={setKind} />
            </Section>
            <TimeField label="Started" value={startedAt} to={["Now", Date.now()]} onChange={setStartedAt} />
            {kind !== "ongoing" && (
                <Section>
                    <TextInput label="Length in minutes" inputMode="decimal" value={minutes} onChange={(text: string) => setMinutes(text.replace(/[^\d.]/g, ""))} />
                </Section>
            )}
        </Window>
    );
}

const open = (seed: Seed) => void openModal(rootProps => <CallModal rootProps={rootProps} seed={seed} />);

export const openAddCall = (seed: Omit<Seed, "was">) => open(seed);
export const openEditCall = (was: FakeCall) => open({ channelId: was.channelId, was });
