/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { ContextMenuApi, Menu, showToast, TextInput, useEffect, useRef, UserStore, useState } from "@webpack/common";
import type { MouseEvent } from "react";

import { askFirst } from "../_shared/ask";
import { CheckIcon, PersonIcon, UndoIcon } from "../_shared/icons";
import { IconButton } from "../_shared/ui";
import { pictureUrl } from "./rewrite";
import { deletePreset, inSwitcher, isPreset, isWearing, Look, lookFor, onChange, presetCalled, presetNames, renamePreset, revert, savePreset, setInSwitcher, setLook, summary } from "./store";
import { cl } from "./styles";

/** Enough presets that finding one by eye takes a while */
const SEARCH_FROM = 6;

const plainAvatar = (name: string) => `https://cdn.discordapp.com/embed/avatars/${name.length % 6}.png`;

/**
 * Wear a preset. A look you made and never saved would be gone for good, so that is asked
 * about; one that is also a preset is only a click away, and is simply swapped.
 */
function wear(me: string, name: string) {
    const put = () => {
        const look = presetCalled(name);
        if (!look) return;

        setLook(me, { ...look });
        showToast({ text: `You now look like ${name}`, variant: "success" });
    };

    const now = lookFor(me);
    if (!now || isPreset(now)) return put();

    askFirst({
        title: "Replace how you look now?",
        text: "Your look is not saved as a preset, so it would be lost. To keep it, inspect your profile and use Save changes in Presets first.",
        confirm: "Replace",
        run: put
    });
}

function takeOff(me: string) {
    revert(me);
    showToast({ text: "You look like yourself again", variant: "success" });
}

/** The name, being changed: Enter or clicking away keeps it, Escape does not */
function NameBox({ name, close }: { name: string; close(): void; }) {
    const [text, setText] = useState(name);

    // Taking the box away can count as clicking away from it, which would keep a name that
    // Escape had just thrown out
    const over = useRef(false);
    const finish = (keep: boolean) => {
        if (over.current) return;
        over.current = true;

        if (keep && renamePreset(name, text) === "taken") showToast({ text: "Another preset has that name", variant: "critical" });
        close();
    };

    return (
        <TextInput
            autoFocus
            value={text}
            maxLength={40}
            aria-label={`New name for ${name}`}
            onChange={setText}
            onBlur={() => finish(true)}
            onKeyDown={(event: any) => {
                if (event.key !== "Enter" && event.key !== "Escape") return;

                // Escape is for this box, not for the window it is in
                event.preventDefault();
                event.stopPropagation();

                finish(event.key === "Enter");
            }}
        />
    );
}

/**
 * Every preset, the same wherever it is listed.
 *
 * What is done most has a button. The rest is in the menu Discord would put it in: behind
 * the three dots, or a right click.
 */
export function PresetRows({ use, changes }: {
    /** put a preset into the profile being edited, where there is one */
    use?(look: Look): void;
    /** what was changed on that profile, for putting into a preset */
    changes?: Look;
}) {
    const [, redraw] = useState(0);
    const [query, setQuery] = useState("");
    const [renaming, setRenaming] = useState<string | null>(null);
    useEffect(() => onChange(() => redraw(n => n + 1)), []);

    const me = UserStore.getCurrentUser()?.id;
    const names = presetNames();
    const wanted = query.trim().toLowerCase();
    const shown = names.length >= SEARCH_FROM && wanted ? names.filter(name => name.toLowerCase().includes(wanted)) : names;

    const openMenu = (event: MouseEvent, name: string) => {
        event.preventDefault();
        event.stopPropagation();

        ContextMenuApi.openContextMenu(event, () => (
            <Menu.Menu navId="vc-cip-preset" aria-label={name} onClose={ContextMenuApi.closeContextMenu}>
                <Menu.MenuItem id="rename" label="Rename" action={() => setRenaming(name)} />
                {changes && Object.keys(changes).length > 0 && (
                    <Menu.MenuItem
                        id="replace"
                        label="Replace With These Changes"
                        action={() => askFirst({
                            title: `Replace ${name}?`,
                            text: "It becomes only what you changed on this profile. What is in it now is lost.",
                            confirm: "Replace",
                            run: () => {
                                savePreset(name, changes);
                                showToast({ text: `Saved ${name}`, variant: "success" });
                            }
                        })}
                    />
                )}
                <Menu.MenuItem
                    id="switcher"
                    label={inSwitcher(name) ? "Remove From Switch Accounts" : "Add to Switch Accounts"}
                    action={() => setInSwitcher(name, !inSwitcher(name))}
                />
                <Menu.MenuSeparator />
                <Menu.MenuItem
                    id="delete"
                    label="Delete"
                    color="danger"
                    action={() => askFirst({
                        title: `Delete ${name}?`,
                        text: "The preset is gone for good. Anybody who looks like it now stays that way.",
                        confirm: "Delete",
                        run: () => void deletePreset(name)
                    })}
                />
            </Menu.Menu>
        ));
    };

    return (
        <div className={cl("rows")}>
            {names.length >= SEARCH_FROM && <TextInput value={query} placeholder="Search presets" aria-label="Search presets" onChange={setQuery} />}
            {!shown.length && <div className={cl("empty-line")}>{names.length ? "No presets match" : "No presets yet"}</div>}
            {shown.map(name => {
                const preset = presetCalled(name)!;
                const worn = !!me && isWearing(me, name);

                return (
                    <div key={name} className={cl("item")} onContextMenu={event => openMenu(event, name)}>
                        <img className={cl("face")} alt="" src={pictureUrl(preset.avatar) ?? plainAvatar(name)} />
                        <div className={cl("item-text")}>
                            {renaming === name
                                ? <NameBox name={name} close={() => setRenaming(null)} />
                                : (
                                    <span className={cl("item-name")}>
                                        {name}
                                        {worn && <span className={cl("worn")}>Wearing</span>}
                                    </span>
                                )}
                            <span className={cl("item-detail")}>{summary(preset)}</span>
                        </div>
                        <div className={cl("item-actions")}>
                            {use && <IconButton icon={CheckIcon} variant="secondary" onClick={() => use({ ...preset })}>Use</IconButton>}
                            {me && (worn
                                ? <IconButton icon={UndoIcon} variant="secondary" onClick={() => takeOff(me)}>Take Off</IconButton>
                                : <IconButton icon={PersonIcon} variant="secondary" onClick={() => wear(me, name)}>Wear</IconButton>)}
                            <button
                                type="button"
                                className={cl("icon-button")}
                                aria-label={`More options for ${name}`}
                                aria-haspopup="menu"
                                title="More"
                                onClick={event => openMenu(event, name)}
                            >
                                <svg aria-hidden viewBox="0 0 24 24" height={20} width={20}>
                                    <path fill="currentColor" d="M6 10a2 2 0 1 0 0 4 2 2 0 0 0 0-4zm6 0a2 2 0 1 0 0 4 2 2 0 0 0 0-4zm6 0a2 2 0 1 0 0 4 2 2 0 0 0 0-4z" />
                                </svg>
                            </button>
                        </div>
                    </div>
                );
            })}
        </div>
    );
}
