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
import { askFirst } from "../_shared/ask";
import { ChevronDownIcon, CursorIcon, EyeIcon, EyeOffIcon, GearIcon, IconComponent, MenuIcon, RefreshIcon, ScreenShareIcon, SyncIcon, TrashIcon, UndoIcon, WrenchIcon } from "../_shared/icons";
import { say } from "../_shared/say";
import { IconButton } from "../_shared/ui";
import { deleteAllData } from "./data";
import { applying, Entry, flipAll, installed, isEnabled, isOn, isView, needsRestart, pluginOf, problemOf, resetOn, SECTIONS, setOn, summaryOf, usable } from "./hub";
import { isProtecting, onProtectionChange, raisedForShare } from "./protect";
import { cl } from "./styles";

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
            className={cl("plugin", on || waiting ? "plugin-on" : "", problem ? "plugin-problem" : "")}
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
            <div className={cl("plugin-top")}>
                <Icon className={cl("plugin-icon")} height={22} width={22} />
                {/* the switch is its own control: flipping it should not open the settings too */}
                <div onClick={e => e.stopPropagation()} onKeyDown={e => e.stopPropagation()}>
                    <Switch checked={on || waiting} onChange={next => flip(plugin, label, next, onChange)} />
                </div>
            </div>
            <div className={cl("plugin-name")}>{label}</div>
            <div className={cl("plugin-status")} role={problem ? "alert" : undefined}><span className={cl("plugin-status-text")}>{status}</span></div>
        </div>
    );
}

