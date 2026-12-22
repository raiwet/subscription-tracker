// The Subscription Tracker's tests
import { test, expect, trackerTests, stored } from '../.site/tests/kit/common.mjs';

async function add(page, service) {
	await page.click('label:has(input[value="list"])');
	await page.click('#add');
	await page.fill('#service', service);
	await page.fill('#amount', '9.99');
	await page.fill('#anchor', '2026-12-05');
	await page.click('#sub-go');
	await expect(page.locator('#sub-dialog')).not.toBeVisible();
}
const services = async page => Object.values((await stored(page, 'subscription-tracker'))?.subs || {}).map(s => s.service);

trackerTests({ name: 'Subscription Tracker', store: 'subscription-tracker', backup: 'safety', add, labels: services });
