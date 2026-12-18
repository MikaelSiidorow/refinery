import type { RequestHandler } from './$types';
import { push } from '#lib/sync/writes.server.js';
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
						mutatorSpan.recordException(
							mutatorError instanceof Error ? mutatorError : new Error(String(mutatorError))
						);
						mutatorSpan.setStatus({
							code: SpanStatusCode.ERROR,
							message: mutatorError instanceof Error ? mutatorError.message : String(mutatorError)
						});
						throw mutatorError;
					} finally {
						mutatorSpan.end();
					}
				});
			});
			span.setStatus({ code: response.ok ? SpanStatusCode.OK : SpanStatusCode.ERROR });
			span.end();
			return response;
		} catch (error) {
			// Add error context for wide event logging
			locals.ctx.error = error instanceof Error ? error.message : String(error);
			locals.ctx.error_type = error instanceof Error ? error.constructor.name : typeof error;

			span.recordException(error instanceof Error ? error : new Error(String(error)));
			span.setStatus({
				code: SpanStatusCode.ERROR,
				message: error instanceof Error ? error.message : String(error)
			});
			span.end();
			return Response.json({ error: 'Internal server error' }, { status: 500 });
		}
	});
};
