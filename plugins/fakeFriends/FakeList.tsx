/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import "./styles.css";

import { classNameFactory } from "@api/Styles";
import { ContextMenuApi, Menu, RelationshipStore, useState, useStateFromStores } from "@webpack/common";

import { BlockIcon, CalendarIcon, CheckIcon, ChevronDownIcon, ChatIcon, CloseIcon, IconComponent, MoreIcon, PersonAddIcon, PersonIcon, SendIcon, ServerIcon } from "../_shared/icons";
import { Listed } from "../_shared/Listed";
import { Button } from "../_shared/native";
import { faceOf, findPeople, myId, personOf } from "../_shared/people";
import { Choice, Choices, Mark, PersonPicker } from "../_shared/pick";
import { Stage } from "../_shared/Stage";
import { Face, Section } from "../_shared/ui";
import { remember } from "../_shared/undo";
import { openDate, openFakeRequests } from "./ServerModal";
import { already, Fake, fakeAs, fakeOf, infoOf, listed, NAMES, unfake, wouldShow } from "./store";

const cl = classNameFactory("vc-cff-");

const KINDS: Choice<Fake>[] = [
    { id: "friended", label: NAMES.friended, icon: PersonIcon, tone: "good" },
    { id: "incoming", label: NAMES.incoming, icon: PersonAddIcon, tone: "info" },
    { id: "pending", label: NAMES.pending, icon: SendIcon, tone: "wait" },
    { id: "blocked", label: NAMES.blocked, icon: BlockIcon, tone: "bad" }
];
const kindOf = (fake: Fake) => KINDS.find(({ id }) => id === fake)!;

/** The buttons Discord has next to somebody who is that */
const BUTTONS: Record<Fake, IconComponent[]> = {
    friended: [ChatIcon, MoreIcon],
    incoming: [CheckIcon, CloseIcon],
    pending: [CloseIcon],
    blocked: [CloseIcon]
};

/** Them as they are going to show on the Friends page */
function Preview({ id, fake, onAdd }: { id: string; fake: Fake; onAdd(): void; }) {
    const { name, tag, image } = id ? personOf(id) : { name: "Pick someone", tag: "", image: null };

    return (
        <Stage>
            <div className={cl("preview", id ? "" : "preview-empty")}>
                <Face name={name} image={image} icon={PersonIcon} />
                <div className={cl("who")}>
                    <div className={cl("name")}>{name}</div>
                    <div className={cl("tag")}>{id ? tag : "Preview"}</div>
                </div>
                {!!id && BUTTONS[fake].map((Icon, i) => <span key={i} className={cl("round")} aria-hidden><Icon size="sm" /></span>)}
                <Button text="Add" size="md" disabled={!id} onClick={onAdd} />
            </div>
        </Stage>
    );
}

function Add() {
    const [id, setId] = useState("");
    const [fake, setFake] = useState<Fake>("friended");
    const [error, setError] = useState("");
    /** How many were added. What was searched for is cleared with each */
    const [added, setAdded] = useState(0);

    const pick = (next: string) => {
        setId(next);
        setError("");
    };

    const add = () => {
        if (!id) return;
        if (id === myId()) return setError("This is you");
        if (!wouldShow(id, fake)) return setError(already(id));

        remember("Add Fake Friend", fakeAs(id, fake));
        pick("");
        setAdded(added + 1);
    };

    return (
        <>
            <Section>
                <Choices label="Show as" items={KINDS} picked={fake} onPick={next => { setFake(next); setError(""); }} />
            </Section>
            <Section title="Who" action={<Button text="Requests From a Server" icon={ServerIcon} onClick={() => openFakeRequests()} />}>
                <PersonPicker
                    key={added}
                    autoFocus={!!added}
                    label="Who"
                    // Not those it would do nothing for, unless it is their very ID that was typed
                    people={words => findPeople(words, one => one === words || (!fakeOf(one) && wouldShow(one, fake))).map(faceOf)}
                    picked={id}
                    onPick={pick}
                    onDone={add}
                    error={error || undefined}
                />
                <Preview id={id} fake={fake} onAdd={add} />
            </Section>
        </>
    );
}

/** What somebody is faked as, to change right there */
function Kind({ id }: { id: string; }) {
    const now = fakeOf(id)!;

    const open = (event: any) => {
        event.stopPropagation();
        ContextMenuApi.openContextMenu(event, () => (
            <Menu.Menu navId="vc-cff-kind" aria-label="Show as" onClose={ContextMenuApi.closeContextMenu}>
                {KINDS.filter(kind => wouldShow(id, kind.id)).map(kind => (
                    <Menu.MenuRadioItem
                        key={kind.id}
                        id={kind.id}
                        group="kind"
                        label={kind.label}
                        checked={kind.id === now}
                        action={() => kind.id !== now && remember("Change Fake Friend", fakeAs(id, kind.id))}
                    />
                ))}
            </Menu.Menu>
        ));
    };

    return <button type="button" className={cl("kind")} aria-haspopup="menu" onClick={open}>{NAMES[now]}<ChevronDownIcon size="xxs" /></button>;
}

/** Everybody faked, each with a way back */
export function FakeList() {
    // Told of every change there: somebody faked from a menu, or a fake request you accepted
    const ids = useStateFromStores([RelationshipStore], () => listed().map(id => `${id} ${fakeOf(id)}`), [], (a, b) => a.join() === b.join())
        .map(one => one.split(" ")[0]);

    return (
        <>
            <Add />
            {!!ids.length && (
                <Listed
                    title={`${ids.length} added`}
                    items={ids.map(id => {
                        const { icon, tone } = kindOf(fakeOf(id)!);
                        return { ...infoOf(id), search: `${personOf(id).tag} ${NAMES[fakeOf(id)!]}`, detail: <Kind id={id} />, mark: <Mark small icon={icon} tone={tone} />, more: { text: "Change Date", icon: CalendarIcon, run: () => openDate(id) } };
                    })}
                    clear={{ label: "Remove", icon: CloseIcon, text: "They show as what they really are.", run: gone => unfake(...gone.map(({ id }) => id)) }}
                />
            )}
        </>
    );
}
