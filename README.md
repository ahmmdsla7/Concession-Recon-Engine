# Concession Recon Engine (QCA4 Tools)

A client-side, multi-branch operations web app porting the **ImportDialog.html** and **Code.gs** workflow for daily Concession vs. Outbound reconciliation. All parsing, matching, and storage run locally in the browser using **SheetJS**, a **Web Worker**, and **IndexedDB**—no backend required.

## Features

- **Multi-Branch Isolation**: Switch between `QCA4` (default), `QCA2`, `QCA3`, `QCD5`, `OCE2`, `QCD7`, `QCD9`, or add any custom branch code. Each branch stores isolated Control settings, raw imports, and Ready outputs in IndexedDB.
- **3-Step Workflow**:
  1. **Import Files (`ImportDialog.html` port)**: Drag-and-drop multiple `.xlsx`, `.xls`, or `.csv` files. Filenames containing `concession` are classified as **Concession**; all others as **Outbound**.
     - *Concession*: Auto-locates the header row containing `warehouse_id` (fallback row 0), filters to the active warehouse, parses Excel serials (UTC epoch), `Date` objects (`Africa/Cairo`), `MM/DD/YYYY`, and `YYYY-MM-DD`, keeps the last **7** distinct ISO dates (`MMM dd, yyyy`), deduplicates identical normalized rows, and reports `kept`, `skippedWh`, `skippedOld`, `skippedDup`.
     - *Outbound*: Sorts files by name, aligns columns to the first file's canonical headers, skips repeated header rows, filters to the active warehouse and `process` containing `outbound` (when non-empty), normalizes timestamps to literal `YYYY-MM-DD HH:MM:SS` (handling Excel serials, `Africa/Cairo` dates, `MM/DD/YYYY AM/PM` -> 24h, and ISO strings), deduplicates by `warehouse|timestamp(0..19)|location|asin|referenceIdValue(lowercase)`, and reports `kept`, `skippedWh`, `skippedProc`, `skippedDup`.
  2. **Control & Pick Days (`Code.gs` port)**:
     - Defaults: `SORT_DESCENDING: false`, `PICK_OFFSET_SECONDS: 10` (wraps cleanly around midnight), `DAYS_PICKER_LIMIT: 7`.
     - 33 concession reasons (14 Core enabled by default), search filter, custom reason addition, automatic detection of unrecognized reasons found inside imported files, and **Reset to Defaults**.
     - Days Picker supporting `ALL` or multi-select across the latest 7 distinct dates for the active branch.
  3. **Run & Copy/Export (`processDailyData` port)**:
     - Runs inside a Web Worker with a live progress bar (no timeout limits).
     - Requires non-empty `Order ID` and `ASIN`, deduplicates Concession by case-insensitive `Order ID`, matches Outbound (`process` includes `outbound`, `referenceIdType` includes `customer_order` when present), scores `+2` exact uppercase `ASIN` + `+1` matching ISO date, and tie-breaks by smallest absolute diff vs. `shipIso` EOD (`23:59:59`).
     - Subtracts `PICK_OFFSET_SECONDS` from `pickTime` for `Ready_Builder` column 7 (`Pick Timestamp`, `HH:MM:SS`).
     - Outputs **Ready_Validation** (6 columns) and **Ready_Builder** (9 columns) with Missing-only filter, summary modal, one-click TSV copy (`quickCopyTabRows_` formatting), CSV (UTF-8 BOM), and XLSX export (single sheet or combined workbook).
- **Clear Actions & Snapshots**: `Clear Output`, `Clear Raw`, and `Clear All` per branch, plus JSON snapshot export/import for sharing between branches or devices.

## Local Development

```bash
npm install
npm run dev
```

Open `http://localhost:3000`.

### Production Build & Type Check

```bash
npm run lint
npm run build
npm run preview
```

## Deploying via GitHub + Vercel

1. Push this repository to a GitHub repository.
2. Go to [vercel.com/new](https://vercel.com/new) and import the repository.
3. Vercel automatically reads `vercel.json` (`framework: vite`, build command `npm run build`, output directory `dist`).
4. No environment variables are required because the app runs entirely client-side.
5. Click **Deploy**. Every subsequent push to `main` triggers an automatic deployment.

## Sample Fixture Notes

Inside **Step 1 (استيراد الملفات)** you can either:
- Click **تحميل بيانات تجريبية** to load generated sample workbooks directly into the active branch, or
- Click **تنزيل ملفات نموذجية (.xlsx)** to download `concession_<BRANCH>_sample.xlsx`, `outbound_<BRANCH>_part1.xlsx`, and `outbound_<BRANCH>_part2.xlsx`.

The sample fixtures verify all core edge cases:
- Preamble rows above `warehouse_id` header in Concession
- Mixed date/time formats (`YYYY-MM-DD`, `MM/DD/YYYY`, Excel serial dates, `MM/DD/YYYY AM/PM`, ISO strings)
- Midnight-wrap offset (`00:00:04` minus `10s` -> `23:59:54`)
- Shuffled column order in the second Outbound file aligned to canonical headers
- Repeated mid-file header rows, duplicates, other-branch rows, non-outbound processes, `removal_order` reference types, rows older than 7 distinct dates, and multi-candidate ASIN+date scoring
