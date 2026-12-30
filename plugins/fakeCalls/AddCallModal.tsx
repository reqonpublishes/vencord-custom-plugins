/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { FormSwitch } from "@components/FormSwitch";
import { ModalAction, RenderModalProps } from "@vencord/discord-types";
import { ChannelStore, Modal, openModal, UserStore, useState } from "@webpack/common";

import { DateField } from "../_shared/DateField";
import { GroupIcon, LockIcon, PersonIcon } from "../_shared/icons";
import { cl } from "../_shared/ui";
import { remember } from "../_shared/undo";
import { addCall, removeCall } from "./store";

const pad = (n: number) => String(n).padStart(2, "0");

function toInputValue(date: Date) {
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
        + `T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

function fromInputValue(value: string) {
    const date = new Date(value);
    return isNaN(date.getTime()) ? null : date;
}


function Chip({ onClick, children, on, wide }: { onClick(): void; children: string; on?: boolean; wide?: boolean; }) {
    return (
        <button className={cl("chip", on ? "chip-on" : "", wide ? "chip-wide" : "")} onClick={onClick}>
            {children}
        </button>
    );
}

/** One side of the call, as a button with their face on it */
function Side({ id, group, on, onPick }: { id?: string; group?: boolean; on: boolean; onPick(): void; }) {
    const user: any = id ? UserStore.getUser(id) : null;
    const me = !!id && id === UserStore.getCurrentUser()?.id;

    return (
        <button className={cl("choice", on ? "choice-on" : "")} onClick={onPick}>
            {user
                ? <img src={user.getAvatarURL?.(undefined, 64)} alt="" />
                : (
                    <div className={cl("choice-blank")}>
                        {group ? <GroupIcon height={16} width={16} /> : <PersonIcon height={16} width={16} />}
                    </div>
                )}
            <div className={cl("choice-text")}>
                <div className={cl("choice-name")}>{me ? "You" : user?.globalName ?? user?.username ?? "Them"}</div>
                <div className={cl("choice-detail")}>{me ? "You called them" : "They called you"}</div>
            </div>
        </button>
    );
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** The same nudges as every other date here */
const OFFSETS = [
    { label: "-1d", ms: -DAY },
    { label: "-1h", ms: -HOUR },
    { label: "-5m", ms: -5 * MINUTE },
    { label: "+5m", ms: 5 * MINUTE },
    { label: "+1h", ms: HOUR },
    { label: "+1d", ms: DAY }
];

const LENGTHS = [
    { label: "1m", minutes: 1 },
    { label: "5m", minutes: 5 },
    { label: "30m", minutes: 30 },
    { label: "1h", minutes: 60 },
    { label: "3h", minutes: 180 }
];

export interface Seed {
    channelId: string;
    startedAt?: number;
}

function AddCallModal({ rootProps, seed }: { rootProps: RenderModalProps; seed: Seed; }) {
    const me: any = UserStore.getCurrentUser();
    const channel: any = ChannelStore.getChannel(seed.channelId);
    const others: string[] = (channel?.recipients ?? []).filter((id: string) => id !== me?.id);

    // Who rang. In a DM there are two people it could have been, and which one decides
    // whether the line reads as a call you made or one you were given.
    const [fromMe, setFromMe] = useState(false);
    const [startedAt, setStartedAt] = useState(toInputValue(new Date(seed.startedAt ?? Date.now())));
    const [minutes, setMinutes] = useState("5");
    const [ongoing, setOngoing] = useState(false);
    const [missed, setMissed] = useState(false);
    const [error, setError] = useState<string | null>(null);


    const add = () => {
        const began = fromInputValue(startedAt);
        if (!began) return setError("Pick a valid date and time.");

        const length = Number(minutes);
        if (!ongoing && (!minutes.trim() || !Number.isFinite(length) || length < 0)) {
            return setError("Type how long the call lasted, in minutes.");
        }

        const authorId = fromMe ? me?.id : (others[0] ?? me?.id);
        if (!authorId) return setError("There is nobody here to have started the call.");

        // Missed is not a flag anywhere: a call is missed when you are not among the people
        // who were on it, so that is the only thing that changes.
        const everyone = [...new Set([authorId, ...others, me?.id].filter(Boolean))] as string[];
        const participants = missed ? everyone.filter(id => id !== me?.id) : everyone;

        const made = addCall({
            channelId: seed.channelId,
            authorId,
            startedAt: began.getTime(),
            endedAt: ongoing ? null : began.getTime() + Math.round(length * 60_000),
            participants: participants.length ? participants : [authorId]
        });
        remember("Add Fake Call", () => removeCall(made.channelId, made.id));

        rootProps.onClose();
    };

    const actions: ModalAction[] = [
        { text: "Add Call", variant: "primary", onClick: add },
        { text: "Cancel", variant: "secondary", onClick: rootProps.onClose }
    ];

    return (
        <Modal
            {...rootProps}
            size="md"
            title="Add Fake Call"
            notice={error ? { message: error, type: "critical" } : undefined}
            actions={actions}
        >
            <section className={cl("section")}>
                <h3 className={cl("label")}>Started by</h3>
                <div className={cl("choices")}>
                    <Side id={others[0]} group={others.length > 1} on={!fromMe} onPick={() => setFromMe(false)} />
                    <Side id={me?.id} on={fromMe} onPick={() => setFromMe(true)} />
                </div>
            </section>

            <section className={cl("section")}>
                <h3 className={cl("label")}>Started</h3>
                <DateField
                    value={isNaN(new Date(startedAt).getTime()) ? Date.now() : new Date(startedAt).getTime()}
                    withTime
                    maxToday={false}
                    onChange={next => setStartedAt(toInputValue(new Date(next)))}
                />
                <div className={cl("shifts")}>
                    {OFFSETS.map(({ label, ms }) => (
                        <Chip key={label} onClick={() => setStartedAt(toInputValue(new Date((new Date(startedAt).getTime() || Date.now()) + ms)))}>{label}</Chip>
                    ))}
                    <Chip wide onClick={() => setStartedAt(toInputValue(new Date()))}>Now</Chip>
                </div>
            </section>

            {!ongoing && (
                <section className={cl("section")}>
                    <h3 className={cl("label")}>Length in minutes</h3>
                    <div className={cl("field")}>
                        <input
                            type="number"
                            min={0}
                            className={cl("input")}
                            value={minutes}
                            onChange={e => {
                                setMinutes(e.currentTarget.value);
                                setError(null);
                            }}
                        />
                    </div>
                    <div className={cl("shifts")}>
                        {LENGTHS.map(one => (
                                <Chip
                                    key={one.label}
                                    on={minutes === String(one.minutes)}
                                    onClick={() => {
                                        setMinutes(String(one.minutes));
                                        setError(null);
                                    }}
                                >
                                    {one.label}
                                </Chip>
                        ))}
                    </div>
                </section>
            )}

            <section className={cl("section", "section-last")}>
                <h3 className={cl("label")}>Appearance</h3>
                <div className={cl("card")}>
                    <FormSwitch
                        className={cl("switch")}
                        title="Missed call"
                        description="Reads as a call you missed"
                        value={missed}
                        onChange={setMissed}
                        hideBorder
                    />

                    <div className={cl("divider")} />

                    <FormSwitch
                        className={cl("switch")}
                        title="Still going"
                        description="Looks live, with its timer counting up"
                        value={ongoing}
                        onChange={setOngoing}
                        hideBorder
                    />
                </div>

                <div className={cl("footnote")}>
                    <LockIcon height={14} width={14} />
                    <span>Only you see this call. Nobody is rung.</span>
                </div>
            </section>
        </Modal>
    );
}

export const openAddCall = (seed: Seed) =>
    openModal(rootProps => <AddCallModal rootProps={rootProps} seed={seed} />);
