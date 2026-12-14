import { useCallback, useMemo, useState } from 'react'
import { Search } from 'lucide-react'
import { toast } from 'sonner'
import { Input } from '@/components/ui/input'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { type BotRef, useStableBotRef } from '@/lib/bot-hosts'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import {
  editBotMemory,
  forgetBotMemory,
  readBotMemoryHistory,
  undoBotMemoryChange
} from '@/lib/bot-catalog'
import { parseBotMemoryFacts } from '../../../../../shared/bot-memory-lines'
import { BotMemoryHistory } from './BotMemoryHistory'
import { type BotMemoryEdits, BotMemoryList } from './BotMemoryList'
import type { BotHomeFile } from './use-bot-home-file'
import {
  BOT_MEMORY_FILTERS,
  filterBotMemory,
  type BotMemoryFilter
} from './bot-memory-filter-model'

const NO_TOPICS: readonly string[] = []

/** A bot's memory in Settings: what it knows, and every change to it with Undo. */
export function BotMemoryPanel({
  bot: listed,
  file,
  defaultTab = 'facts',
  onOpenAsFile,
  topics = NO_TOPICS,
  renderTopics
}: {
  bot: BotRef
  file: Pick<BotHomeFile, 'refresh'> & { disk: string }
  defaultTab?: 'facts' | 'history'
  onOpenAsFile?: () => void
  topics?: readonly string[]
  renderTopics?: (names: readonly string[], showArchive: boolean) => React.ReactNode
}): React.JSX.Element {
  const t = useTranslate()
  const bot = useStableBotRef(listed)
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<BotMemoryFilter>('all')
  const facts = useMemo(() => parseBotMemoryFacts(file.disk), [file.disk])
  const visible = filterBotMemory({ facts, topics, query, filter })
  const number = new Intl.NumberFormat(useIntlLocale())
  const labels = {
    all: t('settings.bots.memoryFilter.all', 'All'),
    attributed: t('settings.bots.memoryFilter.attributed', 'With source'),
    unattributed: t('settings.bots.memoryFilter.unattributed', 'No source'),
    topics: t('settings.bots.memoryFilter.topics', 'Topics')
  }
  const edits = useMemo<BotMemoryEdits>(
    () => ({
      add: async (text) => {
        const { alreadyInMemory } = await editBotMemory(bot, text)
        if (alreadyInMemory) {
          toast.info(t('settings.bots.memoryAlreadySaved', 'That fact is already in memory.'))
        }
      },
      reword: async (fact, text) => {
        await editBotMemory(bot, text, fact)
      },
      forget: (fact) => forgetBotMemory(bot, fact)
    }),
    [bot, t]
  )
  const load = useCallback(() => readBotMemoryHistory(bot), [bot])
  const undo = useCallback((id: string) => undoBotMemoryChange(bot, id), [bot])
  return (
    <Tabs defaultValue={defaultTab}>
      <TabsList size="segmented" className="w-full">
        <TabsTrigger value="facts">
          {t('settings.bots.memoryTabs.facts', 'What it knows')}
          {facts.length > 0 ? (
            <span className="ml-1 rounded-full bg-foreground/[0.08] px-1.5 py-px text-3xs font-medium text-muted-foreground tabular-nums">
              {number.format(facts.length)}
            </span>
          ) : null}
        </TabsTrigger>
        <TabsTrigger value="history">
          {t('settings.bots.memoryTabs.history', 'History')}
        </TabsTrigger>
      </TabsList>
      <TabsContent value="facts" className="mt-1">
        <div className="flex flex-col gap-3.5">
          <div className="flex flex-col items-start gap-2">
            <div className="relative w-full">
              <Search
                aria-hidden
                className="pointer-events-none absolute inset-y-0 left-3 my-auto size-3.5 text-muted-foreground"
              />
              <Input
                type="search"
                aria-label={t('settings.bots.memoryFilter.search', 'Search memory')}
                placeholder={t('settings.bots.memoryFilter.search', 'Search memory')}
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                inset="leadingIcon"
              />
            </div>
            <ToggleGroup
              type="single"
              size="xs"
              variant="segmented-filter"
              spacing={0.5}
              aria-label={t('settings.bots.memoryFilter.label', 'Filter memory')}
              value={filter}
              onValueChange={(next) => {
                const selected = BOT_MEMORY_FILTERS.find((entry) => entry === next)
                if (selected) {
                  setFilter(selected)
                }
              }}
            >
              {BOT_MEMORY_FILTERS.map((entry) => (
                <ToggleGroupItem key={entry} size="xs" value={entry}>
                  {labels[entry]}{' '}
                  <span className="tabular-nums">{number.format(visible.counts[entry])}</span>
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          </div>
          <BotMemoryList
            file={file}
            edits={edits}
            onOpenAsFile={onOpenAsFile}
            facts={visible.facts}
            showEmpty={filter === 'all' && query.trim() === ''}
          />
          {filter !== 'all' || query.trim() ? (
            visible.facts.length === 0 && visible.topics.length === 0 ? (
              <p role="status" className="px-1 text-xs text-muted-foreground">
                {t('settings.bots.memoryFilter.empty', 'No memory matches these filters.')}
              </p>
            ) : null
          ) : null}
          {renderTopics?.(visible.topics, filter === 'all' && query.trim() === '')}
        </div>
      </TabsContent>
      <TabsContent value="history" className="mt-1">
        <BotMemoryHistory load={load} undo={undo} version={file.disk} onChanged={file.refresh} />
      </TabsContent>
    </Tabs>
  )
}
