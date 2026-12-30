/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { Button } from "@components/Button";
import { React, RelationshipStore, UserStore, UserUtils, useStateFromStores } from "@webpack/common";

import { askFirst } from "../_shared/ask";
import { nameOf } from "../_shared/friends/people";
import { CheckIcon, PersonAddIcon, UndoIcon } from "../_shared/icons";
import { Empty, IconButton, Panel, Row, Rows } from "../_shared/ui";
import { remember } from "../_shared/undo";
import { Fake, fakeAs, infoOf, listed, unfake, unfakeAll, wouldShow } from "./store";
import { cl } from "./styles";

const CHOICES: { fake: Fake; label: string; title: string; done: string; already: string; }[] = [
    { fake: "friended", label: "Friend", title: "Friends", done: "is now your friend", already: "is already your friend" },
    { fake: "incoming", label: "Incoming request", title: "Incoming requests", done: "sent you a friend request", already: "is already your friend, or already sent you a request" },
    { fake: "pending", label: "Outgoing request", title: "Outgoing requests", done: "has a friend request from you", already: "is already your friend, or already has a request from you" },
    { fake: "blocked", label: "Blocked", title: "Blocked", done: "is blocked", already: "is already blocked" }
];

/**
 * Fake somebody by their user ID - for people you share no server or chat with, so there is
 * nowhere to right-click them. Discord is asked who the ID belongs to, the way opening their
 * profile would ask, so they show with their real name and picture.
 */
function AddById() {
    const [id, setId] = React.useState("");
    const [fake, setFake] = React.useState<Fake>("friended");
    const [said, setSaid] = React.useState<{ text: string; bad: boolean; } | null>(null);
    const [busy, setBusy] = React.useState(false);

    const wanted = id.trim();
    const valid = /^\d{17,20}$/.test(wanted);

    const add = async () => {
        if (!valid || busy) return;
        if (wanted === UserStore.getCurrentUser()?.id) return setSaid({ text: "That is you.", bad: true });

        setBusy(true);
        setSaid(null);

        try {
            if (!(UserStore.getUser(wanted) ?? await UserUtils.getUser(wanted))) throw new Error("missing");

            const choice = CHOICES.find(one => one.fake === fake)!;
            if (!wouldShow(wanted, fake)) return setSaid({ text: `${nameOf(wanted)} ${choice.already}.`, bad: true });

            remember("Add Fake", fakeAs(wanted, fake));
            setSaid({ text: `${nameOf(wanted)} ${choice.done}.`, bad: false });
            // Unless the next one was typed in the meantime
            setId(now => now.trim() === wanted ? "" : now);
        } catch {
            setSaid({ text: "No account has that ID.", bad: true });
        } finally {
            setBusy(false);
        }
    };

    return (
        <div className={cl("add")}>
            <div className={cl("label")}>Add by user ID</div>
            <div className={cl("field")}>
                <input
                    className={cl("input", wanted && !valid ? "input-bad" : "")}
                    placeholder="User ID"
                    aria-label="User ID"
                    spellCheck={false}
                    value={id}
                    onChange={event => {
                        setId(event.currentTarget.value.replace(/\D/g, ""));
                        setSaid(null);
                    }}
                    onKeyDown={event => {
                        if (event.key === "Enter") void add();
                    }}
                />
                <IconButton icon={PersonAddIcon} variant="secondary" disabled={!valid || busy} onClick={add}>
                    {busy ? "Adding..." : "Add"}
                </IconButton>
            </div>
            <div className={cl("chips")} role="radiogroup" aria-label="Show them as">
                {CHOICES.map(choice => (
                    <button
                        key={choice.fake}
                        type="button"
                        role="radio"
                        aria-checked={fake === choice.fake}
                        className={cl("chip", fake === choice.fake ? "chip-on" : "")}
                        onClick={() => setFake(choice.fake)}
                    >
                        {fake === choice.fake && <CheckIcon height={14} width={14} />}
                        {choice.label}
                    </button>
                ))}
            </div>
            {said && <div className={cl("hint", said.bad ? "hint-bad" : "")}>{said.text}</div>}
        </div>
    );
}

function Group({ title, ids }: { title: string; ids: string[]; }) {
    if (!ids.length) return null;

    return (
        <>
            <div className={cl("group-title")}>{title} &mdash; {ids.length}</div>
            <Rows>{ids.map(id => {
                const info = infoOf(id);

                return (
                    <Row key={id} image={info.image} name={info.name} detail={info.detail}>
                        <Button size="small" variant="secondary" onClick={() => remember("Remove Fake", unfake(id))}>
                            Remove
                        </Button>
                    </Row>
                );
            })}</Rows>
        </>
    );
}

/** Everybody faked, by kind, each with a way back */
export function FakeList() {
    // Told of every change there: somebody faked from a menu, or a fake request you accepted
    const lists = useStateFromStores([RelationshipStore], () => CHOICES.map(({ fake }) => listed(fake)), [], (a, b) => a.join("/") === b.join("/"));
    const any = lists.flat().length;

    return (
        <Panel
            title="Faked"
            count={any}
            actions={!!any && (
                <IconButton
                    icon={UndoIcon}
                    variant="dangerSecondary"
                    onClick={() => askFirst({
                        title: "Remove everything fake?",
                        text: "Every fake friend, request and block is gone for good. Your real ones are not touched.",
                        confirm: "Remove All",
                        run: unfakeAll
                    })}
                >
                    Remove All
                </IconButton>
            )}
        >
            <AddById />

            {!any && (
                <Empty
                    icon={PersonAddIcon}
                    title="Nothing faked yet"
                    text="Right-click someone and open Fake Options, or add someone by their ID above."
                />
            )}

            {!!any && (
                <div className={cl("rows")}>
                    {CHOICES.map(({ fake, title }, i) => <Group key={fake} title={title} ids={lists[i]} />)}
                </div>
            )}
        </Panel>
    );
}
