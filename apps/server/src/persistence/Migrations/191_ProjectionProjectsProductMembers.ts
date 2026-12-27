import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  // Earlier fork builds shipped this as migration 86, 92, 96, 97, 99, 100, 101, 102, 103, 104, 106, 108, 109, 111, 112, 116, 118, 119, 120, 121, 122, 123, 125, 126, 127, 128, 130, 131, 132, 134, 135, 136, 137, 138, 142, 145, 148, 150, 152, 155, 161, 162, 164, 165, 166, 168, 171, 172, 173, 174, 179, 183, 185 or 190, so those databases already have the column.
  const columns = yield* sql<{ readonly name: string }>`
    PRAGMA table_info(projection_projects)
  `;
  if (columns.some((column) => column.name === "product_project_ids_json")) return;
  // Null on ordinary projects; a JSON array of member project ids on products.
  yield* sql`ALTER TABLE projection_projects ADD COLUMN product_project_ids_json TEXT`;
});
