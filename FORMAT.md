# Leaf Relay 1

## Input set

A public directory contains three byte streams and an expected pin file.

| Filename | Contents |
| --- | --- |
| `guide.v5` | Public Knolo V5 Knowledge Image |
| `policy.json` | Policy for reading it, matching the one in the receipt |
| `dispatch.receipt.json` | Original bytes from a Knolo CLI portable query receipt export |
| `pin.json` | Expected `sha256`, `stateRoot`, `policySha256` and `receiptSha256` values |

Use lowercase hex for the three file digests and the complete prefixed state root from Knolo. Retain exact line endings in binary and receipt files. Distribute the expected pin independently. Treat any actual screen or photo as a public copy of the data.

## File frame

The first four bytes are ASCII `SET1`. The next three unsigned 32-bit big-endian lengths describe the image, policy and receipt, in that order. Append their unmodified bytes in the same order. No filename, path or command can travel as transport metadata.

The frame limit is 262,144 bytes. Compress it as one raw DEFLATE stream. The compressed limit is 3,216 bytes. There is no automatic truncation or fallback to a remote URL.

## Tile packet

The encoder zero-pads the stream to a multiple of eight. It splits the bytes into eight equal consecutive fragments and uses the Reed–Solomon erasure library pinned in the lockfile to generate four additional fragments. Each QR code represents one binary packet using byte mode, QR version 16, error correction M and a quiet zone of four modules.

| Byte range | Field |
| --- | --- |
| 0–3 | ASCII `LFR1` |
| 4 | Zero-based tile position from 0 through 11 |
| 5 | Profile 0 |
| 6–7 | Unsigned 16-bit big-endian compressed length before padding |
| 8–39 | SHA-256 of the exact compressed bytes |
| 40–47 | First eight bytes of SHA-256 over bytes 0–39 followed by the tile payload |
| 48 onward | One fragment of length `ceil(compressed length / 8)` |

Printed numbers run from 01 through 12 in reading order. The first eight carry data. The last four provide redundancy. A decoder uses packet indices, so the arrangement and discovery order do not affect reconstruction.

## Receiver

1. Decode individual QR codes. Ignore packets with invalid lengths, profile, index, magic or fragment checks. Never combine different page IDs. Count repeated positions once and stop on conflicting copies.
2. Require eight distinct valid fragments. Reconstruct with the same library and discard padding. Check the complete compressed stream digest.
3. Inflate within the frame limit. Require all three bounded nonempty streams and no trailing frame bytes.
4. Match each stream to its expected file digest and check the receipt's guide digest and state root. The page's internal checks alone cannot establish who made the page.
5. Replay the original search through Knolo. The browser uses the core verifier on its pinned edition. The CLI uses receipt verify and cite. The demo also mounts the reconstructed guide and runs a new MCP search with the recovered reader policy.

### Multiple photos in the browser

The demonstration build reads the page ID from the Riverfair raster. The kit builder reads it from the generated packets and embeds only that ID and the expected pin values alongside reader code and notices. It places the first twelve hex characters of the ID on both the sheet and reader for matching. Recovery uses the full ID. The reader uses it to reject a different edition even on the first partial scan. It adds each selection to a temporary set of packets and replaces the current set only when all images decode and the valid packets agree. An image with no readable code contributes nothing. A repeated position cannot advance the counter. The set can hold at most 12 packets of 450 bytes each. The example crops and user photos always start separate sets.

That early page check is only a filter. Recovery still requires the complete stream check, the expected file pins and a successful receipt replay.

### Local follow-up searches

The original search displays only the returned byte ranges. A separate search accepts up to five words. It runs a new `chunk` query with all terms, relevance ranking and limit four on the recovered V5 bytes. Knolo checks both query and read decisions for the original principal before any matching chunks appear. The local result root and text are cleared when the user edits the search or changes photos. A new lookup leaves the original receipt and downloads intact.

The sample uses a conservative page size so an ordinary A4 layout can carry four redundant tiles. It does not provide secrecy or control over copying. Only use material you can share publicly.
