// Service readiness only. Use tests/integration/verify.sh for end-to-end sync tests.
import { connect } from 'node:net';
import { once } from 'node:events';

const { APP_URL, PUBLIC_SERVER, HIRSI_REPLICATOR_URL } = process.env;
if (!APP_URL || !PUBLIC_SERVER) throw new Error('Set APP_URL and PUBLIC_SERVER');

async function check(url: URL) {
	const response = await fetch(url, { signal: AbortSignal.timeout(10000), redirect: 'error' });
	if (!response.ok) throw new Error(`${url.pathname} returned ${response.status}`);
}

await check(new URL('/api/version', APP_URL));
console.log('Application ready');
if (HIRSI_REPLICATOR_URL) {
	await check(new URL('/ready', HIRSI_REPLICATOR_URL));
	console.log('Hirsi replicator ready');
}
const syncer = new URL(PUBLIC_SERVER);
const socket = connect(
	Number(syncer.port || (syncer.protocol === 'https:' ? 443 : 80)),
	syncer.hostname
);
try {
	await once(socket, 'connect', { signal: AbortSignal.timeout(10000) });
	console.log('Sync listener reachable');
} finally {
	socket.destroy();
}
