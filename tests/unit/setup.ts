import fs from 'node:fs';
import path from 'node:path';
import catalog from '../../data/catalog.seed.json';
import { seedTracks } from '../../src/domain/catalog';
export const rows = catalog.tracks as unknown as Record<string, unknown>[];
export const tracks = () => seedTracks({ tracks: rows }, 1);
const f = path.resolve(import.meta.dirname, '../../private/materials.seed.json');
/** 私人教材不進 repo；沒有這個檔時，相關測試會略過 */
export const seedText = fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : null;
