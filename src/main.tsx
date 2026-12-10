import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './styles/global.css';
import './components/common/Button/Button.css';
import './components/SEO/ToolSeoSection.css';
import './pages/Corporate/CorporatePage.css';
import './pages/Corporate/AboutPage.css';
import { initUpdateCoordinator } from './services/updates/updateCoordinator';

// Initialize silent version checks, Service Worker lifecycle, and multi-tab protection
initUpdateCoordinator();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
