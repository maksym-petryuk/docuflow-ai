# OCR and extraction audit

The same 12 synthetic inputs were used for the baseline and the final run. The language preference was set to English or Ukrainian per fixture. Five files provided embedded PDF text. Seven required OCR, including two image-only PDFs, two PNG scans and three JPEG simulations of photographed paper.

| Metric                                                                               |         Baseline |                Final |
| ------------------------------------------------------------------------------------ | ---------------: | -------------------: |
| Exact metadata values across all inputs, including document type and expected blanks |           78/108 |          **103/108** |
| Exact metadata values on OCR inputs                                                  |            45/63 |            **58/63** |
| Exact metadata values on text PDFs                                                   |            33/45 |            **45/45** |
| Exact line-item tables                                                               |             7/12 |            **11/12** |
| Exact complete extraction                                                            |             0/12 |             **8/12** |
| OCR character error rate                                                             | 22/1,085 (2.03%) | **22/1,085 (2.03%)** |

Character error rate (CER) is the total character-level edit distance divided by the total number of reference characters after Unicode NFC normalization and whitespace collapsing. Case, digits and punctuation participate in the comparison. The 5 text PDFs are excluded from OCR CER and returned 0 edits over 920 characters. Each document contributes nine metadata checks. An exact item table requires every row, value and row order to match. The baseline and final audit used the same Tesseract models and language settings. On this corpus, the change improved parsing while OCR CER stayed at 2.03%. The corpus also informed parser development, so these results describe this sample rather than performance on an unseen or customer dataset.

| Fixture                                                                                     | Input           | OCR edits / reference characters | Exact metadata | Exact items | Differences                                                                                                                                    |
| ------------------------------------------------------------------------------------------- | --------------- | -------------------------------: | -------------: | :---------: | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| [01](samples/audit/01-us-invoice.pdf) US invoice                                            | PDF text        |                                — |            9/9 |     Yes     |                                                                                                                                                |
| [02](samples/audit/02-euro-invoice.pdf) EUR invoice                                         | PDF text        |                                — |            9/9 |     Yes     |                                                                                                                                                |
| [03](samples/audit/03-uk-invoice.png) Ukrainian invoice                                     | PNG scan        |                            4/191 |            9/9 |     Yes     | UAH recovered from the amount suffix `грн`                                                                                                     |
| [04](samples/audit/04-uk-receipt-scan.pdf) Ukrainian receipt                                | Scanned PDF     |                            1/168 |            8/9 |     Yes     | Latin `K` became Cyrillic `К`                                                                                                                  |
| [05](samples/audit/05-us-receipt-photo.jpg) US receipt                                      | Simulated photo |                            0/154 |            9/9 |     Yes     |                                                                                                                                                |
| [06](samples/audit/06-uk-delivery.pdf) Ukrainian delivery note                              | Scanned PDF     |                            6/168 |            7/9 |     Yes     | `DN-602` became `0ОМ-602`. Currency text was unreadable and stayed blank                                                                       |
| [07](samples/audit/07-english-delivery.pdf) English delivery note                           | PDF text        |                                — |            9/9 |     Yes     |                                                                                                                                                |
| [08](samples/audit/08-credit-invoice.pdf) Credit invoice                                    | PDF text        |                                — |            9/9 |     Yes     |                                                                                                                                                |
| [09](samples/audit/09-uk-invoice-photo.jpg) Ukrainian invoice                               | Simulated photo |                            6/191 |            8/9 |     Yes     | The corrupted document number stayed blank                                                                                                     |
| [10](samples/audit/10-euro-receipt-png.png) EUR receipt                                     | PNG scan        |                            0/102 |            9/9 |     Yes     |                                                                                                                                                |
| [11](samples/audit/11-packing-note.pdf) Unpriced packing note                               | PDF text        |                                — |            9/9 |     Yes     |                                                                                                                                                |
| [12](samples/audit/12-ambiguous-receipt-photo.jpg) Receipt with ambiguous date and currency | Simulated photo |                            5/111 |            8/9 |     No      | Supplier output changed case. The damaged separator prevented capturing the item row. The ambiguous date and currency stayed blank as expected |

## Default bilingual profile

The same corpus was rerun with the application's default English + Ukrainian OCR setting. On the seven OCR inputs there were 51 edits over 1,085 characters (**4.70% CER**), 56/63 exact metadata values, 6/7 exact item tables and 2/7 exact full extractions. Across all 12 files the metadata result was 101/108. Some Ukrainian headings and identifiers were transcribed with Latin lookalikes. A single-language preference can reduce these errors when the input language is known.

[Baseline JSON](ocr-baseline.json), [final JSON](ocr-results.json) and the [bilingual JSON](ocr-bilingual.json) include each original transcript, OCR transcript, confidence as returned by Tesseract, per-field expected and actual data, and full expected and actual item rows. From the project root, with Node, dependencies and Poppler installed:

```sh
npm run audit:ocr
npm run audit:ocr -- --bilingual
```

This uses the checked-in fixture bytes and rewrites `docs/ocr-results.json` or `docs/ocr-bilingual.json`. Add `-- --generate` only when regenerating the corpus. Different font or OCR environments can affect a regenerated fixture or its output.
