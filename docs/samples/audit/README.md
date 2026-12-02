# Synthetic OCR audit corpus

These twelve documents were authored for Docuflow AI and generated in the repository. The English and Ukrainian invoices, receipts and delivery notes use fictional names and document numbers. The five text PDFs use PDF text with Helvetica. The other seven inputs consist of two raster-only PDFs, two PNG scans and three simulated JPEG photographs. The JPEGs apply rotation, blur and compression to generated pages. The corpus contains zero photographs of actual documents.

[Reference data](../../../tests/audit-cases.ts) defines the source transcript and expected structured fields and rows separately from the parser output. [The generator](../../../scripts/ocr-audit.ts) uses Sharp and DejaVu Sans for the raster fixtures. [The audit report](../../ocr-audit.md) links to the measured results. The portfolio screenshots were captured by Playwright with synthetic accounts and documents.

Download any file in this directory and upload it to a local workspace. For reproducing OCR scores, choose the fixture's OCR language in Settings before uploading.
