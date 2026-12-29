import { resolve } from 'node:path'
import { readFileSync } from 'node:fs'
import React from 'react'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import * as primitives from '../../../../cx-deepseek-harness/packages/client/ui-primitives/src/index.ts'
import { createSettingsLauncher } from '../src/settings-launcher.js'

const SettingsLauncher = createSettingsLauncher(React, primitives)
const labels = JSON.parse(readFileSync(resolve(import.meta.dirname, '../locale/zh.json'), 'utf8')).ui
const t = (key: string, params: Record<string, string> = {}) => labels[key]?.replace(/\{(\w+)\}/g, (_: string, name: string) => params[name] ?? '')
afterEach(() => { cleanup(); vi.restoreAllMocks() })

function fixture(wide = true, hasUsage = true) {
  const openSettings = vi.fn()
  const openUsage = vi.fn(() => true)
  let preferences = { locales: [{ id: 'zh', label: '简体中文' }, { id: 'en', label: 'English' }], localePreference: 'system', themePreference: 'system' }
  const preferenceListeners = new Set<() => void>()
  const preferenceSource = { getSnapshot: () => preferences, subscribe: (fn: () => void) => { preferenceListeners.add(fn); return () => preferenceListeners.delete(fn) } }
  const setInterfacePreference = vi.fn(async (id: string) => {
    const [kind, value] = id.split(':')
    preferences = { ...preferences, ...(kind === 'locale' ? { localePreference: value } : { themePreference: value }) }
    for (const listener of preferenceListeners) listener()
  })
  const useInterfacePreferences = (selector: (state: typeof preferences) => typeof preferences) => selector(React.useSyncExternalStore(preferenceSource.subscribe, preferenceSource.getSnapshot))
  render(React.createElement(SettingsLauncher, {
    wide, openSettings, openUsage, usageAvailable: () => hasUsage, useInterfacePreferences, setInterfacePreference, refreshPreferences: vi.fn(), settingsShortcut: { keys: ['Meta', ','], aria: 'Meta+,' }, t,
  }))
  return { openSettings, openUsage, setInterfacePreference }
}

it.each([true, false])('renders local preferences menu without SkillHub sign-in or update entries (wide: %s)', async wide => {
  fixture(wide)
  await act(async () => {})
  fireEvent.click(screen.getByRole('button', { name: /偏好设置/ }))
  expect((await screen.findAllByRole('menuitem')).map(item => item.textContent)).toEqual(['界面语言', '界面主题', '使用统计'])
  expect(screen.queryByRole('menuitem', { name: '连接使用' })).toBeNull()
  expect(screen.queryByRole('menuitem', { name: '退出登录' })).toBeNull()
  expect(screen.queryByRole('menuitem', { name: '检查更新' })).toBeNull()
  expect(screen.queryByRole('menuitem', { name: '意见反馈' })).toBeNull()
})

it('keeps settings as an independent button with its shortcut', async () => {
  const { openSettings } = fixture()
  await act(async () => {})
  const settings = screen.getByRole('button', { name: '设置' })
  expect(settings.getAttribute('aria-keyshortcuts')).toBe('Meta+,')
  settings.focus()
  fireEvent.click(settings)
  expect(openSettings).toHaveBeenCalledOnce()
  expect(document.activeElement).toBe(settings)
  expect(screen.queryByRole('menu')).toBeNull()
})

it('selects language and theme, reflects checks and restores menu focus', async () => {
  const { setInterfacePreference } = fixture()
  await act(async () => {})
  const trigger = screen.getByRole('button', { name: /偏好设置/ })
  const choose = async (parent: string, label: string) => {
    fireEvent.click(trigger)
    fireEvent.click(screen.getByRole('menuitem', { name: parent }))
    await act(async () => { fireEvent.click(screen.getByRole('menuitem', { name: label })) })
    expect(screen.queryByRole('menu')).toBeNull()
    expect(document.activeElement).toBe(trigger)
  }
  await choose('界面语言', 'English')
  expect(setInterfacePreference).toHaveBeenLastCalledWith('locale:en')
  await choose('界面主题', '深色')
  expect(setInterfacePreference).toHaveBeenLastCalledWith('theme:dark')
  fireEvent.click(trigger)
  fireEvent.click(screen.getByRole('menuitem', { name: '界面语言' }))
  expect(screen.getByRole('menuitem', { name: 'English' }).querySelector('[data-selected=true]')).toBeTruthy()
  fireEvent.keyDown(document.activeElement!, { key: 'Escape' })
  expect(screen.queryByRole('menu')).toBeNull()
})

it('reports preference failures and allows a retry', async () => {
  const { setInterfacePreference } = fixture()
  setInterfacePreference.mockRejectedValueOnce(new Error('refused'))
  await act(async () => {})
  fireEvent.click(screen.getByRole('button', { name: /偏好设置/ }))
  fireEvent.click(screen.getByRole('menuitem', { name: '界面主题' }))
  await act(async () => { fireEvent.click(screen.getByRole('menuitem', { name: '深色' })) })
  expect(screen.getByRole('status').textContent).toBe(labels.preferenceFailed)
  expect(screen.getByRole('menuitem', { name: '界面主题' }).hasAttribute('disabled')).toBe(false)
})

