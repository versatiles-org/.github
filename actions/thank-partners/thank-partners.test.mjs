import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { escapeMarkdown, main, partnersFrom, thanksBlock, withThanks } from './thank-partners.mjs';

/** A sponsorship as sponsors.json has it. */
function sponsorship(login, monthlyDollars, sponsor = {}, rest = {}) {
	return { sponsor: { login, name: null, linkUrl: `https://github.com/${login}`, ...sponsor }, monthlyDollars, isOneTime: false, ...rest };
}

/** Runs `main` against fake sponsors and a fake release; returns what it did. */
async function run({ sponsors, body = 'Notes.\n', fetchError } = {}) {
	const calls = [];
	const logs = [];
	await main({
		env: { TAG: 'v1.2.3' },
		fetchJson: async () => {
			if (fetchError) throw new Error(fetchError);
			return sponsors;
		},
		gh: (args, input) => {
			calls.push({ args, input });
			return args[1] === 'view' ? body : '';
		},
		log: (line) => logs.push(line),
	});
	const edit = calls.find((c) => c.args[1] === 'edit');
	return { calls, logs, notes: edit?.input };
}

describe('partnersFrom', () => {
	it('keeps monthly sponsors from $500, largest first, with their website', () => {
		const partners = partnersFrom([
			sponsorship('small', 100),
			sponsorship('anexia', 500, { name: 'Anexia', websiteUrl: 'https://anexia.com' }),
			sponsorship('big', 1000),
		]);
		assert.deepEqual(partners, [
			{ name: 'big', url: 'https://github.com/big' },
			{ name: 'Anexia', url: 'https://anexia.com/' },
		]);
	});

	it('leaves out one-time gifts and links that are not http(s)', () => {
		assert.deepEqual(partnersFrom([sponsorship('gift', 500, {}, { isOneTime: true })]), []);
		assert.deepEqual(partnersFrom([sponsorship('x', 500, { linkUrl: 'javascript:alert(1)' })]), [
			{ name: 'x', url: undefined },
		]);
	});

	it('refuses anything but a list', () => {
		assert.throws(() => partnersFrom({ sponsors: [] }), /not a list/);
	});
});

describe('thanksBlock', () => {
	it('links each Partner and joins the names', () => {
		const block = thanksBlock([
			{ name: 'A', url: 'https://a.example/' },
			{ name: 'B', url: undefined },
			{ name: 'C', url: 'https://c.example/(x)' },
		]);
		assert.match(
			block,
			/Thanks to our Partner sponsors: \[A\]\(<https:\/\/a\.example\/>\), B and \[C\]\(<https:\/\/c\.example\/\(x\)>\)\./,
		);
	});

	it('keeps a name from adding Markdown of its own', () => {
		assert.equal(escapeMarkdown('[Buy](https://spam) *now*'), '\\[Buy\\]\\(https://spam\\) \\*now\\*');
	});
});

describe('withThanks', () => {
	it('replaces the thanks of an earlier run instead of adding them twice', () => {
		const once = withThanks('Notes.', thanksBlock([{ name: 'A' }]));
		const twice = withThanks(once, thanksBlock([{ name: 'B' }]));
		assert.equal(twice.match(/<!-- partner-thanks -->/g).length, 1);
		assert.match(twice, /^Notes\.\n\n<!-- partner-thanks -->\nThanks to our Partner sponsors: B\.\n/);
	});
});

describe('main', () => {
	it('changes nothing without Partners', async () => {
		const { calls, logs } = await run({ sponsors: [sponsorship('small', 100)] });
		assert.deepEqual(calls, []);
		assert.match(logs[0], /No Partner sponsors/);
	});

	it('adds the thanks for one Partner', async () => {
		const { notes } = await run({
			sponsors: [sponsorship('anexia', 500, { name: 'Anexia', websiteUrl: 'https://anexia.com' })],
		});
		assert.equal(
			notes,
			'Notes.\n\n<!-- partner-thanks -->\nThanks to our Partner sponsors: [Anexia](<https://anexia.com/>).\n<!-- /partner-thanks -->\n',
		);
	});

	it('warns and changes nothing when the sponsors cannot be fetched', async () => {
		const { calls, logs } = await run({ fetchError: 'HTTP 503' });
		assert.deepEqual(calls, []);
		assert.match(logs[0], /^::warning::Could not read the sponsors \(HTTP 503\)/);
	});

	it('does not edit notes that already carry the same thanks', async () => {
		const first = await run({ sponsors: [sponsorship('big', 900)] });
		const second = await run({ sponsors: [sponsorship('big', 900)], body: first.notes });
		assert.equal(second.notes, undefined);
		assert.match(second.logs[0], /already thank/);
	});
});
