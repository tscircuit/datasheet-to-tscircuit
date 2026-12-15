# TPS63001 capacitor-selection evidence

`tps63001-page-12.pdf` is page 12 extracted without rewriting the page content from TI's TPS6300x Rev. C datasheet: https://www.ti.com/lit/ds/symlink/tps63001.pdf . The excerpt is one PDF page, so its local page number is 1. It documents VIN-to-PGND and VOUT-to-PGND capacitor recommendations. Values are quoted only as source evidence; this feature does not create capacitance limits.

The test catalog uses the DRC physical pin table (original page 3) and land pattern (original page 24): pins 1 VOUT, 3 PGND, 5 VIN and 8 VINA, with exposed pad 11. These geometry inputs provide realistic package identities for requirement tests; the existing independent geometry pipeline owns full geometry verification.

SHA-256 of the downloaded source: `9cac9b7c360f493fcd5a765c25718ce6df4fc26134e7d7ca39ced0dcfc760b95`.
SHA-256 of the committed excerpt: `94465f704d54a9e803d78a0ad7ed4390973926e0044eade5c7d07c810d1491ef`.
