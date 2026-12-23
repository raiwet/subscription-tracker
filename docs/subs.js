// ═════════════════════════════════════════════
// Subscriptions as data: Sheet rows, renewal dates, costs and exchange rates.
// Nothing here touches the page. The Spending Tracker loads this file too, to add
// each renewal to your spending on the day it happens.
// ═════════════════════════════════════════════
const SUB = (function () {
	const TABLE = 'Subscriptions', CHARGES = 'Subscription charges';
	const STORE = 'subscription-tracker', RATES = 'currency-rates';

	// The Sheet's columns, with their number formats ('@' is plain text)
	const COLUMNS = [
		['Subscription ID', '@'], ['Service', '@'], ['Company', '@'], ['Website', '@'], ['Category', '@'],
		['Amount', '0.00'], ['Currency', '@'], ['CAD amount', '0.00'], ['Every', '0'], ['Unit', '@'],
		['Renews on', 'yyyy-mm-dd'], ['Ends on', 'yyyy-mm-dd'], ['Add to spending', '@'], ['Spending from', 'yyyy-mm-dd'],
		['Notes', '@'], ['Started on', 'yyyy-mm-dd'], ['Archived', '@'], ['Price changes', '@'], ['Payment changes', '@'],
		['Logo', '@'], ['Logged', '@'],
	];
	// The Spending Tracker's note of the last renewal it added for each subscription,
	// so one you delete from your spending doesn't come back, and what each added payment was,
	// so a payment changed later (a discount, or skipped) updates your spending too
	const CHARGE_COLUMNS = [['Subscription ID', '@'], ['Added through', 'yyyy-mm-dd'], ['Added payments', '@']];

	// Currencies the Bank of Canada publishes a daily rate for
	const CURRENCIES = ['CAD', 'USD', 'EUR', 'GBP', 'AUD', 'NZD', 'JPY', 'CHF', 'SEK', 'NOK', 'MXN', 'INR', 'CNY', 'HKD', 'SGD', 'KRW', 'BRL', 'ZAR'];
	const UNITS = ['day', 'week', 'month', 'year'];

	const num = v => {
		const s = String(v === null || v === undefined ? '' : v).trim().replace(/[$\s]/g, '').replace(/,(?=\d{3}\b)/g, '').replace(',', '.');
		if (s === '') return '';
		const n = Number(s);
		return Number.isFinite(n) ? n : '';
	};
	const cents = n => Math.round(n * 100) / 100;
	const pad = n => String(n).padStart(2, '0');
	const iso = d => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
	const today = () => new Date().toLocaleDateString('en-CA');
	const addDays = (date, n) => { const [y, m, d] = date.split('-').map(Number); return iso(new Date(Date.UTC(y, m - 1, d) + n * 864e5)); };

	// Money in its own currency: $9.99 for Canadian dollars, US$15.99, €8.99
	const formats = {};
	function money(n, currency = 'CAD') {
		const f = formats[currency] || (formats[currency] = new Intl.NumberFormat('en-CA', { style: 'currency', currency }));
		return f.format(n || 0);
	}

	// ── Rows in the Sheet ────────────────────────

	const yes = v => v === true || /^(yes|true|1)$/i.test(String(v).trim());
	const json = v => v && (Array.isArray(v) ? v.length : Object.keys(v).length) ? JSON.stringify(v) : '';
	const row = s => [s.id, s.service, s.company, s.website, s.category, s.amount, s.currency, s.cad, s.every, s.unit,
		s.anchor, s.ends, s.toSpending ? 'Yes' : 'No', s.spendFrom, s.notes, s.start || '', s.archived ? 'Yes' : 'No', json(s.prices), json(s.edits), s.logo, s.logged];
	const parse = (v, empty) => { try { const x = JSON.parse(String(v || '')); return x && typeof x === 'object' ? x : empty; } catch (e) { return empty; } };
	const isDay = d => /^\d{4}-\d{2}-\d{2}$/.test(d);

	// Fills in what older subscriptions didn't have
	function tidy(s) {
		s.prices = (Array.isArray(s.prices) ? s.prices : []).filter(c => c && isDay(c.from) && num(c.amount) !== '').map(c => ({ from: c.from, amount: cents(num(c.amount)) })).sort((a, b) => a.from.localeCompare(b.from));
		const edits = {};
		for (const [d, e] of Object.entries(s.edits && typeof s.edits === 'object' ? s.edits : {})) {
			if (!isDay(d) || !e) continue;
			edits[d] = { amount: num(e.amount) === '' ? '' : cents(num(e.amount)), cad: num(e.cad) === '' ? '' : cents(num(e.cad)), skip: !!e.skip, note: String(e.note || '') };
		}
		s.edits = edits;
		s.archived = !!s.archived;
		s.start = isDay(s.start || '') ? s.start : '';
		return s;
	}

	function fromTable(table) {
		const subs = {};
		if (!table || !table.rows) return subs;
		const at = {};
		table.headers.forEach((name, i) => { at[name] = i; });
		const get = (r, name) => at[name] === undefined || r[at[name]] === null ? '' : r[at[name]];
		const day = v => /^\d{4}-\d{2}-\d{2}/.test(String(v)) ? String(v).slice(0, 10) : '';
		for (const r of table.rows) {
			const id = String(get(r, 'Subscription ID')).trim(), amount = num(get(r, 'Amount')), anchor = day(get(r, 'Renews on'));
			if (!id || amount === '' || !anchor) continue;
			const unit = String(get(r, 'Unit')).trim().toLowerCase(), currency = String(get(r, 'Currency')).trim().toUpperCase();
			subs[id] = {
				id, service: String(get(r, 'Service')).trim(), company: String(get(r, 'Company')).trim(), website: String(get(r, 'Website')).trim(),
				category: String(get(r, 'Category')).trim(), amount: cents(amount), currency: CURRENCIES.includes(currency) ? currency : 'CAD',
				cad: num(get(r, 'CAD amount')) === '' ? '' : cents(num(get(r, 'CAD amount'))),
				every: Math.max(1, Math.round(num(get(r, 'Every')) || 1)), unit: UNITS.includes(unit) ? unit : 'month',
				anchor, ends: day(get(r, 'Ends on')), toSpending: yes(get(r, 'Add to spending')), spendFrom: day(get(r, 'Spending from')),
				notes: String(get(r, 'Notes')).trim(), start: day(get(r, 'Started on')), archived: yes(get(r, 'Archived')),
				prices: parse(get(r, 'Price changes'), []), edits: parse(get(r, 'Payment changes'), {}), logo: String(get(r, 'Logo')).startsWith('data:image/') ? String(get(r, 'Logo')) : '', logged: String(get(r, 'Logged')),
			};
			tidy(subs[id]);
		}
		return subs;
	}
	// { through: {id: date}, added: {id: {date: what was added}} }
	function chargesFrom(table) {
		const through = {}, added = {};
		if (!table || !table.rows) return { through, added };
		const id = table.headers.indexOf('Subscription ID'), at = table.headers.indexOf('Added through'), what = table.headers.indexOf('Added payments');
		for (const r of table.rows) {
			const k = String(r[id] || '').trim(), d = String(r[at] || '').slice(0, 10);
			if (!k || !isDay(d)) continue;
			if (!(through[k] >= d)) { through[k] = d; added[k] = what < 0 ? {} : parse(r[what], {}); }
		}
		return { through, added };
	}

	// ── Renewal dates ────────────────────────────
	// Every renewal is counted from one date on the cycle (the anchor), so a monthly one
	// on the 31st renews on the last day of shorter months and back on the 31st after.

	function nth(s, k) {
		const [y, m, d] = s.anchor.split('-').map(Number);
		if (s.unit === 'day' || s.unit === 'week') return iso(new Date(Date.UTC(y, m - 1, d) + k * s.every * (s.unit === 'week' ? 7 : 1) * 864e5));
		const months = (m - 1) + k * s.every * (s.unit === 'year' ? 12 : 1);
		const yy = y + Math.floor(months / 12), mm = ((months % 12) + 12) % 12;
		const last = new Date(Date.UTC(yy, mm + 1, 0)).getUTCDate();
		return `${yy}-${pad(mm + 1)}-${pad(Math.min(d, last))}`;
	}
	const cycleDays = s => s.every * { day: 1, week: 7, month: 30.44, year: 365.25 }[s.unit];
	const span = (a, b) => (Date.UTC(...b.split('-').map((v, i) => i === 1 ? v - 1 : +v)) - Date.UTC(...a.split('-').map((v, i) => i === 1 ? v - 1 : +v))) / 864e5;

	// Renewals after `after` and up to `upTo`, both yyyy-mm-dd, stopping at the end date
	function renewals(s, after, upTo) {
		const out = [];
		if (s.ends && s.ends < upTo) upTo = s.ends;
		if (!after || upTo <= after) return out;
		let k = Math.floor(span(s.anchor, after) / cycleDays(s)) - 2;
		for (let guard = 0; guard < 2000; guard++, k++) {
			const d = nth(s, k);
			if (d > upTo) break;
			if (d > after) out.push(d);
		}
		return out;
	}
	// The next renewal on or after a date, or '' once it has ended
	function next(s, from = today()) {
		let k = Math.floor(span(s.anchor, from) / cycleDays(s)) - 2;
		for (let guard = 0; guard < 2000; guard++, k++) {
			const d = nth(s, k);
			if (d >= from) return s.ends && d > s.ends ? '' : d;
		}
		return '';
	}
	const ended = (s, on = today()) => !!s.ends && s.ends < on;
	// Archived, or past its end date: shown under Archived
	const gone = s => s.archived || ended(s);

	// ── Payments ─────────────────────────────────
	// A payment's amount is the price at the time (prices can change over time), unless that one
	// payment was changed: a discount, a different charge in Canadian dollars, or skipped.

	const startOf = s => s.start || (s.spendFrom ? addDays(s.spendFrom, 1) : s.anchor);
	function priceOn(s, d) {
		let p = s.amount;
		for (const c of s.prices || []) if (c.from <= d) p = c.amount;
		return p;
	}
	const nowPrice = s => priceOn(s, next(s) || s.ends || today());
	// The Canadian dollar charge typed on the subscription applies to its current price
	const lastChange = s => (s.prices || []).length ? s.prices[s.prices.length - 1].from : '';
	function payment(s, d) {
		const e = (s.edits || {})[d] || {};
		const regular = priceOn(s, d);
		const amount = e.skip ? 0 : e.amount !== '' && e.amount !== undefined ? e.amount : regular;
		const cad = e.skip ? '' : e.cad !== '' && e.cad !== undefined ? e.cad : (s.cad !== '' && s.cad !== undefined && d >= lastChange(s) && amount === regular ? s.cad : '');
		return { date: d, amount, regular, cad, skip: !!e.skip, note: e.note || '', edited: !!(s.edits || {})[d] };
	}
	// Payments from the start (or a date) up to a date
	function payments(s, from, to) {
		const first = startOf(s);
		const after = addDays(from && from > first ? from : first, -1);
		return renewals(s, after, to).map(d => payment(s, d));
	}
	// What a payment was, in short, to tell if it changed after going into your spending
	const sig = p => `${p.skip ? 'skip' : p.amount}|${p.cad}|${p.note}`;

	// How often, in words
	function cycleName(s) {
		if (s.every === 1) return { day: 'Daily', week: 'Weekly', month: 'Monthly', year: 'Yearly' }[s.unit];
		return `Every ${s.every} ${s.unit}s`;
	}
	// A cost turned into how much it is per month, for totals
	const perMonth = s => nowPrice(s) * { day: 365.25 / 12, week: 52.1775 / 12, month: 1, year: 1 / 12 }[s.unit] / s.every;

	// ── Exchange rates ───────────────────────────
	// Canadian dollars per unit of another currency, from the Bank of Canada's daily
	// rates (with the European Central Bank's as a backup). Kept on the device, so
	// each day's rate is only looked up once.

	let cache;
	const rates = () => { if (!cache) { try { cache = JSON.parse(localStorage.getItem(RATES)) || {}; } catch (e) { cache = {}; } } return cache; };
	const remember = (k, v) => { rates()[k] = v; try { localStorage.setItem(RATES, JSON.stringify(cache)); } catch (e) {} };

	async function rate(currency, date = today()) {
		if (currency === 'CAD') return 1;
		if (date > today()) date = today();
		const k = `${currency} ${date}`;
		if (rates()[k]) return rates()[k];
		let r = 0;
		try {
			const res = await fetch(`https://www.bankofcanada.ca/valet/observations/FX${currency}CAD/json?start_date=${addDays(date, -10)}&end_date=${date}`);
			const obs = (await res.json()).observations || [];
			const last = obs.length && obs[obs.length - 1][`FX${currency}CAD`];
			r = last ? Number(last.v) : 0;
		} catch (e) {}
		if (!(r > 0)) {
			try {
				const res = await fetch(`https://api.frankfurter.dev/v1/${date}?base=${currency}&symbols=CAD`);
				r = Number(((await res.json()).rates || {}).CAD) || 0;
			} catch (e) {}
		}
		if (!(r > 0)) throw new Error('No exchange rate for ' + currency);
		remember(k, r);
		remember(`${currency} latest`, r);
		return r;
	}
	// The newest rate already looked up, for showing estimates straight away
	const lastRate = currency => currency === 'CAD' ? 1 : rates()[`${currency} latest`] || 0;

	// What a payment costs in Canadian dollars: the amount typed in, or converted at that day's rate
	async function cadOn(s, date) {
		const p = payment(s, date);
		if (p.skip) return 0;
		if (s.currency === 'CAD') return p.amount;
		if (p.cad !== '') return p.cad;
		return cents(p.amount * await rate(s.currency, date));
	}
	// The same, straight away, from the newest rate on hand (0 if there isn't one yet);
	// with no date, the next payment
	function cadNow(s, date) {
		const p = payment(s, date || next(s) || s.ends || today());
		if (p.skip) return 0;
		if (s.currency === 'CAD') return p.amount;
		if (p.cad !== '') return p.cad;
		return cents(p.amount * lastRate(s.currency));
	}

	// ── The site icon for a web address ──────────
	const domain = website => String(website || '').trim().toLowerCase().replace(/^[a-z]+:\/\//, '').replace(/^www\./, '').split(/[/?#]/)[0];
	const siteIcon = website => domain(website) && /\./.test(domain(website)) ? `https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain(website))}&sz=128` : '';

	// What the Subscription Tracker has saved on this device, if it's been used here
	function onDevice() {
		try { return JSON.parse(localStorage.getItem(STORE)) || null; } catch (e) { return null; }
	}

	return { TABLE, CHARGES, STORE, COLUMNS, CHARGE_COLUMNS, CURRENCIES, UNITS, num, cents, money, today, addDays, row, tidy, fromTable, chargesFrom, renewals, next, ended, gone,
		startOf, priceOn, nowPrice, payment, payments, sig, cycleName, perMonth, rate, lastRate, cadOn, cadNow, domain, siteIcon, onDevice };
})();
// The clearer name, for the Spending Tracker, which loads this file too
const Subscriptions = Object.assign({ signature: SUB.sig }, SUB);
