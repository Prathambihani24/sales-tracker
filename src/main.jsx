import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import LiveWorkspace from './LiveWorkspace.jsx';
import './styles.css';
createRoot(document.getElementById('root')).render(window.location.pathname === '/workspace' ? <LiveWorkspace /> : <App />);