/** Tiles or the classic list - the same page either way, only laid out differently */
function LayoutChoice() {
    const { layout } = settings.use(["layout"]);
    const current = layout === "list" ? "list" : "tiles";

    return (
        <div className={cl("picker")} role="radiogroup" aria-label="Layout">
            {(["tiles", "list"] as const).map(value => (
                <button
                    key={value}
                    type="button"
                    role="radio"
                    aria-checked={current === value}
                    className={cl("picker-option", current === value ? "picker-on" : "")}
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
            <div className={cl("picker")} role="radiogroup" aria-label={name}>
                {BUTTON_CHOICES.map(choice => (
                    <button
                        key={choice.value}
                        type="button"
                        role="radio"
                        aria-checked={current === choice.value}
                        className={cl("picker-option", current === choice.value ? "picker-on" : "")}
                        onClick={() => void (settings.store[setting] = choice.value)}
                    >
                        {choice.label}
                    </button>
                ))}
            </div>
        </div>
    );
}

/** What Reset Choices puts back: every choice made on this page */
const CHOICES = [
    "shareProtection", "streamerMode", "hideNewWhileSharing", "shareHideMenus", "shareHidePage", "sharePlain",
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

function ShareSwitch({ name, label, detail }: { name: "streamerMode" | "hideNewWhileSharing" | "shareHideMenus" | "shareHidePage" | "sharePlain" | "shareRestore"; label: string; detail: string; }) {
    const value = settings.use([name])[name];

    return (
        <div className={cl("sub-row")}>
            <div className={cl("item-text")}>
                <div className={cl("sub-name")}>{label}</div>
                <div className={cl("item-detail")}>{detail}</div>
            </div>
            <Switch checked={!!value} onChange={next => void (settings.store[name] = next)} />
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
            <ShareSwitch name="hideNewWhileSharing" label="Hide new DMs and friend requests" detail="They show up when you stop sharing." />
            <ShareSwitch name="shareHideMenus" label="Hide plugin buttons" detail="Ctrl still shows them." />
            <ShareSwitch name="shareHidePage" label="Hide this page" detail="Takes this page out of the sidebar." />
            <ShareSwitch name="sharePlain" label="Look like plain Discord" detail="Hides Vencord and every other plugin." />
            <ShareSwitch name="shareRestore" label="Switch back after" detail="Plugins switched on for the share go off again." />
        </div>
    );
}

/** Redraw when a share starts or ends: it switches plugins behind the page's back */
function useRedraw() {
    const [, redraw] = React.useState(0);
    const update = () => redraw(n => n + 1);
    React.useEffect(() => onProtectionChange(update), []);
    return update;
}

/** How many are on, the one switch for all of them, and a reload when one is waiting on it */
function Overview({ onChange }: { onChange(): void; }) {
    const views = usable().filter(isView);
    const live = applying().length;
    const waiting = views.some(entry => isWaiting(entry.plugin));

    return (
        <>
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
                        onChange();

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
        </>
    );
}

/** Home: the plugins that change what you see - Inspect, Hide and Fake - as tiles or a list */
function HomePage() {
    const update = useRedraw();
    const { layout } = settings.use(["layout"]);
    const tiles = layout !== "list";
    const all = installed();

    return (
        <SettingsTab>
            <div className={cl("page")}>
                <section className={cl("block")}>
                    <div className={cl("heading-row")}>
                        <h2 className={cl("heading")}>Overview</h2>
                        <LayoutChoice />
                    </div>
                    <Overview onChange={update} />
                    <ShareRow />
                </section>

                {SECTIONS.filter(({ id }) => id !== "tools" && id !== "sync").map(({ id, title }) => {
                    const rows = all.filter(entry => entry.section === id && !entry.tweak);
                    if (!rows.length) return null;

                    return (
                        <section className={cl("block")} key={id}>
                            <h2 className={cl("heading")}>{title}</h2>
                            {tiles
                                ? (
                                    <div className={cl("plugins")}>
                                        {rows.map(entry => <PluginCard key={entry.plugin} entry={entry} onChange={update} />)}
                                    </div>
                                )
                                : rows.map(entry => <PluginRow key={entry.plugin} entry={entry} onChange={update} />)}
                        </section>
                    );
                })}
            </div>
        </SettingsTab>
    );
}

/** Screen Share Protection, with its own choices folded under it until asked for */
function ShareRow() {
    useRedraw();
    const [open, setOpen] = React.useState(false);
    const { shareProtection } = settings.use(["shareProtection"]);
    const on = shareProtection !== false;

    return (
        <>
            <div className={cl("item", on && open ? "item-open" : "")}>
                <div className={cl("tile")}><ScreenShareIcon height={20} width={20} /></div>
                <div className={cl("item-text")}>
                    <div className={cl("item-name")}>Screen Share Protection</div>
                    <div className={cl("item-detail")}>
                        {isProtecting() ? "On now, while you share." : "Keeps Inspect and Hide on while you share."}
                    </div>
                </div>
                {on && (
                    <Button
                        className={cl("cog", open ? "cog-open" : "")}
                        size="iconOnly"
                        variant="none"
                        aria-expanded={open}
                        aria-label={open ? "Hide the options" : "Show the options"}
                        title={open ? "Hide the options" : "Show the options"}
                        onClick={() => setOpen(was => !was)}
                    >
                        <ChevronDownIcon height={20} width={20} />
                    </Button>
                )}
                <Switch checked={on} onChange={next => void (settings.store.shareProtection = next)} />
            </div>
            {on && open && <ShareOptions />}
        </>
    );
}

/** Sync: Cloud Sync's own panel, with its switch, on a page of its own */
function SyncPage() {
    const update = useRedraw();
    const entry = installed().find(one => one.plugin === "CloudSync");
    const sync = pluginOf("CloudSync");
    const Panel = sync?.hubPage as React.ComponentType | undefined;
    const on = !!entry && isEnabled("CloudSync") && isOn("CloudSync");

    return (
        <SettingsTab>
            <div className={cl("page")}>
                <section className={cl("block")}>
                    {entry
                        ? <PluginRow entry={entry} onChange={update} />
                        : <div className={cl("item-detail")}>Cloud Sync is not installed.</div>}
                </section>
                {on && sync?.started && Panel && (
                    <section className={cl("block")}>
                        <Panel />
                    </section>
                )}
            </div>
        </SettingsTab>
    );
}

/** Tools: the extras that are not about what you see */
function ToolsPage() {
    const update = useRedraw();
    const tools = installed().filter(entry => entry.section === "tools");

    return (
        <SettingsTab>
            <div className={cl("page")}>
                <section className={cl("block")}>
                    <h2 className={cl("heading")}>Tools</h2>
                    {tools.map(entry => <PluginRow key={entry.plugin} entry={entry} onChange={update} />)}
                </section>
            </div>
        </SettingsTab>
    );
}

/** Settings: how the plugins behave everywhere - Ctrl+Z, their buttons - and starting over */
function SettingsPage() {
    const update = useRedraw();
    const { undo } = settings.use(["undo"]);

    return (
        <SettingsTab>
            <div className={cl("page")}>
                <section className={cl("block")}>
                    <h2 className={cl("heading")}>Everywhere</h2>
                    <div className={cl("item", undo !== false ? "" : "item-off")}>
                        <div className={cl("tile")}><UndoIcon height={20} width={20} /></div>
                        <div className={cl("item-text")}>
                            <div className={cl("item-name")}>Undo</div>
                            <div className={cl("item-detail")}>Ctrl+Z undoes your last hide or fake.</div>
                        </div>
                        <Switch checked={undo !== false} onChange={next => void (settings.store.undo = next)} />
                    </div>
                </section>

                <section className={cl("block")}>
                    <h2 className={cl("heading")}>Buttons</h2>
                    <ButtonChoice setting="menuButtons" icon={MenuIcon} name="Menu buttons" detail="When plugin options show in right-click menus." />
                    <ButtonChoice setting="hoverButtons" icon={CursorIcon} name="Hover buttons" detail="When plugin buttons show above messages." />
                </section>

                <section className={cl("block")}>
                    <h2 className={cl("heading")}>Reset</h2>
                    <ResetChoices onChange={update} />
                    <DeleteData />
                </section>
            </div>
        </SettingsTab>
    );
}

/** The plugins with a list of what they did to messages, in the order their tabs show */
const LISTS = ["InspectMessages", "FakeMessages", "HideMessages"];

/** The lists there are right now: their plugin is on and has one */
export function lists() {
    return LISTS
        .filter(name => isEnabled(name) && isOn(name) && pluginOf(name)?.hubList?.Panel)
        .map(name => ({ name, ...pluginOf(name).hubList as { label: string; count(): number; Panel: React.ComponentType; } }));
}

/** Which tab to open on, when a plugin's own window sent you here */
let wanted: string | null = null;
export const openOn = (plugin: string) => void (wanted = plugin);

/** Messages: every changed, fake and hidden message, each kind on a tab, with the page to itself */
function MessagesPage() {
    const all = lists();
    const [tab, setTab] = React.useState(() => {
        const first = wanted;
        wanted = null;
        return first;
    });
    const current = all.find(one => one.name === tab) ?? all[0];

    return (
        <SettingsTab>
            <div className={cl("page")}>
                {!current ? (
                    <div className={cl("item-detail")}>Turn on Inspect Messages, Fake Messages or Hide Messages to see their messages here.</div>
                ) : (
                    <>
                        {all.length > 1 && (
                            <div className={cl("tabs")} role="tablist">
                                {all.map(one => {
                                    const n = one.count();
                                    return (
                                        <button
                                            key={one.name}
                                            type="button"
                                            role="tab"
                                            aria-selected={one === current}
                                            className={cl("tab", one === current ? "tab-on" : "")}
                                            onClick={() => setTab(one.name)}
                                        >
                                            {one.label}
                                            {n > 0 && <span className={cl("tab-count")}>{n}</span>}
                                        </button>
                                    );
                                })}
                            </div>
                        )}
                        <div className={cl("list-page")} key={current.name}>
                            <current.Panel />
                        </div>
                    </>
                )}
            </div>
        </SettingsTab>
    );
}

export const Pages = {
    Messages: wrapTab(MessagesPage, "Messages"),
    Home: wrapTab(HomePage, "Reqord"),
    Tools: wrapTab(ToolsPage, "Tools"),
    Settings: wrapTab(SettingsPage, "Settings"),
    Sync: wrapTab(SyncPage, "Sync")
};
