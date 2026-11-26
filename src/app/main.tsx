import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '../brand/fonts.ts';
import '../brand/ebru.css';
import './app.css';
import { App } from './App.tsx';
import { connect } from './embed.ts';

connect();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
