import { MARK } from './logoMark';

/** The GENE_OS mark, filled with the theme's accent. Decorative. */
export function Logo({ size = 28 }: { size?: number }) {
  return (
    <svg class="logo" width={size} height={size} viewBox={MARK.viewBox} aria-hidden="true" focusable="false">
      {MARK.paths.map((d) => (
        <path key={d.slice(0, 24)} d={d} fill="var(--accent)" />
      ))}
    </svg>
  );
}
