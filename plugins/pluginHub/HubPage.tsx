/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { Settings, useSettings } from "@api/Settings";
import { Button } from "@components/Button";
import { SettingsTab, wrapTab } from "@components/settings/tabs/BaseTab";
import { openPluginModal } from "@components/settings/tabs/plugins/PluginModal";
import { Switch } from "@components/Switch";
import { Logger } from "@utils/Logger";
import { moment, React } from "@webpack/common";

import { settings } from ".";
import { askFirst } from "./ask";
import { deleteAllData } from "./data";
import { applying, Entry, flipAll, installed, isEnabled, isOn, isView, needsRestart, pluginOf, problemOf, resetOn, SECTIONS, setOn, summaryOf, usable } from "./hub";
import { ChevronDownIcon, CursorIcon, EyeIcon, EyeOffIcon, GearIcon, IconComponent, MenuIcon, RefreshIcon, ScreenShareIcon, SyncIcon, TrashIcon, UndoIcon, WrenchIcon } from "./icons";
import { isProtecting, onProtectionChange, raisedForShare } from "./protect";
import { say } from "./say";
import { cl, IconButton } from "./ui";

const logger = new Logger("PluginHub");

/** Enabled in Vencord but waiting on a restart before it can do anything */
const isWaiting = (plugin: string) => !isOn(plugin) && isEnabled(plugin) && needsRestart(plugin);

/** Switch a plugin from this page, and say so when it could not be done there and then */
function flip(plugin: string, label: string, next: boolean, onChange: () => void) {
    const result = setOn(plugin, next);

    if (result === "failed") say(`Could not turn ${label} ${next ? "on" : "off"}`, "critical");
    if (result === "restart") say(`${label} turns on after a reload`, "default");

    onChange();
}

/**
 * A plugin as a tile, for the tiles layout: what it is doing right now on its face, its switch
 * in the corner, and a click anywhere else opens its settings.
 */
function PluginCard({ entry, onChange }: { entry: Entry; onChange(): void; }) {
    const { plugin, label, icon: Icon } = entry;
    const on = isEnabled(plugin) && isOn(plugin);
    const waiting = isWaiting(plugin);
    const problem = on ? problemOf(plugin) : "";
    const status = waiting ? "Turns on after a reload" : problem || (on ? summaryOf(entry) || "On" : "Off");
    const open = () => openPluginModal(pluginOf(plugin));

    return (
        <div
            className={cl("card", on || waiting ? "card-on" : "", problem ? "card-problem" : "")}
            role="button"
            tabIndex={0}
            aria-label={`${label} settings`}
            title={pluginOf(plugin)?.description ?? entry.about}
            onClick={open}
            onKeyDown={e => {
                if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) {
                    e.preventDefault();
                    open();
                }
            }}
        >
            <div className={cl("card-top")}>
                <Icon className={cl("card-icon")} height={22} width={22} />
                {/* the switch is its own control: flipping it should not open the settings too */}
                <div onClick={e => e.stopPropagation()} onKeyDown={e => e.stopPropagation()}>
                    <Switch checked={on || waiting} onChange={next => flip(plugin, label, next, onChange)} />
                </div>
            </div>
            <div className={cl("card-name")}>{label}</div>
            <div className={cl("card-status")} role={problem ? "alert" : undefined}>{status}</div>
        </div>
    );
}

/** Tiles or the classic list - the same page either way, only laid out differently */
function LayoutChoice() {
    const { layout } = settings.use(["layout"]);
    const current = layout === "list" ? "list" : "tiles";

    return (
        <div className={cl("choice")} role="radiogroup" aria-label="Layout">
            {(["tiles", "list"] as const).map(value => (
                <button
                    key={value}
                    type="button"
                    role="radio"
                    aria-checked={current === value}
                    className={cl("choice-option", current === value ? "choice-on" : "")}
                    onClick={() => void (settings.store.layout = value)}
                >
                    {value === "tiles" ? "Tiles" : "List"}
                </button>
            ))}
        </div>
    );
}

