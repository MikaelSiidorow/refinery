import { TracerProvider, BatchSpanProcessor } from '@opentelemetry/sdk-trace';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-proto';
import { ZoneContextManager } from '@opentelemetry/context-zone';
import { FetchInstrumentation } from '@opentelemetry/browser-instrumentation/experimental/fetch';
import { DocumentLoadInstrumentation } from '@opentelemetry/browser-instrumentation/experimental/document-load';
import { resourceFromAttributes } from '@opentelemetry/resources';
import { ATTR_SERVICE_NAME, ATTR_SERVICE_VERSION } from '@opentelemetry/semantic-conventions';
import { W3CTraceContextPropagator } from '@opentelemetry/core';
import { context, propagation, trace } from '@opentelemetry/api';

let initialized = false;

export function initClientTracing(config?: { serviceName?: string }) {
	if (initialized || typeof window === 'undefined') {
		return;
	}

	const resource = resourceFromAttributes({
		[ATTR_SERVICE_NAME]: config?.serviceName ?? 'refinery-client',
		[ATTR_SERVICE_VERSION]: __APP_VERSION__
	});

	// Use same-origin proxy endpoint to avoid CORS and keep collector private.
	// Export traces as OTLP protobuf to reduce payload size versus JSON.
	const exporter = new OTLPTraceExporter({
		url: '/api/telemetry/traces'
	});

	const provider = new TracerProvider({
		resource,
		spanProcessors: [new BatchSpanProcessor({ exporter })]
	});

	// Register W3C Trace Context propagator for distributed tracing
	propagation.setGlobalPropagator(new W3CTraceContextPropagator());

	context.setGlobalContextManager(new ZoneContextManager().enable());
	trace.setGlobalTracerProvider(provider);

	new FetchInstrumentation({
		propagateTraceHeaderCorsUrls: [/.*/],
		// Avoid tracing the export requests themselves.
		ignoreUrls: [/\/api\/telemetry\//]
	}).enable();
	new DocumentLoadInstrumentation().enable();

	initialized = true;

	console.log('[OpenTelemetry] Client tracing initialized');
}
