/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */


import { NavContextMenuPatchCallback } from "@api/ContextMenu";
import { definePluginSettings } from "@api/Settings";
import definePlugin, { OptionType } from "@utils/types";
import { Guild, Message, ModalAction, RenderModalProps, User } from "@vencord/discord-types";
import { Alerts, Menu, Modal, openModal, showToast, TextArea, UserStore, useState } from "@webpack/common";

import { holds, isTail } from "../_shared/menu";
import { personOf } from "../_shared/people";
import { Power, POWERS, Rank, RANK_NAME, RANKS, reaches, Target } from "./powers";

const settings = definePluginSettings({
    rank: {
        type: OptionType.SELECT,
        displayName: "Rank",
        description: "",
        options: RANKS.map(value => ({ value, label: RANK_NAME[value], default: value === "trial" }))
    },
    showLocked: {
        type: OptionType.BOOLEAN,
        displayName: "Show locked actions",
        description: "Greyed out, with the rank they need",
        default: true
    }
});

const rank = (): Rank => settings.store.rank;

/** A case number of the shape a ticket system gives out. Made up on the spot, and kept nowhere */
function caseNumber() {
    const digits = (n: number) => String(Math.floor(Math.random() * 10 ** n)).padStart(n, "0");
    return `#${digits(2)}${digits(4)}-${digits(2)}`;
}

const fill = (text: string, name: string, length = "") =>
    text.replaceAll("%s", name).replaceAll("%l", length.toLowerCase()).replaceAll("%c", caseNumber());

function NoteModal({ rootProps, power, name }: { rootProps: RenderModalProps; power: Power; name: string; }) {
    const [text, setText] = useState("");

    const actions: ModalAction[] = [
        {
            text: power.confirm ?? "Save",
            variant: "primary",
            onClick: () => {
                rootProps.onClose();
                showToast({ text: fill(power.done ?? "Saved", name), variant: "success" });
            }
        },
        { text: "Cancel", variant: "secondary", onClick: rootProps.onClose }
    ];

    return (
        <Modal {...rootProps} size="sm" title={fill(power.title, name)} actions={actions}>
            <TextArea label="Note" helperText={power.body} value={text} onChange={setText} rows={4} autoFocus />
        </Modal>
    );
}

/**
 * Do what an entry does: tell, take a note, or ask and then say it was done.
 *
 * None of it does anything. Nothing is sent, nobody and nothing is touched, and no case,
 * note or flag exists afterwards - the dialog and the notice are the whole of it.
 */
function run(power: Power, name: string, length?: string) {
    if (power.kind === "note") {
        openModal(rootProps => <NoteModal rootProps={rootProps} power={power} name={name} />);
        return;
    }

    if (power.kind === "info") {
        Alerts.show({ title: fill(power.title, name), body: fill(power.body, name), confirmText: "Close" });
        return;
    }

    Alerts.show({
        title: fill(power.title, name, length),
        body: fill(power.body, name, length),
        confirmText: power.confirm ?? "Confirm",
        cancelText: "Cancel",
        onConfirm: () => showToast({ text: fill(power.done ?? "Done", name, length), variant: "success" })
    });
}

function item(power: Power, name: string) {
    const allowed = reaches(rank(), power.needs);
    if (!allowed && !settings.store.showLocked) return null;

    const common: any = {
        id: "vc-cfmod-" + power.id,
        key: "vc-cfmod-" + power.id,
        label: power.label,
        icon: power.icon,
        leadingAccessory: { type: "icon", icon: power.icon },
        color: power.danger && allowed ? "danger" : undefined
    };

    // Above your rank: there to be seen, and saying whose it is.
    if (!allowed) return <Menu.MenuItem {...common} disabled subtext={`Requires ${RANK_NAME[power.needs]}`} />;

    if (power.lengths) {
        return (
            <Menu.MenuItem {...common}>
                {power.lengths.map(length => (
                    <Menu.MenuItem
                        id={`vc-cfmod-${power.id}-${length}`}
                        key={length}
                        label={length}
                        action={() => run(power, name, length)}
                    />
                ))}
            </Menu.MenuItem>
        );
    }

    return <Menu.MenuItem {...common} action={() => run(power, name)} />;
}

const group = (target: Target, name: string) => {
    const items = POWERS.filter(power => power.target === target).map(power => item(power, name)).filter(Boolean);
    return items.length ? <Menu.MenuGroup key="vc-cfmod-group">{items}</Menu.MenuGroup> : null;
};

/**
 * Put a group straight after one of Discord's own entries.
 *
 * On a person that is Ignore / Block / Report, which is where something like this would sit.
 * Where none of those are there, it goes above the other plugins' groups and Discord's
 * closing one (Copy ID, View Avatar), rather than under everything.
 */
function place(children: any[], entries: any, after: string[]) {
    if (!entries) return;

    const at = children.findIndex(child => holds(child, id => after.includes(id)));
    if (at !== -1) return void children.splice(at + 1, 0, entries);

    const before = children.findIndex(child => String(child?.key ?? "").startsWith("vc-local-plugins") || isTail(child));
    if (before === -1) children.push(entries);
    else children.splice(before, 0, entries);
}

const userCtx: NavContextMenuPatchCallback = (children, { user }: { user?: User; }) => {
    if (!user || user.id === UserStore.getCurrentUser()?.id) return;
    place(children, group("user", personOf(user.id).name), ["report-user", "block"]);
};

const serverCtx: NavContextMenuPatchCallback = (children, { guild }: { guild?: Guild; }) => {
    if (!guild) return;
    place(children, group("server", guild.name), ["report-guild", "leave-guild", "privacy"]);
};

const messageCtx: NavContextMenuPatchCallback = (children, { message }: { message?: Message; }) => {
    if (!message?.author || message.author.id === UserStore.getCurrentUser()?.id) return;
    place(children, group("message", personOf(message.author.id).name), ["report", "delete"]);
};

export default definePlugin({
    name: "FakeMod",
    description: "Add moderator options that only look real",
    authors: [{ name: "reqon", id: 497562304498368513n }],
    enabledByDefault: true,

    settings,

    /** The rank, for Reqord Settings */
    hubStatus: () => RANK_NAME[rank()],

    contextMenus: {
        "user-context": userCtx,
        "user-profile-actions": userCtx,
        "user-profile-overflow-menu": userCtx,
        "guild-context": serverCtx,
        "message": messageCtx
    }
});