function PluginRow({ entry, onChange, sub }: { entry: Entry; onChange(): void; sub?: boolean; }) {
    const { plugin, label, icon: Icon } = entry;
    const enabled = isEnabled(plugin);
    const on = enabled && isOn(plugin);
    const waiting = isWaiting(plugin);
    const tag = on ? summaryOf(entry) : "";
    const problem = on ? problemOf(plugin) : "";

    return (
        <div className={sub ? cl("sub-row", on ? "" : "item-off") : cl("item", on ? "" : "item-off")}>
            {sub
                ? <Icon className={cl("sub-icon")} height={18} width={18} />
                : <div className={cl("tile")}><Icon height={20} width={20} /></div>}
            <div className={cl("item-text")}>
                <div className={cl(sub ? "sub-name" : "item-name")}>{label}</div>
                <div className={cl("item-detail", problem ? "item-problem" : "")} role={problem ? "alert" : undefined}>
                    {waiting ? "Turns on after a reload." : problem || (pluginOf(plugin)?.description ?? entry.about)}
                </div>
            </div>
            {tag && <span className={cl("tag")}>{tag}</span>}
            <Button
                className={cl("cog")}
                size="iconOnly"
                variant="none"
                aria-label={`${label} settings`}
                title={`${label} settings`}
                onClick={() => openPluginModal(pluginOf(plugin))}
            >
                <GearIcon height={20} width={20} />
            </Button>
            <Switch
                checked={on || waiting}
                onChange={next => flip(plugin, label, next, onChange)}
            />
        </div>
    );
}

/** Cloud Sync leaves out plugins whose "Keep after restart" is off, and says which */
const skippedNote = (skipped?: string[]) =>
    skipped?.length ? `. Skipped ${skipped.join(", ")}: "Keep after restart" is off` : "";

/**
 * Sync without going to find its settings - or, with no code yet, the way there. Only while
 * Cloud Sync is on: its own row is right above, with the switch.
 */
function SyncRow() {
    const sync = pluginOf("CloudSync");
    const [busy, setBusy] = React.useState(false);
    const { link, lastSync } = useSettings(["plugins.CloudSync.link", "plugins.CloudSync.lastSync"]).plugins.CloudSync ?? {};

    if (!sync?.started || !isEnabled("CloudSync")) return null;

    const run = async () => {
        setBusy(true);

        try {
            const { synced, skipped } = await sync.syncNow();
            Settings.plugins.CloudSync.lastSync = { at: Date.now(), what: synced };
            say((synced.length ? "Synced" : "Nothing to sync yet") + skippedNote(skipped), "success");
        } catch (e) {
            say(e instanceof Error ? e.message : String(e), "critical");
            logger.error("Sync failed", e);
        } finally {
            setBusy(false);
        }
    };

    return (
        <div className={cl("item")}>
            <div className={cl("tile")}><SyncIcon height={20} width={20} /></div>
            <div className={cl("item-text")}>
                <div className={cl("item-name")}>{link ? "Sync with your phone" : "Not set up yet"}</div>
                <div className={cl("item-detail")}>
                    {!link
                        ? "Make a private code, or paste the one from your phone."
                        : lastSync?.at ? `Last synced ${moment(lastSync.at).fromNow()}` : "Keeps what changed here and on your phone."}
                </div>
            </div>
            {link
                ? (
                    <IconButton icon={SyncIcon} variant="primary" disabled={busy} onClick={run}>
                        {busy ? "Syncing..." : "Sync"}
                    </IconButton>
                )
                : <Button size="small" variant="primary" onClick={() => openPluginModal(sync)}>Set Up</Button>}
        </div>
    );
}

/** One switch of Screen Share Protection's, as a quieter row under it */
/** When the plugins' buttons show - one choice for all of them, for menus and for the hover bar */
const BUTTON_CHOICES: { value: "always" | "ctrl" | "never"; label: string; }[] = [
    { value: "always", label: "Always" },
    { value: "ctrl", label: "Holding Ctrl" },
    { value: "never", label: "Never" },
];

function ButtonChoice({ setting, icon: Icon, name, detail }: { setting: "menuButtons" | "hoverButtons"; icon: IconComponent; name: string; detail: string; }) {
    const values = settings.use([setting]);
    const current = values[setting] ?? (setting === "menuButtons" ? "always" : "ctrl");

    return (
        <div className={cl("item")}>
            <div className={cl("tile")}><Icon height={20} width={20} /></div>
            <div className={cl("item-text")}>
                <div className={cl("item-name")}>{name}</div>
                <div className={cl("item-detail")}>{detail}</div>
            </div>
            <div className={cl("choice")} role="radiogroup" aria-label={name}>
                {BUTTON_CHOICES.map(choice => (
                    <button
                        key={choice.value}
                        type="button"
                        role="radio"
                        aria-checked={current === choice.value}
                        className={cl("choice-option", current === choice.value ? "choice-on" : "")}
                        onClick={() => void (settings.store[setting] = choice.value)}
                    >
                        {choice.label}
                    </button>
                ))}
            </div>
        </div>
    );
}

