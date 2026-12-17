// End-to-end smoke test against the built app and zero-cache images (see the
// smoke job in .github/workflows/docker-build.yml). Signs in with a seeded
// session, creates an idea through the UI, and checks that the Zero mutation
// reached Postgres and that reconnects and sync errors preserve edits.
import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { chromium } from 'playwright';
import pg from 'pg';

const appURL = process.env.SMOKE_APP_URL ?? 'http://localhost:3000';
const databaseURL = process.env.DATABASE_URL;
if (!databaseURL) throw new Error('DATABASE_URL is required');

const client = new pg.Client({ connectionString: databaseURL });
await client.connect();

async function seedUser() {
	const userId = randomUUID();
	const token = randomBytes(32).toString('base64url');
	const now = new Date();
	await client.query(
		`INSERT INTO "user" (id, github_id, username, access_status, access_requested_at, is_super_admin, created_at, updated_at)
	 VALUES ($1, $2, 'smoke-test', 'approved', $3, false, $3, $3)`,
		[userId, Math.floor(Math.random() * 1e9), now]
	);
	await client.query(`INSERT INTO session (id, user_id, expires_at) VALUES ($1, $2, $3)`, [
		createHash('sha256').update(token).digest('hex'),
		userId,
		new Date(now.getTime() + 60 * 60 * 1000)
	]);

	return { userId, token };
}

const { userId, token } = await seedUser();
const browser = await chromium.launch();
const pageErrors: string[] = [];

async function signedInPage(session = token) {
	const context = await browser.newContext();
	await context.addCookies([{ name: 'auth-session', value: session, url: appURL }]);
	const page = await context.newPage();
	page.on('pageerror', (err) => pageErrors.push(err.message));
	return page;
}

async function waitForIdea(title: string) {
	const deadline = Date.now() + 30_000;
	for (;;) {
		const { rows } = await client.query<{ id: string }>(
			'SELECT id FROM content_idea WHERE user_id = $1 AND one_liner = $2',
			[userId, title]
		);
		if (rows[0]) return rows[0].id;
		if (Date.now() > deadline) throw new Error('The idea never reached Postgres');
		await new Promise((resolve) => setTimeout(resolve, 500));
	}
}

let page = await signedInPage();

try {
	const oneLiner = `Smoke test idea ${randomUUID()}`;

	await page.goto(`${appURL}/new-idea`);
	const input = page.getByPlaceholder('Quick capture an idea...');
	await input.fill(oneLiner);
	await input.press('Enter');
	await page.getByText('Idea added to inbox').waitFor();
	console.log('Created idea in the client');

	const ideaId = await waitForIdea(oneLiner);
	const ideaURL = new URL('/idea/' + ideaId, appURL).href;
	console.log('Mutation reached Postgres');

	// A fresh context has no local Zero store, so the idea can only come from zero-cache.
	page = await signedInPage();
	await page.goto(appURL);
	await page.getByText(oneLiner).filter({ visible: true }).first().waitFor({ timeout: 30_000 });
	console.log('Synced query served the idea to a new client');

	const observer = page;
	page = await signedInPage();
	// Chromium can leave an existing WebSocket open when the network goes offline.
	// Keep the real v57 handshake and give the test control of that socket only.
	await page.addInitScript(() => {
		window.WebSocket = class extends WebSocket {
			constructor(url: string | URL, protocols?: string | string[]) {
				super(url, protocols);
				if (!new URL(this.url).pathname.endsWith('/sync/v57/connect')) return;
				const disconnect = () => this.close();
				const update = () =>
					this.dispatchEvent(
						new MessageEvent('message', {
							data: JSON.stringify([
								'error',
								{ kind: 'VersionNotSupported', message: 'Smoke test' }
							])
						})
					);
				window.addEventListener('smoke-disconnect', disconnect);
				window.addEventListener('smoke-update', update);
				this.addEventListener('close', () => {
					window.removeEventListener('smoke-disconnect', disconnect);
					window.removeEventListener('smoke-update', update);
				});
			}
		};
	});
	await page.goto(ideaURL);
	const title = page.getByPlaceholder('Idea title...');
	await title.waitFor();
	await page.context().setOffline(true);
	await page.evaluate(() => window.dispatchEvent(new Event('smoke-disconnect')));
	const edited = 'Offline ' + randomUUID();
	await title.fill(edited);
	await page.getByText('Saved', { exact: true }).waitFor();
	const before = await client.query('SELECT one_liner FROM content_idea WHERE id = $1', [ideaId]);
	assert.equal(before.rows[0].one_liner, oneLiner);
	await page.context().setOffline(false);
	assert.equal(await waitForIdea(edited), ideaId);
	await observer.getByText(edited).filter({ visible: true }).first().waitFor();
	console.log('Offline autosave reached Postgres and a separate browser session');

	const draft = 'Unsynced ' + randomUUID();
	await title.fill(draft);
	await page.evaluate(() => window.dispatchEvent(new Event('smoke-update')));
	await page.getByRole('alert').filter({ hasText: 'Sync interrupted' }).waitFor();
	assert.equal(await title.inputValue(), draft);
	console.log('Version error kept the editor and draft available');

	const other = await seedUser();
	page = await signedInPage(other.token);
	await page.goto(ideaURL);
	await page.getByRole('heading', { name: 'Idea Not Found' }).waitFor();
	console.log('Another approved user cannot read the idea by ID');

	if (pageErrors.length > 0) {
		throw new Error(`Uncaught page errors:\n${pageErrors.join('\n')}`);
	}
	console.log('Smoke test passed');
} catch (error) {
	await page.screenshot({ path: 'smoke-failure.png', fullPage: true });
	throw error;
} finally {
	await browser.close();
	await client.end();
}
