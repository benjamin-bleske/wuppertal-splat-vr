// Aufruf: node tools/alkis-gebaeude.mjs DENW29AL1000GK0a
import { gebaeudeZumFlurstueck } from '../src/alkis-gebaeude.js';

try {
  console.log(await gebaeudeZumFlurstueck(process.argv[2]));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
