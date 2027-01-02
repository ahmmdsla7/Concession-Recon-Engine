import * as XLSX from 'xlsx';
import type { FilePayload } from '../types';
import { getTodayCairoIso } from './dateUtils';

/** Real branch picker roster used randomly when generating sample files. */
export const SAMPLE_PICKERS: readonly string[] = [
  'lkhahish',
  'meenaels',
  'elsabibp',
  'ieiayma',
  'mlabdalg',
  'abdbelau',
  'aminmos',
  'moharzya',
  'humohas',
  'bshahine',
  'husmosty',
  'csaaedom',
  'hoszarzk',
  'bbadrshe',
  'mustsyou',
  'gsayeali',
  'mmusobhi',
  'ahmkhams',
  'mostaamo',
  'abanoubj',
  'sherisaq',
  'yamostae',
  'kassayed',
  'fahmemoa',
  'aahmeyah',
  'pabdeal',
  'ahmexkar',
  'bmohnabe',
  'tavabdel',
  'abdasais',
  'mohossaq',
  'tsaleahm',
  'mahismal',
  'mauibrah',
  'vfaraahm',
  'emomahm',
  'gaxabdal',
  'gsheisla',
  'mahmmab',
  'iwrvq',
  'lhamadah',
  'khosamai',
  'omasayes',
  'omaqahme',
  'ahmziadh',
  'ziadwalj',
  'gamalahi',
  'masalahe',
  'qabdelyo',
  'shaabath',
  'kwabduln',
  'omaruaym',
  'mohaasoh',
  'osamamoq',
  'fahqahme',
  'mohssamy',
  'ahmednet',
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

  // Realistic Concession sample matching real Concessions_Raw_Data_*.xlsx headers (2 preamble rows)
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
    [branch, d0, '405-3554910-9958720', 'B00WUD1EW8', 'Twist off Coca Cola 330 ML', 'item_missing', p0],
    // Day 0 — duplicate identical row -> skippedDup
    [branch, d0, '405-3554910-9958720', 'B00WUD1EW8', 'Twist off Coca Cola 330 ML', 'item_missing', p0],
    // Day 0 — midnight wrap pick timestamp test (12:00:04 AM -> 23:59:54)
    [branch, d0, '403-8237044-7876312', 'B0HMNWRYLR', 'Coca Cola ZZZ Can 240ML', 'wrong_item_switcheroo', p1],
    // Day 0 (MM/DD/YYYY) — multi-candidate scoring (+2 ASIN, +1 same date)
    [branch, isoToUsDate(d0), '406-0845509-3016309', 'B0H7CKC3T1', 'Pepsi Cola Soft Drink; 1 L Bottle', 'defective_item_in_shipment', p2],
    // Day 0 — missing outbound match (only removal_order exists)
    [branch, d0, '407-7696353-1213963', 'B09YRX2WFN', 'Stainless Steel Thermal Mug - Black', 'wrong_item', p3],
    // Day 1 (Excel serial) — normal match
    [branch, isoToExcelSerial(d1), '406-9310560-4145158', 'B0FX99HBCN', 'Farm Frites Seasoned Potato Wedges 500 g', 'damaged_item_by_shipper', p4],
    // Day 1 — second row for same Order ID (deduped in processDailyData)
    [branch, d1, '406-9310560-4145158', 'B0FX99HBCN', 'Farm Frites Seasoned Potato Wedges 500 g', 'damaged_item_by_shipper', p4],
    // Day 1 — non-core reason (disabled by default)
    [branch, d1, '404-5849339-0250749', 'B0FWKNY96L', 'Yopolis Natural 2% Fat Greek Yogurt 150 g', 'missed_edd', p5],
    // Day 2 — core reason
    [branch, d2, '402-7813334-8845107', 'B0DX2FMNMT', 'Chipsy Charcoal Kebab Chips 45-56 g', 'item_missing', p6],
    // Day 3 — core reason
    [branch, d3, '405-5877598-4359511', 'B0HL8SSFNR', 'Wingo White Eggs 30-Piece', 'item_not_compatible', p7],
    // Day 4 — core reason
    [branch, d4, '402-6429669-3319563', 'B0B6T37DQ4', 'PUVANA Water PET 1500 ml', 'Different from website description', p8],
    // Day 5 — core reason
    [branch, d5, '408-8431763-1927504', 'B01N36Q0D0', 'Dina Farms Fresh Milk with Chocolate 850 ml', 'Defective/Does not work properly', p9],
    // Day 6 — core reason
    [branch, d6, '171-7783785-3063509', 'B01MEG43LB', 'SNICKERS Chocolate Bar 40 g', 'switcheroo', p10],
    // Day 9 — older than 7 distinct dates -> skippedOld
    [branch, d9, '404-2148228-2581160', 'B00VHUBERU', 'Al Doha Egyptian Brown Lentils - 500 g', 'damaged_item_by_shipper', pOld],
    // Different branch -> skippedWh
    [otherWh, d0, '402-0409529-9661131', 'B0FWKQF1XH', 'Kiri Creamy Spread Cheese 350 g', 'item_missing', pOther],
  ];

  const wbConc = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wbConc, XLSX.utils.aoa_to_sheet(concessionAoa), 'Raw_Concession');

  // Outbound File A matching real inventory-audit-<BRANCH>-*.csv headers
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
    // Match 405-3554910-9958720
    [branch, 'Outbound Pick', `${d0} 14:22:35`, 'P-1-C138B112', 'B00WUD1EW8', 'customer_order', '405-3554910-9958720', -1],
    // Exact duplicate -> skippedDup
    [branch, 'Outbound Pick', `${d0} 14:22:35`, 'p-1-c138b112', 'B00WUD1EW8', 'customer_order', '405-3554910-9958720', -1],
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
    [branch, 'Outbound Pick', `${isoToUsDate(d0)}, 12:00:04 AM`, 'P-1-A108C120', 'B0HMNWRYLR', 'customer_order', '403-8237044-7876312', -1],
    // Multi-candidate for 406-0845509-3016309: wrong ASIN (+1) vs exact ASIN (+3)
    [branch, 'Outbound Pick', `${d0} 11:05:10`, 'P-1-A104D112', 'B00OTHER99', 'customer_order', '406-0845509-3016309', -1],
    [branch, 'Outbound Pick', `${isoToUsDate(d0)}, 5:50:09 PM`, 'P-1-A108I110', 'B0H7CKC3T1', 'customer_order', '406-0845509-3016309', -2],
    // Non-outbound process -> skippedProc
    [branch, 'Inbound_Receive', `${d0} 08:15:00`, 'RCV-01', 'B00WUD1EW8', 'purchase_order', 'PO-99102', 24],
    // Other branch -> skippedWh
    [otherWh, 'Outbound Pick', `${d0} 14:22:35`, 'P-1-C139E122', 'B0FWKQF1XH', 'customer_order', '402-0409529-9661131', -1],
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
    ['406-9310560-4145158', 'B0FX99HBCN', `${d1}T09:12:45`, branch, 'P-1-F136D153', 'Outbound Pick', 'customer_order', -1],
    ['402-7813334-8845107', 'B0DX2FMNMT', `${d2} 16:45:00`, branch, 'P-1-A126A141', 'Outbound Pick', 'customer_order', -10],
    ['405-5877598-4359511', 'B0HL8SSFNR', `${isoToUsDate(d3)}, 5:09:40 PM`, branch, 'EGG-BIN', 'Outbound Pick', 'customer_order', -1],
    ['402-6429669-3319563', 'B0B6T37DQ4', `${d4} 14:26:10`, branch, 'WATER_BIN', 'Outbound Pick', 'customer_order', -2],
    ['408-8431763-1927504', 'B01N36Q0D0', `${d5} 01:29:50`, branch, 'P-1-C138G130', 'Outbound Pick', 'customer_order', -1],
    ['171-7783785-3063509', 'B01MEG43LB', `${d6} 18:39:32`, branch, 'P-1-C138D172', 'Outbound Pick', 'customer_order', -4],
    // Non customer_order referenceIdType -> kept in raw but ignored during matching
    ['407-7696353-1213963', 'B09YRX2WFN', `${d0} 15:00:00`, branch, 'P-1-A144F161', 'Outbound Pick', 'removal_order', -1],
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
