/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { UserUtils, useEffect } from "@webpack/common";

import { UndoIcon } from "../_shared/icons";
import { Listed } from "../_shared/Listed";
import { faceOf, findPeople, myId } from "../_shared/people";
import { SearchFaces } from "../_shared/pick";
import { Section, useRedraw } from "../_shared/ui";
import { openInspect } from "./InspectModal";
import { PresetRows } from "./PresetRows";
import { realOf } from "./profile";
import { realUser } from "./rewrite";
import { editedIds, lookFor, onChange, revert, summary } from "./store";

/** Whose profile you changed, and your presets */
export function ProfileList() {
    const again = useRedraw(onChange);
    const me = myId();
    const ids = editedIds();

    // Discord may not know somebody yet since it started
    useEffect(() => {
        const unknown = ids.filter(id => !realUser(id));
        if (unknown.length) void Promise.allSettled(unknown.map(id => UserUtils.getUser(id))).then(again);
    }, [ids.join()]);

    return (
        <>
            <Section title="Inspect someone">
                <SearchFaces
                    label="Inspect someone"
                    find={words => [...me && "you".startsWith(words) ? [me] : [], ...findPeople(words)].map(faceOf)}
                    onPick={openInspect}
                />
            </Section>
            {!!ids.length && (
                <Listed
                    title={`${ids.length} changed`}
                    items={ids.map(id => {
                        const { name, avatar } = realOf(id);
                        return { id, name: id === me ? `${name} (you)` : name, image: avatar, detail: summary(lookFor(id)), open: () => openInspect(id) };
                    })}
                    clear={{ label: "Reset", icon: UndoIcon, text: "They show their real profile again.", run: gone => revert(...gone.map(({ id }) => id)) }}
                />
            )}
            <PresetRows />
        </>
    );
}
