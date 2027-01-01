import * as XLSX from 'xlsx';
import type { FilePayload } from '../types';
import { getTodayCairoIso } from './dateUtils';

function shiftIsoDate(iso: string, deltaDays: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

function isoToUsDate(iso: string): string {
  const [y, m, d] = iso.split('-');
  return `${m}/${d}/${y}`;
}

function isoToExcelSerial(iso: string): number {
  const [y, m, d] = iso.split('-').map(Number);
  const utc = Date.UTC(y, m - 1, d);
  const epoch = Date.UTC(1899, 11, 30);
  return Math.round((utc - epoch) / 86400000);
}

function buildSampleWorkbooks(branch: string): {
  concessionFile: { name: string; wb: XLSX.WorkBook };
  outboundFileA: { name: string; wb: XLSX.WorkBook };
  outboundFileB: { name: string; wb: XLSX.WorkBook };
} {
  const today = getTodayCairoIso();
  const d0 = shiftIsoDate(today, 0);
  const d1 = shiftIsoDate(today, -1);
  const d2 = shiftIsoDate(today, -2);
  const d3 = shiftIsoDate(today, -3);
  const d4 = shiftIsoDate(today, -4);
  const d5 = shiftIsoDate(today, -5);
  const d6 = shiftIsoDate(today, -6);
  const d9 = shiftIsoDate(today, -9); // older than 7 distinct dates -> skippedOld

  const otherWh = branch === 'QCA3' ? 'QCA4' : 'QCA3';

  // Concession matching Concessions_Raw_Data_*.xlsx headers with 2 preamble rows
  const concessionAoa: unknown[][] = [
    ['Daily Concession Export', `Generated: ${today}`],
    [''],
    [
      'warehouse_id',
      'ship_day',
      'conceded_order_id',
      'asin',
      'item_name',
      'concession_reason',
      'picker_id',
    ],
    // Day 0 (YYYY-MM-DD) — normal match
    [branch, d0, '402-8812041-1102391', 'B09K7M2P1Q', 'Juhayna Full Cream Milk 1L', 'item_missing', 'ahmefar'],
    // Day 0 — duplicate identical row -> skippedDup
    [branch, d0, '402-8812041-1102391', 'B09K7M2P1Q', 'Juhayna Full Cream Milk 1L', 'item_missing', 'ahmefar'],
    // Day 0 — midnight wrap pick timestamp test (12:00:04 AM -> 23:59:54)
    [branch, d0, '402-8812099-4412008', 'B08X3N9T4R', 'Almarai Plain Yogurt 6-Pack', 'wrong_item_switcheroo', 'moustaf'],
    // Day 0 (MM/DD/YYYY) — multi-candidate scoring (+2 ASIN, +1 same date)
    [branch, isoToUsDate(d0), '402-8812155-7721904', 'B07Q5V8W2K', 'Nescafe Gold Instant Coffee 200g', 'damaged_item_by_shipper', 'youssefm'],
    // Day 0 — missing outbound match (only removal_order exists)
    [branch, d0, '402-8812290-9910442', 'B0BN4L1C8Z', 'Ariel Automatic Liquid Gel 2.5L', 'Damaged during shipping', 'karimh'],
    // Day 1 (Excel serial) — normal match
    [branch, isoToExcelSerial(d1), '402-7745120-3301876', 'B0C2J6R5M9', 'Al Watania Fresh Chicken Breast 900g', 'defective_item_in_shipment', 'nadakh'],
    // Day 1 — second row for same Order ID (deduped in processDailyData)
    [branch, d1, '402-7745120-3301876', 'B0C2J6R5M9', 'Al Watania Fresh Chicken Breast 900g', 'defective_item_in_shipment', 'nadakh'],
    // Day 1 — non-core reason (disabled by default)
    [branch, d1, '402-7745188-6612091', 'B09T8P4H3L', 'Pampers Baby Diapers Size 4', 'missed_edd', 'salmanr'],
    // Day 2 — core reason
    [branch, d2, '402-6620341-5520183', 'B07M9D2F6S', 'Obour Land Feta Cheese 500g', 'wrong_item', 'tareks'],
    // Day 3 — core reason
    [branch, d3, '402-5519082-2284710', 'B08F4K1N7V', 'Movenpick Vanilla Ice Cream 500ml', 'Different from what was ordered', 'salmanr'],
    // Day 4 — core reason
    [branch, d4, '402-4490211-8839201', 'B09R3L8C2X', 'Rich Bake White Toast Bread', 'Different from website description', 'hazema'],
    // Day 5 — core reason
    [branch, d5, '402-3381904-1192837', 'B08K5P7G1W', 'Farm Fresh Red Eggs 30-Count', 'Defective/Does not work properly', 'ramym'],
    // Day 6 — core reason
    [branch, d6, '402-2270815-4451092', 'B0B1N6T4Q8', 'Nestle Mineral Water 1.5L x 6', 'switcheroo', 'ahmefar'],
    // Day 9 — older than 7 distinct dates -> skippedOld
    [branch, d9, '402-1100422-7762901', 'B07W2H9B5Y', 'Afia Sunflower Oil 1.6L', 'damaged_item_by_shipper', 'hazema'],
    // Different branch -> skippedWh
    [otherWh, d0, '402-9900112-3345120', 'B09K7M2P1Q', 'Juhayna Full Cream Milk 1L', 'item_missing', 'salmaa'],
  ];

  const wbConc = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wbConc, XLSX.utils.aoa_to_sheet(concessionAoa), 'Raw_Concession');

  // Outbound File A matching inventory-audit-<BRANCH>-*.csv canonical headers
  const outboundAAoa: unknown[][] = [
    [
      'warehouseId',
      'process',
      'timestamp',
      'locationId',
      'asin',
      'referenceIdType',
      'referenceIdValue',
      'quantity',
    ],
    // Match 402-8812041-1102391
    [branch, 'Outbound_Pick', `${d0} 14:22:35`, 'P-1-C138B112', 'B09K7M2P1Q', 'customer_order', '402-8812041-1102391', -2],
    // Exact duplicate -> skippedDup
    [branch, 'Outbound_Pick', `${d0} 14:22:35`, 'p-1-c138b112', 'B09K7M2P1Q', 'customer_order', '402-8812041-1102391', -2],
    // Repeated header row mid-file -> skipped silently
    [
      'warehouseId',
      'process',
      'timestamp',
      'locationId',
      'asin',
      'referenceIdType',
      'referenceIdValue',
      'quantity',
    ],
    // Midnight wrap test with comma AM/PM ("MM/DD/YYYY, 12:00:04 AM" -> 00:00:04 -> Pick Timestamp 23:59:54)
    [branch, 'outbound', `${isoToUsDate(d0)}, 12:00:04 AM`, 'P-1-C139D111', 'B08X3N9T4R', 'customer_order', '402-8812099-4412008', -1],
    // Multi-candidate for 402-8812155-7721904: wrong ASIN on same date (+1) vs exact ASIN on same date (+3)
    [branch, 'Outbound_Pick', `${d0} 11:05:10`, 'P-1-A108C120', 'B00OTHER99', 'customer_order', '402-8812155-7721904', -1],
    [branch, 'Outbound_Pick', `${isoToUsDate(d0)}, 3:40:18 PM`, 'HAZ-A101D172', 'B07Q5V8W2K', 'customer_order', '402-8812155-7721904', -1],
    // Non-outbound process -> skippedProc
    [branch, 'Inbound_Receive', `${d0} 08:15:00`, 'RCV-01', 'B09K7M2P1Q', 'purchase_order', 'PO-99102', 24],
    // Other branch -> skippedWh
    [otherWh, 'Outbound_Pick', `${d0} 14:22:35`, 'P-1-C138B112', 'B09K7M2P1Q', 'customer_order', '402-9900112-3345120', -1],
  ];

  // Outbound File B (shuffled column order to verify canonical alignment)
  const outboundBAoa: unknown[][] = [
    [
      'referenceIdValue',
      'asin',
      'timestamp',
      'warehouseId',
      'locationId',
      'process',
      'referenceIdType',
      'quantity',
    ],
    ['402-7745120-3301876', 'B0C2J6R5M9', `${d1}T09:12:45`, branch, 'P-1-F136A122', 'Outbound_Pick', 'customer_order', -1],
    ['402-6620341-5520183', 'B07M9D2F6S', `${d2} 16:45:00`, branch, 'P-1-C139E122', 'outbound', 'customer_order', -3],
    ['402-5519082-2284710', 'B08F4K1N7V', `${isoToUsDate(d3)}, 7:30:12 PM`, branch, 'P-1-F137C153', 'Outbound_Pick', 'customer_order', -1],
    ['402-4490211-8839201', 'B09R3L8C2X', `${d4} 10:05:22`, branch, 'P-1-A145F120', 'Outbound_Pick', 'customer_order', -2],
    ['402-3381904-1192837', 'B08K5P7G1W', `${d5} 18:19:50`, branch, 'EGG-BIN', 'Outbound_Pick', 'customer_order', -1],
    ['402-2270815-4451092', 'B0B1N6T4Q8', `${d6} 12:33:09`, branch, 'WATER_BIN', 'Outbound_Pick', 'customer_order', -1],
    // Non customer_order referenceIdType -> kept in raw but ignored during matching
    ['402-8812290-9910442', 'B0BN4L1C8Z', `${d0} 15:00:00`, branch, 'P-1-A101C120', 'Outbound_Pick', 'removal_order', -1],
  ];

  const wbOutA = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wbOutA, XLSX.utils.aoa_to_sheet(outboundAAoa), 'Raw_Outbound');

  const wbOutB = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wbOutB, XLSX.utils.aoa_to_sheet(outboundBAoa), 'Raw_Outbound');

  return {
    concessionFile: { name: `Concessions_Raw_Data_${branch}_sample.xlsx`, wb: wbConc },
    outboundFileA: { name: `inventory-audit-${branch}-part1.xlsx`, wb: wbOutA },
    outboundFileB: { name: `inventory-audit-${branch}-part2.xlsx`, wb: wbOutB },
  };
}

