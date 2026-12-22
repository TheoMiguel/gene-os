import '@fontsource-variable/inter/opsz.css';
import '@fontsource-variable/newsreader/opsz.css';
import '@fontsource/jetbrains-mono/400.css';
import '@fontsource/jetbrains-mono/500.css';
import './ui/styles/tokens.css';
import './ui/styles/app.css';
import { render } from 'preact';
import { registerOfflineSupport } from './offline';
import { bindThemeToDocument } from './state/settings';
import { App } from './ui/App';
import { startLaunchHandler } from './ui/launchFiles';
import { startTourOnFirstVisit } from './ui/tour/state';

bindThemeToDocument(document.documentElement);
// Before anything is rendered: a file the system opened with GENE_OS is waiting from the first moment, and a
// consumer set later in a component's effect can miss it.
startLaunchHandler();
registerOfflineSupport();
render(<App />, document.getElementById('app') as HTMLElement);
// After the saved session has had a moment to reopen, so the tour starts where the user really is.
setTimeout(startTourOnFirstVisit, 600);
