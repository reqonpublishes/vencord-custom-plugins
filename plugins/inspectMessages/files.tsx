/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import "./files.css";

import { classNameFactory } from "@api/Styles";
import { useEffect, useRef, useState } from "@webpack/common";

const cl = classNameFactory("vc-files-");

/**
 * A picture, video or other file put on a message, kept on this computer.
 *
 * The file itself is kept as text (a data URL) so it is saved and synced like everything else.
 * One that was already on a real message is only pointed at: `keep` holds that attachment's
 * id, and the message's own copy is used wherever it is there, since its link is the fresh one.
 */
export interface PickedFile {
    id: string;
    name: string;
    /** what kind of file, like "image/png" */
    type: string;
    size: number;
    width?: number;
    height?: number;
    url: string;
    /** an attachment the message already had, by its id */
    keep?: string;
}

/** Past this, a still picture is made smaller before it is kept. Discord shows it smaller anyway */
const BIG = 4 * 1024 * 1024;
/** The longest side a picture made smaller is given */
const LONGEST = 2560;

let made = 0;
/** An id shaped like Discord's, new each time */
function freshId() {
    return String(((BigInt(Date.now()) - 1420070400000n) << 22n) + BigInt(made++ % 4096));
}

const readAsUrl = (blob: Blob) => new Promise<string>((ok, fail) => {
    const reader = new FileReader();
    reader.onload = () => ok(String(reader.result));
    reader.onerror = () => fail(reader.error);
    reader.readAsDataURL(blob);
});

/** How big a picture or video is, or nothing for anything else */
function sizeOf(url: string, type: string): Promise<{ width: number; height: number; } | null> {
    return new Promise(ok => {
        if (type.startsWith("image/")) {
            const img = new Image();
            img.onload = () => ok(img.naturalWidth && img.naturalHeight ? { width: img.naturalWidth, height: img.naturalHeight } : null);
            img.onerror = () => ok(null);
            img.src = url;
        } else if (type.startsWith("video/")) {
            const video = document.createElement("video");
            video.preload = "metadata";
            video.onloadedmetadata = () => ok(video.videoWidth && video.videoHeight ? { width: video.videoWidth, height: video.videoHeight } : null);
            video.onerror = () => ok(null);
            video.src = url;
        } else ok(null);
    });
}

/** A big still picture, made smaller so keeping it does not cost much. Animated ones are left */
async function smaller(url: string, type: string, size: { width: number; height: number; }) {
    const scale = Math.min(1, LONGEST / Math.max(size.width, size.height));
    const width = Math.round(size.width * scale), height = Math.round(size.height * scale);

    const img = new Image();
    await new Promise((ok, fail) => { img.onload = ok; img.onerror = fail; img.src = url; });

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    canvas.getContext("2d")!.drawImage(img, 0, 0, width, height);

    const keepsClear = type === "image/png";
    const out = canvas.toDataURL(keepsClear ? "image/webp" : "image/jpeg", 0.92);
    return { url: out, type: keepsClear ? "image/webp" : "image/jpeg", width, height };
}

/** Files from the picker, a paste or a drop, ready to put on a message */
export async function readFiles(list: Iterable<File>): Promise<PickedFile[]> {
    const out: PickedFile[] = [];

    for (const file of list) {
        let url = await readAsUrl(file);
        let type = file.type || "application/octet-stream";
        let name = file.name || (type.startsWith("image/") ? "image." + (type.split("/")[1] || "png") : "file");
        let size = file.size;
        let dims = await sizeOf(url, type);

        if (dims && type.startsWith("image/") && type !== "image/gif" && file.size > BIG) {
            try {
                const small = await smaller(url, type, dims);
                url = small.url;
                type = small.type;
                dims = { width: small.width, height: small.height };
                name = name.replace(/\.[^.]*$/, "") + (type === "image/webp" ? ".webp" : ".jpg");
                size = Math.round(url.length * 0.75);
            } catch { /* kept as it was */ }
        }

        out.push({ id: freshId(), name, type, size, url, ...dims });
    }

    return out;
}

/** An attachment a message already has, as one of these, so it can be kept, moved or taken off */
export function fromAttachment(attachment: any): PickedFile {
    return {
        id: String(attachment.id),
        keep: String(attachment.id),
        name: attachment.filename ?? "file",
        type: attachment.content_type ?? attachment.contentType ?? "",
        size: attachment.size ?? 0,
        width: attachment.width ?? undefined,
        height: attachment.height ?? undefined,
        url: attachment.proxy_url ?? attachment.url ?? ""
    };
}

