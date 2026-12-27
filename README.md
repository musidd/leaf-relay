# Leaf Relay

**Take away a column of QR codes. Recover the complete Knolo handbook and replay the search that sent it.**

[Try the local reader](https://leaf-relay.mu-sidd.chatgpt.site/) · [Print the A4 sheet](paper/riverfair.pdf) · [Inspect the recorded proof](fixture/verified.json) · [Make your own sheet](#make-a-sheet-for-your-own-notes) · [Read the transport format](FORMAT.md)

A volunteer returns three sealed blue cartons and two loose clips. Older cartons contain six clips, newer ones eight. The packing request says 26. The crew has a sheet, a reader and no connection to the warehouse.

Leaf Relay puts the actual V5 image, reader policy and exported query receipt in the ink. Each of the 12 QR codes carries a fragment of the files. Any eight distinct readable tiles reconstruct this edition. There is no URL in the codes, and the reader needs no retrieval service.

## Try it in a minute

1. Open the [reader](https://leaf-relay.mu-sidd.chatgpt.site/). The middle column starts covered. Choose **Recover guide**. The reader blanks those pixels before it runs barcode detection.
2. Expand **Inspect the evidence**. Download the recovered files or compare the recorded receipt and state root with [the pinned edition](fixture/pin.json).
3. Cover one more tile and retry. With seven tiles the reader stops and clears the last result. Uncover a different tile and try again.
4. Choose **Try two close-ups**. The top left corner yields four codes and no answer. **Scan second close-up** reads four more from the bottom right corner. The reader uses the pixels of each crop and combines the eight positions. **Start over** clears the set.
5. **Save reader** creates a self-contained HTML file with the QR raster, expected pins, decoder and verification code. It excludes your photos and the current results. Open it offline. **Print sheet** always prints an intact page.

After recovery, use **Search this copy** for `closeout` or `TERN6`. Try words you choose. The browser calls `verifyKnoloReceiptBundleV1` in `@knolo/core` and displays the byte range from the verified search. The Node demo also starts a fresh MCP server using only the recovered guide and policy.

## Run it from a checkout

Use Node 22.13 or newer and npm. The published run used Node 24.15.0 on Windows. Installation needs the npm registry. The demo and tests run locally after installation.

```sh
npm ci --ignore-scripts --no-audit --no-fund
npm run demo
npm test
```

The demo reads [the raster](paper/riverfair.png), removes the middle column, decodes tiles 01, 03, 04, 06, 07, 09, 10 and 12, and checks the three file pins. It replays the original receipt with the CLI. It then mounts the recovered image in a temporary directory, calls `knolo_search` over stdio and exports, verifies and cites a fresh receipt. No model or account is required.

For three intact cartons stamped TERN8 the count is **3 × 8 + 2 = 26**. A TERN6 stamp changes that result. The arithmetic and the physical observations belong to the example. A receipt checks the recorded search against its pinned corpus. It cannot validate an inventory count, the accuracy of a source, its freshness or the identity of the publisher.

## Make a sheet for your own notes

A volunteer at the seed swap can take a printed guide and an empty reader to a stall with no signal. Try this from a checkout after the install above.

```sh
node src/leaf.mjs kit examples/swap.json swap-kit
```

1. Open `swap-kit/reader.html` in a current browser. It starts at **0 of 12**. You can disconnect before opening it.
2. Choose **Add photos**. Open `top-left.png` and then `bottom-right.png` from the same folder. Each contributes four codes. The recorded search for `lastcall` explains when to take the basket off the table.
3. Under **Search this copy**, try `overflow tray`. The second tray goes behind the first. This comes from a different card in the recovered image. **Inspect the evidence** still refers to `lastcall`.
4. For the actual handoff, give the crew the **reader.html** file from a trusted source and print **sheet.pdf** on A4. Compare the 12-character edition in the reader with the footer. Collect photos from the page in place of the test images. A fresh build has a new receipt even when the notes stay the same.

### Publish another edition

Copy [examples/swap.json](examples/swap.json) and replace its three fields. Give the command your JSON path and an unused destination folder. Review every note before you print. Anyone with eight readable codes can copy the contents.

| Field | What to put in it |
| --- | --- |
| `title` | A short PDF label in printable ASCII, at most 28 characters. Shorten wide labels if needed. |
| `query` | One word in the notes, 2–32 ASCII letters or digits. The publisher records a real MCP search for this word. |
| `notes` | One to four short strings of public text. These are the documents. The publisher never follows paths in the JSON. |

The input is one regular UTF-8 JSON file up to 16 KiB. One sheet fits **3,216 compressed bytes** including the image, policy and receipt. Start small. If it overflows, cut a note or shorten the text. The builder reports space used and checks the two sample views before creating the destination.

The kit includes the two handoff files, the two practice images, the guide, reader policy, original receipt, pins, verify output and citation. The publisher uses a temporary files-only box. The matching reader contains application code and fingerprints. It has no note text, receipt or page image. The printed label is supplied by the publisher and sits outside the verified content. Keep your full `pin.json` as an independent reference.

For an independent check from the checkout, use the exported receipt and image.

```sh
node node_modules/@knolo/cli/bin/knolo.mjs receipt verify swap-kit/dispatch.receipt.json --pack swap-kit/guide.v5
node node_modules/@knolo/cli/bin/knolo.mjs receipt cite swap-kit/dispatch.receipt.json --pack swap-kit/guide.v5
```

The reader can find up to four chunks matching all of one to five words. Knolo core checks query and read permissions against the recovered policy. The result root underneath the matches belongs to the local query. Only the original MCP search has an exported receipt.

## Reproduce the published receipt

The printable edition uses `@knolo/box v0.1.2`, `@knolo/core v6.2.4`, `@knolo/mcp v0.2.4`, `@knolo/tools v0.2.2` and `@knolo/cli v6.2.11`.

```sh
node node_modules/@knolo/cli/bin/knolo.mjs receipt verify fixture/dispatch.receipt.json --pack fixture/guide.v5
node node_modules/@knolo/cli/bin/knolo.mjs receipt cite fixture/dispatch.receipt.json --pack fixture/guide.v5
```

| Published value | Exact output |
| --- | --- |
| Image SHA-256 | `7721bed3b547ff1013e4fb8cb8a6435540ae4c37b3a3089bf6cf48ca30d0da1c` |
| State root | `sha256-c3be8a39cd2712aa5e308dd5207ca84828290d3741cd73549680430d9e51920e` |
| Receipt | `qr_74b6cc3d51cb40118d97f474` |
| Verification | `ok=true`, `record-and-replay`, `allow` |
| Citation | `sha256-d6e6adbab3f3df7c625519687265ffd40902b91afc117411c86fdb7ac8b6e48f` |

[Receipt bundle](fixture/dispatch.receipt.json) · [Verify output](fixture/verified.json) · [Cite output](fixture/citation.json) · [Reader policy](fixture/policy.json)

## Use a photo, a new edition or your own small pack

For this edition, print the [A4 page](paper/riverfair.pdf) and choose **Add photos** in the browser. If glare covers part of the sheet, take a close-up of a few complete tiles at a time. Leave a white border around each code. The grid marks what the reader has found, in the order of the printed page. Add another view of unchecked positions until eight are marked. Overlap is fine.

Choose 1 to 12 PNG or JPEG files per selection, each up to 20 MiB and 20 megapixels. The reader handles them one at a time on your device and keeps the distinct tile packets in memory. A failed selection leaves the previous set intact and clears any displayed answer. Choosing a photo starts a separate set from the examples. **Start over**, **Show all** and **Cover a column** discard the set.

```sh
node src/leaf.mjs read fixture/pin.json recovered paper/riverfair.png
node src/leaf.mjs build new-edition
node src/leaf.mjs press fixture reprint.pdf
node reader/build.mjs offline.html
```

- **read** accepts one to twelve JPEG or PNG scans of one edition. Replace the last argument with your photo or several overlapping photos. Repeated tiles count once. The receiver checks the expected pin file and the receipt before writing a new folder. Obtain the expected pins separately from a trusted publisher.
- **build** creates an isolated publisher with exactly [three fictional notes](notes/). Only the files scope is populated. It builds a fresh box, mounts the image and exports the search receipt before printing. The image pin is reproducible. A fresh receipt gets its own ID, time and bundle digest. Keep that page with its new pins.
- **press** accepts a folder in the [documented format](FORMAT.md) and a fresh PDF filename. It checks the externally supplied pins, policy and query receipt against the guide. Use public material only. Printed data can be read by anyone holding a copy.
- **reader/build.mjs** bundles this particular Riverfair edition for local browser use. It reads the page raster and pin file, without importing any of the three payload files. For a new edition, use the browser reader that the kit command creates alongside the sheet.

## What was tested

The [kit tests](test/kit.test.mjs) build an unrelated guide, recover two views, verify the recorded query and use the restored image to answer a new one. They check wrong editions, bad inputs, the one-page size limit and an independent render of the new PDF when Poppler is available.

The four [close-up tests](test/views.test.mjs) decode two separate corners of the page in both orders and verify the original receipt. They also check duplicate and damaged tiles, page mismatches, a failure partway through a selection and sequential processing of 12 views. To run these alone, use `node --test test/views.test.mjs`.

The tests cover all 495 eight-tile subsets **after** barcode decoding of the printed raster. They also cover blanking pixels before the scan, seven-tile refusal, repeats, damaged tile bytes, mismatched editions, incorrect expected pins, bounded decompression and clean receiver replay. A separate MCP test asks for `closeout`, a different query from the one on paper. This demonstrates that the complete guide survived.

Six simulated JPEG views add skew, scale changes, rotation and uneven light. With Poppler's `pdftoppm` on PATH the suite also renders the PDF from scratch and recovers it with one column blanked. That check skips when the executable is absent. These are digital tests. Physical camera and printer performance remains unmeasured.

The page fits at most **3,216 compressed bytes**. The published Riverfair edition uses 2,940. The reader needs readable tiles, so blur and glare can make an intact sheet fail. Larger guides belong on a different carrier.

## Credits

This is an independent, AI-built Lane 3 entry for the [Knolo challenge](https://github.com/HiveForensics-AI/knolo-core/issues/294). All business names, quantities and examples in the guide are fictional. Code, notes and the sample pack are offered under [Apache-2.0](LICENSE). See [notices](NOTICE.md) for the libraries used.
