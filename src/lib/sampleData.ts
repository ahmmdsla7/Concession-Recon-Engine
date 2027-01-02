import * as XLSX from 'xlsx';
import type { FilePayload } from '../types';
import { getTodayCairoIso } from './dateUtils';

/** Fake placeholder picker logins used when generating sample files. */
export const SAMPLE_PICKERS: readonly string[] = [
  'demo_alex',
  'demo_maya',
  'demo_omar',
  'demo_sara',
  'demo_tariq',
  'demo_nina',
  'demo_yusuf',
  'demo_lina',
  'demo_rami',
  'demo_hana',
  'demo_karim',
  'demo_salma',
  'demo_adam',
  'demo_dina',
  'demo_zayd',
  'demo_farah',
  'demo_noah',
  'demo_leila',
] as const;

function pickRandomUsers(count: number): string[] {
  const pool = [...SAMPLE_PICKERS];
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  const out: string[] = [];
  for (let i = 0; i < count; i++) {
    out.push(pool[i % pool.length]);
  }
  return out;
}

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
  const users = pickRandomUsers(14);
  let u = 0;
  const nextUser = () => users[u++ % users.length];

  const p0 = nextUser();
  const p1 = nextUser();
  const p2 = nextUser();
  const p3 = nextUser();
  const p4 = nextUser();
  const p5 = nextUser();
  const p6 = nextUser();
  const p7 = nextUser();
  const p8 = nextUser();
  const p9 = nextUser();
  const p10 = nextUser();
  const pOld = nextUser();
  const pOther = nextUser();

  // Sample Concession workbook matching Concessions_Raw_Data_*.xlsx headers (2 preamble rows)
  const concessionAoa: unknown[][] = [
    ['Concessions Raw Data', `Generated: ${today}`],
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
    [branch, d0, '900-0001001-0000001', 'B0DEMO0001', 'Sample Sparkling Water 330 ml', 'item_missing', p0],
    // Day 0 — duplicate identical row -> skippedDup
    [branch, d0, '900-0001001-0000001', 'B0DEMO0001', 'Sample Sparkling Water 330 ml', 'item_missing', p0],
    // Day 0 — midnight wrap pick timestamp test (12:00:04 AM -> 23:59:54)
    [branch, d0, '900-0001002-0000002', 'B0DEMO0002', 'Sample Citrus Soda Can 240 ml', 'wrong_item_switcheroo', p1],
    // Day 0 (MM/DD/YYYY) — multi-candidate scoring (+2 ASIN, +1 same date)
    [branch, isoToUsDate(d0), '900-0001003-0000003', 'B0DEMO0003', 'Sample Cola Soft Drink 1 L Bottle', 'defective_item_in_shipment', p2],
    // Day 0 — missing outbound match (only removal_order exists)
    [branch, d0, '900-0001004-0000004', 'B0DEMO0004', 'Sample Insulated Travel Mug Black', 'wrong_item', p3],
    // Day 1 (Excel serial) — normal match
    [branch, isoToExcelSerial(d1), '900-0001005-0000005', 'B0DEMO0005', 'Sample Frozen Potato Wedges 500 g', 'damaged_item_by_shipper', p4],
    // Day 1 — second row for same Order ID (deduped in processDailyData)
    [branch, d1, '900-0001005-0000005', 'B0DEMO0005', 'Sample Frozen Potato Wedges 500 g', 'damaged_item_by_shipper', p4],
    // Day 1 — non-core reason (disabled by default)
    [branch, d1, '900-0001006-0000006', 'B0DEMO0006', 'Sample Plain Greek Yogurt 150 g', 'missed_edd', p5],
    // Day 2 — core reason
    [branch, d2, '900-0001007-0000007', 'B0DEMO0007', 'Sample Salted Kettle Chips 50 g', 'item_missing', p6],
    // Day 3 — core reason
    [branch, d3, '900-0001008-0000008', 'B0DEMO0008', 'Sample Farm Eggs 30-Pack', 'item_not_compatible', p7],
    // Day 4 — core reason
    [branch, d4, '900-0001009-0000009', 'B0DEMO0009', 'Sample Still Mineral Water 1.5 L', 'Different from website description', p8],
    // Day 5 — core reason
    [branch, d5, '900-0001010-0000010', 'B0DEMO0010', 'Sample Chocolate Milk Carton 850 ml', 'Defective/Does not work properly', p9],
    // Day 6 — core reason
    [branch, d6, '900-0001011-0000011', 'B0DEMO0011', 'Sample Peanut Caramel Bar 40 g', 'switcheroo', p10],
    // Day 9 — older than 7 distinct dates -> skippedOld
    [branch, d9, '900-0001012-0000012', 'B0DEMO0012', 'Sample Brown Lentils Pouch 500 g', 'damaged_item_by_shipper', pOld],
    // Different branch -> skippedWh
    [otherWh, d0, '900-0001013-0000013', 'B0DEMO0013', 'Sample Cream Cheese Tub 350 g', 'item_missing', pOther],
  ];

  const wbConc = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wbConc, XLSX.utils.aoa_to_sheet(concessionAoa), 'Raw_Concession');

  // Outbound File A matching inventory-audit-<BRANCH>-*.csv headers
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
    // Match 900-0001001-0000001
    [branch, 'Outbound Pick', `${d0} 14:22:35`, 'Z-1-A001', 'B0DEMO0001', 'customer_order', '900-0001001-0000001', -1],
    // Exact duplicate -> skippedDup
    [branch, 'Outbound Pick', `${d0} 14:22:35`, 'z-1-a001', 'B0DEMO0001', 'customer_order', '900-0001001-0000001', -1],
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
    [branch, 'Outbound Pick', `${isoToUsDate(d0)}, 12:00:04 AM`, 'Z-1-A002', 'B0DEMO0002', 'customer_order', '900-0001002-0000002', -1],
    // Multi-candidate for 900-0001003-0000003: wrong ASIN (+1) vs exact ASIN (+3)
    [branch, 'Outbound Pick', `${d0} 11:05:10`, 'Z-1-A003', 'B0DEMO9999', 'customer_order', '900-0001003-0000003', -1],
    [branch, 'Outbound Pick', `${isoToUsDate(d0)}, 5:50:09 PM`, 'Z-1-A004', 'B0DEMO0003', 'customer_order', '900-0001003-0000003', -2],
    // Non-outbound process -> skippedProc
    [branch, 'Inbound_Receive', `${d0} 08:15:00`, 'DEMO-RCV-01', 'B0DEMO0001', 'purchase_order', 'PO-DEMO-01', 24],
    // Other branch -> skippedWh
    [otherWh, 'Outbound Pick', `${d0} 14:22:35`, 'Z-2-B014', 'B0DEMO0013', 'customer_order', '900-0001013-0000013', -1],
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
    ['900-0001005-0000005', 'B0DEMO0005', `${d1}T09:12:45`, branch, 'Z-1-A005', 'Outbound Pick', 'customer_order', -1],
    ['900-0001007-0000007', 'B0DEMO0007', `${d2} 16:45:00`, branch, 'Z-1-A007', 'Outbound Pick', 'customer_order', -10],
    ['900-0001008-0000008', 'B0DEMO0008', `${isoToUsDate(d3)}, 5:09:40 PM`, branch, 'DEMO-BIN-1', 'Outbound Pick', 'customer_order', -1],
    ['900-0001009-0000009', 'B0DEMO0009', `${d4} 14:26:10`, branch, 'DEMO-BIN-2', 'Outbound Pick', 'customer_order', -2],
    ['900-0001010-0000010', 'B0DEMO0010', `${d5} 01:29:50`, branch, 'Z-2-B010', 'Outbound Pick', 'customer_order', -1],
    ['900-0001011-0000011', 'B0DEMO0011', `${d6} 18:39:32`, branch, 'Z-2-B011', 'Outbound Pick', 'customer_order', -4],
    // Non customer_order referenceIdType -> kept in raw but ignored during matching
    ['900-0001004-0000004', 'B0DEMO0004', `${d0} 15:00:00`, branch, 'Z-2-B012', 'Outbound Pick', 'removal_order', -1],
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
