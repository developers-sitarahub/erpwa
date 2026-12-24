import { NextRequest, NextResponse } from "next/server";

// The only places the app stores media. Compared as full origins, so http,
// other ports and look-alike hosts are refused.
const ALLOWED_ORIGINS = new Set([
    "https://d1dojwgniwecx4.cloudfront.net",
    "https://erpwalamedia.s3.us-east-2.amazonaws.com",
]);

// Same as the gallery upload limit in the backend (gallery.routes.js).
const MAX_BYTES = 10 * 1024 * 1024;
const TIMEOUT_MS = 30_000;

function isAllowedType(contentType: string) {
    const type = contentType.split(";")[0].trim().toLowerCase();
    // SVG can run scripts when opened directly, so it is not treated as an image.
    if (type === "image/svg+xml") return false;
    return /^(image|video|audio)\/[a-z0-9.+-]+$/.test(type) || type === "application/pdf";
}

function parseAllowedUrl(value: string) {
    try {
        const url = new URL(value);
        if (url.username || url.password) return null;
        return ALLOWED_ORIGINS.has(url.origin) ? url : null;
    } catch {
        return null;
    }
}

// Content-Length can be missing, so the bytes are counted as well.
function limitBytes(maxBytes: number) {
    let total = 0;
    return new TransformStream<Uint8Array, Uint8Array>({
        transform(chunk, controller) {
            total += chunk.byteLength;
            if (total > maxBytes) {
                controller.error(new Error("Media file is too large"));
                return;
            }
            controller.enqueue(chunk);
        },
    });
}

export async function GET(req: NextRequest) {
    const value = req.nextUrl.searchParams.get("url");

    if (!value) {
        return new NextResponse("Missing URL parameters", { status: 400 });
    }

    const url = parseAllowedUrl(value);
    if (!url) {
        return new NextResponse("URL not allowed", { status: 403 });
    }

    try {
        const response = await fetch(url, {
            // Media is served directly, so any redirect is refused below.
            redirect: "manual",
            cache: "no-store",
            signal: AbortSignal.timeout(TIMEOUT_MS),
        });

        if (!response.ok || !response.body) {
            await response.body?.cancel();
            const status = response.status >= 400 ? response.status : 502;
            return new NextResponse("Failed to fetch media", { status });
        }

        const contentType = response.headers.get("content-type") || "";
        if (!isAllowedType(contentType)) {
            await response.body.cancel();
            return new NextResponse("File type not allowed", { status: 415 });
        }

        if (Number(response.headers.get("content-length")) > MAX_BYTES) {
            await response.body.cancel();
            return new NextResponse("Media file is too large", { status: 413 });
        }

        return new NextResponse(response.body.pipeThrough(limitBytes(MAX_BYTES)), {
            headers: {
                "Content-Type": contentType,
                "X-Content-Type-Options": "nosniff",
                "Content-Security-Policy": "default-src 'none'; sandbox",
            },
        });
    } catch (error) {
        console.error("Proxy error:", error);
        return new NextResponse("Failed to fetch media", { status: 502 });
    }
}
