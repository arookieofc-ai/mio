import React from 'react'
import { AppRailBotsItem } from './AppRailBotsItem'
import { AppRailButton, RailItem } from './AppRailButton'
import { renderRailEntryIcon, type RailEntry } from './app-rail-entry-icons'

type AppRailDestinationItemsProps = {
  destinations: RailEntry[]
  destinationLabel: (id: RailEntry) => string
  destinationActive: (id: RailEntry) => boolean
  listShowsChat: boolean
  listShowsBots: boolean
  workbenchActive: boolean
  listVisible: boolean
  listRegionPresent: boolean
  tabStopItem: string | null
  canDockBotsLeft: boolean
  activateEntry: (id: RailEntry) => void
  onMoveBotsLeft: () => void
}

export function AppRailDestinationItems({
  destinations,
  destinationLabel,
  destinationActive,
  listShowsChat,
  listShowsBots,
  workbenchActive,
  listVisible,
  listRegionPresent,
  tabStopItem,
  canDockBotsLeft,
  activateEntry,
  onMoveBotsLeft
}: AppRailDestinationItemsProps): React.JSX.Element {
  return (
    <>
      {destinations.map((id) => {
        const ownsList =
          (id === 'chat' && listShowsChat && !workbenchActive) ||
          (id === 'bots' && listShowsBots && !workbenchActive) ||
          (id === 'workbench' && workbenchActive)
        if (id === 'bots') {
          return (
            <AppRailBotsItem
              key={id}
              label={destinationLabel(id)}
              active={destinationActive(id)}
              ownsList={ownsList}
              listVisible={listVisible}
              listRegionPresent={listRegionPresent}
              tabStop={tabStopItem === id}
              canMoveLeft={canDockBotsLeft}
              onActivate={() => activateEntry(id)}
              onMoveLeft={onMoveBotsLeft}
            />
          )
        }
        return (
          <RailItem key={id} tooltip={destinationLabel(id)}>
            <AppRailButton
              itemId={id}
              icon={renderRailEntryIcon(id, 16, 1.75)}
              label={destinationLabel(id)}
              active={destinationActive(id)}
              aria-expanded={ownsList ? listVisible : undefined}
              aria-controls={ownsList && listRegionPresent ? 'workspace-list-region' : undefined}
              tabStop={tabStopItem === id}
              onClick={() => activateEntry(id)}
            />
          </RailItem>
        )
      })}
    </>
  )
}
