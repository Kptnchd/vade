import { createRoot } from 'react-dom/client';
import '@fontsource-variable/onest';
import './styles.css';
import { App, Guard } from './App.tsx';
document.documentElement.dataset.host = document.documentElement.dataset.theme ?? '';
const site = import.meta.env.PROD && !!document.querySelector('link[rel=manifest]');
// Yayındaki site başka bir sayfanın içine gömülerek kullanılamaz.
if (site && window.top !== window.self) document.getElementById('root')!.textContent = 'Vade yalnızca kendi adresinde açılır.';
else createRoot(document.getElementById('root')!).render(<Guard><App /></Guard>);
if (site && 'serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(() => {});
