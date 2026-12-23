import React from 'react'

export type PortalShellContextValue = Readonly<{
  insidePortalShell: boolean
  requestLogin: () => void
  openMobileSidebar: () => void
}>

const DEFAULT_VALUE: PortalShellContextValue = {
  insidePortalShell: false,
  requestLogin: () => {},
  openMobileSidebar: () => {},
}

export const PortalShellContext = React.createContext<PortalShellContextValue>(DEFAULT_VALUE)

export function usePortalShell(): PortalShellContextValue {
  return React.useContext(PortalShellContext)
}
