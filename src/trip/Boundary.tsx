import { Component, type ReactNode } from 'react'

// One broken card, such as a map that can't download offline, must not take
// the whole trip page down with it.
export class Boundary extends Component<{ children: ReactNode; message: string }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  render() {
    return this.state.failed ? <p className="empty">{this.props.message}</p> : this.props.children
  }
}
