import React from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { initializeTheme } from './theme/theme.js';
import './theme/fonts.css';
import './theme/tokens.css';
import './styles.css';
import './components.css';
import './inspector.css';
import './combat.css';
import './boardSetup.css';
import './dialog.css';
import './launcher.css';
import './mapImport.css';
import './tokenLibrary.css';
import './playerView.css';
import './spellEffects.css';
import './settings.css';

initializeTheme();

createRoot(document.getElementById('root')).render(<App />);