export function createSampleFilePayloads(branch: string): FilePayload[] {
  const { concessionFile, outboundFileA, outboundFileB } = buildSampleWorkbooks(branch);
  const toBuffer = (wb: XLSX.WorkBook): ArrayBuffer => {
    const out = XLSX.write(wb, { bookType: 'xlsx', type: 'array' }) as unknown;
    if (out instanceof ArrayBuffer) return out.slice(0);
    if (ArrayBuffer.isView(out)) {
      const copy = new Uint8Array(out.byteLength);
      copy.set(new Uint8Array(out.buffer, out.byteOffset, out.byteLength));
      return copy.buffer;
    }
    throw new Error('Unexpected XLSX.write output buffer');
  };
  return [
    { name: concessionFile.name, buffer: toBuffer(concessionFile.wb) },
    { name: outboundFileA.name, buffer: toBuffer(outboundFileA.wb) },
    { name: outboundFileB.name, buffer: toBuffer(outboundFileB.wb) },
  ];
}

export function downloadSampleFixtures(branch: string): void {
  const { concessionFile, outboundFileA, outboundFileB } = buildSampleWorkbooks(branch);
  const items = [concessionFile, outboundFileA, outboundFileB];
  items.forEach((item, idx) => {
    setTimeout(() => {
      const arr = XLSX.write(item.wb, { bookType: 'xlsx', type: 'array' });
      const blob = new Blob([arr], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = item.name;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }, idx * 250);
  });
}
