/**
 * @file        ReactionOptionRow.tsx
 * @project     VectorSpace
 * @author      Chloe Lau Rey En
 * @brief       The fine-tune rows under an open reaction, as in the V3.05 prototype: a label with
 *              segmented buttons (How often, Card closes, Play it, Volume, Who hears) or a
 *              - value + stepper (Wait first).
 * @copyright   Copyright (C) 2026 DigiPen Institute of Technology.
 *              Reproduction or disclosure of this file or its contents without the
 *              prior written consent of DigiPen Institute of Technology is prohibited.
 */
/******************************************************************************/
import { Minus, Plus } from 'lucide-react'

// one button in a row; disabledReason greys it out and shows why on hover
export interface OptionChoice<T extends string> {
  value: T
  label: string
  disabledReason?: string
}

// a label and a set of buttons, exactly one of them picked
export function OptionRow<T extends string>({ label, value, choices, onPick }: {
  label: string
  value: T
  choices: readonly OptionChoice<T>[]
  onPick: (value: T) => void
}) {
  return (
    <div className="react-opt-row" role="group" aria-label={label}>
      <span className="react-opt-label">{label}</span>
      <div className="react-opt-buttons">
        {choices.map((choice) => (
          <button key={choice.value} type="button"
            className={`react-opt-btn${choice.value === value ? ' selected' : ''}`}
            aria-pressed={choice.value === value}
            disabled={!!choice.disabledReason}
            title={choice.disabledReason}
            onClick={() => { if (choice.value !== value) onPick(choice.value) }}>
            {choice.label}
          </button>
        ))}
      </div>
    </div>
  )
}

// a label with - value + ; the value stays between min and max
export function StepperRow({ label, value, min, max, unit, onChange }: {
  label: string
  value: number
  min: number
  max: number
  unit: string
  onChange: (value: number) => void
}) {
  return (
    <div className="react-opt-row" role="group" aria-label={label}>
      <span className="react-opt-label">{label}</span>
      <div className="react-opt-stepper">
        <button type="button" className="react-opt-step" aria-label={`Less ${label.toLowerCase()}`} disabled={value <= min} onClick={() => onChange(Math.max(min, value - 1))}>
          <Minus size={16} aria-hidden="true" />
        </button>
        <span className="react-opt-value" aria-live="polite">{value}{unit}</span>
        <button type="button" className="react-opt-step" aria-label={`More ${label.toLowerCase()}`} disabled={value >= max} onClick={() => onChange(Math.min(max, value + 1))}>
          <Plus size={16} aria-hidden="true" />
        </button>
      </div>
    </div>
  )
}