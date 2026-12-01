// Service URLs, from Vite env (see .env.example). Trailing slashes are dropped.
const clean = (url) => url.replace(/\/$/, '');

export const API_BASE_URL = clean(import.meta.env.VITE_API_BASE_URL || 'http://localhost:3001');
export const ML_BASE_URL = clean(import.meta.env.VITE_ML_API_BASE_URL || 'http://localhost:8000');
