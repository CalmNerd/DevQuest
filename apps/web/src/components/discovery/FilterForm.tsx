import type { ReactNode } from 'react'

/**
 * Plain GET form: filters live in the URL, so results are shareable and server-rendered.
 * Fields are native inputs to keep this a server component.
 */
export function FilterForm({ action, children }: { action: string; children: ReactNode }) {
  return (
    <form action={action} method="get" className="grid gap-3 rounded-md border p-4 sm:grid-cols-2 lg:grid-cols-4">
      {children}
      <div className="flex items-end gap-2">
        <button type="submit" className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground">
          Apply
        </button>
        <a href={action} className="px-2 py-2 text-sm text-muted-foreground underline">
          Reset
        </a>
      </div>
    </form>
  )
}

const input = 'w-full rounded-md border bg-background px-3 py-2 text-sm'

export function Field({ label, name, value, placeholder, type = 'text' }: { label: string; name: string; value?: string; placeholder?: string; type?: string }) {
  return (
    <label className="space-y-1 text-sm">
      <span className="text-muted-foreground">{label}</span>
      <input className={input} name={name} defaultValue={value ?? ''} placeholder={placeholder} type={type} />
    </label>
  )
}

export function Choice({ label, name, value, options }: { label: string; name: string; value?: string; options: [string, string][] }) {
  return (
    <label className="space-y-1 text-sm">
      <span className="text-muted-foreground">{label}</span>
      <select className={input} name={name} defaultValue={value ?? ''}>
        {options.map(([v, l]) => (
          <option key={v} value={v}>
            {l}
          </option>
        ))}
      </select>
    </label>
  )
}

export function Check({ label, name, checked }: { label: string; name: string; checked?: boolean }) {
  return (
    <label className="flex items-center gap-2 self-end py-2 text-sm">
      <input type="checkbox" name={name} value="true" defaultChecked={checked} />
      {label}
    </label>
  )
}
