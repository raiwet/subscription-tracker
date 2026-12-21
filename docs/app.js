(function () {
	const $ = id => document.getElementById(id);
	const today = SUB.today;
	const niceDate = d => new Date(d + 'T12:00').toLocaleDateString('en-CA', { month: 'short', day: 'numeric', year: d.slice(0, 4) === today().slice(0, 4) ? undefined : 'numeric' });
	const uuid = () => crypto.randomUUID ? crypto.randomUUID() : [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, '0')).join('');
	const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
	const PENCIL = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16z"/><path d="M13.5 6.5l4 4"/></svg>';
	const cad = n => SUB.money(n, 'CAD');

	// ── What's kept on this device ───────────────
	// subs: your subscriptions. categories: the Spending Tracker's list. queue: changes the Sheet hasn't got yet.

	let D;
	try { D = JSON.parse(localStorage.getItem(SUB.STORE)); } catch (e) {}
	D = Object.assign({ subs: {}, categories: [], queue: [], lastSync: 0 }, D || {});
	D.settings = Object.assign({ url: '', key: '' }, D.settings || {});
	const keep = () => { try { localStorage.setItem(SUB.STORE, JSON.stringify(D)); } catch (e) { say('This device is out of room, so this wasn\u2019t saved.'); } };

	// The Spending Tracker on this device, for its categories and its Sheet
	const spending = () => { try { return JSON.parse(localStorage.getItem('spending-tracker')) || {}; } catch (e) { return {}; } };
	function categories() {
		const list = D.categories.length ? D.categories : (spending().categories || S.STARTERS);
		return list.slice().sort((a, b) => S.alpha(a.name, b.name));
	}
	const emojiOf = name => (categories().find(c => c.name === name) || { emoji: '🏷️' }).emoji;

	function queue(op) {
		D.queue = D.queue.filter(o => !(o.id && o.id === op.id));
		D.queue.push(op);
		keep();
	}

	// ── Syncing with the Sheet ───────────────────

	let syncing = false, again = false, problem = '';
	const connected = () => !!(D.settings.url && D.settings.key);
	const headers = cols => cols.map(c => c[0]), formats = cols => cols.map(c => c[1]);

	function toSheet(op) {
		if (op.type === 'save') return D.subs[op.id] && { action: 'save', table: SUB.TABLE, headers: headers(SUB.COLUMNS), formats: formats(SUB.COLUMNS), rows: [SUB.row(D.subs[op.id])] };
		if (op.type === 'delete') return { action: 'delete', table: SUB.TABLE, id: 'Subscription ID', ids: [op.id] };
		if (op.type === 'categories') return { action: 'replace', table: S.CATEGORIES, headers: S.CATEGORY_COLUMNS.map(c => c[0]), formats: S.CATEGORY_COLUMNS.map(c => c[1]), rows: D.categories.map(c => [c.emoji, c.name]) };
	}

	// Tells apart being offline from the Sheet not answering (a wrong address, or not shared with Anyone)
	const reach = (url, options) => fetch(url, options).catch(() => { throw new Error(navigator.onLine ? 'unreachable' : 'offline'); });
	async function sync() {
		if (!connected()) return showSync();
		if (syncing) { again = true; return; }
		syncing = true;
		problem = '';
		showSync();
		const sent = D.queue.slice();
		try {
			const answer = await reach(D.settings.url, {
				method: 'POST',  // sent as plain text, which Google's servers accept from any site
				body: JSON.stringify({ key: D.settings.key, ops: sent.map(toSheet).filter(Boolean), pull: [SUB.TABLE, S.CATEGORIES] }),
			}).then(r => r.json());
			if (!answer.ok) throw new Error(answer.error === 'key' ? 'key' : 'sheet: ' + answer.error);
			D.queue = D.queue.filter(op => !sent.includes(op));
			// What the Sheet has, with any changes made while this was happening on top
			const fresh = SUB.fromTable(answer.tables[SUB.TABLE]);
			for (const op of D.queue) {
				if (op.type === 'save' && D.subs[op.id]) fresh[op.id] = D.subs[op.id];
				if (op.type === 'delete') delete fresh[op.id];
			}
			D.subs = fresh;
			const list = S.categoriesFrom(answer.tables[S.CATEGORIES]);
			if (list.length && !D.queue.some(op => op.type === 'categories')) D.categories = list;
			D.lastSync = Date.now();
			keep();
			render();
			freshRates();  // any currencies that came from the Sheet
		} catch (err) {
			problem = err instanceof SyntaxError ? 'not data' : err.message || 'something went wrong';  // SyntaxError: a web page came back, not data
			if (!['key', 'offline', 'unreachable', 'not data'].includes(problem)) console.error(err);
		} finally {
			syncing = false;
			showSync();
			if (again) { again = false; sync(); }
		}
	}

	function showSync() {
		const waiting = D.queue.length, changes = waiting === 1 ? '1 change' : `${waiting} changes`;
		let text;
		if (!connected()) text = 'Saved on this device only. Turn on sync in Settings.';
		else if (syncing) text = 'Syncing…';
		else if (problem === 'key') text = 'Not syncing: the key is wrong. Check it in Settings.';
		else if (problem === 'not data') text = 'Not syncing: the address sent back a web page, not data. Check that it ends in /exec and the script is deployed with access for Anyone.';
		else if (problem === 'unreachable') text = 'Couldn\u2019t sync. Check the address in Settings, and that the script is deployed with access for Anyone.';
		else if (problem === 'offline') text = waiting ? `Offline. ${changes} will sync when you're back online.` : 'Offline. Showing what\u2019s on this device.';
		else if (problem) text = `Couldn't sync: ${problem}.`;
		else text = waiting ? `${changes} waiting to sync.` : 'Synced.';
		$('sync').textContent = text;
		$('nudge').hidden = connected() || nudgeClosed;
	}

	// ── Messages ─────────────────────────────────

	// Messages pop up at the bottom for a few seconds, longer if there's more to read; a deletion offers Undo.
	let toastTimer;
	function say(text, undo) {
		if (!text) return;
		const t = $('toast');
		clearTimeout(toastTimer);
		$('toast-text').textContent = text;
		$('toast-undo').hidden = !undo;
		$('toast-undo').onclick = () => { hide(); undo(); };
		// An open pop-up blocks taps outside it, so the toast goes inside the top one (or back under the page)
		const host = [...document.querySelectorAll('dialog[open]')].pop() || $('toast-home');
		if (t.parentElement !== host) { t.classList.remove('show'); host.append(t); }
		requestAnimationFrame(() => requestAnimationFrame(() => t.classList.add('show')));
		const hide = () => t.classList.remove('show');
		toastTimer = setTimeout(hide, Math.min(8000, (undo ? 6000 : 3000) + text.length * 30));
	}

	// ── Logos ────────────────────────────────────
	// Your own upload, or the website's icon, or the service's first letter if neither is there

	function logo(s, big) {
		const box = el('span', { className: 'sub-logo' + (big ? ' big' : '') });
		box.setAttribute('aria-hidden', 'true');
		const letter = () => { box.classList.remove('has-img'); box.replaceChildren((s.service || '?').trim().charAt(0).toUpperCase() || '?'); };
		const src = s.logo || SUB.siteIcon(s.website);
		if (!src) { letter(); return box; }
		const img = el('img', { src, alt: '', referrerPolicy: 'no-referrer' });
		img.addEventListener('error', letter);
		// Google answers with a small grey globe when a site has no icon: show the letter instead
		img.addEventListener('load', () => { if (!s.logo && img.naturalWidth <= 16) letter(); });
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

	function subRow(s) {
		const pencil = el('button', { type: 'button', className: 'icon-btn', innerHTML: PENCIL });
		pencil.setAttribute('aria-label', `Edit ${s.service}`);
		pencil.addEventListener('click', () => openSub(s.id));
		const over = SUB.ended(s), nxt = SUB.next(s);
		const about = [s.company && s.company !== s.service ? s.company : '', s.category ? `${emojiOf(s.category)} ${s.category}` : '', SUB.cycleName(s)].filter(Boolean).join(' · ');
		const price = el('span', { className: 'amt', textContent: SUB.money(s.amount, s.currency) });
		const inCad = s.currency === 'CAD' ? null : SUB.cadNow(s);
		const soon = nxt && (new Date(nxt + 'T12:00') - new Date(today() + 'T12:00')) / 864e5 < 3;
		return el('div', { className: 'sub' + (over ? ' is-ended' : '') },
			logo(s),
			el('div', {}, el('b', { textContent: s.service }), el('span', { className: 'muted', textContent: about })),
			el('div', { className: 'when' }, price,
				...(inCad ? [el('span', { className: 'muted', textContent: `≈ ${cad(inCad)}` })] : []),
				el('span', { className: 'muted' + (soon ? ' soon' : ''), textContent: over ? `Ended ${niceDate(s.ends)}` : nxt ? whenText(nxt) : '' })),
			pencil);
	}

	function render() {
		const all = Object.values(D.subs), live = all.filter(s => !SUB.ended(s)), gone = all.filter(s => SUB.ended(s));
		live.sort((a, b) => SUB.next(a).localeCompare(SUB.next(b)) || S.alpha(a.service, b.service));
		gone.sort((a, b) => b.ends.localeCompare(a.ends));

		// Totals in Canadian dollars; ones still waiting on an exchange rate are left out until it's in
		const monthly = s => SUB.perMonth(s) * (SUB.cadNow(s) / s.amount || 0);
		const month = live.reduce((t, s) => t + monthly(s), 0);
		const t = today(), in30 = SUB.addDays(t, 30);
		let soon = 0;
		for (const s of live) soon += SUB.renewals(s, SUB.addDays(t, -1), in30).length * SUB.cadNow(s);
		const stat = (label, value, note) => el('div', {}, el('dt', { textContent: label }), el('dd', { textContent: value }), ...(note ? [el('span', { className: 'muted', textContent: note })] : []));
		$('glance').replaceChildren(
			stat('Each month', cad(month), live.length === 1 ? '1 subscription' : `${live.length} subscriptions`),
			stat('Each year', cad(month * 12)),
			stat('Next 30 days', cad(soon)));

		const out = [];
		if (live.length) out.push(el('div', { className: 'list-head' }, el('h2', { textContent: 'Coming up' })), ...live.map(subRow));
		if (gone.length) out.push(el('div', { className: 'list-head' }, el('h2', { textContent: 'Ended' })), ...gone.map(subRow));
		$('list').replaceChildren(...(out.length ? out : [el('p', { className: 'muted', textContent: 'No subscriptions yet. Tap Add a subscription to start.' })]));

		// Where it goes, each month
		const byCat = {};
		for (const s of live) { const c = s.category || 'Other'; byCat[c] = (byCat[c] || 0) + monthly(s); }
		const cats = Object.entries(byCat).sort((a, b) => b[1] - a[1]);
		$('side').hidden = !cats.length;
		$('by-cat').replaceChildren(...cats.map(([name, v]) => el('div', { className: 'bar-row' },
			el('span', { className: 'emo', textContent: emojiOf(name) }),
			el('div', {}, el('div', { className: 'bar-top' }, el('span', { textContent: name }), el('span', { className: 'amt', textContent: cad(v) })),
				el('div', { className: 'meter' }, el('span', { style: `width: ${cats[0][1] ? v / cats[0][1] * 100 : 0}%` }))))));

		$('companies').replaceChildren(...[...new Set(all.map(s => s.company).filter(Boolean))].map(c => el('option', { value: c })));
	}

	// Rates for the currencies in use, so estimates show; looked up once a day
	async function freshRates() {
		const used = [...new Set(Object.values(D.subs).map(s => s.currency))].filter(c => c !== 'CAD');
		let got = false;
		for (const c of used) { try { await SUB.rate(c); got = true; } catch (e) {} }
		if (got) render();
	}

	// ── Adding and editing ───────────────────────

	let editing = null, upload = '';
	function fillSelects() {
		$('currency').replaceChildren(...SUB.CURRENCIES.map(c => el('option', { value: c, textContent: c })));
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
		$('custom-box').hidden = !custom;
	}
	document.querySelectorAll('[name=cycle]').forEach(r => r.addEventListener('change', showCustom));

	function openSub(id) {
		const s = id && D.subs[id];
		editing = s ? id : null;
		fillSelects();
		$('sub-title').textContent = s ? 'Edit subscription' : 'New subscription';
		$('sub-go').textContent = s ? 'Save' : 'Add';
		$('delete').hidden = !s;
		$('service').value = s ? s.service : '';
		$('company').value = s ? s.company : '';
		$('website').value = s ? s.website : '';
		upload = s ? s.logo : '';
		$('amount').value = s ? s.amount.toFixed(2) : '';
		$('currency').value = s ? s.currency : 'CAD';
		$('cad').value = s && s.cad !== '' ? Number(s.cad).toFixed(2) : '';
		const cyc = s ? cycleOf(s) : 'month';
		document.querySelectorAll('[name=cycle]').forEach(r => { r.checked = r.value === cyc; });
		$('every').value = s ? s.every : 1;
		$('unit').value = s ? s.unit : 'month';
		showCustom();
		$('anchor').value = s ? (SUB.next(s) || s.anchor) : '';
		$('ends').value = s ? s.ends : '';
		const names = categories().map(c => c.name);
		const pick = s ? s.category : (names.includes('Bills') ? 'Bills' : names[0]);
		if (pick && !names.includes(pick)) $('category').append(el('option', { value: pick, textContent: `🏷️ ${pick}` }));
		$('category').value = pick || '';
		$('to-spending').checked = s ? s.toSpending : true;
		$('notes').value = s ? s.notes : '';
		problemAt('');
		showLogo();
		showCad();
		$('sub-dialog').showModal();
		if (!s) $('service').focus();
	}
	$('add').addEventListener('click', () => openSub(null));

	function problemAt(text, box) {
		$('sub-status').textContent = text;
		$('sub-status').classList.toggle('error', !!text);
		document.querySelectorAll('#sub-form .bad').forEach(b => b.classList.remove('bad'));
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
	$('service').addEventListener('input', () => { if (!upload && !SUB.siteIcon($('website').value)) showLogo(); });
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
		$('cad-box').hidden = !foreign;
		if (!foreign) return;
		const amount = S.num($('amount').value), r = SUB.lastRate(cur);
		$('cad').placeholder = amount && r ? (amount * r).toFixed(2) : '';
		$('cad-note').textContent = r && amount ? `About ${cad(amount * r)} at today's rate. Leave it empty to convert each renewal at that day's Bank of Canada rate.` : 'Leave it empty to convert each renewal at that day\u2019s Bank of Canada rate.';
		if (!r) SUB.rate(cur).then(showCad, () => {});
	}
	$('currency').addEventListener('change', showCad);
	$('amount').addEventListener('input', showCad);

	$('sub-form').addEventListener('submit', e => {
		e.preventDefault();
		const service = $('service').value.trim().replace(/\s+/g, ' '), amount = S.num($('amount').value);
		if (!service) return problemAt('Type the name of the service.', $('service'));
		if (amount === '' || amount <= 0) return problemAt('Type what it costs.', $('amount'));
		const currency = $('currency').value, inCad = currency === 'CAD' ? '' : S.num($('cad').value);
		if (inCad !== '' && inCad <= 0) return problemAt('Type the Canadian dollar charge, or leave it empty.', $('cad'));
		const cyc = document.querySelector('[name=cycle]:checked').value;
		const every = cyc === 'custom' ? Math.round(Number($('every').value)) : 1, unit = cyc === 'custom' ? $('unit').value : cyc;
		if (!(every >= 1 && every <= 99)) return problemAt('Type how often, from 1 to 99.', $('every'));
		const anchor = $('anchor').value;
		if (!anchor) return problemAt('Pick the date of the next renewal.', $('anchor'));
		const ends = $('ends').value;
		if (ends && ends < anchor && !editing) return problemAt('The end date is before the next renewal.', $('ends'));
		const old = editing && D.subs[editing];
		const toSpending = $('to-spending').checked;
		const s = {
			id: editing || uuid(), service, company: $('company').value.trim().replace(/\s+/g, ' '), website: $('website').value.trim(),
			category: $('category').value, amount: S.cents(amount), currency, cad: inCad === '' ? '' : S.cents(inCad), every, unit, anchor, ends,
			toSpending,
			// Renewals go into spending from today on: from when it's added, or switched on
			spendFrom: toSpending ? (old && old.toSpending && old.spendFrom ? old.spendFrom : SUB.addDays(today(), -1)) : '',
			notes: $('notes').value.trim(), logo: upload, logged: old ? old.logged : new Date().toISOString(),
		};
		const same = old && Object.keys(s).every(k => String(s[k]) === String(old[k]) || (k === 'anchor' && SUB.next(old) === s.anchor));
		$('sub-dialog').close();
		if (same) return;
		D.subs[s.id] = s;
		queue({ type: 'save', id: s.id });
		render();
		say(old ? `Saved ${service}.` : `Added ${service}. Next renewal ${niceDate(SUB.next(s) || anchor)}.`);
		sync();
		if (currency !== 'CAD') freshRates();
	});

	$('delete').addEventListener('click', () => {
		const s = D.subs[editing];
		if (!s) return;
		delete D.subs[s.id];
		queue({ type: 'delete', id: s.id });
		$('sub-dialog').close();
		render();
		sync();
		say(`Deleted ${s.service}. What's already in your spending stays.`, () => {
			D.subs[s.id] = s;
			queue({ type: 'save', id: s.id });
			render();
			sync();
			say(`${s.service} is back.`);
		});
	});

	// ── A new category ───────────────────────────
	// Added to the list both tools share: in the Sheet, and in the Spending Tracker on this device

	$('new-cat').addEventListener('click', () => {
		$('cat-emoji').value = '';
		$('cat-name').value = '';
		catProblem('');
		$('cat-dialog').showModal();
		$('cat-emoji').focus();
	});
	function catProblem(text, box) {
		$('cat-status').textContent = text || 'It\u2019s added to the Spending Tracker\u2019s categories too.';
		$('cat-status').classList.toggle('error', !!text);
		document.querySelectorAll('#cat-form .bad').forEach(b => b.classList.remove('bad'));
		if (box) { box.classList.add('bad'); box.focus(); }
	}
	$('cat-emoji').addEventListener('input', () => { if ($('cat-emoji').classList.contains('bad')) catProblem(''); });
	$('cat-form').addEventListener('submit', e => {
		e.preventDefault();
		const emoji = $('cat-emoji').value.trim(), name = $('cat-name').value.trim().replace(/\s+/g, ' ');
		if (!S.oneEmoji(emoji)) return catProblem('Pick one emoji, like 📺 or 🎵. On a phone, the emoji key is on the keyboard.', $('cat-emoji'));
		if (!name) return catProblem('Give it a name.', $('cat-name'));
		const list = categories();
		const same = list.find(c => c.name.toLowerCase() === name.toLowerCase());
		if (!same) {
			D.categories = list.concat({ emoji, name });
			queue({ type: 'categories', id: 'categories' });
			// The Spending Tracker on this device gets it straight away, and sends it on if it syncs
			try {
				const sp = JSON.parse(localStorage.getItem('spending-tracker')) || {};
				{
					sp.categories = sp.categories || S.STARTERS.slice();
					if (!sp.categories.some(c => c.name.toLowerCase() === name.toLowerCase())) sp.categories.push({ emoji, name });
					if (!connected()) { sp.queue = (sp.queue || []).filter(o => o.type !== 'categories'); sp.queue.push({ type: 'categories' }); }
					localStorage.setItem('spending-tracker', JSON.stringify(sp));
				}
			} catch (err) {}
			sync();
		}
		const pick = same ? same.name : name;
		$('cat-dialog').close();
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
		const vv = window.visualViewport;
		if (vv) {
			const fit = () => {
				document.documentElement.style.setProperty('--vh', vv.height + 'px');
				const keyboard = vv.height < innerHeight - 80;
				document.querySelectorAll('dialog[open]').forEach(d => {
					if (keyboard) Object.assign(d.style, { top: vv.offsetTop + 8 + 'px', bottom: 'auto', margin: '0 auto', maxHeight: vv.height - 16 + 'px' });
					else Object.assign(d.style, { top: '', bottom: '', margin: '', maxHeight: '' });
					const f = d.querySelector(':focus');
					if (keyboard && f && f.matches('input, textarea, select')) { d.scrollTop = 0; f.scrollIntoView({ block: 'nearest' }); }
				});
			};
			vv.addEventListener('resize', fit);
			vv.addEventListener('scroll', fit);
			fit();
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
		const on = connected(), locked = on && !editingSheet;
		for (const id of ['url', 'key']) { $(id).readOnly = locked; $(id).classList.toggle('locked', locked); }
		$('connect').disabled = locked;
		$('edit-sheet').disabled = !on;
		$('edit-sheet').textContent = editingSheet ? 'Cancel' : 'Edit';
		$('disconnect').hidden = !(on && editingSheet);
		const other = spendingSheet();
		$('use-spending-row').hidden = !other || (other.url === D.settings.url && other.key === D.settings.key);
		$('sheet-state').className = 'sheet-state' + (on ? ' on' : '') + (on && problem && problem !== 'offline' ? ' trouble' : '');
		$('sheet-state-text').textContent = !on ? 'Not connected' : problem === 'key' ? 'Key not accepted' : problem && problem !== 'offline' ? 'Connected, but not syncing' : problem === 'offline' ? 'Connected, offline for now' : 'Sync is on';
		$('connect-status').textContent = message !== undefined ? message : on ? $('sync').textContent : 'Paste in the address and key from setting up sync, then tap Save. The Guide shows how.';
	}
	function fillConnection() {
		$('url').value = D.settings.url;
		$('key').value = D.settings.key;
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
		$('url').focus();
	});
	async function connect(url, key, done) {
		Object.assign(D.settings, { url, key });
		// Everything here goes up to the Sheet
		for (const id of Object.keys(D.subs)) if (!D.queue.some(o => o.id === id)) D.queue.push({ type: 'save', id });
		keep();
		editingSheet = false;
		showConnection('Connecting…');
		await sync();
		showConnection(problem ? $('sync').textContent : done);
	}
	$('connect').addEventListener('click', () => {
		const url = $('url').value.trim(), key = $('key').value.trim();
		if (!/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(url)) return showConnection('That address doesn\u2019t look right. It starts with https://script.google.com/macros/s/ and ends with /exec.');
		if (!key) return showConnection('Paste in the key too.');
		connect(url, key, 'Connected. Your subscriptions are syncing.');
	});
	$('use-spending').addEventListener('click', () => {
		const other = spendingSheet();
		if (!other) return;
		$('url').value = other.url;
		$('key').value = other.key;
		connect(other.url, other.key, 'Connected to the Spending Tracker\u2019s Sheet.');
	});
	$('disconnect').addEventListener('click', () => {
		Object.assign(D.settings, { url: '', key: '' });
		keep();
		problem = '';
		fillConnection();
		showConnection('Sync is off on this device. Your subscriptions stay here, and in what was already synced.');
		showSync();
	});

	$('copy-script').addEventListener('click', async () => {
		const button = $('copy-script');
		try {
			const text = fetch('/assets/tools/2026-12/sheet-script.gs').then(r => { if (!r.ok) throw new Error(); return r.text(); });
			// Safari needs the copy to start right at the tap, so it's given the download to wait for
			if (window.ClipboardItem) await navigator.clipboard.write([new ClipboardItem({ 'text/plain': text.then(t => new Blob([t], { type: 'text/plain' })) })]);
			else await navigator.clipboard.writeText(await text);
			button.textContent = 'Copied';
		} catch (e) {
			button.textContent = 'Couldn\u2019t copy';
			open('/assets/tools/2026-12/sheet-script.gs', '_blank', 'noopener');
		}
		setTimeout(() => { button.textContent = 'Copy the script'; }, 2000);
	});

	$('export').addEventListener('click', () => {
		const cell = v => /[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v);
		const cols = SUB.COLUMNS.filter(c => c[0] !== 'Logo');
		const at = cols.map(c => SUB.COLUMNS.indexOf(c));
		const lines = [cols.map(c => c[0])].concat(Object.values(D.subs).map(s => at.map(i => SUB.row(s)[i])));
		const link = el('a', { href: URL.createObjectURL(new Blob([lines.map(r => r.map(cell).join(',')).join('\r\n')], { type: 'text/csv' })), download: `subscriptions-${today()}.csv` });
		link.click();
		setTimeout(() => URL.revokeObjectURL(link.href), 60000);
	});

	// ── Starting up ──────────────────────────────

	// First time here, with the Spending Tracker already syncing on this device: use its Sheet
	if (!connected() && !D.lastSync && spendingSheet()) {
		Object.assign(D.settings, { url: spendingSheet().url, key: spendingSheet().key });
		keep();
		setTimeout(() => say('Using your Spending Tracker\u2019s Sheet.'), 400);
	}
	render();
	showSync();
	sync();
	freshRates();
	addEventListener('online', sync);
	document.addEventListener('visibilitychange', () => { if (!document.hidden && Date.now() - D.lastSync > 60000) sync(); });
})();
