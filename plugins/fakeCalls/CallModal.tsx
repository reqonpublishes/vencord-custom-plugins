/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { RenderModalProps } from "@vencord/discord-types";
import { ChannelStore, Modal, openModal, useState } from "@webpack/common";

import { Chip, Chips, Choice, Choices, Private, Section, Switch, Switches, TextBox, TimeField } from "../_shared/form";
import { showsAt } from "../_shared/made/list";
import { placeAt } from "../_shared/made/place";
import { myId, personOf } from "../_shared/people";
import { remember } from "../_shared/undo";
import { calls, FakeCall } from "./store";

const MINUTE = 60_000;

/** Past this many, the people to pick from are no quick pick any more */
const MOST_PEOPLE = 6;

/** How long it lasted, in minutes */
const LENGTHS: [label: string, minutes: number][] = [["1m", 1], ["5m", 5], ["30m", 30], ["1h", 60], ["3h", 180]];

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
    const [startedAt, setStartedAt] = useState(shows ?? seed.startedAt ?? Date.now());
    const [minutes, setMinutes] = useState(String(was?.endedAt ? Math.round((was.endedAt - was.startedAt) / MINUTE * 100) / 100 : 5));
    const [ongoing, setOngoing] = useState(was?.endedAt === null);
    const [missed, setMissed] = useState(!!was && !was.participants.includes(me));
    const [error, setError] = useState("");

    const setLength = (minutes: string) => {
        setMinutes(minutes);
        setError("");
    };

    const save = () => {
        const length = Number(minutes);
        if (!ongoing && !(minutes.trim() && length >= 0)) return setError("Type how long the call lasted, in minutes.");

        // It keeps its place as long as its time is the same
        const { id, sentAt } = was && startedAt === shows ? { id: was.id, sentAt: was.startedAt } : placeAt(channelId, startedAt, by);
        const everyone = [...new Set([authorId, ...others, me])];
        const one: FakeCall = {
            ...was,
            id,
            channelId,
            authorId,
            startedAt: sentAt,
            endedAt: ongoing ? null : sentAt + Math.round(length * MINUTE),
            // There is nothing that says a call was missed. It is one you were not on
            participants: missed ? everyone.filter(other => other !== me) : everyone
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
            notice={error ? { message: error, type: "critical" } : undefined}
            actions={[
                { text: was ? "Save" : "Add Call", variant: "primary", onClick: save },
                { text: "Cancel", variant: "secondary", onClick: rootProps.onClose }
            ]}
        >
            <Section label="Started by">
                <Choices>
                    {others.slice(0, MOST_PEOPLE).map(id => (
                        <Choice key={id} on={authorId === id} onPick={() => setAuthorId(id)} image={personOf(id).image} name={personOf(id).name} detail="They called you" />
                    ))}
                    <Choice on={authorId === me} onPick={() => setAuthorId(me)} image={personOf(me).image} name="You" detail="You called them" />
                </Choices>
            </Section>

            <Section label="Started">
                <TimeField value={startedAt} onChange={setStartedAt} />
            </Section>

            {!ongoing && (
                <Section label="Length in minutes">
                    <TextBox type="number" min={0} value={minutes} aria-label="Length in minutes" onChange={setLength} />
                    <Chips>
                        {LENGTHS.map(([label, length]) => <Chip key={label} on={minutes === String(length)} onClick={() => setLength(String(length))}>{label}</Chip>)}
                    </Chips>
                </Section>
            )}

            <Section label="Appearance">
                <Switches>
                    <Switch title="Missed call" detail="Reads as a call you missed" value={missed} onChange={setMissed} />
                    <Switch title="Still going" detail="Looks live, with its timer counting up" value={ongoing} onChange={setOngoing} />
                </Switches>
                <Private>Only you see this call. Nobody is rung.</Private>
            </Section>
        </Modal>
    );
}

const open = (seed: Seed) => void openModal(rootProps => <CallModal rootProps={rootProps} seed={seed} />);

export const openAddCall = (seed: Omit<Seed, "was">) => open(seed);
export const openEditCall = (was: FakeCall) => open({ channelId: was.channelId, was });
