import type { ReactElement } from 'react'
import { EyeOff, Settings, SlidersHorizontal } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store/index'
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuTrigger
} from '@/components/ui/context-menu'
import {
  DropdownMenuSub,
  DropdownMenuSubTrigger,
  DropdownMenuSubContent,
  DropdownMenuCheckboxItem,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator
} from '@/components/ui/dropdown-menu'
import { openSidebarSectionsSettings, useSidebarSectionControls } from './sidebar-section-controls'
import type { SidebarSection } from './sidebar-section-visibility'

function useSectionMenuControls() {
  const settings = useAppStore((s) => s.settings)
  const updateSettings = useAppStore((s) => s.updateSettings)
  return useSidebarSectionControls(settings, (patch) => void updateSettings(patch))
}

function HeaderItems({ section }: { section: SidebarSection }) {
  const t = useTranslate()
  const control = useSectionMenuControls()[section]
  return (
    <>
      <ContextMenuItem disabled={control.disabled} onSelect={() => control.onChange(false)}>
        <EyeOff />
        {t('settings.sidebarSections.hide', 'Hide this section')}
      </ContextMenuItem>
      <ContextMenuItem onSelect={openSidebarSectionsSettings}>
        <SlidersHorizontal />
        {t('settings.sidebarSections.customize', 'Customize sidebar')}
      </ContextMenuItem>
    </>
  )
}

export function SidebarSectionContextMenu({
  section,
  children
}: {
  section: SidebarSection | undefined
  children: ReactElement
}) {
  return (
    <ContextMenu>
      <ContextMenuTrigger disabled={!section} asChild>
        {children}
      </ContextMenuTrigger>
      <ContextMenuContent>{section && <HeaderItems section={section} />}</ContextMenuContent>
    </ContextMenu>
  )
}

export function SidebarSectionItems() {
  const t = useTranslate()
  const controls = useSectionMenuControls()
  return (
    <>
      <DropdownMenuLabel>
        {t('settings.sidebarSections.title', 'Sidebar sections')}
      </DropdownMenuLabel>
      {Object.entries(controls).map(([id, control]) => (
        <DropdownMenuCheckboxItem
          key={id}
          checked={control.checked}
          disabled={control.disabled}
          onSelect={(event) => event.preventDefault()}
          onCheckedChange={control.onChange}
        >
          <control.icon className="size-4 text-muted-foreground" />
          {control.label}
        </DropdownMenuCheckboxItem>
      ))}
      <DropdownMenuSeparator />
      <DropdownMenuItem onSelect={openSidebarSectionsSettings}>
        <Settings className="size-4" />
        {t('settings.sidebarSections.open', 'Sidebar settings')}
      </DropdownMenuItem>
    </>
  )
}

export function SidebarSectionsSubmenu() {
  const t = useTranslate()
  return (
    <>
      <DropdownMenuSeparator />
      <DropdownMenuSub>
        <DropdownMenuSubTrigger>
          <SlidersHorizontal />
          {t('settings.sidebarSections.customize', 'Customize sidebar')}
        </DropdownMenuSubTrigger>
        <DropdownMenuSubContent density="comfortable">
          <SidebarSectionItems />
        </DropdownMenuSubContent>
      </DropdownMenuSub>
    </>
  )
}
