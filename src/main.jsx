import React from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { initializeTheme } from './theme/theme.js';
import './theme/fonts.css';
import './theme/tokens.css';
import './styles.css';
import './components.css';

initializeTheme();

createRoot(document.getElementById('root')).render(<App />);
