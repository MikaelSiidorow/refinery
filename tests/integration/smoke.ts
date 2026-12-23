// Disposable integration stack only. The app points to our loopback relay on 14859,
// so an offline client can still load the UI and sign in after a browser crash.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer, connect, type Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium, type APIResponse, type BrowserContext } from 'playwright';
import pg from 'pg';
import { seedUser } from './smoke-user.ts';

const origin = 'http://127.0.0.1:13000';
const db = new pg.Client({
	host: '127.0.0.1',
	port: 15432,
	user: 'postgres',
	database: 'refinery_test'
});
const profile = await mkdtemp(join(tmpdir(), 'refinery-browser-'));
const sockets = new Set<Socket>();
let offline = false;
const relay = createServer((socket) => {
	if (offline) {
		socket.destroy();
		return;
	}
	const upstream = connect(14858, '127.0.0.1');
	sockets.add(socket);
	function close() {
		sockets.delete(socket);
		socket.destroy();
		upstream.destroy();
	}
	for (const side of [socket, upstream]) {
		side.on('error', close);
		side.on('close', close);
	}
	socket.pipe(upstream).pipe(socket);
});

async function until(sql: string, params: string[], count = 1) {
	for (let i = 0; i < 120; i++) {
		const result = await db.query<{ id: string }>(sql, params);
		if (result.rowCount === count) return result.rows[0]?.id;
		await delay(250);
	}
	throw new Error('Postgres did not converge: ' + sql);
}

const errors: string[] = [];
async function launch(token: string) {
	const context = await chromium.launchPersistentContext(profile);
	context.on('weberror', (e) => errors.push(e.error().message));
	await context.addCookies([{ name: 'auth-session', value: token, url: origin }]);
	return context;
}

