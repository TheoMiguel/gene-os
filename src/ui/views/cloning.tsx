import { useMemo } from 'preact/hooks';
import type { SeqDocument } from '../../state/documents';
import { workspace } from '../../state/documents';
import { t } from '../i18n';
import { ViewTiles } from '../studio/tiles/ViewTiles';
import { type CloningSetup, METHODS, resolvePart, type SourceChoice, vectorDocId } from './cloning/model';
import { MethodChooser, MethodOptions } from './cloning/Options';
import { CloningResultView } from './cloning/Result';
import { SourcePicker } from './cloning/Sources';
import { cancelDesign, cloningPanelOf, runDesign, sourcesOf } from './cloning/store';
import './cloning/cloning.css';
import './cloning/persist';

const PASTE: SourceChoice = { kind: 'paste', text: '', topology: 'linear' };

/** The cloning view: choose a method, the insert and the vector, let the app design the primers, read the simulated construct. */
export function Panel({ doc }: { readonly doc: SeqDocument }) {
  const sources = sourcesOf(workspace.sequences.value);
  const { setup, run } = cloningPanelOf(doc, sources);
  const current = setup.value;
  const method = METHODS.find((m) => m.id === current.method);
  const manyInserts = method?.manyInserts ?? false;

  const onChange = (patch: Partial<CloningSetup>) => {
    setup.value = { ...setup.value, ...patch };
    if (run.value?.kind === 'invalid' || run.value?.kind === 'failed') run.value = null;
  };
  const setInsert = (index: number, choice: SourceChoice) =>
    onChange({ inserts: current.inserts.map((c, i) => (i === index ? choice : c)) });

  const vector = resolvePart(current.vector, sources, 'vector');
  const vectorRecord = 'part' in vector ? vector.part.record : null;
  const shownInserts = manyInserts ? current.inserts : current.inserts.slice(0, 1);
  const result = run.value;
  const resultView = useMemo(
    () => (result && result.kind !== 'running' ? <CloningResultView run={result} /> : null),
    [result],
  );
  const running = result?.kind === 'running';

  return (
    <div class="clone-view">
      <ViewTiles
        docId={doc.id}
        tool="cloning"
        tiles={[
          {
            id: 'method',
            title: t('clone.method.title'),
            children: <MethodChooser setup={current} onChange={onChange} />,
          },
          {
            id: 'insert',
            title: t(manyInserts ? 'clone.insert.titleMany' : 'clone.insert.title'),
            children: (
              <>
                <p class="clone-hint">{t('clone.insert.hint')}</p>
                {shownInserts.map((choice, i) => (
                  <SourcePicker
                    key={i}
                    kind="insert"
                    index={i + 1}
                    heading={
                      manyInserts ? t('clone.insert.numbered', { index: i + 1 }) : t('clone.insert.one')
                    }
                    choice={choice}
                    sources={sources}
                    onChange={(next) => setInsert(i, next)}
                    onRemove={
                      manyInserts && current.inserts.length > 1
                        ? () => onChange({ inserts: current.inserts.filter((_, k) => k !== i) })
                        : undefined
                    }
                  />
                ))}
                {manyInserts && (
                  <button
                    type="button"
                    class="secondary clone-add"
                    onClick={() => onChange({ inserts: [...current.inserts, PASTE] })}
                  >
                    {t('clone.insert.add')}
                  </button>
                )}
              </>
            ),
          },
          {
            id: 'vector',
            title: t('clone.vector.title'),
            children: (
              <>
                <p class="clone-hint">{t('clone.vector.hint')}</p>
                <SourcePicker
                  kind="vector"
                  index={1}
                  heading={t('clone.vector.one')}
                  choice={current.vector}
                  sources={sources}
                  onChange={(next) => onChange({ vector: next })}
                />
              </>
            ),
          },
          {
            id: 'options',
            title: t('clone.options.title', { method: t(`clone.method.${current.method}`) }),
            children: (
              <MethodOptions
                setup={current}
                onChange={onChange}
                vector={vectorRecord}
                vectorDocId={vectorDocId(current)}
              />
            ),
          },
          {
            id: 'run',
            title: t('clone.design.title'),
            children: (
              <div class="clone-actions clone-run">
                <button
                  type="button"
                  class="primary-btn"
                  disabled={running}
                  onClick={() => runDesign(doc.id, sources)}
                >
                  {t('clone.design')}
                </button>
                {running ? (
                  <>
                    <span class="clone-hint" role="status">
                      {t('clone.running')}
                    </span>
                    <button type="button" class="secondary" onClick={() => cancelDesign(doc.id)}>
                      {t('clone.cancel')}
                    </button>
                  </>
                ) : (
                  <span class="clone-hint">{t('clone.design.hint')}</span>
                )}
              </div>
            ),
          },
        ]}
      />

      {result?.kind === 'designed' && result.setup !== current && (
        <p class="clone-warn" role="status">
          <span class="clone-tag">{t('clone.tag.warning')}</span>
          {t('clone.stale')}
        </p>
      )}
      {resultView ?? <p class="clone-hint">{t('clone.empty')}</p>}
    </div>
  );
}
