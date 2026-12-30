/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { FormSwitch } from "@components/FormSwitch";
import { Message, ModalAction, RenderModalProps } from "@vencord/discord-types";
import { ChannelStore, Modal, openModal, TextArea, UserStore, useState } from "@webpack/common";

import { DateField } from "../_shared/DateField";
import { FilesField, PickedFile } from "../_shared/files";
import { LockIcon, PersonIcon, ReplyIcon } from "../_shared/icons";
import { remember } from "../_shared/undo";
import { addMessage, isFake, removeMessage, Reply } from "./store";
import { cl } from "./styles";

const pad = (n: number) => String(n).padStart(2, "0");

/** Date -> the "YYYY-MM-DDTHH:mm:ss" local time string the date and time boxes want */
function toInputValue(date: Date) {
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
        + `T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

function fromInputValue(value: string) {
    const date = new Date(value);
    return isNaN(date.getTime()) ? null : date;
}


function Chip({ onClick, children, wide }: { onClick(): void; children: string; wide?: boolean; }) {
    return (
        <button className={cl("chip", wide ? "chip-wide" : "")} onClick={onClick}>
            {children}
        </button>
    );
}

/** The day from Discord's own calendar, and the time beside it - the seconds are kept as they were */
function DateTimeField({ value, onChange }: { value: string; onChange(next: string): void; }) {
    const at = new Date(value);
    const ms = isNaN(at.getTime()) ? Date.now() : at.getTime();

    return <DateField value={ms} withTime maxToday={false} onChange={next => onChange(toInputValue(new Date(next)))} />;
}

/** Somebody the message could be from, as a button with their face on it */
function Person({ id, on, onPick }: { id: string; on: boolean; onPick(): void; }) {
    const user: any = UserStore.getUser(id);
    const me = id === UserStore.getCurrentUser()?.id;

    return (
        <button className={cl("choice", on ? "choice-on" : "")} onClick={onPick}>
            {user
                ? <img src={user.getAvatarURL?.(undefined, 64)} alt="" />
                : <div className={cl("choice-blank")}><PersonIcon height={16} width={16} /></div>}
            <div className={cl("choice-text")}>
                <div className={cl("choice-name")}>{user?.globalName ?? user?.username ?? "Unknown user"}</div>
                <div className={cl("choice-detail")}>{me ? "You" : user ? "@" + user.username : id}</div>
            </div>
        </button>
    );
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const OFFSETS = [
    { label: "-1d", ms: -DAY },
    { label: "-1h", ms: -HOUR },
    { label: "-5m", ms: -5 * MINUTE },
    { label: "+5m", ms: 5 * MINUTE },
    { label: "+1h", ms: HOUR },
    { label: "+1d", ms: DAY }
];

/** Past this many, a row of faces stops being a quick pick and becomes a wall */
const MOST_PEOPLE = 6;

export interface Seed {
    channelId: string;
    /** who it should look like it came from, when there is somebody obvious */
    authorId?: string;
    /** the moment it should sit at, when there is one worth starting from */
    sentAt?: number;
    /** the message it was opened on, which it can be a reply to */
    replyTo?: Message;
    /** whether it starts as a reply to that message - Fake Reply, rather than Add */
    reply?: boolean;
}

/** What is kept of the message replied to: enough to draw the line above the reply */
function replyOf(message: Message, ping: boolean): Reply {
    const fake = isFake(message.channel_id, message.id);
    return {
        messageId: message.id,
        authorId: message.author?.id,
        content: message.content ?? "",
        sentAt: new Date(message.timestamp as any).getTime(),
        // a fake one's files are read from it each time; a real one's are Discord's own
        attachments: !fake && message.attachments?.length ? message.attachments.map((one: any) => ({ ...one })) : undefined,
        ping: ping || undefined
    };
}

/** The message being replied to, the way Discord shows it above a reply */
function ReplyingTo({ message }: { message: Message; }) {
    const user: any = UserStore.getUser(message.author?.id) ?? message.author;
    const text = message.content || (message.attachments?.length ? "Click to see attachment" : "a message");
    return (
        <div className={cl("reply")}>
            <ReplyIcon height={16} width={16} />
            {user?.getAvatarURL && <img src={user.getAvatarURL(undefined, 32)} alt="" />}
            <span className={cl("reply-name")}>{user?.globalName ?? user?.username ?? "Unknown user"}</span>
            <span className={cl("reply-text")}>{text}</span>
        </div>
    );
}

function AddMessageModal({ rootProps, seed }: { rootProps: RenderModalProps; seed: Seed; }) {
    const me: any = UserStore.getCurrentUser();
    const channel: any = ChannelStore.getChannel(seed.channelId);

    // Everybody it would be natural for a message here to be from: the people in the
    // conversation, whoever wrote the message this was opened on, and you.
    const people = [...new Set<string>(
        [seed.authorId, ...(channel?.recipients ?? []), me?.id].filter(Boolean)
    )].slice(0, MOST_PEOPLE);

    // A reply is usually the other side answering: to your message it is from them, to theirs
    // it is from you
    const answerer = seed.replyTo?.author?.id === me?.id ? people.find(id => id !== me?.id) : me?.id;
    const [authorId, setAuthorId] = useState((seed.reply ? answerer : seed.authorId) ?? people[0] ?? me?.id ?? "");
    const [replying, setReplying] = useState(!!seed.reply && !!seed.replyTo);
    const [ping, setPing] = useState(true);
    const [other, setOther] = useState(false);
    const [content, setContent] = useState("");
    const [files, setFiles] = useState<PickedFile[]>([]);
    const [sentAt, setSentAt] = useState(toInputValue(new Date(seed.sentAt ?? Date.now())));
    const [edited, setEdited] = useState(false);
    const [highlight, setHighlight] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const typedUser: any = other && authorId ? UserStore.getUser(authorId) : null;

    const nudge = (ms: number) => {
        const date = fromInputValue(sentAt);
        if (date) setSentAt(toInputValue(new Date(date.getTime() + ms)));
    };

    const add = () => {
        const when = fromInputValue(sentAt);
        if (!when) return setError("Pick a valid date and time.");
        if (!authorId.trim()) return setError("Choose who the message is from.");
        if (!content.trim() && !files.length) return setError("Type what the message says, or add a file.");

        const made = addMessage({
            channelId: seed.channelId,
            authorId: authorId.trim(),
            content,
            sentAt: when.getTime(),
            edited: edited || undefined,
            highlight: highlight || undefined,
            files: files.length ? files : undefined,
            reply: replying && seed.replyTo ? replyOf(seed.replyTo, ping) : undefined
        });
        remember("Add Fake Message", () => removeMessage(made.channelId, made.id));

        rootProps.onClose();
    };

    const actions: ModalAction[] = [
        { text: replying ? "Add Reply" : "Add Message", variant: "primary", onClick: add },
        { text: "Cancel", variant: "secondary", onClick: rootProps.onClose }
    ];

    return (
        <Modal
            {...rootProps}
            size="md"
            title={replying ? "Fake Reply" : "Add Fake Message"}
            notice={error ? { message: error, type: "critical" } : undefined}
            actions={actions}
        >
            {seed.replyTo && (
                <section className={cl("section")}>
                    <h3 className={cl("label")}>Reply</h3>
                    <div className={cl("card")}>
                        <FormSwitch
                            className={cl("switch")}
                            title="Reply to this message"
                            description={<ReplyingTo message={seed.replyTo} />}
                            value={replying}
                            onChange={setReplying}
                            hideBorder
                        />
                        {replying && (
                            <>
                                <div className={cl("divider")} />
                                <FormSwitch
                                    className={cl("switch")}
                                    title="Mention them"
                                    description={"Discord's \"@ On\": the reply mentions who it answers"}
                                    value={ping}
                                    onChange={setPing}
                                    hideBorder
                                />
                            </>
                        )}
                    </div>
                </section>
            )}

            <section className={cl("section")}>
                <h3 className={cl("label")}>From</h3>
                <div className={cl("choices")}>
                    {people.map(id => (
                        <Person
                            key={id}
                            id={id}
                            on={!other && authorId === id}
                            onPick={() => {
                                setOther(false);
                                setAuthorId(id);
                                setError(null);
                            }}
                        />
                    ))}
                    <button
                        className={cl("choice", other ? "choice-on" : "")}
                        onClick={() => {
                            setOther(true);
                            setAuthorId("");
                        }}
                    >
                        <div className={cl("choice-blank")}><PersonIcon height={16} width={16} /></div>
                        <div className={cl("choice-text")}>
                            <div className={cl("choice-name")}>Someone else</div>
                            <div className={cl("choice-detail")}>By user ID</div>
                        </div>
                    </button>
                </div>

                {other && (
                    <>
                        <div className={cl("line")}>
                            <input
                                type="text"
                                inputMode="numeric"
                                className={cl("input")}
                                value={authorId}
                                placeholder="User ID"
                                autoFocus
                                onChange={e => {
                                    setAuthorId(e.currentTarget.value.replace(/[^0-9]/g, ""));
                                    setError(null);
                                }}
                            />
                        </div>
                        <div className={cl("hint")}>
                            {typedUser
                                ? `From ${typedUser.globalName ?? typedUser.username} (@${typedUser.username})`
                                : "Right-click a person and choose Copy User ID. The name appears once Discord has loaded them."}
                        </div>
                    </>
                )}
            </section>

            <section className={cl("section")}>
                <h3 className={cl("label")}>Sent</h3>
                <DateTimeField
                    value={sentAt}
                    onChange={next => {
                        setSentAt(next);
                        setError(null);
                    }}
                />
                <div className={cl("shifts")}>
                    {OFFSETS.map(({ label, ms }) => (
                        <Chip key={label} onClick={() => nudge(ms)}>{label}</Chip>
                    ))}
                    <Chip wide onClick={() => setSentAt(toInputValue(new Date()))}>Now</Chip>
                </div>
            </section>

            <section className={cl("section")}>
                <h3 className={cl("label")}>Appearance</h3>
                <div className={cl("card")}>
                    <FormSwitch
                        className={cl("switch")}
                        title="Highlighted message"
                        description="Looks as if it mentioned you"
                        value={highlight}
                        onChange={setHighlight}
                        hideBorder
                    />

                    <div className={cl("divider")} />

                    <FormSwitch
                        className={cl("switch")}
                        title={"Show \"(edited)\" tag"}
                        description="Adds the edited marker"
                        value={edited}
                        onChange={setEdited}
                        hideBorder
                    />
                </div>
            </section>

            <section className={cl("section", "section-last")}>
                <h3 className={cl("label")}>Message</h3>
                <TextArea
                    value={content}
                    onChange={(next: string) => {
                        setContent(next);
                        setError(null);
                    }}
                    placeholder="What the message says (markdown works)"
                    rows={3}
                    autosize
                    onKeyDown={(e: React.KeyboardEvent) => {
                        if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) add();
                    }}
                />

                <h3 className={cl("label")} style={{ marginTop: 16 }}>Pictures and files</h3>
                <FilesField files={files} onChange={setFiles} onError={setError} />
                <div className={cl("hint")}>Pick them, paste them or drop them here.</div>

                <div className={cl("footnote")}>
                    <LockIcon height={14} width={14} />
                    <span>Only you see this message. Nothing is sent to Discord.</span>
                </div>
            </section>
        </Modal>
    );
}

export const openAddMessage = (seed: Seed) =>
    openModal(rootProps => <AddMessageModal rootProps={rootProps} seed={seed} />);
