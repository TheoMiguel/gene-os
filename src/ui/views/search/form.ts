import { type Signal, signal } from '@preact/signals';
import type { ViewState } from '../../../state/view';
import { DEFAULT_FORM, type SearchForm } from './model';

const forms = new WeakMap<ViewState, Signal<SearchForm>>();

/**
 * The search options of a document. They hang off the view state rather than the panel, so they outlive a tab
 * switch and a proposal from the workspace can fill the search box before the panel exists.
 */
export function searchFormOf(view: ViewState): Signal<SearchForm> {
  let form = forms.get(view);
  if (!form) {
    form = signal(DEFAULT_FORM);
    forms.set(view, form);
  }
  return form;
}