/**
 * The address Discord is given for a kept file.
 *
 * A local address made from it rather than the text itself: Discord leaves those alone instead
 * of asking its image server to resize them, and a message holds a short address rather than
 * the whole file. Made once per file and reused.
 */
const addresses = new Map<string, string>();

/**
 * Discord adds resize settings to a picture's address (`?format=webp&width=...`) for its image
 * server. A local address with those on it points at nothing, so they are taken back off right
 * where the address is handed to the picture. Only local addresses are touched - Discord never
 * puts settings on one of its own.
 */
function keepLocalAddresses() {
    const w = window as any;
    if (w.__vcLocalAddresses || typeof HTMLMediaElement === "undefined") return;
    w.__vcLocalAddresses = true;

    const clean = (value: any) => typeof value === "string" && value.startsWith("blob:") && value.includes("?")
        ? value.slice(0, value.indexOf("?"))
        : value;

    for (const [proto, names] of [[HTMLImageElement.prototype, ["src"]], [HTMLMediaElement.prototype, ["src"]], [HTMLVideoElement.prototype, ["poster"]]] as const) {
        for (const name of names) {
            const real = Object.getOwnPropertyDescriptor(proto, name);
            if (!real?.set) continue;
            Object.defineProperty(proto, name, {
                ...real,
                set(value: any) { real.set!.call(this, clean(value)); }
            });
        }
    }

    const setAttribute = Element.prototype.setAttribute;
    Element.prototype.setAttribute = function (name: string, value: string) {
        return setAttribute.call(this, name, name === "src" || name === "poster" ? clean(value) : value);
    };
}
keepLocalAddresses();
function addressOf(file: PickedFile): string {
    if (!file.url.startsWith("data:")) return file.url;

    const key = file.id + ":" + file.url.length;
    let address = addresses.get(key);
    if (address) return address;

    try {
        const [head, body] = file.url.split(",", 2);
        const type = head.match(/^data:([^;,]*)/)?.[1] || file.type;
        const text = head.includes(";base64") ? atob(body) : decodeURIComponent(body);
        const bytes = new Uint8Array(text.length);
        for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i);
        address = URL.createObjectURL(new Blob([bytes], { type }));
    } catch {
        address = file.url;
    }

    addresses.set(key, address);
    return address;
}

/** One of these, in the shape a message from Discord carries its attachments */
export function asAttachment(file: PickedFile) {
    const url = addressOf(file);
    return {
        id: file.id,
        filename: file.name,
        size: file.size,
        url,
        proxy_url: url,
        content_type: file.type || undefined,
        // Discord covers a picture its scan has not looked at with "may contain sensitive
        // content". -1 is what it gives the pictures you send, which are never covered.
        content_scan_version: -1,
        ...(file.width && file.height ? { width: file.width, height: file.height } : {})
    };
}

/**
 * The attachments a message shows: the list picked, in its order.
 * One kept from the message itself comes from what the message has now, where it is there.
 */
export function attachmentsFor(files: PickedFile[], real: any[] | undefined): any[] {
    return files.map(file => {
        if (file.keep) {
            const now = real?.find(one => String(one?.id) === file.keep);
            if (now) return now;
        }
        return asAttachment(file);
    });
}

const kb = (size: number) => size >= 1024 * 1024 ? (size / 1024 / 1024).toFixed(1) + " MB" : Math.max(1, Math.round(size / 1024)) + " KB";

/** What a tile being dragged to a new place carries, so it is never taken for a dropped file */
const MOVING = "application/x-vc-file";

interface TileProps {
    file: PickedFile;
    place: number;
    count: number;
    moving: boolean;
    onRemove(): void;
    onMove(by: number): void;
    onDragStart(e: React.DragEvent): void;
    onDragOver(e: React.DragEvent): void;
    onDragEnd(): void;
}

