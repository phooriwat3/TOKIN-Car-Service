import { test, expect } from '@playwright/test';
import { getBangkokDateString } from '../lib/date-format';

test('SQL booking uses directory email and department-authorized approver reference', async ({ page }) => {
  test.skip(!process.env.E2E_SQL_MODE, 'Run with the isolated SQL directory fixture.');
  await page.route('**/api/transport/reference/departments', route => route.fulfill({ json: [{ code: 'IT', name: 'Information Technology' }] }));
  await page.route('**/api/transport/reference/departments/IT/approvers', route => route.fulfill({ json: { department: { code: 'IT', name: 'Information Technology' }, approvers: [] } }));
  await page.route('**/api/transport/reference/company-users', async route => {
    const { query } = route.request().postDataJSON();
    const approver = String(query).includes('approver');
    await route.fulfill({ json: { users: [approver
      ? { displayName: 'Test Approver', mail: 'approver@yageo.com', department: 'IT', jobTitle: 'Manager' }
      : { displayName: 'Test Employee', mail: 'employee@yageo.com', department: 'IT', employeeId: '2345678', jobTitle: '' }], hasMore: false } });
  });
  await page.route('**/api/transport/reference/approver-resolve', async route => {
    expect(route.request().postDataJSON()).toEqual({ department: 'IT', email: 'approver@yageo.com' });
    await route.fulfill({ json: { reference: 'protected-reference', displayName: 'Test Approver' } });
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/request/car-service');
  await expect(page.getByLabel('Employee name', { exact: true })).toHaveCount(0);
  await expect(page.getByLabel('Approver name', { exact: true })).toHaveCount(0);
  await page.locator('#employee-number').fill('0012345');
  await page.getByLabel('Company email', { exact: true }).fill('employee');
  await page.getByRole('option', { name: /Test Employee/ }).click();
  await expect(page.locator('#employee-number')).toHaveValue('0012345');
  await expect(page.locator('#department')).toHaveValue('IT');
  await page.getByLabel('Approver email', { exact: true }).fill('approver');
  await page.getByRole('option', { name: /Test Approver/ }).click();
  await page.locator('#confirm-self').check();
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Trip and schedule' })).toBeVisible();
  await page.locator('#using-date').fill(getBangkokDateString(new Date(Date.now() + 2 * 86400000)));
  await page.locator('#destination').fill('Supplier office');
  await page.locator('#purpose').fill('Supplier visit');
  await page.getByRole('button', { name: 'Review request' }).click();
  await expect(page.getByRole('region', { name: 'Review and submit' })).toContainText('Test Employee');
  await expect(page.getByRole('region', { name: 'Review and submit' })).toContainText('0012345');
  await expect(page.getByRole('region', { name: 'Review and submit' })).toContainText('Test Approver');
});
