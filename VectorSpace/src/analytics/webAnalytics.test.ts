import { describe, expect, it } from 'vitest'
import { routeOf } from './webAnalytics'

// what Umami is told about a page: the route's first segment only
describe('routeOf', () => {
  it('drops a museum slug and a project id', () => {
    expect(routeOf('#/visit/my-first-exhibition-1a2b3c4d')).toBe('/visit')
    expect(routeOf('#/editor/2152029b-33f3-4c87-9aa2-633a62b1b170')).toBe('/editor')
    expect(routeOf('#/teacher/review/2152029b-33f3-4c87-9aa2-633a62b1b170/walk')).toBe('/teacher')
  })

  it('drops a query string, which can carry a ?next=/visit/<slug>', () => {
    expect(routeOf('#/login?next=/visit/my-first-exhibition-1a2b3c4d')).toBe('/login')
  })

  it('reports the landing page as /', () => {
    expect(routeOf('')).toBe('/')
    expect(routeOf('#/')).toBe('/')
  })
})
