import { schema } from '../../../pilot/.hirsi/schema.ts';
import { createBuilder, type Row } from '../../../pilot/.hirsi/dist/src/definitions.js';
export { schema };
export const zql = createBuilder(schema);
export type Rows = Row<typeof schema>;
