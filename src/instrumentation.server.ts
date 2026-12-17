import { NodeSDK } from '@opentelemetry/sdk-node';
import { getNodeAutoInstrumentations } from '@opentelemetry/auto-instrumentations-node';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-proto';
import { OTLPLogExporter } from '@opentelemetry/exporter-logs-otlp-proto';
import { SimpleLogRecordProcessor } from '@opentelemetry/sdk-logs';
import { resourceFromAttributes } from '@opentelemetry/resources';
import { ATTR_SERVICE_NAME, ATTR_SERVICE_VERSION } from '@opentelemetry/semantic-conventions';
import { W3CTraceContextPropagator } from '@opentelemetry/core';
import { register } from 'import-in-the-middle/register-hooks.mjs';
import { readFileSync } from 'node:fs';

// Wrapping SvelteKit's generated modules breaks live bindings in its server hooks.
register({ include: [/node_modules/, /^node:/] });

const otlpEndpoint = process.env.OTEL_EXPORTER_OTLP_ENDPOINT || 'http://localhost:4318';
const appVersion = JSON.parse(readFileSync('package.json', 'utf8')) as { version: string };

const resource = resourceFromAttributes({
	[ATTR_SERVICE_NAME]: 'refinery-server',
	[ATTR_SERVICE_VERSION]: appVersion.version
});

const logExporter = new OTLPLogExporter({
	url: `${otlpEndpoint}/v1/logs`
});

const sdk = new NodeSDK({
	resource,
	traceExporter: new OTLPTraceExporter({
		url: `${otlpEndpoint}/v1/traces`
	}),
	// Explicitly configure W3C Trace Context propagator for distributed tracing
	textMapPropagator: new W3CTraceContextPropagator(),
	logRecordProcessors: [new SimpleLogRecordProcessor({ exporter: logExporter })],
	instrumentations: [
		getNodeAutoInstrumentations({
			'@opentelemetry/instrumentation-fs': {
				enabled: false
			},
			'@opentelemetry/instrumentation-pino': {
				enabled: true
			},
			'@opentelemetry/instrumentation-http': {
				enabled: true
			}
		})
	]
});

sdk.start();

console.log(`[OpenTelemetry] Tracing and logging initialized for refinery-server`);
console.log(`[OpenTelemetry] Exporting to: ${otlpEndpoint}`);
