/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import "./styles.css";

import { classNameFactory } from "@api/Styles";
import { copyWithToast } from "@utils/discord";
import { Logger } from "@utils/Logger";
import { relaunch } from "@utils/native";
import { chooseFile, saveFile } from "@utils/web";
import { TextInput, useState } from "@webpack/common";

import { Art } from "../_shared/art";
import { askFirst } from "../_shared/ask";
import { Button, Field, ManyChips } from "../_shared/native";
import { say } from "../_shared/say";
import { hidesButtons, onShare } from "../_shared/share";
import { shortTime } from "../_shared/time";
import { Group, Groups, Line, useRedraw } from "../_shared/ui";
import { ADAPTERS, partOf } from "./adapters";
import { makeFile, useFile } from "./file";
import { isPluginEnabled, settings } from "./settings";
import { codeOf, isCode, makeCode } from "./shelf";
import { bringDown, sendUp, syncNow } from "./sync";

const cl = classNameFactory("vc-ccs-");
const logger = new Logger("CloudSync");

/** Do something, and say so when it does not work */
const attempt = (run: () => Promise<void>) => run().catch(e => {
    logger.error("That did not work", e);
    say(e instanceof Error ? e.message : String(e), "critical");
});

/** Something to do, by the button at the end of the line */
function Action({ label, description, text, ask, run, ...button }: {
    label: string;
    description?: string;
    /** What the button says */
    text: string;
    /** What is lost by it, asked about first */
    ask?: string;
    variant?: "primary";
    size?: "md";
    disabled?: boolean;
    run(): Promise<void>;
}) {
    const [busy, setBusy] = useState(false);
    const start = () => {
        setBusy(true);
        void attempt(run).then(() => setBusy(false));
    };

    return (
        <Field label={label} description={description} layout="horizontal">
            <Button {...button} text={text} loading={busy} onClick={ask ? () => askFirst({ title: `${text}?`, text: ask, confirm: text, run: start }) : start} />
        </Field>
    );
}

/** What this PC and your phone have in common. Whoever has it can read all of it, so it is dots until you ask, and always on a shared screen */
function SyncCode({ code }: { code: string; }) {
    const isReady = isCode(code);
    const make = () => void (settings.store.link = makeCode());

    return (
        <Field label="Sync code" description={isReady ? "Use the same code on your phone" : "Make a code, or paste the one from your phone"}>
            <Line>
                <TextInput
                    type="password"
                    revealable={!hidesButtons()}
                    aria-label="Sync code"
                    autoComplete="off"
                    fullWidth
                    value={code}
                    // One from an older version is a whole link
                    onChange={(text: string) => void (settings.store.link = codeOf(text))}
                    error={code && !isReady ? "This is not a sync code" : undefined}
                />
                {isReady && <Button text="Copy" size="md" onClick={() => void copyWithToast(code, "Copied")} />}
                {isReady
                    // Your phone still has the old one, and only that opens what is in the cloud
                    ? <Button text="New Code" size="md" onClick={() => askFirst({ title: "New Code?", text: "Your phone stops syncing until it has the new one too. What is in the cloud stays under the old one.", confirm: "New Code", run: make })} />
                    : <Button text="Make a Code" size="md" variant="primary" onClick={make} />}
            </Line>
        </Field>
    );
}

/** What is synced, of the plugins that are there */
function WhatToSync() {
    const here = ADAPTERS.filter(({ plugin }) => isPluginEnabled(plugin));
    const { store } = settings;
    settings.use();

    return (
        <ManyChips
            label="What to sync"
            items={here.map(adapter => ({ id: partOf(adapter), label: adapter.label }))}
            picked={here.map(partOf).filter(part => store[part])}
            onPick={picked => here.map(partOf).forEach(part => void (store[part] = picked.includes(part)))}
        />
    );
}

async function save() {
    const name = "custom-plugins.json";
    const text = await makeFile();

    if (IS_DISCORD_DESKTOP) await DiscordNative.fileManager.saveWithDialog(new TextEncoder().encode(text), name);
    else saveFile(new File([text], name, { type: "application/json" }));
}

async function load() {
    const file = await chooseFile("application/json,.json");
    if (!file) return;

    askFirst({
        title: `Load ${file.name}?`,
        // Settings can hold keys to other services, and plugins would use the ones in the file
        text: "Your Vencord settings, Quick CSS and everything these plugins saved are replaced. Discord then restarts. Only load a file of your own.",
        confirm: "Load",
        run: () => void attempt(async () => {
            await useFile(await file.text());
            relaunch();
        })
    });
}

/**
 * The Sync page. Nothing on it happens by itself: something you hide by mistake would be hidden on
 * your phone as well before you noticed.
 */
export function SyncPanel() {
    const { link: code, lastSync } = settings.use(["link", "lastSync"]);
    useRedraw(onShare);

    const carry = (what: () => Promise<string[]>, done?: string) => async () => {
        const names = await what();
        if (names.length) settings.store.lastSync = { at: Date.now() };
        if (done || !names.length) say(names.length ? done! : "There is nothing to sync yet");
    };
    const disabled = !isCode(code);

    return (
        <Groups>
            <Group>
                <div className={cl("hero")}>
                    <Art of="CloudSync" className={cl("art")} />
                    <div className={cl("now")}>
                        <Action
                            label={lastSync ? `Synced ${shortTime(lastSync.at)}` : "Not synced yet"}
                            description={disabled ? "Needs a sync code" : "This PC and your phone"}
                            text="Sync Now"
                            size="md"
                            variant="primary"
                            disabled={disabled}
                            run={carry(syncNow)}
                        />
                    </div>
                </div>
                <SyncCode code={code} />
            </Group>
            <Group title="What to sync"><WhatToSync /></Group>
            <Group title="Upload and download">
                <Action
                    label="Upload"
                    description="Replaces what is in the cloud"
                    text="Upload"
                    ask="What is in the cloud is replaced by what is on this PC. Changes only made on your phone are lost."
                    disabled={disabled}
                    run={carry(sendUp, "Uploaded")}
                />
                <Action
                    label="Download"
                    description="Replaces what is on this PC"
                    text="Download"
                    ask="What is on this PC is replaced by what is in the cloud. Changes only made here are lost."
                    disabled={disabled}
                    run={carry(bringDown, "Downloaded")}
                />
            </Group>
            <Group title="File">
                <Action label="Save to a file" description="With your Vencord settings, so keep it private" text="Save" run={save} />
                <Field label="Load from a file" description="Replaces what is on this PC and restarts Discord" layout="horizontal">
                    <Button text="Load" onClick={() => void attempt(load)} />
                </Field>
            </Group>
        </Groups>
    );
}
