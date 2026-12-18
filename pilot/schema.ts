import { schema } from './.hirsi/schema.ts';
import { createBuilder, type Row } from './.hirsi/dist/src/definitions.js';
export { schema };
export const zql = createBuilder(schema);
export type Rows = Row<typeof schema>;