/**
 * The small fixes and extras, folded into one row like Screen Share Protection's choices.
 *
 * Each is switched on once and forgotten, so they do not each need a row in Tools - and a new
 * one joins them here rather than making the page longer.
 */
function Tweaks({ entries, onChange }: { entries: Entry[]; onChange(): void; }) {
    const [open, setOpen] = React.useState(false);
    const { undo } = settings.use(["undo"]);

    const on = entries.filter(entry => isEnabled(entry.plugin) && isOn(entry.plugin)).length + (undo !== false ? 1 : 0);
    const total = entries.length + 1;

    return (
        <>
            <div className={cl("item", open ? "item-open" : "")}>
                <div className={cl("tile")}><WrenchIcon height={20} width={20} /></div>
                <div className={cl("item-text")}>
                    <div className={cl("item-name")}>Tweaks</div>
                    <div className={cl("item-detail")}>Small fixes and extras, {on} of {total} on.</div>
                </div>
                <Button
                    className={cl("cog", open ? "cog-open" : "")}
                    size="iconOnly"
                    variant="none"
                    aria-expanded={open}
                    aria-label={open ? "Hide the tweaks" : "Show the tweaks"}
                    title={open ? "Hide the tweaks" : "Show the tweaks"}
                    onClick={() => setOpen(was => !was)}
                >
                    <ChevronDownIcon height={20} width={20} />
                </Button>
            </div>

            {open && (
                <div className={cl("sub")}>
                    {entries.map(entry => <PluginRow key={entry.plugin} entry={entry} onChange={onChange} sub />)}
                    <div className={cl("sub-row", undo !== false ? "" : "item-off")}>
                        <UndoIcon className={cl("sub-icon")} height={18} width={18} />
                        <div className={cl("item-text")}>
                            <div className={cl("sub-name")}>Undo</div>
                            <div className={cl("item-detail")}>Ctrl+Z undoes your last change.</div>
                        </div>
                        <Switch checked={undo !== false} onChange={next => void (settings.store.undo = next)} />
                    </div>
                </div>
            )}
        </>
    );
}

/** What Reset Choices puts back: every choice made on this page */
const CHOICES = [
    "shareProtection", "streamerMode", "shareHideNew", "shareHideMenus", "shareHidePage", "sharePlain",
    "shareRestore", "shareSkip", "menuButtons", "hoverButtons", "undo", "paused", "layout"
] as const;

/**
 * This page as it is on a new install. Nothing the plugins saved is touched. Not while the
 * screen is shared: the Fake plugins going off would show what they cover.
 */
function ResetChoices({ onChange }: { onChange(): void; }) {
    const reset = () => {
        for (const name of CHOICES) {
            const { default: start } = settings.def[name] as { default: any; };
            (settings.store as any)[name] = Array.isArray(start) ? [...start] : start;
        }

        const failed = resetOn();
        onChange();

        if (failed.length) say(`Could not switch ${failed.join(", ")}`, "critical");
        else say("Choices reset", "success");
    };

    return (
        <div className={cl("item")}>
            <div className={cl("tile")}><RefreshIcon height={20} width={20} /></div>
            <div className={cl("item-text")}>
                <div className={cl("item-name")}>Reset choices</div>
                <div className={cl("item-detail")}>
                    {isProtecting() ? "Not while you share your screen." : "Puts this page back to how it starts. Nothing you saved is lost."}
                </div>
            </div>
            <IconButton
                icon={RefreshIcon}
                variant="secondary"
                disabled={isProtecting()}
                onClick={() => askFirst({
                    title: "Reset your choices?",
                    text: "The Fake plugins turn off, the rest turn on, and the buttons and Screen Share Protection go back to how they start. What you have hidden, changed or faked is kept.",
                    confirm: "Reset",
                    // a share can begin while this is open
                    run: () => isProtecting() ? say("Not while you share your screen", "critical") : reset()
                })}
            >
                Reset
            </IconButton>
        </div>
    );
}

