import type { BiliBridge } from '@shared/ipc'
declare global {
  interface Window { bili: BiliBridge }
  interface Element { moveBefore?(node: Node, child: Node | null): void }
  namespace React.JSX { interface IntrinsicElements { webview: any } }
}
declare module 'react' { namespace JSX { interface IntrinsicElements { webview: any } } }
export {}
