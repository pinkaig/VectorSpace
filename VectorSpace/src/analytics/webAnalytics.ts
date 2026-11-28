/**
 * Web analytics (M3-audit #7, the industry-tool half): how the site itself is used.
 *
 * Umami (Umami Cloud's free tier, or a self-hosted Umami), loaded only when VITE_UMAMI_WEBSITE_ID
 * is set at build time. It sets no cookies and stores no personal data, which matters because our
 * users are school students. With the variable unset (local dev, tests) nothing loads.
 *
 * Moving from Umami Cloud to a self-hosted Umami is configuration only: VITE_UMAMI_SCRIPT_URL is the
 * other server's /script.js and VITE_UMAMI_WEBSITE_ID the id that server gives the site. Both are
 * read at build time, so a change needs a rebuild.
 *
 * This is separate on purpose from assignment analytics (src/api/projects.ts recordVisitorEvent),
 * which is our own code and is what meets the spec's "Basic analytics".
 */

// Umami's tracker (docs.umami.is/docs/tracker-functions): a function receives the default payload
// (hostname, language, referrer, screen, title, url, website) and returns what is sent
type UmamiPayload = Record<string, unknown>
declare global {
  interface Window {
    umami?: { track: (payload?: string | UmamiPayload | ((props: UmamiPayload) => UmamiPayload), data?: Record<string, unknown>) => void }
  }
}

const WEBSITE_ID = import.meta.env.VITE_UMAMI_WEBSITE_ID as string | undefined
// Umami Cloud's tracker; a self-hosted Umami serves the same script at https://<its host>/script.js
const SCRIPT_URL = (import.meta.env.VITE_UMAMI_SCRIPT_URL as string | undefined) || 'https://cloud.umami.is/script.js'

/**
 * The page a hash route reports, with nothing after the first segment: "#/visit/<slug>" and
 * "#/editor/<project id>" become "/visit" and "/editor", so no museum or project is identifiable.
 */
export function routeOf(hash: string): string {
  const first = hash.replace(/^#/, '').split(/[/?]/).find(Boolean)
  return first ? `/${first}` : '/'
}

export function startWebAnalytics(): void {
  if (!WEBSITE_ID || typeof document === 'undefined' || document.querySelector('script[data-vs-analytics]')) return
  // url and title replaced, so neither the slug (in the hash) nor a museum's name (in a title)
  // ever leaves the page; referrer and screen size go as Umami collects them
  const report = () => {
    const route = routeOf(location.hash)
    window.umami?.track((props) => ({ ...props, url: route, title: `VectorSpace ${route}` }))
  }
  const tag = document.createElement('script')
  tag.defer = true
  tag.src = SCRIPT_URL
  tag.dataset.websiteId = WEBSITE_ID
  // automatic tracking off: on its own the tracker reports the full address, slug included.
  // Every page view goes through report() instead. Search and hash are excluded as a second guard.
  tag.dataset.autoTrack = 'false'
  tag.dataset.excludeSearch = 'true'
  tag.dataset.excludeHash = 'true'
  tag.dataset.doNotTrack = 'true' // a browser that asks not to be tracked is not
  tag.dataset.vsAnalytics = ''
  // the tracker has no queue for calls made before it loads, so the first page view waits for it
  tag.addEventListener('load', report)
  document.head.appendChild(tag)
  window.addEventListener('hashchange', report)
}