function Tile({ file, place, count, moving, onRemove, onMove, onDragStart, onDragOver, onDragEnd }: TileProps) {
    const picture = file.type.startsWith("image/");
    const video = file.type.startsWith("video/");

    return (
        <div
            className={cl("tile", moving ? "tile-moving" : "")}
            title={`${file.name} - ${kb(file.size)}${count > 1 ? " - drag to move it" : ""}`}
            draggable={count > 1}
            onDragStart={onDragStart}
            onDragOver={onDragOver}
            onDragEnd={onDragEnd}
        >
            {picture && <img src={addressOf(file)} alt="" draggable={false} />}
            {video && <video src={addressOf(file)} muted preload="metadata" />}
            {!picture && !video && (
                <div className={cl("doc")}>
                    <span className={cl("doc-kind")}>{(file.name.split(".").pop() ?? "file").slice(0, 4).toUpperCase()}</span>
                    <span className={cl("doc-name")}>{file.name}</span>
                </div>
            )}
            {count > 1 && <span className={cl("place")}>{place + 1}</span>}
            <button className={cl("remove")} aria-label={"Remove " + file.name} onClick={onRemove}>×</button>
            {count > 1 && (
                <div className={cl("moves")}>
                    <button className={cl("move")} aria-label="Move earlier" disabled={place === 0} onClick={() => onMove(-1)}>‹</button>
                    <button className={cl("move")} aria-label="Move later" disabled={place === count - 1} onClick={() => onMove(1)}>›</button>
                </div>
            )}
        </div>
    );
}

/** The list with one file moved to another place */
function moved(files: PickedFile[], id: string, to: number) {
    const from = files.findIndex(one => one.id === id);
    if (from === -1 || to < 0 || to >= files.length || from === to) return files;
    const next = [...files];
    next.splice(to, 0, ...next.splice(from, 1));
    return next;
}

/**
 * Pictures, videos and files to put on a message: pick them, paste them or drop them here.
 * Shown in the order they will be on the message - drag one, or use its arrows, to move it.
 */
export function FilesField({ files, onChange, onError }: { files: PickedFile[]; onChange(next: PickedFile[]): void; onError?(text: string | null): void; }) {
    const input = useRef<HTMLInputElement>(null);
    const [over, setOver] = useState(false);
    const [moving, setMoving] = useState<string | null>(null);
    const latest = useRef(files);
    latest.current = files;

    const add = async (list: Iterable<File>) => {
        try {
            const picked = await readFiles(list);
            if (picked.length) {
                onChange([...latest.current, ...picked]);
                onError?.(null);
            }
        } catch {
            onError?.("That file could not be read.");
        }
    };

    // A picture copied anywhere can be pasted while this is open. Text pastes are left alone.
    useEffect(() => {
        const onPaste = (e: ClipboardEvent) => {
            const pasted = [...e.clipboardData?.files ?? []];
            if (!pasted.length) return;
            e.preventDefault();
            add(pasted);
        };
        document.addEventListener("paste", onPaste, true);
        return () => document.removeEventListener("paste", onPaste, true);
    }, []);

    // Kept here, so a drop never reaches Discord's own "upload to this conversation"
    const hold = (e: React.DragEvent) => {
        e.preventDefault();
        e.stopPropagation();
    };
    const isMove = (e: React.DragEvent) => e.dataTransfer.types.includes(MOVING);

    return (
        <div
            className={cl("field", over ? "field-over" : "")}
            onDragEnter={e => { hold(e); if (!isMove(e)) setOver(true); }}
            onDragOver={hold}
            onDragLeave={e => { hold(e); setOver(false); }}
            onDrop={e => {
                hold(e);
                setOver(false);
                if (isMove(e)) setMoving(null);
                else add([...e.dataTransfer.files]);
            }}
        >
            {files.map((file, place) => (
                <Tile
                    key={file.id}
                    file={file}
                    place={place}
                    count={files.length}
                    moving={moving === file.id}
                    onRemove={() => onChange(files.filter(one => one.id !== file.id))}
                    onMove={by => onChange(moved(files, file.id, place + by))}
                    onDragStart={e => {
                        e.dataTransfer.setData(MOVING, file.id);
                        e.dataTransfer.effectAllowed = "move";
                        setMoving(file.id);
                    }}
                    onDragOver={e => {
                        if (!moving || !isMove(e)) return;
                        hold(e);
                        e.dataTransfer.dropEffect = "move";
                        // moved as it is dragged over, so the order shown is the order it lands in
                        if (moving !== file.id) onChange(moved(latest.current, moving, place));
                    }}
                    onDragEnd={() => setMoving(null)}
                />
            ))}

            <button className={cl("add")} onClick={() => input.current?.click()}>
                <span className={cl("plus")}>+</span>
                <span>{files.length ? "Add more" : "Add files"}</span>
            </button>

            <input
                ref={input}
                type="file"
                multiple
                hidden
                onChange={e => {
                    const chosen = [...e.currentTarget.files ?? []];
                    e.currentTarget.value = "";
                    add(chosen);
                }}
            />
        </div>
    );
}
