// Thanks the Partner sponsors in a GitHub release's notes. See action.yml.
//
// The sponsors come from versatiles.org/sponsors/sponsors.json, which the
// website's SponsorKit run writes on every deploy. It lists only sponsors who
// may be named. A Partner sponsors $500 or more a month; one-time gifts never
// reach that tier, so every Partner is a monthly sponsor.

import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

export const SPONSORS_URL = 'https://versatiles.org/sponsors/sponsors.json';
export const PARTNER_MIN_DOLLARS = 500;

// The thanks sit between these markers, so a re-run replaces them rather than
// adding a second line. HTML comments don't show in the rendered notes.
const START = '<!-- partner-thanks -->';
const END = '<!-- /partner-thanks -->';

/** The Partner sponsors, largest first, as `{ name, url }`; `url` may be undefined. */
export function partnersFrom(sponsorships, minDollars = PARTNER_MIN_DOLLARS) {
	if (!Array.isArray(sponsorships)) throw new TypeError('sponsors.json is not a list');
	return sponsorships
		.filter((s) => s?.sponsor && !s.isOneTime && Number(s.monthlyDollars) >= minDollars)
		.map((s) => ({
			name: String(s.sponsor.name || s.sponsor.login || '').trim(),
			url: httpUrl(s.sponsor.websiteUrl || s.sponsor.linkUrl),
			dollars: Number(s.monthlyDollars),
		}))
		.filter((p) => p.name)
		.sort((a, b) => b.dollars - a.dollars || a.name.localeCompare(b.name))
		.map(({ name, url }) => ({ name, url }));
}

/** The URL normalised, if it is http(s); anything else gets no link. */
function httpUrl(value) {
	try {
		const url = new URL(value);
		return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : undefined;
	} catch {
		return undefined;
	}
}

/** A sponsor's name as literal Markdown text: no links, emphasis or HTML of its own. */
export function escapeMarkdown(text) {
	return text.replace(/[\\`*_{}[\]()<>#+!|~]/g, '\\$&');
}

/** "A", "A and B", "A, B and C". */
function joinNames(items) {
	if (items.length < 2) return items.join('');
	return `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`;
}

/** The thanks, with its markers. Empty without Partners. */
export function thanksBlock(partners) {
	if (partners.length === 0) return '';
	// `<…>` around the URL: a link destination may then contain parentheses.
	const names = partners.map(({ name, url }) =>
		url ? `[${escapeMarkdown(name)}](<${url}>)` : escapeMarkdown(name),
	);
	return `${START}\nThanks to our Partner sponsors: ${joinNames(names)}.\n${END}`;
}

/** The release notes with the thanks at the end, replacing any from an earlier run. */
export function withThanks(body, block) {
	const pattern = new RegExp(`\\n*${START}[\\s\\S]*?${END}\\n*`, 'g');
	const rest = body.replace(pattern, '\n\n').trimEnd();
	return rest ? `${rest}\n\n${block}\n` : `${block}\n`;
}

/** `gh` with the repository and token from the environment (GH_REPO, GH_TOKEN). */
function runGh(args, input) {
	return execFileSync('gh', args, { encoding: 'utf8', input });
}

export async function main({ env = process.env, fetchJson = defaultFetchJson, gh = runGh, log = console.log } = {}) {
	const tag = env.TAG;
	if (!tag) throw new Error('TAG is not set');

	// A failed fetch must not fail a release: warn and leave the notes alone.
	let partners;
	try {
		partners = partnersFrom(await fetchJson(env.SPONSORS_URL || SPONSORS_URL));
	} catch (error) {
		log(`::warning::Could not read the sponsors (${error.message}). The notes of ${tag} stay as they are.`);
		return;
	}
	if (partners.length === 0) {
		log(`No Partner sponsors: the notes of ${tag} stay as they are.`);
		return;
	}

	const body = gh(['release', 'view', tag, '--json', 'body', '--jq', '.body']);
	const next = withThanks(body.replace(/\n$/, ''), thanksBlock(partners));
	if (next.trimEnd() === body.trimEnd()) {
		log(`The notes of ${tag} already thank ${partners.length} Partner sponsor(s).`);
		return;
	}
	gh(['release', 'edit', tag, '--notes-file', '-'], next);
	log(`Thanked ${partners.length} Partner sponsor(s) in the notes of ${tag}.`);
}

async function defaultFetchJson(url) {
	const response = await fetch(url, { signal: AbortSignal.timeout(30_000) });
	if (!response.ok) throw new Error(`HTTP ${response.status} from ${url}`);
	return response.json();
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
	main().catch((error) => {
		console.error(error);
		process.exit(1);
	});
}