/** Everything saved on this computer, gone - asked about first */
function DeleteData() {
    return (
        <div className={cl("item")}>
            <div className={cl("tile")}><TrashIcon height={20} width={20} /></div>
            <div className={cl("item-text")}>
                <div className={cl("item-name")}>Delete all data</div>
                <div className={cl("item-detail")}>
                    Erases what these plugins saved, except your sync code.
                </div>
            </div>
            <IconButton
                icon={TrashIcon}
                variant="dangerSecondary"
                onClick={() => askFirst({
                    title: "Delete all data?",
                    text: "Everything these plugins saved is erased for good, and Discord reloads.",
                    confirm: "Delete Everything",
                    run: () => void deleteAllData()
                })}
            >
                Delete
            </IconButton>
        </div>
    );
}

function ShareSwitch({ name, label, detail }: { name: "streamerMode" | "shareHideNew" | "shareHideMenus" | "shareHidePage" | "sharePlain" | "shareRestore"; label: string; detail: string; }) {
    const value = settings.use([name])[name];

    return (
        <div className={cl("sub-row")}>
            <div className={cl("item-text")}>
                <div className={cl("sub-name")}>{label}</div>
                <div className={cl("item-detail")}>{detail}</div>
            </div>
            <Switch checked={value !== false} onChange={next => void (settings.store[name] = next)} />
        </div>
    );
}

/** What Screen Share Protection does, each part of it a choice */
function ShareOptions() {
    const { shareSkip } = settings.use(["shareSkip"]);
    const skip: string[] = shareSkip ?? [];
    const views = installed().filter(isView);

    const toggle = (plugin: string) => {
        settings.store.shareSkip = skip.includes(plugin) ? skip.filter(name => name !== plugin) : [...skip, plugin];
    };

    return (
        <div className={cl("sub")}>
            <div className={cl("sub-row", "sub-row-stack")}>
                <div className={cl("item-text")}>
                    <div className={cl("sub-name")}>Turn on while sharing</div>
                    <div className={cl("item-detail")}>Switched on while you share, even if they are off.</div>
                </div>
                <div className={cl("menu-chips")} role="group" aria-label="Turn on while sharing">
                    {views.map(({ plugin, label, icon: Icon }) => {
                        const picked = !skip.includes(plugin);

                        return (
                            <button
                                key={plugin}
                                type="button"
                                className={cl("menu-chip", picked ? "menu-chip-on" : "")}
                                aria-pressed={picked}
                                onClick={() => toggle(plugin)}
                            >
                                <Icon height={16} width={16} />
                                <span>{label}</span>
                            </button>
                        );
                    })}
                </div>
            </div>

            <ShareSwitch name="streamerMode" label="Also when Streamer Mode is on" detail="Counts Streamer Mode as sharing." />
            <ShareSwitch name="shareHideNew" label="Hide anything new" detail="Hides anything that arrives while you share." />
            <ShareSwitch name="shareHideMenus" label="Hide plugin buttons" detail="Ctrl still shows them." />
            <ShareSwitch name="shareHidePage" label="Hide this page" detail="Takes this page out of the sidebar." />
            <ShareSwitch name="sharePlain" label="Look like plain Discord" detail="Hides Vencord and every other plugin." />
            <ShareSwitch name="shareRestore" label="Switch back after" detail="Plugins switched on for the share go off again." />
        </div>
    );
}

