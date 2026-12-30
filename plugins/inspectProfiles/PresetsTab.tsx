/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { TextInput, useState } from "@webpack/common";

import { askFirst } from "../_shared/ask";
import { Button, ManyChips } from "../_shared/native";
import { myId } from "../_shared/people";
import { say } from "../_shared/say";
import { Line, Section } from "../_shared/ui";
import { PresetRows } from "./PresetRows";
import { cl, Edit } from "./profile";
import { realUser } from "./rewrite";
import { copiedParts, copyParts, PARTS, stealLook } from "./steal";
import { freeName, Look, presetCalled, savePreset, tidyName } from "./store";

/** What a preset of somebody is called. A name made only of symbols reads as nothing in a list */
function nameFor(userId: string): string {
    const { globalName, username } = realUser(userId) ?? {};
    return /[\p{L}\p{N}]/u.test(globalName ?? "") ? globalName : username ?? "Preset";
}

export function PresetsTab({ userId, look, use }: Edit & { use(look: Look): void; }) {
    const [typed, setTyped] = useState("");
    const [parts, setParts] = useState(copiedParts);
    // Of yourself it is what you changed. Of somebody else it is all of them
    const isMe = userId === myId();
    const name = tidyName(typed);

    const save = () => {
        const kept = isMe ? look : stealLook(userId, look);
        if (!kept) return say("Could not read their profile", "critical");

        const put = (called: string) => {
            savePreset(called, kept);
            setTyped("");
        };
        // One that was typed is meant. One made up here goes next to what is there
        if (!name) return put(freeName(nameFor(userId), kept));
        if (!presetCalled(name)) return put(name);
        askFirst({ title: `Replace ${name}?`, text: "There is already a preset with that name.", confirm: "Replace", run: () => put(name) });
    };

    return (
        <>
            <Section title={isMe ? "Save as preset" : "Steal profile"}>
                <Line>
                    <div className={cl("grow")}>
                        <TextInput aria-label="Preset name" placeholder={nameFor(userId)} fullWidth maxLength={40} value={typed} onChange={setTyped} onKeyDown={(event: any) => event.key === "Enter" && save()} />
                    </div>
                    <Button text={isMe ? "Save" : "Steal"} size="md" disabled={isMe && !Object.keys(look).length} onClick={save} />
                </Line>
            </Section>
            {!isMe && (
                <Section title="What to copy">
                    <ManyChips
                        label="What to copy"
                        items={PARTS}
                        picked={parts}
                        onPick={ids => {
                            setParts(ids);
                            copyParts(ids);
                        }}
                    />
                </Section>
            )}
            <PresetRows use={use} />
        </>
    );
}
