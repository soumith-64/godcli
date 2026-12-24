import { AlertDialog, Dialog as D, DropdownMenu as M, Select as S, Switch as Sw, Tooltip as T } from 'radix-ui'
import { Check, ChevronDown, X } from 'lucide-react'
import { createContext, useContext, useState, type ComponentProps, type ReactNode } from 'react'
import { cn } from '@/lib/utils'

type ButtonProps = ComponentProps<'button'> & { variant?: 'primary' | 'secondary' | 'ghost' | 'danger'; size?: 'sm' | 'md' }
const VARIANT = {
  primary: 'bg-primary text-on-primary hover:brightness-110',
  secondary: 'border border-line bg-raised text-text hover:border-text-3/60',
  ghost: 'text-text-2 hover:bg-text/8 hover:text-text',
  danger: 'border border-danger/40 text-danger hover:bg-danger/12'
}
export function Button({ variant = 'secondary', size = 'md', className, ...props }: ButtonProps) {
  return (
    <button
      type="button"
      className={cn('inline-flex shrink-0 items-center justify-center gap-1.5 rounded-md font-medium whitespace-nowrap transition-[background-color,border-color,filter] duration-150 disabled:pointer-events-none disabled:opacity-45', size === 'sm' ? 'h-7 px-2.5 text-xs' : 'h-8 px-3 text-sm', VARIANT[variant], className)}
      {...props}
    />
  )
}

export function Tip({ label, children, side = 'bottom' }: { label: ReactNode; children: ReactNode; side?: 'top' | 'bottom' | 'left' | 'right' }) {
  return (
    <T.Root>
      <T.Trigger asChild>{children}</T.Trigger>
      <T.Portal>
        <T.Content side={side} sideOffset={6} className="z-[90] max-w-64 rounded-md border border-line bg-raised px-2 py-1 text-xs text-text shadow-lg">{label}</T.Content>
      </T.Portal>
    </T.Root>
  )
}
export const TipProvider = T.Provider

export function IconButton({ label, active, side, className, children, ...props }: ComponentProps<'button'> & { label: string; active?: boolean; side?: 'top' | 'bottom' | 'left' | 'right' }) {
  return (
    <Tip label={label} {...(side ? { side } : {})}>
      <button type="button" aria-label={label} aria-pressed={active} className={cn('grid size-7 shrink-0 place-items-center rounded-md text-text-3 transition-colors hover:bg-text/8 hover:text-text disabled:opacity-40', active && 'bg-primary/16 text-accent-text', className)} {...props}>
        {children}
      </button>
    </Tip>
  )
}

export function Dialog({ open, onClose, title, description, children, wide }: { open: boolean; onClose: () => void; title: string; description?: string; children: ReactNode; wide?: boolean }) {
  return (
    <D.Root open={open} onOpenChange={(o) => !o && onClose()}>
      <D.Portal>
        <D.Overlay className="fixed inset-0 z-50 bg-black/55 backdrop-blur-[2px]" />
        <D.Content {...(description ? {} : { 'aria-describedby': undefined })} className={cn('animate-pop fixed top-[12vh] left-1/2 z-50 flex max-h-[76vh] -translate-x-1/2 flex-col rounded-xl border border-line bg-surface shadow-2xl', wide ? 'w-[min(760px,92vw)]' : 'w-[min(480px,92vw)]')}>
          <div className="flex items-start gap-4 px-5 pt-4 pb-3">
            <div className="min-w-0 flex-1">
              <D.Title className="text-[15px] font-semibold">{title}</D.Title>
              {description && <D.Description className="mt-1 text-text-2">{description}</D.Description>}
            </div>
            <D.Close asChild><button type="button" aria-label="Close" className="-mr-1 grid size-7 place-items-center rounded-md text-text-3 hover:bg-text/8 hover:text-text"><X size={15} /></button></D.Close>
          </div>
          <div className="min-h-0 overflow-y-auto px-5 pb-5">{children}</div>
        </D.Content>
      </D.Portal>
    </D.Root>
  )
}

interface ConfirmOptions { title: string; body: string; action: string; danger?: boolean }
type Confirm = (options: ConfirmOptions) => Promise<boolean>
const ConfirmContext = createContext<Confirm>(async () => false)
export const useConfirm = (): Confirm => useContext(ConfirmContext)
export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<(ConfirmOptions & { done: (yes: boolean) => void }) | null>(null)
  const finish = (yes: boolean): void => {
    state?.done(yes)
    setState(null)
  }
  return (
    <ConfirmContext.Provider value={(options) => new Promise((done) => setState({ ...options, done }))}>
      {children}
      <AlertDialog.Root open={state !== null} onOpenChange={(o) => !o && finish(false)}>
        <AlertDialog.Portal>
          <AlertDialog.Overlay className="fixed inset-0 z-[70] bg-black/55" />
          <AlertDialog.Content className="animate-pop fixed top-[26vh] left-1/2 z-[70] w-[min(420px,92vw)] -translate-x-1/2 rounded-xl border border-line bg-surface p-5 shadow-2xl">
            <AlertDialog.Title className="text-[15px] font-semibold">{state?.title}</AlertDialog.Title>
            <AlertDialog.Description className="mt-1.5 text-text-2">{state?.body}</AlertDialog.Description>
            <div className="mt-5 flex justify-end gap-2">
              <AlertDialog.Cancel asChild><Button>Cancel</Button></AlertDialog.Cancel>
              <Button variant={state?.danger ? 'danger' : 'primary'} onClick={() => finish(true)}>{state?.action}</Button>
            </div>
          </AlertDialog.Content>
        </AlertDialog.Portal>
      </AlertDialog.Root>
    </ConfirmContext.Provider>
  )
}

