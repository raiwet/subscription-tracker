# Subscription Tracker

Keeps track of your subscriptions (service, company, category, amount and currency, how often they renew, and the next renewal), with monthly and yearly totals in Canadian dollars and logos from each company's website or your own upload. Each renewal can go into the [Spending Tracker](https://raiwet.ca/spending-tracker/) on its date. Saves on the device first, then to the same Google Sheet as the Spending Tracker.

Live at **[raiwet.ca/subscription-tracker](https://raiwet.ca/subscription-tracker/)**, served by GitHub Pages from `docs/`.

## Before relying on it

- **Monthly and yearly totals are averages:** a week counts as 1/52.18 of a year, and a month as a twelfth. What leaves your account in any one month will differ.
- **Foreign amounts use the Bank of Canada's rate for the day,** not your card's, and leave out any fee. Type in what you were charged if it matters.
- **It doesn't know when a company changes its price or its date.** It goes by what's typed in, and it can't cancel anything.
- **What's only on the device can be lost.** An iPhone's or iPad's browser can erase it after about a week without a visit, unless the tool's on the Home Screen, which keeps a separate copy of its own. Connect a Sheet, or save a backup.
- **Anyone with the Sheet's address and key, or its connection link, can read and change what's in it.** Treat them like a password.

## Files

| File | What it is |
| --- | --- |
| `docs/index.html` | The page |
| `docs/assets/css/style.css` | This tool's own styles |
| `docs/assets/js/subscriptions.js` | Subscriptions as data: Sheet rows, renewal dates, costs and exchange rates. The Spending Tracker loads it too |
| `docs/assets/js/app.js` | The page itself |
| `docs/assets/svg/icon.svg`, `docs/assets/png/icon.png` | Its icon (the PNG is for home screens) |

## Shared files

It also loads files shared by all the tools from the main site (raiwet.github.io), by
dated release. This one uses **2026-12-25-2**:

- `/projects/assets/css/2026-12-25-2/tool.css` and `scroll.css`: the base look and scroll bars
- `/projects/assets/js/2026-12-25-2/look.js`: the site's look when opened from raiwet.ca
- `/projects/assets/js/2026-12-25-2/sheet-script.gs`: the script its Google Sheet runs

To move it to a newer release, change `2026-12-25-2` in `docs/index.html` and check the
tool still looks and works right. Details are in the main site's
`docs/projects/assets/js/README.md`.

Your data is saved in the browser on raiwet.ca, so it isn't affected by which repo
serves the page.

## Works with the Spending Tracker

- It loads `/spending-tracker/assets/js/spending.js` for the categories, which both tools share.
- The Spending Tracker loads `/subscription-tracker/assets/js/subscriptions.js` to add each renewal to
  your spending, and notes the last one it added in the Sheet's "Subscription charges"
  tab, so a renewal you delete there isn't added again.
- Exchange rates come from the Bank of Canada's Valet API, with the European Central
  Bank's (through Frankfurter) as a backup.

## Tests

The tests check that it opens without errors, saves on the device (in the browser's database), syncs to a Sheet and on to a second device, restores from a backup and an earlier copy, and works offline. They run on GitHub after every push.

To run them on your own computer (needs Node):

```
cd tests
git clone https://github.com/raiwet/raiwet.github.io .site
git clone https://github.com/raiwet/spending-tracker .spending
npm ci
npx playwright install chromium
npx playwright test
```
