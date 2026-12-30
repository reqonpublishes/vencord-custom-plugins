/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { useForceUpdater } from "@utils/react";
import { React, UserStore } from "@webpack/common";
import type { ReactNode } from "react";

import { ListOrLink, openChat } from "../_shared/chats";
import { ChatIcon, ChevronDownIcon, EyeIcon, EyeOffIcon, IconComponent, StrikeIcon } from "../_shared/icons";
import { placeOf } from "../_shared/places";
import { compareIds, timeOf } from "../_shared/snowflake";
import { Empty, IconButton, Panel, RoundButton, Row, Rows } from "../_shared/ui";
import { remember } from "../_shared/undo";
import { Chat, chatIds, countHidden, everywhere, hiddenIn, onHides, previewOf, setEverywhere, setOffSearch, setWords, showAll, showChat, showMessage, showRange, showWhole } from "./hidden";
import { cl } from "./styles";
import { Rule } from "./words";
import { WordChip } from "./WordsModal";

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

/** The words on a list, each taken off by clicking it */
function WordList({ rules, set }: { rules: Rule[]; set(rules: Rule[]): () => void; }) {
    return (
        <div className={cl("words")}>
            {rules.map(({ word, span }) => (
                <WordChip key={word} word={word} span={span} onRemove={() => remember("Unhide Word", set(rules.filter(one => one.word !== word)))} />
            ))}
        </div>
    );
}

/** One hidden thing in a chat: a message, a range, or everything before a moment */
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

function HiddenMessage({ channelId, id }: { channelId: string; id: string; }) {
    const preview = previewOf(channelId, id);
    const author: any = preview?.a ? UserStore.getUser(preview.a) : null;

    return (
        <Item
            image={author?.getAvatarURL?.(undefined, 40)}
            name={preview?.n || "Message"}
            time={sentAt(id)}
            text={preview ? preview.t || "No text" : "Not loaded - open the chat to load it"}
            unhide={() => remember("Unhide Message", showMessage(channelId, id))}
        />
    );
}

/** Everything hidden in one chat, with a way back for each */
function Inside({ channelId, chat }: { channelId: string; chat: Chat; }) {
    const { messages, ranges, upTo, words, allowed, offSearch } = chat;

    return (
        <div className={cl("inside")}>
            {words.length > 0 && <WordList rules={words} set={here => setWords(channelId, { here })} />}
            {allowed && (
                <Item name="Words for every chat" text="Shown here" unhide={() => remember("Hide Words", setWords(channelId, { allowed: false }))} />
            )}
            {offSearch && (
                <Item name="Out of search" text="Its messages still show in the chat" unhide={() => remember("Show In Search", setOffSearch(channelId, false))} />
            )}
            {upTo && (
                <Item name="Everything before" time={sentAt(upTo)} text="New messages still show" unhide={() => remember("Unhide Messages", showWhole(channelId))} />
            )}
            {ranges.map(range => (
                <Item key={range.join()} name="Messages" time={range.map(sentAt).join(" – ")} unhide={() => remember("Unhide Messages", showRange(channelId, range))} />
            ))}
            {[...messages].sort(compareIds).map(id => <HiddenMessage key={id} channelId={channelId} id={id} />)}
        </div>
    );
}

/** What is hidden in a chat, in a few words */
function summaryOf({ messages, ranges, upTo, words, offSearch }: Chat) {
    const all = [
        upTo && "Everything before a date",
        messages.length && plural(messages.length, "message"),
        ranges.length && plural(ranges.length, "range"),
        words.length && plural(words.length, "word"),
        offSearch && "out of search"
    ];

    return all.filter(Boolean).join(", ").replace(/^./, first => first.toUpperCase());
}

/** A row that opens to what is in it */
function Fold({ image, icon, name, detail, children, inside }: {
    image?: string | null;
    icon: IconComponent;
    name: string;
    detail: string;
    /** Its buttons */
    children: ReactNode;
    inside(): ReactNode;
}) {
    const [open, setOpen] = React.useState(false);

    return (
        <div className={cl("chat", open ? "chat-open" : "")}>
            <Row image={image} icon={icon} name={name} detail={detail} title={open ? "Close" : "Show what is hidden"} onClick={() => setOpen(!open)}>
                {children}
                <ChevronDownIcon className={cl("chevron")} height={18} width={18} />
            </Row>
            {open && inside()}
        </div>
    );
}

function HiddenChat({ channelId }: { channelId: string; }) {
    const chat = hiddenIn(channelId);
    const { image, name, detail } = placeOf(channelId);

    return (
        <Fold image={image} icon={EyeOffIcon} name={name} detail={[summaryOf(chat), detail].filter(Boolean).join(" · ")} inside={() => <Inside channelId={channelId} chat={chat} />}>
            <RoundButton icon={ChatIcon} label="Open Chat" onClick={() => openChat(channelId)} />
            <RoundButton icon={EyeIcon} label="Unhide All Here" onClick={() => remember("Unhide Messages", showChat(channelId))} />
        </Fold>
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

/** Every chat with something hidden in it, each opening to what that is */
export function HiddenPanel() {
    const update = useForceUpdater();
    React.useEffect(() => onHides(update), []);

    const chats = chatIds();
    const words = everywhere();
    const count = chats.length + (words.length ? 1 : 0);

    return (
        <Panel
            title="Hidden messages"
            count={count}
            actions={count ? <IconButton icon={EyeIcon} variant="secondary" onClick={() => remember("Unhide All", showAll())}>Unhide All</IconButton> : undefined}
        >
            {!count && <Empty icon={EyeOffIcon} title="Nothing hidden" text="Right-click a message and choose Hide Message, or a conversation to hide all of it." />}
            {!!count && (
                <Rows>
                    {[
                        !!words.length && (
                            <Fold key="words" icon={StrikeIcon} name="Every chat" detail={plural(words.length, "word")} inside={() => <div className={cl("inside")}><WordList rules={words} set={setEverywhere} /></div>}>
                                <RoundButton icon={EyeIcon} label="Unhide All Words" onClick={() => remember("Unhide Words", setEverywhere([]))} />
                            </Fold>
                        ),
                        ...chats.map(channelId => <HiddenChat key={channelId} channelId={channelId} />)
                    ]}
                </Rows>
            )}
        </Panel>
    );
}
