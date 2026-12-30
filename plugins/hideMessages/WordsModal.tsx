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
import { setWords, wordsOf } from "./hidden";
import { cl } from "./styles";
import { cleanWord, Rule, Span } from "./words";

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

/** A list of words as it is being set, with the one time frame all of them get */
interface List {
    words: string[];
    between: boolean;
    from: number;
    to: number;
}

/** Each word is kept with a time frame of its own. The first one found stands for the list */
function listOf(rules: Rule[]): List {
    const span = rules.find(rule => rule.span)?.span;
    const now = Date.now();
    return { words: rules.map(({ word }) => word), between: !!span, from: span?.[0] ?? now - WEEK, to: span?.[1] ?? now };
}

/** The list as it is kept, the two dates in order whichever was set first */
const rulesOf = ({ words, between, from, to }: List): Rule[] =>
    words.map(word => between ? { word, span: [Math.min(from, to), Math.max(from, to)] } : { word });

const withWord = (list: List, word: string): List => !word || list.words.includes(word) ? list : { ...list, words: [...list.words, word] };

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

/** The words that hide a message in one chat, and the ones that hide it in every chat. Nothing changes until Apply */
function WordsModal({ rootProps, channelId }: { rootProps: RenderModalProps; channelId: string; }) {
    const [start] = useState(() => {
        const { here, everywhere, allowed } = wordsOf(channelId);
        return { here: listOf(here), everywhere: listOf(everywhere), allowed };
    });
    const [lists, setLists] = useState({ here: start.here, everywhere: start.everywhere });
    const [allowed, setAllowed] = useState(start.allowed);
    const [scope, setScope] = useState<"here" | "everywhere">("here");
    const [text, setText] = useState("");

    const place = placeOf(channelId);
    const everywhere = scope === "everywhere";
    const list = lists[scope];
    const change = (next: Partial<List>) => setLists({ ...lists, [scope]: { ...list, ...next } });

    const add = () => {
        change(withWord(list, cleanWord(text)));
        setText("");
    };

    const apply = () => {
        // A word typed but not added yet is what Apply was pressed for
        const next = { ...lists, [scope]: withWord(list, cleanWord(text)) };
        // A list nothing was done to stays as it is, also when its words have different time frames
        const set = (which: "here" | "everywhere") => JSON.stringify(next[which]) === JSON.stringify(start[which]) ? undefined : rulesOf(next[which]);
        const here = set("here");
        const all = set("everywhere");

        if (here || all || allowed !== start.allowed) remember("Hide Words", setWords(channelId, { here, everywhere: all, allowed }));
        rootProps.onClose();
    };

    const actions: ModalAction[] = [
        { text: "Apply", variant: "primary", onClick: apply },
        { text: "Cancel", variant: "secondary", onClick: rootProps.onClose }
    ];

    const count = ({ words: { length } }: List) => length ? `${length} word${length === 1 ? "" : "s"}` : "No words";

    return (
        <Modal {...rootProps} size="md" title="Hide Words" actions={actions}>
            <section className={cl("section")}>
                <h3 className={cl("label")}>Hide in</h3>
                <div className={cl("choices")}>
                    <button className={cl("choice", everywhere ? "" : "choice-on")} onClick={() => setScope("here")}>
                        {place.image ? <img src={place.image} alt="" /> : <div className={cl("choice-blank")}><ChatIcon height={16} width={16} /></div>}
                        <div className={cl("choice-text")}>
                            <div className={cl("choice-name")}>{place.name}</div>
                            <div className={cl("choice-detail")}>{count(lists.here)}</div>
                        </div>
                    </button>
                    <button className={cl("choice", everywhere ? "choice-on" : "")} onClick={() => setScope("everywhere")}>
                        <div className={cl("choice-blank")}><ForumIcon height={16} width={16} /></div>
                        <div className={cl("choice-text")}>
                            <div className={cl("choice-name")}>Every chat</div>
                            <div className={cl("choice-detail")}>{count(lists.everywhere)}</div>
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
                {list.words.length > 0
                    ? (
                        <div className={cl("chips", "word-list")}>
                            {list.words.map(word => <WordChip key={word} word={word} onRemove={() => change({ words: list.words.filter(one => one !== word) })} />)}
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
                        value={list.between}
                        onChange={(between: boolean) => change({ between })}
                        hideBorder
                    />
                    {everywhere && (list.words.length > 0 || allowed) && (
                        <>
                            <div className={cl("divider")} />
                            <FormSwitch
                                className={cl("switch")}
                                title="Show them in this chat"
                                description={`${place.name} only hides its own words`}
                                value={allowed}
                                onChange={setAllowed}
                                hideBorder
                            />
                        </>
                    )}
                </div>
            </section>

            {list.between && <When label="From" value={list.from} onChange={from => change({ from })} />}
            {list.between && <When label="To" value={list.to} onChange={to => change({ to })} />}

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
