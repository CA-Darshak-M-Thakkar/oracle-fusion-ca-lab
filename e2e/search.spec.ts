import { expect, test } from '@playwright/test';
import { INITIAL_POS } from '../src/data/seedData';
import { TOUR_SEARCH_TERM, searchLab, seedSearchHits } from '../src/data/globalSearch';
import { signIn } from './helpers';

test('tour search term returns at least one result in the teaching dataset', () => {
  const hits = seedSearchHits(TOUR_SEARCH_TERM);
  expect(hits.length, `typing "${TOUR_SEARCH_TERM}" should find Office Chair`).toBeGreaterThanOrEqual(1);
  expect(hits.some((h) => /office chair/i.test(h.label))).toBeTruthy();

  expect(seedSearchHits('Sharma Traders').length).toBeGreaterThanOrEqual(1);
  expect(seedSearchHits('Patel Papers').some((h) => /Patel/i.test(h.label))).toBeTruthy();
  expect(seedSearchHits('PO-10').some((h) => /PO-10/.test(h.label))).toBeTruthy();
  expect(seedSearchHits('Purchase').some((h) => h.category === 'Procurement')).toBeTruthy();

  const chairPo = {
    ...INITIAL_POS[0],
    id: 'PO-201',
    supplier: 'Sharma Traders',
    description: 'Office Chair',
    lines: [{ ...INITIAL_POS[0].lines[0], itemCode: 'Office Chair', description: 'Office Chair', category: 'Furniture' }],
  };
  const afterLab1 = searchLab('Chair', {
    purchaseOrders: [chairPo],
    requisitions: [],
    salesOrders: [],
    receipts: [],
    apInvoices: [],
    apPayments: [],
    items: [],
    suppliers: [],
  });
  expect(afterLab1.some((h) => h.id === 'PO-201')).toBeTruthy();
  expect(searchLab('PO-201', {
    purchaseOrders: [chairPo],
    requisitions: [],
    salesOrders: [],
    receipts: [],
    apInvoices: [],
    apPayments: [],
    items: [],
    suppliers: [],
  }).length).toBeGreaterThanOrEqual(1);

  expect(seedSearchHits('Zzqxnohit')).toHaveLength(0);
});

test('guided search moves on only when the term finds something', async ({ page }) => {
  await page.addInitScript(() => localStorage.clear());
  await signIn(page, 'teacher');
  await page.getByTestId('teacher-jump').selectOption('ori-search');
  await expect(page.getByTestId('step-title')).toHaveText('Search');
  await expect(page.getByTestId('coach-do')).toContainText('type Chair');

  const box = page.getByPlaceholder(/Search modules/i);
  await box.fill('Zzqxnohit');
  await expect(page.getByText('No matching Oracle Fusion tasks or records')).toBeVisible();
  await page.waitForTimeout(1500);
  await expect(page.getByTestId('step-title')).toHaveText('Search');

  await box.fill(TOUR_SEARCH_TERM);
  await expect(page.getByText(/Office Chair/i).first()).toBeVisible();
  await expect(page.getByTestId('step-title')).toHaveText('Things to Finish', { timeout: 5000 });
  await expect(page.getByText('What just happened')).toHaveCount(0);
});
