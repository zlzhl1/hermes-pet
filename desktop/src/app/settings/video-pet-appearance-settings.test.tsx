import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { VideoPetAppearanceSettings } from './video-pet-appearance-settings'
import { VIDEO_PET_DEFAULT_SETTINGS } from '../../../electron/video-pet-types'
afterEach(cleanup)
test('appearance edits preserve separate font scaling and sound/name switches', () => {
  const onChange = vi.fn()
  render(<VideoPetAppearanceSettings language="en" value={VIDEO_PET_DEFAULT_SETTINGS} onChange={onChange} />)
  fireEvent.click(screen.getByText('Appearance and click feedback'))
  fireEvent.change(screen.getByLabelText('Font'), { target: { value: 'system' } })
  expect(onChange).toHaveBeenLastCalledWith({ font: { family: 'system', size: 21, followPet: true } })
  fireEvent.click(screen.getByLabelText('Scale text with pet'))
  expect(onChange).toHaveBeenLastCalledWith({ font: { family: 'candy', size: 21, followPet: false } })
  fireEvent.click(screen.getByLabelText('Click sound'))
  expect(onChange).toHaveBeenLastCalledWith({ clickSoundEnabled: false })
  fireEvent.click(screen.getByLabelText('Show name on hover'))
  expect(onChange).toHaveBeenLastCalledWith({ nameTooltipEnabled: false })
})
