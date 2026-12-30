import React from 'react'
import { IconCheck, IconChevronDown, IconX } from '@tabler/icons-react'
import { ONBOARDING_STEPS, useOnboardingProgressStore } from './onboardingProgress'

// 侧栏底部的本地「启航进度」：可折叠，关闭后不再出现。
export function SidebarOnboardingProgress(): JSX.Element | null {
  const done = useOnboardingProgressStore((state) => state.done)
  const collapsed = useOnboardingProgressStore((state) => state.collapsed)
  const dismissed = useOnboardingProgressStore((state) => state.dismissed)
  const setCollapsed = useOnboardingProgressStore((state) => state.setCollapsed)
  const dismiss = useOnboardingProgressStore((state) => state.dismiss)
  if (dismissed) return null

  const count = done.length
  return (
    <section className={`somnia-onboarding${collapsed ? ' is-collapsed' : ''}`} aria-label="启航进度">
      <div className="somnia-onboarding__head">
        <button
          type="button"
          className="somnia-onboarding__toggle"
          aria-expanded={!collapsed}
          onClick={() => setCollapsed(!collapsed)}
        >
          <span className="somnia-onboarding__title">启航进度</span>
          <span className="somnia-onboarding__count">{count}/{ONBOARDING_STEPS.length}</span>
          <IconChevronDown className="somnia-onboarding__chevron" size={14} stroke={1.9} aria-hidden="true" />
        </button>
        <button type="button" className="somnia-onboarding__close" aria-label="关闭启航进度" title="关闭" onClick={dismiss}>
          <IconX size={13} stroke={2.1} aria-hidden="true" />
        </button>
      </div>
      <div className="somnia-onboarding__bar" aria-hidden="true">
        <span className="somnia-onboarding__bar-fill" style={{ width: `${(count / ONBOARDING_STEPS.length) * 100}%` }} />
      </div>
      {collapsed ? null : (
        <ul className="somnia-onboarding__steps">
          {ONBOARDING_STEPS.map((step) => {
            const finished = done.includes(step.key)
            return (
              <li key={step.key} className={`somnia-onboarding__step${finished ? ' is-done' : ''}`} aria-checked={finished} role="checkbox">
                <span className="somnia-onboarding__tick" aria-hidden="true">{finished ? <IconCheck size={11} stroke={2.6} /> : null}</span>
                <span className="somnia-onboarding__label">{step.label}</span>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
