/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { UserUtils, useEffect } from "@webpack/common";

import { Listed } from "../_shared/Listed";
import { Button } from "../_shared/native";
import { myId } from "../_shared/people";
import { useRedraw } from "../_shared/ui";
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
            <Listed
                title={ids.length ? `${ids.length} changed` : "Nobody changed"}
                items={ids.map(id => {
                    const { name, avatar } = realOf(id);
                    return { id, name: id === me ? `${name} (you)` : name, image: avatar, detail: summary(lookFor(id)), open: () => openInspect(id) };
                })}
                clear={{ label: "Reset", text: "They show their real profile again.", run: gone => revert(...gone.map(({ id }) => id)) }}
            >
                {me && <Button text="Edit Mine" onClick={() => openInspect(me)} />}
            </Listed>
            <PresetRows />
        </>
    );
}
