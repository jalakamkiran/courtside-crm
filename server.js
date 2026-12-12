import { startServer } from "./src/server.js";

const rawPort = process.env.PORT;
const port = rawPort == null || rawPort === "" ? 3000 : Number(rawPort);
if (!Number.isInteger(port) || port < 0 || port > 65535) {
  console.error("PORT must be an integer from 0 to 65535");
  process.exit(1);
}

startServer({ port, seedIfEmpty: process.env.SEED !== "0" })
  .then(({ port: bound }) => {
    console.log(`Courtside CRM at http://localhost:${bound}`);
  })
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
