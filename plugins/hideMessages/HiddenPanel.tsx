/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { closeAllModals } from "@utils/modal";
import { useForceUpdater } from "@utils/react";
import { ChannelStore, NavigationRouter, React, UserStore } from "@webpack/common";

import { ListOrLink } from "../_shared/chats";
import { ChatIcon, ChevronDownIcon, EyeIcon, EyeOffIcon, StrikeIcon } from "../_shared/icons";
import { placeOf } from "../_shared/places";
import { timeOf } from "../_shared/snowflake";
import { Empty, IconButton, Panel, RoundButton, Row, Rows } from "../_shared/ui";
import { remember } from "../_shared/undo";
import { clearAll, countHidden, detailsFor, everywhereSpans, everywhereWords, isOffSearch, perChat, previewOf, restoreChat, setOffSearch, setWords, showChannel, showMessage, showRange, showWhole, snapshotChat, Span, wordsOf } from "./store";
import { cl } from "./styles";
import { WordChip } from "./WordsModal";

/** Change one chat's hides so that Ctrl+Z puts it back */
function undoable(channelId: string, label: string, run: () => void) {
    const before = snapshotChat(channelId);
    run();
    remember(label, () => restoreChat(channelId, before));
}

/** Unhide everything, so that Ctrl+Z hides it all again */
function unhideAll() {
    const before = perChat().map(({ channelId }) => [channelId, snapshotChat(channelId)] as const);
    const everywhere = everywhereWords();
    const spans = everywhereSpans();
    clearAll();
    remember("Unhide All", () => {
        before.forEach(([channelId, snap]) => restoreChat(channelId, snap));
        if (everywhere.length) setEverywhere(everywhere, spans);
    });
}

/** Change the words hidden in every chat, leaving each chat's own words as they are */
function setEverywhere(words: string[], spans?: Record<string, Span>) {
    setWords(null, { here: [], allowed: false, everywhere: words, spans: spans && Object.fromEntries(Object.entries(spans).map(([word, span]) => ["all|" + word, span])) });
}

/** Take one word off a list, so that Ctrl+Z puts it back */
function unhideWord(channelId: string | null, word: string) {
    if (channelId === null) {
        const before = everywhereWords();
        const spans = everywhereSpans();
        setEverywhere(before.filter(one => one !== word));
        remember("Unhide Word", () => setEverywhere(before, spans));
        return;
    }

    const before = wordsOf(channelId);
    setWords(channelId, { ...before, here: before.here.filter(one => one !== word) });
    remember("Unhide Word", () => setWords(channelId, { ...wordsOf(channelId), here: before.here }));
}

