import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { loadTree } from './persist';
import { sampleTree } from './sample';
import './styles.css';

// Storage is async (IndexedDB), so load the saved tree before the first render.
loadTree().then((saved) => {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App initialTree={saved ?? sampleTree()} />
    </StrictMode>,
  );
});
