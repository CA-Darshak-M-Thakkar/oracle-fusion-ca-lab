import type { ModuleRoute, PurchaseOrder, Requisition, SalesOrder, GoodsReceipt, APInvoice, APPayment, ItemMaster, Supplier } from '../types/erp';
import {
  INITIAL_POS,
  INITIAL_REQUISITIONS,
  INITIAL_SALES_ORDERS,
  INITIAL_RECEIPTS,
  INITIAL_AP_INVOICES,
  INITIAL_AP_PAYMENTS,
  INITIAL_ITEMS,
  INITIAL_SUPPLIERS,
} from './seedData';

/** Word the orientation tour asks students to type. Must match the current ABC Ltd teaching item (Office Chair). */
export const TOUR_SEARCH_TERM = 'Chair';

export const SEARCH_SCREENS: { label: string; category: string; route: ModuleRoute }[] = [
  { label: 'Purchase Requisitions (Create Noncatalog / Shop)', category: 'Procurement', route: 'purchase_requisitions' },
  { label: 'Create Noncatalog Request', category: 'Procurement', route: 'create_noncatalog' },
  { label: 'Process Requisitions (Document Builder)', category: 'Procurement', route: 'process_requisitions' },
  { label: 'Purchase Orders (Manage Orders)', category: 'Procurement', route: 'purchase_orders' },
  { label: 'My Receipts / Receive Items (GRN)', category: 'Procurement', route: 'my_receipts' },
  { label: 'Payables Invoices (3-Way Matching)', category: 'Payables', route: 'payables_invoices' },
  { label: 'Payables Payments (Create Payment)', category: 'Payables', route: 'payables_payments' },
  { label: 'Order Management (Create Sales Order)', category: 'Order Management', route: 'order_management' },
  { label: 'Inventory Management (Pick Wave & Ship Confirm)', category: 'Supply Chain', route: 'inventory_management' },
  { label: 'Manage Shipments & Packing Slip', category: 'Supply Chain', route: 'manage_shipments' },
  { label: 'Receivables Billing (Manage Transactions)', category: 'Receivables', route: 'receivables_billing' },
  { label: 'Accounts Receivable (Create Receipt)', category: 'Receivables', route: 'accounts_receivable' },
  { label: 'Inquire on Detail Balances (GL)', category: 'General Accounting', route: 'detail_balances' },
  { label: 'Journals (Subledger & Manual)', category: 'General Accounting', route: 'journals' },
  { label: 'Scheduled Processes (Trial Balance & Aging)', category: 'Tools', route: 'scheduled_processes' },
  { label: 'Audit Reports (Fusion Audit Trail)', category: 'Tools', route: 'audit_reports' },
  { label: 'CA Audit Lab & Red Flags (Case Studies 9.1 & 9.2)', category: 'Risk Management', route: 'ca_audit_lab' },
];

export type SearchHit = {
  label: string;
  category: string;
  route: ModuleRoute;
  id?: string;
};

export type SearchableLabData = {
  purchaseOrders: PurchaseOrder[];
  requisitions: Requisition[];
  salesOrders: SalesOrder[];
  receipts: GoodsReceipt[];
  apInvoices: APInvoice[];
  apPayments: APPayment[];
  items: ItemMaster[];
  suppliers: Supplier[];
};

function hit(query: string, ...parts: Array<string | number | undefined | null>): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return false;
  return parts
    .filter((p) => p != null && String(p).trim() !== '')
    .map((p) => String(p).toLowerCase())
    .join(' ')
    .includes(q);
}

function poItemHint(po: PurchaseOrder): string {
  const desc = po.lines[0]?.description || po.description;
  return desc ? ` — ${desc}` : '';
}

