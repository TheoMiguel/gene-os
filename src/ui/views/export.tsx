import { useState } from 'preact/hooks';
import type { SeqDocument } from '../../state/documents';
import { CompareDialog } from '../CompareDialog';
import { ExportPanel } from '../ExportPanel';

/**
 * The Export tool: everything the workspace can write out for the open sequence — the sequence itself, the
 * analysis tables, the pictures on the canvas, the project file and the comparison report. It was a menu in
 * the header; as a tool it has room for the whole list and leaves the top bar to the document.
 */
export function Panel({ doc }: { readonly doc: SeqDocument }) {
  const [comparing, setComparing] = useState(false);
  return (
    <div class="export-view">
      <ExportPanel doc={doc} onCompare={() => setComparing(true)} />
      {comparing && <CompareDialog onClose={() => setComparing(false)} />}
    </div>
  );
}
