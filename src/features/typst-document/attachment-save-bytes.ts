// Experimental byte planning only: the caller owns attachment eligibility and dispatch.
export const proposedAttachmentSaveByteLimit = 256 * 1024;

const decoder = new TextDecoder('utf-8', {fatal: true}); // Strip one leading UTF-8 signature.
const encoder = new TextEncoder();

type ByteFailure = Readonly<{kind: 'invalid-limit' | 'too-large' | 'invalid-utf8' | 'invalid-draft'}>;
type Disclosure = Readonly<{
  removesBom: boolean;
  convertsLineEndings: 'crlf' | 'cr' | 'mixed' | null;
}>;

// Opaque local proof of what was disclosed, not a receipt or authorization. Match
// the exact draft and this snapshot instance, not just the same formatting flags.
class DisclosureRequest {
  #base: object;
  #draft: string;

  constructor(base: object, draft: string) {
    this.#base = base;
    this.#draft = draft;
    Object.freeze(this);
  }

  static matches(request: DisclosureRequest, base: object, draft: string): boolean {
    return request instanceof DisclosureRequest && #base in request &&
      request.#base === base && request.#draft === draft;
  }
}

type Acknowledgment = Readonly<{accepted: boolean; request: DisclosureRequest}>;
type SaveBytePlan = ByteFailure | Readonly<
  {kind: 'no-write'} |
  {kind: 'needs-acknowledgment'; disclosure: Disclosure; request: DisclosureRequest} |
  {kind: 'ready'; bytes: Uint8Array}
>;
type SaveByteBase = Readonly<{
  kind: 'base';
  editorBaseline: string;
  copyBaseBytes: () => Uint8Array;
  plan: (draft: string, acknowledgment?: Acknowledgment) => SaveBytePlan;
}>;

export function openAttachmentSaveBytes(input: Uint8Array, byteLimit: number): ByteFailure | SaveByteBase {
  if (!Number.isSafeInteger(byteLimit) || byteLimit <= 0) return {kind: 'invalid-limit'};
  if (input.byteLength > byteLimit) return {kind: 'too-large'};

  // Do not alias the input or expose this private comparison copy.
  const baseBytes = new Uint8Array(input);
  let decoded: string;
  try { decoded = decoder.decode(baseBytes); } catch { return {kind: 'invalid-utf8'}; }
  const removesBom = baseBytes[0] === 0xef && baseBytes[1] === 0xbb && baseBytes[2] === 0xbf;
  const endings = new Set<string>();
  const editorBaseline = decoded.replace(/\r\n|\r|\n/g, ending => {
    endings.add(ending);
    return '\n';
  });
  const convertsLineEndings = endings.size > 1 ? 'mixed' : endings.has('\r\n') ? 'crlf' : endings.has('\r') ? 'cr' : null;
  const disclosure: Disclosure = Object.freeze({removesBom, convertsLineEndings});
  const baseIdentity = {};

  return Object.freeze({
    kind: 'base' as const,
    editorBaseline,
    copyBaseBytes: () => baseBytes.slice(),
    plan(draft: string, acknowledgment?: Acknowledgment): SaveBytePlan {
      if (draft === editorBaseline) return {kind: 'no-write'};
      if (draft.length > byteLimit) return {kind: 'too-large'};
      // Enforce LF/no BOM without silently editing the draft. An interior U+FEFF
      // is content; at the start its encoding is indistinguishable from a BOM.
      if (draft.startsWith('\uFEFF') || draft.includes('\r')) return {kind: 'invalid-draft'};
      let size = 0;
      for (const scalar of draft) {
        const code = scalar.codePointAt(0)!;
        if (code >= 0xd800 && code <= 0xdfff) return {kind: 'invalid-draft'};
        size += code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4;
        if (size > byteLimit) return {kind: 'too-large'};
      }
      const bytes = encoder.encode(draft);
      if (bytes.length === baseBytes.length && bytes.every((byte, i) => byte === baseBytes[i])) {
        return {kind: 'no-write'};
      }
      if ((removesBom || convertsLineEndings !== null) &&
          (acknowledgment?.accepted !== true || !DisclosureRequest.matches(acknowledgment.request, baseIdentity, draft))) {
        return {kind: 'needs-acknowledgment', disclosure, request: new DisclosureRequest(baseIdentity, draft)};
      }
      return {kind: 'ready', bytes};
    },
  });
}