let context: BrowserContext | undefined;
try {
	await db.connect();
	await new Promise<void>((resolve, reject) =>
		relay.on('error', reject).listen(14859, '127.0.0.1', resolve)
	);
	const { userId, token } = await seedUser(db);
	context = await launch(token);
	for (const path of ['get-queries', 'mutate']) {
		const direct: APIResponse = await context.request.post(origin + '/api/zero/' + path, {
			data: {}
		});
		assert.equal(direct.status(), 404);
	}
	const leader = await context.newPage();
	await leader.goto(origin + '/new-idea');
	const input = leader.getByPlaceholder('Quick capture an idea...');
	const original = 'test ' + randomUUID();
	await input.fill(original);
	await input.press('Enter');
	await leader.getByText('Idea added to inbox').waitFor();
	const lookup = 'select id from content_idea where user_id=$1 and one_liner=$2';
	const id = await until(lookup, [userId, original]);
	assert(id);
	const url = origin + '/idea/' + id;
	const editor = await context.newPage();
	await editor.goto(url);
	const title = editor.getByPlaceholder('Idea title...');
	await title.waitFor();
	assert.equal(await title.inputValue(), original);
	console.log('Idea created and opened in a second tab');

	// A tab suspended inside the autosave delay can hold a draft outside
	// the mutation queue. Pause timers before freezing so autosave cannot race CDP.
	const lifecycle = await context.newCDPSession(editor);
	const now = Date.now();
	await context.clock.install({ time: now });
	await context.clock.pauseAt(now + 1000);
	const edited = 'offline ' + randomUUID();
	await title.fill(edited);
	await lifecycle.send('Page.setWebLifecycleState', { state: 'frozen' });
	await delay(750);
	assert.equal((await db.query(lookup, [userId, original])).rowCount, 1);
	offline = true;
	for (const socket of sockets) socket.destroy();
	await lifecycle.send('Page.setWebLifecycleState', { state: 'active' });
	await context.clock.resume();
	assert.equal(await title.inputValue(), edited);
	console.log('Resumed a draft frozen inside the autosave delay with sync disconnected');
	await editor.getByText('Saved', { exact: true }).waitFor();
	assert.equal(await until(lookup, [userId, original]), id);
	const browser = context.browser();
	assert(browser);
	const cdp = await browser.newBrowserCDPSession();
	const disconnected = new Promise<void>((resolve) =>
		browser.once('disconnected', () => resolve())
	);
	await cdp.send('Browser.crash').catch(() => {});
	await Promise.race([
		disconnected,
		delay(10000, undefined, { ref: false }).then(() => {
			throw new Error('Chromium did not crash');
		})
	]);
	console.log('Crashed Chromium with the second tab’s edit still offline');

	context = await launch(token);
	const page = await context.newPage();
	await page.goto(url);
	const recovered = page.getByPlaceholder('Idea title...');
	await recovered.waitFor();
	assert.equal(await recovered.inputValue(), edited);
	offline = false;
	assert.equal(await until(lookup, [userId, edited]), id);
	const observer = await context.browser()!.newContext();
	try {
		await observer.addCookies([{ name: 'auth-session', value: token, url: origin }]);
		const fresh = await observer.newPage();
		await fresh.goto(url);
		assert.equal(await fresh.getByPlaceholder('Idea title...').inputValue(), edited);
	} finally {
		await observer.close();
	}
	console.log('Recovered the draft offline and verified it in Postgres and a fresh client');

	await page.getByRole('button', { name: 'New Artifact' }).click();
	const body = page.getByPlaceholder('Write your content here...');
	await body.waitFor();
	const artifact = await until('select id from content_artifact where idea_id=$1', [id]);
	assert(artifact);
	await body.fill('test artifact');
	await until('select id from content_artifact where id=$1 and content=$2', [
		artifact,
		'test artifact'
	]);
	await page.getByRole('button', { name: 'Delete', exact: true }).click();
	await page.getByRole('alertdialog').getByRole('button', { name: 'Delete', exact: true }).click();
	await until('select id from content_artifact where id=$1', [artifact], 0);
	console.log('Artifact created, updated and deleted');
	await page.goto(origin + '/settings');
	const audience = page.getByLabel('Target Audience');
	await audience.waitFor();
	await audience.fill('test audience');
	const settingsLookup = 'select id from content_settings where user_id=$1 and target_audience=$2';
	const settingsId = await until(settingsLookup, [userId, 'test audience']);
	await page.reload();
	await page.locator('#targetAudience:enabled').waitFor();
	assert.equal(await audience.inputValue(), 'test audience');
	await audience.fill('updated audience');
	assert.equal(await until(settingsLookup, [userId, 'updated audience']), settingsId);
	console.log('Settings persisted across reload and updated the same row');
	await context.close();
	const other = await seedUser(db);
	context = await launch(other.token);
	const otherPage = await context.newPage();
	await otherPage.goto(url);
	await otherPage.getByRole('heading', { name: 'Idea Not Found' }).waitFor();
	assert.equal(await otherPage.getByLabel('Copy your local draft', { exact: false }).count(), 0);
	console.log('Second account cannot read the first account’s idea in the same profile');

	// Reassign the fixture while the former owner is offline. Its queued edit
	// must be rejected when the server evaluates the current owner.
	await context.close();
	context = await launch(token);
	const stale = await context.newPage();
	const interruptions: string[] = [];
	stale.on('console', (message) => {
		if (message.text().startsWith('[Sync] Sync interrupted')) interruptions.push(message.text());
	});
	await stale.goto(url);
	const staleTitle = stale.getByPlaceholder('Idea title...');
	await staleTitle.waitFor();
	offline = true;
	for (const socket of sockets) socket.destroy();
	await db.query('update content_idea set user_id=$1 where id=$2', [other.userId, id]);
	await staleTitle.fill('rejected edit');
	await stale.getByText('Saved', { exact: true }).waitFor();
	offline = false;
	await stale.getByRole('alert').filter({ hasText: 'Sync interrupted' }).waitFor();
	assert.match(interruptions.join('\n'), /mutation_rejected/);
	await stale.getByRole('heading', { name: 'Idea Not Found' }).waitFor();
	const draft = stale.getByLabel('Copy your local draft', { exact: false });
	assert.equal(await draft.isEditable(), false);
	assert.match(await draft.inputValue(), /^rejected edit\n/);
	assert.equal(await until(lookup, [other.userId, edited]), id);
	assert.deepEqual(errors, []);
	console.log('Server rejected a queued edit after ownership changed');
} finally {
	await context?.close();
	for (const socket of sockets) socket.destroy();
	relay.close();
	await db.end();
	await rm(profile, { recursive: true, force: true });
}
