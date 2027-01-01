import React from 'react';
import { createRoot } from 'react-dom/client';
import '../styles/main.css';
import SettingsApp from './SettingsApp';

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <SettingsApp />
  </React.StrictMode>
);
