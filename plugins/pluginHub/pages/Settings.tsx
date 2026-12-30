/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { wrapTab } from "@components/settings/tabs/BaseTab";
import { Tooltip } from "@webpack/common";

import { askFirst } from "../../_shared/ask";
import type { When } from "../../_shared/choices";
import { CheckIcon } from "../../_shared/icons";
import { Accent, ACCENTS } from "../../_shared/look";
import { Button, Field, SelectRow, SwitchRow } from "../../_shared/native";
import { say } from "../../_shared/say";
import { Group } from "../../_shared/ui";
import { deleteAllData } from "../data";
import { resetOn } from "../hub";
import { isProtecting } from "../protect";
import { settings } from "../settings";
import { cl, Page, useUpdate } from "./parts";

const WHEN: [value: When, label: string][] = [["always", "Always"], ["ctrl", "Holding Ctrl"], ["never", "Never"]];

/** Everything chosen on these pages as it is on a new install. What the plugins saved stays */
function reset() {
    const { store, def } = settings;
    for (const [name, option] of Object.entries<any>(def)) if ("default" in option && name !== "off") (store as any)[name] = structuredClone(option.default);

    const failed = resetOn();
    if (failed.length) say(`Could not switch ${failed.join(", ")}`, "critical");
}

/** The color of the switches and buttons */
function Accents() {
    const { accent } = settings.use(["accent"]);

    return (
        <div className={cl("accents")} role="group" aria-label="Color">
            {Object.entries(ACCENTS).map(([id, { name, color }]) => (
                <Tooltip key={id} text={name}>
                    {(props: any) => (
                        <button
                            {...props}
                            type="button"
                            aria-label={name}
                            aria-pressed={id === accent}
                            className={cl("accent")}
                            style={{ background: color }}
                            onClick={() => void (settings.store.accent = id as Accent)}
                        >
                            {id === accent && <CheckIcon size="sm" />}
                        </button>
                    )}
                </Tooltip>
            ))}
        </div>
    );
}

function Settings() {
    const update = useUpdate();
    const { menuButtons, hoverButtons, undo, shareProtection, streamerMode, hideNewWhileSharing, sharePlain } = settings.use();
    const { store } = settings;

    return (
        <Page>
            <Group title="General">
                <Field label="Color" description="Switches and buttons in Reqord Settings" layout="horizontal"><Accents /></Field>
                <SelectRow label="Right-click options" options={WHEN} value={menuButtons} onChange={when => void (store.menuButtons = when)} />
                <SelectRow label="Message buttons" description="Above a message" options={WHEN} value={hoverButtons} onChange={when => void (store.hoverButtons = when)} />
                <SwitchRow label="Undo" description="Ctrl+Z takes back your last hide or fake" checked={undo} onChange={on => void (store.undo = on)} />
            </Group>

            <Group title="Screen Share Protection">
                <SwitchRow
                    label="Include Streamer Mode"
                    description="Counts as sharing your screen"
                    checked={streamerMode}
                    disabled={!shareProtection}
                    onChange={on => void (store.streamerMode = on)}
                />
                <SwitchRow
                    label="Hide new DMs and friend requests"
                    description="Until you stop sharing"
                    checked={hideNewWhileSharing}
                    disabled={!shareProtection}
                    onChange={on => void (store.hideNewWhileSharing = on)}
                />
                <SwitchRow
                    label="Look like plain Discord"
                    description="Hides Vencord, these pages and your other plugins"
                    checked={sharePlain}
                    disabled={!shareProtection}
                    onChange={on => void (store.sharePlain = on)}
                />
            </Group>

            <Group title="Reset">
                <Field label="Reset settings" description="Keeps what you hid, changed and faked" layout="horizontal">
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
                </Field>
                <Field label="Delete all data" description="Everything these plugins saved, except your sync code" layout="horizontal">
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
                </Field>
            </Group>
        </Page>
    );
}

export const SettingsPage = wrapTab(Settings, "Settings");
