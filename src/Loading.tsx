import { BASE } from './base'

export const Loading = () => (
  <main className="loading" role="status"><img src={`${BASE}/icon.svg`} alt="" /><span className="hidden">Loading</span></main>
)
