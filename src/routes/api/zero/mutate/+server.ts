import type { RequestHandler } from './$types';
import { push, sqlState } from '#lib/sync/writes.server.js';
import { trace, SpanStatusCode } from '@opentelemetry/api';
import { requireSyncUser } from '#lib/server/access.js';

const tracer = trace.getTracer('refinery-hirsi');

export const POST: RequestHandler = async ({ request, locals }) => {
	const user = requireSyncUser(locals);

	return tracer.startActiveSpan('hirsi.mutate', async (span) => {
		span.setAttribute('user.id', user.id);

		try {
			const response = await push(request, user.id, async (name, args, apply) => {
				return tracer.startActiveSpan('hirsi.mutator', async (mutatorSpan) => {
					mutatorSpan.setAttribute('mutator.name', name);
					mutatorSpan.setAttribute('mutator.argsSize', JSON.stringify(args)?.length ?? 0);

					try {
						const mutatorResult = await apply();
						mutatorSpan.setStatus({ code: SpanStatusCode.OK });
						return mutatorResult;
					} catch (mutatorError) {
						mutatorSpan.setStatus({ code: SpanStatusCode.ERROR });
						throw mutatorError;
					} finally {
						mutatorSpan.end();
					}
				});
			});
			span.setStatus({ code: response.ok ? SpanStatusCode.OK : SpanStatusCode.ERROR });
			return response;
		} catch (error) {
			// Keep the SQLSTATE for diagnosis without logging queries or draft values.
			const code = sqlState(error);
			if (code) span.setAttribute('db.response.status_code', code);
			locals.ctx.error = 'Sync push failed';
			locals.ctx.error_type =
				code ?? (error instanceof Error ? error.constructor.name : typeof error);
			span.setStatus({ code: SpanStatusCode.ERROR });
			return Response.json({ error: 'Internal server error' }, { status: 500 });
		} finally {
			span.end();
		}
	});
};