function HubPage() {
    const [, redraw] = React.useState(0);
    // Screen Share Protection's own choices, folded away until asked for: they are set once,
    // and the page should open on what you came for
    const [shareOpen, setShareOpen] = React.useState(false);
    const update = () => redraw(n => n + 1);

    const { shareProtection, layout } = settings.use(["shareProtection", "layout"]);
    const tiles = layout !== "list";
    const protecting = isProtecting();

    // A share starting or ending switches plugins behind this page's back.
    React.useEffect(() => onProtectionChange(update), []);

    const all = installed();
    const views = usable().filter(isView);
    const live = applying().length;
    const waiting = views.some(entry => isWaiting(entry.plugin));

    return (
        <SettingsTab>
            <div className={cl("page")}>
                {/* where things stand, the one switch for all of it, and the protection you reach for before a call */}
                <section className={cl("section")}>
                    <div className={cl("heading-row")}>
                        <h2 className={cl("heading")}>Overview</h2>
                        <LayoutChoice />
                    </div>
                    <div className={cl("item")}>
                        <div className={cl("tile")}><EyeIcon height={20} width={20} /></div>
                        <div className={cl("item-text")}>
                            <div className={cl("item-name")}>
                                {!views.length
                                    ? "No plugins on"
                                    : live ? `${live} of ${views.length} plugins on` : "All plugins off"}
                            </div>
                            <div className={cl("item-detail")}>
                                {!views.length
                                    ? "Switch one on below."
                                    : live
                                        ? "Showing your changes."
                                        : "Showing the real Discord. Nothing is lost."}
                            </div>
                        </div>
                        <IconButton
                            icon={live ? EyeOffIcon : EyeIcon}
                            size="medium"
                            variant={live ? "primary" : "secondary"}
                            disabled={!views.length}
                            onClick={() => {
                                const result = flipAll(settings.store.paused ?? []);

                                // Not the ones a share switched on. You had those off, and Turn
                                // On should not be what turns them on for good.
                                const lent = raisedForShare();
                                settings.store.paused = result.remember.filter(name => !lent.includes(name));
                                update();

                                say(result.on
                                        ? `Plugins on${result.restart ? ", some after a reload" : ""}`
                                        : "Plugins off", "success");
                            }}
                        >
                            {live ? "Turn Off" : "Turn On"}
                        </IconButton>
                    </div>

                    {waiting && (
                        <div className={cl("item")}>
                            <div className={cl("tile")}><RefreshIcon height={20} width={20} /></div>
                            <div className={cl("item-text")}>
                                <div className={cl("item-name")}>Reload needed</div>
                                <div className={cl("item-detail")}>A plugin you switched on starts after a reload.</div>
                            </div>
                            <IconButton icon={RefreshIcon} variant="secondary" onClick={() => location.reload()}>Reload Now</IconButton>
                        </div>
                    )}

                    <div className={cl("item", shareProtection !== false && shareOpen ? "item-open" : "")}>
                        <div className={cl("tile")}><ScreenShareIcon height={20} width={20} /></div>
                        <div className={cl("item-text")}>
                            <div className={cl("item-name")}>Screen Share Protection</div>
                            <div className={cl("item-detail")}>
                                {protecting
                                    ? "On now, while you share."
                                    : "Keeps Inspect and Hide on while you share."}
                            </div>
                        </div>
                        {shareProtection !== false && (
                            <Button
                                className={cl("cog", shareOpen ? "cog-open" : "")}
                                size="iconOnly"
                                variant="none"
                                aria-expanded={shareOpen}
                                aria-label={shareOpen ? "Hide the options" : "Show the options"}
                                title={shareOpen ? "Hide the options" : "Show the options"}
                                onClick={() => setShareOpen(open => !open)}
                            >
                                <ChevronDownIcon height={20} width={20} />
                            </Button>
                        )}
                        <Switch checked={shareProtection !== false} onChange={next => void (settings.store.shareProtection = next)} />
                    </div>

                    {shareProtection !== false && shareOpen && <ShareOptions />}
                </section>

                {SECTIONS.map(({ id, title }) => {
                    const rows = all.filter(entry => entry.section === id && !entry.tweak);
                    const tweaks = all.filter(entry => entry.section === id && entry.tweak);
                    if (!rows.length && !tweaks.length) return null;

                    return (
                        <section className={cl("section")} key={id}>
                            <h2 className={cl("heading")}>{title}</h2>
                            {tiles
                                ? !!rows.length && (
                                    <div className={cl("cards")}>
                                        {rows.map(entry => <PluginCard key={entry.plugin} entry={entry} onChange={update} />)}
                                    </div>
                                )
                                : rows.map(entry => <PluginRow key={entry.plugin} entry={entry} onChange={update} />)}
                            {/* folded away, after the tools with a row of their own */}
                            {!!tweaks.length && <Tweaks entries={tweaks} onChange={update} />}
                            {id === "sync" && <SyncRow />}
                        </section>
                    );
                })}

                {/* set once and left alone, so below everything you come back for */}
                <section className={cl("section")}>
                    <h2 className={cl("heading")}>Buttons</h2>
                    <ButtonChoice setting="menuButtons" icon={MenuIcon} name="Menu buttons" detail="When plugin options show in right-click menus." />
                    <ButtonChoice setting="hoverButtons" icon={CursorIcon} name="Hover buttons" detail="When plugin buttons show above messages." />
                </section>

                <section className={cl("section")}>
                    <h2 className={cl("heading")}>Reset</h2>
                    <ResetChoices onChange={update} />
                    <DeleteData />
                </section>
            </div>
        </SettingsTab>
    );
}

export default wrapTab(HubPage, "Additional Settings");
