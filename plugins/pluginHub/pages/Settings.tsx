/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { wrapTab } from "@components/settings/tabs/BaseTab";
import { React } from "@webpack/common";

import { askFirst } from "../../_shared/ask";
import type { When } from "../../_shared/choices";
import { ChatIcon, MenuIcon, RefreshIcon, TrashIcon, UndoIcon } from "../../_shared/icons";
import { Module, Modules, Segments } from "../../_shared/Module";
import { Button, Switch } from "../../_shared/native";
import { say } from "../../_shared/say";
import { Group } from "../../_shared/ui";
import { deleteAllData } from "../data";
import { resetOn } from "../hub";
import { isProtecting } from "../protect";
import { settings } from "../settings";
import { Page, useUpdate } from "./parts";

const WHEN: [value: When, label: string][] = [["always", "Always"], ["ctrl", "Holding Ctrl"], ["never", "Never"]];

/** Everything chosen on these pages as it is on a new install. What the plugins saved stays */
function reset() {
    const { store, def } = settings;
    for (const [name, option] of Object.entries<any>(def)) if ("default" in option && name !== "off") (store as any)[name] = structuredClone(option.default);

    const failed = resetOn();
    if (failed.length) say(`Could not switch ${failed.join(", ")}`, "critical");
}

function Settings() {
    const update = useUpdate();
    const { menuButtons, hoverButtons, undo } = settings.use(["menuButtons", "hoverButtons", "undo"]);
    const { store } = settings;
    const undoId = React.useId();

    return (
        <Page>
            <Group title="Buttons">
                <Modules>
                    <Module icon={<MenuIcon />} name="Right-click options" detail="In Discord's menus">
                        <Segments label="Right-click options" options={WHEN} value={menuButtons} onChange={when => void (store.menuButtons = when)} />
                    </Module>
                    <Module icon={<ChatIcon />} name="Message buttons" detail="Above a message">
                        <Segments label="Message buttons" options={WHEN} value={hoverButtons} onChange={when => void (store.hoverButtons = when)} />
                    </Module>
                    <Module icon={<UndoIcon />} name="Undo" nameId={undoId} detail="Ctrl+Z takes back your last hide or fake">
                        <Switch labelledBy={undoId} checked={undo} onChange={on => void (store.undo = on)} />
                    </Module>
                </Modules>
            </Group>

            <Group title="Reset">
                <Modules>
                    <Module icon={<RefreshIcon />} name="Reset settings" detail="Keeps what you hid, changed and faked">
                        <Button
                            text="Reset"
                            // The Fake plugins going off would show what they cover
                            disabled={isProtecting()}
                            onClick={() => askFirst({
                                title: "Reset settings?",
                                text: "The Fake plugins turn off and the others turn on. What you hid, changed and faked is kept.",
                                confirm: "Reset",
                                run() {
                                    // A share can have started since
                                    if (!isProtecting()) reset();
                                    update();
                                }
                            })}
                        />
                    </Module>
                    <Module icon={<TrashIcon />} name="Delete all data" detail="Everything these plugins saved, except your sync code">
                        <Button
                            text="Delete"
                            variant="critical-secondary"
                            onClick={() => askFirst({
                                title: "Delete all data?",
                                text: "Everything you hid, changed, faked and bookmarked is gone for good. Discord reloads.",
                                confirm: "Delete",
                                run: () => void deleteAllData()
                            })}
                        />
                    </Module>
                </Modules>
            </Group>
        </Page>
    );
}

export const SettingsPage = wrapTab(Settings, "Settings");