export interface MenuItem { label: ReactNode; hint?: ReactNode; icon?: ReactNode; onSelect: () => void; checked?: boolean; danger?: boolean; disabled?: boolean }
export function Menu({ trigger, items, align = 'start', header }: { trigger: ReactNode; items: (MenuItem | 'separator')[]; align?: 'start' | 'end'; header?: string }) {
  return (
    <M.Root>
      <M.Trigger asChild>{trigger}</M.Trigger>
      <M.Portal>
        <M.Content align={align} sideOffset={6} collisionPadding={10} className="animate-pop z-[80] max-h-[min(420px,var(--radix-dropdown-menu-content-available-height))] min-w-48 max-w-80 overflow-y-auto rounded-lg border border-line bg-raised p-1 shadow-xl">
          {header && <M.Label className="px-2 py-1.5 text-xs text-text-3">{header}</M.Label>}
          {items.map((item, i) => item === 'separator'
            ? <M.Separator key={i} className="my-1 h-px bg-line" />
            : (
                <M.Item key={i} disabled={item.disabled ?? false} onSelect={item.onSelect} className={cn('flex min-h-7 items-center gap-2 rounded-md px-2 py-1 text-sm outline-none data-[disabled]:opacity-45 data-[highlighted]:bg-primary/18', item.danger && 'text-danger')}>
                  {item.icon && <span className="text-text-3">{item.icon}</span>}
                  <span className="min-w-0 flex-1">
                    <span className="block truncate">{item.label}</span>
                    {item.hint && <span className="block text-xs text-text-3">{item.hint}</span>}
                  </span>
                  {item.checked && <Check size={14} className="text-accent-text" />}
                </M.Item>
              ))}
        </M.Content>
      </M.Portal>
    </M.Root>
  )
}

export function Select<V extends string>({ value, onChange, options, label, className }: { value: V; onChange: (v: V) => void; options: { value: V; label: string }[]; label: string; className?: string }) {
  return (
    <S.Root value={value} onValueChange={(v) => onChange(v as V)}>
      <S.Trigger aria-label={label} className={cn('inline-flex h-8 max-w-64 min-w-40 items-center justify-between gap-2 rounded-md border border-line bg-raised px-2.5 text-sm hover:border-text-3/60', className)}>
        <span className="truncate"><S.Value /></span><ChevronDown size={14} className="shrink-0 text-text-3" />
      </S.Trigger>
      <S.Portal>
        <S.Content position="popper" sideOffset={4} className="z-[80] max-h-80 overflow-hidden rounded-lg border border-line bg-raised p-1 shadow-xl">
          <S.Viewport>
            {options.map((o) => (
              <S.Item key={o.value} value={o.value} className="flex h-7 items-center justify-between gap-3 rounded-md px-2 text-sm outline-none data-[highlighted]:bg-primary/18">
                <S.ItemText>{o.label}</S.ItemText><S.ItemIndicator><Check size={14} className="text-accent-text" /></S.ItemIndicator>
              </S.Item>
            ))}
          </S.Viewport>
        </S.Content>
      </S.Portal>
    </S.Root>
  )
}

export function Switch({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <Sw.Root checked={checked} onCheckedChange={onChange} aria-label={label} className="h-[18px] w-8 shrink-0 rounded-full bg-text/20 p-0.5 transition-colors data-[state=checked]:bg-primary">
      <Sw.Thumb className="block size-3.5 rounded-full bg-white shadow transition-transform data-[state=checked]:translate-x-3.5" />
    </Sw.Root>
  )
}

export function Empty({ icon, title, children }: { icon: ReactNode; title: string; children?: ReactNode }) {
  return (
    <div className="mx-auto flex max-w-sm flex-col items-center px-6 py-12 text-center">
      <div className="mb-3 text-text-3">{icon}</div>
      <p className="font-medium">{title}</p>
      {children && <div className="mt-1 text-text-2">{children}</div>}
    </div>
  )
}

/** Shared frame for full pages in the central workspace. */
export function Page({ title, description, actions, children, wide }: { title: string; description?: string; actions?: ReactNode; children: ReactNode; wide?: boolean }) {
  return (
    <div className="h-full overflow-y-auto">
      <div className={cn('mx-auto px-8 py-7', wide ? 'max-w-[1180px]' : 'max-w-[860px]')}>
        <header className="mb-6 flex items-end gap-4">
          <div className="min-w-0 flex-1">
            <h1 className="text-xl font-semibold tracking-[-0.01em]">{title}</h1>
            {description && <p className="mt-1 max-w-[62ch] text-text-2">{description}</p>}
          </div>
          {actions && <div className="flex gap-2">{actions}</div>}
        </header>
        {children}
      </div>
    </div>
  )
}
