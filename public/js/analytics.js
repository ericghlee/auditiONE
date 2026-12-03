/**
 * Envia eventos personalizados para o Google Analytics 4 (GA4) com segurança.
 */
export function trackEvent(eventName, params = {}) {
  if (typeof window !== 'undefined' && typeof window.gtag === 'function') {
    window.gtag('event', eventName, params);
  }
}
