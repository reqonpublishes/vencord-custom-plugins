/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { RenderModalProps } from "@vencord/discord-types";
import { openModal, useState } from "@webpack/common";

import { DateField } from "../_shared/DateField";
import { Nested, TagsField } from "../_shared/form";
import { Chips, SwitchRow } from "../_shared/native";
import { placeOf } from "../_shared/places";
import { Group, Section } from "../_shared/ui";
import { remember } from "../_shared/undo";
import { Window } from "../_shared/Window";
import { setWords, wordsOf } from "./hidden";
import { cleanWord, Rule } from "./words";

const WEEK = 7 * 24 * 60 * 60_000;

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

type Scope = "here" | "everywhere";

/** The words that hide a message in one chat, and the ones that hide it in every chat. Nothing changes until Apply */
function WordsModal({ rootProps, channelId }: { rootProps: RenderModalProps; channelId: string; }) {
    const [start] = useState(() => {
        const { here, everywhere, allowed } = wordsOf(channelId);
        return { here: listOf(here), everywhere: listOf(everywhere), allowed };
    });
    const [lists, setLists] = useState({ here: start.here, everywhere: start.everywhere });
    const [allowed, setAllowed] = useState(start.allowed);
    const [scope, setScope] = useState<Scope>("here");
    const [typed, setTyped] = useState("");

    const { name } = placeOf(channelId);
    const list = lists[scope];
    const change = (next: Partial<List>) => setLists({ ...lists, [scope]: { ...list, ...next } });

    const add = () => {
        change(withWord(list, cleanWord(typed)));
        setTyped("");
    };

    const apply = () => {
        // A word typed but not added yet is what Apply was pressed for
        const next = { ...lists, [scope]: withWord(list, cleanWord(typed)) };
        // A list nothing was done to stays as it is, also when its words have different time frames
        const set = (which: Scope) => JSON.stringify(next[which]) === JSON.stringify(start[which]) ? undefined : rulesOf(next[which]);
        const here = set("here");
        const everywhere = set("everywhere");

        if (here || everywhere || allowed !== start.allowed) remember("Hide Words", setWords(channelId, { here, everywhere, allowed }));
        rootProps.onClose();
    };

    return (
        <Window
            {...rootProps}
            size="md"
            title="Hide Words"
            subtitle="Hides every message with one of these words"
            actions={[
                { text: "Apply", variant: "primary", onClick: apply },
                { text: "Cancel", variant: "secondary", onClick: rootProps.onClose }
            ]}
        >
            <Section>
                <Chips label="Hide in" items={[{ id: "here", label: name }, { id: "everywhere", label: "Every chat" }]} picked={scope} onPick={setScope} />
                <TagsField label="Words" placeholder="Word or phrase" tags={list.words} onTags={words => change({ words })} typed={typed} onType={setTyped} onAdd={add} />
            </Section>
            <Group>
                <SwitchRow label="Only between two dates" checked={list.between} onChange={between => change({ between })} />
                {list.between && (
                    <Nested>
                        <DateField value={list.from} onChange={from => change({ from })} withTime />
                        <DateField value={list.to} onChange={to => change({ to })} withTime />
                    </Nested>
                )}
                {scope === "everywhere" && !!list.words.length && <SwitchRow label={`Show them in ${name}`} checked={allowed} onChange={setAllowed} />}
            </Group>
        </Window>
    );
}

export const openHideWords = (channelId: string) =>
    openModal(rootProps => <WordsModal rootProps={rootProps} channelId={channelId} />);
