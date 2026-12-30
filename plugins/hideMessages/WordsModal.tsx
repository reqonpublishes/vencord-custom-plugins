/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { FormSwitch } from "@components/FormSwitch";
import { ModalAction, RenderModalProps } from "@vencord/discord-types";
import { Modal, openModal, React, useState } from "@webpack/common";

import { DateField } from "../_shared/DateField";
import { ChatIcon, CloseIcon, ForumIcon, LockIcon } from "../_shared/icons";
import { placeOf } from "../_shared/places";
import { remember } from "../_shared/undo";
import { cleanWord, setWords, Span, Words, wordsOf } from "./store";
import { cl } from "./styles";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const WEEK = 7 * DAY;

/** The same nudges as every other date here */
const OFFSETS = [
    { label: "-1d", ms: -DAY },
    { label: "-1h", ms: -HOUR },
    { label: "-5m", ms: -5 * MINUTE },
    { label: "+5m", ms: 5 * MINUTE },
    { label: "+1h", ms: HOUR },
    { label: "+1d", ms: DAY }
];

function Chip({ onClick, children, wide, on }: { onClick(): void; children: string; wide?: boolean; on?: boolean; }) {
    return (
        <button className={cl("chip", wide ? "chip-wide" : "", on ? "chip-on" : "")} onClick={onClick}>
            {children}
        </button>
    );
}

/** One moment, short: "5 Oct, 2:00 PM", with the year only when it is not this one */
function shortTime(ms: number) {
    const at = new Date(ms);
    return at.toLocaleString(undefined, {
        day: "numeric",
        month: "short",
        year: at.getFullYear() === new Date().getFullYear() ? undefined : "numeric",
        hour: "numeric",
        minute: "2-digit"
    });
}

/** A word's time frame in a few words, or nothing for a word hidden at any time */
export function spanText(span?: Span | null) {
    if (!span) return "";
    const [from, to] = span;
    if (from !== null && to !== null) return `${shortTime(from)} – ${shortTime(to)}`;
    if (from !== null) return `From ${shortTime(from)}`;
    if (to !== null) return `Until ${shortTime(to)}`;
    return "";
}

interface Frame {
    between: boolean;
    from: number;
    to: number;
}

/**
 * A list's time frame as saved: words are kept each with their own, and a list set here gives
 * them all the same one, so the first one found stands for the list.
 */
function frameOf(words: Words, which: "here" | "all"): Frame {
    const span = Object.entries(words.spans ?? {}).find(([key]) => key.startsWith(which + "|"))?.[1];
    const now = Date.now();
    return span
        ? { between: true, from: span[0] ?? now - WEEK, to: span[1] ?? now }
        : { between: false, from: now - WEEK, to: now };
}

/** One word, its time frame if it has one, and the way to take it off the list */
export function WordChip({ word, span, onRemove }: { word: string; span?: Span | null; onRemove(): void; }) {
    const when = spanText(span);

    return (
        <button className={cl("chip", "chip-on", "word")} title={`Unhide "${word}"`} onClick={onRemove}>
            <span className={cl("word-text")}>{word}</span>
            {when && <span className={cl("word-span")}>{when}</span>}
            <CloseIcon height={14} width={14} />
        </button>
    );
}

/** A date with the nudges under it, as every date in these windows has */
function When({ label, value, onChange }: { label: string; value: number; onChange(ms: number): void; }) {
    return (
        <section className={cl("section")}>
            <h3 className={cl("label")}>{label}</h3>
            <DateField value={value} withTime maxToday={false} onChange={onChange} />
            <div className={cl("shifts")}>
                {OFFSETS.map(({ label, ms }) => (
                    <Chip key={label} onClick={() => onChange(value + ms)}>{label}</Chip>
                ))}
                <Chip wide onClick={() => onChange(Date.now())}>Now</Chip>
            </div>
        </section>
    );
}

/**
 * The words that hide a message in one conversation, and the ones that hide it everywhere.
 *
 * Nothing changes until Apply, so a word typed by mistake can be taken off again for free,
 * and Ctrl+Z afterwards puts back the lists exactly as they were.
 */
