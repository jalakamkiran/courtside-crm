import path from "node:path";
import { openDatabase } from "./src/db.js";
import { seed } from "./src/seed.js";

const dbPath = process.env.DB_PATH || path.join(process.cwd(), "data", "courtside.db");
const db = openDatabase(dbPath);
const counts = seed(db);
const again = seed(db);
db.close();

console.log(`Seeded synthetic Courtside data in ${dbPath}`);
console.log(JSON.stringify({ first: counts, second: again }, null, 2));
