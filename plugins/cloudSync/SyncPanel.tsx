/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { Settings } from "@api/Settings";
import { Logger } from "@utils/Logger";
import { relaunch } from "@utils/native";
import { chooseFile, saveFile } from "@utils/web";
import { React, showToast } from "@webpack/common";

import { askFirst } from "../_shared/ask";
import { CheckIcon, CloudDownIcon, CloudUpIcon, CopyIcon, EyeIcon, EyeOffIcon, IconComponent, LinkIcon, RefreshIcon } from "../_shared/icons";
import { hidesButtons } from "../_shared/share";
import { IconButton, Panel } from "../_shared/ui";
import { makeFile, useFile } from "./file";
import { Last, PARTS, settings } from "./settings";
import { codeOf, isCode, makeCode } from "./shelf";
import { cl } from "./styles";
import { bringDown, sendUp, syncNow } from "./sync";

const logger = new Logger("CloudSync");

/** "just now", "5 minutes ago", and after a day the date - how long since a sync */
function ago(at: number) {
    const minutes = Math.floor((Date.now() - at) / 60_000);
    if (minutes < 1) return "just now";
    if (minutes < 60) return `${minutes} minute${minutes === 1 ? "" : "s"} ago`;

    const hours = Math.floor(minutes / 60);
    if (hours < 24) return `${hours} hour${hours === 1 ? "" : "s"} ago`;

    return new Date(at).toLocaleDateString();
}

const lastLine = (last: Last | null, never: string) =>
    last ? `Last synced ${ago(last.at)}` : never;

/** What was left out of a sync, said after it: nothing, when nothing was */
const skippedLine = (skipped: string[]) =>
    skipped.length ? ` Skipped ${skipped.join(", ")}: "Keep after restart" is off.` : "";

/** One of the two directions, as a card you press */
function Way({ icon: Icon, name, detail, main, disabled, onClick }: {
    icon: IconComponent;
    name: string;
    detail: string;
    /** the one to reach for */
    main?: boolean;
    disabled: boolean;
    onClick(): void;
}) {
    return (
        <button type="button" className={cl("way", main ? "way-main" : "")} disabled={disabled} onClick={onClick}>
            <div className={cl("tile")}>
                <Icon height={20} width={20} />
            </div>
            <div className={cl("way-text")}>
                <div className={cl("way-name")}>{name}</div>
                <div className={cl("way-detail")}>{detail}</div>
            </div>
        </button>
    );
}

/** What Upload and Download each throw away, said before they do */
const REPLACES = {
    up: {
        title: "Replace what is in the cloud?",
        text: "The cloud will match this computer, for everything picked under What to sync. Changes from your phone that are not on this computer are lost. To keep both, use Sync.",
        confirm: "Upload"
    },
    down: {
        title: "Replace what is on this computer?",
        text: "This computer will match the cloud, for everything picked under What to sync. Changes made here that are not in the cloud are lost. To keep both, use Sync.",
        confirm: "Download"
    }
};

/**
 * The code, Sync, and the one line that says what happened.
 *
 * Sync keeps what changed on both sides, so it is the one to reach for. Upload and Download
 * each throw one side away, so they are folded away and ask first. None of it happens on its own. Syncing in the background means the moment you hide something on one device
 * it is decided for the other, and a mistake spreads before you have noticed it. A button
 * pressed is a decision.
 */
