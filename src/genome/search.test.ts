import { reverseComplement } from '../engine/alphabet';
import { findBindingSites, simulatePcr } from '../engine/pcr';
import { searchSequence } from '../engine/search';
import { GenomeSearch } from './search';
import {
  bytesOf,
  cutRandomly,
  randomResidues,
  randomSource,
  referenceParse,
  wrapResidues,
} from './test-support';
import type { GenomeQuery, GenomeSearchResult, PrimerPairQuery } from './types';

const FORWARD = 'GATTACAGGCTCATG';
const REVERSE = 'TTGCCAAGGTCCAT';

/** Random sequences with the primers and a motif planted many times, on both strands, some with mismatches. */
function plantedGenome(seed: number): string {
  const random = randomSource(seed);
  const mutate = (word: string) => {
    const at = Math.floor(random() * (word.length - 4));
    return `${word.slice(0, at)}${'ACGT'[Math.floor(random() * 4)]}${word.slice(at + 1)}`;
  };
  const plants = [
    FORWARD,
    REVERSE,
    reverseComplement(FORWARD),
    reverseComplement(REVERSE),
    'GAATTC',
    'CCWGG',
  ];
  return [3000, 700, 0, 5, 2500]
    .map((length, i) => {
      let residues = randomResidues(random, length);
      for (let k = 0; k < length / 60; k++) {
        let plant = plants[Math.floor(random() * plants.length)] as string;
        plant = plant.replace('W', random() < 0.5 ? 'A' : 'T');
        if (random() < 0.4) plant = mutate(plant);
        if (random() < 0.3) plant = plant.toLowerCase();
        const at = Math.floor(random() * Math.max(1, length - plant.length));
        residues = residues.slice(0, at) + plant + residues.slice(at + plant.length);
      }
      return `>s${i}\n${wrapResidues(residues.slice(0, length), 50)}`;
    })
    .join('');
}

function run(text: string, query: GenomeQuery, chunkResidues: number, seed: number): GenomeSearchResult {
  const search = new GenomeSearch(query, chunkResidues);
  for (const piece of cutRandomly(bytesOf(text), randomSource(seed), 300)) search.push(piece);
  return search.finish();
}

const motifKey = (h: { sequence: number; start: number; end: number; strand: number }) =>
  `${h.sequence}:${h.start}-${h.end}:${h.strand}`;

describe('genome motif search', () => {
  const text = plantedGenome(1);
  const reference = referenceParse(text);

  it.each([
    ['GAATTC', 7],
    ['CCWGG', 64],
    ['GATTACAGG', 1000],
    ['RRYY', 13],
  ])('finds %s like a whole-sequence search, %i residues per chunk', (pattern, chunk) => {
    const expected = reference.flatMap((sequence, i) =>
      searchSequence(sequence.residues, pattern, { mode: 'motif', maxHits: 1e9 }).hits.map((hit) =>
        motifKey({ sequence: i, start: hit.start, end: hit.start + hit.length, strand: hit.strand }),
      ),
    );
    expect(expected.length).toBeGreaterThan(0);
    const result = run(text, { kind: 'motif', pattern, maxHits: 1e9 }, chunk, chunk);
    if (result.kind !== 'motif') throw new Error('wrong kind');
    expect(result.matches.hits.map(motifKey).sort()).toEqual(expected.sort());
    expect(result.matches.total).toBe(expected.length);
  });

  it('caps the hits it keeps and still counts every match', () => {
    const result = run(text, { kind: 'motif', pattern: 'ACG', maxHits: 10 }, 100, 2);
    if (result.kind !== 'motif') throw new Error('wrong kind');
    expect(result.matches.hits).toHaveLength(10);
    const all = run(text, { kind: 'motif', pattern: 'ACG', maxHits: 1e9 }, 100, 2);
    if (all.kind !== 'motif') throw new Error('wrong kind');
    expect(result.matches.total).toBe(all.matches.total);
    expect(result.matches.hits).toEqual(all.matches.hits.slice(0, 10));
  });

  it('refuses a query that is not IUPAC letters', () => {
    expect(() => new GenomeSearch({ kind: 'motif', pattern: 'ACXT', maxHits: 1 })).toThrow('badQuery');
  });
});

describe('genome primer-pair search', () => {
  const text = plantedGenome(2);
  const reference = referenceParse(text);
  const query: PrimerPairQuery = {
    kind: 'primers',
    forward: FORWARD,
    reverse: REVERSE,
    maxMismatches: 2,
    exactThreePrime: 3,
    maxProductLength: 800,
    maxHits: 1e9,
  };
  const primers = [
    { id: 'forward', name: 'forward', seq: FORWARD },
    { id: 'reverse', name: 'reverse', seq: REVERSE },
  ];
  const options = { maxMismatches: 2, exactThreePrime: 3, maxProductLength: 800 };

  const expectedSites = reference.flatMap((sequence, i) =>
    primers.flatMap((primer) =>
      findBindingSites(primer, sequence.residues, 'linear', options).map(
        (site) =>
          `${i}:${site.primerId}:${site.strand}:${site.span.start}-${site.span.end}:${site.mismatches}`,
      ),
    ),
  );
  const expectedProducts = reference.flatMap((sequence, i) =>
    simulatePcr(primers, sequence.residues, 'linear', options).map(
      (a) =>
        `${i}:${a.forward.span.start}-${a.reverse.span.end}:${a.length}:${a.forward.primerId}>${a.reverse.primerId}`,
    ),
  );

  it.each([16, 37, 500, 100_000])(
    'matches the PCR engine on whole sequences, %i residues per chunk',
    (chunk) => {
      expect(expectedSites.length).toBeGreaterThan(20);
      expect(expectedProducts.length).toBeGreaterThan(3);
      const result = run(text, query, chunk, chunk);
      if (result.kind !== 'primers') throw new Error('wrong kind');
      expect(
        result.sites.hits
          .map((s) => `${s.sequence}:${s.primer}:${s.strand}:${s.start}-${s.end}:${s.mismatches}`)
          .sort(),
      ).toEqual([...expectedSites].sort());
      expect(
        result.products.hits
          .map((p) => `${p.sequence}:${p.start}-${p.end}:${p.length}:${p.forward}>${p.reverse}`)
          .sort(),
      ).toEqual([...expectedProducts].sort());
    },
  );

  it('gives the same sites with a degenerate 3 prime end, which scans every position', () => {
    const degenerate = { ...query, forward: `${FORWARD.slice(0, -1)}N` };
    const result = run(text, degenerate, 41, 3);
    const primer = { id: 'forward', name: 'forward', seq: degenerate.forward };
    const expected = reference.flatMap((sequence) =>
      findBindingSites(primer, sequence.residues, 'linear', options),
    ).length;
    if (result.kind !== 'primers') throw new Error('wrong kind');
    expect(result.sites.hits.filter((s) => s.primer === 'forward')).toHaveLength(expected);
  });
});
