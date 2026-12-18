import { Check, RotateCcw } from 'lucide-react'
import { feedback } from '../../services/telegram'
import { isHex, themes } from '../../themes/themes'
import { themeNames, type ThemeSettings } from '../../types/profile'

export function ThemePicker({ value, onChange, onReset }: {
  value: ThemeSettings; onChange: (value: ThemeSettings) => void; onReset: () => void
}) {
  return <>
    <fieldset className="theme-grid">
      <legend className="sr-only">Готовые темы</legend>
      {themeNames.map((name) => {
        const theme = themes[name]
        return <label className="theme-choice" key={name}>
          <input className="sr-only" type="radio" name="theme" value={name} checked={value.name === name} onChange={() => { feedback(); onChange({ name }) }} />
          <span className="theme-swatches"><i style={{ backgroundColor: theme.background }} /><i style={{ backgroundColor: theme.surface }} /><i style={{ backgroundColor: theme.accent }} />{value.name === name && <Check size={16} />}</span>
          <strong><span>{name}</span> <span className="theme-material">Glass</span></strong><small>{theme.description}</small>
        </label>
      })}
    </fieldset>
    <div className="color-fields">
      {(['accent', 'background'] as const).map((key) => {
        const setting = value[key] ?? themes[value.name][key]
        const label = key === 'accent' ? 'Акцентный цвет' : 'Цвет фона'
        return <div key={key} className="color-field">
          <input aria-label={label} type="color" value={isHex(setting) ? setting : themes[value.name][key]}
            onChange={(event) => onChange({ ...value, [key]: event.target.value })} />
          <div><strong>{label}</strong><small>{setting.toUpperCase()}</small></div>
        </div>
      })}
    </div>
    <button className="text-button" type="button" onClick={onReset}><RotateCcw size={17} /> Восстановить стандартное оформление</button>
  </>
}
