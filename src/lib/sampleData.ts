import * as XLSX from 'xlsx';
import type { FilePayload } from '../types';
import { getTodayCairoIso } from './dateUtils';

/**
 * Privacy-safe synthetic picker handles (weighted frequency to mirror realistic
 * fulfillment center stats — zero overlap with real employee logins).
 */
export const SAMPLE_PICKERS: readonly string[] = [
  'amr_h',
  'khaled_m',
  'nada_s',
  'youssef_r',
  'sara_k',
  'omar_t',
  'mona_a',
  'tarek_n',
  'heba_f',
  'karim_b',
  'nour_e',
  'rami_g',
  'dalia_w',
  'mahmoud_z',
  'aya_q',
  'hatem_d',
] as const;

interface SampleCatalogItem {
  asin: string;
  product: string;
  reason: string;
  qty: number;
  loc: string;
}

/**
 * Realistic retail & grocery fulfillment catalog modeled on real warehouse stats
 * patterns (synthetic ASINs, altered IDs/bins — no real customer or employee data).
 */
const CATALOG: readonly SampleCatalogItem[] = [
  // Repeat high-velocity beverage & grocery items
  { asin: 'B0X9K4M7P1', product: 'Nescafe Gold Espresso Instant Coffee 200g Jar', reason: 'item_missing', qty: -1, loc: 'P-2-B104C22' },
  { asin: 'B0X8D2N5Q3', product: 'Almarai Full Cream Milk 1L Pack of 4', reason: 'damaged_item_by_shipper', qty: -1, loc: 'P-1-A208B05' },
  { asin: 'B0X7C6R9W4', product: 'Still Mineral Water 1.5L Pack of 12 Bottles', reason: 'item_missing', qty: -2, loc: 'P-1-A102D08' },
  { asin: 'B0X6V3T8L2', product: 'Sparkling Citrus Soda Can 330ml Pack of 6', reason: 'wrong_item_switcheroo', qty: -1, loc: 'P-1-C115A14' },
  { asin: 'B0X5F9Y2K7', product: 'Lipton Yellow Label Tea Bags 100 Count', reason: 'item_missing', qty: -1, loc: 'P-2-D203C11' },
  { asin: 'B0X4P1H6M8', product: 'Ariel Automatic Laundry Gel 3L Original', reason: 'damaged_item_by_shipper', qty: -1, loc: 'P-3-A019B41' },
  { asin: 'B0X3J7E4N9', product: 'Persil Power Gel Lavender 2.6L Bottle', reason: 'defective_item_in_shipment', qty: -1, loc: 'P-3-A022D03' },
  { asin: 'B0X2M8U1S6', product: 'Dettol Antiseptic Liquid Disinfectant 1L', reason: 'damaged_item_by_shipper', qty: -1, loc: 'P-3-B108A17' },
  { asin: 'B0X1L5G3Z8', product: 'Pampers Premium Care Diapers Size 4 68 Count', reason: 'wrong_item', qty: -1, loc: 'P-4-C004B09' },
  { asin: 'B0W9B4K2X5', product: 'Dove Deeply Nourishing Body Wash 500ml', reason: 'item_received_but_materially_different', qty: -1, loc: 'P-2-C312A06' },
  { asin: 'B0W8N6V9P2', product: 'Head & Shoulders Classic Clean Shampoo 400ml', reason: 'switcheroo', qty: -1, loc: 'P-2-C316D12' },
  { asin: 'B0W7Q2C4R1', product: 'Salted Kettle Potato Chips 150g Family Bag', reason: 'damaged_item_undetermined_cause', qty: -2, loc: 'P-1-D210B19' },
  { asin: 'B0W6H8T5M3', product: 'Plain Greek Yogurt Tub 400g', reason: 'missed_edd', qty: -2, loc: 'CHILL-04-B02' },
  { asin: 'B0W5Z1F7K9', product: 'Farm Fresh Brown Eggs 30-Pack Carton', reason: 'damaged_item_by_shipper', qty: -1, loc: 'CHILL-02-A08' },
  { asin: 'B0W4E9W2D6', product: 'Extra Virgin Olive Oil 500ml Glass Bottle', reason: 'damaged_item_by_shipper', qty: -1, loc: 'P-2-B209C04' },
  { asin: 'B0W3S7Y4L8', product: 'Egyptian Long Grain Rice 5kg Bag', reason: 'item_missing', qty: -1, loc: 'P-1-A011A02' },
  { asin: 'B0W2R5P8N1', product: 'Red Lentils Pantry Pouch 1kg', reason: 'Different from website description', qty: -1, loc: 'P-2-A118C07' },
  { asin: 'B0W1T3J6H4', product: 'Hazelnut Cocoa Spread 750g Glass Jar', reason: 'wrong_item_switcheroo', qty: -1, loc: 'P-2-B301D10' },
  { asin: 'B0V9K8D1C7', product: 'Tefal Non-Stick Frying Pan 28cm Black', reason: 'Defective/Does not work properly', qty: -1, loc: 'P-3-C405E19' },
  { asin: 'B0V8M2X9B5', product: 'Philips Essential Airfryer XL 6.2L Digital', reason: 'item_not_compatible', qty: -1, loc: 'HV-2-A03' },
  { asin: 'B0V7L6N3Q2', product: 'Anker PowerCore 10000mAh Compact Power Bank', reason: 'defective_item_in_shipment', qty: -1, loc: 'HV-1-B12' },
  { asin: 'B0V6P4H7Z8', product: 'Samsung 25W USB-C Super Fast Wall Adapter', reason: 'wrong_item', qty: -2, loc: 'HV-1-C08' },
  { asin: 'B0V5F1R8K3', product: 'Xiaomi Smart Band Active Strap Set Black', reason: 'Different from what was ordered', qty: -1, loc: 'HV-1-A15' },
  { asin: 'B0V4C9T2M6', product: 'Logitech Wireless Ergonomic Mouse Graphite', reason: 'item_performance_sub_expectation', qty: -1, loc: 'HV-2-C04' },
  { asin: 'B0V3G7Y5S1', product: 'Insulated Stainless Travel Mug 450ml Matte Navy', reason: 'wrong_item', qty: -1, loc: 'P-3-D204B11' },
  { asin: 'B0V2W8J4L9', product: 'Kitchen Paper Towel Jumbo Rolls 6-Pack', reason: 'item_missing', qty: -1, loc: 'P-4-A106C15' },
];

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

