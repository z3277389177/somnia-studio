import PricingPage from '../billing/PricingPage'
import { MantineRuntimeProvider } from './MantineRuntimeProvider'

export default function PricingRuntime(): JSX.Element {
  return (
    <MantineRuntimeProvider>
      <PricingPage />
    </MantineRuntimeProvider>
  )
}