export function SyncPanel() {
    const { link, lastSync, lastUp, lastDown } = settings.use(["link", "lastSync", "lastUp", "lastDown"]);

    const [busy, setBusy] = React.useState<"" | "sync" | "up" | "down">("");
    const [said, setSaid] = React.useState<{ text: string; kind: "good" | "bad"; } | null>(null);

    const held = codeOf(link ?? "");
    const ready = isCode(held);
    const bad = !!held && !ready;

    const run = async (which: "sync" | "up" | "down") => {
        setBusy(which);
        setSaid(null);

        try {
            if (which === "sync") {
                const { synced, skipped } = await syncNow();
                settings.store.lastSync = { at: Date.now(), what: synced };

                const text = (synced.length ? "Synced: " + synced.join(", ") + "." : "Nothing to sync yet.") + skippedLine(skipped);
                setSaid({ text, kind: "good" });
                showToast({ text: "Synced", variant: "success" });
            } else if (which === "up") {
                const { sent, skipped } = await sendUp();
                settings.store.lastUp = { at: Date.now(), what: sent };

                const text = (sent.length ? "Uploaded: " + sent.join(", ") + "." : "Nothing to upload yet.") + skippedLine(skipped);
                setSaid({ text, kind: "good" });
                showToast({ text: "Uploaded", variant: "success" });
            } else {
                const { applied, skipped } = await bringDown();
                settings.store.lastDown = { at: Date.now(), what: applied };

                const text = (applied.length ? "Downloaded: " + applied.join(", ") + "." : "The cloud has nothing on this code yet.") + skippedLine(skipped);
                setSaid({ text, kind: "good" });
                showToast({ text: "Downloaded", variant: "success" });
            }
        } catch (e) {
            const why = e instanceof Error ? e.message : String(e);
            setSaid({ text: why, kind: "bad" });
            showToast({ text: why, variant: "critical" });
            logger.error("Sync failed", e);
        } finally {
            setBusy("");
        }
    };

    // The only way back to what is in the cloud is the code, and the phone still has the old
    // one, so a code that works is not swapped for another without being asked about.
    const newCode = () => {
        const make = () => {
            settings.store.link = makeCode();
            setSaid({ text: "New code made. Put the same code into Sync on your phone.", kind: "good" });
        };

        if (!ready) return make();

        askFirst({
            title: "Make a new code?",
            text: "This computer and your phone stop syncing until your phone has the new code too. What is in the cloud stays under the old code, so copy that first if you may want it.",
            confirm: "Make a New Code",
            run: make
        });
    };

    const [more, setMore] = React.useState(false);
    const replace = (which: "up" | "down") => askFirst({
        ...REPLACES[which],
        run: () => void run(which)
    });

    // The code works like a password, so it is dots until asked for - and stays dots while the
    // screen is shared, whatever was asked.
    const [shown, setShown] = React.useState(false);
    const shared = hidesButtons();
    const visible = shown && !shared;

    const copy = async () => {
        try {
            await navigator.clipboard.writeText(held);
            showToast({ text: "Code copied", variant: "success" });
        } catch {
            showToast({ text: "Could not copy. Select the code and copy it yourself.", variant: "critical" });
        }
    };

    return (
        <Panel>
            <div className={cl("link")}>
                <div className={cl("link-head")}>
                    <div className={cl("tile")}>
                        <LinkIcon height={20} width={20} />
                    </div>
                    <div className={cl("row-text")}>
                        <div className={cl("row-name")}>Sync code</div>
                        <div className={cl("row-detail")}>
                            {ready ? "Use the same code on your phone. Keep it private, like a password." : "Make a code here, or paste the one from your phone."}
                        </div>
                    </div>
                    <div className={cl("state", ready ? "state-on" : "")}>
                        {ready && <CheckIcon height={12} width={12} />}
                        {ready ? "Linked" : bad ? (held.length < 16 ? "Too short" : "Not a valid code") : "No code"}
                    </div>
                </div>

                <div className={cl("code-field")}>
                    <input
                        type={visible || !held ? "text" : "password"}
                        spellCheck={false}
                        aria-label="Sync code"
                        className={cl("code-input", bad ? "code-input-bad" : "")}
                        value={held}
                        placeholder="Paste your code"
                        onChange={e => {
                            // a whole link pasted from an older version becomes its code
                            settings.store.link = codeOf(e.currentTarget.value);
                            setSaid(null);
                        }}
                    />
                    {!!held && (
                        <IconButton icon={visible ? EyeOffIcon : EyeIcon} variant="secondary" disabled={shared} onClick={() => setShown(v => !v)}>
                            {visible ? "Hide" : "Show"}
                        </IconButton>
                    )}
                    <IconButton icon={CopyIcon} variant="secondary" disabled={!held || !!busy} onClick={copy}>
                        Copy
                    </IconButton>
                    <IconButton
                        icon={RefreshIcon}
                        variant={held ? "secondary" : "primary"}
                        disabled={!!busy}
                        onClick={newCode}
                    >
                        {held ? "New Code" : "Make a Code"}
                    </IconButton>
                </div>
            </div>

            <div className={cl("main-way")}>
                <Way
                    main
                    icon={RefreshIcon}
                    name={busy === "sync" ? "Syncing..." : "Sync"}
                    detail={ready ? lastLine(lastSync, "Keeps what changed on both") : "Needs a code first"}
                    disabled={!ready || !!busy}
                    onClick={() => run("sync")}
                />
            </div>

            {said && <div className={cl("said", "said-" + said.kind)}>{said.text}</div>}

            <div className={cl("group-title")}>What to sync</div>
            <WhatToSync />

            <button type="button" className={cl("show-all")} aria-expanded={more} onClick={() => setMore(open => !open)}>
                {more ? "Hide Upload and Download" : "Replace everything instead"}
            </button>
            {more && (
                <div className={cl("ways")}>
                    <Way
                        icon={CloudUpIcon}
                        name={busy === "up" ? "Uploading..." : "Upload"}
                        detail={ready ? lastLine(lastUp, "Replace what is in the cloud") : "Needs a code first"}
                        disabled={!ready || !!busy}
                        onClick={() => replace("up")}
                    />
                    <Way
                        icon={CloudDownIcon}
                        name={busy === "down" ? "Downloading..." : "Download"}
                        detail={ready ? lastLine(lastDown, "Replace what is here") : "Needs a code first"}
                        disabled={!ready || !!busy}
                        onClick={() => replace("down")}
                    />
                </div>
            )}

            <div className={cl("group-title")}>Move to another Discord or computer</div>
            <FileButtons />
        </Panel>
    );
}