/** Words on a list, each one taken off by clicking it */
function WordList({ channelId, words, spans, onChange }: { channelId: string | null; words: string[]; spans: Record<string, Span>; onChange(): void; }) {
    return (
        <div className={cl("words")}>
            {words.map(word => (
                <WordChip key={word} word={word} span={spans[word]} onRemove={() => { unhideWord(channelId, word); onChange(); }} />
            ))}
        </div>
    );
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** When a message was sent, read off its id */
function sentAt(id: string): string {
    try {
        const at = new Date(timeOf(id));
        return at.toLocaleString(undefined, { day: "numeric", month: "short", year: at.getFullYear() === new Date().getFullYear() ? undefined : "numeric", hour: "numeric", minute: "2-digit" });
    } catch {
        return "";
    }
}

function openChat(channelId: string) {
    const channel = ChannelStore.getChannel(channelId);
    closeAllModals();
    NavigationRouter.transitionTo(`/channels/${channel?.guild_id ?? "@me"}/${channelId}`);
}

/** One hidden thing inside a conversation: a message, a stretch, or everything before a moment */
function Item({ image, name, time, text, unhide }: { image?: string | null; name: string; time?: string; text?: string; unhide(): void; }) {
    return (
        <div className={cl("item")}>
            {image ? <img className={cl("item-face")} src={image} alt="" /> : <div className={cl("item-face", "item-face-blank")}><EyeOffIcon height={12} width={12} /></div>}
            <div className={cl("item-text")}>
                <div className={cl("item-head")}>
                    <span className={cl("item-name")}>{name}</span>
                    {time && <span className={cl("item-time")}>{time}</span>}
                </div>
                {text && <div className={cl("item-body")}>{text}</div>}
            </div>
            <RoundButton icon={EyeIcon} label="Unhide" onClick={unhide} />
        </div>
    );
}

/** What is hidden in one conversation, listed out */
function Inside({ channelId, onChange }: { channelId: string; onChange(): void; }) {
    const { messages, ranges, since } = detailsFor(channelId);
    const { here, allowed, spans } = wordsOf(channelId);
    const hereSpans = Object.fromEntries(Object.entries(spans ?? {}).filter(([key]) => key.startsWith("here|")).map(([key, span]) => [key.slice(5), span]));
    const run = (action: () => void) => () => {
        action();
        onChange();
    };

    return (
        <div className={cl("inside")}>
            {here.length > 0 && <WordList channelId={channelId} words={here} spans={hereSpans} onChange={onChange} />}
            {allowed && (
                <Item name="Words for every chat" text="Shown here" unhide={run(() => undoable(channelId, "Hide Words", () => setWords(channelId, { ...wordsOf(channelId), allowed: false })))} />
            )}
            {isOffSearch(channelId) && (
                <Item name="Out of search" text="Its messages still show in the chat" unhide={run(() => undoable(channelId, "Show In Search", () => setOffSearch(channelId, false)))} />
            )}
            {since && (
                <Item name="Everything before" time={sentAt(since)} text="New messages still show" unhide={run(() => undoable(channelId, "Unhide Messages", () => showWhole(channelId)))} />
            )}
            {ranges.map(([from, to]) => (
                <Item key={from + to} name="Messages" time={`${sentAt(from)} – ${sentAt(to)}`} unhide={run(() => undoable(channelId, "Unhide Messages", () => showRange(channelId, from, to)))} />
            ))}
            {messages.map(id => {
                const preview = previewOf(channelId, id);
                const author: any = preview?.a ? UserStore.getUser(preview.a) : null;

                return (
                    <Item
                        key={id}
                        image={author?.getAvatarURL?.(undefined, 40)}
                        name={preview?.n || "Message"}
                        time={sentAt(id)}
                        text={preview ? preview.t || "No text" : "Not loaded - open the chat to load it"}
                        unhide={run(() => undoable(channelId, "Unhide Message", () => showMessage(channelId, id)))}
                    />
                );
            })}
        </div>
    );
}

/** In the plugin's own window: a way to the list on Reqord Settings, or the list itself */
export function HiddenSetting() {
    return (
        <ListOrLink plugin="HideMessages" label={countHidden() ? `${countHidden()} hidden` : "Nothing hidden"}>
            <HiddenPanel />
        </ListOrLink>
    );
}

/**
 * Every conversation with something hidden in it.
 *
 * Each opens to what is hidden inside - who sent it, when, and what it said - with a way back
 * for each one, and for the whole conversation at once.
 */
export function HiddenPanel() {
    const update = useForceUpdater();
    const [open, setOpen] = React.useState<string | null>(null);
    const places = perChat();
    const everywhere = everywhereWords();
    const count = places.length + (everywhere.length ? 1 : 0);

    return (
        <Panel
            title="Hidden messages"
            count={count}
            actions={count ? (
                <IconButton icon={EyeIcon} variant="secondary" onClick={() => { unhideAll(); update(); }}>Unhide All</IconButton>
            ) : undefined}
        >
            {!count ? (
                <Empty icon={EyeOffIcon} title="Nothing hidden" text="Right-click a message and choose Hide Message, or a conversation to hide all of it." />
            ) : (
                <Rows>
                    {[
                        ...everywhere.length ? [
                            <div key="everywhere" className={cl("chat", open === "everywhere" ? "chat-open" : "")}>
                                <Row
                                    icon={StrikeIcon}
                                    name="Every chat"
                                    detail={plural(everywhere.length, "word")}
                                    title={open === "everywhere" ? "Close" : "Show the words"}
                                    onClick={() => setOpen(open === "everywhere" ? null : "everywhere")}
                                >
                                    <RoundButton icon={EyeIcon} label="Unhide All Words" onClick={() => { const before = everywhere, spans = everywhereSpans(); setEverywhere([]); remember("Unhide Words", () => setEverywhere(before, spans)); update(); }} />
                                    <ChevronDownIcon className={cl("chevron")} height={18} width={18} />
                                </Row>
                                {open === "everywhere" && <div className={cl("inside")}><WordList channelId={null} words={everywhere} spans={everywhereSpans()} onChange={update} /></div>}
                            </div>
                        ] : [],
                        ...places.map(({ channelId, messages, ranges, whole, words, search }) => {
                        const place = placeOf(channelId);
                        const what = [whole && "Everything before a date", messages && plural(messages, "message"), ranges && plural(ranges, "stretch"), words && plural(words, "word"), search && "out of search"].filter(Boolean).join(", ").replace(/^./, c => c.toUpperCase());
                        const isOpen = open === channelId;

                        return (
                            <div key={channelId} className={cl("chat", isOpen ? "chat-open" : "")}>
                                <Row
                                    image={place.image}
                                    icon={EyeOffIcon}
                                    name={place.name}
                                    detail={[what, place.detail].filter(Boolean).join(" · ")}
                                    title={isOpen ? "Close" : "Show what is hidden"}
                                    onClick={() => setOpen(isOpen ? null : channelId)}
                                >
                                    <RoundButton icon={ChatIcon} label="Open Chat" onClick={() => openChat(channelId)} />
                                    <RoundButton icon={EyeIcon} label="Unhide All Here" onClick={() => { undoable(channelId, "Unhide Messages", () => showChannel(channelId)); update(); }} />
                                    <ChevronDownIcon className={cl("chevron")} height={18} width={18} />
                                </Row>
                                {isOpen && <Inside channelId={channelId} onChange={update} />}
                            </div>
                        );
                    })]}
                </Rows>
            )}
        </Panel>
    );
}
