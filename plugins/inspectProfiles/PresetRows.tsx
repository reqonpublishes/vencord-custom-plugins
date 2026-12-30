/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { ContextMenuApi, Menu, TextInput, useState } from "@webpack/common";
import type { MouseEvent } from "react";

import { askFirst } from "../_shared/ask";
import { MoreIcon, PersonIcon } from "../_shared/icons";
import { Card, Cards, SearchField } from "../_shared/Listed";
import { Button, IconButton } from "../_shared/native";
import { myId } from "../_shared/people";
import { say } from "../_shared/say";
import { Hint, Line, Section, useRedraw } from "../_shared/ui";
import { plural } from "../_shared/words";
import { cl } from "./profile";
import { pictureUrl } from "./rewrite";
import { deletePreset, inSwitcher, isPreset, isWearing, Look, lookFor, onChange, presetCalled, presetNames, renamePreset, revert, setInSwitcher, setLook, summary } from "./store";

/** A list with more than this can be searched */
const FIRST = 8;

/** Look like a preset. How you look now is asked about when it would be lost */
function wear(me: string, name: string) {
    const now = lookFor(me);
    const put = () => setLook(me, presetCalled(name)!);
    if (!now || isPreset(now)) return put();

    askFirst({ title: `Wear ${name}?`, text: "How you look now is not saved as a preset, so it will be lost.", confirm: "Wear", run: put });
}

/** The name of one, being changed */
function Rename({ name, onDone }: { name: string; onDone(): void; }) {
    const [typed, setTyped] = useState(name);
    const save = () => renamePreset(name, typed) === "taken" ? say("Another preset has that name", "critical") : onDone();

    return (
        <Line>
            <div className={cl("grow")}>
                <TextInput
                    autoFocus
                    aria-label="Preset name"
                    fullWidth
                    maxLength={40}
                    value={typed}
                    onChange={setTyped}
                    onKeyDown={(event: any) => {
                        if (event.key === "Enter") save();
                        if (event.key !== "Escape") return;
                        // Closes this, not the window it is in
                        event.stopPropagation();
                        onDone();
                    }}
                />
            </div>
            <Button text="Save" size="md" onClick={save} />
        </Line>
    );
}

/** Every preset. In the window of a profile one is put into that, and in a list you wear it */
export function PresetRows({ use }: { use?(look: Look): void; }) {
    useRedraw(onChange);
    const [query, setQuery] = useState("");
    const [renamed, setRenamed] = useState("");

    const me = myId();
    const names = presetNames();
    const isLong = names.length > FIRST;
    const shown = isLong ? names.filter(name => name.toLowerCase().includes(query.trim().toLowerCase())) : names;

    const openMenu = (event: MouseEvent, name: string) => ContextMenuApi.openContextMenu(event, () => (
        <Menu.Menu navId="vc-cip-preset" aria-label={name} onClose={ContextMenuApi.closeContextMenu}>
            <Menu.MenuItem id="rename" label="Rename" action={() => setRenamed(name)} />
            <Menu.MenuCheckboxItem id="switcher" label="Show in Switch Accounts" checked={inSwitcher(name)} action={() => setInSwitcher(name, !inSwitcher(name))} />
            <Menu.MenuItem
                id="delete"
                label="Delete"
                color="danger"
                action={() => askFirst({ title: `Delete ${name}?`, text: "This cannot be undone.", confirm: "Delete", run: () => void deletePreset(name) })}
            />
        </Menu.Menu>
    ));

    if (!names.length && !use) return null;

    return (
        <Section title={names.length ? plural(names.length, "preset") : "No presets"}>
            {isLong && <SearchField size="sm" value={query} onChange={setQuery} />}
            {!!names.length && !shown.length && <Hint>No results</Hint>}
            {!!shown.length && (
                <Cards first={FIRST}>
                    {shown.map(name => {
                        if (name === renamed) return <Rename key={name} name={name} onDone={() => setRenamed("")} />;

                        const look = presetCalled(name)!;
                        const isWorn = !use && !!me && isWearing(me, name);
                        return (
                            <div key={name} onContextMenu={event => openMenu(event, name)}>
                                <Card name={name} detail={summary(look)} image={pictureUrl(look.avatar)} icon={PersonIcon}>
                                    {use && <Button text="Use" onClick={() => use(look)} />}
                                    {!use && me && (isWorn
                                        ? <Button text="Take Off" onClick={() => revert(me)} />
                                        : <Button text="Wear" onClick={() => wear(me, name)} />)}
                                    <IconButton icon={MoreIcon} label="More" onClick={event => openMenu(event, name)} />
                                </Card>
                            </div>
                        );
                    })}
                </Cards>
            )}
        </Section>
    );
}
