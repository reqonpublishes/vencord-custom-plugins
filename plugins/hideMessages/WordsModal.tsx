/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { ModalAction, RenderModalProps } from "@vencord/discord-types";
import { Modal, openModal, useState } from "@webpack/common";

import { Choice, Choices, Hint, Private, Section, Switch, Switches, TextBox, TimeField } from "../_shared/form";
import { ChatIcon, CloseIcon, ForumIcon } from "../_shared/icons";
import { placeOf } from "../_shared/places";
import { remember } from "../_shared/undo";
import { plural } from "../_shared/words";
import { setWords, wordsOf } from "./hidden";
import { cl } from "./styles";
import { cleanWord, Rule, Span } from "./words";

const WEEK = 7 * 24 * 60 * 60_000;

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

    const count = ({ words: { length } }: List) => length ? plural(length, "word") : "No words";

    return (
        <Modal {...rootProps} size="md" title="Hide Words" actions={actions}>
            <Section label="Hide in">
                <Choices>
                    <Choice on={!everywhere} onPick={() => setScope("here")} image={place.image} icon={ChatIcon} name={place.name} detail={count(lists.here)} />
                    <Choice on={everywhere} onPick={() => setScope("everywhere")} icon={ForumIcon} name="Every chat" detail={count(lists.everywhere)} />
                </Choices>
            </Section>

            <Section label="Words">
                <TextBox
                    value={text}
                    placeholder={everywhere ? "A word or phrase to hide in every chat" : "A word or phrase to hide in this chat"}
                    autoFocus
                    onChange={setText}
                    onKeyDown={event => {
                        if (event.key !== "Enter") return;
                        event.preventDefault();
                        add();
                    }}
                >
                    <button type="button" className={cl("chip", "add")} disabled={!cleanWord(text)} onClick={add}>Add</button>
                </TextBox>
                {list.words.length > 0
                    ? (
                        <div className={cl("chips", "word-list")}>
                            {list.words.map(word => <WordChip key={word} word={word} onRemove={() => change({ words: list.words.filter(one => one !== word) })} />)}
                        </div>
                    )
                    : <Hint>Any message with one of these is hidden, in any case, even inside a longer word.</Hint>}
            </Section>

            <Section label="When">
                <Switches>
                    <Switch title="Only between two dates" detail="Messages sent outside the dates stay visible" value={list.between} onChange={between => change({ between })} />
                    {everywhere && (list.words.length > 0 || allowed) && (
                        <Switch title="Show them in this chat" detail={`${place.name} only hides its own words`} value={allowed} onChange={setAllowed} />
                    )}
                </Switches>
            </Section>

            {list.between && <Section label="From"><TimeField value={list.from} onChange={from => change({ from })} /></Section>}
            {list.between && <Section label="To"><TimeField value={list.to} onChange={to => change({ to })} /></Section>}

            <Section>
                <Private>Only you stop seeing these messages. Nothing is sent to Discord.</Private>
            </Section>
        </Modal>
    );
}

export const openHideWords = (channelId: string) =>
    openModal(rootProps => <WordsModal rootProps={rootProps} channelId={channelId} />);
