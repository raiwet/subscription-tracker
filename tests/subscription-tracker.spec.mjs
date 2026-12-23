// The Subscription Tracker's tests
import { test, expect, trackerTests, stored } from './.site/tests/kit/common.mjs';

async function add(page, service) {
	await page.click('label:has(input[value="list"])');
	await page.click('#add-subscription');
	await page.fill('#service', service);
	await page.fill('#amount', '9.99');
	await page.fill('#next-renewal', '2026-12-05');
	await page.click('#subscription-save');
	await expect(page.locator('#subscription-dialog')).not.toBeVisible();
}
const services = async page => Object.values((await stored(page, 'subscription-tracker'))?.subs || {}).map(s => s.service);

trackerTests({ name: 'Subscription Tracker', store: 'subscription-tracker', backup: 'safety', add, labels: services });

test('the calendar shows what renews, and tapping a day opens and closes it', async ({ page }) => {
	const now = new Date(), next = new Date(now.getFullYear(), now.getMonth() + 1, 1).toLocaleDateString('en-CA');
	await page.goto('./');
	await page.click('#add-subscription');
	await page.fill('#service', 'Radio');
	await page.fill('#amount', '9.99');
	await page.fill('#next-renewal', next);
	await page.click('#subscription-save');
	await page.click('label:has([name=view][value=calendar])');
	await page.click('#calendar-next');
	await expect(page.locator('#calendar-total')).toContainText('9.99');
	const first = page.locator('#calendar button.day').first();
	await expect(first).toHaveAttribute('aria-label', /Radio/);
	await first.click();
	await expect(page.locator('#calendar-day')).toContainText('Radio');
	await first.click();
	await expect(page.locator('#calendar-day')).toBeEmpty();
});