function makeOrderId(index: number): string {
  const prefix = 402 + (index % 8);
  const mid = String(1400000 + ((index * 197431 + 81203) % 8500000)).padStart(7, '0');
  const tail = String(2100000 + ((index * 319217 + 44119) % 7800000)).padStart(7, '0');
  return `${prefix}-${mid}-${tail}`;
}

function formatClock(hour: number, minute: number, second: number): string {
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:${String(second).padStart(2, '0')}`;
}

/**
 * Weighted picker schedule so Top Pickers looks realistic (like real warehouse stats)
 * while remaining deterministic per build.
 */
const PICKER_WEIGHT_INDICES: readonly number[] = [
  0, 0, 0, 0, 0, 0, 0, // amr_h (top picker)
  1, 1, 1, 1, 1, 1,    // khaled_m
  2, 2, 2, 2, 2,       // nada_s
  3, 3, 3, 3,          // youssef_r
  4, 4, 4, 4,          // sara_k
  5, 5, 5,             // omar_t
  6, 6, 6,             // mona_a
  7, 7, 7,             // tarek_n
  8, 8,                // heba_f
  9, 9,                // karim_b
  10, 10,              // nour_e
  11,                  // rami_g
  12,                  // dalia_w
  13,                  // mahmoud_z
  14,                  // aya_q
  15,                  // hatem_d
];

/**
 * Realistic daily volume curve across 7 active days (peak on day -2).
 * Indices map to d0..d6.
 */
const DAY_OFFSETS: readonly number[] = [
  0, 0, 0, 0, 0, 0, 0,         // Day 0: 7 rows
  1, 1, 1, 1, 1, 1,            // Day -1: 6 rows
  2, 2, 2, 2, 2, 2, 2, 2, 2, 2,// Day -2 (peak): 10 rows
  3, 3, 3, 3, 3, 3, 3,         // Day -3: 7 rows
  4, 4, 4, 4, 4, 4,            // Day -4: 6 rows
  5, 5, 5, 5, 5,               // Day -5: 5 rows
  6, 6, 6, 6, 6,               // Day -6: 5 rows
];

function buildSampleWorkbooks(branch: string): {
  concessionFile: { name: string; wb: XLSX.WorkBook };
  outboundFileA: { name: string; wb: XLSX.WorkBook };
  outboundFileB: { name: string; wb: XLSX.WorkBook };
} {
  const today = getTodayCairoIso();
  const days = [0, 1, 2, 3, 4, 5, 6].map((offset) => shiftIsoDate(today, -offset));
  const d9 = shiftIsoDate(today, -9); // older than 7 distinct dates -> skippedOld
  const otherWh = branch === 'QCA3' ? 'QCA4' : 'QCA3';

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
  ];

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
  ];

  // Outbound File B intentionally uses shuffled column order to verify canonical alignment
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
  ];

  // Build 46 realistic concession lines with repeated ASINs, weighted pickers, and varied reasons
  const totalRows = DAY_OFFSETS.length;
  for (let i = 0; i < totalRows; i++) {
    const dayIdx = DAY_OFFSETS[i];
    const shipIso = days[dayIdx];
    // Bias the first 10 catalog entries to repeat more often (realistic repeat ASINs)
    const itemIdx =
      i % 3 === 0 ? i % 7 : i % 5 === 0 ? (i + 2) % 12 : (i * 7 + dayIdx * 3) % CATALOG.length;
    const item = CATALOG[itemIdx];
    const picker = SAMPLE_PICKERS[PICKER_WEIGHT_INDICES[i % PICKER_WEIGHT_INDICES.length]];
    const orderId = makeOrderId(i + 1);

    // Format diversity across rows: ISO, US MM/DD/YYYY, and Excel serial number
    const rawDate: string | number =
      i === 2
        ? isoToUsDate(shipIso)
        : i === 7 || i === 19
          ? isoToExcelSerial(shipIso)
          : shipIso;

    concessionAoa.push([
      branch,
      rawDate,
      orderId,
      item.asin,
      item.product,
      item.reason,
      picker,
    ]);

    // Exact duplicate concession row on index 0 and 13 -> verifies skippedDup
    if (i === 0 || i === 13) {
      concessionAoa.push([
        branch,
        rawDate,
        orderId,
        item.asin,
        item.product,
        item.reason,
        picker,
      ]);
    }

    // Special reconciliation edge cases
    if (i === 1) {
      // Midnight wrap pick timestamp test ("MM/DD/YYYY, 12:00:04 AM" -> 23:59:54 with 10s offset)
      outboundAAoa.push([
        branch,
        'Outbound Pick',
        `${isoToUsDate(shipIso)}, 12:00:04 AM`,
        item.loc,
        item.asin,
        'customer_order',
        orderId,
        item.qty,
      ]);
      continue;
    }

    if (i === 2) {
      // Multi-candidate scoring: wrong ASIN (+1) vs exact ASIN (+3)
      outboundAAoa.push([
        branch,
        'Outbound Pick',
        `${shipIso} 10:14:22`,
        'P-1-Z999A01',
        'B0X0WRONG9',
        'customer_order',
        orderId,
        -1,
      ]);
      outboundAAoa.push([
        branch,
        'Outbound Pick',
        `${isoToUsDate(shipIso)}, 5:42:09 PM`,
        item.loc,
        item.asin,
        'customer_order',
        orderId,
        item.qty,
      ]);
      continue;
    }

    if (i === 3 || i === 16 || i === 29) {
      // Missing outbound match (only removal_order exists for i === 3)
      if (i === 3) {
        outboundBAoa.push([
          orderId,
          item.asin,
          `${shipIso} 15:08:11`,
          branch,
          item.loc,
          'Outbound Pick',
          'removal_order',
          item.qty,
        ]);
      }
      continue;
    }

    // Normal outbound pick timestamp spread across warehouse shifts
    const hour = (6 + ((i * 3 + dayIdx) % 16)) % 24;
    const min = (i * 11 + 7) % 60;
    const sec = (i * 17 + 5) % 60;
    const ts =
      i % 4 === 0
        ? `${shipIso}T${formatClock(hour, min, sec)}`
        : i % 5 === 0
          ? `${isoToUsDate(shipIso)}, ${((hour + 11) % 12) + 1}:${String(min).padStart(2, '0')}:${String(sec).padStart(2, '0')} ${hour >= 12 ? 'PM' : 'AM'}`
          : `${shipIso} ${formatClock(hour, min, sec)}`;

    if (i < 22) {
      outboundAAoa.push([
        branch,
        'Outbound Pick',
        ts,
        item.loc,
        item.asin,
        'customer_order',
        orderId,
        item.qty,
      ]);
      // Exact duplicate outbound row (different location case) -> verifies skippedDup
      if (i === 0) {
        outboundAAoa.push([
          branch,
          'Outbound Pick',
          ts,
          item.loc.toLowerCase(),
          item.asin,
          'customer_order',
          orderId,
          item.qty,
        ]);
      }
      // Repeated header row mid-file -> skipped silently by parser
      if (i === 10) {
        outboundAAoa.push([
          'warehouseId',
          'process',
          'timestamp',
          'locationId',
          'asin',
          'referenceIdType',
          'referenceIdValue',
          'quantity',
        ]);
      }
    } else {
      outboundBAoa.push([
        orderId,
        item.asin,
        ts,
        branch,
        item.loc,
        'Outbound Pick',
        'customer_order',
        item.qty,
      ]);
    }
  }

  // Day -9 -> older than 7 distinct dates -> verifies skippedOld
  concessionAoa.push([
    branch,
    d9,
    makeOrderId(901),
    'B0W2R5P8N1',
    'Red Lentils Pantry Pouch 1kg',
    'damaged_item_by_shipper',
    'rami_g',
  ]);

  // Different branch row -> verifies skippedWh
  concessionAoa.push([
    otherWh,
    days[0],
    makeOrderId(902),
    'B0X9K4M7P1',
    'Nescafe Gold Espresso Instant Coffee 200g Jar',
    'item_missing',
    'hatem_d',
  ]);

  // Non-outbound process -> verifies skippedProc
  outboundAAoa.push([
    branch,
    'Inbound_Receive',
    `${days[0]} 08:15:00`,
    'RCV-DOCK-02',
    'B0X9K4M7P1',
    'purchase_order',
    'PO-841022',
    24,
  ]);

  // Other branch outbound -> verifies skippedWh
  outboundAAoa.push([
    otherWh,
    'Outbound Pick',
    `${days[0]} 14:22:35`,
    'P-2-B104C22',
    'B0X9K4M7P1',
    'customer_order',
    makeOrderId(902),
    -1,
  ]);

  const wbConc = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wbConc, XLSX.utils.aoa_to_sheet(concessionAoa), 'Raw_Concession');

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
