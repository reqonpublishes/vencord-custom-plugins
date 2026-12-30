/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { useEffect, UserStore, useState } from "@webpack/common";

import { askFirst } from "../_shared/ask";
import { type ChatEntry, ChatGroups, JumpIcon, ListOrLink, openChat } from "../_shared/chats";
import { PencilIcon, UndoIcon } from "../_shared/icons";
import { personOf } from "../_shared/people";
import { movedBy } from "../_shared/shown";
import { Empty, IconButton, Panel, RoundButton } from "../_shared/ui";
import { remember } from "../_shared/undo";
import { plural } from "../_shared/words";
import { allEdits, count, type Edit, onChange, revert } from "./store";

interface Item extends ChatEntry { id: string; edit: Edit; }

/** Whoever sent it, as they are now or as they were when it was changed */
function who({ author }: Edit) {
    if (!author) return { name: "Someone", image: null };
    return UserStore.getUser(author.id) ? personOf(author.id) : { name: author.global_name ?? author.username, image: null };
}

const showsText = ({ content, original }: Edit) => content ?? original.content;

const putBack = (items: Item[]) => remember(items.length === 1 ? "Revert Message" : "Revert Messages", revert(...items.map(({ id }) => id)));

/** In the plugin's own window: a way to the list on Reqord Settings, or the list itself */
export function EditedSetting() {
    return (
        <ListOrLink plugin="InspectMessages" label={count() ? plural(count(), "changed message") : "No changed messages"}>
            <EditedPanel />
        </ListOrLink>
    );
}

/** Every changed message, by chat: what it says now, what it really says, and a way back for each */
export function EditedPanel() {
    const [, redraw] = useState(0);
    useEffect(() => onChange(() => redraw(n => n + 1)), []);

    const items: Item[] = allEdits().map(({ id, edit }) => ({
        key: id,
        id,
        edit,
        channelId: edit.channelId,
        authorId: edit.author?.id,
        at: (edit.timestamp ?? edit.original.timestamp) + movedBy(edit.channelId, id),
        search: `${showsText(edit)} ${edit.original.content} ${who(edit).name}`
    }));

    return (
        <Panel
            title="Changed messages"
            count={items.length}
            actions={!!items.length && (
                <IconButton icon={UndoIcon} variant="secondary" onClick={() => askFirst({
                    title: "Revert every message?",
                    text: "They all go back to what they really say, and your changes are gone for good.",
                    confirm: "Revert All",
                    run: () => void revert(...allEdits().map(({ id }) => id))
                })}>Revert All</IconButton>
            )}
        >
            {!items.length ? (
                <Empty icon={PencilIcon} title="No changed messages" text="Right-click a message and choose Inspect Message to change it." />
            ) : (
                <ChatGroups<Item>
                    items={items}
                    noun="changed messages"
                    summary={group => plural(group.length, "changed message")}
                    actions={(channelId, group) => (
                        <>
                            <RoundButton icon={JumpIcon} label="Open Chat" onClick={() => openChat(channelId)} />
                            <RoundButton icon={UndoIcon} label="Revert All Here" onClick={() => putBack(group)} />
                        </>
                    )}
                    filters={[
                        { label: "Text changed", test: ({ edit }) => edit.content !== undefined },
                        { label: "Time changed", test: ({ edit }) => edit.timestamp !== undefined },
                        { label: "With files", test: ({ edit }) => !!edit.files?.length }
                    ]}
                    bulk={[{ label: "Revert", run: putBack }]}
                    view={item => {
                        const { edit } = item;
                        const was = edit.original.content;
                        return {
                            ...who(edit),
                            now: showsText(edit) || <em>No text</em>,
                            was: was === showsText(edit) ? undefined : was || <em>No text</em>,
                            tags: [
                                edit.timestamp === undefined ? "" : "time changed",
                                edit.editedTimestamp === undefined ? "" : "edited tag changed",
                                edit.highlight === undefined ? "" : "highlight changed",
                                edit.files ? edit.files.length ? plural(edit.files.length, "file") : "files removed" : ""
                            ],
                            actions: (
                                <>
                                    <RoundButton icon={JumpIcon} label="Go to Message" onClick={() => openChat(item.channelId, item.id)} />
                                    <RoundButton icon={UndoIcon} label="Revert" onClick={() => putBack([item])} />
                                </>
                            )
                        };
                    }}
                />
            )}
        </Panel>
    );
}
