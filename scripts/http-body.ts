import { createHash } from "node:crypto";

/**
 * Source responses are hashed as received and decoded only with a known character set.
 * `Response.text()` always assumes UTF-8 and silently inserts U+FFFD for other encodings,
 * which made Rotterdam's single-byte WFS output lossy before the raw file was written.
 */
export type DecodedBody = {
  /** SHA-256 of the exact response bytes. */
  sha256: string;
  text: string;
  /** WHATWG encoding name used for decoding, e.g. `utf-8` or `windows-1252`. */
  charset: string;
  /** Charset label declared by the response, if any. */
  declared: string | null;
};

export function sha256Bytes(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

/** Reads the charset parameter of a Content-Type header, or the XML prolog encoding. */
export function declaredCharset(contentType: string | null, bytes: Uint8Array): string | null {
  const parameter = /;\s*charset\s*=\s*"?([^";\s]+)"?/iu.exec(contentType ?? "")?.[1];
  if (parameter !== undefined) return parameter;
  const head = new TextDecoder("latin1").decode(bytes.subarray(0, 200));
  return /^\s*<\?xml[^>]*\bencoding\s*=\s*["']([^"']+)["']/u.exec(head)?.[1] ?? null;
}

function encodingName(label: string): string {
  try {
    return new TextDecoder(label).encoding;
  } catch (error) {
    throw new Error(`Unsupported source character set: ${label}`, { cause: error });
  }
}

function isValidUtf8(bytes: Uint8Array): boolean {
  try {
    new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    return true;
  } catch {
    return false;
  }
}

/**
 * Decodes response bytes strictly. An explicit per-source `override` wins over the declared
 * charset because some publishers declare the wrong one; both are reported to the caller.
 * Without either, JSON and CSV are treated as UTF-8 (RFC 8259) and invalid bytes fail loudly.
 */
export function decodeBody(
  bytes: Uint8Array,
  options: { contentType?: string | null; override?: string } = {},
): DecodedBody {
  const declared = declaredCharset(options.contentType ?? null, bytes);
  const label = options.override ?? declared ?? "utf-8";
  const charset = encodingName(label);
  const sha256 = sha256Bytes(bytes);
  if (charset === "utf-8") {
    try {
      return {
        sha256,
        text: new TextDecoder("utf-8", { fatal: true, ignoreBOM: false }).decode(bytes),
        charset,
        declared,
      };
    } catch (error) {
      throw new Error(
        `Source body is not valid UTF-8${declared === null ? " and declares no charset" : ` (declared ${declared})`}. Confirm the publisher encoding and configure an explicit charset.`,
        { cause: error },
      );
    }
  }
  if (charset !== "windows-1252")
    throw new Error(`Unsupported source character set: ${label} (${charset})`);
  // A single-byte label on a body that is valid multi-byte UTF-8 is almost certainly mislabelled
  // (Turin declares ISO-8859-1 but sends UTF-8); decoding it would create mojibake.
  if (bytes.some((b) => b >= 0x80) && isValidUtf8(bytes))
    throw new Error(
      `Source body declared as ${label} is valid multi-byte UTF-8; configure an explicit charset override.`,
    );
  // WHATWG maps ISO-8859-1 labels to windows-1252. The two differ only in 0x80–0x9F, so those
  // bytes are ambiguous unless windows-1252 was named explicitly.
  if (
    !/^(windows-1252|cp1252|x-cp1252)$/iu.test(label) &&
    bytes.some((b) => b >= 0x80 && b <= 0x9f)
  )
    throw new Error(
      `Source body declared as ${label} contains bytes 0x80–0x9F; confirm the charset.`,
    );
  const text = new TextDecoder(charset, { fatal: true }).decode(bytes);
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    const whitespace = code === 0x09 || code === 0x0a || code === 0x0d;
    if ((code < 0x20 && !whitespace) || (code >= 0x7f && code <= 0x9f))
      throw new Error(`Source body decoded as ${label} contains control characters.`);
  }
  return { sha256, text, charset, declared };
}

/** Reads a fetch response as bytes, hashes those bytes and decodes them strictly. */
export async function readBody(response: Response, override?: string): Promise<DecodedBody> {
  const bytes = new Uint8Array(await response.arrayBuffer());
  return decodeBody(bytes, {
    contentType: response.headers.get("content-type"),
    ...(override === undefined ? {} : { override }),
  });
}
