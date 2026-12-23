(function () {
	const $ = id => document.getElementById(id);
	const today = Subscriptions.today;
	const niceDate = d => new Date(d + 'T12:00').toLocaleDateString('en-CA', { month: 'short', day: 'numeric', year: d.slice(0, 4) === today().slice(0, 4) ? undefined : 'numeric' });
	const uuid = () => crypto.randomUUID ? crypto.randomUUID() : [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, '0')).join('');
	const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
	const PENCIL_ICON = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16z"/><path d="M13.5 6.5l4 4"/></svg>';
	const formatCad = n => Subscriptions.money(n, 'CAD');

	// ── What's kept on this device ───────────────
	// subs: your subscriptions. categories: the Spending Tracker's list. queue: changes the Sheet hasn't got yet.

	let data;
	try { data = JSON.parse(localStorage.getItem(Subscriptions.STORE)); } catch (e) {}
	data = Object.assign({ subs: {}, categories: [], queue: [], lastSync: 0 }, data || {});
	// What's saved has a version. When its shape changes, raise DATA_VERSION and upgrade older
	// data here, one version at a time (if (data.v < 2) { …; data.v = 2; }), so nothing saved is lost.
	const DATA_VERSION = 1;
	if (!(data.v >= 1)) data.v = 1;  // saved before versions were added
	if (data.v > DATA_VERSION) console.warn('Saved by a newer version of this tool; it may not all show here.');
	data.settings = Object.assign({ url: '', key: '' }, data.settings || {});
	for (const s of Object.values(data.subs)) Subscriptions.tidy(s);
	const keep = () => { try { localStorage.setItem(Subscriptions.STORE, JSON.stringify(data)); } catch (e) { say('This device is out of room, so this wasn\u2019t saved.'); } };

	// The Spending Tracker on this device, for its categories and its Sheet
	const spending = () => { try { return JSON.parse(localStorage.getItem('spending-tracker')) || {}; } catch (e) { return {}; } };
	function categories() {
		const list = data.categories.length ? data.categories : (spending().categories || Spending.STARTERS);
		return list.slice().sort((a, b) => Spending.alpha(a.name, b.name));
	}
	const emojiOf = name => (categories().find(c => c.name === name) || { emoji: '🏷️' }).emoji;

	const queue = (op, later) => syncer.queue(op, later);  // waits for the next sync (sync.js)

	// ── Syncing with the Sheet ───────────────────

	const connected = () => syncer.connected();  // to a Sheet, or a file
	const headers = cols => cols.map(c => c[0]), formats = cols => cols.map(c => c[1]);

	function changeToRows(op) {
		if (op.type === 'save') return data.subs[op.id] && { action: 'save', table: Subscriptions.TABLE, headers: headers(Subscriptions.COLUMNS), formats: formats(Subscriptions.COLUMNS), rows: [Subscriptions.row(data.subs[op.id])] };
		if (op.type === 'delete') return { action: 'delete', table: Subscriptions.TABLE, id: 'Subscription ID', ids: [op.id] };
		if (op.type === 'categories') return { action: 'replace', table: Spending.CATEGORIES, headers: Spending.CATEGORY_COLUMNS.map(c => c[0]), formats: Spending.CATEGORY_COLUMNS.map(c => c[1]), rows: data.categories.map(c => [c.emoji, c.name]) };
	}

	// Saving and syncing are the shared sync.js: the Sheet, or a file on this computer. This says
	// how changes become rows (changeToRows) and how what comes back is merged in (apply).
	const syncer = ToolSync({
		tool: 'subscription-tracker', name: 'Subscription Tracker',
		data: () => data, keep,
		conn: { get: () => data.settings },
		toOps: changeToRows,
		pull: () => [Subscriptions.TABLE, Spending.CATEGORIES],
		apply(tables) {
			// What the Sheet has, with any changes made while this was happening on top
			const fresh = Subscriptions.fromTable(tables[Subscriptions.TABLE]);
			for (const op of data.queue) {
				if (op.type === 'save' && data.subs[op.id]) fresh[op.id] = data.subs[op.id];
				if (op.type === 'delete') delete fresh[op.id];
			}
			data.subs = fresh;
			const list = Spending.categoriesFrom(tables[Spending.CATEGORIES]);
			if (list.length && !data.queue.some(op => op.type === 'categories')) data.categories = list;
		},
		everything: () => Object.keys(data.subs).map(id => ({ type: 'save', id })).concat(data.categories.length ? [{ type: 'categories' }] : []),
		render: () => { render(); freshRates(); },  // freshRates: any currencies that came from the Sheet
		shown: () => { $('nudge').hidden = connected() || nudgeClosed; },
	});
	const sync = () => syncer.run();

	const showSync = () => syncer.show();

	// ── Messages ─────────────────────────────────

	// Messages pop up at the bottom for a few seconds, longer if there's more to read; a deletion offers Undo.
	let toastTimer;
	function say(text, undo) {
		if (!text) return;
		const toast = $('toast');
		clearTimeout(toastTimer);
		$('toast-text').textContent = text;
		$('toast-undo').hidden = !undo;
		$('toast-undo').onclick = () => { hide(); undo(); };
		// An open pop-up blocks taps outside it, so the toast goes inside the top one (or back under the page)
		const host = [...document.querySelectorAll('dialog[open]')].pop() || $('toast-home');
		if (toast.parentElement !== host) { toast.classList.remove('show'); host.append(toast); }
		requestAnimationFrame(() => requestAnimationFrame(() => toast.classList.add('show')));
		const hide = () => toast.classList.remove('show');
		toastTimer = setTimeout(hide, Math.min(8000, (undo ? 6000 : 3000) + text.length * 30));
	}

	// ── Logos ────────────────────────────────────
	// Your own upload, or the website's icon, or the service's first letter if neither is there

	function logo(subscription, big) {
		const box = el('span', { className: 'subscription-logo' + (big ? ' big' : '') });
		box.setAttribute('aria-hidden', 'true');
		const letter = () => { box.classList.remove('has-img'); box.replaceChildren((subscription.service || '?').trim().charAt(0).toUpperCase() || '?'); };
		const src = subscription.logo || Subscriptions.siteIcon(subscription.website);
		if (!src) { letter(); return box; }
		const img = el('img', { src, alt: '', referrerPolicy: 'no-referrer' });
		img.addEventListener('error', letter);
		// Google answers with a small grey globe when a site has no icon: show the letter instead
		img.addEventListener('load', () => { if (!subscription.logo && img.naturalWidth <= 16) letter(); });
		box.classList.add('has-img');
		box.append(img);
		return box;
	}

	// ── The list ─────────────────────────────────

	function whenText(d) {
		const days = Math.round((new Date(d + 'T12:00') - new Date(today() + 'T12:00')) / 864e5);
		if (days === 0) return 'Today';
		if (days === 1) return 'Tomorrow';
		return days < 7 ? `${niceDate(d)} · in ${days} days` : niceDate(d);
	}

	function subscriptionRow(subscription) {
		const pencil = el('button', { type: 'button', className: 'icon-btn', innerHTML: PENCIL_ICON });
		pencil.setAttribute('aria-label', `Edit ${subscription.service}`);
		pencil.addEventListener('click', () => openSubscription(subscription.id));
		const over = Subscriptions.gone(subscription), nextRenewal = over ? '' : Subscriptions.next(subscription);
		const about = [subscription.company && subscription.company !== subscription.service ? subscription.company : '', subscription.category ? `${emojiOf(subscription.category)} ${subscription.category}` : '', Subscriptions.cycleName(subscription)].filter(Boolean).join(' · ');
		const price = el('span', { className: 'amount', textContent: Subscriptions.money(over ? Subscriptions.nowPrice(subscription) : Subscriptions.payment(subscription, nextRenewal || today()).amount, subscription.currency) });
		const inCad = subscription.currency === 'CAD' ? null : Subscriptions.cadNow(subscription);
		const soon = nextRenewal && (new Date(nextRenewal + 'T12:00') - new Date(today() + 'T12:00')) / 864e5 < 3;
		return el('div', { className: 'subscription' + (over ? ' is-ended' : '') },
			logo(subscription),
			el('div', {}, el('b', { textContent: subscription.service }), el('span', { className: 'muted', textContent: about })),
			el('div', { className: 'price-and-date' }, price,
				...(inCad ? [el('span', { className: 'muted', textContent: `≈ ${formatCad(inCad)}` })] : []),
				el('span', { className: 'muted' + (soon ? ' soon' : ''), textContent: over ? (subscription.ends ? `${subscription.archived ? 'Archived' : 'Ended'} ${niceDate(subscription.ends)}` : 'Archived') : nextRenewal ? whenText(nextRenewal) : '' }),
				...(!over && subscription.ends ? [el('span', { className: 'muted', textContent: `Ends ${niceDate(subscription.ends)}` })] : []),
				...(over ? [el('span', { className: 'muted', textContent: paidText(subscription) })] : [])),
			pencil);
	}

	// What an archived one cost in all
	function paidText(s) {
		const list = Subscriptions.payments(s, '', s.ends && s.ends < today() ? s.ends : today()).filter(p => !p.skip);
		if (!list.length) return 'No payments';
		return `${Subscriptions.money(list.reduce((t, p) => t + p.amount, 0), s.currency)} over ${list.length === 1 ? '1 payment' : `${list.length} payments`}`;
	}

	function render() {
		const all = Object.values(data.subs), live = all.filter(s => !Subscriptions.gone(s)), gone = all.filter(s => Subscriptions.gone(s));
		live.sort((a, b) => Subscriptions.next(a).localeCompare(Subscriptions.next(b)) || Spending.alpha(a.service, b.service));

		// Totals in Canadian dollars; ones still waiting on an exchange rate are left out until it's in
		const toCad = s => s.currency === 'CAD' ? 1 : s.cad !== '' ? s.cad / Subscriptions.nowPrice(s) : Subscriptions.lastRate(s.currency);
		const monthly = s => Subscriptions.perMonth(s) * (toCad(s) || 0);
		const month = live.reduce((t, s) => t + monthly(s), 0);
		const t = today(), in30 = Subscriptions.addDays(t, 30);
		let soon = 0;
		for (const s of live) for (const p of Subscriptions.payments(s, t, in30)) soon += Subscriptions.cadNow(s, p.date);
		const stat = (label, value, note) => el('div', {}, el('dt', { textContent: label }), el('dd', { textContent: value }), ...(note ? [el('span', { className: 'muted', textContent: note })] : []));
		$('summary-stats').replaceChildren(
			stat('Each month', formatCad(month), live.length === 1 ? '1 subscription' : `${live.length} subscriptions`),
			stat('Each year', formatCad(month * 12)),
			stat('Next 30 days', formatCad(soon)));

		const out = [];
		if (live.length) out.push(el('div', { className: 'list-head' }, el('h2', { textContent: 'Coming up' })), ...live.map(subscriptionRow));
		$('active-list').replaceChildren(...(out.length ? out : [el('p', { className: 'muted', textContent: gone.length ? 'Nothing active. Archived ones are under Archive.' : 'No subscriptions yet. Tap Add a subscription to start.' })]));
		gone.sort((a, b) => (b.ends || '9').localeCompare(a.ends || '9'));
		$('archived-list').replaceChildren(...(gone.length ? gone.map(subscriptionRow) : [el('p', { className: 'muted', textContent: 'Nothing archived.' })]));
		if (view() === 'calendar') renderCalendar();

		// Where it goes, each month
		const byCat = {};
		for (const s of live) { const c = s.category || 'Other'; byCat[c] = (byCat[c] || 0) + monthly(s); }
		const cats = Object.entries(byCat).sort((a, b) => b[1] - a[1]);
		$('category-side').hidden = !cats.length;
		$('by-category').replaceChildren(...cats.map(([name, v]) => el('div', { className: 'bar-row' },
			el('span', { className: 'emoji', textContent: emojiOf(name) }),
			el('div', {}, el('div', { className: 'bar-label' }, el('span', { textContent: name }), el('span', { className: 'amount', textContent: formatCad(v) })),
				el('div', { className: 'meter' }, el('span', { style: `width: ${cats[0][1] ? v / cats[0][1] * 100 : 0}%` }))))));

		$('companies').replaceChildren(...[...new Set(all.map(s => s.company).filter(Boolean))].map(c => el('option', { value: c })));
	}

	// Rates for the currencies in use, so estimates show; looked up once a day
	async function freshRates() {
		const used = [...new Set(Object.values(data.subs).map(s => s.currency))].filter(c => c !== 'CAD');
		let got = false;
		for (const c of used) { try { await Subscriptions.rate(c); got = true; } catch (e) {} }
		if (got) render();
	}

	// ── Views ────────────────────────────────────

	const view = () => document.querySelector('[name=view]:checked').value;
	function showView() {
		for (const v of ['list', 'calendar', 'archived']) $('view-' + v).hidden = view() !== v;
		if (view() === 'calendar') renderCalendar();
	}
	document.querySelectorAll('[name=view]').forEach(r => r.addEventListener('change', showView));

	// ── Calendar ─────────────────────────────────
	// A month at a time: what renews each day. Past days show what was paid, archived ones included.

	let calendarMonth = today().slice(0, 7), calendarPicked = '';
	const monthName = m => new Date(m + '-15T12:00').toLocaleDateString('en-CA', { month: 'long', year: 'numeric' });
	function dayPayments(from, to) {
		const byDay = {};
		for (const s of Object.values(data.subs)) {
			const upTo = Subscriptions.gone(s) ? (s.ends && s.ends < to ? s.ends : (s.archived ? today() : to)) : to;
			for (const p of Subscriptions.payments(s, from, upTo)) (byDay[p.date] = byDay[p.date] || []).push({ s, p });
		}
		for (const d in byDay) byDay[d].sort((a, b) => Spending.alpha(a.s.service, b.s.service));
		return byDay;
	}
	function renderCalendar() {
		const [y, m] = calendarMonth.split('-').map(Number), days = new Date(y, m, 0).getDate(), lead = new Date(y, m - 1, 1).getDay();
		const from = `${calendarMonth}-01`, to = `${calendarMonth}-${String(days).padStart(2, '0')}`;
		const byDay = dayPayments(from, to);
		let total = 0;
		// What each day costs, in Canadian dollars (skipped payments cost nothing)
		const cost = {};
		for (const [d, list] of Object.entries(byDay)) cost[d] = list.reduce((sum, { s, p }) => sum + (p.skip ? 0 : Subscriptions.cadNow(s, p.date)), 0);
		const top = Math.max(0, ...Object.values(cost));
		const cells = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map(d => el('span', { className: 'weekday', textContent: d }));
		for (let i = 0; i < lead; i++) cells.push(el('span', { className: 'day blank' }));
		for (let n = 1; n <= days; n++) {
			const date = `${calendarMonth}-${String(n).padStart(2, '0')}`, list = byDay[date] || [];
			for (const { s, p } of list) total += Subscriptions.cadNow(s, p.date);
			// A heat map: just the date, darker the more renews that day (tap it for the details)
			const c = cost[date] || 0, heat = c && top ? Math.round(12 + 58 * Math.sqrt(c / top)) : 0;  // square root, so small days still show
			const b = el('button', { type: 'button', className: 'day' + (date === today() ? ' today' : '') + (date === calendarPicked ? ' picked' : '') + (heat > 45 ? ' hot' : '') + (list.length && !c ? ' skipped' : '') },
				el('span', { className: 'day-number', textContent: n }));
			b.style.setProperty('--heat', heat + '%');
			b.setAttribute('aria-label', `${niceDate(date)}: ${list.length ? list.map(({ s, p }) => `${s.service} ${Subscriptions.money(p.amount, s.currency)}${p.skip ? ' (skipped)' : ''}`).join(', ') : 'nothing'}`);
			b.addEventListener('click', () => { calendarPicked = calendarPicked === date ? '' : date; renderCalendar(); });  // tap again to close
			cells.push(b);
		}
		$('calendar').replaceChildren(...cells);
		$('calendar-title').textContent = monthName(calendarMonth);
		$('calendar-total').textContent = formatCad(total);
		$('calendar-total').title = 'In Canadian dollars';
		// The day you tapped: its payments, each one editable
		const list = calendarPicked.startsWith(calendarMonth) ? byDay[calendarPicked] || [] : [];
		$('calendar-day').replaceChildren(...(calendarPicked.startsWith(calendarMonth) ? [el('h2', { textContent: niceDate(calendarPicked) }),
			...(list.length ? list.map(({ s, p }) => paymentRow(s, p, true)) : [el('p', { className: 'muted', textContent: 'Nothing renews this day.' })])] : []));
	}
	const shiftMonth = k => { const [y, m] = calendarMonth.split('-').map(Number), d = new Date(y, m - 1 + k, 15); calendarMonth = d.toLocaleDateString('en-CA').slice(0, 7); renderCalendar(); };
	$('calendar-previous').addEventListener('click', () => shiftMonth(-1));
	$('calendar-next').addEventListener('click', () => shiftMonth(1));

	// ── Payments ─────────────────────────────────

	// One payment: its date, amount (struck-through regular price if changed), and a pencil
	function paymentRow(subscription, payment, withName) {
		const pencil = el('button', { type: 'button', className: 'icon-btn', innerHTML: PENCIL_ICON });
		pencil.setAttribute('aria-label', `Change the ${niceDate(payment.date)} payment${withName ? ' for ' + subscription.service : ''}`);
		pencil.addEventListener('click', () => openPayment(subscription.id, payment.date));
		const label = withName ? subscription.service : niceDate(payment.date) + (payment.date === today() ? ' (today)' : '');
		const amt = el('span', { className: 'amount', textContent: payment.skip ? 'Not charged' : Subscriptions.money(payment.amount, subscription.currency) });
		if (!payment.skip && payment.amount !== payment.regular) amt.append(el('span', { className: 'usual-price', textContent: Subscriptions.money(payment.regular, subscription.currency) }));
		return el('div', { className: 'payment' + (payment.date > today() ? ' is-future' : '') + (payment.skip ? ' is-skipped' : '') },
			...(withName ? [logo(subscription)] : []),
			el('div', {}, el('b', { textContent: label }), ...(payment.note || (payment.cad !== '' && subscription.currency !== 'CAD') ? [el('span', { className: 'muted', textContent: [payment.note, payment.cad !== '' && subscription.currency !== 'CAD' ? `${formatCad(payment.cad)} charged` : ''].filter(Boolean).join(' · ') })] : [])),
			amt, pencil);
	}

	// The payments listed when editing: the most recent, and the next 3
	let paymentsShown = false;
	function renderPayments(s) {
		const upTo = Subscriptions.gone(s) ? (s.ends && s.ends < today() ? s.ends : today()) : Subscriptions.addDays(today(), 400);
		let list = Subscriptions.payments(s, '', upTo);
		const past = list.filter(p => p.date <= today()), future = list.filter(p => p.date > today()).slice(0, 3);
		const shownPast = paymentsShown ? past : past.slice(-6);
		list = future.reverse().concat(shownPast.reverse());
		$('payments-box').hidden = !list.length;
		$('payments-list').replaceChildren(...list.map(p => paymentRow(s, p)));
		$('payments-more').hidden = paymentsShown || past.length <= 6;
		$('payments-more').textContent = `Show all ${past.length} past payments`;
	}
	$('payments-more').addEventListener('click', () => { paymentsShown = true; if (data.subs[editing]) renderPayments(data.subs[editing]); });

	let editingPayment = null;  // { id, date }
	function openPayment(id, date) {
		const subscription = data.subs[id];
		if (!subscription) return;
		editingPayment = { id, date };
		const payment = Subscriptions.payment(subscription, date);
		$('payment-title').textContent = `${subscription.service}, ${niceDate(date)}`;
		$('payment-about').textContent = `Regular price then: ${Subscriptions.money(payment.regular, subscription.currency)}.` + (date > today() ? ' This one is still to come.' : '');
		$('payment-skipped').checked = payment.skip;
		$('payment-amount-label').textContent = `Amount (${subscription.currency})`;
		$('payment-amount').value = payment.skip ? '' : payment.amount.toFixed(2);
		$('payment-amount').placeholder = payment.regular.toFixed(2);
		$('payment-cad-box').hidden = subscription.currency === 'CAD';
		$('payment-cad').value = payment.cad !== '' ? Number(payment.cad).toFixed(2) : '';
		const r = Subscriptions.lastRate(subscription.currency);
		$('payment-cad').placeholder = r && !payment.skip ? (payment.amount * r).toFixed(2) : '';
		$('payment-note').value = payment.note;
		$('payment-reset').hidden = !payment.edited;
		showPaymentProblem('');
		showPaymentFields();
		$('payment-dialog').showModal();
	}
	function showPaymentFields() { $('payment-fields').hidden = $('payment-skipped').checked; }
	$('payment-skipped').addEventListener('change', showPaymentFields);
	function showPaymentProblem(text, box) {
		$('payment-status').textContent = text;
		$('payment-status').classList.toggle('error', !!text);
		document.querySelectorAll('#payment-form .bad').forEach(b => b.classList.remove('bad'));
		if (box) { box.classList.add('bad'); box.focus(); }
	}
	function paymentChanged(s, said) {
		queue({ type: 'save', id: s.id });
		$('payment-dialog').close();
		render();
		if (editing === s.id && $('subscription-dialog').open) renderPayments(s);
		say(said);
		sync();
	}
	$('payment-form').addEventListener('submit', e => {
		e.preventDefault();
		const subscription = editingPayment && data.subs[editingPayment.id];
		if (!subscription) return $('payment-dialog').close();
		const regular = Subscriptions.priceOn(subscription, editingPayment.date), skip = $('payment-skipped').checked;
		const amount = Spending.toNumber($('payment-amount').value), inCad = Spending.toNumber($('payment-cad').value), note = $('payment-note').value.trim();
		if (!skip && amount !== '' && amount < 0) return showPaymentProblem('Type an amount, or tick Not charged this time.', $('payment-amount'));
		if (!skip && inCad !== '' && inCad < 0) return showPaymentProblem('Type the Canadian dollar charge, or leave it empty.', $('payment-cad'));
		const edit = { amount: skip || amount === '' || Spending.toCents(amount) === regular ? '' : Spending.toCents(amount), cad: skip || inCad === '' || subscription.currency === 'CAD' ? '' : Spending.toCents(inCad), skip, note };
		const before = subscription.edits[editingPayment.date];
		if (!edit.skip && edit.amount === '' && edit.cad === '' && !edit.note) delete subscription.edits[editingPayment.date];
		else subscription.edits[editingPayment.date] = edit;
		if (JSON.stringify(before) === JSON.stringify(subscription.edits[editingPayment.date])) return $('payment-dialog').close();
		const p = Subscriptions.payment(subscription, editingPayment.date);
		paymentChanged(subscription, p.skip ? `${niceDate(p.date)} marked as not charged.` : `${niceDate(p.date)} payment: ${Subscriptions.money(p.amount, subscription.currency)}.`);
	});
	$('payment-reset').addEventListener('click', () => {
		const s = editingPayment && data.subs[editingPayment.id];
		if (!s) return;
		delete s.edits[editingPayment.date];
		paymentChanged(s, `${niceDate(editingPayment.date)} is back to the regular price.`);
	});

	// ── Adding and editing ───────────────────────

	let editing = null, upload = '';
	function fillSelects() {
		$('currency').replaceChildren(...Subscriptions.CURRENCIES.map(c => el('option', { value: c, textContent: c })));
		fillCategories();
	}
	function fillCategories(pick) {
		const was = pick || $('category').value;
		const list = categories();
		$('category').replaceChildren(...list.map(c => el('option', { value: c.name, textContent: `${c.emoji} ${c.name}` })));
		if (was && list.some(c => c.name === was)) $('category').value = was;
	}
	function cycleOf(s) {
		if (s.every === 1 && s.unit !== 'day') return s.unit;
		return 'custom';
	}
	function showCustom() {
		const custom = (document.querySelector('[name=cycle]:checked') || {}).value === 'custom';
		$('custom-cycle-box').hidden = !custom;
	}
	document.querySelectorAll('[name=cycle]').forEach(r => r.addEventListener('change', showCustom));

	function openSubscription(id) {
		const subscription = id && data.subs[id];
		editing = subscription ? id : null;
		fillSelects();
		$('subscription-title').textContent = subscription ? 'Edit subscription' : 'New subscription';
		$('subscription-save').textContent = subscription ? 'Save' : 'Add';
		$('delete').hidden = !subscription;
		$('service').value = subscription ? subscription.service : '';
		$('company').value = subscription ? subscription.company : '';
		$('website').value = subscription ? subscription.website : '';
		upload = subscription ? subscription.logo : '';
		$('amount').value = subscription ? Subscriptions.nowPrice(subscription).toFixed(2) : '';
		$('new-price-date-box').hidden = true;
		$('start-date').value = subscription ? subscription.start : '';
		$('archive').hidden = !subscription;
		$('archive').textContent = subscription && Subscriptions.gone(subscription) ? 'Unarchive' : 'Archive';
		paymentsShown = false;
		if (subscription) renderPayments(subscription); else $('payments-box').hidden = true;
		$('currency').value = subscription ? subscription.currency : 'CAD';
		$('cad-amount').value = subscription && subscription.cad !== '' ? Number(subscription.cad).toFixed(2) : '';
		const cyc = subscription ? cycleOf(subscription) : 'month';
		document.querySelectorAll('[name=cycle]').forEach(r => { r.checked = r.value === cyc; });
		$('cycle-count').value = subscription ? subscription.every : 1;
		$('cycle-unit').value = subscription ? subscription.unit : 'month';
		showCustom();
		$('next-renewal').value = subscription ? (Subscriptions.next(subscription) || subscription.anchor) : '';
		$('end-date').value = subscription ? subscription.ends : '';
		const names = categories().map(c => c.name);
		const pick = subscription ? subscription.category : (names.includes('Bills') ? 'Bills' : names[0]);
		if (pick && !names.includes(pick)) $('category').append(el('option', { value: pick, textContent: `🏷️ ${pick}` }));
		$('category').value = pick || '';
		$('to-spending').checked = subscription ? subscription.toSpending : true;
		$('notes').value = subscription ? subscription.notes : '';
		showProblem('');
		showLogo();
		showCad();
		$('subscription-dialog').showModal();
		if (!subscription) $('service').focus();
	}
	$('add-subscription').addEventListener('click', () => openSubscription(null));

	function showProblem(text, box) {
		$('subscription-status').textContent = text;
		$('subscription-status').classList.toggle('error', !!text);
		document.querySelectorAll('#subscription-form .bad').forEach(b => b.classList.remove('bad'));
		if (box) { box.classList.add('bad'); box.focus(); }
	}

	// The logo preview follows the service, website and any upload
	function showLogo() {
		$('logo-preview').replaceWith(Object.assign(logo({ service: $('service').value, website: $('website').value, logo: upload }, true), { id: 'logo-preview' }));
		$('remove-logo').hidden = !upload;
		$('upload-logo').textContent = upload ? 'Upload a different logo' : 'Upload a logo';
		$('logo-note').textContent = upload ? 'Using your own logo.' : 'The logo comes from the website. If it looks blurry, upload your own: SVG, WebP or PNG.';
	}
	let logoTimer;
	$('website').addEventListener('input', () => { clearTimeout(logoTimer); logoTimer = setTimeout(showLogo, 500); });
	$('service').addEventListener('input', () => { if (!upload && !Subscriptions.siteIcon($('website').value)) showLogo(); });
	$('upload-logo').addEventListener('click', () => $('logo-file').click());
	$('remove-logo').addEventListener('click', () => { upload = ''; showLogo(); });

	// An uploaded logo is shrunk to 128 pixels square, so it fits in a Sheet cell
	$('logo-file').addEventListener('change', async () => {
		const file = $('logo-file').files[0];
		$('logo-file').value = '';
		if (!file) return;
		if (!/^image\/(svg\+xml|webp|png)$/.test(file.type) && !/\.(svg|webp|png)$/i.test(file.name)) return say('Pick an SVG, WebP or PNG file.');
		const url = URL.createObjectURL(file);
		try {
			const img = await new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = url; });
			const size = 128, c = document.createElement('canvas');
			c.width = c.height = size;
			const w = img.naturalWidth || size, h = img.naturalHeight || size, k = Math.min(size / w, size / h);
			c.getContext('2d').drawImage(img, (size - w * k) / 2, (size - h * k) / 2, w * k, h * k);
			let data = c.toDataURL('image/webp', 0.9);
			if (!data.startsWith('data:image/webp')) data = c.toDataURL('image/png');
			if (data.length > 45000) return say('That logo is too detailed to save. Try a simpler file.');
			upload = data;
			showLogo();
		} catch (e) {
			say('Couldn\u2019t read that file. Try a different one.');
		} finally {
			URL.revokeObjectURL(url);
		}
	});

	// Another currency: show the Canadian dollar box, with today's estimate as a hint
	function showCad() {
		const cur = $('currency').value, foreign = cur !== 'CAD';
		$('cad-amount-box').hidden = !foreign;
		if (!foreign) return;
		const amount = Spending.toNumber($('amount').value), r = Subscriptions.lastRate(cur);
		$('cad-amount').placeholder = amount && r ? (amount * r).toFixed(2) : '';
		$('cad-note').textContent = r && amount ? `About ${formatCad(amount * r)} at today's rate. Leave it empty to convert each renewal at that day's Bank of Canada rate.` : 'Leave it empty to convert each renewal at that day\u2019s Bank of Canada rate.';
		if (!r) Subscriptions.rate(cur).then(showCad, () => {});
	}
	$('currency').addEventListener('change', showCad);
	$('amount').addEventListener('input', showCad);

	// Changing the price of one you've paid before: ask when the new price starts
	$('amount').addEventListener('input', () => {
		const s = editing && data.subs[editing];
		if (!s) return;
		const amount = Spending.toNumber($('amount').value), had = Subscriptions.payments(s, '', today()).length;
		const changed = amount !== '' && Spending.toCents(amount) !== Subscriptions.nowPrice(s);
		if (changed && had && $('new-price-date-box').hidden) $('new-price-date').value = Subscriptions.next(s) || today();
		$('new-price-date-box').hidden = !(changed && had);
	});

	$('subscription-form').addEventListener('submit', e => {
		e.preventDefault();
		const service = $('service').value.trim().replace(/\s+/g, ' '), amount = Spending.toNumber($('amount').value);
		if (!service) return showProblem('Type the name of the service.', $('service'));
		if (amount === '' || amount <= 0) return showProblem('Type what it costs.', $('amount'));
		const currency = $('currency').value, inCad = currency === 'CAD' ? '' : Spending.toNumber($('cad-amount').value);
		if (inCad !== '' && inCad <= 0) return showProblem('Type the Canadian dollar charge, or leave it empty.', $('cad-amount'));
		const cyc = document.querySelector('[name=cycle]:checked').value;
		const every = cyc === 'custom' ? Math.round(Number($('cycle-count').value)) : 1, unit = cyc === 'custom' ? $('cycle-unit').value : cyc;
		if (!(every >= 1 && every <= 99)) return showProblem('Type how often, from 1 to 99.', $('cycle-count'));
		const anchor = $('next-renewal').value;
		if (!anchor) return showProblem('Pick the date of the next renewal.', $('next-renewal'));
		const ends = $('end-date').value;
		if (ends && ends < anchor && !editing) return showProblem('The end date is before the next renewal.', $('end-date'));
		const before = editing && data.subs[editing];
		const toSpending = $('to-spending').checked;
		const start = $('start-date').value;
		if (start && start > anchor) return showProblem('Started can\u2019t be after the next renewal.', $('start-date'));
		// The price: a new starting price, or a change from a date with earlier payments kept as they were
		let base = Spending.toCents(amount), prices = before ? before.prices.slice() : [], cadNow = inCad === '' ? '' : Spending.toCents(inCad);
		if (before && Spending.toCents(amount) !== Subscriptions.nowPrice(before)) {
			const from = $('new-price-date-box').hidden ? '' : $('new-price-date').value;
			if (from && from > Subscriptions.startOf(before)) {
				base = before.amount;
				prices = prices.filter(c => c.from < from).concat({ from, amount: Spending.toCents(amount) });
			} else prices = [];
			if (before.cad !== '' && cadNow === before.cad) cadNow = '';  // the old Canadian dollar charge was for the old price
		} else if (before) base = before.amount;
		const subscription = {
			id: editing || uuid(), service, company: $('company').value.trim().replace(/\s+/g, ' '), website: $('website').value.trim(),
			category: $('category').value, amount: base, prices, edits: before ? before.edits : {}, currency, cad: cadNow, every, unit, anchor, ends,
			start, archived: before ? before.archived && !!ends : false,
			toSpending,
			// Renewals go into spending from today on: from when it's added, or switched on
			spendFrom: toSpending ? (before && before.toSpending && before.spendFrom ? before.spendFrom : Subscriptions.addDays(today(), -1)) : '',
			notes: $('notes').value.trim(), logo: upload, logged: before ? before.logged : new Date().toISOString(),
		};
		const same = before && Object.keys(subscription).every(k => JSON.stringify(subscription[k]) === JSON.stringify(before[k]) || (k === 'anchor' && Subscriptions.next(before) === subscription.anchor));
		$('subscription-dialog').close();
		if (same) return;
		data.subs[subscription.id] = subscription;
		queue({ type: 'save', id: subscription.id });
		render();
		say(before ? `Saved ${service}.` : `Added ${service}. Next renewal ${niceDate(Subscriptions.next(subscription) || anchor)}.`);
		sync();
		if (currency !== 'CAD') freshRates();
	});

	// Archive: payments up to today count as made, and nothing after. Unarchive starts it again.
	$('archive').addEventListener('click', () => {
		const subscription = data.subs[editing];
		if (!subscription) return;
		const before = { archived: subscription.archived, ends: subscription.ends };
		const back = () => { Object.assign(subscription, before); queue({ type: 'save', id: subscription.id }); render(); sync(); };
		if (Subscriptions.gone(subscription)) {
			subscription.archived = false;
			if (subscription.ends && subscription.ends <= today()) subscription.ends = '';
			say(`${subscription.service} is active again. Next renewal ${niceDate(Subscriptions.next(subscription))}.`, () => { back(); say(`${subscription.service} is archived again.`); });
		} else {
			subscription.archived = true;
			if (!subscription.ends || subscription.ends > today()) subscription.ends = today();
			say(`Archived ${subscription.service}. Nothing renews after today.`, () => { back(); say(`${subscription.service} is back.`); });
		}
		queue({ type: 'save', id: subscription.id });
		$('subscription-dialog').close();
		render();
		sync();
	});

	$('delete').addEventListener('click', () => {
		const subscription = data.subs[editing];
		if (!subscription) return;
		delete data.subs[subscription.id];
		queue({ type: 'delete', id: subscription.id });
		$('subscription-dialog').close();
		render();
		sync();
		say(`Deleted ${subscription.service}. What's already in your spending stays.`, () => {
			data.subs[subscription.id] = subscription;
			queue({ type: 'save', id: subscription.id });
			render();
			sync();
			say(`${subscription.service} is back.`);
		});
	});

	// ── A new category ───────────────────────────
	// Added to the list both tools share: in the Sheet, and in the Spending Tracker on this device

	$('new-category').addEventListener('click', () => {
		$('category-emoji').value = '';
		$('category-name').value = '';
		showCategoryProblem('');
		$('category-dialog').showModal();
		$('category-emoji').focus();
	});
	function showCategoryProblem(text, box) {
		$('category-status').textContent = text || 'It\u2019s added to the Spending Tracker\u2019s categories too.';
		$('category-status').classList.toggle('error', !!text);
		document.querySelectorAll('#category-form .bad').forEach(b => b.classList.remove('bad'));
		if (box) { box.classList.add('bad'); box.focus(); }
	}
	$('category-emoji').addEventListener('input', () => { if ($('category-emoji').classList.contains('bad')) showCategoryProblem(''); });
	$('category-form').addEventListener('submit', e => {
		e.preventDefault();
		const emoji = $('category-emoji').value.trim(), name = $('category-name').value.trim().replace(/\s+/g, ' ');
		if (!Spending.oneEmoji(emoji)) return showCategoryProblem('Pick one emoji, like 📺 or 🎵. On a phone, the emoji key is on the keyboard.', $('category-emoji'));
		if (!name) return showCategoryProblem('Give it a name.', $('category-name'));
		const list = categories();
		const same = list.find(c => c.name.toLowerCase() === name.toLowerCase());
		if (!same) {
			data.categories = list.concat({ emoji, name });
			queue({ type: 'categories', id: 'categories' });
			// The Spending Tracker on this device gets it straight away, and sends it on if it syncs
			try {
				const sp = JSON.parse(localStorage.getItem('spending-tracker')) || {};
				{
					sp.categories = sp.categories || Spending.STARTERS.slice();
					if (!sp.categories.some(c => c.name.toLowerCase() === name.toLowerCase())) sp.categories.push({ emoji, name });
					if (!connected()) { sp.queue = (sp.queue || []).filter(o => o.type !== 'categories'); sp.queue.push({ type: 'categories' }); }
					localStorage.setItem('spending-tracker', JSON.stringify(sp));
				}
			} catch (err) {}
			sync();
		}
		const pick = same ? same.name : name;
		$('category-dialog').close();
		fillCategories(pick);
		say(same ? `${same.emoji} ${same.name} is already a category, so it's picked.` : `Added ${emoji} ${name}.`);
	});

	// ── A bubble above Settings until a Sheet is connected ──

	let nudgeClosed = false;
	$('nudge-close').addEventListener('click', () => { nudgeClosed = true; $('nudge').hidden = true; });
	$('nudge-settings').addEventListener('click', () => $('open-settings').click());

	// ── Pop-ups ──────────────────────────────────

	// Opening a pop-up focuses the pop-up itself, so Done isn't highlighted
	const showModal = HTMLDialogElement.prototype.showModal;
	HTMLDialogElement.prototype.showModal = function () {
		showModal.call(this);
		this.tabIndex = -1;
		this.focus({ preventScroll: true });
	};

	// iPhone: keep pop-ups above the keyboard, and their header (with Done) in view
	(function () {
		const viewport = window.visualViewport;
		if (viewport) {
			const fitDialogs = () => {
				document.documentElement.style.setProperty('--vh', viewport.height + 'px');
				const keyboard = viewport.height < innerHeight - 80;
				document.querySelectorAll('dialog[open]').forEach(d => {
					if (keyboard) Object.assign(d.style, { top: viewport.offsetTop + 8 + 'px', bottom: 'auto', margin: '0 auto', maxHeight: viewport.height - 16 + 'px' });
					else Object.assign(d.style, { top: '', bottom: '', margin: '', maxHeight: '' });
					const f = d.querySelector(':focus');
					if (keyboard && f && f.matches('input, textarea, select')) { d.scrollTop = 0; f.scrollIntoView({ block: 'nearest' }); }
				});
			};
			viewport.addEventListener('resize', fitDialogs);
			viewport.addEventListener('scroll', fitDialogs);
			fitDialogs();
		}
		document.querySelectorAll('dialog').forEach(d => {
			d.addEventListener('scroll', () => { if (d.scrollTop) d.scrollTop = 0; });
			d.addEventListener('focusin', e => {
				const body = d.querySelector('.dialog-body');
				if (body && body.contains(e.target)) setTimeout(() => { d.scrollTop = 0; e.target.scrollIntoView({ block: 'nearest' }); }, 300);
			});
		});
	})();

	document.querySelectorAll('dialog').forEach(d => {
		d.querySelector('[data-close]').addEventListener('click', () => d.close());
		d.addEventListener('click', e => { if (e.target === d) d.close(); });  // tapping outside
	});
	$('open-guide').addEventListener('click', () => $('guide').showModal());
	$('open-settings').addEventListener('click', () => { fillConnection(); $('settings').showModal(); });

	// ── The Sheet connection ─────────────────────
	// Once connected, the address and key are locked until you tap Edit.

	let editingSheet = false;
	const spendingSheet = () => { const s = spending().settings || {}; return s.url && s.key ? s : null; };
	function showConnection(message) {
		const connected = syncer.sheetOn(), locked = connected && !editingSheet;  // the Sheet itself, whichever place is chosen
		for (const id of ['sheet-url', 'sheet-key']) { $(id).readOnly = locked; $(id).classList.toggle('locked', locked); }
		$('connect').disabled = locked;
		$('edit-sheet').disabled = !connected;
		$('edit-sheet').textContent = editingSheet ? 'Cancel' : 'Edit';
		$('disconnect').hidden = !(connected && editingSheet);
		const other = spendingSheet();
		$('use-spending-row').hidden = !other || (other.url === data.settings.url && other.key === data.settings.key);
		$('sheet-state').className = 'sheet-state' + (connected ? ' on' : '') + (connected && syncer.problem && syncer.problem !== 'offline' ? ' trouble' : '');
		$('sheet-state-text').textContent = !connected ? 'Not connected' : syncer.problem === 'key' ? 'Key not accepted' : syncer.problem && syncer.problem !== 'offline' ? 'Connected, but not syncing' : syncer.problem === 'offline' ? 'Connected, offline for now' : 'Sync is on';
		$('connect-status').textContent = message !== undefined ? message : connected ? $('sync-status').textContent : 'Paste in the address and key from setting up sync, then tap Save. The Guide shows how.';
	}
	function fillConnection() {
		$('sheet-url').value = data.settings.url;
		$('sheet-key').value = data.settings.key;
		editingSheet = false;
		showConnection();
	}
	document.querySelectorAll('[data-open-guide]').forEach(b => b.addEventListener('click', () => {
		$('settings').close();
		$('guide').showModal();
		const at = $(b.dataset.openGuide || 'guide-setup');
		if (at) at.scrollIntoView({ block: 'start' });
	}));
	$('edit-sheet').addEventListener('click', () => {
		if (editingSheet) return fillConnection();
		editingSheet = true;
		showConnection('Change the address or key, then tap Save.');
		$('sheet-url').focus();
	});
	async function connect(url, key, done) {
		Object.assign(data.settings, { url, key });
		// Everything here goes up to the Sheet
		for (const id of Object.keys(data.subs)) if (!data.queue.some(o => o.id === id)) data.queue.push({ type: 'save', id });
		keep();
		editingSheet = false;
		showConnection('Connecting…');
		await sync();
		showConnection(syncer.problem ? $('sync-status').textContent : done);
	}
	$('connect').addEventListener('click', async () => {
		const url = $('sheet-url').value.trim(), key = $('sheet-key').value.trim();
		if (!/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(url)) return showConnection('That address doesn\u2019t look right. It starts with https://script.google.com/macros/s/ and ends with /exec.');
		if (!key) return showConnection('Paste in the key too.');
		showConnection('Checking the Sheet…');
		if (!(await syncer.checkSheet(url, key))) return showConnection('Not connected. Nothing was changed in that Sheet.');  // another tracker's Sheet, and you said no
		connect(url, key, 'Connected. Your subscriptions are syncing.');
	});
	$('use-spending').addEventListener('click', () => {
		const other = spendingSheet();
		if (!other) return;
		$('sheet-url').value = other.url;
		$('sheet-key').value = other.key;
		connect(other.url, other.key, 'Connected to the Spending Tracker\u2019s Sheet.');
	});
	$('disconnect').addEventListener('click', () => {
		Object.assign(data.settings, { url: '', key: '' });
		keep();
		syncer.problem = '';
		fillConnection();
		showConnection('Sync is off on this device. Your subscriptions stay here, and in what was already synced.');
		showSync();
	});

	$('copy-script').addEventListener('click', async () => {
		const button = $('copy-script');
		try {
			const text = fetch('/assets/js/projects/2026-12b/sheet-script.gs').then(r => { if (!r.ok) throw new Error(); return r.text(); });
			// Safari needs the copy to start right at the tap, so it's given the download to wait for
			if (window.ClipboardItem) await navigator.clipboard.write([new ClipboardItem({ 'text/plain': text.then(t => new Blob([t], { type: 'text/plain' })) })]);
			else await navigator.clipboard.writeText(await text);
			button.textContent = 'Copied';
		} catch (e) {
			button.textContent = 'Couldn\u2019t copy';
			open('/assets/js/projects/2026-12b/sheet-script.gs', '_blank', 'noopener');
		}
		setTimeout(() => { button.textContent = 'Copy the script'; }, 2000);
	});

	$('export').addEventListener('click', () => {
		const cell = v => /[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v);
		const cols = Subscriptions.COLUMNS.filter(c => c[0] !== 'Logo');
		const at = cols.map(c => Subscriptions.COLUMNS.indexOf(c));
		const lines = [cols.map(c => c[0])].concat(Object.values(data.subs).map(s => at.map(i => Subscriptions.row(s)[i])));
		const link = el('a', { href: URL.createObjectURL(new Blob([lines.map(r => r.map(cell).join(',')).join('\r\n')], { type: 'text/csv' })), download: `subscriptions-${today()}.csv` });
		link.click();
		setTimeout(() => URL.revokeObjectURL(link.href), 60000);
	});

	// ── Starting up ──────────────────────────────

	// First time here, with the Spending Tracker already syncing on this device: use its Sheet
	if (!connected() && !data.lastSync && spendingSheet()) {
		Object.assign(data.settings, { url: spendingSheet().url, key: spendingSheet().key });
		keep();
		setTimeout(() => say('Using your Spending Tracker\u2019s Sheet.'), 400);
	}
	render();
	showSync();
	sync();
	freshRates();
	addEventListener('online', sync);
	document.addEventListener('visibilitychange', () => { if (!document.hidden && Date.now() - data.lastSync > 60000) sync(); });
})();