it('opens local usage directly without any account dependency', async () => {
  const { openUsage } = fixture()
  await act(async () => {})
  expect(document.querySelector('.tpcowork-profile-avatar [data-icon="user"]')).not.toBeNull()
  fireEvent.click(screen.getByRole('button', { name: /偏好设置/ }))
  fireEvent.click(screen.getByRole('menuitem', { name: '使用统计' }))
  expect(openUsage).toHaveBeenCalledOnce()
  expect(screen.queryByRole('menu')).toBeNull()
})

it('hides the usage entry when its provider is not installed', async () => {
  fixture(true, false)
  await act(async () => {})
  fireEvent.click(screen.getByRole('button', { name: /偏好设置/ }))
  expect(screen.queryByRole('menuitem', { name: '使用统计' })).toBeNull()
})

it('exposes only zoom in, out, and actual size without presets or summary text', async () => {
  let zoomState = { available: true, level: 0, min: -3, max: 5 }
  const zoomListeners = new Set<() => void>()
  const setZoomState = (level: number) => {
    zoomState = { ...zoomState, level }
    act(() => { for (const listener of zoomListeners) listener() })
  }
  const runZoom = vi.fn((action: string) => {
    if (action === 'in') setZoomState(Math.min(5, zoomState.level + 1))
    else if (action === 'out') setZoomState(Math.max(-3, zoomState.level - 1))
    else if (action === 'reset') setZoomState(0)
  })
  const useWindowZoom = <T,>(selector: (state: typeof zoomState) => T) => selector(React.useSyncExternalStore(
    fn => { zoomListeners.add(fn); return () => zoomListeners.delete(fn) },
    () => zoomState,
  ))
  const useInterfacePreferences = <T,>(selector: (state: { locales: { id: string; label: string }[]; localePreference: string; themePreference: string }) => T) =>
    selector({ locales: [{ id: 'zh', label: '中文' }], localePreference: 'system', themePreference: 'light' })

  render(React.createElement(SettingsLauncher, {
    wide: true, openSettings: vi.fn(), openUsage: vi.fn(() => true), usageAvailable: () => true,
    useInterfacePreferences, setInterfacePreference: vi.fn(), refreshPreferences: vi.fn(),
    useWindowZoom, runZoom, zoomKeys: (action: string) => ({ in: ['⌘', '='], out: ['⌘', '-'], reset: ['⌘', '0'] }[action]),
    t,
  }))

  const trigger = screen.getByRole('button', { name: /偏好设置/ })
  fireEvent.click(trigger)
  expect(screen.queryByTestId('account-zoom-summary')).toBeNull()
  const zoomMenu = screen.getByRole('menuitem', { name: '界面缩放' })
  expect(zoomMenu.textContent).toBe('界面缩放')
  fireEvent.click(zoomMenu)
  const submenuLabels = screen.getAllByRole('menuitem').map(item => item.textContent)
  expect(submenuLabels.filter(text => /^(放大|缩小|实际大小)/.test(text ?? ''))).toHaveLength(3)
  expect(submenuLabels.some(text => /小\s*91%|标准\s*100%|大\s*110%/.test(text ?? ''))).toBe(false)
  expect(document.querySelector('[data-zoom-divider]')).toBeNull()
  expect(screen.getByRole('menuitem', { name: /^放大/ }).hasAttribute('disabled')).toBe(false)
  expect(screen.getByRole('menuitem', { name: /^缩小/ }).hasAttribute('disabled')).toBe(false)
  expect(screen.getByRole('menuitem', { name: /^实际大小/ }).hasAttribute('disabled')).toBe(true)

  fireEvent.click(screen.getByRole('menuitem', { name: /^放大/ }))
  expect(runZoom).toHaveBeenLastCalledWith('in')
  setZoomState(5)
  fireEvent.click(trigger)
  fireEvent.click(screen.getByRole('menuitem', { name: '界面缩放' }))
  expect(screen.getByRole('menuitem', { name: /^放大/ }).hasAttribute('disabled')).toBe(true)
  expect(screen.getByRole('menuitem', { name: /^缩小/ }).hasAttribute('disabled')).toBe(false)
  expect(screen.getByRole('menuitem', { name: /^实际大小/ }).hasAttribute('disabled')).toBe(false)

  fireEvent.click(screen.getByRole('menuitem', { name: /^缩小/ }))
  expect(runZoom).toHaveBeenLastCalledWith('out')
  setZoomState(-3)
  fireEvent.click(trigger)
  fireEvent.click(screen.getByRole('menuitem', { name: '界面缩放' }))
  expect(screen.getByRole('menuitem', { name: /^缩小/ }).hasAttribute('disabled')).toBe(true)
  fireEvent.click(screen.getByRole('menuitem', { name: /^实际大小/ }))
  expect(runZoom).toHaveBeenLastCalledWith('reset')
})
