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

  const otherWh = branch === 'QCA2' ? 'QCA4' : 'QCA2';

  // Concession with 2 preamble metadata rows above warehouse_id header to verify header detection
  const concessionAoa: unknown[][] = [
    ['Daily Concession Export', `Generated: ${today}`],
    [''],
    [
      'warehouse_id',
      'ship_day',
      'order_id',
      'asin',
      'product_name',
      'concession_reason',
      'quantity',
    ],
    // Day 0 (YYYY-MM-DD) — normal match
    [branch, d0, '402-8812041-1102391', 'B09K7M2P1Q', 'جهينة حليب كامل الدسم 1 لتر', 'Missing item', 2],
    // Day 0 — duplicate identical row -> skippedDup
    [branch, d0, '402-8812041-1102391', 'B09K7M2P1Q', 'جهينة حليب كامل الدسم 1 لتر', 'Missing item', 2],
    // Day 0 — midnight wrap pick timestamp test (00:00:04 -> 23:59:54)
    [branch, d0, '402-8812099-4412008', 'B08X3N9T4R', 'المراعي زبادي طبيعي 6 عبوات', 'Expired item', 1],
    // Day 0 (MM/DD/YYYY) — multi-candidate scoring (+2 ASIN, +1 same date)
    [branch, isoToUsDate(d0), '402-8812155-7721904', 'B07Q5V8W2K', 'نسكافيه جولد قهوة سريعة الذوبان 200 جم', 'Damaged item', 1],
    // Day 0 — missing outbound match
    [branch, d0, '402-8812290-9910442', 'B0BN4L1C8Z', 'أريال جل غسيل أوتوماتيك 2.5 لتر', 'Leaking or spilled', 1],
    // Day 1 (Excel serial) — normal match
    [branch, isoToExcelSerial(d1), '402-7745120-3301876', 'B0C2J6R5M9', 'صدور دجاج طازجة الوطنية 900 جم', 'Temperature issue (warm/thawed)', 1],
    // Day 1 — second row for same Order ID (deduped in processDailyData)
    [branch, d1, '402-7745120-3301876', 'B0C2J6R5M9', 'صدور دجاج طازجة الوطنية 900 جم', 'Temperature issue (warm/thawed)', 2],
    // Day 1 — non-core reason (disabled by default)
    [branch, d1, '402-7745188-6612091', 'B09T8P4H3L', 'بامبرز حفاضات أطفال مقاس 4', 'Late delivery', 1],
    // Day 2 — wrong item sent
    [branch, d2, '402-6620341-5520183', 'B07M9D2F6S', 'عبور لاند جبنة فيتا 500 جم', 'Wrong item sent', 3],
    // Day 3 — melted item
    [branch, d3, '402-5519082-2284710', 'B08F4K1N7V', 'آيس كريم موفنبيك فانيليا 500 مل', 'Melted item', 1],
    // Day 4 — short dated
    [branch, d4, '402-4490211-8839201', 'B09R3L8C2X', 'خبز توست أبيض ريتش بيك', 'Short dated item', 2],
    // Day 5 — crushed
    [branch, d5, '402-3381904-1192837', 'B08K5P7G1W', 'بيض أحمر مزارع 30 بيضة', 'Crushed or bruised', 1],
    // Day 6 — wrong quantity
    [branch, d6, '402-2270815-4451092', 'B0B1N6T4Q8', 'مياه معدنية نستله 1.5 لتر × 6', 'Wrong quantity', 1],
    // Day 9 — older than 7 distinct dates -> skippedOld
    [branch, d9, '402-1100422-7762901', 'B07W2H9B5Y', 'زيت عباد الشمس عافية 1.6 لتر', 'Damaged item', 1],
    // Different branch -> skippedWh
    [otherWh, d0, '402-9900112-3345120', 'B09K7M2P1Q', 'جهينة حليب كامل الدسم 1 لتر', 'Missing item', 1],
  ];

  const wbConc = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wbConc, XLSX.utils.aoa_to_sheet(concessionAoa), 'Concessions');

  // Outbound File A (defines canonical header order)
  const outboundAAoa: unknown[][] = [
    [
      'warehouse',
      'process',
      'timestamp',
      'location',
      'asin',
      'referenceIdType',
      'referenceIdValue',
      'picker',
      'quantity',
    ],
    // Match 402-8812041-1102391 using ISO with Z (10:15:20Z -> 12:15:20 in Cairo winter UTC+2)
    [branch, 'Outbound_Pick', `${d0} 14:22:35`, 'CH-A12-03', 'B09K7M2P1Q', 'customer_order', '402-8812041-1102391', 'ahmefar', 2],
    // Exact duplicate -> skippedDup
    [branch, 'Outbound_Pick', `${d0} 14:22:35`, 'CH-A12-03', 'B09K7M2P1Q', 'customer_order', '402-8812041-1102391', 'ahmefar', 2],
    // Repeated header row mid-file -> skipped silently
    [
      'warehouse',
      'process',
      'timestamp',
      'location',
      'asin',
      'referenceIdType',
      'referenceIdValue',
      'picker',
      'quantity',
    ],
    // Midnight wrap test (12:00:04 AM -> 00:00:04 -> Pick Timestamp 23:59:54)
    [branch, 'outbound', `${isoToUsDate(d0)} 12:00:04 AM`, 'CH-B04-01', 'B08X3N9T4R', 'customer_order', '402-8812099-4412008', 'moustaf', 1],
    // Multi-candidate for 402-8812155-7721904: wrong ASIN on same date (+1) vs exact ASIN on same date (+3)
    [branch, 'Outbound_Pick', `${d0} 11:05:10`, 'AM-C02-02', 'B00OTHER99', 'customer_order', '402-8812155-7721904', 'karimh', 1],
    [branch, 'Outbound_Pick', `${isoToUsDate(d0)} 03:40:18 PM`, 'AM-D09-04', 'B07Q5V8W2K', 'customer_order', '402-8812155-7721904', 'youssefm', 1],
    // Non-outbound process -> skippedProc
    [branch, 'Inbound_Receive', `${d0} 08:15:00`, 'RCV-01', 'B09K7M2P1Q', 'purchase_order', 'PO-99102', 'omaral', 24],
    // Other branch -> skippedWh
    [otherWh, 'Outbound_Pick', `${d0} 14:22:35`, 'CH-A12-03', 'B09K7M2P1Q', 'customer_order', '402-9900112-3345120', 'salmaa', 1],
  ];

  // Outbound File B (shuffled column order to verify canonical alignment)
  const outboundBAoa: unknown[][] = [
    [
      'referenceIdValue',
      'asin',
      'timestamp',
      'warehouse',
      'picker',
      'location',
      'process',
      'referenceIdType',
      'quantity',
    ],
    ['402-7745120-3301876', 'B0C2J6R5M9', `${d1}T09:12:45`, branch, 'nadakh', 'FZ-A03-02', 'Outbound_Pick', 'customer_order', 1],
    ['402-6620341-5520183', 'B07M9D2F6S', `${d2} 16:45:00`, branch, 'tareks', 'CH-C08-05', 'outbound', 'customer_order', 3],
    ['402-5519082-2284710', 'B08F4K1N7V', `${isoToUsDate(d3)} 07:30:12 PM`, branch, 'salmanr', 'FZ-B01-01', 'Outbound_Pick', 'customer_order', 1],
    ['402-4490211-8839201', 'B09R3L8C2X', `${d4} 10:05:22`, branch, 'hazema', 'AM-A01-03', 'Outbound_Pick', 'customer_order', 2],
    ['402-3381904-1192837', 'B08K5P7G1W', `${d5} 18:19:50`, branch, 'ramym', 'CH-A05-02', 'Outbound_Pick', 'customer_order', 1],
    ['402-2270815-4451092', 'B0B1N6T4Q8', `${d6} 12:33:09`, branch, 'ahmefar', 'AM-E11-01', 'Outbound_Pick', 'customer_order', 1],
    // Non customer_order referenceIdType -> kept in raw but ignored during matching
    ['402-8812290-9910442', 'B0BN4L1C8Z', `${d0} 15:00:00`, branch, 'kareem', 'AM-B02-01', 'Outbound_Pick', 'removal_order', 1],
  ];

  const wbOutA = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wbOutA, XLSX.utils.aoa_to_sheet(outboundAAoa), 'Outbound');

  const wbOutB = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wbOutB, XLSX.utils.aoa_to_sheet(outboundBAoa), 'Outbound');

  return {
    concessionFile: { name: `concession_${branch}_sample.xlsx`, wb: wbConc },
    outboundFileA: { name: `outbound_${branch}_part1.xlsx`, wb: wbOutA },
    outboundFileB: { name: `outbound_${branch}_part2.xlsx`, wb: wbOutB },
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