export function searchLab(query: string, data: SearchableLabData, limit = 8): SearchHit[] {
  const q = query.trim();
  if (!q) return [];
  const hits: SearchHit[] = [];

  for (const po of data.purchaseOrders) {
    if (
      hit(
        q,
        po.id,
        po.supplier,
        po.supplierSite,
        po.supplierContact,
        po.description,
        po.requisitionId,
        ...po.lines.flatMap((l) => [l.itemCode, l.description, l.category, l.requisitionId])
      )
    ) {
      hits.push({
        label: `PO #${po.id} — ${po.supplier}${poItemHint(po)} (₹${po.totalAmount})`,
        category: 'Purchase Order',
        route: 'edit_po',
        id: po.id,
      });
    }
  }

  for (const r of data.requisitions) {
    if (
      hit(
        q,
        r.id,
        r.description,
        r.justification,
        r.requester,
        ...r.lines.flatMap((l) => [l.itemCode, l.description, l.category, l.supplierName])
      )
    ) {
      hits.push({
        label: `Req ${r.id} — ${r.description}`,
        category: 'Requisition',
        route: 'edit_requisition',
        id: r.id,
      });
    }
  }

  for (const inv of data.apInvoices) {
    if (hit(q, inv.id, inv.supplier, inv.supplierSite, inv.poId, inv.receiptId, inv.description)) {
      hits.push({
        label: `Bill ${inv.id} — ${inv.supplier}`,
        category: 'Payables Invoice',
        route: 'payables_invoices',
        id: inv.id,
      });
    }
  }

  for (const rcpt of data.receipts) {
    if (hit(q, rcpt.id, rcpt.poId, rcpt.supplier, rcpt.requisitionId, ...rcpt.lines.map((l) => l.description))) {
      hits.push({
        label: `Receipt ${rcpt.id} — ${rcpt.supplier}`,
        category: 'Receipt',
        route: 'my_receipts',
        id: rcpt.id,
      });
    }
  }

  for (const pay of data.apPayments) {
    if (hit(q, pay.id, pay.supplier, pay.supplierSite, ...pay.invoiceIds)) {
      hits.push({
        label: `Payment ${pay.id} — ${pay.supplier}`,
        category: 'Payment',
        route: 'payables_payments',
        id: pay.id,
      });
    }
  }

  for (const so of data.salesOrders) {
    if (hit(q, so.id, so.customer, ...so.lines.flatMap((l) => [l.itemCode, l.description]))) {
      hits.push({
        label: `${so.id} — ${so.customer}`,
        category: 'Sales Order',
        route: 'order_management',
        id: so.id,
      });
    }
  }

  for (const item of data.items) {
    if (!hit(q, item.code, item.description, item.category)) continue;
    if (/chair/i.test(`${item.code} ${item.description}`)) {
      hits.push({
        label: 'Office Chair — 10 × ₹5,000 = ₹50,000, Sharma Traders. Lab 1: REQ-101 and PO-201. ABC Ltd, Rajkot, GSTIN 24AABCA1234A1Z5',
        category: 'Item',
        route: 'create_noncatalog',
      });
    } else {
      hits.push({
        label: `${item.description} (${item.category})`,
        category: 'Item',
        route: 'purchase_requisitions',
      });
    }
  }

  for (const sup of data.suppliers) {
    if (hit(q, sup.id, sup.name, sup.site, sup.contact, sup.gstin)) {
      hits.push({
        label: `${sup.name} (${sup.site})`,
        category: 'Supplier',
        route: 'purchase_orders',
      });
    }
  }

  for (const screen of SEARCH_SCREENS) {
    if (hit(q, screen.label, screen.category)) {
      hits.push({ label: screen.label, category: screen.category, route: screen.route });
    }
  }

  return hits.slice(0, limit);
}

/** Search the initial teaching dataset (before a student creates Lab 1 documents). */
export function seedSearchHits(query: string, limit = 8): SearchHit[] {
  return searchLab(
    query,
    {
      purchaseOrders: INITIAL_POS,
      requisitions: INITIAL_REQUISITIONS,
      salesOrders: INITIAL_SALES_ORDERS,
      receipts: INITIAL_RECEIPTS,
      apInvoices: INITIAL_AP_INVOICES,
      apPayments: INITIAL_AP_PAYMENTS,
      items: INITIAL_ITEMS,
      suppliers: INITIAL_SUPPLIERS,
    },
    limit
  );
}
