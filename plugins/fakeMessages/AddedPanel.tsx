/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { useForceUpdater } from "@utils/react";
import { IconUtils, UserStore } from "@webpack/common";

import { askFirst } from "../_shared/ask";
import { ChatGroups, JumpIcon, ListOrLink, openChat } from "../_shared/chats";
import { ChatIcon, TrashIcon } from "../_shared/icons";
import { Empty, IconButton, Panel, RoundButton } from "../_shared/ui";
import { remember } from "../_shared/undo";
import { addMessage, asRecord, clearAll, clearChannel, FakeMessage, removeMessage, total } from "./store";

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

function who(one: FakeMessage) {
    const user: any = UserStore.getUser(one.authorId);
    return {
        name: user?.globalName ?? user?.username ?? "Unknown user",
        image: user ? IconUtils.getUserAvatarURL(user, false, 40) : null
    };
}

/** Put them back as they were, for Ctrl+Z - without what the list added to each */
const putBack = (list: (FakeMessage & { key?: string; search?: string; })[]) =>
    list.forEach(({ id: _id, key: _key, search: _search, ...again }) => addMessage(again));

/** In the plugin's own window: a way to the list on Reqord Settings, or the list itself */
export function AddedSetting() {
    return (
        <ListOrLink plugin="FakeMessages" label={total() ? plural(total(), "fake message") : "No fake messages"}>
            <AddedPanel />
        </ListOrLink>
    );
}

/** Every fake message, by chat, newest first: who it is from, when, and what it says */
export function AddedPanel() {
    const update = useForceUpdater();
    const n = total();
    const items = Object.values(asRecord()).flat()
        .sort((a, b) => b.sentAt - a.sentAt)
        .map(one => ({ ...one, key: one.id, at: one.sentAt, search: `${one.content} ${one.forward?.content ?? ""} ${who(one).name}` }));

    return (
        <Panel
            title="Fake messages"
            count={n}
            actions={n ? (
                <IconButton icon={TrashIcon} variant="dangerSecondary" onClick={() => askFirst({
                    title: "Remove every fake message?",
                    text: "All of them are gone for good, in every chat.",
                    confirm: "Remove All",
                    run: () => { clearAll(); update(); }
                })}>Remove All</IconButton>
            ) : undefined}
        >
            {!n ? (
                <Empty icon={ChatIcon} title="No fake messages" text="Right-click a message and choose Add Fake Message." />
            ) : (
                <ChatGroups
                    items={items}
                    noun="fake messages"
                    summary={group => plural(group.length, "fake message")}
                    actions={(channelId, group) => (
                        <>
                            <RoundButton icon={JumpIcon} label="Open Chat" onClick={() => openChat(channelId)} />
                            <RoundButton icon={TrashIcon} danger label="Remove All Here" onClick={() => {
                                clearChannel(channelId);
                                remember("Remove Fake Messages", () => putBack(group));
                                update();
                            }} />
                        </>
                    )}
                    filters={[
                        { label: "With files", test: one => !!one.files?.length },
                        { label: "Forwards", test: one => !!one.forward }
                    ]}
                    bulk={[{
                        label: "Remove",
                        danger: true,
                        run: picked => {
                            picked.forEach(one => removeMessage(one.channelId, one.id));
                            remember("Remove Fake Messages", () => putBack(picked));
                            update();
                        }
                    }]}
                    view={one => {
                        const { name, image } = who(one);
                        const files = one.files?.length ?? 0;
                        return {
                            name,
                            image,
                            now: one.content || (one.forward ? "Forwarded: " + (one.forward.content || "a message") : <em>No text</em>),
                            tags: [files ? plural(files, "file") : "", one.edited ? "edited" : "", one.forward ? "forward" : "", one.reply ? "reply" : ""],
                            actions: (
                                <>
                                    <RoundButton icon={JumpIcon} label="Go to Message" onClick={() => openChat(one.channelId, one.id)} />
                                    <RoundButton icon={TrashIcon} danger label="Remove" onClick={() => {
                                        removeMessage(one.channelId, one.id);
                                        remember("Remove Fake Message", () => putBack([one]));
                                        update();
                                    }} />
                                </>
                            )
                        };
                    }}
                />
            )}
        </Panel>
    );
}