function WordsModal({ rootProps, channelId }: { rootProps: RenderModalProps; channelId: string; }) {
    const [start] = useState(() => wordsOf(channelId));
    const [draft, setDraft] = useState<Words>(start);
    const [text, setText] = useState("");
    const [everywhere, setEverywhere] = useState(false);
    // one time frame per list - this chat's words, every chat's words - read off what is saved
    const [frames, setFrames] = useState(() => ({ here: frameOf(start, "here"), all: frameOf(start, "all") }));
    const place = placeOf(channelId);

    const scope = everywhere ? "all" : "here";
    const frame = frames[scope];
    const setFrame = (change: Partial<Frame>) => setFrames({ ...frames, [scope]: { ...frame, ...change } });

    /** The list's time frame as it is kept, ends in order whichever was set first, or none */
    const spanFor = (which: "here" | "all"): Span | undefined => {
        const { between, from, to } = frames[which];
        return between ? [Math.min(from, to), Math.max(from, to)] : undefined;
    };

    /** The draft with every word given its list's time frame, as it will be saved */
    const finished = (base: Words): Words => {
        const spans: Record<string, Span> = {};
        const here = spanFor("here"), all = spanFor("all");
        if (here) for (const word of base.here) spans["here|" + word] = here;
        if (all) for (const word of base.everywhere) spans["all|" + word] = all;
        return { ...base, spans };
    };

    const withWord = (base: Words, word: string): Words => {
        const key = everywhere ? "everywhere" : "here";
        return base[key].includes(word) ? base : { ...base, [key]: [...base[key], word] };
    };

    const add = () => {
        const word = cleanWord(text);
        if (!word) return;

        setDraft(withWord(draft, word));
        setText("");
    };

    const drop = (key: "here" | "everywhere", word: string) =>
        setDraft({ ...draft, [key]: draft[key].filter(one => one !== word) });

    const apply = () => {
        // a word typed but not added yet is what Apply was pressed for
        const typed = cleanWord(text);
        const next = finished(typed ? withWord(draft, typed) : draft);

        if (JSON.stringify(next) !== JSON.stringify(start)) {
            setWords(channelId, next);
            remember("Hide Words", () => setWords(channelId, start));
        }
        rootProps.onClose();
    };

    const actions: ModalAction[] = [
        { text: "Apply", variant: "primary", onClick: apply },
        { text: "Cancel", variant: "secondary", onClick: rootProps.onClose }
    ];

    const list = everywhere ? draft.everywhere : draft.here;
    const words = (n: number) => n ? `${n} word${n === 1 ? "" : "s"}` : "No words";

    return (
        <Modal {...rootProps} size="md" title="Hide Words" actions={actions}>
            <section className={cl("section")}>
                <h3 className={cl("label")}>Hide in</h3>
                <div className={cl("choices")}>
                    <button className={cl("choice", everywhere ? "" : "choice-on")} onClick={() => setEverywhere(false)}>
                        {place.image ? <img src={place.image} alt="" /> : <div className={cl("choice-blank")}><ChatIcon height={16} width={16} /></div>}
                        <div className={cl("choice-text")}>
                            <div className={cl("choice-name")}>{place.name}</div>
                            <div className={cl("choice-detail")}>{words(draft.here.length)}</div>
                        </div>
                    </button>
                    <button className={cl("choice", everywhere ? "choice-on" : "")} onClick={() => setEverywhere(true)}>
                        <div className={cl("choice-blank")}><ForumIcon height={16} width={16} /></div>
                        <div className={cl("choice-text")}>
                            <div className={cl("choice-name")}>Every chat</div>
                            <div className={cl("choice-detail")}>{words(draft.everywhere.length)}</div>
                        </div>
                    </button>
                </div>
            </section>

            <section className={cl("section")}>
                <h3 className={cl("label")}>Words</h3>
                <div className={cl("field")}>
                    <input
                        type="text"
                        className={cl("input")}
                        value={text}
                        placeholder={everywhere ? "A word or phrase to hide in every chat" : "A word or phrase to hide in this chat"}
                        autoFocus
                        onChange={e => setText(e.currentTarget.value)}
                        onKeyDown={(e: React.KeyboardEvent) => {
                            if (e.key === "Enter") {
                                e.preventDefault();
                                add();
                            }
                        }}
                    />
                    <button className={cl("chip", "add")} disabled={!cleanWord(text)} onClick={add}>Add</button>
                </div>
                {list.length > 0
                    ? (
                        <div className={cl("chips", "word-list")}>
                            {list.map(word => <WordChip key={word} word={word} onRemove={() => drop(everywhere ? "everywhere" : "here", word)} />)}
                        </div>
                    )
                    : <div className={cl("hint")}>Any message with one of these is hidden, in any case, even inside a longer word.</div>}
            </section>

            <section className={cl("section")}>
                <h3 className={cl("label")}>When</h3>
                <div className={cl("card")}>
                    <FormSwitch
                        className={cl("switch")}
                        title="Only between two dates"
                        description="Messages sent outside the dates stay visible"
                        value={frame.between}
                        onChange={(between: boolean) => setFrame({ between })}
                        hideBorder
                    />
                    {everywhere && (draft.everywhere.length > 0 || draft.allowed) && (
                        <>
                            <div className={cl("divider")} />
                            <FormSwitch
                                className={cl("switch")}
                                title="Show them in this chat"
                                description={`${place.name} only hides its own words`}
                                value={draft.allowed}
                                onChange={(allowed: boolean) => setDraft({ ...draft, allowed })}
                                hideBorder
                            />
                        </>
                    )}
                </div>
            </section>

            {frame.between && <When label="From" value={frame.from} onChange={from => setFrame({ from })} />}
            {frame.between && <When label="To" value={frame.to} onChange={to => setFrame({ to })} />}

            <section className={cl("section", "section-last")}>
                <div className={cl("footnote", "footnote-flush")}>
                    <LockIcon height={14} width={14} />
                    <span>Only you stop seeing these messages. Nothing is sent to Discord.</span>
                </div>
            </section>
        </Modal>
    );
}

export const openHideWords = (channelId: string) =>
    openModal(rootProps => <WordsModal rootProps={rootProps} channelId={channelId} />);
