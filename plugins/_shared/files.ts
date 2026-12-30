/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import "./files.css";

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
    if (typeof HTMLMediaElement === "undefined") return;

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

export function addressOf(file: PickedFile): string {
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
