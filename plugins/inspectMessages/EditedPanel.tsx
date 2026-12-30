/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { useForceUpdater } from "@utils/react";
import { IconUtils, UserStore } from "@webpack/common";

import { askFirst } from "../_shared/ask";
import { ChatGroups, JumpIcon, ListOrLink, openChat } from "../_shared/chats";
import { PencilIcon, UndoIcon } from "../_shared/icons";
import { Empty, IconButton, Panel, RoundButton } from "../_shared/ui";
import { remember } from "../_shared/undo";
import { clearAllEdits, countEdits, listEdits, resetEdit, restoreEdit, snapshotEdit } from "./edits";

type Edit = ReturnType<typeof listEdits>[number];

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** Who sent it, as loaded now or as it was when it was changed */
function who(edit: Edit) {
    const user: any = edit.author && UserStore.getUser(edit.author.id);
    return {
        name: user?.globalName ?? user?.username ?? edit.author?.global_name ?? edit.author?.username ?? "Someone",
        image: user ? IconUtils.getUserAvatarURL(user, false, 40) : null
    };
}

/** Put one message back, with Ctrl+Z to change it again */
function revert(id: string) {
    const before = snapshotEdit(id);
    resetEdit(id);
    remember("Revert Message", () => restoreEdit(id, before));
}

/** In the plugin's own window: a way to the list on Reqord Settings, or the list itself */
export function EditedSetting() {
    return (
        <ListOrLink plugin="InspectMessages" label={countEdits() ? plural(countEdits(), "changed message") : "No changed messages"}>
            <EditedPanel />
        </ListOrLink>
    );
}

/** Every changed message, by chat: what it says now, what it really says, and a way back for each */
export function EditedPanel() {
    const update = useForceUpdater();
    const list = listEdits();
    const items = list.map(edit => ({ ...edit, key: edit.id, authorId: edit.author?.id, search: `${edit.now} ${edit.was} ${who(edit).name}` }));

    return (
        <Panel
            title="Changed messages"
            count={list.length}
            actions={list.length ? (
                <IconButton icon={UndoIcon} variant="secondary" onClick={() => askFirst({
                    title: "Revert every message?",
                    text: "They all go back to what they really say, and your changes are gone for good.",
                    confirm: "Revert All",
                    run: () => { clearAllEdits(); update(); }
                })}>Revert All</IconButton>
            ) : undefined}
        >
            {!list.length ? (
                <Empty icon={PencilIcon} title="No changed messages" text="Right-click a message and choose Inspect Message to change it." />
            ) : (
                <ChatGroups
                    items={items}
                    noun="changed messages"
                    summary={group => plural(group.length, "changed message")}
                    actions={(channelId, group) => (
                        <>
                            <RoundButton icon={JumpIcon} label="Open Chat" onClick={() => openChat(channelId)} />
                            <RoundButton icon={UndoIcon} label="Revert All Here" onClick={() => askFirst({
                                title: "Revert this chat?",
                                text: `${plural(group.length, "message")} here go back to what they really say.`,
                                confirm: "Revert",
                                run: () => { group.forEach(edit => resetEdit(edit.id)); update(); }
                            })} />
                        </>
                    )}
                    filters={[
                        { label: "Text changed", test: edit => edit.was !== edit.now },
                        { label: "Time changed", test: edit => edit.retimed },
                        { label: "With files", test: edit => edit.files > 0 }
                    ]}
                    bulk={[{
                        label: "Revert",
                        run: picked => {
                            const before = picked.map(edit => [edit.id, snapshotEdit(edit.id)] as const);
                            picked.forEach(edit => resetEdit(edit.id));
                            remember("Revert Messages", () => before.forEach(([id, snap]) => restoreEdit(id, snap)));
                            update();
                        }
                    }]}
                    view={edit => {
                        const { name, image } = who(edit);
                        return {
                            name,
                            image,
                            now: edit.now || <em>No text</em>,
                            was: edit.was !== edit.now ? edit.was || <em>No text</em> : undefined,
                            tags: [edit.retimed ? "time changed" : "", edit.files ? plural(edit.files, "file") : ""],
                            actions: (
                                <>
                                    <RoundButton icon={JumpIcon} label="Go to Message" onClick={() => openChat(edit.channelId, edit.id)} />
                                    <RoundButton icon={UndoIcon} label="Revert" onClick={() => { revert(edit.id); update(); }} />
                                </>
                            )
                        };
                    }}
                />
            )}
        </Panel>
    );
}
