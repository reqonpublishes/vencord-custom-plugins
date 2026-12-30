/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { RelationshipStore, useState, useStateFromStores } from "@webpack/common";

import { useWhoHas, UserIdField } from "../_shared/form";
import { Listed } from "../_shared/Listed";
import { Button, Chips } from "../_shared/native";
import { myId } from "../_shared/people";
import { Line, Section } from "../_shared/ui";
import { remember } from "../_shared/undo";
import { already, Fake, fakeAs, infoOf, listed, NAMES, unfake, wouldShow } from "./store";

const KINDS = Object.entries(NAMES).map(([id, label]) => ({ id: id as Fake, label }));

/** For somebody you share no server or chat with, so there is nowhere to right-click them */
function AddById() {
    const [id, setId] = useState("");
    const [fake, setFake] = useState<Fake>("friended");
    const [error, setError] = useState("");
    const who = useWhoHas(id);

    const add = () => {
        if (!who) return;
        if (id === myId()) return setError("This is you");
        if (!wouldShow(id, fake)) return setError(already(id));

        remember("Add Fake Friend", fakeAs(id, fake));
        setId("");
    };

    return (
        <Section title="Add by user ID">
            <Chips label="Show as" items={KINDS} picked={fake} onPick={next => { setFake(next); setError(""); }} />
            <Line>
                <UserIdField value={id} who={who} error={error} onDone={add} onChange={next => { setId(next); setError(""); }} />
                <Button text="Add" size="md" disabled={!who} onClick={add} />
            </Line>
        </Section>
    );
}

/** Everybody faked, each with a way back */
export function FakeList() {
    // Told of every change there: somebody faked from a menu, or a fake request you accepted
    const ids = useStateFromStores([RelationshipStore], listed, [], (a, b) => a.join() === b.join());

    return (
        <>
            <AddById />
            <Listed
                title={ids.length ? `${ids.length} added` : "Nobody added"}
                items={ids.map(infoOf)}
                clear={{ label: "Remove", text: "They show as what they really are.", run: gone => unfake(...gone.map(({ id }) => id)) }}
            />
        </>
    );
}