/** Everything, with pictures and settings, to a file and back. Needs no code */
function FileButtons() {
    const [busy, setBusy] = React.useState(false);

    const run = async (what: () => Promise<void>) => {
        setBusy(true);
        try {
            await what();
        } catch (e) {
            logger.error("The file did not work", e);
            showToast({ text: e instanceof Error ? e.message : String(e), variant: "critical" });
        } finally {
            setBusy(false);
        }
    };

    const save = () => run(async () => {
        const name = "custom-plugins.json";
        const text = await makeFile();

        if (IS_DISCORD_DESKTOP) await DiscordNative.fileManager.saveWithDialog(new TextEncoder().encode(text), name);
        else saveFile(new File([text], name, { type: "application/json" }));
    });

    const load = async () => {
        const file = await chooseFile("application/json,.json");
        if (!file) return;

        askFirst({
            title: "Use everything in this file?",
            text: "Your Vencord settings, Quick CSS and the lists in these plugins are replaced by what is in the file. Your sync code stays. Discord then restarts. Settings can hold things like API keys, and plugins will use them, so only load a file of your own.",
            confirm: "Load and Restart",
            run: () => void run(async () => {
                await useFile(await file.text());
                relaunch();
            })
        });
    };

    return (
        <>
            <div className={cl("file-note")}>
                Includes your Vencord settings, profile presets, pictures and bookmarks. It can include private things, like API keys, so do not share it.
            </div>
            <div className={cl("code-field")}>
                <IconButton icon={CloudDownIcon} variant="secondary" disabled={busy} onClick={save}>Save to File</IconButton>
                <IconButton icon={CloudUpIcon} variant="secondary" disabled={busy} onClick={load}>Load from File</IconButton>
            </div>
        </>
    );
}

/** Which plugins' data is sent and replaced - ticked ones only, and only plugins that are on */
function WhatToSync() {
    const values = settings.use(PARTS.map(part => part.key) as any) as unknown as Record<string, boolean | undefined>;

    return (
        <div className={cl("menu-chips")} role="group" aria-label="What to sync">
            {PARTS.filter(part => Settings.plugins[part.plugin]?.enabled).map(part => {
                const on = values[part.key] !== false;
                return (
                    <button
                        key={part.key}
                        type="button"
                        className={cl("menu-chip", on ? "menu-chip-on" : "")}
                        aria-pressed={on}
                        onClick={() => void ((settings.store as any)[part.key] = !on)}
                    >
                        {on && <CheckIcon height={14} width={14} />}
                        <span>{part.label}</span>
                    </button>
                );
            })}
        </div>
    );
}
