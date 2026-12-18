import { useState } from 'preact/hooks';
import { loadPreset, PRESETS, type PresetInfo } from '../../../data/presets';
import { workspace } from '../../../state/documents';
import { notice, sfx } from '../../actions';
import { t } from '../../i18n';
import './libraries.css';

/** Opens an example as a document. Resolves to false when it could not be read. */
export async function openPreset(id: string): Promise<boolean> {
  try {
    workspace.open(await loadPreset(id));
    notice.value = null;
    sfx('loaded');
    return true;
  } catch {
    sfx('error');
    return false;
  }
}

const sizeText = (preset: PresetInfo) =>
  t('lib.preset.meta', {
    length: preset.length.toLocaleString(),
    unit: t('lib.unit.bp'),
    topology: t(preset.topology === 'circular' ? 'topology.circular' : 'topology.linear'),
    features: preset.features,
  });

/**
 * The shipped example sequences (spec 6.2). They open with no network: each is a public record read through the
 * format readers, so it carries the features of its record. `chips` is the short list of the new-sequence view;
 * `cards` is a table of what each one is, beside a tile describing whichever row the user is on.
 */
export function ExamplePresets({ variant }: { variant: 'chips' | 'cards' }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [shownId, setShownId] = useState<string | null>(null);
  const shown = PRESETS.find((preset) => preset.id === shownId) ?? PRESETS[0];

  const open = async (preset: PresetInfo) => {
    setBusy(preset.id);
    setFailed((await openPreset(preset.id)) ? null : preset.name);
    setBusy(null);
  };

  if (variant === 'chips') {
    return (
      <div class="presets">
        <ul class="lib-chips preset-list">
          {PRESETS.map((preset) => (
            <li key={preset.id}>
              <button
                type="button"
                class="chip-btn"
                disabled={busy !== null}
                aria-label={t('lib.preset.open', { name: preset.name })}
                title={`${preset.description} ${sizeText(preset)}`}
                onClick={() => void open(preset)}
              >
                <span class="preset-name">
                  {busy === preset.id ? t('lib.preset.opening', { name: preset.name }) : preset.name}
                </span>
              </button>
            </li>
          ))}
        </ul>
        <Failure name={failed} />
      </div>
    );
  }

  // The list says what each example is in numbers; the tile beside it says what it is for, for whichever row
  // the pointer or the keyboard is on. One description on screen instead of eight.
  return (
    <div class="presets preset-split">
      <ul class="preset-rows preset-list">
        {PRESETS.map((preset) => (
          <li key={preset.id}>
            <button
              type="button"
              class={`preset-row${shown?.id === preset.id ? ' shown' : ''}`}
              disabled={busy !== null}
              aria-label={t('lib.preset.open', { name: preset.name })}
              aria-describedby="preset-detail"
              onPointerEnter={() => setShownId(preset.id)}
              onFocus={() => setShownId(preset.id)}
              onClick={() => void open(preset)}
            >
              <span class="preset-name">
                {busy === preset.id ? t('lib.preset.opening', { name: preset.name }) : preset.name}
              </span>
              <span class="preset-meta">{sizeText(preset)}</span>
            </button>
          </li>
        ))}
      </ul>
      {shown && (
        <aside
          class="preset-detail"
          id="preset-detail"
          aria-label={t('lib.preset.about', { name: shown.name })}
        >
          <h3 class="preset-detail-name">{shown.name}</h3>
          <p class="preset-desc">{shown.description}</p>
          <p class="preset-source">
            {shown.accession
              ? `${t('lib.preset.record', { accession: shown.accession })}${
                  shown.region ? `, ${t('lib.preset.region', { region: shown.region })}` : ''
                }`
              : shown.source}
          </p>
        </aside>
      )}
      <Failure name={failed} />
    </div>
  );
}

/** Says which example could not be read, politely enough for a screen reader to pick it up. */
function Failure({ name }: { readonly name: string | null }) {
  return (
    <div role="status" aria-live="polite">
      {name && <p class="lib-status lib-error">{t('lib.preset.failed', { name })}</p>}
    </div>
  );
}
