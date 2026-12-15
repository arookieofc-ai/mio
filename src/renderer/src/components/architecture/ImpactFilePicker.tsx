import { useState } from 'react'
import { Check, ChevronDown, FileSearch } from 'lucide-react'
import type { ChangedFile } from '../../../../shared/architecture/change-impact'
import { useTranslate } from '@/i18n/use-translate'
import { Button } from '@/components/ui/button'
import {
  Command,
  CommandEmpty,
  CommandInput,
  CommandItem,
  CommandList
} from '@/components/ui/command'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'

type Props = { files: ChangedFile[]; selected?: string; onChoose: (path?: string) => void }
export function ImpactFilePicker({ files, selected, onChoose }: Props) {
  const t = useTranslate()
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const all = t('architecture.allFiles', 'All changes · {{count}}', { count: files.length })
  const needle = query.trim().toLowerCase()
  const matches = needle
    ? files.filter(
        (file) =>
          file.path.toLowerCase().includes(needle) || file.oldPath?.toLowerCase().includes(needle)
      )
    : files
  function select(path?: string) {
    onChoose(path)
    setOpen(false)
    setQuery('')
  }
  return (
    <Popover
      open={open}
      onOpenChange={(value) => {
        setOpen(value)
        setQuery('')
      }}
    >
      <PopoverTrigger asChild>
        <Button variant="outline" size="xs" className="max-w-48" title={selected ?? all}>
          <FileSearch />
          <span className="truncate">{selected?.split('/').pop() ?? all}</span>
          <ChevronDown />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-96 max-w-[90vw]">
        <Command shouldFilter={false}>
          <CommandInput
            placeholder={t('architecture.searchFiles', 'Find a changed file')}
            value={query}
            onValueChange={setQuery}
          />
          <CommandList>
            {!needle && (
              <CommandItem value="all" onSelect={() => select()}>
                {all}
                {!selected && <Check className="ml-auto size-3" />}
              </CommandItem>
            )}
            <CommandEmpty>{t('architecture.noMatch', 'No matching files')}</CommandEmpty>
            {matches.slice(0, 80).map((file) => (
              <CommandItem
                key={file.path}
                value={`path:${file.path}`}
                onSelect={() => select(file.path)}
              >
                <span className="font-mono text-2xs break-all">{file.path}</span>
                {selected === file.path && <Check className="ml-auto size-3" />}
              </CommandItem>
            ))}
            {matches.length > 80 && (
              <div className="p-2 text-2xs text-muted-foreground">
                {t('architecture.narrow', 'Showing the first 80 files. Type to narrow the list.')}
              </div>
            )}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  )
}
